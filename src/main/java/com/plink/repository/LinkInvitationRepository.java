package com.plink.repository;

import com.plink.model.LinkInvitation;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Repository
public class LinkInvitationRepository {
    private final JdbcTemplate jdbc;

    public LinkInvitationRepository(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    private static final RowMapper<LinkInvitation> MAPPER = (rs, row) -> {
        LinkInvitation invitation = new LinkInvitation();
        invitation.linkId = rs.getLong("link_id");
        invitation.eventTitle = rs.getString("event_title");
        invitation.startsAt = rs.getTimestamp("starts_at");
        invitation.place = rs.getString("place");
        invitation.message = rs.getString("message");
        invitation.replyBy = rs.getTimestamp("reply_by");
        invitation.duration = rs.getString("duration");
        invitation.fee = rs.getString("fee");
        invitation.admission = rs.getString("admission");
        invitation.notices = rs.getString("notices");
        invitation.contact = rs.getString("contact");
        int capacity = rs.getInt("capacity");
        invitation.capacity = rs.wasNull() ? null : capacity;
        invitation.createdAt = rs.getTimestamp("created_at");
        invitation.updatedAt = rs.getTimestamp("updated_at");
        return invitation;
    };

    public Optional<LinkInvitation> findByLink(long linkId) {
        return jdbc.query("SELECT * FROM link_invitation WHERE link_id = ?", MAPPER, linkId).stream().findFirst();
    }

    /** One account's invitations, newest first, each with how its recipients have answered. */
    public List<Map<String, Object>> summariesByOwner(String ownerSub) {
        return jdbc.queryForList(
            "SELECT i.link_id, i.event_title, i.starts_at, i.place, i.reply_by, i.admission, i.capacity, i.updated_at, l.title AS link_title, "
            + "COUNT(r.id) AS recipients, "
            + "SUM(CASE WHEN r.rsvp = 'ATTENDING' THEN 1 ELSE 0 END) AS attending, "
            + "SUM(CASE WHEN r.rsvp = 'DECLINED' THEN 1 ELSE 0 END) AS declined "
            + "FROM link_invitation i JOIN protected_link l ON l.id = i.link_id "
            + "LEFT JOIN link_recipient r ON r.link_id = i.link_id AND r.status <> 'REVOKED' "
            + "WHERE l.owner_sub = ? "
            + "GROUP BY i.link_id, i.event_title, i.starts_at, i.place, i.reply_by, i.admission, i.capacity, i.updated_at, l.title "
            + "ORDER BY i.updated_at DESC, i.link_id DESC", ownerSub);
    }

    /** Writes the link's invitation, whether it had one before or not. */
    public void save(LinkInvitation invitation) {
        Timestamp now = new Timestamp(System.currentTimeMillis());
        int updated = jdbc.update(
            "UPDATE link_invitation SET event_title = ?, starts_at = ?, place = ?, message = ?, reply_by = ?, "
            + "duration = ?, fee = ?, admission = ?, notices = ?, contact = ?, capacity = ?, updated_at = ? WHERE link_id = ?",
            invitation.eventTitle, invitation.startsAt, invitation.place, invitation.message, invitation.replyBy,
            invitation.duration, invitation.fee, invitation.admission, invitation.notices, invitation.contact,
            invitation.capacity, now, invitation.linkId);
        if (updated == 0) {
            jdbc.update(
                "INSERT INTO link_invitation (link_id, event_title, starts_at, place, message, reply_by, "
                + "duration, fee, admission, notices, contact, capacity, created_at, updated_at) "
                + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                invitation.linkId, invitation.eventTitle, invitation.startsAt, invitation.place, invitation.message,
                invitation.replyBy, invitation.duration, invitation.fee, invitation.admission, invitation.notices,
                invitation.contact, invitation.capacity, now, now);
        }
    }

    /** Takes the invitation off the link. Answers already given go with it. */
    public void delete(long linkId) {
        jdbc.update("DELETE FROM link_invitation WHERE link_id = ?", linkId);
        jdbc.update("UPDATE link_recipient SET rsvp = NULL, rsvp_at = NULL WHERE link_id = ?", linkId);
    }
}
