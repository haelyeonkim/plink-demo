package com.plink.account;

import com.plink.activity.Activity;
import com.plink.activity.ActivityLog;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository;
import com.plink.service.AttemptLimiter;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;

/**
 * Local administrator sign-in.
 *
 * <p>Failures are counted per account and client address together, and lock that pair
 * for a while, so a password is not open to unlimited guessing - yet somebody guessing
 * from elsewhere cannot lock the owner out of their own account. A client is also capped
 * across all accounts. A wrong address and a wrong password give the same answer, so the
 * form does not reveal which addresses exist.
 */
@Service
public class AdminAccountService {
    static final int MAX_FAILURES = 5;
    /** Per client across every account: enough for a shared office, not for a sweep. */
    static final int MAX_CLIENT_FAILURES = 20;
    static final Duration LOCKOUT = Duration.ofMinutes(15);
    static final int MIN_PASSWORD_LENGTH = 10;
    /** What the admin_account columns hold (V8): longer is refused, not truncated. */
    static final int MAX_EMAIL_LENGTH = 255;
    static final int MAX_DISPLAY_NAME_LENGTH = 100;
    /** The sign-in limit's keys: {@code admin:<email>|<client>}. */
    private static final String LOGIN_KEY = "admin:";

    private static final Logger log = LoggerFactory.getLogger(AdminAccountService.class);

    private final AdminAccountRepository accounts;
    private final PasswordEncoder encoder;
    private final AttemptLimiter limiter;
    private final Developers developers;
    /**
     * The cap per client across accounts; 0 turns it off. Behind a proxy that does not pass
     * the visitor's address on, every visitor is one client, and the cap would let anyone
     * lock everyone out.
     */
    private final int maxClientFailures;
    /** What an unknown address is compared against, so it costs what a wrong password does. */
    private final String unknownAccountHash;
    private final HttpSessionSecurityContextRepository contexts = new HttpSessionSecurityContextRepository();
    private final HttpSessionCsrfTokenRepository csrfTokens = new HttpSessionCsrfTokenRepository();

    public AdminAccountService(AdminAccountRepository accounts, PasswordEncoder encoder,
            AttemptLimiter limiter, Developers developers,
            @org.springframework.beans.factory.annotation.Value("${plink.admin.max-failures-per-client:" + MAX_CLIENT_FAILURES + "}") int maxClientFailures) {
        this.accounts = accounts;
        this.encoder = encoder;
        this.limiter = limiter;
        this.developers = developers;
        this.maxClientFailures = maxClientFailures;
        this.unknownAccountHash = encoder.encode(java.util.UUID.randomUUID().toString());
    }

    public static String normalize(String email) {
        if (email == null || email.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이메일을 입력해 주세요.");
        }
        return email.trim().toLowerCase(Locale.ROOT);
    }

    /**
     * Not transactional on purpose: a failed attempt throws, and a rollback would erase
     * the very failure count the lockout depends on.
     */
    public AdminPrincipal signIn(String rawEmail, String password, HttpServletRequest request,
            jakarta.servlet.http.HttpServletResponse response) {
        String email = normalize(rawEmail);
        String client = request.getRemoteAddr();
        String pair = LOGIN_KEY + email + "|" + client;
        String anyAccount = "admin-client:" + client;
        // Each try spends its attempt before the password is compared, as the email code
        // and the gate setup code do. Checked first and counted after, forty guesses sent
        // at once all read "none so far" and all reached the comparison.
        boolean allowed = limiter.take(pair, MAX_FAILURES, LOCKOUT);
        if (allowed && maxClientFailures > 0 && !limiter.take(anyAccount, maxClientFailures, LOCKOUT)) {
            limiter.refund(pair);
            allowed = false;
        }
        if (!allowed) {
            ActivityLog.emit(Activity.of(Activity.AUTH, "admin.login").failed("locked").summary(email)
                .actor("ANON", null, email).put("email", email).always());
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "로그인 시도가 많아 잠시 잠겼어요. 15분 후에 다시 시도해 주세요.");
        }
        AdminAccount account = accounts.findByEmail(email).orElse(null);
        // An address with no account is still compared, against a hash no password
        // matches, so the answer takes as long as a wrong password's and its timing does
        // not say which addresses exist.
        boolean matches = password != null && !password.isEmpty()
            && encoder.matches(password, account == null ? unknownAccountHash : account.passwordHash);
        if (account == null || !matches) {
            // The attempts spent above are the count; a failure has nothing more to add.
            // Still counted on the row, for the record, but no longer a lock on it.
            if (account != null) accounts.recordFailure(account.id, null);
            ActivityLog.emit(Activity.of(Activity.AUTH, "admin.login")
                .failed(account == null ? "unknown_account" : "wrong_password").summary(email)
                .actor("ANON", account == null ? null : String.valueOf(account.id), email).put("email", email).always());
            throw refuse();
        }
        // A success was never a failure: the client's count does not keep it either.
        if (maxClientFailures > 0) limiter.refund(anyAccount);
        limiter.clear(pair);
        accounts.recordSuccess(account.id);
        ActivityLog.emit(Activity.of(Activity.AUTH, "admin.login").summary(email)
            .actor("ADMIN", String.valueOf(account.id), email).put("email", email)
            .put("owner", account.owner).put("canLinks", account.canLinks).put("canTickets", account.canTickets));

