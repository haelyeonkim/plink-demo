package com.plink.ticket.service;

import com.plink.ticket.config.TicketProperties;
import com.plink.ticket.model.Grant;
import com.plink.ticket.model.Ticket;
import com.plink.ticket.repository.NonceRepository;
import com.plink.ticket.repository.PresentationRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * A presentation grant is what one passkey ceremony buys: a short window during which
 * the holder's phone can mint rotating single-use codes. The phone signs each code
 * with the grant secret, so the QR itself carries no entitlement.
 *
 * <p>Wire format, kept inside the QR alphanumeric character set so the code stays at a
 * low QR version and decodes quickly on a tablet camera:
 * <pre>PLK2S.&lt;grant&gt;.&lt;counter&gt;.&lt;base36 seconds&gt;.&lt;nonce&gt;.&lt;mac&gt;</pre>
 */
@Service
public class PresentationService {
    public static final String PREFIX = "PLK2S";
    /** Camera decode plus the round trip: how late a scan of the current code can land. */
    private static final int SCAN_GRACE_SECONDS = 3;

    private final PresentationRepository grants;
    private final NonceRepository nonces;
    private final TicketProperties properties;

    public PresentationService(PresentationRepository grants, NonceRepository nonces, TicketProperties properties) {
        this.grants = grants;
        this.nonces = nonces;
        this.properties = properties;
    }

