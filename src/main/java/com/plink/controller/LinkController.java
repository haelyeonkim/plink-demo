package com.plink.controller;

import com.plink.activity.Activity;
import com.plink.activity.ActivityLog;
import com.plink.model.LinkRecipient;
import com.plink.model.LinkView;
import com.plink.model.ProtectedLink;
import com.plink.service.LinkAddresses;
import com.plink.service.LinkService;
import com.plink.service.LinkInvitationService;
import com.plink.service.ArtworkDeliveryService;
import com.plink.account.CurrentUser;
import com.plink.service.ContentSource;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.*;

@RestController
@RequestMapping("/api/links")
public class LinkController {
    private final LinkService linkService;
    private final LinkAddresses addresses;
    private final com.plink.repository.ContentRepository contents;
    private final ArtworkDeliveryService artworkDeliveries;
    private final ZoneId venueZone;
    private final com.plink.ticket.service.PasskeyClaim claim;

    public LinkController(LinkService linkService, LinkAddresses addresses,
            com.plink.repository.ContentRepository contents, ArtworkDeliveryService artworkDeliveries,
            com.plink.ticket.service.PasskeyClaim claim,
            @Value("${plink.ticket.venue-zone:Asia/Seoul}") String venueZone, LinkInvitationService invitations) {
        this.invitations = invitations;
        this.linkService = linkService;
        this.addresses = addresses;
        this.contents = contents;
        this.artworkDeliveries = artworkDeliveries;
        this.venueZone = ZoneId.of(venueZone);
        this.claim = claim;
    }

    private final LinkInvitationService invitations;

    private static final int MAX_TITLE = 50;
    private static final int MAX_RECIPIENT_NAMES = 500;
    private static final int MAX_URL = 2048;

