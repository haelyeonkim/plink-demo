package com.plink.ticket.controller;

import com.plink.ticket.model.EventSession;
import com.plink.ticket.model.Gate;
import com.plink.ticket.model.Presence;
import com.plink.ticket.model.Ticket;
import com.plink.ticket.model.TicketField;
import com.plink.ticket.repository.AdmissionRepository;
import com.plink.ticket.repository.CouponRepository;
import com.plink.ticket.repository.EventSessionRepository;
import com.plink.ticket.repository.GateRepository;
import com.plink.ticket.repository.TicketFieldRepository;
import com.plink.ticket.repository.TicketRepository;
import com.plink.ticket.repository.ZoneCapacityRepository;
import com.plink.ticket.live.LiveEvents;
import com.plink.ticket.live.LiveSnapshots;
import com.plink.ticket.service.GateAuthService;
import com.plink.ticket.service.GateSetupService;
import com.plink.ticket.service.Secrets;
import com.plink.ticket.service.TextCipher;
import com.plink.ticket.service.AdmissionService;
import com.plink.ticket.service.RevenueService;
import com.plink.ticket.service.TicketService;
import com.plink.account.CurrentUser;
import org.springframework.security.core.Authentication;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Organiser console. Requires an authenticated administrator session. */
@RestController
@RequestMapping("/api/admin")
public class TicketAdminController {
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(TicketAdminController.class);
    private final EventSessionRepository sessions;
    private final TicketRepository tickets;
    private final GateRepository gates;
    private final AdmissionRepository admissions;
    private final TicketService ticketService;
    private final GateAuthService gateAuth;
    private final AdmissionService admissionService;
    private final TextCipher cipher;
    private final GateSetupService gateSetup;
    private final ZoneCapacityRepository zoneCapacities;
    private final TicketFieldRepository fields;
    private final LiveEvents live;
    private final LiveSnapshots snapshots;
    private final com.plink.ticket.repository.BoothRepository booths;
    private final com.plink.ticket.repository.CouponRepository couponRepository;
    private final com.plink.ticket.service.CouponService coupons;
    private final com.plink.ticket.community.AdImageService adImages;
    private final com.plink.ticket.service.SessionPolicyService policies;
    private final com.plink.ticket.service.BoothManagerService boothManagers;
    private final com.plink.ticket.repository.InviteQuotaRepository inviteQuotas;
    private final com.plink.ticket.service.InviteService invites;
    private final com.plink.ticket.venue.VenueService venue;
    private final com.plink.ticket.repository.FaceRepository faceRows;
    private final com.plink.ticket.schedule.ScheduleService schedule;
    private final RevenueService revenue;
    private final com.plink.ticket.service.EventAccess eventAccess;

    public TicketAdminController(EventSessionRepository sessions, TicketRepository tickets, GateRepository gates,
            AdmissionRepository admissions, TicketService ticketService, GateAuthService gateAuth,
            AdmissionService admissionService, TextCipher cipher, GateSetupService gateSetup,
            ZoneCapacityRepository zoneCapacities, TicketFieldRepository fields,
            LiveEvents live, LiveSnapshots snapshots,
            com.plink.ticket.repository.BoothRepository booths,
            com.plink.ticket.repository.CouponRepository couponRepository,
            com.plink.ticket.service.CouponService coupons,
            com.plink.ticket.community.AdImageService adImages,
            com.plink.ticket.service.SessionPolicyService policies,
            com.plink.ticket.service.BoothManagerService boothManagers,
            com.plink.ticket.repository.InviteQuotaRepository inviteQuotas,
            com.plink.ticket.service.InviteService invites,
            com.plink.ticket.venue.VenueService venue,
            com.plink.ticket.repository.FaceRepository faceRows,
            com.plink.ticket.schedule.ScheduleService schedule,
            RevenueService revenue, com.plink.ticket.service.EventAccess eventAccess) {
        this.eventAccess = eventAccess;
        this.revenue = revenue;
        this.schedule = schedule;
        this.faceRows = faceRows;
        this.venue = venue;
        this.inviteQuotas = inviteQuotas;
        this.invites = invites;
        this.boothManagers = boothManagers;
        this.adImages = adImages;
        this.policies = policies;
        this.booths = booths;
        this.couponRepository = couponRepository;
        this.coupons = coupons;
        this.sessions = sessions;
        this.tickets = tickets;
        this.gates = gates;
        this.admissions = admissions;
        this.ticketService = ticketService;
        this.gateAuth = gateAuth;
        this.admissionService = admissionService;
        this.cipher = cipher;
        this.gateSetup = gateSetup;
        this.zoneCapacities = zoneCapacities;
        this.fields = fields;
        this.live = live;
        this.snapshots = snapshots;
    }

    /** The caller's own events; every event for an owner account. */
    @GetMapping("/sessions")
    public List<Map<String, Object>> listSessions(Authentication user) {
        // Issued, registered and inside for every event, counted together rather than one
        // event at a time.
        Map<Long, TicketRepository.ListCounts> counts = tickets.listCounts();
        TicketRepository.ListCounts none = new TicketRepository.ListCounts(0, 0, 0);
        List<Map<String, Object>> result = new ArrayList<>();
        for (EventSession session : eventAccess.visible(actor(user))) {
            Map<String, Object> row = describe(session);
            TicketRepository.ListCounts count = counts.getOrDefault(session.id, none);
            row.put("ticketCount", count.issued());
            row.put("boundCount", count.bound());
            row.put("insideCount", count.inside());
            result.add(row);
        }
        return result;
    }

    /** A new event, the caller's own. */
    @PostMapping("/sessions")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> createSession(@RequestBody Map<String, String> body, Authentication user) {
        String owner = actor(user).subject();
        String name = required(body.get("name"), "이벤트 이름을 입력해 주세요.");
        Timestamp startsAt = timestamp(body.get("startsAt"), "시작 시각을 ISO 형식으로 입력해 주세요.");
        Timestamp gateOpensAt = body.get("gateOpensAt") == null ? null
            : timestamp(body.get("gateOpensAt"), "개찰 시각을 ISO 형식으로 입력해 주세요.");
        long id = sessions.insert(name, body.get("venue"), startsAt, gateOpensAt, owner);
        return describe(ticketService.requireSession(id));
    }

    private static com.plink.ticket.service.EventAccess.Actor actor(Authentication user) {
        return com.plink.ticket.service.EventAccess.Actor.of(user)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }

    /**
     * The event itself: what it is called, where it is, when it starts and when the
     * doors open. A date moves more often than anyone plans for, and every issued
     * ticket keeps working across the change.
     */
    @PutMapping("/sessions/{id}")
    public Map<String, Object> updateSession(@PathVariable long id, @RequestBody Map<String, String> body,
            Authentication user) {
        Map<String, Object> result = updateSession(id, body);
        if (body.get("testEvent") != null) {
            // Marking an event as a test shows every recipient's address in full, so who
            // switched it, and which way, is written down.
            log.info("audit: event {} test_event={} by {}", id, result.get("testEvent"),
                CurrentUser.of(user).map(current -> current.email).orElse("unknown"));
        }
        return result;
    }

