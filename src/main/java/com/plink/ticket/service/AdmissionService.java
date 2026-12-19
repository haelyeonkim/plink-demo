package com.plink.ticket.service;

import com.plink.ticket.model.EventSession;
import com.plink.ticket.model.Gate;
import com.plink.ticket.model.Grant;
import com.plink.ticket.model.Presence;
import com.plink.ticket.model.Ticket;
import com.plink.ticket.repository.AdmissionRepository;
import com.plink.ticket.repository.EventSessionRepository;
import com.plink.ticket.repository.GateRepository;
import com.plink.ticket.repository.PresentationRepository;
import com.plink.ticket.repository.TicketRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Turns a scanned code into a movement in the admission ledger.
 *
 * <p>Re-entry replaces "one ticket, one admission" with a presence invariant: IN only
 * succeeds from OUTSIDE and OUT only from INSIDE, and every transition is serialised by
 * a row lock. That is what keeps a forwarded QR useless - the ticket is already INSIDE,
 * so a second entry cannot happen while the holder is in the venue.
 */
@Service
public class AdmissionService {

    private final TicketRepository tickets;
    private final EventSessionRepository sessions;
    private final AdmissionRepository admissions;
    private final PresentationRepository grants;
    private final GateRepository gates;
    private final PresentationService presentations;
    private final TicketService ticketService;
    private final CouponService coupons;
    private final com.plink.ticket.config.TicketProperties properties;

    public AdmissionService(TicketRepository tickets, EventSessionRepository sessions,
            AdmissionRepository admissions, PresentationRepository grants, GateRepository gates,
            PresentationService presentations, TicketService ticketService, CouponService coupons,
            com.plink.ticket.config.TicketProperties properties,
            com.plink.ticket.live.LiveEvents live, com.plink.ticket.live.LiveSnapshots snapshots,
            com.plink.ticket.schedule.ScheduleService schedule) {
        this.schedule = schedule;
        this.coupons = coupons;
        this.properties = properties;
        this.live = live;
        this.snapshots = snapshots;
        this.tickets = tickets;
        this.sessions = sessions;
        this.admissions = admissions;
        this.grants = grants;
        this.gates = gates;
        this.presentations = presentations;
        this.ticketService = ticketService;
    }

    private final com.plink.ticket.live.LiveEvents live;
    private final com.plink.ticket.live.LiveSnapshots snapshots;
    private final com.plink.ticket.schedule.ScheduleService schedule;

    /**
     * Tells whoever is watching. Published after the ledger row exists, so a listener
     * that reacts by asking the server anything reads the same world the event describes.
     */
    private void announce(Ticket ticket, EventSession session, String outcome, String direction,
            Gate gate) {
        java.util.Map<String, Object> movement = new java.util.LinkedHashMap<>();
        movement.put("ticketId", ticket.id);
        movement.put("ticketRef", ticket.ticketRef);
        movement.put("seat", ticket.seat);
        movement.put("outcome", outcome);
        movement.put("direction", direction);
        movement.put("gateId", gate == null ? null : gate.id);
        movement.put("gateLabel", gate == null ? null : gate.label);
        movement.put("zone", gate == null ? null : gate.zone);
        movement.put("at", java.time.Instant.now().toString());
        live.publishForTicket(session.id, ticket.id, "MOVEMENT", movement);
        live.publishForTicket(session.id, ticket.id, "PRESENCE", snapshots.presence(ticket.id));
        live.publish(session.id, "CROWDING", snapshots.crowding(session.id));
        live.publishToConsoles(session.id, "OCCUPANCY", snapshots.occupancy(session.id));
    }

    @Transactional
    public Map<String, Object> admit(Gate gate, String code, String method) {
        // Ticket before grant, the order every path takes (see ticketNamedBy).
        presentations.ticketNamedBy(code).ifPresent(tickets::lockById);
        PresentationService.Verified verified = presentations.verify(code);
        Grant grant = verified.grant;
        if (grant.forCoupon()) throw deny("쿠폰 QR이에요. 입장권 화면의 입장·퇴장 QR을 보여 주세요.");

        Ticket ticket = tickets.lockById(grant.ticketId)
            .orElseThrow(() -> deny("입장권을 찾을 수 없어요."));
        return move(gate, ticket, grant.direction, method, grant.id,
            () -> presentations.consume(grant, verified.counter));
    }

