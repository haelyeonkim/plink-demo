package com.plink.service;

import com.plink.model.LinkRecipient;
import com.plink.model.LinkView;
import com.plink.model.ProtectedLink;
import com.plink.repository.LinkRecipientRepository;
import com.plink.repository.LinkRepository;
import com.plink.repository.LinkViewRepository;
import com.plink.ticket.config.TicketProperties;
import com.plink.ticket.service.EmailSender;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.sql.Timestamp;
import java.util.List;
import java.util.Optional;

@Service
public class LinkService {
    private static final String CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final LinkRepository linkRepository;
    private final LinkViewRepository linkViewRepository;
    private final LinkRecipientRepository recipients;
    private final EmailSender mail;
    private final PasswordEncoder encoder;
    private final TicketProperties properties;

    public LinkService(LinkRepository linkRepository, LinkViewRepository linkViewRepository,
            LinkRecipientRepository recipients, EmailSender mail, PasswordEncoder encoder,
            TicketProperties properties) {
        this.linkRepository = linkRepository;
        this.linkViewRepository = linkViewRepository;
        this.recipients = recipients;
        this.mail = mail;
        this.encoder = encoder;
        this.properties = properties;
    }

    public List<ProtectedLink> getAllLinks(String ownerSub) {
        return linkRepository.findAll(ownerSub);
    }

    public Optional<ProtectedLink> getLink(Long id) {
        return linkRepository.findById(id);
    }

    public Optional<ProtectedLink> getLinkByShortCode(String shortCode) {
        return linkRepository.findByShortCode(shortCode);
    }

    public ProtectedLink createLink(String originalUrl, String title, String password,
                                     Timestamp expiresAt, String recipientNames, int maxViews, String ownerSub) {
        return createLink(originalUrl, null, title, password, expiresAt, recipientNames, maxViews, ownerSub);
    }

    public ProtectedLink createLink(String originalUrl, Long contentId, String title, String password,
                                     Timestamp expiresAt, String recipientNames, int maxViews, String ownerSub) {
        ProtectedLink link = new ProtectedLink();
        link.setShortCode(generateShortCode());
        link.setOwnerSub(ownerSub);
        link.setOriginalUrl(originalUrl);
        link.setContentId(contentId);
        link.setTitle(title);
        link.setPasswordHash(password != null && !password.isEmpty() ? hashPassword(password) : null);
        link.setExpiresAt(expiresAt);
        link.setRecipientNames(recipientNames);
        link.setMaxViews(maxViews);
        return linkRepository.save(link);
    }

    /** Where a link opens: a URL somewhere else, or a document held here. */
    public record Destination(String originalUrl, Long contentId) {}