    public Map<String, Object> updateSession(long id, Map<String, String> body) {
        EventSession current = ticketService.requireSession(id);
        String name = required(body.get("name"), "이벤트 이름을 입력해 주세요.");
        Timestamp startsAt = body.get("startsAt") == null || body.get("startsAt").isBlank()
            ? current.startsAt
            : timestamp(body.get("startsAt"), "시작 시각을 ISO 형식으로 입력해 주세요.");
        Timestamp gateOpensAt = body.get("gateOpensAt") == null || body.get("gateOpensAt").isBlank()
            ? null
            : timestamp(body.get("gateOpensAt"), "입장 시각을 ISO 형식으로 입력해 주세요.");
        if (schedule.scheduled(id)) {
            // The days say when it starts and when each day's doors open.
            startsAt = current.startsAt;
            gateOpensAt = null;
        }
        if (gateOpensAt != null && gateOpensAt.after(startsAt)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "입장 시각은 시작 시각보다 앞서야 해요.");
        }
        String venue = body.get("venue") == null || body.get("venue").isBlank()
            ? null : body.get("venue").trim();
        sessions.updateDetails(id, name, venue, startsAt, gateOpensAt);
        // Left out, it stays as it was: an older console does not know the setting.
        if (body.get("testEvent") != null) sessions.updateTestEvent(id, "true".equals(body.get("testEvent")));
        return describe(ticketService.requireSession(id));
    }

    /** Re-entry and exit rules are session policy, editable while the event runs. */
    @PutMapping("/sessions/{id}/policy")
    public Map<String, Object> updatePolicy(@PathVariable long id, @RequestBody Map<String, Object> body) {
        // Checked whole, then written in one transaction; the phones watching hear about
        // new crowding levels only once they are saved.
        if (policies.update(id, body)) publishCrowding(id);
        return describe(ticketService.requireSession(id));
    }

    /**
     * Issues a ticket, mails the personal URL and, when a phone number is given, sends it
     * by SMS as well. The URL comes back once here: only its keyed hash is stored, so
     * this is the only moment it can be shown without minting a new one.
     *
     * <p>{@code "notify": false} sends nothing, for the operator handing the link over in
     * person - by its QR code at the desk. Left out, the ticket is sent as it always was.
     */
    @PostMapping("/sessions/{id}/tickets")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> issueTicket(@PathVariable long id, @RequestBody Map<String, Object> body) {
        boolean notify = !"false".equalsIgnoreCase(String.valueOf(body.get("notify")));
        Long price = priceOf(body);
        Map<String, Object> issued = ticketService.issue(id, text(body.get("email"), null), blankToNull(body.get("seat")),
            blankToNull(body.get("tier")), blankToNull(body.get("phone")), notify, fieldValues(id, body),
            passOf(id, body));
        if (price != null) revenue.record(((Number) issued.get("ticketId")).longValue(), price);
        return issued;
    }

    /**
     * The amount a row says this ticket sold for, read before anything is issued so a bad
     * amount refuses the row rather than leaving a ticket at the wrong price. Absent, the
     * event's price list decides.
     */
    private static Long priceOf(Map<String, Object> row) {
        Object raw = row.get("price") != null ? row.get("price")
            : row.get("입장료") != null ? row.get("입장료") : row.get("금액");
        return RevenueService.amount(raw);
    }

    /** The pass a row names: by id from the form, or by name from a spreadsheet's 입장권 종류 column. */
    private Long passOf(long sessionId, Map<String, Object> row) {
        Object raw = row.get("pass") != null ? row.get("pass") : row.get("입장권 종류");
        return schedule.resolvePass(sessionId, raw);
    }

    /**
     * What the organiser's own fields say for this ticket. A row may name them in a
     * nested "values" object or flat alongside the address, because a spreadsheet column
     * arrives flat and a form posts an object.
     */
    private Map<String, String> fieldValues(long sessionId, Map<String, Object> body) {
        Map<String, String> nested = body.get("values") instanceof Map<?, ?> map ? castRow(map).entrySet()
            .stream().collect(LinkedHashMap::new, (into, e) -> into.put(String.valueOf(e.getKey()),
                text(e.getValue(), null)), LinkedHashMap::putAll) : new LinkedHashMap<>();
        Map<String, String> values = new LinkedHashMap<>();
        for (TicketField field : fields.findBySession(sessionId)) {
            String value = nested.containsKey(field.label) ? nested.get(field.label)
                : blankToNull(body.get(field.label));
            if (value != null && !value.isBlank()) values.put(field.label, value.trim());
        }
        return values;
    }

    /**
     * Issues many tickets in one request, as a spreadsheet export arrives.
     *
     * <p>Each row stands alone: one bad address or a seat already taken is reported
     * against that row and the rest still go out. Failing the whole upload for one typo
     * would mean hand-editing a file of hundreds and starting again.
     */
    @PostMapping("/sessions/{id}/tickets/bulk")
    public Map<String, Object> issueTickets(@PathVariable long id, @RequestBody Map<String, Object> body) {
        ticketService.requireSession(id);
        Object rows = body.get("rows");
        if (!(rows instanceof List<?> list) || list.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "발급할 행이 없어요.");
        }
        if (list.size() > MAX_BULK_ROWS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "한 번에 " + MAX_BULK_ROWS + "행까지 올릴 수 있어요.");
        }
        boolean notify = !"false".equalsIgnoreCase(String.valueOf(body.get("notify")));
        List<Map<String, Object>> results = new ArrayList<>();
        int issued = 0;
        for (int index = 0; index < list.size(); index++) {
            Map<String, Object> row = list.get(index) instanceof Map<?, ?> map
                ? castRow(map) : Map.of();
            Map<String, Object> outcome = new LinkedHashMap<>();
            outcome.put("row", index + 1);
            outcome.put("email", text(row.get("email"), ""));
            try {
                Long price = priceOf(row);
                Map<String, Object> ticket = ticketService.issue(id, text(row.get("email"), null),
                    blankToNull(row.get("seat")), blankToNull(row.get("tier")),
                    blankToNull(row.get("phone")), notify, fieldValues(id, row), passOf(id, row));
                if (price != null) revenue.record(((Number) ticket.get("ticketId")).longValue(), price);
                outcome.put("ok", true);
                outcome.put("ticketId", ticket.get("ticketId"));
                outcome.put("ticketRef", ticket.get("ticketRef"));
                outcome.put("deliveredVia", ticket.get("deliveredVia"));
                issued++;
            } catch (ResponseStatusException refused) {
                outcome.put("ok", false);
                outcome.put("error", refused.getReason());
            } catch (RuntimeException failed) {
                outcome.put("ok", false);
                outcome.put("error", "발급하지 못했어요.");
            }
            results.add(outcome);
        }
        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("issued", issued);
        summary.put("failed", results.size() - issued);
        summary.put("results", results);
        return summary;
    }

    private static final int MAX_BULK_ROWS = 500;

    @SuppressWarnings("unchecked")
    private static Map<String, Object> castRow(Map<?, ?> row) { return (Map<String, Object>) row; }

    private static String blankToNull(Object value) {
        String text = value == null ? "" : value.toString().trim();
        return text.isEmpty() ? null : text;
    }

    /** The tickets a bulk action names, at most a few thousand. */
    private static List<Long> ticketIds(Map<String, Object> body) {
        List<Long> ids = new ArrayList<>();
        if (body != null && body.get("ticketIds") instanceof List<?> list) {
            for (Object value : list) {
                if (value instanceof Number number) ids.add(number.longValue());
            }
        }
        if (ids.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "입장권을 골라 주세요.");
        }
        if (ids.size() > 5000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "한 번에 5,000장까지 처리할 수 있어요.");
        }
        return ids;
    }

    /** Sends the chosen tickets their existing links again, without minting new ones. */
    @PostMapping("/sessions/{id}/tickets/resend")
    public Map<String, Object> resendLinks(@PathVariable long id, @RequestBody Map<String, Object> body) {
        // "first": the list was issued without mail and is being sent now, so it reads as
        // the ticket arriving rather than as a reminder.
        return ticketService.resendLinks(id, ticketIds(body), body != null && Boolean.TRUE.equals(body.get("first")));
    }

    /**
     * Switches the chosen tickets off, or back on; ones already that way are left alone.
     * Turning them on is refused whole if it would give an address a second live ticket.
     */
    @PostMapping("/sessions/{id}/tickets/status")
    public Map<String, Object> setTicketsStatus(@PathVariable long id, @RequestBody Map<String, Object> body) {
        ticketService.requireSession(id);
        return ticketService.setRevoked(id, ticketIds(body), Boolean.TRUE.equals(body.get("revoked")));
    }

    /**
     * Gives the chosen tickets an invite count of their own, or with null returns them to
     * their tier's. Invitees and tickets of other events are skipped.
     */
    @PostMapping("/sessions/{id}/tickets/invite-quota")
    public Map<String, Object> setTicketsInviteQuota(@PathVariable long id, @RequestBody Map<String, Object> body) {
        ticketService.requireSession(id);
        return invites.setQuotas(id, ticketIds(body), inviteQuota(body));
    }

    /** One ticket's own invite count, above or below its tier's; null returns it to the tier's. */
    @PutMapping("/tickets/{ticketId}/invite-quota")
    public Map<String, Object> setTicketInviteQuota(@PathVariable long ticketId,
            @RequestBody Map<String, Object> body) {
        return invites.setQuota(ticketId, inviteQuota(body));
    }

    /** The count a body names: a whole number, or null for the tier's. Left out is a mistake, not a reset. */
    private static Integer inviteQuota(Map<String, Object> body) {
        if (body == null || !body.containsKey("quota")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "초대 인원을 입력해 주세요.");
        }
        Object value = body.get("quota");
        if (value == null) return null;
        if (value instanceof Integer || value instanceof Long || value instanceof Short) {
            long number = ((Number) value).longValue();
            if (number >= Integer.MIN_VALUE && number <= Integer.MAX_VALUE) return (int) number;
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
            "초대 인원은 0에서 " + com.plink.ticket.service.InviteService.MAX_QUOTA + "명 사이여야 해요.");
    }

    /**
     * Which addresses in a list about to be uploaded already hold a ticket here, so the
     * operator sees it before sending rather than as failed rows after.
     */
    @PostMapping("/sessions/{id}/tickets/check")
    public Map<String, Object> checkEmails(@PathVariable long id, @RequestBody Map<String, Object> body) {
        ticketService.requireSession(id);
        List<String> emails = new ArrayList<>();
        if (body.get("emails") instanceof List<?> list) {
            for (Object value : list) if (value != null) emails.add(String.valueOf(value));
        }
        if (emails.size() > 20000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "한 번에 20,000건까지 확인할 수 있어요.");
        }
        return Map.of("issued", new ArrayList<>(tickets.liveEmailsAmong(id, emails)));
    }

    /**
     * The group a ticket belongs to: who invited it, or whom it invited, each with what the
     * inviter calls them and where they are. Addresses follow the list's rule: in full on a
     * test event, masked on a real one.
     */
    @GetMapping("/tickets/{ticketId}/group")
    public Map<String, Object> ticketGroup(@PathVariable long ticketId) {
        Ticket ticket = tickets.findById(ticketId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "입장권을 찾을 수 없어요."));
        return invites.consoleGroup(ticket.id, ticketService.requireSession(ticket.sessionId).testEvent);
    }

    /** One ticket's movements and coupons, for the detail beside the ticket list. */
    @GetMapping("/tickets/{ticketId}/history")
    public Map<String, Object> ticketHistory(@PathVariable long ticketId) {
        Ticket ticket = tickets.findById(ticketId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "입장권을 찾을 수 없어요."));
        Map<Long, String> boothNames = new java.util.HashMap<>();
        List<Map<String, Object>> held = new ArrayList<>();
        for (com.plink.ticket.model.Coupon coupon : couponRepository.findByTicket(ticketId)) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("couponId", coupon.id);
            row.put("booth", boothNames.computeIfAbsent(coupon.boothId,
                boothId -> booths.findById(boothId).map(booth -> booth.name).orElse(null)));
            row.put("title", coupon.title);
            row.put("status", coupon.status);
            row.put("redeemedAt", coupon.redeemedAt == null ? null : coupon.redeemedAt.toInstant().toString());
            held.add(row);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("ticketId", ticket.id);
        result.put("boundAt", ticket.boundAt == null ? null : ticket.boundAt.toInstant().toString());
        result.put("movements", admissions.ticketEvents(ticketId, 50));
        result.put("coupons", held);
        return result;
    }

    /** Switches a ticket off so it stops opening and stops admitting, or back on. */
    @PostMapping("/tickets/{ticketId}/status")
    public Map<String, Object> setTicketStatus(@PathVariable long ticketId,
            @RequestBody Map<String, Object> body) {
        return ticketService.setRevoked(ticketId, Boolean.TRUE.equals(body.get("revoked")));
    }

    /**
     * Deletes a ticket issued by mistake. {@code force} is the operator saying they mean
     * to take its gate record with it.
     */
    @DeleteMapping("/tickets/{ticketId}")
    public Map<String, Object> deleteTicket(@PathVariable long ticketId,
            @RequestParam(defaultValue = "false") boolean force) {
        return ticketService.delete(ticketId, force);
    }

    /**
     * Shows a ticket's link again. Because no live token is kept, this rotates: the new
     * link is returned once and the previous one stops resolving immediately.
     */
    @PostMapping("/tickets/{ticketId}/link")
    public Map<String, Object> reissueLink(@PathVariable long ticketId,
            @RequestBody(required = false) Map<String, Object> body) {
        boolean notify = body != null && Boolean.TRUE.equals(body.get("notify"));
        return ticketService.reissueForConsole(ticketId, notify);
    }

    /**
     * The link as issued, for the operator who is asked "what was my link again?".
     *
     * <p>Reading it changes nothing: the ticket keeps working, the holder's registration
     * stands, and no new link is minted. Tickets issued before the link was kept have
     * only the hash, and say so rather than quietly rotating.
     */
    @GetMapping("/tickets/{ticketId}/link")
    public Map<String, Object> ticketLink(@PathVariable long ticketId) {
        Ticket ticket = tickets.findById(ticketId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "입장권을 찾을 수 없어요."));
        String token = cipher.open(ticket.tokenCipher);
        if (token == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                "이 입장권은 링크를 보관하기 전에 발급되어 다시 볼 수 없어요. "
                + "재발급하면 그때부터는 언제든 볼 수 있습니다.");
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("ticketId", ticket.id);
        result.put("ticketRef", ticket.ticketRef);
        result.put("url", ticketService.urlFor(ticket.sessionId, token));
        result.put("deliveredVia", ticket.deliveredVia);
        return result;
    }

    /**
     * The fields a ticket carries in this event: seat, tier, or anything the organiser
     * names. Adding one makes it appear on the issue form and in the ticket list.
     */
    @PostMapping("/sessions/{id}/fields")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> addField(@PathVariable long id, @RequestBody Map<String, Object> body) {
        ticketService.requireSession(id);
        String label = required(text(body.get("label"), null), "항목 이름을 입력해 주세요.");
        if (label.length() > 40) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "항목 이름은 40자까지예요.");
        }
        String kind = text(body.get("kind"), "CUSTOM").toUpperCase(java.util.Locale.ROOT);
        if (!List.of("SEAT", "TIER", "CUSTOM").contains(kind)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "항목 유형을 확인해 주세요.");
        }
        List<TicketField> existing = fields.findBySession(id);
        for (TicketField field : existing) {
            if (field.label.equalsIgnoreCase(label)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "같은 이름의 항목이 이미 있어요.");
            }
            // One seat column, so one seat field. The same goes for the tier.
            if (!"CUSTOM".equals(kind) && kind.equals(field.kind)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "'" + field.label + "' 항목이 이미 그 역할을 맡고 있어요.");
            }
        }
        if (existing.size() >= 20) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "항목은 20개까지 만들 수 있어요.");
        }
        long fieldId = fields.insert(id, label, kind, catalogue(body.get("values"), null));
        return describeField(fields.findById(fieldId).orElseThrow());
    }

    @PutMapping("/fields/{fieldId}")
    public Map<String, Object> updateField(@PathVariable long fieldId, @RequestBody Map<String, Object> body) {
        TicketField field = fields.findById(fieldId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "항목을 찾을 수 없어요."));
        if (body.containsKey("label")) {
            String label = required(text(body.get("label"), null), "항목 이름을 입력해 주세요.");
            if (label.length() > 40) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "항목 이름은 40자까지예요.");
            }
            for (TicketField other : fields.findBySession(field.sessionId)) {
                if (other.id != field.id && other.label.equalsIgnoreCase(label)) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "같은 이름의 항목이 이미 있어요.");
                }
            }
            // The tickets' values move with the name.
            ticketService.renameField(field, label);
        }
        if (body.containsKey("values")) {
            fields.updateValues(field.id, catalogue(body.get("values"), null));
        }
        return describeField(fields.findById(fieldId).orElseThrow());
    }

    /**
     * Removes the field. Tickets keep whatever they were issued with - the record of
     * what went out does not change because the form did.
     */
    @DeleteMapping("/fields/{fieldId}")
    public Map<String, Object> deleteField(@PathVariable long fieldId) {
        TicketField field = fields.findById(fieldId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "항목을 찾을 수 없어요."));
        fields.delete(field.id);
        return Map.of("deleted", true, "label", field.label);
    }

    /** A ticket's own fields, as stored. Unreadable JSON is shown as nothing. */
    private static Map<String, Object> readAttributes(String stored) {
        if (stored == null || stored.isBlank()) return Map.of();
        try {
            return new tools.jackson.databind.ObjectMapper()
                .readValue(stored, new tools.jackson.core.type.TypeReference<Map<String, Object>>() { });
        } catch (RuntimeException unreadable) {
            return Map.of();
        }
    }

    private Map<String, Object> describeField(TicketField field) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", field.id);
        row.put("label", field.label);
        row.put("kind", field.kind);
        row.put("values", field.values());
        return row;
    }

    /**
     * How many people each place holds.
     *
     * <p>The body is a map of place to capacity; a null or zero drops the number and
     * returns that place to the relative reading. Places themselves come from the gates,
     * so this only fills in a figure for somewhere that already exists.
     */
    @PutMapping("/sessions/{id}/zones")
    public Map<String, Object> updateZoneCapacity(@PathVariable long id, @RequestBody Map<String, Object> body) {
        ticketService.requireSession(id);
        Object zones = body.get("zones");
        if (!(zones instanceof Map<?, ?> entries)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "장소별 수용 인원을 보내 주세요.");
        }
        for (Map.Entry<?, ?> entry : entries.entrySet()) {
            String zone = String.valueOf(entry.getKey()).trim();
            if (zone.isEmpty()) continue;
            int capacity = number(entry.getValue(), 0);
            if (capacity <= 0) { zoneCapacities.delete(id, zone); continue; }
            if (capacity > 1_000_000) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "수용 인원이 너무 큽니다.");
            }
            zoneCapacities.save(id, zone, capacity);
        }
        publishCrowding(id);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("zoneCapacity", zoneCapacities.findBySession(id));
        return result;
    }

    /** A changed number moves the bars on every phone already watching. */
    private void publishCrowding(long sessionId) {
        live.publish(sessionId, "CROWDING", snapshots.crowding(sessionId));
    }

    /**
     * Deletes a session and everything hanging off it. Refused once anyone has been
     * admitted unless the caller says so explicitly, because the ledger is the record of
     * who came in.
     */
    @DeleteMapping("/sessions/{id}")
    public Map<String, Object> deleteSession(@PathVariable long id,
            @RequestParam(defaultValue = "false") boolean force) {
        ticketService.requireSession(id);
        int issued = tickets.findBySession(id).size();
        int admitted = admissions.occupancy(id).get("everEntered") instanceof Number entered
            ? entered.intValue() : 0;
        if (!force && (issued > 0 || admitted > 0)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "발급된 입장권 " + issued + "장(입장 이력 " + admitted + "건)이 있어요. "
                + "정말 지우려면 force=true로 다시 요청해 주세요.");
        }
        // The rows of the board's photos and floor plans go with the event; the files they
        // name would not.
        List<com.plink.ticket.community.CommunityRepository.Image> photos = adImages.ofSession(id);
        List<com.plink.ticket.venue.VenueRepository.Image> plans = venue.ofSession(id);
        sessions.delete(id);
        adImages.removeFiles(photos);
        venue.removeFiles(plans);
        return Map.of("deleted", true, "tickets", issued, "admitted", admitted);
    }

    /**
     * One page of the event's tickets, narrowed by a label and a search.
     *
     * <p>The console used to take every ticket at once and ask for each one's presence
     * separately, which is two thousand and one queries for two thousand tickets. A page
     * is now two: the tickets, then their presence together.
     */
    public Map<String, Object> listTickets(long id, int page, int size, String q, String filter) {
        return listTickets(id, page, size, q, filter, null);
    }

    @GetMapping("/sessions/{id}/tickets")
    public Map<String, Object> listTickets(@PathVariable long id,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "50") int size,
            @RequestParam(required = false) String q,
            @RequestParam(defaultValue = "ALL") String filter,
            @RequestParam(required = false) String day) {
        boolean plain = ticketService.requireSession(id).testEvent;
        int limit = pageSize(size);
        int offset = Math.max(page, 0) * limit;
        TicketRepository.Filter narrowed = ticketFilter(filter);
        String query = blankToNull(q);
        // "Who may come on this day": every-day tickets and those whose pass names it.
        List<Long> admitting = null;
        if (blankToNull(day) != null) {
            try { admitting = schedule.passesAdmitting(id, java.time.LocalDate.parse(day.trim())); }
            catch (java.time.format.DateTimeParseException e) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "날짜 형식을 확인해 주세요.");
            }
        }
        List<Ticket> found = tickets.search(id, narrowed, query, admitting, limit, offset);
        List<Long> ids = found.stream().map(ticket -> ticket.id).toList();
        Map<Long, Presence> presence = admissions.findAll(ids);
        // Who invited the invitees on this page, and how many each inviter has used: two
        // more queries for the page, not two per row.
        Map<Long, Integer> invitesUsed = tickets.inviteCounts(ids);
        Map<String, Integer> tierQuotas = inviteQuotas.findBySession(id);
        Map<Long, Ticket> inviters = new java.util.HashMap<>();
        for (Ticket inviter : tickets.findAllById(found.stream()
                .map(ticket -> ticket.invitedBy).filter(java.util.Objects::nonNull).toList())) {
            inviters.put(inviter.id, inviter);
        }
        Map<Long, String> passNames = schedule.passNames(id);
        List<Map<String, Object>> items = new ArrayList<>();
        for (Ticket ticket : found) {
            Map<String, Object> row = ticketRow(ticket, presence.get(ticket.id), plain);
            Ticket inviter = ticket.invitedBy == null ? null : inviters.get(ticket.invitedBy);
            row.put("invitee", ticket.invitee);
            row.put("inviteName", ticket.invitee ? ticket.inviteName : null);
            row.put("invitedBy", inviter == null ? null : Map.of(
                "ticketId", inviter.id,
                "ticketRef", inviter.ticketRef,
                "email", email(inviter.holderEmail != null ? inviter.holderEmail : inviter.issuedToEmail, plain)));
            row.put("invitesUsed", invitesUsed.getOrDefault(ticket.id, 0));
            // The organiser's own count for this ticket, or null when it follows its tier.
            row.put("inviteQuota", ticket.invitee ? null : ticket.inviteQuota);
            row.put("inviteQuotaEffective", com.plink.ticket.service.InviteService.quotaFor(ticket, tierQuotas));
            row.put("pass", ticket.passId == null ? null : passNames.get(ticket.passId));
            items.add(row);
        }
        return paged(items, tickets.count(id, narrowed, query, admitting), page, limit);
    }

    /**
     * What the rest of the console needs from the tickets without the tickets: how many
     * wear each label, and which field values are already taken.
     */
    @GetMapping("/sessions/{id}/tickets/summary")
    public Map<String, Object> ticketSummary(@PathVariable long id) {
        ticketService.requireSession(id);
        Map<String, Object> raw = tickets.counts(id);
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("all", number(raw.get("all_count")));
        for (String key : List.of("unclaimed", "bound", "inside", "revoked", "live", "invited")) {
            counts.put(key, number(raw.get(key)));
        }
        java.util.Set<String> seats = new java.util.TreeSet<>();
        java.util.Set<String> tiers = new java.util.TreeSet<>();
        Map<String, java.util.Set<String>> attributes = new java.util.TreeMap<>();
        for (TicketRepository.FieldValues row : tickets.valuesInUse(id)) {
            if (row.seat() != null) seats.add(row.seat());
            if (row.tier() != null) tiers.add(row.tier());
            readAttributes(row.attributes())
                .forEach((label, value) -> {
                    if (value != null) {
                        attributes.computeIfAbsent(label, key -> new java.util.TreeSet<>()).add(String.valueOf(value));
                    }
                });
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("counts", counts);
        result.put("seats", seats);
        result.put("tiers", tiers);
        result.put("tierCounts", tickets.inviterTierCounts(id));
        result.put("attributes", attributes);
        return result;
    }

    /** A test event's list shows addresses in full; a real one masks them. */
    private static String email(String address, boolean plain) {
        return plain ? address : TicketService.mask(address);
    }

    private Map<String, Object> ticketRow(Ticket ticket, Presence presence, boolean plain) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("ticketId", ticket.id);
        row.put("ticketRef", ticket.ticketRef);
        row.put("seat", ticket.seat);
        row.put("tier", ticket.tier);
        row.put("priceAmount", ticket.priceAmount);
        row.put("attributes", readAttributes(ticket.attributes));
        row.put("status", ticket.status);
        row.put("issuedToEmail", email(ticket.issuedToEmail, plain));
        row.put("holderEmail", email(ticket.holderEmail, plain));
        row.put("reissueCount", ticket.reissueCount);
        row.put("phone", ticket.phone);
        row.put("deliveredVia", ticket.deliveredVia);
        row.put("inside", presence != null && presence.inside());
        row.put("entryCount", presence == null ? 0 : presence.entryCount);
        row.put("reentryCount", presence == null ? 0 : presence.reentryCount);
        // When the gate last saw this ticket, and which way it went - the two facts
        // the console is asked for when somebody says "did they come in yet?".
        row.put("lastEventAt", presence == null || presence.lastEventAt == null
            ? null : presence.lastEventAt.toInstant().toString());
        row.put("lastExitAt", presence == null || presence.lastExitAt == null
            ? null : presence.lastExitAt.toInstant().toString());
        row.put("insideSince", presence == null || presence.insideSince == null
            ? null : presence.insideSince.toInstant().toString());
        return row;
    }

    /** Large enough to be worth a page, small enough that a phone can draw it. */
    private static int pageSize(int requested) {
        return Math.min(Math.max(requested, 1), 200);
    }

    private static Map<String, Object> paged(List<Map<String, Object>> items, long total, int page, int size) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("items", items);
        result.put("total", total);
        result.put("page", Math.max(page, 0));
        result.put("size", size);
        return result;
    }

    private static TicketRepository.Filter ticketFilter(String value) {
        try {
            return TicketRepository.Filter.valueOf(value.toUpperCase(java.util.Locale.ROOT));
        } catch (IllegalArgumentException unknown) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "알 수 없는 필터예요: " + value);
        }
    }

    /** The stands inside this event that hand something over. */
    @GetMapping("/sessions/{id}/booths")
    public List<Map<String, Object>> listBooths(@PathVariable long id) {
        ticketService.requireSession(id);
        Map<Long, List<Map<String, Object>>> offers = coupons.offersByBooth(id);
        Map<Long, Integer> managerCounts = boothManagers.openCounts(id);
        List<Map<String, Object>> result = new ArrayList<>();
        for (com.plink.ticket.model.Booth booth : booths.findBySession(id)) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("boothId", booth.id);
            row.put("name", booth.name);
            row.put("note", booth.note);
            // What this booth may give, and how each has gone.
            row.put("offers", offers.getOrDefault(booth.id, List.of()));
            // Who else can run it from a phone: invited or signed in, not revoked.
            row.put("managers", managerCounts.getOrDefault(booth.id, 0));
            result.add(row);
        }
        return result;
    }

    /** Adds to what a booth may give. */
    @PostMapping("/booths/{boothId}/offers")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> defineOffer(@PathVariable long boothId, @RequestBody Map<String, String> body) {
        com.plink.ticket.model.Booth booth = booths.findById(boothId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "부스를 찾을 수 없어요."));
        com.plink.ticket.model.CouponOffer offer =
            coupons.defineOffer(booth.sessionId, booth.id, body.get("title"), body.get("detail"));
        return Map.of("offerId", offer.id, "title", offer.title, "active", offer.active);
    }

    /** Switches an offer on or off for giving. What was already given is untouched. */
    @PostMapping("/offers/{offerId}/active")
    public Map<String, Object> setOfferActive(@PathVariable long offerId, @RequestBody Map<String, Object> body) {
        com.plink.ticket.model.CouponOffer offer =
            coupons.setOfferActive(offerId, Boolean.TRUE.equals(body.get("active")));
        return Map.of("offerId", offer.id, "active", offer.active);
    }

    @DeleteMapping("/offers/{offerId}")
    public Map<String, Object> deleteOffer(@PathVariable long offerId) {
        coupons.deleteOffer(offerId);
        return Map.of("deleted", true, "offerId", offerId);
    }

    @PostMapping("/sessions/{id}/booths")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> createBooth(@PathVariable long id, @RequestBody Map<String, String> body) {
        ticketService.requireSession(id);
        String name = required(body.get("name"), "부스 이름을 입력해 주세요.");
        long boothId = booths.insert(id, name, blankToNull(body.get("note")));
        // A booth is run from a terminal, so it starts with one, named as 단말 추가 would.
        String label = name.strip().length() > 38 ? name.strip().substring(0, 38) : name.strip();
        Map<String, Object> terminal = boothManagers.addTerminal(boothId, label + " 1");
        return Map.of("boothId", boothId, "name", name, "gateId", terminal.get("gateId"));
    }

    /** Deleting a booth takes its coupons with it, which the console warns about. */
    @DeleteMapping("/booths/{boothId}")
    public Map<String, Object> deleteBooth(@PathVariable long boothId) {
        com.plink.ticket.model.Booth booth = booths.findById(boothId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "부스를 찾을 수 없어요."));
        // Its terminals go with it: a terminal with no booth has nothing to hand over.
        int terminals = 0;
        for (Gate gate : gates.findBySession(booth.sessionId)) {
            if (gate.booth() && gate.boothId != null && gate.boothId == booth.id) {
                gates.delete(gate.id);
                terminals++;
            }
        }
        booths.delete(booth.id);
        return Map.of("deleted", true, "boothId", booth.id, "terminals", terminals);
    }

    /**
     * Gives an offer to tickets. With no {@code ticketIds} it goes to every live ticket
     * in the event, which is the usual case: everybody gets a welcome drink. {@code quantity}
     * is how many each ticket should hold, one unless said otherwise.
     */
    @PostMapping("/sessions/{id}/coupons")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> issueCoupons(@PathVariable long id, @RequestBody Map<String, Object> body) {
        ticketService.requireSession(id);
        List<Long> ticketIds = new ArrayList<>();
        if (body.get("ticketIds") instanceof List<?> list) {
            list.forEach(value -> ticketIds.add(((Number) value).longValue()));
        }
        if (!(body.get("offerId") instanceof Number offerId)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "발급할 쿠폰을 골라 주세요.");
        }
        int quantity = body.get("quantity") instanceof Number number ? number.intValue() : 1;
        // "Everybody whose 등급 is VIP": the tickets are found here, so the console need not
        // page through the whole event to name them.
        if (ticketIds.isEmpty() && body.get("match") instanceof Map<?, ?> match) {
            String label = blankToNull(match.get("field") == null ? null : String.valueOf(match.get("field")));
            String value = blankToNull(match.get("value") == null ? null : String.valueOf(match.get("value")));
            com.plink.ticket.model.TicketField field = fields.findBySession(id).stream()
                .filter(f -> f.label.equals(label)).findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "조건으로 쓸 항목을 찾을 수 없어요."));
            if (value == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "조건 값을 골라 주세요.");
            for (Ticket ticket : tickets.findBySession(id)) {
                if (ticket.revoked()) continue;
                String held = field.seat() ? ticket.seat : field.tier() ? ticket.tier : String.valueOf(readAttributes(ticket.attributes).getOrDefault(field.label, ""));
                if (value.equals(held)) ticketIds.add(ticket.id);
            }
            if (ticketIds.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "'" + field.label + ": " + value + "'인 입장권이 없어요.");
            }
        }
        return coupons.issue(id, offerId.longValue(), ticketIds, quantity);
    }

    /** One page of the event's coupons, narrowed by booth, state and a search. */
    @GetMapping("/sessions/{id}/coupons")
    public Map<String, Object> listCoupons(@PathVariable long id,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "50") int size,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) Long boothId,
            @RequestParam(required = false) Long offerId,
            @RequestParam(required = false) String status) {
        boolean plain = ticketService.requireSession(id).testEvent;
        int limit = pageSize(size);
        String state = blankToNull(status) == null ? null : status.toUpperCase(java.util.Locale.ROOT);
        if (state != null && !List.of("ISSUED", "REDEEMED", "VOID").contains(state)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "쿠폰 상태가 올바르지 않아요.");
        }
        CouponRepository.CouponFilter filter = new CouponRepository.CouponFilter(boothId, offerId, state, blankToNull(q));
        List<Map<String, Object>> items = new ArrayList<>();
        for (CouponRepository.Listed coupon : couponRepository.search(id, filter, limit, Math.max(page, 0) * limit)) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("couponId", coupon.id());
            row.put("boothId", coupon.boothId());
            row.put("booth", coupon.booth());
            row.put("offerId", coupon.offerId());
            row.put("title", coupon.title());
            row.put("detail", coupon.detail());
            row.put("status", coupon.status());
            row.put("ticketId", coupon.ticketId());
            row.put("ticketRef", coupon.ticketRef());
            row.put("seat", coupon.seat());
            row.put("issuedToEmail", email(coupon.issuedToEmail(), plain));
            row.put("issuedAt", coupon.issuedAt() == null ? null : coupon.issuedAt().toInstant().toString());
            row.put("redeemedAt", coupon.redeemedAt() == null ? null : coupon.redeemedAt().toInstant().toString());
            row.put("redeemedAtGate", coupon.redeemedAtGate());
            items.add(row);
        }
        Map<String, Object> result = new LinkedHashMap<>(paged(items, couponRepository.count(id, filter), page, limit));
        result.put("counts", couponRepository.countByStatus(id, filter));
        return result;
    }

    private static long number(Object value) {
        return value instanceof Number n ? n.longValue() : 0;
    }

    /**
     * Registers a gate terminal. The token stays readable here, because it is typed into
     * staff tablets through the day and an unrecoverable one means re-registering
     * terminals mid-event. It is stored encrypted, never in the clear.
     */
    @PostMapping("/sessions/{id}/gates")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> createGate(@PathVariable long id, @RequestBody Map<String, String> body) {
        ticketService.requireSession(id);
        // An ID is a name for the log, not something an organiser should have to invent:
        // left blank, the registration makes one.
        String gateId = blankToNull(body.get("gateId"));
        if (gateId != null && !gateId.matches("[A-Za-z0-9_-]{1,32}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "게이트 ID는 영문·숫자 32자 이내여야 해요.");
        } else if (gateId != null && gates.findById(gateId).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 등록된 게이트 ID예요.");
        }
        // A booth hands things over; it has no way in or out, so it takes both.
        String direction = "BOOTH".equalsIgnoreCase(body.get("role"))
            ? "BIDIRECTIONAL" : GateAuthService.direction(body.get("direction"));
        // A terminal without a place cannot answer "how busy is the main hall?".
        String zone = required(body.get("zone"), "게이트가 있는 장소를 입력해 주세요.");
        boolean booth = "BOOTH".equalsIgnoreCase(body.get("role"));
        Long boothId = null;
        if (booth) {
            if (body.get("boothId") == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "부스 단말은 부스를 지정해야 해요.");
            }
            boothId = coupons.requireBooth(id, Long.parseLong(body.get("boothId"))).id;
        }
        // The terminal is enrolled from a link and a code; nobody types the token.
        Map<String, Object> result = new LinkedHashMap<>(gateSetup.register(id, gateId, body.get("label"), zone,
            direction, booth ? "BOOTH" : "ADMISSION", boothId));
        result.put("direction", direction);
        return result;
    }

    /** Issues a fresh setup link and code for a terminal. */
    @PostMapping("/gates/{gateId}/setup")
    public Map<String, Object> reopenGateSetup(@PathVariable String gateId) {
        return gateSetup.open(gateId);
    }

    /** Issues a new token for a terminal and frees whichever device held the gate. */
    @PostMapping("/gates/{gateId}/token")
    public Map<String, Object> rotateGateToken(@PathVariable String gateId) {
        gates.findById(gateId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "게이트를 찾을 수 없어요."));
        String token = Secrets.randomToken(24);
        gates.rotateToken(gateId, gateAuth.hash(token), cipher.seal(token), gateAuth.tokenExpiry());
        return Map.of("gateId", gateId, "gateToken", token);
    }

    /**
     * Pushes a terminal's end date out without touching its token.
     *
     * <p>The tablet on the stand keeps working through this: the operator is answering
     * "is this terminal still ours?", which is a question about time rather than about
     * credentials. Rotating the token is the answer to the other question.
     *
     * @param days how long to grant, or 0 for a terminal that should not expire at all -
     *     a fixture wired into a venue, or a gate being lived with while it is tested.
     *     Omitted means the configured window.
     */
    @PostMapping("/gates/{gateId}/renew")
    public Map<String, Object> renewGate(@PathVariable String gateId,
            @RequestParam(required = false) Integer days) {
        Gate gate = gates.findById(gateId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "게이트를 찾을 수 없어요."));
        if (days != null && days < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "유효기간은 0일 이상이어야 해요.");
        }
        java.sql.Timestamp until = days == null ? gateAuth.tokenExpiry()
            : days == 0 ? null
            : java.sql.Timestamp.from(java.time.Instant.now().plus(java.time.Duration.ofDays(days)));
        gates.renewToken(gate.id, until);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("gateId", gate.id);
        result.put("tokenExpiresAt", until == null ? null : until.toInstant().toString());
        return result;
    }

    /**
     * Which offers this terminal may give, and for an entrance, which it gives by itself
     * to everybody it admits. The list replaces the old one.
     */
    @PutMapping("/gates/{gateId}/grants")
    public Map<String, Object> setGateGrants(@PathVariable String gateId, @RequestBody Map<String, Object> body) {
        Gate gate = gates.findById(gateId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "게이트를 찾을 수 없어요."));
        Map<Long, Boolean> wanted = new LinkedHashMap<>();
        if (body.get("items") instanceof List<?> items) {
            for (Object item : items) {
                if (item instanceof Map<?, ?> row && row.get("offerId") instanceof Number offerId) {
                    wanted.put(offerId.longValue(), Boolean.TRUE.equals(row.get("auto")));
                }
            }
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("gateId", gate.id);
        result.put("grants", grantRows(coupons.setGateGrants(gate, wanted)));
        return result;
    }

    private static List<Map<String, Object>> grantRows(
            List<com.plink.ticket.repository.CouponOfferRepository.GateOffer> grants) {
        List<Map<String, Object>> rows = new ArrayList<>();
        for (var grant : grants) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("offerId", grant.offerId());
            row.put("auto", grant.autoOnEntry());
            rows.add(row);
        }
        return rows;
    }

    /** Releases the terminal holding this gate, so another tablet can take it. */
    @PostMapping("/gates/{gateId}/release")
    public Map<String, Object> releaseGate(@PathVariable String gateId) {
        gates.findById(gateId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "게이트를 찾을 수 없어요."));
        gates.releaseDevice(gateId);
        return Map.of("released", true);
    }

    /**
     * Renames a gate or booth terminal - the name staff tell tablets apart by, and the one
     * the coupon and admission records show. Place and direction stay as they are unless sent.
     */
    @PutMapping("/gates/{gateId}")
    public Map<String, Object> renameGate(@PathVariable String gateId, @RequestBody Map<String, String> body) {
        Gate gate = gates.findById(gateId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "게이트를 찾을 수 없어요."));
        String label = body.get("label") == null ? "" : body.get("label").trim();
        if (label.isEmpty() || label.length() > 40) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이름은 1자부터 40자까지 정해 주세요.");
        }
        String zone = body.get("zone") == null || body.get("zone").isBlank() ? gate.zone : body.get("zone").trim();
        String direction = body.get("direction") == null || body.get("direction").isBlank() ? gate.direction
            : body.get("direction").trim().toUpperCase(java.util.Locale.ROOT);
        if (!List.of("IN", "OUT", "BIDIRECTIONAL").contains(direction)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "방향은 IN, OUT, BIDIRECTIONAL 중 하나여야 해요.");
        }
        gates.updateDetails(gateId, label, zone, direction);
        return Map.of("gateId", gateId, "label", label, "zone", zone == null ? "" : zone, "direction", direction);
    }

    /**
     * Deletes a gate or booth terminal for good. A tablet still holding its token is
     * refused from its next request, which brings it back to the setup screen.
     */
    @DeleteMapping("/gates/{gateId}")
    public Map<String, Object> deleteGate(@PathVariable String gateId) {
        Gate gate = gates.findById(gateId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "게이트를 찾을 수 없어요."));
        // A booth is never left without a terminal; the last one goes with the booth.
        if (gate.booth() && gate.boothId != null && gates.findBySession(gate.sessionId).stream()
                .filter(other -> other.booth() && gate.boothId.equals(other.boothId)).count() <= 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "부스의 마지막 단말은 지울 수 없어요. 부스를 삭제하면 함께 지워져요.");
        }
        gates.delete(gateId);
        log.info("audit: gate {} ({}) of event {} deleted", gate.id, gate.booth() ? "booth terminal" : "admission", gate.sessionId);
        return Map.of("deleted", true, "gateId", gateId);
    }

    @GetMapping("/sessions/{id}/gates")
    public List<Map<String, Object>> listGates(@PathVariable long id) {
        List<Map<String, Object>> result = new ArrayList<>();
        Map<String, List<com.plink.ticket.repository.CouponOfferRepository.GateOffer>> grants = new java.util.HashMap<>();
        coupons.grantsBySession(id)
            .forEach(grant -> grants.computeIfAbsent(grant.gateId(), key -> new ArrayList<>()).add(grant));
        Map<String, List<Map<String, Object>>> managers = boothManagers.byTerminal(id);
        gates.findBySession(id).forEach(gate -> {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("gateId", gate.id);
            row.put("label", gate.label);
            row.put("zone", gate.zone);
            row.put("direction", gate.direction);
            String setupToken = cipher.open(gate.setupTokenCipher);
            row.put("setupUrl", setupToken == null ? null : gateSetup.setupUrl(setupToken));
            row.put("setupCode", cipher.open(gate.setupCodeCipher));
            row.put("setupExpiresAt", gate.setupExpiresAt == null ? null
                : gate.setupExpiresAt.toInstant().toString());
            row.put("boundDevice", gate.boundDevice == null ? null
                : gate.boundDevice.substring(0, Math.min(8, gate.boundDevice.length())));
            row.put("lastSeenAt", gate.lastSeenAt == null ? null : gate.lastSeenAt.toInstant().toString());
            row.put("tokenExpiresAt", gate.tokenExpiresAt == null ? null
                : gate.tokenExpiresAt.toInstant().toString());
            row.put("tokenExpired", gate.tokenExpired());
            row.put("role", gate.booth() ? "BOOTH" : "ADMISSION");
            row.put("boothId", gate.boothId);
            row.put("grants", grantRows(grants.getOrDefault(gate.id, List.of())));
            // Who answers for a booth terminal, so its card can say whose it is.
            if (gate.booth()) row.put("managers", managers.getOrDefault(gate.id, List.of()));
            result.add(row);
        });
        return result;
    }

    /** Live occupancy plus the two reports operations actually watch. */
    @GetMapping("/sessions/{id}/occupancy")
    public Map<String, Object> occupancy(@PathVariable long id) {
        ticketService.requireSession(id);
        Map<String, Object> result = new LinkedHashMap<>();
        result.putAll(admissions.occupancy(id));
        result.put("stillInside", admissions.stillInside(id));
        result.put("recent", admissions.recentEvents(id, 30));
        result.put("byGate", admissions.byGate(id));
        result.put("byZone", admissions.byZone(id));
        return result;
    }

    /** Signals worth a human look; none of them is a verdict on its own. */
    @GetMapping("/sessions/{id}/anomalies")
    public Map<String, Object> anomalies(@PathVariable long id) {
        ticketService.requireSession(id);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("repeatedRefusals", admissions.repeatedRefusals(id, 3));
        result.put("impossibleMovements", admissions.impossibleMovements(id, 60));
        result.put("offlineConflicts", admissions.flaggedEvents(id));
        return result;
    }

    /**
     * Staff correction. The ledger is append-only, so a fix is a new entry carrying who
     * made it and why - never an edit of what the gate recorded.
     *
     * <p>Only a test event takes it from the console. In a rehearsal there may be no
     * terminal at all, and walking a tester in by hand is how the rest gets tried; in a
     * real event a door that nobody passed through is not something to write down.
     */
    @PostMapping("/tickets/{ticketId}/movement")
    public Map<String, Object> staffMovement(@PathVariable long ticketId,
            @RequestBody Map<String, String> body, Authentication operator) {
        Ticket ticket = tickets.findById(ticketId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "입장권을 찾을 수 없어요."));
        if (!ticketService.requireSession(ticket.sessionId).testEvent) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "콘솔 입·퇴장 처리는 테스트 이벤트에서만 할 수 있어요.");
        }
        String direction = required(body.get("direction"), "방향을 지정해 주세요.").toUpperCase(java.util.Locale.ROOT);
        if (!List.of("IN", "OUT").contains(direction)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "방향은 IN 또는 OUT이어야 해요.");
        }
        String reason = required(body.get("reason"), "사유를 입력해 주세요.");
        String who = CurrentUser.of(operator).map(user -> user.email).orElse("unknown");
        return admissionService.staffMove(ticketId, direction, reason, who);
    }

    /** Accepts a list or a block of text and stores one entry per line. */
    private static String catalogue(Object value, String fallback) {
        return com.plink.ticket.service.SessionPolicyService.catalogue(value, fallback);
    }

    private static Double decimal(Object value, Double fallback) {
        if (value == null) return fallback;
        try { return Double.valueOf(value.toString()); }
        catch (NumberFormatException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "좌표 형식을 확인해 주세요.");
        }
    }

    private Map<String, Object> describe(EventSession session) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", session.id);
        row.put("name", session.name);
        row.put("venue", session.venue);
        row.put("startsAt", session.startsAt.toInstant().toString());
        row.put("gateOpensAt", session.gateOpensAt == null ? null : session.gateOpensAt.toInstant().toString());
        row.put("testEvent", session.testEvent);
        // An event over days runs until its last day closes, not just on the day it starts.
        row.put("scheduleEndsAt", schedule.endsAt(session).map(Instant::toString).orElse(null));
        java.util.Optional<java.time.LocalDate[]> span = schedule.span(session);
        row.put("scheduleFirstDay", span.map(s -> s[0].toString()).orElse(null));
        row.put("scheduleLastDay", span.map(s -> s[1].toString()).orElse(null));
        row.put("dayCloseExit", session.dayCloseExit);
        row.put("dayCloseHour", session.dayCloseHour);
        row.put("reentryMode", session.reentryMode);
        row.put("reentryMax", session.reentryMax);
        row.put("reentryGraceMinutes", session.reentryGraceMinutes);
        row.put("reentryCooldownSeconds", session.reentryCooldownSeconds);
        row.put("exitScanRequired", session.exitScanRequired);
        row.put("unmatchedExit", session.unmatchedExit);
        row.put("autoExitAfterMinutes", session.autoExitAfterMinutes);
        row.put("faceEnabled", session.faceEnabled);
        // How many faces turning it off would delete, so the console can say so first.
        row.put("faceEnrolled", faceRows.countEnrolled(session.id));
        row.put("faceRequired", session.faceRequired);
        row.put("reentryRequiresFace", session.reentryRequiresFace);
        row.put("faceLiveness", session.faceLiveness);
        row.put("faceChallengeOn", session.faceChallengeOn);
        row.put("faceRetentionDays", session.faceRetentionDays);
        row.put("geoMode", session.geoMode);
        row.put("venueLat", session.venueLat);
        row.put("venueLon", session.venueLon);
        row.put("geoRadiusMeters", session.geoRadiusMeters);
        row.put("inviteStatus", session.inviteStatus);
        row.put("inviteQuotas", inviteQuotas.findBySession(session.id));
        // Tickets that may invite by a count of their own, so the console knows invites are
        // in use even when every tier grants none.
        row.put("ticketsWithInviteOverride", tickets.countInviteOverrides(session.id));
        List<TicketField> configured = fields.findBySession(session.id);
        row.put("fields", configured.stream().map(this::describeField).toList());
        row.put("seats", configured.stream().filter(TicketField::seat)
            .findFirst().map(TicketField::values).orElse(List.of()));
        row.put("tiers", configured.stream().filter(TicketField::tier)
            .findFirst().map(TicketField::values).orElse(List.of()));
        row.put("crowdBusyPercent", session.crowdBusyPercent);
        row.put("crowdSteadyPercent", session.crowdSteadyPercent);
        row.put("zoneCapacity", zoneCapacities.findBySession(session.id));
        return row;
    }

    private static String required(String value, String message) {
        if (value == null || value.trim().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        }
        return value.trim();
    }

    private static String text(Object value, String fallback) {
        return value == null ? fallback : value.toString();
    }

    private static int number(Object value, int fallback) {
        if (value == null) return fallback;
        try { return Integer.parseInt(value.toString()); }
        catch (NumberFormatException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "숫자 형식을 확인해 주세요.");
        }
    }

    private static Timestamp timestamp(String value, String message) {
        try { return Timestamp.from(Instant.parse(required(value, message))); }
        catch (DateTimeParseException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        }
    }
}
