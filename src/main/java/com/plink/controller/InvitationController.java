package com.plink.controller;

import com.plink.account.CurrentUser;
import com.plink.model.Invitation;
import com.plink.model.InvitationGuest;
import com.plink.service.InvitationService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** The console's invitations: written on their own, with their guests added to them directly. */
@RestController
@RequestMapping("/api/links/invitations")
public class InvitationController {
    private final InvitationService invitations;
    private final ZoneId venueZone;

    public InvitationController(InvitationService invitations,
            @Value("${plink.ticket.venue-zone:Asia/Seoul}") String venueZone) {
        this.invitations = invitations;
        this.venueZone = ZoneId.of(venueZone);
    }

    private static String owner(Authentication user) {
        return CurrentUser.of(user).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED)).subject;
    }

    @GetMapping
    public List<Map<String, Object>> list(Authentication user) { return invitations.summaries(owner(user)); }

    @GetMapping("/{id}")
    public Map<String, Object> detail(@PathVariable long id, Authentication user) {
        Invitation invitation = invitations.owned(id, owner(user));
        Map<String, Object> body = new LinkedHashMap<String, Object>();
        body.put("invitation", invitations.forOwner(invitation));
        body.put("guests", invitations.guestRows(invitation));
        return body;
    }

    @PostMapping
    public ResponseEntity<Map<String, Object>> create(@RequestBody Map<String, Object> req, Authentication user) {
        Invitation saved = invitations.save(owner(user), null, fields(req));
        return ResponseEntity.status(HttpStatus.CREATED).body(invitations.forOwner(saved));
    }

    @PutMapping("/{id}")
    /** Changes the invitation. With {"notifyGuests": true}, everyone still invited is mailed what changed. */
    public Map<String, Object> update(@PathVariable long id, @RequestBody Map<String, Object> req, Authentication user) {
        boolean notify = "true".equalsIgnoreCase(String.valueOf(req.get("notifyGuests")));
        InvitationService.Saved saved = invitations.save(owner(user), id, fields(req), notify);
        Map<String, Object> body = invitations.forOwner(saved.invitation());
        body.put("changed", saved.changed());
        body.put("notified", saved.notified());
        body.put("notifyFailed", saved.notifyFailed());
        return body;
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable long id, Authentication user) {
        invitations.delete(invitations.owned(id, owner(user)));
        return ResponseEntity.noContent().build();
    }

    /**
     * Issues entry tickets to every guest with a place who holds none yet, on the event the
     * invitation leads to: {"sessionId": n} attaches one, {"createEvent": true} makes one
     * from the invitation. Mails the tickets unless {"notify": false}. Issuing tickets is
     * the ticket console's business, so it takes the ticket scope as well.
     */
    @PostMapping("/{id}/tickets")
    public Map<String, Object> issueTickets(@PathVariable long id, @RequestBody(required = false) Map<String, Object> req,
            Authentication user) {
        Invitation invitation = invitations.owned(id, owner(user));
        if (!com.plink.config.SecurityConfig.grants(user, com.plink.account.AdminPrincipal.TICKETS, true)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "입장권을 발급하려면 입장권 관리 권한이 필요해요.");
        }
        Map<String, Object> body = req == null ? Map.of() : req;
        Long sessionId = null;
        if (body.get("sessionId") instanceof Number number) sessionId = number.longValue();
        boolean create = "true".equalsIgnoreCase(String.valueOf(body.get("createEvent")));
        boolean notify = !"false".equalsIgnoreCase(String.valueOf(body.get("notify")));
        InvitationService.TicketRun run = invitations.issueTickets(invitation, sessionId, create, notify);
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("sessionId", run.sessionId());
        result.put("sessionName", run.sessionName());
        result.put("issued", run.issued());
        result.put("restored", run.restored());
        result.put("linked", run.linked());
        result.put("mailFailed", run.mailFailed());
        result.put("failed", run.failed());
        return result;
    }

    /** Invites one person. Mails them unless the request says {"notify": false}. */
    @PostMapping("/{id}/guests")
    public ResponseEntity<Map<String, Object>> addGuest(@PathVariable long id, @RequestBody Map<String, Object> req,
            Authentication user) {
        Invitation invitation = invitations.owned(id, owner(user));
        boolean notify = !"false".equalsIgnoreCase(String.valueOf(req.get("notify")));
        InvitationService.Added added = invitations.addGuest(invitation, text(req.get("email")), text(req.get("label")), notify);
        Map<String, Object> body = invitations.guestRow(invitation, added.guest());
        body.put("deliveredVia", added.delivered() ? "EMAIL" : "LINK");
        // Asked to mail and it did not go: the console must say so, not just show the address.
        body.put("mailFailed", added.mailFailed());
        body.put("materialSkipped", added.materialSkipped());
        return ResponseEntity.status(HttpStatus.CREATED).body(body);
    }

    @PostMapping("/{id}/guests/bulk")
    public Map<String, Object> addGuests(@PathVariable long id, @RequestBody Map<String, Object> req, Authentication user) {
        Invitation invitation = invitations.owned(id, owner(user));
        boolean notify = !"false".equalsIgnoreCase(String.valueOf(req.get("notify")));
        return invitations.addGuests(invitation, req.get("rows") instanceof List<?> rows ? rows : null, notify);
    }

    @PostMapping("/{id}/guests/{guestId}/status")
    public Map<String, Object> setStatus(@PathVariable long id, @PathVariable long guestId,
            @RequestBody Map<String, Object> req, Authentication user) {
        Invitation invitation = invitations.owned(id, owner(user));
        boolean revoked = Boolean.TRUE.equals(req.get("revoked")) || "true".equalsIgnoreCase(String.valueOf(req.get("revoked")));
        InvitationGuest guest = invitations.setGuestRevoked(invitation, guestId, revoked);
        return invitations.guestRow(invitation, guest);
    }

    @PostMapping("/{id}/guests/{guestId}/resend")
    public Map<String, Object> resend(@PathVariable long id, @PathVariable long guestId, Authentication user) {
        Invitation invitation = invitations.owned(id, owner(user));
        return Map.of("delivered", invitations.resend(invitation, guestId));
    }

    @DeleteMapping("/{id}/guests/{guestId}")
    public ResponseEntity<Void> deleteGuest(@PathVariable long id, @PathVariable long guestId, Authentication user) {
        invitations.deleteGuest(invitations.owned(id, owner(user)), guestId);
        return ResponseEntity.noContent().build();
    }

    private Invitation fields(Map<String, Object> req) {
        Invitation fields = new Invitation();
        fields.eventTitle = text(req.get("eventTitle"));
        fields.startsAt = when(req.get("startsAt"), "행사 일시를 확인해 주세요.");
        fields.place = text(req.get("place"));
        fields.message = text(req.get("message"));
        fields.replyBy = when(req.get("replyBy"), "응답 마감을 확인해 주세요.");
        fields.duration = text(req.get("duration"));
        fields.fee = text(req.get("fee"));
        fields.admission = text(req.get("admission"));
        fields.contact = text(req.get("contact"));
        Object capacity = req.get("capacity");
        if (capacity instanceof Number number) fields.capacity = number.intValue();
        else if (capacity instanceof String raw && !raw.isBlank()) {
            try { fields.capacity = Integer.parseInt(raw.trim()); }
            catch (NumberFormatException e) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "정원은 숫자로 입력해 주세요."); }
        }
        Object link = req.get("linkId");
        if (link instanceof Number number) fields.linkId = number.longValue();
        else if (link instanceof String raw && !raw.isBlank()) {
            try { fields.linkId = Long.parseLong(raw.trim()); }
            catch (NumberFormatException e) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "함께 보낼 자료를 다시 골라 주세요."); }
        }
        if (req.get("notices") instanceof List<?> lines) {
            fields.notices = String.join("\n", lines.stream().filter(java.util.Objects::nonNull)
                .map(line -> line.toString().replace('\n', ' ')).toList());
        }
        return fields;
    }

    /** A time as the console sends it: an instant, or a local time on the venue's clock. */
    private Timestamp when(Object raw, String complaint) {
        if (raw == null || raw.toString().isBlank()) return null;
        String value = raw.toString().trim();
        try {
            return Timestamp.from(OffsetDateTime.parse(value).toInstant());
        } catch (DateTimeParseException notAnInstant) {
            try {
                return Timestamp.from(LocalDateTime.parse(value.replace(' ', 'T')).atZone(venueZone).toInstant());
            } catch (DateTimeParseException invalid) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, complaint);
            }
        }
    }

    private static String text(Object value) { return value == null ? null : value.toString(); }
}
