package com.plink.repository;

import com.plink.model.Invitation;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Repository;

import java.sql.PreparedStatement;
import java.sql.Timestamp;
import java.sql.Types;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Repository
public class InvitationRepository {
    private final JdbcTemplate jdbc;

    public InvitationRepository(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    private static final RowMapper<Invitation> MAPPER = (rs, row) -> {
        Invitation invitation = new Invitation();
        invitation.id = rs.getLong("id");
        invitation.ownerSub = rs.getString("owner_sub");
        long linkId = rs.getLong("link_id");
        invitation.linkId = rs.wasNull() ? null : linkId;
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
        invitation.ticketSessionId = rs.getObject("ticket_session_id", Long.class);
        invitation.createdAt = rs.getTimestamp("created_at");
        invitation.updatedAt = rs.getTimestamp("updated_at");
        return invitation;
    };

    public Optional<Invitation> findById(long id) {
        return jdbc.query("SELECT * FROM invitation WHERE id = ?", MAPPER, id).stream().findFirst();
    }

    /** Inserts a new invitation, or updates the one with this id. Returns its id. */
    public long save(Invitation invitation) {
        Timestamp now = new Timestamp(System.currentTimeMillis());
        Object[] fields = { invitation.linkId, invitation.eventTitle, invitation.startsAt, invitation.place,
            invitation.message, invitation.replyBy, invitation.duration, invitation.fee, invitation.admission,
            invitation.notices, invitation.contact, invitation.capacity };
        if (invitation.id > 0) {
            Object[] args = new Object[fields.length + 2];
            System.arraycopy(fields, 0, args, 0, fields.length);
            args[fields.length] = now;
            args[fields.length + 1] = invitation.id;
            jdbc.update("UPDATE invitation SET link_id = ?, event_title = ?, starts_at = ?, place = ?, message = ?, "
                + "reply_by = ?, duration = ?, fee = ?, admission = ?, notices = ?, contact = ?, capacity = ?, "
                + "updated_at = ? WHERE id = ?", args);
            return invitation.id;
        }
        GeneratedKeyHolder keys = new GeneratedKeyHolder();
        jdbc.update(connection -> {
            PreparedStatement ps = connection.prepareStatement("INSERT INTO invitation (owner_sub, link_id, event_title, "
                + "starts_at, place, message, reply_by, duration, fee, admission, notices, contact, capacity, "
                + "created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", new String[] { "id" });
            ps.setString(1, invitation.ownerSub);
            if (invitation.linkId == null) ps.setNull(2, Types.BIGINT); else ps.setLong(2, invitation.linkId);
            ps.setString(3, invitation.eventTitle);
            ps.setTimestamp(4, invitation.startsAt);
            ps.setString(5, invitation.place);
            ps.setString(6, invitation.message);
            ps.setTimestamp(7, invitation.replyBy);
            ps.setString(8, invitation.duration);
            ps.setString(9, invitation.fee);
            ps.setString(10, invitation.admission);
            ps.setString(11, invitation.notices);
            ps.setString(12, invitation.contact);
            if (invitation.capacity == null) ps.setNull(13, Types.INTEGER); else ps.setInt(13, invitation.capacity);
            ps.setTimestamp(14, now);
            ps.setTimestamp(15, now);
            return ps;
        }, keys);
        return keys.getKey().longValue();
    }

    /** Holds the invitation's row until the transaction ends: who is added to it goes one at a time. */
    public void lock(long id) {
        jdbc.query("SELECT id FROM invitation WHERE id = ? FOR UPDATE", (rs, row) -> rs.getLong(1), id);
    }

    public void delete(long id) { jdbc.update("DELETE FROM invitation WHERE id = ?", id); }

    public void setTicketSession(long id, Long sessionId) {
        jdbc.update("UPDATE invitation SET ticket_session_id = ? WHERE id = ?", sessionId, id);
    }

    /** The owner's invitations, newest first, each with its guests' answers counted. */
    public List<Map<String, Object>> summariesByOwner(String ownerSub) {
        return jdbc.queryForList(
            "SELECT i.id, i.link_id, l.title AS link_title, i.event_title, i.starts_at, i.place, i.reply_by, "
                + "i.admission, i.capacity, i.updated_at, "
                + "COUNT(g.id) AS guests, "
                + "COALESCE(SUM(CASE WHEN g.rsvp = 'ATTENDING' THEN 1 ELSE 0 END), 0) AS attending, "
                + "COALESCE(SUM(CASE WHEN g.rsvp = 'DECLINED' THEN 1 ELSE 0 END), 0) AS declined "
                + "FROM invitation i LEFT JOIN protected_link l ON l.id = i.link_id "
                + "LEFT JOIN invitation_guest g ON g.invitation_id = i.id AND g.status <> 'REVOKED' "
                + "WHERE i.owner_sub = ? "
                + "GROUP BY i.id, i.link_id, l.title, i.event_title, i.starts_at, i.place, i.reply_by, "
                + "i.admission, i.capacity, i.updated_at ORDER BY i.updated_at DESC, i.id DESC",
            ownerSub);
    }
}
