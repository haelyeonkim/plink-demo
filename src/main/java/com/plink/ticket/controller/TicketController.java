package com.plink.ticket.controller;

import com.plink.activity.Activity;
import com.plink.activity.ActivityLog;
import com.plink.ticket.face.FaceService;
import com.plink.ticket.model.Ticket;
import com.plink.ticket.service.TicketPasskeyService;
import com.plink.ticket.service.TicketService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;

import java.util.Collections;
import java.util.Map;

/**
 * The holder-facing ticket URL: {@code /tickets/{sessionId}/{personalToken}}.
 *
 * <p>The token identifies the ticket and, before it is claimed, is a bearer secret.
 * Everything after the claim requires the bound passkey, so the URL alone opens nothing.
 */
@RestController
@RequestMapping("/api/tickets/{sessionId}/{token}")
public class TicketController {
    private final TicketService tickets;
    private final TicketPasskeyService passkeyService;
    private final FaceService faces;
    private final com.plink.ticket.repository.AdmissionRepository admissions;
    private final com.plink.ticket.live.LiveSnapshots snapshots;
    private final com.plink.ticket.service.CouponService coupons;

    public TicketController(TicketService tickets, TicketPasskeyService passkeyService,
            FaceService faces,
            com.plink.ticket.repository.AdmissionRepository admissions,
            com.plink.ticket.live.LiveSnapshots snapshots, com.plink.ticket.service.CouponService coupons) {
        this.coupons = coupons;
        this.admissions = admissions;
        this.snapshots = snapshots;
        this.tickets = tickets;
        this.passkeyService = passkeyService;
        this.faces = faces;
    }

    @GetMapping
    public Map<String, Object> view(@PathVariable long sessionId, @PathVariable String token,
            HttpServletRequest request) {
        TicketService.Resolved resolved = tickets.resolve(sessionId, token);
        boolean viewer = passkeyService.canView(request.getSession(false), resolved.ticket);
        ActivityLog.emit(Activity.of(Activity.VIEW, "ticket.page").session(sessionId).ticket(resolved.ticket.id)
            .result(resolved.ticket.claimed() ? (viewer ? "holder" : "locked") : "unclaimed")
            .summary(resolved.ticket.ticketRef).put("status", resolved.ticket.status)
            .put("viewer", viewer));
        Map<String, Object> view = tickets.view(resolved, viewer);
        String suggest = passkeyService.suggestion(resolved.ticket);
        if (suggest != null) {
            view = new java.util.LinkedHashMap<>(view);
            view.put("suggest", suggest);
        }
        return view;
    }

    /** A registered ticket's details are for the browser that answered its passkey. */
    private void requireViewer(TicketService.Resolved resolved, HttpServletRequest request) {
        requireViewer(resolved, request.getSession(false));
    }

