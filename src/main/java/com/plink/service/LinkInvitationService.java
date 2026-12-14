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

    private static final int MAX_SHORT = 60, MAX_CONTACT = 120, MAX_NOTICES = 10, MAX_NOTICE = 180;
    static final int MAX_EVENT_TITLE = 80;
    static final int MAX_PLACE = 120;
    static final int MAX_MESSAGE = 500;

    private final LinkInvitationRepository invitations;
    private final LinkRecipientRepository recipients;

    public LinkInvitationService(LinkInvitationRepository invitations, LinkRecipientRepository recipients) {
        this.invitations = invitations;
        this.recipients = recipients;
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
        LinkInvitation invitation = new LinkInvitation();
        invitation.linkId = linkId;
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
        invitations.save(invitation);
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
        recipients.setRsvp(recipient.id, answer);
        return forRecipient(invitation, recipients.findById(recipient.id).orElseThrow());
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
        body.put("open", invitation.open());
        body.put("rsvp", recipient.rsvp);
        body.put("rsvpAt", recipient.rsvpAt);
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
