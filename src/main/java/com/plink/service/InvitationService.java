package com.plink.service;

import com.plink.model.Invitation;
import com.plink.model.InvitationGuest;
import com.plink.model.LinkRecipient;
import com.plink.model.ProtectedLink;
import com.plink.repository.InvitationGuestRepository;
import com.plink.repository.InvitationRepository;
import com.plink.repository.LinkRecipientRepository;
import com.plink.repository.LinkRepository;
import com.plink.ticket.config.TicketProperties;
import com.plink.ticket.service.EmailSender;
import jakarta.servlet.http.HttpSession;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Invitations on their own: an owner writes one, adds the people invited, and each answers
 * on their own address once their passkey has opened it in that browser. A protected link
 * can go along as material; each guest then gets their own address on it as well.
 */
@Service
public class InvitationService {
    public static final String ATTENDING = "ATTENDING";
    public static final String DECLINED = "DECLINED";
    /** The guests whose passkey has opened their invitation in this session. */
    private static final String OPENED = "plink.invitation.opened";

    private static final int MAX_CAPACITY = 100000;
    private static final int MAX_SHORT = 60, MAX_CONTACT = 120, MAX_NOTICES = 10, MAX_NOTICE = 180;
    static final int MAX_EVENT_TITLE = 80, MAX_PLACE = 120, MAX_MESSAGE = 500;
    private static final int MAX_BULK_ROWS = 500;
    private static final Logger log = LoggerFactory.getLogger(InvitationService.class);

    private final InvitationRepository invitations;
    private final InvitationGuestRepository guests;
    private final LinkRepository links;
    private final LinkRecipientRepository recipients;
    private final LinkService linkService;
    private final LinkAddresses addresses;
    private final EmailSender mail;
    private final TicketProperties properties;
    private final com.plink.ticket.service.TicketService tickets;
    private final com.plink.ticket.repository.TicketRepository ticketRows;
    private final com.plink.ticket.repository.EventSessionRepository sessions;
    private final com.plink.ticket.service.EventAccess eventAccess;
    private final org.springframework.transaction.support.TransactionTemplate transactions;

    public InvitationService(InvitationRepository invitations, InvitationGuestRepository guests, LinkRepository links,
            LinkRecipientRepository recipients, LinkService linkService, LinkAddresses addresses, EmailSender mail,
            TicketProperties properties, com.plink.ticket.service.TicketService tickets,
            com.plink.ticket.repository.TicketRepository ticketRows,
            com.plink.ticket.repository.EventSessionRepository sessions,
            com.plink.ticket.service.EventAccess eventAccess,
            org.springframework.transaction.PlatformTransactionManager transactionManager) {
        this.transactions = new org.springframework.transaction.support.TransactionTemplate(transactionManager);
        this.eventAccess = eventAccess;
        this.tickets = tickets;
        this.ticketRows = ticketRows;
        this.sessions = sessions;
        this.invitations = invitations;
        this.guests = guests;
        this.links = links;
        this.recipients = recipients;
        this.linkService = linkService;
        this.addresses = addresses;
        this.mail = mail;
        this.properties = properties;
    }

    // ---- The owner's side ------------------------------------------------------------------