    public static String direction(String raw) {
        String value = raw == null ? "" : raw.trim().toUpperCase(java.util.Locale.ROOT);
        if (!"IN".equals(value) && !"OUT".equals(value)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "입장 또는 퇴장을 선택해 주세요.");
        }
        return value;
    }

    public Map<String, Object> issue(Ticket ticket, String direction, boolean uv) {
        return issue(ticket, direction, uv, new GeoCheck.Result(null, null, null));
    }

    /** Issued only after a successful user-verifying assertion on the bound passkey. */
    public Map<String, Object> issue(Ticket ticket, String direction, boolean uv, GeoCheck.Result geo) {
        return issue(ticket, direction, uv, geo, null);
    }

    /**
     * A coupon's own code, for a booth to read. It counts against the same hourly limit
     * and, like any new code, closes the one open before it.
     */
    public Map<String, Object> issueForCoupon(Ticket ticket, long couponId) {
        Map<String, Object> result = issue(ticket, COUPON, true, new GeoCheck.Result(null, null, null), couponId);
        result.put("couponId", couponId);
        return result;
    }

    /** The direction a coupon's code carries: neither in nor out. */
    public static final String COUPON = "CPN";

    private Map<String, Object> issue(Ticket ticket, String direction, boolean uv, GeoCheck.Result geo, Long couponId) {
        Instant now = Instant.now();
        Timestamp hourAgo = Timestamp.from(now.minus(1, ChronoUnit.HOURS));
        if (grants.countSince(ticket.id, hourAgo) >= properties.getPresentationsPerHour()) {
            Timestamp oldest = grants.oldestSince(ticket.id, hourAgo);
            long minutes = oldest == null ? 1 : Math.max(1, (long) Math.ceil(
                java.time.Duration.between(now, oldest.toInstant().plus(1, ChronoUnit.HOURS)).toSeconds() / 60.0));
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "QR은 1시간에 " + properties.getPresentationsPerHour() + "번까지 열 수 있어요. "
                + minutes + "분 뒤에 다시 열어 주세요.");
        }
        // Only one live grant per ticket: opening a new one kills the previous QR.
        grants.revokeOpenGrants(ticket.id);

        Grant grant = new Grant();
        grant.id = Secrets.randomAlnum(12);
        grant.ticketId = ticket.id;
        grant.direction = direction;
        grant.couponId = couponId;
        grant.secret = Secrets.randomToken(32);
        grant.uv = uv;
        grant.geoOk = geo.ok;
        grant.geoDistanceMeters = geo.distanceMeters;
        grant.issuedAt = Timestamp.from(now);
        grant.expiresAt = Timestamp.from(now.plusSeconds(properties.getPresentationTtlSeconds()));
        grants.insert(grant);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("grantId", grant.id);
        result.put("secret", grant.secret);
        result.put("direction", direction);
        result.put("prefix", PREFIX);
        result.put("periodSeconds", properties.getCodePeriodSeconds());
        result.put("expiresAt", grant.expiresAt.toInstant().toString());
        result.put("serverTime", now.toString());
        if (geo.note != null) result.put("locationNote", geo.note);
        return result;
    }

    public static class Verified {
        public final Grant grant;
        public final long counter;
        /** The time the phone signed into the code: when it was on the holder's screen. */
        public final Instant signedAt;
        public Verified(Grant grant, long counter) { this(grant, counter, null); }
        public Verified(Grant grant, long counter, Instant signedAt) {
            this.grant = grant;
            this.counter = counter;
            this.signedAt = signedAt;
        }
    }

    /**
     * When a movement a terminal queued offline is to be judged: the time the terminal
     * says it read the code, held to what the signed code allows. A code is on screen for
     * one rotation, so the read cannot be before it was minted nor more than a rotation
     * and a scan after it, and nothing is judged in the future. The code's own time is
     * already within {@code offline-max-minutes} of now, which bounds how far back this
     * can reach. Without a readable capture time, the code's time is the answer.
     */
    public Instant capturedAt(Verified verified, String claimed) {
        Instant now = Instant.now();
        Instant signed = verified.signedAt == null ? now : verified.signedAt;
        Instant earliest = signed.minusSeconds(properties.getClockSkewSeconds());
        Instant latest = signed.plusSeconds(properties.getCodePeriodSeconds() + SCAN_GRACE_SECONDS);
        if (latest.isAfter(now)) latest = now;
        Instant at;
        try {
            at = claimed == null || claimed.isBlank() ? signed : Instant.parse(claimed.trim());
        } catch (java.time.format.DateTimeParseException unreadable) {
            at = signed;
        }
        if (at.isBefore(earliest)) at = earliest;
        if (at.isAfter(latest)) at = latest;
        return at;
    }

    /**
     * The ticket a scanned code names, read without a lock and without judging the code.
     *
     * <p>Locks are taken ticket first, grant second, everywhere. The holder's side has
     * to work that way round - opening a code locks the ticket and then closes its open
     * grants - so a reader that locked the grant in {@link #verify} and the ticket after
     * it could meet a holder opening a fresh code halfway, each holding what the other
     * waits for, and one of them failed as a deadlock. A reader therefore locks the
     * ticket this names before verifying. A grant never changes ticket, so the unlocked
     * read cannot name the wrong one; a code that names nothing is refused by
     * {@code verify} as before.
     */
    public java.util.Optional<Long> ticketNamedBy(String code) {
        String[] parts = code == null ? new String[0] : code.trim().split("\\.");
        if (parts.length != 6 || !PREFIX.equals(parts[0]) || parts[1].length() > 32) {
            return java.util.Optional.empty();
        }
        return grants.findById(parts[1]).map(grant -> grant.ticketId);
    }

    /**
     * Validates a scanned code: grant is live, MAC matches, timestamp is fresh, the
     * counter moved forward and the nonce has never been seen. Any failure is a
     * refusal, never a partial acceptance.
     */
    public Verified verify(String code) {
        return verify(code, false);
    }

    /**
     * @param captured true when replaying a movement a terminal recorded offline: the
     *                 grant was live at capture time, so expiry alone must not discard a
     *                 real entry. Signature, counter and single-use nonce still hold, and
     *                 the code's own time must sit inside the grant's life and within
     *                 {@code plink.ticket.offline-max-minutes} of now.
     */
    public Verified verify(String code, boolean captured) {
        String[] parts = code == null ? new String[0] : code.trim().split("\\.");
        if (parts.length != 6 || !PREFIX.equals(parts[0])) {
            throw deny("입장권 코드가 아니에요.");
        }
        String grantId = parts[1], counterText = parts[2], timeText = parts[3], nonce = parts[4], mac = parts[5];
        if (grantId.length() > 32 || nonce.length() > 32 || mac.length() != 32) {
            throw deny("입장권 코드가 아니에요.");
        }
        Grant grant = grants.lockById(grantId).orElseThrow(() -> deny("만료된 코드예요. 다시 인증해 주세요."));
        if (grant.consumed()) throw deny("이미 사용한 코드예요.");
        // A superseded grant is dead online, but an offline capture of it is still a
        // movement that happened.
        if (!captured && grant.revoked) throw deny("만료된 코드예요. 다시 인증해 주세요.");
        if (!captured && grant.expired()) throw deny("코드 유효 시간이 지났어요. 다시 인증해 주세요.");

        long counter, seconds;
        try {
            counter = Long.parseLong(counterText);
            seconds = Long.parseLong(timeText, 36);
        } catch (NumberFormatException malformed) {
            throw deny("입장권 코드가 아니에요.");
        }
        if (!Secrets.constantEquals(mac, Secrets.macShort(grant.secret,
                grantId + "|" + counterText + "|" + timeText + "|" + nonce))) {
            throw deny("코드 서명이 올바르지 않아요.");
        }
        // The phone mints against server time - it is handed serverTime with the grant -
        // so a code from the past is an old code, not a slow clock. It may live one
        // rotation plus the time a scan takes; the code the screen just replaced must
        // not still open a gate, which is the whole point of rotating.
        long now = Instant.now().getEpochSecond();
        if (!captured && now - seconds > properties.getCodePeriodSeconds() + SCAN_GRACE_SECONDS) {
            throw deny("지난 코드예요. 화면의 새 코드를 보여 주세요.");
        }
        // Ahead of the server is the direction a mis-set device clock shows, and nothing
        // is gained by accepting a code minted in the future.
        if (seconds - now > properties.getClockSkewSeconds()) {
            throw deny("코드 시각이 올바르지 않아요. 화면을 새로 고쳐 주세요.");
        }
        if (captured) {
            // A capture is exempt from the live window, not from time altogether. The
            // signed timestamp has to fall inside the grant's own life - a phone only
            // mints while its grant is open - and be recent enough that a queue cannot
            // replay movements from hours ago into the current presence state.
            long issued = grant.issuedAt.toInstant().getEpochSecond();
            long expires = grant.expiresAt.toInstant().getEpochSecond();
            if (seconds < issued - properties.getClockSkewSeconds()
                    || seconds > expires + properties.getCodePeriodSeconds() + SCAN_GRACE_SECONDS) {
                throw deny("코드 시각이 입장권 인증 시간과 맞지 않아요.");
            }
            if (now - seconds > properties.getOfflineMaxMinutes() * 60L) {
                throw deny("오프라인 기록이 너무 오래되었어요.");
            }
        }
        if (counter <= grant.lastCounter) throw deny("이미 지난 코드예요.");
        if (!nonces.tryUse(nonce)) throw deny("이미 사용한 코드예요.");
        return new Verified(grant, counter, Instant.ofEpochSecond(seconds));
    }

    public void consume(Grant grant, long counter) {
        grants.updateCounter(grant.id, counter);
        grants.consume(grant.id);
    }

    public void revokeFor(long ticketId) {
        grants.revokeOpenGrants(ticketId);
    }

    private ResponseStatusException deny(String message) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, message);
    }
}