    /**
     * A face the terminal matched, moved through the same rules as a scan. The ticket is
     * locked here, in this transaction: locked before it, the lock ended with the read,
     * and a revoke - or a second camera admitting the same face - could land between
     * the read and the move, which is also how a welcome coupon was handed over twice.
     */
    @Transactional
    public Map<String, Object> admitFace(Gate gate, long ticketId) {
        Ticket ticket = tickets.lockById(ticketId)
            .orElseThrow(() -> deny("입장권을 찾을 수 없어요."));
        return move(gate, ticket, null, "FACE", null, () -> { });
    }

    /**
     * The movement itself, shared by every entry track. The QR path arrives here after
     * code verification, the face path after a 1:1 confirmation.
     *
     * @param requestedDirection what the holder asked for, or null to let the terminal decide
     * @param onAccepted runs inside the transaction once the movement is allowed
     */
    @Transactional
    public Map<String, Object> move(Gate gate, Ticket ticket, String requestedDirection, String method,
            String grantId, Runnable onAccepted) {
        return move(gate, ticket, requestedDirection, method, grantId, onAccepted, null);
    }

    /**
     * @param capturedAt when an offline terminal read the code, or null for a movement
     *     happening now. A replayed movement is judged at the time it happened - the
     *     re-entry window, the day's closing time and the schedule are about that moment,
     *     not about when the terminal found the network again - and is recorded at it.
     */
    @Transactional
    public Map<String, Object> move(Gate gate, Ticket ticket, String requestedDirection, String method,
            String grantId, Runnable onAccepted, Instant capturedAt) {
        // Revoked first: a switched-off ticket is no longer BOUND either, and calling it
        // unregistered sent the operator - and the offline conflict queue - the wrong way.
        if (ticket.revoked()) throw deny("사용할 수 없는 입장권이에요.");
        if (!ticket.bound()) throw deny("등록이 완료되지 않은 입장권이에요.");
        if (ticket.sessionId != gate.sessionId) throw deny("다른 이벤트의 입장권이에요.");

        EventSession session = sessions.findById(ticket.sessionId)
            .orElseThrow(() -> deny("이벤트 정보를 찾을 수 없어요."));
        Presence presence = presence(ticket);
        Instant now = judgedAt(capturedAt, presence);
        // Null writes the database's own now, as a live movement always has.
        Timestamp at = capturedAt == null ? null : Timestamp.from(now);
        String direction = resolveDirection(gate, requestedDirection, presence);

        // A face read is passive: nobody chose a direction, they were in front of the
        // camera. On a two-way door that must never be read as leaving - someone inside
        // who lingers by the door or walks past it again would be signed out without
        // going anywhere, and their next real exit refused. So a face only ever brings
        // somebody in, and for a holder already inside it is a repeat, not a verdict.
        // Exits there are made with a QR, where the holder says which way they are going.
        // An entry that would close a forgotten exit (a new day, or LENIENT after the
        // auto-exit window) is still an arrival, and goes on as one below.
        if (requestedDirection == null && gate.bidirectional() && presence.inside()
                && !dayChanged(session, presence, now) && !forgiveDue(session, presence, now)) {
            onAccepted.run();
            ledger(ticket.id, session.id, "IN", gate.id, method, "DUPLICATE",
                "얼굴 인식: 이미 장내 (양방향 단말은 얼굴로 퇴장 처리하지 않음)", grantId, at);
            announce(ticket, session, "DUPLICATE", "IN", gate);
            return result("DUPLICATE", "IN", ticket, session, presence,
                "이미 장내에 있어요. 퇴장은 QR로 해 주세요.");
        }

        // Coming in is for the days this ticket admits, while the event runs; going out
        // is never refused.
        if ("IN".equals(direction)) {
            java.util.Optional<String> refused = schedule.refusal(session, ticket, now);
            if (refused.isPresent()) throw deny(refused.get());
        }

        // An accidental second read must not toggle the state: a face passing the camera
        // twice in a second is one arrival, not an arrival and a departure.
        //
        // That is a face's problem only. A QR code is spent by its first scan, so reading
        // the same screen again is refused as a used code before it gets here; a QR that
        // does reach this point was opened afresh, with a passkey, and says which way its
        // holder is going. One the state already contradicts - a second entry for a
        // ticket that is inside - is the shared-code shape the presence rule exists to
        // stop, so it is refused below and recorded as a refusal rather than shown as a
        // repeat. A direction that changes the state is honoured even seconds after the
        // last move: walking straight back out used to be swallowed here, leaving the
        // ticket INSIDE and the phone still offering only "exit".
        boolean accidental = requestedDirection == null;
        if (accidental && presence.lastEventAt != null && gate.id.equals(presence.lastGateId)
                && presence.lastEventAt.toInstant().isAfter(now.minusSeconds(session.reentryCooldownSeconds))) {
            onAccepted.run();
            ledger(ticket.id, session.id, direction, gate.id, method, "DUPLICATE",
                "쿨다운 내 재스캔", grantId, at);
            announce(ticket, session, "DUPLICATE", direction, gate);
            return result("DUPLICATE", direction, ticket, session, presence, "방금 처리된 입장권이에요.");
        }

        String note = "IN".equals(direction)
            ? enter(ticket, session, presence, gate, method, now, at)
            : exit(ticket, session, presence, gate, at);

        onAccepted.run();
        gates.touch(gate.id);
        ledger(ticket.id, session.id, direction, gate.id, method,
            "IN".equals(direction) ? "ADMITTED" : "EXITED", note, grantId, at);

        // A door set to give something on the way in gives it now, in the same
        // transaction: an entry that rolls back takes the welcome drink with it.
        List<String> granted = "IN".equals(direction) ? coupons.autoGrantOnEntry(gate, ticket) : List.of();
        Presence updated = admissions.find(ticket.id).orElse(presence);
        announce(ticket, session, "IN".equals(direction) ? "ADMITTED" : "EXITED", direction, gate);
        Map<String, Object> body = result("IN".equals(direction) ? "ADMITTED" : "EXITED", direction, ticket,
            session, updated, null);
        if (!granted.isEmpty()) body.put("granted", granted);
        return body;
    }

