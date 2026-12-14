package com.plink.service;

import com.plink.model.LinkInvitation;
import com.plink.model.LinkRecipient;
import com.plink.repository.LinkInvitationRepository;
import com.plink.repository.LinkRecipientRepository;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * A protected link's invitation and its recipients' answers. A recipient answers only after
 * their passkey has opened the link in this browser session, so an address that has been
 * passed on cannot answer for the person it was issued to.
 */
@Service
public class LinkInvitationService {
    public static final String ATTENDING = "ATTENDING";
    public static final String DECLINED = "DECLINED";
    /** The recipients whose passkey has opened their link in this session. */
    private static final String OPENED = "plink.invitation.opened";

    private static final int MAX_CAPACITY = 100000;
    private static final int MAX_SHORT = 60, MAX_CONTACT = 120, MAX_NOTICES = 10, MAX_NOTICE = 180;
    static final int MAX_EVENT_TITLE = 80;
    static final int MAX_PLACE = 120;
    static final int MAX_MESSAGE = 500;

    private final LinkInvitationRepository invitations;
    private final LinkRecipientRepository recipients;
    private final com.plink.repository.LinkRepository links;
    private final LinkAddresses addresses;
    private final com.plink.ticket.service.EmailSender mail;
    private final com.plink.ticket.config.TicketProperties properties;
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(LinkInvitationService.class);

    public LinkInvitationService(LinkInvitationRepository invitations, LinkRecipientRepository recipients,
            com.plink.repository.LinkRepository links, LinkAddresses addresses,
            com.plink.ticket.service.EmailSender mail, com.plink.ticket.config.TicketProperties properties) {
        this.invitations = invitations;
        this.recipients = recipients;
        this.links = links;
        this.addresses = addresses;
        this.mail = mail;
        this.properties = properties;
    }

    public Optional<LinkInvitation> forLink(long linkId) { return invitations.findByLink(linkId); }

    public List<Map<String, Object>> summaries(String ownerSub) { return invitations.summariesByOwner(ownerSub); }

    /** Sets the link's invitation, checked as the console would phrase it. */
    public LinkInvitation save(long linkId, String eventTitle, Timestamp startsAt, String place, String message,
            Timestamp replyBy) {
        return save(linkId, eventTitle, startsAt, place, message, replyBy, new LinkInvitation());
    }

    /** As above, with the optional details read off {@code extra}: duration, fee, admission, notices, contact. */
    public LinkInvitation save(long linkId, String eventTitle, Timestamp startsAt, String place, String message,
            Timestamp replyBy, LinkInvitation extra) {
        String title = trimmed(eventTitle);
        if (title == null) throw bad("행사 이름을 입력해 주세요.");
        if (title.length() > MAX_EVENT_TITLE) throw bad("행사 이름은 " + MAX_EVENT_TITLE + "자 이내로 입력해 주세요.");
        String where = trimmed(place);
        if (where != null && where.length() > MAX_PLACE) throw bad("장소는 " + MAX_PLACE + "자 이내로 입력해 주세요.");
        String note = trimmed(message);
        if (note != null && note.length() > MAX_MESSAGE) throw bad("안내 문구는 " + MAX_MESSAGE + "자 이내로 입력해 주세요.");
        // A date already set may lie in the past by now and stays as it is; a date being set
        // has to be ahead, or the invitation would open already closed.
        Optional<LinkInvitation> before = invitations.findByLink(linkId);
        Timestamp now = new Timestamp(System.currentTimeMillis());
        if (startsAt != null && startsAt.before(now)
                && !startsAt.equals(before.map(old -> old.startsAt).orElse(null))) {
            throw bad("행사 일시는 지금 이후로 정해 주세요.");
        }
        if (replyBy != null && replyBy.before(now)
                && !replyBy.equals(before.map(old -> old.replyBy).orElse(null))) {
            throw bad("응답 마감은 지금 이후로 정해 주세요.");
        }
        if (startsAt != null && replyBy != null && replyBy.after(startsAt)) {
            throw bad("응답 마감은 행사 일시 전으로 정해 주세요.");
        }
        String duration = limited(extra.duration, MAX_SHORT, "진행 시간");
        String fee = limited(extra.fee, MAX_SHORT, "요금");
        String contact = limited(extra.contact, MAX_CONTACT, "문의");
        String admission = trimmed(extra.admission);
        if (admission != null && !admission.equals("FIRST_COME") && !admission.equals("LOTTERY")) {
            throw bad("참가 방식은 선착순 또는 추첨으로 골라 주세요.");
        }
        java.util.List<String> lines = extra.noticeList();
        if (lines.size() > MAX_NOTICES) throw bad("안내 사항은 " + MAX_NOTICES + "개까지 넣을 수 있어요.");
        for (String line : lines) {
            if (line.length() > MAX_NOTICE) throw bad("안내 사항 한 줄은 " + MAX_NOTICE + "자 이내로 입력해 주세요.");
        }
        if (extra.capacity != null && (extra.capacity < 1 || extra.capacity > MAX_CAPACITY)) {
            throw bad("정원은 1명에서 " + MAX_CAPACITY + "명 사이로 입력해 주세요.");
        }
        LinkInvitation invitation = new LinkInvitation();
        invitation.linkId = linkId;
        invitation.capacity = extra.capacity;
        invitation.duration = duration;
        invitation.fee = fee;
        invitation.admission = admission;
        invitation.notices = lines.isEmpty() ? null : String.join("\n", lines);
        invitation.contact = contact;
        invitation.eventTitle = title;
        invitation.startsAt = startsAt;
        invitation.place = where;
        invitation.message = note;
        invitation.replyBy = replyBy;
        Set<Long> waiting = waiting(linkId);
        invitations.save(invitation);
        notifyPromoted(linkId, waiting, null);
        return invitations.findByLink(linkId).orElseThrow();
    }