    private void requireViewer(TicketService.Resolved resolved, HttpSession session) {
        if (resolved.ticket.claimed() && !passkeyService.canView(session, resolved.ticket)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "패스키로 본인 확인을 먼저 해 주세요.");
        }
    }

    /**
     * Registration options when unclaimed, assertion options once bound. The intent says
     * what the assertion is for: opening a QR, or only proving the ticket is theirs.
     */
    @PostMapping("/passkey/options")
    public Map<String, Object> options(@PathVariable long sessionId, @PathVariable String token,
            @RequestBody(required = false) Map<String, String> body, HttpSession session) {
        TicketService.Resolved resolved = tickets.resolve(sessionId, token);
        Map<String, String> input = body == null ? Map.of() : body;
        // "choice": "existing" answers a passkey the visitor already has, to claim an unclaimed ticket.
        return passkeyService.start(resolved, input.get("intent"), input.get("direction"),
            input.get("choice"), session,
            decimal(input.get("lat")), decimal(input.get("lon")), decimal(input.get("accuracy")));
    }

    /** Binds the passkey, or issues a presentation grant. */
    @PostMapping("/passkey/finish")
    public Map<String, Object> finish(@PathVariable long sessionId, @PathVariable String token,
            @RequestBody JsonNode credential, HttpSession session, HttpServletRequest request) {
        TicketService.Resolved resolved = tickets.resolve(sessionId, token);
        return passkeyService.finish(resolved, credential, session,
            request.getRemoteAddr(), trim(request.getHeader("User-Agent")));
    }

    /**
     * The entry or exit code, for a holder whose passkey has already opened this ticket on
     * this browser: one check at the door of the page, not one per code.
     */
    @PostMapping("/present")
    public Map<String, Object> present(@PathVariable long sessionId, @PathVariable String token,
            @RequestBody(required = false) Map<String, String> body, HttpSession session) {
        TicketService.Resolved resolved = tickets.resolve(sessionId, token);
        if (!resolved.ticket.claimed()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "입장권 등록을 먼저 완료해 주세요.");
        }
        requireViewer(resolved, session);
        Map<String, String> input = body == null ? Map.of() : body;
        return passkeyService.presentForViewer(resolved.ticket, input.get("direction"),
            decimal(input.get("lat")), decimal(input.get("lon")), decimal(input.get("accuracy")));
    }

    /** One coupon's own code, to show at its booth. Opened like the entry code, without a fresh passkey. */
    @PostMapping("/coupons/{couponId}/present")
    public Map<String, Object> presentCoupon(@PathVariable long sessionId, @PathVariable String token,
            @PathVariable long couponId, HttpSession session) {
        TicketService.Resolved resolved = tickets.resolve(sessionId, token);
        if (!resolved.ticket.claimed() || resolved.ticket.revoked()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "입장권 등록을 먼저 완료해 주세요.");
        }
        requireViewer(resolved, session);
        return coupons.openCode(resolved.ticket, couponId);
    }

    /**
     * Lost or replaced device. One passkey per URL is an invariant, so recovery does not
     * add a second credential: it drops the binding and rotates the token, which kills
     * the old URL and mails a fresh one.
     */
    @PostMapping("/recover")
    public Map<String, Object> recover(@PathVariable long sessionId, @PathVariable String token,
            @RequestBody(required = false) Map<String, String> body, HttpSession session) {
        TicketService.Resolved resolved = tickets.resolve(sessionId, token);
        // On the registered phone the passkey has answered; on a new one, the email or the
        // phone the ticket went to is typed back. Either way the new link goes only there.
        Ticket ticket = resolved.ticket;
        if (!passkeyService.canView(session, ticket)) {
            String mismatch = TicketService.contactMismatch(body == null ? null : body.get("contact"),
                ticket.holderEmail != null ? ticket.holderEmail : ticket.issuedToEmail, ticket.phone);
            if (mismatch != null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, mismatch);
        }
        return tickets.reissue(ticket);
    }

    /**
     * How busy each place is, for the holder standing in the queue.
     *
     * <p>Counts come from the gates - what walked in through a zone's terminals minus
     * what walked back out - so they describe crowds, never individuals. A place the
     * organiser has given a capacity reads against it; one without a capacity is read
     * against the busiest place, which ranks the doors without claiming a fullness.
     *
     * <p>The same snapshot the live socket pushes, so a holder polling and a holder
     * connected see one number rather than two that drift. Like that socket, a registered
     * ticket shows it only to the browser that answered its passkey, not to whoever was
     * forwarded the link.
     */
    @GetMapping("/crowding")
    public Map<String, Object> crowding(@PathVariable long sessionId, @PathVariable String token,
            HttpServletRequest request) {
        TicketService.Resolved resolved = tickets.resolve(sessionId, token);
        requireViewer(resolved, request);
        return snapshots.crowding(resolved.ticket.sessionId);
    }

    @GetMapping("/face")
    public Map<String, Object> faceStatus(@PathVariable long sessionId, @PathVariable String token,
            HttpServletRequest request) {
        TicketService.Resolved resolved = tickets.resolve(sessionId, token);
        requireViewer(resolved, request);
        return faces.status(resolved.ticket);
    }

    /**
     * Separate, explicit consent for a sensitive category of personal data. Refusing it
     * costs the holder nothing: the passkey track admits them just the same.
     */
    @PostMapping("/face/consent")
    public Map<String, Object> faceConsent(@PathVariable long sessionId, @PathVariable String token,
            @RequestBody Map<String, Object> body, HttpSession session) {
        TicketService.Resolved resolved = tickets.resolve(sessionId, token);
        // A face is a way through the door: only the holder's own phone may add or remove
        // one, whatever the claim policy lets the link alone do.
        requireViewer(resolved, session);
        String email = holderEmail(resolved);
        return faces.consent(resolved.ticket, email, Boolean.TRUE.equals(body.get("agreed")));
    }

    @PostMapping("/face/enroll")
    public Map<String, Object> faceEnroll(@PathVariable long sessionId, @PathVariable String token,
            @RequestBody Map<String, Object> body, HttpSession session) {
        TicketService.Resolved resolved = tickets.resolve(sessionId, token);
        requireViewer(resolved, session);
        return faces.enrol(resolved.ticket, Frames.decode(body.get("frames")));
    }

    @PostMapping("/face/withdraw")
    public Map<String, Object> faceWithdraw(@PathVariable long sessionId, @PathVariable String token,
            HttpSession session) {
        TicketService.Resolved resolved = tickets.resolve(sessionId, token);
        requireViewer(resolved, session);
        return faces.withdraw(resolved.ticket);
    }

    /** The address the ticket's face consent is recorded against: its holder's. */
    private static String holderEmail(TicketService.Resolved resolved) {
        return resolved.ticket.holderEmail != null ? resolved.ticket.holderEmail : resolved.ticket.issuedToEmail;
    }

    private static Double decimal(String value) {
        if (value == null || value.isBlank()) return null;
        try { return Double.valueOf(value); }
        catch (NumberFormatException ignored) { return null; }
    }

    private static String trim(String value) {
        if (value == null) return null;
        return value.length() > 255 ? value.substring(0, 255) : value;
    }
}