    /**
     * The moment a movement is judged at. Live, it is now. Replayed, it is when the
     * terminal read the code, but never before the last movement the ledger already
     * holds for the ticket - the state being changed is that one's, and a movement
     * cannot be placed behind it - and never in the future.
     */
    private static Instant judgedAt(Instant capturedAt, Presence presence) {
        Instant now = Instant.now();
        if (capturedAt == null) return now;
        Instant at = capturedAt.isAfter(now) ? now : capturedAt;
        if (presence.lastEventAt != null && at.isBefore(presence.lastEventAt.toInstant())) {
            at = presence.lastEventAt.toInstant();
        }
        return at;
    }

    /** One ledger row; a replayed one is marked offline and dated to when it happened. */
    private void ledger(long ticketId, long sessionId, String direction, String gateId, String method,
            String outcome, String reason, String grantId, Timestamp at) {
        if (at == null) {
            admissions.append(ticketId, sessionId, direction, gateId, method, outcome, reason, grantId);
        } else {
            admissions.appendCaptured(ticketId, sessionId, direction, gateId, method, outcome, reason,
                grantId, at);
        }
    }

    /**
     * Whether the venue's day has turned since this ticket came in. A multi-day ticket
     * whose holder never scanned out cannot still be "inside" the next day: nobody stays
     * in the venue overnight. The venue's day, which is the one a visitor means by
     * "yesterday".
     */
    private boolean dayChanged(EventSession session, Presence presence, Instant now) {
        return presence.insideSince != null && VenueDay.changed(
            presence.insideSince.toInstant(), now, properties.venueZoneId(), session.dayCloseHour);
    }

    /** Whether the policy forgives this ticket's missing exit now: not STRICT, and inside for hours. */
    private static boolean forgiveDue(EventSession session, Presence presence, Instant now) {
        String policy = session.unmatchedExit == null ? "LENIENT" : session.unmatchedExit;
        return !"STRICT".equals(policy) && presence.insideSince != null && presence.insideSince.toInstant()
            .isBefore(now.minus(session.autoExitAfterMinutes, ChronoUnit.MINUTES));
    }

