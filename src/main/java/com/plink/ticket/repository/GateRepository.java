package com.plink.ticket.repository;

import com.plink.ticket.model.Gate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public class GateRepository {
    private final JdbcTemplate jdbc;
    public GateRepository(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    private static final RowMapper<Gate> MAPPER = (rs, row) -> {
        Gate g = new Gate();
        g.id = rs.getString("id");
        g.sessionId = rs.getLong("session_id");
        g.label = rs.getString("label");
        g.zone = rs.getString("zone");
        g.direction = rs.getString("direction");
        g.tokenHmac = rs.getString("token_hmac");
        g.tokenCipher = rs.getString("token_cipher");
        g.boundDevice = rs.getString("bound_device");
        g.boundAt = rs.getTimestamp("bound_at");
        g.lastSeenAt = rs.getTimestamp("last_seen_at");
        g.setupTokenHmac = rs.getString("setup_token_hmac");
        g.setupTokenCipher = rs.getString("setup_token_cipher");
        g.setupCodeHash = rs.getString("setup_code_hash");
        g.setupCodeCipher = rs.getString("setup_code_cipher");
        g.setupExpiresAt = rs.getTimestamp("setup_expires_at");
        g.setupAttempts = rs.getInt("setup_attempts");
        g.tokenExpiresAt = rs.getTimestamp("token_expires_at");
        g.role = rs.getString("role");
        long booth = rs.getLong("booth_id");
        g.boothId = rs.wasNull() ? null : booth;
        return g;
    };

    public Optional<Gate> findById(String id) {
        return jdbc.query("SELECT * FROM gate WHERE id = ?", MAPPER, id).stream().findFirst();
    }

    public List<Gate> findBySession(long sessionId) {
        return jdbc.query("SELECT * FROM gate WHERE session_id = ? ORDER BY id", MAPPER, sessionId);
    }

    /** Name, place and direction: everything about a terminal that staff can correct. */
    public void updateDetails(String id, String label, String zone, String direction) {
        jdbc.update("UPDATE gate SET label = ?, zone = ?, direction = ? WHERE id = ?",
            label, zone, direction, id);
    }

    /** What this terminal is for, and which stand it belongs to when it is a booth. */
    public void setRole(String id, String role, Long boothId) {
        jdbc.update("UPDATE gate SET role = ?, booth_id = ? WHERE id = ?", role, boothId, id);
    }

    public void insert(String id, long sessionId, String label, String zone, String direction,
            String tokenHmac, String tokenCipher, java.sql.Timestamp tokenExpiresAt) {
        insert(id, sessionId, label, zone, direction, tokenHmac, tokenCipher, tokenExpiresAt,
            "ADMISSION", null);
    }

    public void insert(String id, long sessionId, String label, String zone, String direction,
            String tokenHmac, String tokenCipher, java.sql.Timestamp tokenExpiresAt,
            String role, Long boothId) {
        jdbc.update("INSERT INTO gate (id, session_id, label, zone, direction, token_hmac, token_cipher, "
            + "token_expires_at, role, booth_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            id, sessionId, label, zone, direction, tokenHmac, tokenCipher, tokenExpiresAt, role, boothId);
    }

    /**
     * Claims the gate for one terminal unless another already holds it, in the statement
     * that checks: two devices asking at once cannot both come away with it.
     *
     * @return false when a different device holds the gate
     */
    public boolean bindDeviceIfFree(String id, String deviceId) {
        return jdbc.update("UPDATE gate SET bound_device = ?, bound_at = CURRENT_TIMESTAMP, "
            + "last_seen_at = CURRENT_TIMESTAMP WHERE id = ? AND (bound_device IS NULL OR bound_device = ?)",
            deviceId, id, deviceId) == 1;
    }

    /**
     * Hands the gate from a device that has gone quiet to another, in the statement that
     * checks it: only while the quiet one still holds it and is still quiet.
     *
     * @return false when another device got there first, or the old one came back
     */
    public boolean takeOverDevice(String id, String deviceId, String previous, java.sql.Timestamp quietSince) {
        return jdbc.update("UPDATE gate SET bound_device = ?, bound_at = CURRENT_TIMESTAMP, "
            + "last_seen_at = CURRENT_TIMESTAMP WHERE id = ? AND bound_device = ? "
            + "AND (last_seen_at IS NULL OR last_seen_at < ?)", deviceId, id, previous, quietSince) == 1;
    }

    /**
     * Removes the gate. Its coupon grants go with it; what it recorded - admissions,
     * refusals, coupons it handed over - keeps the gate's id, so the history stays whole.
     */
    public int delete(String id) {
        return jdbc.update("DELETE FROM gate WHERE id = ?", id);
    }

    /**
     * Frees the gate and swaps its token in one statement, from the console. The end date
     * stays as set: releasing is about which tablet holds the gate, not about time.
     */
    public void releaseDevice(String id, String tokenHmac, String tokenCipher) {
        jdbc.update("UPDATE gate SET token_hmac = ?, token_cipher = ?, bound_device = NULL, bound_at = NULL "
            + "WHERE id = ?", tokenHmac, tokenCipher, id);
    }

    public void rotateToken(String id, String tokenHmac, String tokenCipher,
            java.sql.Timestamp tokenExpiresAt) {
        jdbc.update("UPDATE gate SET token_hmac = ?, token_cipher = ?, token_expires_at = ?, "
            + "bound_device = NULL, bound_at = NULL WHERE id = ?",
            tokenHmac, tokenCipher, tokenExpiresAt, id);
    }

    /**
     * Replaces the token only while it is still the one given, and frees the device, in
     * the statement that checks: a token the console has rotated since is somebody
     * else's now, and the tablet holding it is left alone. The end date stays as set.
     *
     * @return false when the gate no longer carries that token
     */
    public boolean replaceTokenIf(String id, String expectedHmac, String tokenHmac, String tokenCipher) {
        return jdbc.update("UPDATE gate SET token_hmac = ?, token_cipher = ?, bound_device = NULL, bound_at = NULL "
            + "WHERE id = ? AND token_hmac = ?", tokenHmac, tokenCipher, id, expectedHmac) == 1;
    }

    /**
     * Pushes the end date out without touching the token, so the tablet that is holding
     * the gate carries on: renewing is a decision about time, not about credentials.
     */
    public void renewToken(String id, java.sql.Timestamp tokenExpiresAt) {
        jdbc.update("UPDATE gate SET token_expires_at = ? WHERE id = ?", tokenExpiresAt, id);
    }

    public java.util.Optional<Gate> findBySetupToken(String setupTokenHmac) {
        return jdbc.query("SELECT * FROM gate WHERE setup_token_hmac = ?", MAPPER, setupTokenHmac)
            .stream().findFirst();
    }

    public void saveSetup(String id, String tokenHmac, String tokenCipher, String codeHash,
            String codeCipher, java.sql.Timestamp expiresAt) {
        jdbc.update("UPDATE gate SET setup_token_hmac = ?, setup_token_cipher = ?, setup_code_hash = ?, "
            + "setup_code_cipher = ?, setup_expires_at = ?, setup_attempts = 0 WHERE id = ?",
            tokenHmac, tokenCipher, codeHash, codeCipher, expiresAt, id);
    }

    /**
     * Spends one of the setup code's attempts in the same statement that checks one is
     * left, so guesses racing each other cannot all read "four so far".
     *
     * @return false when the attempts are already used up
     */
    public boolean takeSetupAttempt(String id, int max) {
        return jdbc.update("UPDATE gate SET setup_attempts = setup_attempts + 1 "
            + "WHERE id = ? AND setup_attempts < ?", id, max) == 1;
    }

    /** Gives back the attempt a correct code spent, so a working link is not worn out by use. */
    public void refundSetupAttempt(String id) {
        jdbc.update("UPDATE gate SET setup_attempts = setup_attempts - 1 "
            + "WHERE id = ? AND setup_attempts > 0", id);
    }

    public void touch(String id) {
        jdbc.update("UPDATE gate SET last_seen_at = CURRENT_TIMESTAMP WHERE id = ?", id);
    }
}