    /**
     * Updates what the document is, how long it stays open and, when given, where it
     * leads - all of it or none of it. The caller validates every field first; this
     * only writes, in one transaction, so a refusal never leaves half an edit behind.
     *
     * @param password null leaves the current one alone, an empty string removes it,
     *     anything else replaces it - three different intentions that one nullable
     *     field cannot otherwise tell apart.
     * @param destination null leaves the destination as it is
     */
    @Transactional
    public ProtectedLink updateSettings(long id, String title, Timestamp expiresAt, int maxViews,
            String password, Destination destination) {
        ProtectedLink link = linkRepository.findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "링크를 찾을 수 없어요."));
        linkRepository.updateSettings(link.getId(),
            title == null || title.isBlank() ? null : title.trim(),
            expiresAt, Math.max(0, maxViews));
        if (password != null) {
            linkRepository.updatePassword(link.getId(),
                password.isEmpty() ? null : hashPassword(password));
        }
        // Recipients keep their own addresses either way.
        if (destination != null) {
            linkRepository.updateDestination(id, destination.originalUrl(), destination.contentId());
        }
        return linkRepository.findById(id).orElseThrow();
    }

    public boolean passwordMatches(ProtectedLink link, String password) {
        if (!link.hasPassword()) return true;
        if (password == null) return false;
        String stored = link.getPasswordHash();
        if (BCRYPT.matcher(stored).matches()) return encoder.matches(password, stored);
        // Links made before BCrypt kept String.hashCode(), which is trivially reversible
        // and collides on purpose-built inputs. It is still honoured once, so nobody has
        // to resend a password, and replaced by a real hash the moment it is proven.
        if (!java.security.MessageDigest.isEqual(
                stored.getBytes(java.nio.charset.StandardCharsets.UTF_8),
                String.valueOf(password.hashCode()).getBytes(java.nio.charset.StandardCharsets.UTF_8))) {
            return false;
        }
        linkRepository.updatePassword(link.getId(), hashPassword(password));
        return true;
    }

    public List<LinkView> getViews(Long linkId) {
        return linkViewRepository.findByLinkId(linkId);
    }

    public void deleteLink(Long id) {
        linkRepository.deleteById(id);
    }

    // ---- Recipients: one address per person, issued under the link ----

    public Optional<LinkRecipient> recipientByCode(String code) {
        return recipients.findByCode(code);
    }

    public List<LinkRecipient> recipients(long linkId) {
        return recipients.findByLink(linkId);
    }

    public LinkRecipient requireRecipient(long linkId, long recipientId) {
        LinkRecipient recipient = recipients.findById(recipientId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "수신자를 찾을 수 없어요."));
        if (recipient.linkId != linkId) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "수신자를 찾을 수 없어요.");
        }
        return recipient;
    }

    /**
     * Issues one more address for this link, to one person. Nothing is sent; the
     * operator delivers it. The email is the identity their passkey binds to, which is
     * what makes one person's passkey work across their links and tickets alike.
     */
    @Transactional
    public LinkRecipient issue(long linkId, String email, String label) {
        return issue(linkId, email, label, true);
    }

    /**
     * The address an invitation's guest gets on the invitation's material. The invitation
     * has already refused a second guest at one email; one the organiser also issued on
     * the link by hand keeps both, as before, rather than failing the guest's invitation.
     */
    public LinkRecipient issueMaterial(long linkId, String email, String label) {
        return issue(linkId, email, label, false);
    }

    /** Refused while this link already has an address for that person, on or switched off. */
    static final String DUPLICATE = "이미 수신자로 등록된 이메일이에요.";
    static final String DUPLICATE_REVOKED =
        "비활성화된 수신자로 이미 등록된 이메일이에요. 목록에서 '다시 사용'을 눌러 주세요.";

    private LinkRecipient issue(long linkId, String email, String label, boolean onePerEmail) {
        String address = email == null ? "" : email.trim().toLowerCase(java.util.Locale.ROOT);
        if (address.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "수신자 이메일을 입력해 주세요.");
        }
        // The same rule the link form and the ticket sign-in apply: one @, a dot in the
        // domain, no spaces. An empty cell and a typo are told apart.
        if (address.length() > 255 || !address.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "수신자 이메일 형식을 확인해 주세요.");
        }
        // An expired link opens for nobody: an address issued on it would reach a dead end.
        if (linkRepository.findById(linkId).map(ProtectedLink::isExpired).orElse(false)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "만료된 링크에는 발급할 수 없어요. 링크 설정에서 만료일을 늘린 뒤 발급해 주세요.");
        }
        String trimmed = label == null ? null : label.trim();
        if (trimmed != null && trimmed.length() > 255) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "수신자 메모는 255자 이내로 입력해 주세요.");
        }
        if (onePerEmail) {
            // One address per person per link, as one ticket per address per event: a second
            // would be a second door for the same passkey. Held on the link's row so two adds
            // of one email at once cannot both pass. A deleted address is gone and does not
            // count; one switched off does, and is switched back on instead.
            linkRepository.lockById(linkId);
            List<LinkRecipient> same = recipients.findByLinkAndEmail(linkId, address);
            if (!same.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                    same.stream().allMatch(LinkRecipient::revoked) ? DUPLICATE_REVOKED : DUPLICATE);
            }
        }
        long id = recipients.insert(linkId, generateShortCode(), address,
            trimmed == null || trimmed.isEmpty() ? null : trimmed);
        return recipients.findById(id).orElseThrow();
    }

    /**
     * Mails one recipient the address issued to them.
     *
     * @return true when the relay accepted it; false leaves the operator to deliver the
     *     address by hand, which is exactly what the console then says.
     */
    public boolean notifyRecipient(ProtectedLink link, LinkRecipient recipient, String url) {
        String title = link.getTitle() == null || link.getTitle().isBlank()
            ? "보호 링크" : link.getTitle();
        StringBuilder body = new StringBuilder();
        body.append("아래 주소를 휴대폰에서 열고 본인 확인을 마치면 문서가 열립니다.\n\n").append(url);
        body.append("\n\n이 주소는 회원님에게만 발급된 것이라 다른 사람에게 전달해도 열리지 않습니다.");
        if (link.hasPassword()) {
            body.append("\n비밀번호는 보낸 사람에게 따로 전달받아 주세요.");
        }
        if (link.getExpiresAt() != null) {
            // On the venue's clock: the server's own zone may be UTC, nine hours behind what was set.
            body.append("\n").append(properties.mailTime(link.getExpiresAt().toInstant())).append("까지 열 수 있어요.");
        }
        return mail.send(recipient.email, "[" + title + "] 보호 링크가 도착했어요", body.toString());
    }

    /** Whether a relay is configured at all, for the settings screen. */
    /** Records that this recipient opened their address, once. */
    /** The first open of a recipient's address, under the masked address it went to, as a passkey open is. */
    public void recordOpen(long linkId, LinkRecipient recipient) {
        linkViewRepository.saveInitialOpen(linkId, recipient.id, com.plink.ticket.service.TicketService.mask(recipient.email));
    }

    public boolean mailConfigured() { return mail.configured(); }

    public String mailFrom() { return mail.from(); }

    public boolean sendTestMail(String to) {
        return mail.send(to, "[패스링크] 메일 설정 테스트",
            "이 메일이 보이면 패스링크의 발송 설정이 정상입니다.\n\n"
            + "받는 사람에게 나가는 주소·입장권 안내도 같은 경로로 전달됩니다.");
    }

    /**
     * Switches one recipient's address off, or back on. Revoking does not touch the
     * others: that is the point of issuing an address per person.
     */
    public LinkRecipient setRecipientRevoked(long linkId, long recipientId, boolean revoked) {
        LinkRecipient recipient = requireRecipient(linkId, recipientId);
        if (revoked) {
            recipients.updateStatus(recipient.id, "REVOKED");
        } else {
            recipients.updateStatus(recipient.id, recipient.claimed() ? "BOUND" : "ISSUED");
        }
        return recipients.findById(recipientId).orElseThrow();
    }

    public void deleteRecipient(long linkId, long recipientId) {
        requireRecipient(linkId, recipientId);
        recipients.delete(recipientId);
    }

    public int recipientCount(long linkId) { return recipients.countByLink(linkId); }

    public int claimedCount(long linkId) { return recipients.countClaimedByLink(linkId); }

    String generateShortCode() {
        StringBuilder sb = new StringBuilder(24);
        for (int i = 0; i < 24; i++) {
            sb.append(CHARS.charAt(RANDOM.nextInt(CHARS.length())));
        }
        return sb.toString();
    }

    /** What BCryptPasswordEncoder writes; anything else on a link is the legacy hashCode. */
    private static final java.util.regex.Pattern BCRYPT =
        java.util.regex.Pattern.compile("\\$2[aby]?\\$\\d\\d\\$[./0-9A-Za-z]{53}");

    private String hashPassword(String password) {
        return encoder.encode(password);
    }
}