    private String enter(Ticket ticket, EventSession session, Presence presence, Gate gate,
            String method, Instant now, Timestamp at) {
        String note = null;
        boolean overnight = false;
        if (presence.inside()) {
            // A ticket that is already INSIDE is the anti-sharing invariant doing its job:
            // a forwarded code cannot walk a second person in. Forgiving an unmatched exit
            // must therefore be time-gated, never immediate - otherwise the lenient policy
            // would hand the attack a way through. Only after the holder has plausibly been
            // gone for hours is an implicit exit the honest reading.
            String policy = session.unmatchedExit == null ? "LENIENT" : session.unmatchedExit;
            // Refusing a holder at the door on day two is the wrong answer to a missed exit
            // scan, so the calendar day is forgiven even under STRICT, which only governs
            // the same day.
            boolean dayChanged = dayChanged(session, presence, now);
            if (!dayChanged && !forgiveDue(session, presence, now)) {
                throw deny("이미 장내에 있는 입장권이에요. 퇴장을 먼저 처리하거나 안내 데스크에서 확인해 주세요.");
            }
            String correction = dayChanged ? "날짜 변경" : policy;
            admissions.markOutside(ticket.id, gate.id, at);
            ledger(ticket.id, session.id, "OUT", gate.id, method, "EXITED",
                "짝 없는 퇴장 보정 (" + correction + ")", null, at);
            presence = admissions.find(ticket.id).orElse(presence);
            note = "짝 없는 퇴장 보정 후 입장 (" + correction + ")";
            overnight = dayChanged;
        }
        if (session.gateOpensAt != null && now.isBefore(session.gateOpensAt.toInstant())) {
            throw deny("입장 시작 시간 전이에요.");
        }
        if (session.faceRequired && !"FACE".equals(method) && !"STAFF".equals(method)) {
            throw deny("이 이벤트는 얼굴 인식으로만 입장할 수 있어요.");
        }
        boolean newDay = overnight || startsNewDay(session, presence, now);
        if (presence.entryCount > 0 && !newDay) {
            // Requiring a face only for re-entry is the cheapest control that actually
            // stops a ticket being passed around between entries.
            if (session.reentryRequiresFace && !"FACE".equals(method) && !"STAFF".equals(method)) {
                throw deny("재입장은 얼굴 인식으로만 가능해요.");
            }
            if (!session.reentryAllowed()) throw deny("재입장이 허용되지 않는 이벤트예요.");
            if (session.reentryLimited() && presence.reentryCount >= session.reentryMax) {
                throw deny("재입장 횟수를 모두 사용했어요.");
            }
            if (presence.lastExitAt != null && now.isAfter(
                    presence.lastExitAt.toInstant().plus(session.reentryGraceMinutes, ChronoUnit.MINUTES))) {
                throw deny("재입장 유효 시간이 지났어요.");
            }
        }
        admissions.markInside(ticket.id, presence.entryCount + 1, reentriesAfterEntry(presence, newDay), gate.id, at);
        return note;
    }

    /**
     * Whether an entry now is the first of a new venue day rather than a return.
     *
     * <p>Re-entry rules - the grace window, the count, DISABLED - describe stepping out
     * and back in during one day. On a multi-day event the holder who left last night
     * is arriving, not returning: measuring them against last night's exit refused them
     * at the door while someone who never scanned out got in.
     */
    private boolean startsNewDay(EventSession session, Presence presence, Instant now) {
        return presence.lastExitAt != null && VenueDay.changed(
            presence.lastExitAt.toInstant(), now, properties.venueZoneId(), session.dayCloseHour);
    }

    /** The re-entry count an entry leaves behind: a new day starts its own allowance. */
    private static int reentriesAfterEntry(Presence presence, boolean newDay) {
        if (newDay) return 0;
        return presence.reentryCount + (presence.entryCount > 0 ? 1 : 0);
    }

    private String exit(Ticket ticket, EventSession session, Presence presence, Gate gate, Timestamp at) {
        if (!presence.inside()) throw deny("장내 입장 기록이 없어요.");
        admissions.markOutside(ticket.id, gate.id, at);
        return null;
    }

    /**
     * Direction is decided by the terminal, never claimed by the QR. A bidirectional
     * terminal checks the direction a holder's code asks for against the ticket's
     * presence state. A face read there asks for nothing and says nothing about which
     * way its owner is going, so it is only ever an entry (see {@link #move}).
     */
    private String resolveDirection(Gate gate, String requested, Presence presence) {
        if (!gate.bidirectional()) {
            if (requested != null && !requested.equals(gate.direction)) {
                throw deny("IN".equals(gate.direction)
                    ? "입장 게이트예요. 입장하기로 다시 시도해 주세요."
                    : "퇴장 게이트예요. 퇴장하기로 다시 시도해 주세요.");
            }
            return gate.direction;
        }
        if (requested == null) return "IN";
        String inferred = presence.inside() ? "OUT" : "IN";
        if (requested != null && !requested.equals(inferred)) {
            throw deny(presence.inside()
                ? "이미 장내에 있어요. 퇴장하기로 다시 시도해 주세요."
                : "장내 기록이 없어요. 입장하기로 다시 시도해 주세요.");
        }
        return inferred;
    }