        // A fresh session id on sign-in, so a session fixed before login cannot be reused.
        // Changing the id rather than invalidating keeps everything else in the session.
        if (request.getSession(false) != null) {
            request.changeSessionId();
        } else {
            request.getSession(true);
        }
        // And a fresh CSRF token: one read before sign-in must not carry over into it.
        // The next read of the session issues a new one.
        csrfTokens.saveToken(null, request, response);
        return establish(account, request, response);
    }

    /**
     * Puts this account's current state into the request's session: at sign-in, and
     * again after the account changed under a session that is allowed to keep going.
     */
    public AdminPrincipal establish(AdminAccount account, HttpServletRequest request,
            jakarta.servlet.http.HttpServletResponse response) {
        AdminPrincipal principal = new AdminPrincipal(account, developers.of(account));
        Authentication authentication = UsernamePasswordAuthenticationToken.authenticated(
            principal, null, AuthorityUtils.createAuthorityList(
                principal.authorities().toArray(new String[0])));
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(authentication);
        SecurityContextHolder.setContext(context);
        contexts.saveContext(context, request, response);
        return principal;
    }

    /** Re-reads the signed-in account, so the session that just changed it stays valid. */
    public void refresh(long id, HttpServletRequest request, jakarta.servlet.http.HttpServletResponse response) {
        accounts.findById(id).ifPresent(account -> establish(account, request, response));
    }

    @Transactional
    public long create(String rawEmail, String password, String displayName) {
        return create(rawEmail, password, displayName, true, true, false);
    }

    @Transactional
    public long create(String rawEmail, String password, String displayName,
            boolean canLinks, boolean canTickets, boolean owner) {
        String email = normalize(rawEmail);
        if (email.length() > MAX_EMAIL_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "이메일은 " + MAX_EMAIL_LENGTH + "자 이하로 적어 주세요.");
        }
        String name = displayName == null || displayName.isBlank() ? null : displayName.trim();
        if (name != null && name.length() > MAX_DISPLAY_NAME_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "이름은 " + MAX_DISPLAY_NAME_LENGTH + "자 이하로 적어 주세요.");
        }
        requireStrong(password);
        if (accounts.findByEmail(email).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 등록된 이메일이에요.");
        }
        return accounts.insert(email, encoder.encode(password), name, canLinks, canTickets, owner);
    }

    public java.util.List<AdminAccount> list() {
        return accounts.findAll();
    }

    /**
     * The addresses whose sign-in is locked right now, from at least one client. The lock
     * lives in the limiter, per address and client, not on the account row.
     */
    public java.util.Set<String> lockedEmails() {
        java.util.Set<String> locked = new java.util.HashSet<>();
        for (String key : limiter.blockedKeys(LOGIN_KEY, MAX_FAILURES)) {
            String email = loginKeyEmail(key);
            if (email != null) locked.add(email);
        }
        return locked;
    }

    /** The address in a sign-in limit key; the client after the last '|' never holds one. */
    private static String loginKeyEmail(String key) {
        int bar = key.lastIndexOf('|');
        return key.startsWith(LOGIN_KEY) && bar > LOGIN_KEY.length() ? key.substring(LOGIN_KEY.length(), bar) : null;
    }

    /**
     * Changes what one account may open.
     *
     * <p>Two things are refused outright: dropping the last owner, which would leave
     * this screen unreachable for everyone, and changing your own permissions, so a
     * mis-click cannot lock you out of the console you are standing in.
     */
    @Transactional
    public void updatePermissions(long actorId, long id, boolean canLinks, boolean canTickets,
            boolean owner) {
        // Owners locked before anything is read: two owners demoting each other at once
        // would otherwise each count two and leave none.
        accounts.lockOwners();
        AdminAccount account = accounts.findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "계정을 찾을 수 없어요."));
        if (actorId == id) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "본인 계정의 권한은 바꿀 수 없어요. 다른 관리자에게 요청해 주세요.");
        }
        if (account.owner && !owner && accounts.countOwners() <= 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "마지막 소유자예요. 다른 계정을 먼저 소유자로 지정해 주세요.");
        }
        accounts.updatePermissions(id, canLinks, canTickets, owner);
    }

    @Transactional
    public void delete(long actorId, long id) {
        // As above: deleting each other at once must not leave nobody.
        accounts.lockOwners();
        AdminAccount account = accounts.findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "계정을 찾을 수 없어요."));
        if (actorId == id) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "본인 계정은 삭제할 수 없어요.");
        }
        if (account.owner && accounts.countOwners() <= 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "마지막 소유자예요. 다른 계정을 먼저 소유자로 지정해 주세요.");
        }
        accounts.delete(id);
    }

    /**
     * Renames the path segment this account's public addresses live under.
     *
     * <p>Every address already handed out keeps working: the code alone still resolves,
     * and /s/{code} redirects to whatever the current segment is.
     */
    @Transactional
    public void updateSlug(long id, String rawSlug) {
        String slug = rawSlug == null ? "" : rawSlug.trim().toLowerCase(Locale.ROOT);
        if (!slug.matches("[a-z0-9][a-z0-9-]{1,39}") || slug.endsWith("-") || slug.contains("--")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "주소는 영문 소문자, 숫자, 하이픈으로 2~40자여야 해요.");
        }
        if (RESERVED.contains(slug)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "사용할 수 없는 주소예요.");
        }
        accounts.findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "계정을 찾을 수 없어요."));
        if (accounts.findBySlug(slug).filter(other -> other.id != id).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 사용 중인 주소예요.");
        }
        accounts.updateSlug(id, slug);
    }

    /** Segments the application itself answers on, which an account may not take. */
    private static final java.util.Set<String> RESERVED = java.util.Set.of(
        "api", "s", "login", "links", "tickets", "accounts", "manage", "create", "stats",
        "guide", "admin", "assets", "static", "gate");

    /**
     * Lets an owner set a password for somebody who cannot sign in to change it, and lifts
     * that account's sign-in lock, so the new password works at once.
     *
     * <p>Not for the owner's own account: that goes through {@link #changePassword}, which
     * asks for the current password and limits the guesses. Without this refusal a stolen
     * owner session could set a password only the thief knows, past both.
     */
    @Transactional
    public void resetPassword(long actorId, long id, String newPassword) {
        AdminAccount account = accounts.findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "계정을 찾을 수 없어요."));
        if (actorId == id) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "본인 비밀번호는 현재 비밀번호를 확인한 뒤 바꿔 주세요.");
        }
        requireStrong(newPassword);
        accounts.updatePassword(id, encoder.encode(newPassword));
        limiter.clearIf(key -> account.email.equals(loginKeyEmail(key)));
    }

    /**
     * Changes the signed-in account's own password, once it has been given again.
     *
     * <p>The current password is limited as sign-in is - {@link #MAX_FAILURES} tries per
     * {@link #LOCKOUT} - but per account, whatever the client: whoever holds a stolen
     * session can move between addresses, and guessing here would end in a password only
     * they know. Not transactional, like sign-in: a refusal throws, and a rollback would
     * erase the failure it records.
     */
    public void changePassword(long id, String currentPassword, String newPassword) {
        AdminAccount account = accounts.findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "계정을 찾을 수 없어요."));
        if (currentPassword == null || currentPassword.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "현재 비밀번호를 입력해 주세요.");
        }
        String key = "admin-password:" + id;
        // Spent before the comparison, so tries sent at once cannot all be compared.
        if (!limiter.take(key, MAX_FAILURES, LOCKOUT)) {
            ActivityLog.emit(Activity.of(Activity.AUTH, "admin.password").failed("locked").summary(account.email)
                .actor("ADMIN", String.valueOf(account.id), account.email).always());
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "비밀번호 확인 시도가 많아 잠시 잠겼어요. 15분 후에 다시 시도해 주세요.");
        }
        if (!encoder.matches(currentPassword, account.passwordHash)) {
            accounts.recordFailure(account.id, null);
            ActivityLog.emit(Activity.of(Activity.AUTH, "admin.password").failed("wrong_password")
                .summary(account.email).actor("ADMIN", String.valueOf(account.id), account.email).always());
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "현재 비밀번호가 일치하지 않아요.");
        }
        limiter.clear(key);
        requireStrong(newPassword);
        accounts.updatePassword(id, encoder.encode(newPassword));
    }

    /** Creates or resets the bootstrap administrator when the environment supplies one. */
    @Transactional
    public void bootstrap(String rawEmail, String password) {
        if (rawEmail == null || rawEmail.isBlank() || password == null || password.isBlank()) {
            if (accounts.count() == 0) {
                log.warn("No administrator account exists. Set PLINK_ADMIN_EMAIL and PLINK_ADMIN_PASSWORD "
                    + "to create one, or sign in with Google.");
            }
            return;
        }
        String email = normalize(rawEmail);
        requireStrong(password);
        accounts.findByEmail(email).ifPresentOrElse(
            account -> {
                accounts.updatePassword(account.id, encoder.encode(password));
                log.info("Reset the password for administrator {}", email);
            },
            () -> {
                // The account the environment creates owns the console: it is the
                // recovery path, so it must be able to hand out permissions.
                accounts.insert(email, encoder.encode(password), null, true, true, true);
                log.info("Created administrator {}", email);
            });
    }

    private void requireStrong(String password) {
        if (password == null || password.length() < MIN_PASSWORD_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "비밀번호는 " + MIN_PASSWORD_LENGTH + "자 이상이어야 해요.");
        }
    }

    /** The same answer for an unknown address and a wrong password. */
    private ResponseStatusException refuse() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "이메일 또는 비밀번호가 올바르지 않아요.");
    }
}
