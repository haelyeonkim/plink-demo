package com.plink.ticket.repository;

import com.plink.activity.Activity;
import com.plink.activity.ActivityLog;
import com.plink.ticket.model.Presence;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.sql.Timestamp;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * The admission ledger is append-only; {@code ticket_presence} is the derived current
 * state and is always read under a row lock before a transition is written.
 */
@Repository
public class AdmissionRepository {
    private final JdbcTemplate jdbc;
    public AdmissionRepository(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    private static final RowMapper<Presence> PRESENCE = (rs, row) -> {
        Presence p = new Presence();
        p.ticketId = rs.getLong("ticket_id");
        p.sessionId = rs.getLong("session_id");
        p.state = rs.getString("state");
        p.entryCount = rs.getInt("entry_count");
        p.reentryCount = rs.getInt("reentry_count");
        p.insideSince = rs.getTimestamp("inside_since");
        p.lastExitAt = rs.getTimestamp("last_exit_at");
        p.lastEventAt = rs.getTimestamp("last_event_at");
        p.lastGateId = rs.getString("last_gate_id");
        return p;
    };

    public void append(Long ticketId, Long sessionId, String direction, String gateId, String method,
            String result, String reason, String grantId) {
        jdbc.update("INSERT INTO admission_event (ticket_id, session_id, direction, gate_id, method, result, "
            + "reason, presentation_session_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            ticketId, sessionId, direction, gateId, method, result, reason, grantId);
        record(ticketId, sessionId, direction, gateId, method, result, reason, grantId, null, false, false);
    }

    /** Ledger row with the extra provenance the field tools need. */
    public void appendDetailed(Long ticketId, Long sessionId, String direction, String gateId, String method,
            String result, String reason, String grantId, String operator, boolean offline, boolean flagged) {
        jdbc.update("INSERT INTO admission_event (ticket_id, session_id, direction, gate_id, method, result, "
            + "reason, presentation_session_id, operator, offline, flagged) "
            + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            ticketId, sessionId, direction, gateId, method, result, reason, grantId, operator, offline, flagged);
        record(ticketId, sessionId, direction, gateId, method, result, reason, grantId, operator, offline, flagged);
    }

    /**
     * A movement a terminal recorded offline and the server has now replayed: marked as
     * offline, and dated to when it happened rather than when the terminal reconnected.
     */
    public void appendCaptured(Long ticketId, Long sessionId, String direction, String gateId, String method,
            String result, String reason, String grantId, Timestamp occurredAt) {
        jdbc.update("INSERT INTO admission_event (ticket_id, session_id, direction, gate_id, method, result, "
            + "reason, presentation_session_id, offline, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, TRUE, ?)",
            ticketId, sessionId, direction, gateId, method, result, reason, grantId, occurredAt);
        record(ticketId, sessionId, direction, gateId, method, result, reason, grantId, null, true, false);
    }

    /** The same movement on the service's one time line. */
    private static void record(Long ticketId, Long sessionId, String direction, String gateId, String method,
            String result, String reason, String grantId, String operator, boolean offline, boolean flagged) {
        boolean ok = "ADMITTED".equals(result) || "EXITED".equals(result) || "TRANSFERRED".equals(result);
        ActivityLog.emit(Activity.of(Activity.ADMISSION, "admission." + String.valueOf(direction).toLowerCase())
            .ok(ok).result(result).session(sessionId).ticket(ticketId).gate(gateId)
            .summary(reason)
            .put("direction", direction).put("method", method).put("reason", reason)
            .put("presentation", grantId).put("operator", operator)
            .put("offline", offline ? true : null).put("flagged", flagged ? true : null));
    }

    /** Movements a terminal recorded while it could not reach the presence state. */
    public List<Map<String, Object>> flaggedEvents(long sessionId) {
        return jdbc.queryForList("SELECT ticket_id, direction, gate_id, result, reason, occurred_at "
            + "FROM admission_event WHERE session_id = ? AND flagged = TRUE ORDER BY id DESC", sessionId);
    }

    public List<Map<String, Object>> repeatedRefusals(long sessionId, int minimum) {
        return jdbc.queryForList("SELECT ticket_id, COUNT(*) AS refusals FROM admission_event "
            + "WHERE session_id = ? AND result = 'DENIED' AND ticket_id IS NOT NULL "
            + "GROUP BY ticket_id HAVING COUNT(*) >= ? ORDER BY COUNT(*) DESC", sessionId, minimum);
    }

    /**
     * Two accepted movements for one ticket at different gates inside a short window:
     * nobody walks that fast, so the pair is worth a human look.
     */
    public List<Map<String, Object>> impossibleMovements(long sessionId, int withinSeconds) {
        // The window is part of the join, so the database pairs only movements that are
        // close in time instead of every movement of a ticket with every later one. The
        // interval is written in the standard form both H2 and PostgreSQL read; it is an
        // int, so it cannot carry anything else into the statement.
        String window = "INTERVAL '" + Math.max(0, withinSeconds) + "' SECOND";
        return jdbc.queryForList(
            "SELECT a.ticket_id, a.gate_id AS first_gate, b.gate_id AS second_gate, "
            + "a.occurred_at AS first_at, b.occurred_at AS second_at "
            + "FROM admission_event a JOIN admission_event b ON b.ticket_id = a.ticket_id AND b.id > a.id "
            + "AND b.occurred_at >= a.occurred_at AND b.occurred_at <= a.occurred_at + " + window + " "
            + "WHERE a.session_id = ? AND b.session_id = ? "
            + "AND a.result IN ('ADMITTED','EXITED') AND b.result IN ('ADMITTED','EXITED') "
            + "AND a.gate_id IS NOT NULL AND b.gate_id IS NOT NULL AND a.gate_id <> b.gate_id "
            + "ORDER BY a.ticket_id", sessionId, sessionId);
    }

    public Optional<Presence> lock(long ticketId) {
        return jdbc.query("SELECT * FROM ticket_presence WHERE ticket_id = ? FOR UPDATE", PRESENCE, ticketId)
            .stream().findFirst();
    }

    public Optional<Presence> find(long ticketId) {
        return jdbc.query("SELECT * FROM ticket_presence WHERE ticket_id = ?", PRESENCE, ticketId)
            .stream().findFirst();
    }

    /** Presence for a page of tickets in one query, keyed by ticket. */
    public Map<Long, Presence> findAll(java.util.Collection<Long> ticketIds) {
        Map<Long, Presence> result = new LinkedHashMap<>();
        if (ticketIds.isEmpty()) return result;
        String marks = String.join(", ", java.util.Collections.nCopies(ticketIds.size(), "?"));
        jdbc.query("SELECT * FROM ticket_presence WHERE ticket_id IN (" + marks + ")", PRESENCE,
            ticketIds.toArray()).forEach(presence -> result.put(presence.ticketId, presence));
        return result;
    }

    public void create(long ticketId, long sessionId) {
        jdbc.update("INSERT INTO ticket_presence (ticket_id, session_id) VALUES (?, ?)", ticketId, sessionId);
    }

    public void markInside(long ticketId, int entryCount, int reentryCount, String gateId) {
        markInside(ticketId, entryCount, reentryCount, gateId, null);
    }

    /** @param at when the entry happened, or null for now: a replayed offline entry is dated to its capture. */
    public void markInside(long ticketId, int entryCount, int reentryCount, String gateId, Timestamp at) {
        String when = at == null ? "CURRENT_TIMESTAMP" : "?";
        String sql = "UPDATE ticket_presence SET state = 'INSIDE', entry_count = ?, reentry_count = ?, "
            + "inside_since = " + when + ", last_event_at = " + when + ", last_gate_id = ?, "
            + "updated_at = CURRENT_TIMESTAMP WHERE ticket_id = ?";
        if (at == null) jdbc.update(sql, entryCount, reentryCount, gateId, ticketId);
        else jdbc.update(sql, entryCount, reentryCount, at, at, gateId, ticketId);
    }

    /**
     * Closes an entry only if it is still the one that was read: a holder who came back
     * in since then has a newer entry, and a background job must not wipe it.
     *
     * @return whether the row was closed
     */
    public boolean markOutsideIfSince(long ticketId, Timestamp insideSince) {
        return markOutsideIfSince(ticketId, insideSince, null);
    }

    /**
     * @param exitAt when the exit is taken to have happened, or null for now. The day
     *     close records it at the end of the day it closes: nobody saw them leave, and
     *     "last night" is what the next morning's entry needs to read.
     */
    public boolean markOutsideIfSince(long ticketId, Timestamp insideSince, Timestamp exitAt) {
        return jdbc.update("UPDATE ticket_presence SET state = 'OUTSIDE', inside_since = NULL, "
            + "last_exit_at = " + (exitAt == null ? "CURRENT_TIMESTAMP" : "?") + ", "
            + "last_event_at = CURRENT_TIMESTAMP, last_gate_id = NULL, updated_at = CURRENT_TIMESTAMP "
            + "WHERE ticket_id = ? AND state = 'INSIDE' AND inside_since = ?",
            exitAt == null ? new Object[] { ticketId, insideSince }
                : new Object[] { exitAt, ticketId, insideSince }) == 1;
    }

    /** Open entries in events that close the day, with each event's closing hour. */
    public List<Map<String, Object>> dayCloseCandidates() {
        return jdbc.queryForList("SELECT p.ticket_id, p.session_id, p.inside_since, s.day_close_hour "
            + "FROM ticket_presence p JOIN event_session s ON s.id = p.session_id "
            + "WHERE p.state = 'INSIDE' AND s.day_close_exit = TRUE AND p.inside_since IS NOT NULL");
    }

    public void markOutside(long ticketId, String gateId) {
        markOutside(ticketId, gateId, null);
    }

    /** @param at when the exit happened, or null for now: a replayed offline exit is dated to its capture. */
    public void markOutside(long ticketId, String gateId, Timestamp at) {
        String when = at == null ? "CURRENT_TIMESTAMP" : "?";
        String sql = "UPDATE ticket_presence SET state = 'OUTSIDE', inside_since = NULL, "
            + "last_exit_at = " + when + ", last_event_at = " + when + ", last_gate_id = ?, "
            + "updated_at = CURRENT_TIMESTAMP WHERE ticket_id = ?";
        if (at == null) jdbc.update(sql, gateId, ticketId);
        else jdbc.update(sql, at, at, gateId, ticketId);
    }

    /**
     * Moves an existing INSIDE row back in time. Operations never call this; it exists so
     * the day-change path can be exercised without waiting for midnight.
     */
    public void backdateInside(long ticketId, java.sql.Timestamp insideSince) {
        jdbc.update("UPDATE ticket_presence SET inside_since = ?, last_event_at = ? WHERE ticket_id = ?",
            insideSince, insideSince, ticketId);
    }

    /** A new holder starts with a clean movement history; the ledger still holds the old one. */
    public void resetPresence(long ticketId) {
        jdbc.update("UPDATE ticket_presence SET state = 'OUTSIDE', entry_count = 0, reentry_count = 0, "
            + "inside_since = NULL, last_exit_at = NULL, last_event_at = NULL, last_gate_id = NULL, "
            + "updated_at = CURRENT_TIMESTAMP WHERE ticket_id = ?", ticketId);
    }

    /** Live occupancy, per-zone distribution and the unmatched-exit list all come from here. */
    public Map<String, Object> occupancy(long sessionId) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("inside", count("SELECT COUNT(*) FROM ticket_presence WHERE session_id = ? AND state = 'INSIDE'", sessionId));
        result.put("everEntered", count("SELECT COUNT(*) FROM ticket_presence WHERE session_id = ? AND entry_count > 0", sessionId));
        result.put("tickets", count("SELECT COUNT(*) FROM ticket WHERE session_id = ?", sessionId));
        result.put("bound", count("SELECT COUNT(*) FROM ticket WHERE session_id = ? AND status = 'BOUND'", sessionId));
        return result;
    }

    private int count(String sql, Object... args) {
        Integer value = jdbc.queryForObject(sql, Integer.class, args);
        return value == null ? 0 : value;
    }

    /** One ticket's own ledger, newest first, for the console's ticket detail. */
    public List<Map<String, Object>> ticketEvents(long ticketId, int limit) {
        return jdbc.query(
            "SELECT e.direction, e.gate_id, g.label AS gate_label, e.method, e.result, e.reason, e.occurred_at "
            + "FROM admission_event e LEFT JOIN gate g ON g.id = e.gate_id AND g.session_id = e.session_id "
            + "WHERE e.ticket_id = ? ORDER BY e.id DESC LIMIT ?",
            (rs, n) -> {
                // Named here rather than left to the driver, which spells column labels
                // its own way (H2 upper-cases them).
                Map<String, Object> row = new java.util.LinkedHashMap<>();
                row.put("direction", rs.getString("direction"));
                row.put("gateId", rs.getString("gate_id"));
                row.put("gateLabel", rs.getString("gate_label"));
                row.put("method", rs.getString("method"));
                row.put("result", rs.getString("result"));
                row.put("reason", rs.getString("reason"));
                java.sql.Timestamp at = rs.getTimestamp("occurred_at");
                row.put("occurredAt", at == null ? null : at.toInstant().toString());
                return row;
            }, ticketId, limit);
    }

    /** The ledger as the console reads it: which ticket, which terminal, when. */
    public List<Map<String, Object>> recentEvents(long sessionId, int limit) {
        return jdbc.queryForList(
            "SELECT e.ticket_id, t.ticket_ref, t.seat, e.direction, e.gate_id, g.label AS gate_label, "
            + "e.method, e.result, e.reason, e.occurred_at "
            + "FROM admission_event e "
            + "LEFT JOIN gate g ON g.id = e.gate_id AND g.session_id = e.session_id "
            + "LEFT JOIN ticket t ON t.id = e.ticket_id "
            + "WHERE e.session_id = ? ORDER BY e.id DESC LIMIT ?", sessionId, limit);
    }

    /**
     * Per-terminal totals. Which door people actually used, and which one is refusing
     * more than it admits, are operational questions the ledger can already answer.
     */
    public List<Map<String, Object>> byGate(long sessionId) {
        return jdbc.queryForList(
            "SELECT e.gate_id, MAX(g.label) AS gate_label, MAX(g.direction) AS direction, "
            + "COUNT(*) AS total, "
            + "SUM(CASE WHEN e.result = 'ADMITTED' THEN 1 ELSE 0 END) AS admitted, "
            + "SUM(CASE WHEN e.result = 'EXITED' THEN 1 ELSE 0 END) AS exited, "
            + "SUM(CASE WHEN e.result = 'DENIED' THEN 1 ELSE 0 END) AS denied, "
            + "SUM(CASE WHEN e.result = 'DUPLICATE' THEN 1 ELSE 0 END) AS duplicate, "
            + "MAX(e.occurred_at) AS last_at "
            + "FROM admission_event e LEFT JOIN gate g ON g.id = e.gate_id AND g.session_id = e.session_id "
            + "WHERE e.session_id = ? AND e.gate_id IS NOT NULL "
            + "GROUP BY e.gate_id ORDER BY COUNT(*) DESC", sessionId);
    }

    /**
     * Crowding by place. A zone's occupancy is what walked in through its terminals
     * minus what has left of those people, which is the number staff actually want when
     * they ask how busy the second floor is.
     *
     * <p>An exit is counted against the place its holder came in through - the zone of
     * that ticket's last admission before it - not against the door it happened at.
     * Many exits happen at no door at all: the AUTO_EXIT sweep, the day close and a
     * staff correction carry no gate, and the forgiven exit written before a re-entry
     * carries the new door's gate. Counted by door, every one of those left the place
     * the person entered looking fuller for the rest of the event. An admission let in
     * by hand has no place, so neither does the exit that closes it.
     */
    public List<Map<String, Object>> byZone(long sessionId) {
        return jdbc.queryForList(
            "SELECT zone, COUNT(DISTINCT gate_id) AS gates, SUM(admitted) AS admitted, "
            + "SUM(exited) AS exited, SUM(denied) AS denied, MAX(happened_at) AS last_at FROM ("
            // Every terminal, so a place nobody has used yet still shows, with what was
            // admitted and refused at its doors.
            + "SELECT COALESCE(g.zone, '(미지정)') AS zone, g.id AS gate_id, "
            + "CASE WHEN e.result = 'ADMITTED' THEN 1 ELSE 0 END AS admitted, 0 AS exited, "
            + "CASE WHEN e.result = 'DENIED' THEN 1 ELSE 0 END AS denied, e.occurred_at AS happened_at "
            + "FROM gate g LEFT JOIN admission_event e ON e.gate_id = g.id AND e.session_id = g.session_id "
            // Booth terminals hand things over rather than move people, so the place
            // they stand is not a place with a crowd in it.
            + "WHERE g.session_id = ? AND g.role = 'ADMISSION' "
            + "UNION ALL "
            // Every exit, wherever it was recorded, under the zone its entry came through.
            + "SELECT COALESCE(g.zone, '(미지정)') AS zone, g.id AS gate_id, 0 AS admitted, 1 AS exited, "
            + "0 AS denied, x.occurred_at AS happened_at "
            + "FROM admission_event x "
            + "JOIN admission_event a ON a.id = (SELECT MAX(p.id) FROM admission_event p "
            + "WHERE p.ticket_id = x.ticket_id AND p.result = 'ADMITTED' AND p.id < x.id) "
            + "JOIN gate g ON g.id = a.gate_id AND g.session_id = x.session_id "
            + "WHERE x.session_id = ? AND x.result = 'EXITED' AND g.role = 'ADMISSION'"
            + ") movements GROUP BY zone ORDER BY 1", sessionId, sessionId);
    }

    /**
     * Rows the AUTO_EXIT policy should close: still INSIDE long past the session's
     * threshold. Closing them keeps occupancy counts honest without letting the gate
     * forgive an unmatched exit on the spot.
     */
    public List<Map<String, Object>> autoExitCandidates() {
        // The threshold is a per-session column, so the comparison is done in Java
        // rather than with database-specific interval arithmetic.
        return jdbc.queryForList("SELECT p.ticket_id, p.session_id, p.inside_since, "
            + "s.auto_exit_after_minutes, s.day_close_hour FROM ticket_presence p JOIN event_session s ON s.id = p.session_id "
            + "WHERE p.state = 'INSIDE' AND s.unmatched_exit = 'AUTO_EXIT' AND p.inside_since IS NOT NULL");
    }

    /** How often this ticket has actually passed a gate, either way and by any method. */
    public int countMovements(long ticketId) {
        Integer value = jdbc.queryForObject(
            "SELECT COUNT(*) FROM admission_event WHERE ticket_id = ? "
            + "AND result IN ('ADMITTED', 'EXITED')", Integer.class, ticketId);
        return value == null ? 0 : value;
    }

    /** Whether this ticket has ever been carried through a gate as a QR code. */
    public int countQrMovements(long ticketId) {
        Integer value = jdbc.queryForObject(
            "SELECT COUNT(*) FROM admission_event WHERE ticket_id = ? AND method = 'QR' "
            + "AND result IN ('ADMITTED', 'EXITED')", Integer.class, ticketId);
        return value == null ? 0 : value;
    }

    /** Tickets left INSIDE: the operations report that drives staff follow-up. */
    public List<Map<String, Object>> stillInside(long sessionId) {
        return jdbc.queryForList("SELECT p.ticket_id, t.seat, t.holder_email, p.inside_since, p.last_gate_id "
            + "FROM ticket_presence p JOIN ticket t ON t.id = p.ticket_id "
            + "WHERE p.session_id = ? AND p.state = 'INSIDE' ORDER BY p.inside_since", sessionId);
    }
}