    private Presence presence(Ticket ticket) {
        return admissions.lock(ticket.id).orElseGet(() -> {
            admissions.create(ticket.id, ticket.sessionId);
            return admissions.lock(ticket.id).orElseThrow(() -> deny("입장 상태를 확인할 수 없어요."));
        });
    }

    /**
     * Denials are evidence too, so they are appended in their own transaction.
     *
     * <p>The row always belongs to the gate's own event. The code was refused, so nothing
     * in it is verified: a ticket from another event named by it is not attributed, or
     * any terminal could write refusals into an event it has nothing to do with.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordDenied(Gate gate, String code, String method, String reason) {
        Long ticketId = null;
        String grantId = null;
        String[] parts = code == null ? new String[0] : code.trim().split("\\.");
        if (parts.length == 6) {
            grantId = parts[1].length() <= 32 ? parts[1] : null;
            if (grantId != null) {
                Grant grant = grants.findById(grantId).orElse(null);
                if (grant != null && tickets.findById(grant.ticketId)
                        .filter(t -> t.sessionId == gate.sessionId).isPresent()) {
                    ticketId = grant.ticketId;
                } else {
                    grantId = null;
                }
            }
        }
        admissions.append(ticketId, gate.sessionId, null, gate.id, method, "DENIED", trim(reason), grantId);
    }

    /**
     * Staff correction from the console. The ledger is append-only, so a fix is a new
     * entry carrying who made it and why - never an edit of what the gate recorded.
     *
     * <p>It takes the same locks, in the same order, as a scan: a correction landing
     * while the holder is at a gate queues behind it rather than reading a state that
     * is about to change. A correction that would change nothing is refused, so it can
     * neither inflate the entry count nor leave a ledger row saying something happened.
     */
    @Transactional
    public Map<String, Object> staffMove(long ticketId, String direction, String reason, String operator) {
        Ticket ticket = tickets.lockById(ticketId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "입장권을 찾을 수 없어요."));
        EventSession session = sessions.findById(ticket.sessionId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "이벤트를 찾을 수 없어요."));
        Presence presence = presence(ticket);
        if ("IN".equals(direction)) {
            // Taking someone out is always allowed - revoking does not eject anybody -
            // but walking a switched-off ticket in is what that state exists to stop.
            if (ticket.revoked()) throw conflict("비활성화된 입장권은 입장 처리할 수 없어요.");
            if (presence.inside()) throw conflict("이미 장내에 있는 입장권이에요.");
            boolean newDay = startsNewDay(session, presence, Instant.now());
            admissions.markInside(ticket.id, presence.entryCount + 1, reentriesAfterEntry(presence, newDay), null);
        } else {
            if (!presence.inside()) throw conflict("장내에 있지 않은 입장권이에요.");
            admissions.markOutside(ticket.id, null);
        }
        String outcome = "IN".equals(direction) ? "ADMITTED" : "EXITED";
        admissions.appendDetailed(ticket.id, ticket.sessionId, direction, null, "STAFF", outcome, reason,
            null, operator, false, false);
        announce(ticket, session, outcome, direction, null);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("direction", direction);
        result.put("operator", operator);
        result.put("inside", "IN".equals(direction));
        return result;
    }

    private static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    private Map<String, Object> result(String outcome, String direction, Ticket ticket, EventSession session,
            Presence presence, String message) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("outcome", outcome);
        body.put("direction", direction);
        body.put("ticketRef", ticket.ticketRef);
        body.put("seat", ticket.seat);
        body.put("tier", ticket.tier);
        body.put("holderEmailMasked", TicketService.mask(ticket.holderEmail));
        body.put("inside", presence.inside());
        body.put("entryCount", presence.entryCount);
        body.put("reentryRemaining", ticketService.reentryRemaining(session, presence));
        if (message != null) body.put("message", message);
        return body;
    }

    private static String trim(String reason) {
        if (reason == null) return null;
        return reason.length() > 200 ? reason.substring(0, 200) : reason;
    }

    private ResponseStatusException deny(String message) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, message);
    }
}
