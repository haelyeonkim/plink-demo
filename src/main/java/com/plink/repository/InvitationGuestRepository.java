package com.plink.repository;

import com.plink.model.InvitationGuest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Repository;

import java.sql.PreparedStatement;
import java.sql.Timestamp;
import java.util.List;
import java.util.Optional;

@Repository
public class InvitationGuestRepository {
    private final JdbcTemplate jdbc;

    public InvitationGuestRepository(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    private static final RowMapper<InvitationGuest> MAPPER = (rs, row) -> {
        InvitationGuest guest = new InvitationGuest();
        guest.id = rs.getLong("id");
        guest.invitationId = rs.getLong("invitation_id");
        guest.shortCode = rs.getString("short_code");
        guest.email = rs.getString("email");
        guest.label = rs.getString("label");
        guest.status = rs.getString("status");
        long holderId = rs.getLong("holder_id");
        guest.holderId = rs.wasNull() ? null : holderId;
        long recipientId = rs.getLong("link_recipient_id");
        guest.linkRecipientId = rs.wasNull() ? null : recipientId;
        guest.ticketId = rs.getObject("ticket_id", Long.class);
        guest.rsvp = rs.getString("rsvp");
        guest.rsvpAt = rs.getTimestamp("rsvp_at");
        guest.openedAt = rs.getTimestamp("opened_at");
        guest.claimedAt = rs.getTimestamp("claimed_at");
        guest.createdAt = rs.getTimestamp("created_at");
        return guest;
    };

    public List<InvitationGuest> findByInvitation(long invitationId) {
        return jdbc.query("SELECT * FROM invitation_guest WHERE invitation_id = ? ORDER BY id DESC", MAPPER, invitationId);
    }

    /** This invitation's guests at this email, on or switched off, compared trimmed and without case. */
    public List<InvitationGuest> findByInvitationAndEmail(long invitationId, String email) {
        return jdbc.query("SELECT * FROM invitation_guest WHERE invitation_id = ? AND LOWER(TRIM(email)) = ? ORDER BY id",
            MAPPER, invitationId, email.trim().toLowerCase(java.util.Locale.ROOT));
    }

    public Optional<InvitationGuest> findById(long id) {
        return jdbc.query("SELECT * FROM invitation_guest WHERE id = ?", MAPPER, id).stream().findFirst();
    }

    public Optional<InvitationGuest> findByCode(String code) {
        return jdbc.query("SELECT * FROM invitation_guest WHERE short_code = ?", MAPPER, code).stream().findFirst();
    }

    public boolean codeTaken(String code) {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM invitation_guest WHERE short_code = ?", Integer.class, code);
        return count != null && count > 0;
    }

    public long insert(long invitationId, String shortCode, String email, String label) {
        GeneratedKeyHolder keys = new GeneratedKeyHolder();
        jdbc.update(connection -> {
            PreparedStatement ps = connection.prepareStatement("INSERT INTO invitation_guest "
                + "(invitation_id, short_code, email, label) VALUES (?, ?, ?, ?)", new String[] { "id" });
            ps.setLong(1, invitationId);
            ps.setString(2, shortCode);
            ps.setString(3, email);
            ps.setString(4, label);
            return ps;
        }, keys);
        return keys.getKey().longValue();
    }

    public void setTicket(long id, Long ticketId) {
        jdbc.update("UPDATE invitation_guest SET ticket_id = ? WHERE id = ?", ticketId, id);
    }

    public void setLinkRecipient(long id, Long recipientId) {
        jdbc.update("UPDATE invitation_guest SET link_recipient_id = ? WHERE id = ?", recipientId, id);
    }

    /**
     * Records an answer. The same answer given again keeps its first time, so a guest who taps
     * 참석 twice keeps their place in a first-come order.
     */
    public void setRsvp(long id, String rsvp) {
        jdbc.update("UPDATE invitation_guest SET rsvp = ?, rsvp_at = ? WHERE id = ? AND (rsvp IS NULL OR rsvp <> ?)",
            rsvp, new Timestamp(System.currentTimeMillis()), id, rsvp);
    }

    /**
     * Sends a guest who said yes to the back of the first-come line: their answer now counts
     * from this moment. Used when a switched-off address is switched back on, so nobody who
     * took the place meanwhile is pushed out by it.
     */
    public void requeue(long id) {
        jdbc.update("UPDATE invitation_guest SET rsvp_at = ? WHERE id = ? AND rsvp = 'ATTENDING'",
            new Timestamp(System.currentTimeMillis()), id);
    }

    /** The first time the address was opened, kept once set. */
    public void recordOpen(long id) {
        jdbc.update("UPDATE invitation_guest SET opened_at = CURRENT_TIMESTAMP WHERE id = ? AND opened_at IS NULL", id);
    }

    /**
     * Binds the person whose passkey answered - only while nobody holds the address yet, and
     * never over a revoked one, as a link recipient's binding does.
     *
     * @return 1 when this call bound it, 0 otherwise
     */
    public int bindIfUnclaimed(long id, long holderId) {
        return jdbc.update("UPDATE invitation_guest SET holder_id = ?, status = 'BOUND', claimed_at = CURRENT_TIMESTAMP "
            + "WHERE id = ? AND holder_id IS NULL AND status <> 'REVOKED'", holderId, id);
    }

    public void updateStatus(long id, String status) {
        jdbc.update("UPDATE invitation_guest SET status = ? WHERE id = ?", status, id);
    }

    public void delete(long id) { jdbc.update("DELETE FROM invitation_guest WHERE id = ?", id); }
}