    /** The invitation, if this owner has it; anybody else's reads as not there. */
    public Invitation owned(long id, String ownerSub) {
        return invitations.findById(id).filter(invitation -> invitation.ownerSub.equals(ownerSub))
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "초대장을 찾을 수 없어요."));
    }

    /** This owner's invitations, each with its guests' answers counted. */
    public List<Map<String, Object>> summaries(String ownerSub) {
        List<Map<String, Object>> result = new ArrayList<Map<String, Object>>();
        for (Map<String, Object> row : invitations.summariesByOwner(ownerSub)) {
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            m.put("id", number(row.get("id")));
            m.put("eventTitle", row.get("event_title"));
            m.put("startsAt", row.get("starts_at"));
            m.put("place", row.get("place"));
            m.put("replyBy", row.get("reply_by"));
            m.put("linkId", row.get("link_id") == null ? null : number(row.get("link_id")));
            m.put("linkTitle", row.get("link_title"));
            long total = number(row.get("guests"));
            long attending = number(row.get("attending"));
            long declined = number(row.get("declined"));
            m.put("guests", total);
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

    /**
     * Writes a new invitation ({@code id} null) or changes one, checked as the console would
     * phrase it. {@code fields} carries everything but the owner and the id.
     */
    public Invitation save(String ownerSub, Long id, Invitation fields) {
        return save(ownerSub, id, fields, false).invitation();
    }

    /**
     * What a save did: the invitation as stored and, when the guests were to be told, how
     * many were mailed the changes and how many mails did not go. {@code changed} is false
     * when nothing a guest sees was different, and then nobody is mailed.
     */
    public record Saved(Invitation invitation, boolean changed, int notified, int notifyFailed) {}

    /**
     * {@link #save(String, Long, Invitation)}, and for a change with {@code notifyGuests},
     * a mail to every guest still invited listing what changed.
     */
    public Saved save(String ownerSub, Long id, Invitation fields, boolean notifyGuests) {
        Invitation before = id == null ? null : owned(id, ownerSub);
        String title = trimmed(fields.eventTitle);
        if (title == null) throw bad("행사 이름을 입력해 주세요.");
        if (title.length() > MAX_EVENT_TITLE) throw bad("행사 이름은 " + MAX_EVENT_TITLE + "자 이내로 입력해 주세요.");
        String where = trimmed(fields.place);
        if (where != null && where.length() > MAX_PLACE) throw bad("장소는 " + MAX_PLACE + "자 이내로 입력해 주세요.");
        String note = trimmed(fields.message);
        if (note != null && note.length() > MAX_MESSAGE) throw bad("안내 문구는 " + MAX_MESSAGE + "자 이내로 입력해 주세요.");
        // A date already set may lie in the past by now and stays as it is; a date being set
        // has to be ahead, or the invitation would open already closed.
        Timestamp now = new Timestamp(System.currentTimeMillis());
        if (fields.startsAt != null && fields.startsAt.before(now)
                && !fields.startsAt.equals(before == null ? null : before.startsAt)) {
            throw bad("행사 일시는 지금 이후로 정해 주세요.");
        }
        if (fields.replyBy != null && fields.replyBy.before(now)
                && !fields.replyBy.equals(before == null ? null : before.replyBy)) {
            throw bad("응답 마감은 지금 이후로 정해 주세요.");
        }
        if (fields.startsAt != null && fields.replyBy != null && fields.replyBy.after(fields.startsAt)) {
            throw bad("응답 마감은 행사 일시 전으로 정해 주세요.");
        }
        String admission = trimmed(fields.admission);
        if (admission != null && !admission.equals("FIRST_COME") && !admission.equals("LOTTERY")) {
            throw bad("참가 방식은 선착순 또는 추첨으로 골라 주세요.");
        }
        List<String> lines = fields.noticeList();
        if (lines.size() > MAX_NOTICES) throw bad("안내 사항은 " + MAX_NOTICES + "개까지 넣을 수 있어요.");
        for (String line : lines) {
            if (line.length() > MAX_NOTICE) throw bad("안내 사항 한 줄은 " + MAX_NOTICE + "자 이내로 입력해 주세요.");
        }
        if (fields.capacity != null && (fields.capacity < 1 || fields.capacity > MAX_CAPACITY)) {
            throw bad("정원은 1명에서 " + MAX_CAPACITY + "명 사이로 입력해 주세요.");
        }
        // Material has to be this owner's, and open: an expired link would send guests to a dead end.
        boolean newMaterial = fields.linkId != null && !fields.linkId.equals(before == null ? null : before.linkId);
        if (fields.linkId != null) {
            ProtectedLink link = links.findById(fields.linkId).filter(found -> ownerSub.equals(found.getOwnerSub()))
                .orElseThrow(() -> bad("함께 보낼 자료를 다시 골라 주세요."));
            if (newMaterial && link.isExpired()) throw bad("만료된 링크는 자료로 붙일 수 없어요. 링크의 만료일을 먼저 늘려 주세요.");
        }

        Invitation invitation = new Invitation();
        invitation.id = before == null ? 0 : before.id;
        invitation.ownerSub = ownerSub;
        invitation.linkId = fields.linkId;
        invitation.eventTitle = title;
        invitation.startsAt = fields.startsAt;
        invitation.place = where;
        invitation.message = note;
        invitation.replyBy = fields.replyBy;
        invitation.duration = limited(fields.duration, MAX_SHORT, "진행 시간");
        invitation.fee = limited(fields.fee, MAX_SHORT, "요금");
        invitation.contact = limited(fields.contact, MAX_CONTACT, "문의");
        invitation.admission = admission;
        invitation.notices = lines.isEmpty() ? null : String.join("\n", lines);
        invitation.capacity = fields.capacity;

        Set<Long> waiting = before == null ? Set.of() : waiting(before);
        long saved = invitations.save(invitation);
        Invitation result = invitations.findById(saved).orElseThrow();
        // New material: everyone already invited gets their own address on it too.
        if (newMaterial && before != null) {
            for (InvitationGuest guest : guests.findByInvitation(saved)) {
                if (!guest.revoked()) attachMaterial(result, guest);
            }
        }
        notifyPromoted(result, waiting, null);
        if (before == null) return new Saved(result, true, 0, 0);
        syncTickets(result);
        List<String> changes = changes(before, result);
        if (changes.isEmpty() || !notifyGuests) return new Saved(result, !changes.isEmpty(), 0, 0);
        int told = 0, failed = 0;
        for (InvitationGuest guest : guests.findByInvitation(saved)) {
            if (guest.revoked()) continue;
            if (sendChanges(result, guest, changes)) told++; else failed++;
        }
        return new Saved(result, true, told, failed);
    }

    /**
     * What a guest would notice between two versions of the invitation, one line each in
     * the words of the mail. The message and the notices are long; their new wording is
     * shown rather than a before and after.
     */
    List<String> changes(Invitation before, Invitation after) {
        List<String> lines = new ArrayList<String>();
        changed(lines, "행사 이름", before.eventTitle, after.eventTitle);
        changed(lines, "일시", mailTime(before.startsAt), mailTime(after.startsAt));
        changed(lines, "진행 시간", before.duration, after.duration);
        changed(lines, "장소", before.place, after.place);
        changed(lines, "요금", before.fee, after.fee);
        changed(lines, "참가 방식", before.admissionLabel(), after.admissionLabel());
        changed(lines, "정원", before.capacity == null ? null : before.capacity + "명",
            after.capacity == null ? null : after.capacity + "명");
        changed(lines, "응답 마감", mailTime(before.replyBy), mailTime(after.replyBy));
        changed(lines, "문의", before.contact, after.contact);
        if (!java.util.Objects.equals(before.linkId, after.linkId)) {
            String was = material(before).map(ProtectedLink::getTitle).orElse(null);
            String now = material(after).map(ProtectedLink::getTitle).orElse(null);
            lines.add(after.linkId == null ? "함께 보내 드린 자료: 빠졌어요"
                : before.linkId == null ? "함께 보내 드린 자료: " + (now == null ? "자료" : now) + " 추가"
                : "함께 보내 드린 자료: " + (was == null ? "자료" : was) + " → " + (now == null ? "자료" : now));
        }
        if (!java.util.Objects.equals(before.message, after.message)) {
            lines.add(after.message == null ? "안내 문구: 빠졌어요" : "안내 문구가 바뀌었어요:\n" + indent(after.message));
        }
        if (!before.noticeList().equals(after.noticeList())) {
            lines.add(after.noticeList().isEmpty() ? "안내 사항: 빠졌어요"
                : "안내 사항이 바뀌었어요:\n" + indent(String.join("\n", after.noticeList())));
        }
        return lines;
    }

    private static void changed(List<String> lines, String label, String was, String now) {
        if (java.util.Objects.equals(was, now)) return;
        lines.add(label + ": " + (was == null ? "없음" : was) + " → " + (now == null ? "없음" : now));
    }

    private static String indent(String text) {
        StringBuilder out = new StringBuilder();
        for (String line : text.split("\n")) out.append(out.length() == 0 ? "" : "\n").append("  ").append(line);
        return out.toString();
    }

    private String mailTime(Timestamp at) {
        return at == null ? null : properties.mailTime(at.toInstant());
    }

    private boolean sendChanges(Invitation invitation, InvitationGuest guest, List<String> changes) {
        StringBuilder body = new StringBuilder();
        body.append("[").append(invitation.eventTitle).append("] 초대장에서 아래 내용이 바뀌었어요.\n\n");
        for (String line : changes) body.append("- ").append(line).append("\n");
        body.append("\n바뀐 초대장 전체는 아래 주소에서 볼 수 있어요.");
        if (invitation.open()) body.append(" 참석 여부가 달라졌다면 같은 화면에서 바꿔 주세요.");
        body.append("\n\n").append(url(invitation, guest));
        if (invitation.contact != null) body.append("\n\n문의: ").append(invitation.contact);
        return send(guest.email, "[" + invitation.eventTitle + "] 초대장 내용이 바뀌었어요", body.toString(), invitation.id);
    }

    /** Removes the invitation, its guests, and the addresses made for them on its material. */
    public void delete(Invitation invitation) {
        for (InvitationGuest guest : guests.findByInvitation(invitation.id)) {
            dropMaterial(guest);
            revokeTicket(guest);
        }
        invitations.delete(invitation.id);
    }

    /** The outcome of inviting one person: the guest, and whether the mail went. */
    public record Added(InvitationGuest guest, boolean delivered, boolean mailFailed, boolean materialSkipped) {}

    static final String DUPLICATE = "이미 받는 분으로 등록된 이메일이에요.";
    static final String DUPLICATE_REVOKED =
        "비활성화된 받는 분으로 이미 등록된 이메일이에요. 목록에서 '다시 사용'을 눌러 주세요.";

    /** Invites one person: their own address, the material's address if any, and the mail if asked. */
    public Added addGuest(Invitation invitation, String email, String label, boolean notify) {
        String address = email == null ? "" : email.trim().toLowerCase(java.util.Locale.ROOT);
        if (address.isEmpty() || address.length() > 255
                || address.indexOf('@') < 1 || address.indexOf('@') != address.lastIndexOf('@')
                || address.endsWith("@") || address.contains(" ")) {
            throw bad("받는 분 이메일을 입력해 주세요.");
        }
        String memo = trimmed(label);
        if (memo != null && memo.length() > 255) throw bad("메모는 255자 이내로 입력해 주세요.");
        // One guest per email, as one ticket per address per event. Held on the invitation's
        // row so two adds of one email at once cannot both pass. A deleted guest is gone and
        // does not count; one switched off does, and is switched back on instead.
        long id = transactions.execute(status -> {
            invitations.lock(invitation.id);
            List<InvitationGuest> same = guests.findByInvitationAndEmail(invitation.id, address);
            if (!same.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                    same.stream().allMatch(InvitationGuest::revoked) ? DUPLICATE_REVOKED : DUPLICATE);
            }
            String code;
            do { code = linkService.generateShortCode(); } while (guests.codeTaken(code));
            return guests.insert(invitation.id, code, address, memo);
        });
        InvitationGuest guest = guests.findById(id).orElseThrow();
        boolean skipped = invitation.linkId != null && !attachMaterial(invitation, guest);
        guest = guests.findById(id).orElseThrow();
        boolean delivered = notify && sendInvitation(invitation, guest);
        return new Added(guest, delivered, notify && !delivered, skipped);
    }

    /** Invites many people as a spreadsheet arrives: each row stands alone. */
    public Map<String, Object> addGuests(Invitation invitation, List<?> rows, boolean notify) {
        if (rows == null || rows.isEmpty()) throw bad("초대할 행이 없어요.");
        if (rows.size() > MAX_BULK_ROWS) throw bad("한 번에 " + MAX_BULK_ROWS + "행까지 올릴 수 있어요.");
        List<Map<String, Object>> results = new ArrayList<Map<String, Object>>();
        int added = 0, failed = 0, mailFailed = 0;
        for (int index = 0; index < rows.size(); index++) {
            Map<?, ?> row = rows.get(index) instanceof Map<?, ?> map ? map : Map.of();
            Object email = row.get("email"), label = row.get("label");
            Map<String, Object> outcome = new LinkedHashMap<String, Object>();
            outcome.put("row", index + 1);
            outcome.put("email", email == null ? "" : email.toString());
            try {
                Added one = addGuest(invitation, email == null ? null : email.toString(),
                    label == null ? null : label.toString(), notify);
                outcome.put("ok", true);
                outcome.put("url", url(invitation, one.guest()));
                outcome.put("deliveredVia", one.delivered() ? "EMAIL" : "LINK");
                if (one.mailFailed()) mailFailed++;
                added++;
            } catch (ResponseStatusException refused) {
                outcome.put("ok", false);
                outcome.put("error", refused.getReason());
                failed++;
            }
            results.add(outcome);
        }
        Map<String, Object> summary = new LinkedHashMap<String, Object>();
        summary.put("issued", added);
        summary.put("failed", failed);
        summary.put("mailFailed", mailFailed);
        summary.put("results", results);
        return summary;
    }

    public InvitationGuest guest(Invitation invitation, long guestId) {
        return guests.findById(guestId).filter(guest -> guest.invitationId == invitation.id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "받는 분을 찾을 수 없어요."));
    }

    /**
     * Switches one guest's address off, or back on - and their address on the material with it.
     * A guest switched back on who had said yes joins the end of a first-come line as of now,
     * not their old place in it: whoever moved up while they were off, and was told so, keeps
     * the place and any ticket that came with it.
     */
    public InvitationGuest setGuestRevoked(Invitation invitation, long guestId, boolean revoked) {
        InvitationGuest guest = guest(invitation, guestId);
        Set<Long> waiting = waiting(invitation);
        guests.updateStatus(guest.id, revoked ? "REVOKED" : guest.claimed() ? "BOUND" : "ISSUED");
        if (!revoked && guest.revoked()) guests.requeue(guest.id);
        if (guest.linkRecipientId != null) {
            recipients.findById(guest.linkRecipientId).ifPresent(recipient ->
                recipients.updateStatus(recipient.id, revoked ? "REVOKED" : recipient.claimed() ? "BOUND" : "ISSUED"));
        }
        notifyPromoted(invitation, waiting, null);
        syncTickets(invitation);
        return guests.findById(guest.id).orElseThrow();
    }

    public void deleteGuest(Invitation invitation, long guestId) {
        InvitationGuest guest = guest(invitation, guestId);
        Set<Long> waiting = waiting(invitation);
        dropMaterial(guest);
        revokeTicket(guest);
        guests.delete(guest.id);
        notifyPromoted(invitation, waiting, null);
        syncTickets(invitation);
    }

    /** Mails the invitation to this guest again - never to one whose address is switched off. */
    public boolean resend(Invitation invitation, long guestId) {
        InvitationGuest guest = guest(invitation, guestId);
        if (guest.revoked()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "비활성화된 받는 분에게는 보낼 수 없어요. 다시 사용으로 바꾼 뒤 보내 주세요.");
        }
        return sendInvitation(invitation, guest);
    }

    /** The invitation as its owner edits it, with the material it carries. */
    public Map<String, Object> forOwner(Invitation invitation) {
        Map<String, Object> body = details(invitation);
        body.put("id", invitation.id);
        body.put("linkId", invitation.linkId);
        Optional<ProtectedLink> link = material(invitation);
        body.put("linkTitle", link.map(ProtectedLink::getTitle).orElse(null));
        body.put("linkExpired", link.map(ProtectedLink::isExpired).orElse(false));
        body.put("updatedAt", invitation.updatedAt);
        body.put("ticketSessionId", invitation.ticketSessionId);
        body.put("ticketSessionName", invitation.ticketSessionId == null ? null
            : sessions.findById(invitation.ticketSessionId).map(session -> session.name).orElse(null));
        return body;
    }

    /** Each guest as the console lists them, with where they stand under a first-come limit. */
    public List<Map<String, Object>> guestRows(Invitation invitation) {
        Map<Long, Standing> places = standings(invitation);
        List<Map<String, Object>> rows = new ArrayList<Map<String, Object>>();
        for (InvitationGuest guest : guests.findByInvitation(invitation.id)) {
            Map<String, Object> row = guestRow(invitation, guest);
            Standing place = places.get(guest.id);
            row.put("standing", place == null ? null : place.state());
            row.put("standingPosition", place == null ? null : place.position());
            rows.add(row);
        }
        return rows;
    }

    public Map<String, Object> guestRow(Invitation invitation, InvitationGuest guest) {
        Map<String, Object> row = new LinkedHashMap<String, Object>();
        row.put("id", guest.id);
        row.put("email", guest.email);
        row.put("label", guest.label);
        row.put("url", url(invitation, guest));
        row.put("revoked", guest.revoked());
        row.put("claimed", guest.claimed());
        row.put("openedAt", guest.openedAt);
        row.put("rsvp", guest.rsvp);
        row.put("rsvpAt", guest.rsvpAt);
        row.put("hasMaterial", guest.linkRecipientId != null);
        // ISSUED until they register it, BOUND after, REVOKED when switched off.
        row.put("ticket", guest.ticketId == null ? null
            : ticketRows.findById(guest.ticketId).map(ticket -> ticket.status).orElse(null));
        return row;
    }

    // ---- The guest's side ------------------------------------------------------------------

    public Optional<InvitationGuest> guestByCode(String code) { return guests.findByCode(code); }

    public Optional<Invitation> find(long id) { return invitations.findById(id); }

    public void recordOpen(InvitationGuest guest) { guests.recordOpen(guest.id); }

    /** Notes that this guest's passkey opened their invitation here: they may now answer. */
    public void granted(HttpSession session, InvitationGuest guest) {
        synchronized (session) {
            @SuppressWarnings("unchecked")
            Set<Long> opened = (Set<Long>) session.getAttribute(OPENED);
            Set<Long> next = opened == null ? new HashSet<Long>() : new HashSet<Long>(opened);
            next.add(guest.id);
            session.setAttribute(OPENED, next);
        }
    }

    /** Whether this guest's passkey has opened their invitation in this browser session. */
    public boolean isGranted(HttpSession session, long guestId) {
        if (session == null) return false;
        Object opened;
        synchronized (session) { opened = session.getAttribute(OPENED); }
        return opened instanceof Set<?> ids && ids.contains(guestId);
    }

    /**
     * Whether the material address may open here without a second passkey: a guest whose
     * passkey opened their invitation in this session holds that very address, bound to
     * the same person, and is still invited. No session, nothing granted.
     */
    public boolean materialGranted(HttpSession session, LinkRecipient recipient) {
        if (session == null || recipient.holderId == null) return false;
        Object opened;
        synchronized (session) { opened = session.getAttribute(OPENED); }
        if (!(opened instanceof Set<?> ids)) return false;
        for (Object id : ids) {
            if (!(id instanceof Long guestId)) continue;
            Optional<InvitationGuest> guest = guests.findById(guestId);
            if (guest.isPresent() && !guest.get().revoked() && guest.get().linkRecipientId != null
                    && guest.get().linkRecipientId == recipient.id && recipient.holderId.equals(guest.get().holderId)) {
                return true;
            }
        }
        return false;
    }

    /** The person whose passkey just opened the invitation now holds the material's address as well. */
    public void boundTo(InvitationGuest guest, long holderId) {
        if (guest.linkRecipientId != null) recipients.bindIfUnclaimed(guest.linkRecipientId, holderId);
    }

    /** One guest's answer, given on their own opened invitation. */
    public Map<String, Object> reply(String code, String answer, HttpSession session) {
        InvitationGuest guest = guests.findByCode(code)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "초대장을 찾을 수 없어요."));
        if (!isGranted(session, guest.id)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "패스키로 초대장을 다시 연 뒤에 응답해 주세요.");
        }
        if (guest.revoked()) throw new ResponseStatusException(HttpStatus.GONE, "사용할 수 없는 초대장이에요.");
        Invitation invitation = invitations.findById(guest.invitationId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "초대장을 찾을 수 없어요."));
        if (!invitation.open()) throw new ResponseStatusException(HttpStatus.CONFLICT, "응답 마감이 지났어요.");
        if (!ATTENDING.equals(answer) && !DECLINED.equals(answer)) throw bad("참석 또는 불참을 골라 주세요.");
        Set<Long> waiting = waiting(invitation);
        guests.setRsvp(guest.id, answer);
        // The one answering sees where they stand on the page; whoever moved up because of it is mailed.
        notifyPromoted(invitation, waiting, guest.id);
        syncTickets(invitation);
        return forGuest(invitation, guests.findById(guest.id).orElseThrow());
    }

    /** What the guest sees of the invitation, with their own answer and the material's address. */
    public Map<String, Object> forGuest(Invitation invitation, InvitationGuest guest) {
        Map<String, Object> body = details(invitation);
        body.put("rsvp", guest.rsvp);
        body.put("rsvpAt", guest.rsvpAt);
        if (invitation.firstComeWithLimit()) {
            Map<Long, Standing> places = standings(invitation);
            long confirmed = places.values().stream().filter(place -> Standing.CONFIRMED.equals(place.state())).count();
            body.put("seatsLeft", Math.max(0, invitation.capacity - confirmed));
            Standing mine = places.get(guest.id);
            body.put("standing", mine == null ? null : mine.state());
            body.put("waitlistPosition", mine != null && Standing.WAITLIST.equals(mine.state()) ? mine.position() : null);
        }
        body.put("material", materialFor(invitation, guest));
        body.put("ticket", ticketFor(guest));
        return body;
    }

    /** The guest's entry ticket, while it can be used: where it opens and whether they have registered it. */
    private Map<String, Object> ticketFor(InvitationGuest guest) {
        if (guest.ticketId == null || guest.revoked()) return null;
        Optional<com.plink.ticket.model.Ticket> ticket = ticketRows.findById(guest.ticketId);
        Optional<String> url = ticket.flatMap(tickets::linkFor);
        if (url.isEmpty()) return null;
        Map<String, Object> view = new LinkedHashMap<String, Object>();
        view.put("url", url.get());
        view.put("claimed", ticket.get().claimed());
        return view;
    }

    // ---- Entry tickets ---------------------------------------------------------------------

    /**
     * Whether this guest has a place: said yes and, under a first-come limit, is among the
     * confirmed. Only they hold an entry ticket.
     */
    private static boolean admitted(Invitation invitation, InvitationGuest guest, Map<Long, Standing> places) {
        if (guest.revoked() || !ATTENDING.equals(guest.rsvp)) return false;
        if (!invitation.firstComeWithLimit()) return true;
        Standing place = places.get(guest.id);
        return place != null && Standing.CONFIRMED.equals(place.state());
    }

    /** What one press of the button came to. */
    public record TicketRun(long sessionId, String sessionName, int issued, int restored, int linked,
            int mailFailed, List<String> failed) {}

    /**
     * Issues an entry ticket on the invitation's ticket event to every guest who has a place
     * and holds none yet. The event is the one already attached; or {@code sessionId}, which
     * attaches it; or, with {@code createEvent}, a new one made from the invitation's own
     * name, date and place. A guest whose ticket was switched off gets it back, with a mail
     * saying so when {@code notify}; one who already holds a ticket there under the same
     * address is matched to it rather than issued a second.
     */
    public TicketRun issueTickets(Invitation invitation, Long sessionId, boolean createEvent, boolean notify) {
        Long target = invitation.ticketSessionId;
        List<InvitationGuest> all = guests.findByInvitation(invitation.id);
        boolean anyTicket = all.stream().anyMatch(guest -> guest.ticketId != null);
        if (createEvent || (sessionId != null && !sessionId.equals(target))) {
            if (anyTicket) throw bad("이미 입장권을 발급한 뒤에는 이벤트를 바꿀 수 없어요.");
            if (createEvent) {
                if (invitation.startsAt == null) throw bad("새 입장 이벤트를 만들려면 초대장의 행사 일시를 먼저 정해 주세요.");
                // The invitation's owner made it, so it is theirs.
                target = sessions.insert(invitation.eventTitle, invitation.place, invitation.startsAt, null,
                    invitation.ownerSub);
            } else {
                target = ownEvent(invitation, sessionId).id;
            }
            invitations.setTicketSession(invitation.id, target);
        }
        if (target == null) throw bad("입장권을 발급할 이벤트를 골라 주세요.");
        long event = target;
        // Also the event attached before: only one its owner may manage takes tickets from here.
        com.plink.ticket.model.EventSession session = ownEvent(invitation, event);

        Map<Long, Standing> places = standings(invitation);
        int issued = 0, restored = 0, linked = 0, mailFailed = 0;
        List<String> failed = new ArrayList<String>();
        for (InvitationGuest guest : all) {
            if (!admitted(invitation, guest, places)) continue;
            try {
                Optional<com.plink.ticket.model.Ticket> held = guest.ticketId == null ? Optional.empty()
                    : ticketRows.findById(guest.ticketId).filter(ticket -> ticket.sessionId == event);
                if (held.isPresent()) {
                    if (held.get().revoked()) {
                        tickets.setRevoked(held.get().id, false);
                        restored++;
                        // The holder was told nothing when it went off, but may have tried it
                        // since: say it works again, on the link they already have.
                        if (notify && !tickets.mailRestored(held.get().id)) mailFailed++;
                    }
                    continue;
                }
                List<com.plink.ticket.model.Ticket> live = ticketRows.findLiveBySessionAndEmail(event, guest.email);
                if (!live.isEmpty()) {
                    guests.setTicket(guest.id, live.get(0).id);
                    linked++;
                    continue;
                }
                Map<String, Object> made = tickets.issue(event, guest.email, null, null, null, notify);
                guests.setTicket(guest.id, ((Number) made.get("ticketId")).longValue());
                issued++;
                if (notify && "LINK".equals(made.get("deliveredVia"))) mailFailed++;
            } catch (ResponseStatusException refused) {
                failed.add(guest.email + ": " + refused.getReason());
            }
        }
        return new TicketRun(event, session.name, issued, restored, linked, mailFailed, failed);
    }

    /** Switches off the ticket of every guest who no longer has a place: said no, switched off, or moved to the waitlist. */
    private void syncTickets(Invitation stale) {
        Invitation invitation = invitations.findById(stale.id).orElse(null);
        if (invitation == null) return;
        Map<Long, Standing> places = standings(invitation);
        for (InvitationGuest guest : guests.findByInvitation(invitation.id)) {
            if (guest.ticketId != null && !admitted(invitation, guest, places)) revokeTicket(guest);
        }
    }

    private void revokeTicket(InvitationGuest guest) {
        if (guest.ticketId == null) return;
        ticketRows.findById(guest.ticketId).filter(ticket -> !ticket.revoked())
            .ifPresent(ticket -> tickets.setRevoked(ticket.id, true));
    }

    /** The guest's own address on the material, while both are usable. */
    private Map<String, Object> materialFor(Invitation invitation, InvitationGuest guest) {
        if (guest.linkRecipientId == null) return null;
        Optional<ProtectedLink> link = material(invitation);
        Optional<LinkRecipient> recipient = recipients.findById(guest.linkRecipientId);
        if (link.isEmpty() || recipient.isEmpty() || recipient.get().linkId != link.get().getId()) return null;
        Map<String, Object> material = new LinkedHashMap<String, Object>();
        material.put("title", link.get().getTitle());
        material.put("url", addresses.path(link.get(), recipient.get()));
        material.put("available", !link.get().isExpired() && !recipient.get().revoked());
        return material;
    }

    // ---- First come, and the waitlist ------------------------------------------------------

    /** A guest's place under a first-come limit: confirmed, or waiting, with their number in that line. */
    public record Standing(String state, int position) {
        public static final String CONFIRMED = "CONFIRMED", WAITLIST = "WAITLIST";
    }

    /**
     * For a first-come invitation with a capacity, where each guest who said yes stands: the
     * first {@code capacity} by the time of their answer are confirmed, the rest wait in that
     * order. Nothing is stored, so a confirmed guest who says no moves the next one up at once.
     * Empty for any other invitation.
     */
    public Map<Long, Standing> standings(Invitation invitation) {
        if (!invitation.firstComeWithLimit()) return Map.of();
        List<InvitationGuest> yes = guests.findByInvitation(invitation.id).stream()
            .filter(guest -> !guest.revoked() && ATTENDING.equals(guest.rsvp))
            .sorted(Comparator.comparing((InvitationGuest guest) -> guest.rsvpAt,
                    Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparingLong(guest -> guest.id))
            .toList();
        Map<Long, Standing> places = new HashMap<Long, Standing>();
        for (int i = 0; i < yes.size(); i++) {
            places.put(yes.get(i).id, i < invitation.capacity
                ? new Standing(Standing.CONFIRMED, i + 1)
                : new Standing(Standing.WAITLIST, i - invitation.capacity + 1));
        }
        return places;
    }

    /** Who is waiting for a place now: taken before a change, to compare after. */
    private Set<Long> waiting(Invitation invitation) {
        Set<Long> ids = new HashSet<Long>();
        standings(invitation).forEach((id, place) -> { if (Standing.WAITLIST.equals(place.state())) ids.add(id); });
        return ids;
    }

    /**
     * Mails each guest who was waiting and now holds a place: a confirmed guest said no, an
     * address was switched off, or the capacity grew. Only a move up from the waitlist is
     * mailed - not a first yes, which the guest sees on the page as they give it.
     */
    private int notifyPromoted(Invitation stale, Set<Long> wasWaiting, Long except) {
        if (wasWaiting.isEmpty()) return 0;
        Invitation invitation = invitations.findById(stale.id).orElse(null);
        if (invitation == null) return 0;
        int told = 0;
        for (Map.Entry<Long, Standing> entry : standings(invitation).entrySet()) {
            if (!Standing.CONFIRMED.equals(entry.getValue().state()) || !wasWaiting.contains(entry.getKey())
                    || entry.getKey().equals(except)) continue;
            InvitationGuest guest = guests.findById(entry.getKey()).orElse(null);
            if (guest == null) continue;
            if (send(guest.email, "[" + invitation.eventTitle + "] 참석이 확정됐어요",
                    confirmationBody(invitation, url(invitation, guest)), invitation.id)) told++;
        }
        return told;
    }

    // ---- Addresses and mail ----------------------------------------------------------------

    public String url(Invitation invitation, InvitationGuest guest) {
        return addresses.inviteUrl(invitation.ownerSub, guest.shortCode);
    }

    public String path(Invitation invitation, InvitationGuest guest) {
        return addresses.invitePath(invitation.ownerSub, guest.shortCode);
    }

    private Optional<ProtectedLink> material(Invitation invitation) {
        return invitation.linkId == null ? Optional.empty() : links.findById(invitation.linkId);
    }

    /** Issues the guest their own address on the material. False when the material cannot take one. */
    private boolean attachMaterial(Invitation invitation, InvitationGuest guest) {
        Optional<ProtectedLink> link = material(invitation);
        if (link.isEmpty() || link.get().isExpired()) return false;
        if (guest.linkRecipientId != null && recipients.findById(guest.linkRecipientId)
                .filter(recipient -> recipient.linkId == link.get().getId()).isPresent()) return true;
        LinkRecipient recipient = linkService.issueMaterial(link.get().getId(), guest.email, guest.label);
        // Already proven on the invitation: the material's address is theirs too.
        if (guest.holderId != null) recipients.bindIfUnclaimed(recipient.id, guest.holderId);
        guests.setLinkRecipient(guest.id, recipient.id);
        return true;
    }

    private void dropMaterial(InvitationGuest guest) {
        if (guest.linkRecipientId != null) recipients.delete(guest.linkRecipientId);
    }

    private boolean sendInvitation(Invitation invitation, InvitationGuest guest) {
        StringBuilder body = new StringBuilder();
        body.append("[").append(invitation.eventTitle).append("]에 초대합니다.\n");
        appendDetails(body, invitation);
        if (invitation.message != null) body.append("\n").append(invitation.message).append("\n");
        if (!invitation.noticeList().isEmpty()) {
            body.append("\n안내 사항\n");
            for (String line : invitation.noticeList()) body.append("- ").append(line).append("\n");
        }
        body.append("\n아래 주소를 휴대폰에서 열고 본인 확인을 마치면 참석 여부를 알려 주실 수 있어요.");
        if (guest.linkRecipientId != null) body.append(" 함께 보내 드린 자료도 그 화면에서 볼 수 있어요.");
        if (invitation.replyBy != null) {
            body.append("\n응답 마감: ").append(properties.mailTime(invitation.replyBy.toInstant()));
        }
        body.append("\n\n").append(url(invitation, guest));
        body.append("\n\n이 주소는 회원님에게만 발급된 것이라 다른 사람에게 전달해도 열리지 않습니다.");
        if (invitation.contact != null) body.append("\n\n문의: ").append(invitation.contact);
        return send(guest.email, "[" + invitation.eventTitle + "] 초대장이 도착했어요", body.toString(), invitation.id);
    }

    private void appendDetails(StringBuilder body, Invitation invitation) {
        if (invitation.startsAt != null) body.append("일시: ").append(properties.mailTime(invitation.startsAt.toInstant())).append("\n");
        if (invitation.duration != null) body.append("진행 시간: ").append(invitation.duration).append("\n");
        if (invitation.place != null) {
            body.append("장소: ").append(invitation.place).append("\n");
            body.append("지도: https://map.naver.com/p/search/")
                .append(java.net.URLEncoder.encode(invitation.place, java.nio.charset.StandardCharsets.UTF_8).replace("+", "%20"))
                .append("\n");
        }
        if (invitation.fee != null) body.append("요금: ").append(invitation.fee).append("\n");
        if (invitation.admissionLabel() != null) body.append("참가 방식: ").append(invitation.admissionLabel()).append("\n");
        if (invitation.capacity != null) body.append("정원: ").append(invitation.capacity).append("명\n");
    }

    private String confirmationBody(Invitation invitation, String url) {
        StringBuilder body = new StringBuilder();
        body.append("기다려 주셔서 감사해요. 자리가 나서 [").append(invitation.eventTitle).append("] 참석이 확정됐어요.\n\n");
        if (invitation.startsAt != null) body.append("일시: ").append(properties.mailTime(invitation.startsAt.toInstant())).append("\n");
        if (invitation.duration != null) body.append("진행 시간: ").append(invitation.duration).append("\n");
        if (invitation.place != null) body.append("장소: ").append(invitation.place).append("\n");
        body.append("\n참석이 어려워지셨다면 아래 주소를 열어 불참으로 바꿔 주세요. 다음 대기자에게 자리가 넘어가요.\n\n").append(url);
        if (invitation.contact != null) body.append("\n\n문의: ").append(invitation.contact);
        return body.toString();
    }

    /** A mail that does not go is reported, never thrown: it must not undo what was just saved. */
    private boolean send(String to, String subject, String body, long invitationId) {
        try {
            return mail.send(to, subject, body);
        } catch (RuntimeException e) {
            log.warn("Could not mail invitation {} to a guest", invitationId, e);
            return false;
        }
    }

    private static Map<String, Object> details(Invitation invitation) {
        Map<String, Object> body = new LinkedHashMap<String, Object>();
        body.put("eventTitle", invitation.eventTitle);
        body.put("startsAt", invitation.startsAt);
        body.put("place", invitation.place);
        body.put("message", invitation.message);
        body.put("replyBy", invitation.replyBy);
        body.put("duration", invitation.duration);
        body.put("fee", invitation.fee);
        body.put("admission", invitation.admission);
        body.put("notices", invitation.noticeList());
        body.put("contact", invitation.contact);
        body.put("capacity", invitation.capacity);
        body.put("open", invitation.open());
        return body;
    }

    private static String trimmed(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private static String limited(String value, int max, String label) {
        String text = trimmed(value);
        if (text != null && text.length() > max) throw bad(label + "은(는) " + max + "자 이내로 입력해 주세요.");
        return text;
    }

    /**
     * The ticket event, if the invitation's owner may manage it - their own, or any for an
     * owner account. Another account's is not there, as in the ticket console.
     */
    private com.plink.ticket.model.EventSession ownEvent(Invitation invitation, long sessionId) {
        return sessions.findById(sessionId).filter(session -> eventAccess.manages(invitation.ownerSub, session))
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "입장권을 발급할 이벤트를 다시 골라 주세요."));
    }

    private static ResponseStatusException bad(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }
}