    /**
     * A deadline as the console sends it. An instant with its offset is taken as it
     * is; a bare wall-clock time ("2026-05-01 18:00:00", what older pages send) is read
     * in the venue's zone, which is the one the operator typed it in - not the server's,
     * which runs on UTC and would move every deadline nine hours later.
     */
    Timestamp deadline(Object raw) {
        if (raw == null || raw.toString().isBlank()) return null;
        String value = raw.toString().trim();
        try {
            return Timestamp.from(OffsetDateTime.parse(value).toInstant());
        } catch (DateTimeParseException notAnInstant) {
            try {
                return Timestamp.from(LocalDateTime.parse(value.replace(' ', 'T'))
                    .atZone(venueZone).toInstant());
            } catch (DateTimeParseException invalid) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "만료 일시를 확인해 주세요.");
            }
        }
    }

    /** A view cap: none, or a whole number. Below zero means no cap, as zero does. */
    private static int maxViews(Object raw) {
        if (raw == null || raw.toString().isBlank()) return 0;
        try {
            long value = raw instanceof Number number ? number.longValue() : Long.parseLong(raw.toString().trim());
            return (int) Math.max(0, Math.min(value, Integer.MAX_VALUE));
        } catch (NumberFormatException invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "최대 열람 횟수는 숫자로 입력해 주세요.");
        }
    }

    private static String title(Object raw) {
        String title = raw == null ? null : raw.toString();
        if (title != null && title.trim().length() > MAX_TITLE) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "링크 제목은 50자 이내로 입력해 주세요.");
        }
        return title;
    }

    /** Where a link may send its recipients: a web address and nothing else. */
    private static String destination(Object raw) {
        String url = raw == null ? null : raw.toString().trim();
        if (url == null || url.isEmpty()) return null;
        if (url.length() > MAX_URL || !ContentSource.isWebAddress(url)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "http 또는 https로 시작하는 웹 주소를 입력해 주세요.");
        }
        return url;
    }
    private String owner(Authentication user) {
        return CurrentUser.of(user)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED)).subject;
    }
    private ProtectedLink owned(Long id, Authentication user) {
        ProtectedLink link = linkService.getLink(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (!owner(user).equals(link.getOwnerSub())) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return link;
    }

    @GetMapping
    public List<Map<String, Object>> listLinks(Authentication user) {
        List<Map<String, Object>> result = new ArrayList<Map<String, Object>>();
        for (ProtectedLink link : linkService.getAllLinks(owner(user))) {
            result.add(toSummary(link));
        }
        return result;
    }

    @GetMapping("/{id}")
    public ResponseEntity<Map<String, Object>> getLink(@PathVariable Long id, Authentication user) {
        ProtectedLink link = owned(id, user);
        Map<String, Object> body = toSummary(link);

        List<Map<String, Object>> views = new ArrayList<Map<String, Object>>();
        for (LinkView v : linkService.getViews(id)) {
            Map<String, Object> vm = new LinkedHashMap<String, Object>();
            vm.put("viewerName", v.getViewerName());
            vm.put("viewedAt", v.getViewedAt());
            vm.put("eventType", v.getEventType());
            views.add(vm);
        }
        body.put("views", views);

        Map<Long, LinkInvitationService.Standing> places = invitations.forLink(id)
            .map(invitations::standings).orElse(Map.of());
        List<Map<String, Object>> recipients = new ArrayList<Map<String, Object>>();
        for (LinkRecipient recipient : linkService.recipients(id)) {
            Map<String, Object> row = toRecipient(link, recipient);
            LinkInvitationService.Standing place = places.get(recipient.id);
            row.put("standing", place == null ? null : place.state());
            row.put("standingPosition", place == null ? null : place.position());
            recipients.add(row);
        }
        body.put("recipients", recipients);
        body.put("invitation", invitations.forLink(id).map(LinkInvitationService::forOwner).orElse(null));
        return ResponseEntity.ok(body);
    }

    /** This account's invitations, each with its recipients' answers counted. */
    @GetMapping("/invitations")
    public List<Map<String, Object>> listInvitations(Authentication user) {
        List<Map<String, Object>> result = new ArrayList<Map<String, Object>>();
        for (Map<String, Object> row : invitations.summaries(owner(user))) {
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            m.put("linkId", ((Number) row.get("link_id")).longValue());
            m.put("linkTitle", row.get("link_title"));
            m.put("eventTitle", row.get("event_title"));
            m.put("startsAt", row.get("starts_at"));
            m.put("place", row.get("place"));
            m.put("replyBy", row.get("reply_by"));
            long total = number(row.get("recipients"));
            long attending = number(row.get("attending"));
            long declined = number(row.get("declined"));
            m.put("recipients", total);
            m.put("attending", attending);
            m.put("declined", declined);
            m.put("pending", total - attending - declined);
            m.put("admission", row.get("admission"));
            Object capacity = row.get("capacity");
            m.put("capacity", capacity);
            if ("FIRST_COME".equals(row.get("admission")) && capacity instanceof Number limit) {
                m.put("confirmed", Math.min(attending, limit.longValue()));
                m.put("waitlist", Math.max(0, attending - limit.longValue()));
            }
            result.add(m);
        }
        return result;
    }

    private static long number(Object value) { return value instanceof Number n ? n.longValue() : 0L; }

    /** Puts an invitation on the link, or changes the one it has. */
    @PutMapping("/{id}/invitation")
    public Map<String, Object> saveInvitation(@PathVariable Long id, @RequestBody Map<String, Object> req,
            Authentication user) {
        owned(id, user);
        com.plink.model.LinkInvitation extra = new com.plink.model.LinkInvitation();
        extra.duration = text(req.get("duration"));
        extra.fee = text(req.get("fee"));
        extra.admission = text(req.get("admission"));
        extra.contact = text(req.get("contact"));
        Object capacity = req.get("capacity");
        if (capacity instanceof Number number) extra.capacity = number.intValue();
        else if (capacity instanceof String raw && !raw.isBlank()) {
            try { extra.capacity = Integer.parseInt(raw.trim()); }
            catch (NumberFormatException e) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "정원은 숫자로 입력해 주세요."); }
        }
        if (req.get("notices") instanceof List<?> lines) {
            extra.notices = String.join("\n", lines.stream().filter(java.util.Objects::nonNull)
                .map(line -> line.toString().replace('\n', ' ')).toList());
        }
        return LinkInvitationService.forOwner(invitations.save(id,
            text(req.get("eventTitle")), when(req.get("startsAt"), "행사 일시를 확인해 주세요."),
            text(req.get("place")), text(req.get("message")), when(req.get("replyBy"), "응답 마감을 확인해 주세요."),
            extra));
    }

    @DeleteMapping("/{id}/invitation")
    public ResponseEntity<Void> deleteInvitation(@PathVariable Long id, Authentication user) {
        owned(id, user);
        invitations.delete(id);
        return ResponseEntity.noContent().build();
    }

    /** A time as the console sends it, read like a link's deadline, with this field's own complaint. */
    private Timestamp when(Object raw, String complaint) {
        try { return deadline(raw); }
        catch (ResponseStatusException invalid) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST, complaint); }
    }

    @PostMapping
    public ResponseEntity<Map<String, Object>> createLink(@RequestBody Map<String, Object> req, Authentication user) {
        // A link points at one destination: a URL somewhere else, or a document here.
        Long contentId = contentOwned(req.get("contentId"), user);
        String originalUrl = contentId != null ? null : destination(req.get("originalUrl"));
        if (contentId == null && originalUrl == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "링크가 열 대상을 정해 주세요. 주소를 입력하거나 콘텐츠를 선택하세요.");
        }
        String title = title(req.get("title"));
        String password = text(req.get("password"));
        String recipientNames = text(req.get("recipientNames"));
        if (recipientNames != null && recipientNames.length() > MAX_RECIPIENT_NAMES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "수신자 이름은 500자 이내로 입력해 주세요.");
        }
        Timestamp expiresAt = deadline(req.get("expiresAt"));
        int maxViews = maxViews(req.get("maxViews"));

        ProtectedLink link = linkService.createLink(originalUrl, contentId, title, password, expiresAt,
            recipientNames, maxViews, owner(user));
        return ResponseEntity.status(HttpStatus.CREATED).body(toSummary(link));
    }

    /** Creates one recipient-specific link from a selection in the artwork library. */
    @PostMapping("/artworks")
    public ResponseEntity<Map<String, Object>> createArtworkLink(@RequestBody Map<String, Object> req,
            Authentication user) {
        Object rawIds = req.get("artworkIds");
        if (!(rawIds instanceof List<?> values)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "전달할 작품을 선택해 주세요.");
        }
        List<Long> ids = new ArrayList<>();
        try {
            for (Object value : values) ids.add(Long.valueOf(value.toString()));
        } catch (RuntimeException invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "선택한 작품을 다시 확인해 주세요.");
        }
        Timestamp expiresAt = deadline(req.get("expiresAt"));
        int maxViews = maxViews(req.get("maxViews"));
        ArtworkDeliveryService.Delivery delivery = artworkDeliveries.create(owner(user), ids,
            text(req.get("email")), text(req.get("label")), text(req.get("title")),
            text(req.get("password")), expiresAt, maxViews, Boolean.TRUE.equals(req.get("notify")));
        Map<String, Object> body = toSummary(delivery.link());
        if (delivery.recipient() != null) {
            Map<String, Object> recipient = toRecipient(delivery.link(), delivery.recipient());
            recipient.put("deliveredVia", delivery.delivered() ? "EMAIL" : "LINK");
            body.put("recipient", recipient);
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(body);
    }

    private static String text(Object value) { return value == null ? null : value.toString(); }

    /**
     * Edits the document's own settings: title, deadline, view cap, password, destination.
     *
     * <p>Only the fields the request names change. A field left out is left alone; a
     * field sent as null or empty is cleared. Treating "not mentioned" as "clear" would
     * let a client that only meant to rename a link quietly lift its deadline.
     *
     * <p>Every field is checked before anything is written: a refused destination must
     * not leave behind the password it arrived with, removed.
     */
    @PutMapping("/{id}")
    public Map<String, Object> updateLink(@PathVariable Long id, @RequestBody Map<String, Object> req,
            Authentication user) {
        ProtectedLink current = owned(id, user);
        String title = req.containsKey("title") ? title(req.get("title")) : current.getTitle();
        Timestamp expiresAt = req.containsKey("expiresAt") ? deadline(req.get("expiresAt")) : current.getExpiresAt();
        int maxViews = req.containsKey("maxViews") ? maxViews(req.get("maxViews")) : current.getMaxViews();
        // Absent means "leave the password as it is"; present and empty means "remove it".
        String password = req.containsKey("password")
            ? (req.get("password") == null ? "" : req.get("password").toString()) : null;
        // The destination can move: a URL becomes a document written here, or the other
        // way round.
        LinkService.Destination destination = null;
        if (req.containsKey("originalUrl") || req.containsKey("contentId")) {
            Long contentId = contentOwned(req.get("contentId"), user);
            String url = contentId != null ? null : destination(req.get("originalUrl"));
            if (contentId == null && url == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "링크가 열 대상을 정해 주세요. 주소를 입력하거나 콘텐츠를 선택하세요.");
            }
            destination = new LinkService.Destination(url, contentId);
        }
        return toSummary(linkService.updateSettings(id, title, expiresAt, maxViews, password, destination));
    }

    /** Issues one more address under this link, for one more person. */
    @PostMapping("/{id}/recipients")
    public ResponseEntity<Map<String, Object>> issueRecipient(@PathVariable Long id,
            @RequestBody(required = false) Map<String, Object> req, Authentication user) {
        ProtectedLink link = owned(id, user);
        Object email = req == null ? null : req.get("email");
        Object label = req == null ? null : req.get("label");
        LinkRecipient recipient = linkService.issue(id,
            email == null ? null : email.toString(), label == null ? null : label.toString());
        Map<String, Object> body = toRecipient(link, recipient);
        // Default is to send: an address that only exists in the console has not reached
        // anybody, and copying it by hand is the exception, not the rule.
        boolean notify = req == null || !"false".equalsIgnoreCase(String.valueOf(req.get("notify")));
        boolean delivered = notify
            && linkService.notifyRecipient(link, recipient, addresses.url(link, recipient));
        body.put("deliveredVia", delivered ? "EMAIL" : "LINK");
        // Asked to mail and it did not go: the console must say so, not just show the address.
        body.put("mailFailed", notify && !delivered);
        return ResponseEntity.status(HttpStatus.CREATED).body(body);
    }

    /**
     * Issues many addresses at once, as a spreadsheet export arrives. Each row stands
     * alone: a malformed address is reported against its row and the rest still go out.
     */
    @PostMapping("/{id}/recipients/bulk")
    public Map<String, Object> issueRecipients(@PathVariable Long id,
            @RequestBody Map<String, Object> req, Authentication user) {
        ProtectedLink link = owned(id, user);
        Object rows = req.get("rows");
        if (!(rows instanceof List<?> list) || list.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "발급할 행이 없어요.");
        }
        if (list.size() > MAX_BULK_ROWS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "한 번에 " + MAX_BULK_ROWS + "행까지 올릴 수 있어요.");
        }
        boolean notify = !"false".equalsIgnoreCase(String.valueOf(req.get("notify")));
        List<Map<String, Object>> results = new ArrayList<Map<String, Object>>();
        int issued = 0, mailFailed = 0;
        for (int index = 0; index < list.size(); index++) {
            Map<String, Object> row = list.get(index) instanceof Map<?, ?> map ? castRow(map)
                : new LinkedHashMap<String, Object>();
            Map<String, Object> outcome = new LinkedHashMap<String, Object>();
            outcome.put("row", index + 1);
            outcome.put("email", row.get("email") == null ? "" : row.get("email").toString());
            try {
                LinkRecipient recipient = linkService.issue(id,
                    row.get("email") == null ? null : row.get("email").toString(),
                    row.get("label") == null ? null : row.get("label").toString());
                boolean delivered = notify
                    && linkService.notifyRecipient(link, recipient, addresses.url(link, recipient));
                outcome.put("ok", true);
                outcome.put("url", addresses.url(link, recipient));
                outcome.put("deliveredVia", delivered ? "EMAIL" : "LINK");
                if (notify && !delivered) mailFailed++;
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
        Map<String, Object> summary = new LinkedHashMap<String, Object>();
        summary.put("issued", issued);
        summary.put("mailFailed", mailFailed);
        summary.put("failed", results.size() - issued);
        summary.put("results", results);
        return summary;
    }

    private static final int MAX_BULK_ROWS = 500;

    @SuppressWarnings("unchecked")
    private static Map<String, Object> castRow(Map<?, ?> row) { return (Map<String, Object>) row; }

    /** Switches one person's address off, or back on, without touching the others. */
    @PostMapping("/{id}/recipients/{recipientId}/status")
    public Map<String, Object> setRecipientStatus(@PathVariable Long id, @PathVariable Long recipientId,
            @RequestBody Map<String, Object> req, Authentication user) {
        ProtectedLink link = owned(id, user);
        boolean revoked = Boolean.TRUE.equals(req.get("revoked"))
            || "true".equalsIgnoreCase(String.valueOf(req.get("revoked")));
        Set<Long> waiting = invitations.waiting(id);
        LinkRecipient changed = linkService.setRecipientRevoked(id, recipientId, revoked);
        invitations.notifyPromoted(id, waiting, null);
        return toRecipient(link, changed);
    }

    @DeleteMapping("/{id}/recipients/{recipientId}")
    public ResponseEntity<Void> deleteRecipient(@PathVariable Long id, @PathVariable Long recipientId,
            Authentication user) {
        owned(id, user);
        Set<Long> waiting = invitations.waiting(id);
        linkService.deleteRecipient(id, recipientId);
        invitations.notifyPromoted(id, waiting, null);
        return ResponseEntity.noContent().build();
    }

    @GetMapping({ "/s/{shortCode}", "/s/{slug}/{shortCode}" })
    public ResponseEntity<Map<String, Object>> accessLink(@PathVariable String shortCode,
            @PathVariable(required = false) String slug) {
        Optional<LinkRecipient> optRecipient = linkService.recipientByCode(shortCode);
        if (!optRecipient.isPresent()) {
            return ResponseEntity.notFound().build();
        }
        LinkRecipient recipient = optRecipient.get();
        Optional<ProtectedLink> optLink = linkService.getLink(recipient.linkId);
        if (!optLink.isPresent()) {
            return ResponseEntity.notFound().build();
        }
        ProtectedLink link = optLink.get();
        // A slug that names a different account is not this link's address.
        if (!addresses.matches(link, slug)) {
            return ResponseEntity.notFound().build();
        }
        // Opening the address is itself worth recording: it tells the sender the message
        // arrived, which the passkey event alone cannot.
        linkService.recordOpen(link.getId(), recipient.id);
        // Every open, not only the first one the table above keeps.
        ActivityLog.emit(Activity.of(Activity.LINK, "link.opened").summary(link.getTitle())
            .actor("ANON", null, recipient.email).put("link", link.getId()).put("recipient", recipient.id)
            .put("email", recipient.email).put("claimed", recipient.claimed())
            .put("expired", link.isExpired() || recipient.revoked()).put("viewCount", link.getViewCount()));
        Map<String, Object> body = new LinkedHashMap<String, Object>();
        body.put("shortCode", recipient.shortCode);
        // For an unclaimed link, which way the page offers first: "existing" when whoever this
        // was sent to has claimed something before, so they answer that passkey rather than
        // make a second one. Only a hint; the passkey decides.
        if (!recipient.claimed()) body.put("suggest", claim.suggestion(recipient.email, null));
        body.put("expiresAt", link.getExpiresAt());
        body.put("maxViews", link.getMaxViews());
        body.put("viewCount", link.getViewCount());
        // The canonical address, so a bare /s/{code} can move the visitor onto it.
        body.put("issuer", addresses.slugFor(link).orElse(null));
        body.put("path", addresses.path(link, recipient));
        body.put("title", link.getTitle());
        body.put("hasPassword", link.hasPassword());
        // A revoked address is closed for this person only; it reads as expired to them.
        body.put("expired", link.isExpired() || recipient.revoked());
        body.put("exhausted", link.getMaxViews() > 0 && link.getViewCount() >= link.getMaxViews());
        body.put("claimed", recipient.claimed());
        // Whoever opens the address sees only who it was meant for, never the full address.
        body.put("issuedTo", com.plink.ticket.service.TicketService.mask(recipient.email));
        return ResponseEntity.ok(body);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteLink(@PathVariable Long id, Authentication user) {
        owned(id, user);
        linkService.deleteLink(id);
        return ResponseEntity.noContent().build();
    }

    /** The id only if this account wrote that document; anything else is refused. */
    private Long contentOwned(Object raw, Authentication user) {
        if (raw == null || raw.toString().isBlank()) return null;
        long id;
        try { id = Long.parseLong(raw.toString()); }
        catch (NumberFormatException bad) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "콘텐츠를 확인해 주세요.");
        }
        com.plink.model.LinkContent content = contents.findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "콘텐츠를 찾을 수 없어요."));
        if (!owner(user).equals(content.ownerSub)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "콘텐츠를 찾을 수 없어요.");
        }
        return content.id;
    }

    private Map<String, Object> toSummary(ProtectedLink link) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("id", link.getId());
        m.put("shortCode", link.getShortCode());
        m.put("originalUrl", link.getOriginalUrl());
        m.put("contentId", link.getContentId());
        m.put("contentTitle", link.getContentId() == null ? null
            : contents.findById(link.getContentId()).map(content -> content.title).orElse(null));
        m.put("title", link.getTitle());
        m.put("hasPassword", link.hasPassword());
        m.put("expiresAt", link.getExpiresAt());
        m.put("recipientNames", link.getRecipientNames());
        m.put("maxViews", link.getMaxViews());
        m.put("viewCount", link.getViewCount());
        m.put("createdAt", link.getCreatedAt());
        m.put("recipientCount", linkService.recipientCount(link.getId()));
        m.put("claimedCount", linkService.claimedCount(link.getId()));
        return m;
    }

    private Map<String, Object> toRecipient(ProtectedLink link, LinkRecipient recipient) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("id", recipient.id);
        m.put("shortCode", recipient.shortCode);
        m.put("url", addresses.url(link, recipient));
        m.put("email", recipient.email);
        m.put("label", recipient.label);
        m.put("status", recipient.status);
        m.put("revoked", recipient.revoked());
        m.put("claimed", recipient.claimed());
        m.put("holderEmail", recipient.receiverName);
        m.put("viewCount", recipient.viewCount);
        m.put("createdAt", recipient.createdAt);
        m.put("claimedAt", recipient.claimedAt);
        m.put("rsvp", recipient.rsvp);
        m.put("rsvpAt", recipient.rsvpAt);
        return m;
    }
}