    public void delete(long linkId) { invitations.delete(linkId); }

    /** Notes that this recipient's passkey opened their link here: they may now answer. */
    public void granted(HttpSession session, LinkRecipient recipient) {
        synchronized (session) {
            @SuppressWarnings("unchecked")
            Set<Long> opened = (Set<Long>) session.getAttribute(OPENED);
            Set<Long> next = opened == null ? new HashSet<Long>() : new HashSet<Long>(opened);
            next.add(recipient.id);
            session.setAttribute(OPENED, next);
        }
    }

    /** One recipient's answer, given on their own opened link. */
    public Map<String, Object> reply(String code, String answer, HttpSession session) {
        LinkRecipient recipient = recipients.findByCode(code)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "링크를 찾을 수 없어요."));
        @SuppressWarnings("unchecked")
        Set<Long> opened = (Set<Long>) session.getAttribute(OPENED);
        if (opened == null || !opened.contains(recipient.id)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "패스키로 링크를 다시 연 뒤에 응답해 주세요.");
        }
        if (recipient.revoked()) throw new ResponseStatusException(HttpStatus.GONE, "사용할 수 없는 링크예요.");
        LinkInvitation invitation = invitations.findByLink(recipient.linkId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "초대장이 없는 링크예요."));
        if (!invitation.open()) throw new ResponseStatusException(HttpStatus.CONFLICT, "응답 마감이 지났어요.");
        if (!ATTENDING.equals(answer) && !DECLINED.equals(answer)) throw bad("참석 또는 불참을 골라 주세요.");
        Set<Long> waiting = waiting(recipient.linkId);
        recipients.setRsvp(recipient.id, answer);
        // The one answering sees where they stand on the page; whoever moved up because of it is mailed.
        notifyPromoted(recipient.linkId, waiting, recipient.id);
        return forRecipient(invitation, recipients.findById(recipient.id).orElseThrow());
    }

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
    public Map<Long, Standing> standings(LinkInvitation invitation) {
        if (!invitation.firstComeWithLimit()) return Map.of();
        List<LinkRecipient> yes = recipients.findByLink(invitation.linkId).stream()
            .filter(recipient -> !recipient.revoked() && ATTENDING.equals(recipient.rsvp))
            .sorted(Comparator.comparing((LinkRecipient recipient) -> recipient.rsvpAt,
                    Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparingLong(recipient -> recipient.id))
            .toList();
        Map<Long, Standing> places = new java.util.HashMap<Long, Standing>();
        for (int i = 0; i < yes.size(); i++) {
            places.put(yes.get(i).id, i < invitation.capacity
                ? new Standing(Standing.CONFIRMED, i + 1)
                : new Standing(Standing.WAITLIST, i - invitation.capacity + 1));
        }
        return places;
    }

    /** Who is waiting for a place on this link's invitation now: taken before a change, to compare after. */
    public Set<Long> waiting(long linkId) {
        Set<Long> ids = new HashSet<Long>();
        invitations.findByLink(linkId).ifPresent(invitation -> standings(invitation).forEach((id, place) -> {
            if (Standing.WAITLIST.equals(place.state())) ids.add(id);
        }));
        return ids;
    }

    /**
     * Mails each guest who was waiting and now holds a place: a confirmed guest said no, an
     * address was switched off, or the capacity grew. Only a move up from the waitlist is
     * mailed - not a first yes, which the guest sees on the page as they give it.
     *
     * @return how many were told
     */
    public int notifyPromoted(long linkId, Set<Long> wasWaiting, Long except) {
        if (wasWaiting.isEmpty()) return 0;
        Optional<LinkInvitation> found = invitations.findByLink(linkId);
        Optional<com.plink.model.ProtectedLink> link = links.findById(linkId);
        if (found.isEmpty() || link.isEmpty()) return 0;
        LinkInvitation invitation = found.get();
        int told = 0;
        for (Map.Entry<Long, Standing> entry : standings(invitation).entrySet()) {
            if (!Standing.CONFIRMED.equals(entry.getValue().state()) || !wasWaiting.contains(entry.getKey())
                    || entry.getKey().equals(except)) continue;
            LinkRecipient guest = recipients.findById(entry.getKey()).orElse(null);
            if (guest == null || guest.email == null) continue;
            try {
                if (mail.send(guest.email, "[" + invitation.eventTitle + "] 참석이 확정됐어요",
                        confirmationBody(invitation, addresses.url(link.get(), guest)))) told++;
            } catch (RuntimeException e) {
                // A mail that did not go must not undo the answer that freed the place.
                log.warn("Could not mail the confirmation for invitation {} to recipient {}", linkId, guest.id, e);
            }
        }
        return told;
    }

    private String confirmationBody(LinkInvitation invitation, String url) {
        StringBuilder body = new StringBuilder();
        body.append("기다려 주셔서 감사해요. 자리가 나서 [").append(invitation.eventTitle).append("] 참석이 확정됐어요.\n\n");
        if (invitation.startsAt != null) body.append("일시: ").append(properties.mailTime(invitation.startsAt.toInstant())).append("\n");
        if (invitation.duration != null) body.append("진행 시간: ").append(invitation.duration).append("\n");
        if (invitation.place != null) body.append("장소: ").append(invitation.place).append("\n");
        body.append("\n참석이 어려워지셨다면 아래 주소를 열어 불참으로 바꿔 주세요. 다음 대기자에게 자리가 넘어가요.\n\n").append(url);
        if (invitation.contact != null) body.append("\n\n문의: ").append(invitation.contact);
        return body.toString();
    }

    /** What the recipient sees of the invitation, with their own answer. */
    public Map<String, Object> forRecipient(LinkInvitation invitation, LinkRecipient recipient) {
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
        body.put("rsvp", recipient.rsvp);
        body.put("rsvpAt", recipient.rsvpAt);
        if (invitation.firstComeWithLimit()) {
            Map<Long, Standing> places = standings(invitation);
            long confirmed = places.values().stream().filter(place -> Standing.CONFIRMED.equals(place.state())).count();
            body.put("seatsLeft", Math.max(0, invitation.capacity - confirmed));
            Standing mine = places.get(recipient.id);
            body.put("standing", mine == null ? null : mine.state());
            body.put("waitlistPosition", mine != null && Standing.WAITLIST.equals(mine.state()) ? mine.position() : null);
        }
        return body;
    }

    /** The invitation as its owner edits it. */
    public static Map<String, Object> forOwner(LinkInvitation invitation) {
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
        body.put("updatedAt", invitation.updatedAt);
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

    private static ResponseStatusException bad(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }
}
