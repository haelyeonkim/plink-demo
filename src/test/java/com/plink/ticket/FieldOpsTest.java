package com.plink.ticket;

import com.plink.ticket.model.EventSession;
import com.plink.ticket.model.Gate;
import com.plink.ticket.model.Ticket;
import com.plink.ticket.repository.AdmissionRepository;
import com.plink.ticket.repository.EventSessionRepository;
import com.plink.ticket.repository.GateRepository;
import com.plink.ticket.repository.PresentationRepository;
import com.plink.ticket.repository.HolderRepository;
import com.plink.ticket.repository.TicketRepository;
import com.plink.ticket.repository.ZoneCapacityRepository;
import com.plink.ticket.live.LiveSnapshots;
import com.plink.ticket.service.AdmissionService;
import com.plink.ticket.service.GateAuthService;
import com.plink.ticket.service.GeoCheck;
import com.plink.ticket.service.OfflineSyncService;
import com.plink.ticket.service.PresentationService;
import com.plink.ticket.service.Secrets;
import com.plink.ticket.service.TicketService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/** Location binding, offline replay, anomaly signals and staff corrections. */
// Isolated from ./.env: the suite must not depend on whichever origin, secret or
// face service a developer happens to have configured locally.
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:fieldopstest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.config.import=", "plink.admin.email=", "plink.admin.password="})
@Import(RecordingEmail.class)
class FieldOpsTest {

    @Autowired TicketService tickets;
    @Autowired TicketRepository ticketRepository;
    @Autowired HolderRepository holders;
    @Autowired EventSessionRepository sessions;
    @Autowired GateRepository gates;
    @Autowired GateAuthService gateAuth;
    @Autowired PresentationService presentations;
    @Autowired PresentationRepository presentationRepository;
    @Autowired AdmissionService admissions;
    @Autowired AdmissionRepository ledger;
    @Autowired OfflineSyncService offline;
    @Autowired ZoneCapacityRepository capacities;
    @Autowired LiveSnapshots snapshots;

    private long newSession() {
        return sessions.insert("현장 테스트 " + Secrets.randomAlnum(6), "테스트홀",
            Timestamp.from(Instant.now().plus(3, ChronoUnit.HOURS)),
            Timestamp.from(Instant.now().minus(30, ChronoUnit.MINUTES)));
    }

    private Ticket boundTicket(long sessionId) {
        Map<String, Object> issued = tickets.issue(sessionId, "holder@example.com", "A-1", null);
        long id = ((Number) issued.get("ticketId")).longValue();
        ticketRepository.bind(id, holderFor("holder@example.com"), "holder@example.com");
        return ticketRepository.findById(id).orElseThrow();
    }

    private long holderFor(String email) {
        return holders.findByEmail(email).map(h -> h.id)
            .orElseGet(() -> holders.create(email, tickets.userHandleFor(email)));
    }

    private Gate gate(long sessionId, String direction) {
        String id = "g" + Secrets.randomAlnum(10);
        gates.insert(id, sessionId, direction, "A", direction, gateAuth.hash("t"), null, null);
        return gates.findById(id).orElseThrow();
    }

    // --- location binding -------------------------------------------------

    @Test void distanceIsMeasuredOnTheGlobeNotTheMap() {
        // Seoul City Hall to Gwanghwamun, about 1.2 km.
        double metres = GeoCheck.haversineMeters(37.5663, 126.9779, 37.5759, 126.9769);
        assertTrue(metres > 900 && metres < 1400, "실측 거리와 크게 어긋나면 안 됩니다: " + metres);
    }

    @Test void aPoorFixCountsAsUnknownRatherThanAFailure() {
        long sessionId = newSession();
        sessions.updateGeoPolicy(sessionId, 37.5663, 126.9779, 300, "ENFORCE");
        EventSession session = tickets.requireSession(sessionId);

        GeoCheck.Result vague = GeoCheck.evaluate(session, 37.5663, 126.9779, 2000.0);
        assertNull(vague.ok, "정확도가 나쁘면 판정하지 않습니다");
        assertEquals("위치 정확도 부족", vague.note);

        GeoCheck.Result missing = GeoCheck.evaluate(session, null, null, null);
        assertNull(missing.ok);
    }

    @Test void locationIsJudgedAgainstTheVenueRadius() {
        long sessionId = newSession();
        sessions.updateGeoPolicy(sessionId, 37.5663, 126.9779, 300, "ADVISE");
        EventSession session = tickets.requireSession(sessionId);

        assertEquals(Boolean.TRUE, GeoCheck.evaluate(session, 37.5665, 126.9781, 20.0).ok);
        GeoCheck.Result far = GeoCheck.evaluate(session, 37.5759, 126.9769, 20.0);
        assertEquals(Boolean.FALSE, far.ok);
        assertEquals("공연장 반경 밖", far.note);
    }

    @Test void theVerdictIsRecordedOnTheGrant() {
        long sessionId = newSession();
        sessions.updateGeoPolicy(sessionId, 37.5663, 126.9779, 300, "ADVISE");
        EventSession session = tickets.requireSession(sessionId);
        Ticket ticket = boundTicket(sessionId);

        presentations.issue(ticket, "IN", true, GeoCheck.evaluate(session, 37.5759, 126.9769, 20.0));
        assertEquals(1, presentationRepository.countAwayFromVenue(ticket.id),
            "공연장 밖에서 연 기록이 남아야 이상 탐지가 가능합니다");
    }

    @Test void locationIsOffByDefault() {
        EventSession session = tickets.requireSession(newSession());
        assertNull(GeoCheck.evaluate(session, 37.0, 127.0, 10.0).ok);
    }

    // --- offline replay ---------------------------------------------------

    @Test void queuedMovementsAreReplayedInCaptureOrder() {
        long sessionId = newSession();
        sessions.updatePolicy(sessionId, "UNLIMITED", 0, 45, 0, true, "LENIENT");
        Ticket ticket = boundTicket(sessionId);
        Gate both = gate(sessionId, "BIDIRECTIONAL");

        Map<String, Object> entry = presentations.issue(ticket, "IN", true);
        Map<String, Object> exit = presentations.issue(ticket, "OUT", true);
        // Deliberately out of order: replay must sort by capture time, not arrival.
        Map<String, Object> result = offline.replay(both, List.of(
            Map.of("code", TicketCodes.code(exit, 1), "capturedAt", "2026-09-11T10:05:00Z"),
            Map.of("code", TicketCodes.code(entry, 1), "capturedAt", "2026-09-11T10:00:00Z")));

        assertEquals(2, result.get("received"));
        assertEquals(2, result.get("applied"));
        assertEquals(0, result.get("flagged"));
        assertFalse(ledger.find(ticket.id).orElseThrow().inside(), "입장 후 퇴장까지 반영됩니다");
    }

    /**
     * A ticket switched off while a terminal was offline is still registered to its
     * holder; the conflict must say it was switched off, not that it never registered.
     */
    @Test void aRevokedTicketReplayedOfflineIsCalledRevoked() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId);
        Gate entry = gate(sessionId, "IN");
        Map<String, Object> grant = presentations.issue(ticket, "IN", true);
        String code = TicketCodes.code(grant, 1);
        tickets.setRevoked(ticket.id, true);

        Map<String, Object> replayed = offline.replay(entry,
            List.of(Map.of("code", code, "capturedAt", Instant.now().toString())));
        assertEquals(0, replayed.get("applied"));
        assertEquals(1, replayed.get("flagged"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> conflicts = (List<Map<String, Object>>) replayed.get("conflicts");
        String reason = String.valueOf(conflicts.get(0).get("reason"));
        assertTrue(reason.contains("사용할 수 없는 입장권"), reason);
        assertFalse(reason.contains("등록이 완료되지 않은"), reason);
    }

    @Test void anExpiredCodeStillCountsWhenItWasCapturedOffline() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId);
        Gate entry = gate(sessionId, "IN");
        Map<String, Object> grant = presentations.issue(ticket, "IN", true);
        // The grant was opened an hour ago and the gate read it then, offline: well
        // outside the freshness window a live scan would demand.
        long anHourAgo = Instant.now().getEpochSecond() - 3600;
        openedAt(grant, anHourAgo);
        String code = TicketCodes.code(grant, 1, anHourAgo + 5, Secrets.randomAlnum(12));
        // The doors were open then: the replay is judged at the time of the read.
        gatesOpenedHoursAgo(sessionId, 2);

        assertThrows(ResponseStatusException.class, () -> admissions.admit(entry, code, "QR"),
            "온라인 경로는 여전히 신선도를 요구합니다");
        Map<String, Object> replayed = offline.replay(entry,
            List.of(Map.of("code", code, "capturedAt", "2026-09-11T10:00:00Z")));
        assertEquals(1, replayed.get("applied"));
    }

    @Test void aCaptureOlderThanTheOfflineWindowIsFlagged() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId);
        Gate entry = gate(sessionId, "IN");
        Map<String, Object> grant = presentations.issue(ticket, "IN", true);
        long longAgo = Instant.now().getEpochSecond() - 3 * 3600;
        openedAt(grant, longAgo);
        String code = TicketCodes.code(grant, 1, longAgo + 5, Secrets.randomAlnum(12));

        Map<String, Object> replayed = offline.replay(entry,
            List.of(Map.of("code", code, "capturedAt", "2026-09-11T10:00:00Z")));
        assertEquals(0, replayed.get("applied"), "오프라인 허용 시간(기본 2시간)보다 오래된 기록은 반영하지 않습니다");
        assertEquals(1, replayed.get("flagged"));
        assertFalse(ledger.find(ticket.id).orElseThrow().inside());
    }

    @Test void aCaptureTimedOutsideItsGrantIsFlagged() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId);
        Gate entry = gate(sessionId, "IN");
        Map<String, Object> grant = presentations.issue(ticket, "IN", true);
        // Signed with a time before the grant existed: no phone mints that.
        String code = TicketCodes.code(grant, 1, Instant.now().getEpochSecond() - 1800, Secrets.randomAlnum(12));

        Map<String, Object> replayed = offline.replay(entry,
            List.of(Map.of("code", code, "capturedAt", "2026-09-11T10:00:00Z")));
        assertEquals(0, replayed.get("applied"));
        assertEquals(1, replayed.get("flagged"));
    }

    @Test void aQueuedEventCannotClaimToBeAFace() {
        long sessionId = newSession();
        // Only a face may come in; a QR queued as "FACE" must not pass for one.
        sessions.updateFacePolicy(sessionId, true, false, "PASSIVE", "LOW_SCORE_ONLY", 7);
        Ticket ticket = boundTicket(sessionId);
        Gate entry = gate(sessionId, "IN");
        Map<String, Object> grant = presentations.issue(ticket, "IN", true);

        Map<String, Object> replayed = offline.replay(entry, List.of(Map.of(
            "code", TicketCodes.code(grant, 1), "method", "FACE", "capturedAt", "2026-09-11T10:00:00Z")));
        assertEquals(0, replayed.get("applied"));
        assertEquals(1, replayed.get("flagged"));
        assertFalse(ledger.find(ticket.id).orElseThrow().inside());
    }

    /**
     * A conflict whose code was genuinely signed names the ticket it belongs to, so the
     * flag can be chased; a code that never verified names nobody.
     */
    @Test void aFlaggedConflictKeepsTheTicketItsCodeWasSignedFor() {
        long sessionId = newSession();
        sessions.updateFacePolicy(sessionId, true, false, "PASSIVE", "LOW_SCORE_ONLY", 7);
        Ticket ticket = boundTicket(sessionId);
        Gate entry = gate(sessionId, "IN");
        Map<String, Object> grant = presentations.issue(ticket, "IN", true);

        Map<String, Object> replayed = offline.replay(entry, List.of(
            Map.of("code", TicketCodes.code(grant, 1), "capturedAt", "2026-09-11T10:00:00Z"),
            Map.of("code", "not-a-ticket-code", "capturedAt", "2026-09-11T10:01:00Z")));
        assertEquals(2, replayed.get("flagged"));
        List<Long> named = jdbc.queryForList("SELECT ticket_id FROM admission_event WHERE gate_id = ? "
            + "AND flagged = TRUE ORDER BY id", Long.class, entry.id);
        assertEquals(java.util.Arrays.asList(ticket.id, null), named);
    }

    /**
     * A booth terminal is BIDIRECTIONAL only because a stand has no way in or out: a
     * queue sent from one would turn entry codes into admissions. It is refused whole.
     */
    @Test void aBoothTerminalCannotReplayEntries() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId);
        String id = "g" + Secrets.randomAlnum(10);
        gates.insert(id, sessionId, "커피 카운터", "부스", "BIDIRECTIONAL", gateAuth.hash("t"), null, null,
            "BOOTH", null);
        Gate booth = gates.findById(id).orElseThrow();
        Map<String, Object> grant = presentations.issue(ticket, "IN", true);

        ResponseStatusException refused = assertThrows(ResponseStatusException.class, () -> offline.replay(booth,
            List.of(Map.of("code", TicketCodes.code(grant, 1), "capturedAt", "2026-09-11T10:00:00Z"))));
        assertEquals(403, refused.getStatusCode().value());
        assertFalse(ledger.find(ticket.id).map(presence -> presence.inside()).orElse(false));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM admission_event WHERE gate_id = ?",
            Integer.class, id));
    }

    /** Authenticates from many devices at once and returns how many came away holding the gate. */
    private long connectAtOnce(String gateId, int devices) throws Exception {
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(devices);
        java.util.concurrent.CountDownLatch start = new java.util.concurrent.CountDownLatch(1);
        try {
            List<java.util.concurrent.Future<Boolean>> results = new java.util.ArrayList<>();
            for (int i = 0; i < devices; i++) {
                String device = "tablet-" + i;
                results.add(pool.submit(() -> {
                    start.await();
                    try {
                        gateAuth.authenticate(gateId, "t", device);
                        return true;
                    } catch (ResponseStatusException refused) {
                        assertEquals(409, refused.getStatusCode().value());
                        return false;
                    }
                }));
            }
            start.countDown();
            long held = 0;
            for (java.util.concurrent.Future<Boolean> result : results) if (result.get()) held++;
            return held;
        } finally {
            pool.shutdownNow();
        }
    }

    /**
     * Tablets connecting to a new gate at once, or taking over one that went quiet: one
     * comes away holding it. The binding used to be written without looking, so each
     * believed it held the gate and the last write decided which one did.
     */
    @Test void oneDeviceHoldsAGateHoweverManyAskAtOnce() throws Exception {
        Gate fresh = gate(newSession(), "IN");
        assertEquals(1, connectAtOnce(fresh.id, 12));

        Gate quiet = gate(newSession(), "IN");
        jdbc.update("UPDATE gate SET bound_device = 'old-tablet', last_seen_at = ? WHERE id = ?",
            Timestamp.from(Instant.now().minus(1, ChronoUnit.HOURS)), quiet.id);
        assertEquals(1, connectAtOnce(quiet.id, 12));
        assertNotEquals("old-tablet", gates.findById(quiet.id).orElseThrow().boundDevice);
    }

    @Test void oneRefusedEventDoesNotTakeTheOthersWithIt() {
        long sessionId = newSession();
        sessions.updatePolicy(sessionId, "UNLIMITED", 0, 45, 0, true, "LENIENT");
        Ticket ticket = boundTicket(sessionId);
        Gate both = gate(sessionId, "BIDIRECTIONAL");
        Map<String, Object> grant = presentations.issue(ticket, "IN", true);

        Map<String, Object> replayed = offline.replay(both, List.of(
            Map.of("code", TicketCodes.code(grant, 1), "capturedAt", "2026-09-11T10:00:00Z"),
            Map.of("code", "PLK2S.not.a.real.code.x", "capturedAt", "2026-09-11T10:01:00Z")));
        assertEquals(1, replayed.get("applied"));
        assertEquals(1, replayed.get("flagged"));
        assertTrue(ledger.find(ticket.id).orElseThrow().inside(), "앞선 입장은 그대로 남습니다");
    }

    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
    @Autowired com.plink.ticket.config.TicketProperties properties;

    /** Moves a grant's life back in time, as if the holder had opened it then. */
    private void openedAt(Map<String, Object> grant, long epochSeconds) {
        jdbc.update("UPDATE presentation_session SET issued_at = ?, expires_at = ? WHERE id = ?",
            Timestamp.from(Instant.ofEpochSecond(epochSeconds)),
            Timestamp.from(Instant.ofEpochSecond(epochSeconds + 90)), grant.get("grantId"));
    }

    private void gatesOpenedHoursAgo(long sessionId, int hours) {
        jdbc.update("UPDATE event_session SET gate_opens_at = ? WHERE id = ?",
            Timestamp.from(Instant.now().minus(hours, ChronoUnit.HOURS)), sessionId);
    }

    /**
     * Moves the venue's day turnover half a day away from now. Re-entry rules hold within
     * one venue day; left at the default (midnight), a test that steps out forty minutes
     * ago and back in now sees a new day between 00:00 and 00:40 and passes the holder
     * as a first entry, which is right for the venue and wrong for the test.
     */
    private void dayTurnsOverFarFromNow(long sessionId) {
        int hour = java.time.ZonedDateTime.now(properties.venueZoneId()).getHour();
        jdbc.update("UPDATE event_session SET day_close_hour = ? WHERE id = ?", (hour + 12) % 24, sessionId);
    }

    /** In live, out live, back in through a terminal that had lost the network. */
    private Ticket leftFortyMinutesAgo(long sessionId, Gate entry, Gate exit) {
        dayTurnsOverFarFromNow(sessionId);
        Ticket ticket = boundTicket(sessionId);
        admissions.admit(entry, TicketCodes.code(presentations.issue(ticket, "IN", true), 1), "QR");
        admissions.admit(exit, TicketCodes.code(presentations.issue(ticket, "OUT", true), 1), "QR");
        Timestamp left = Timestamp.from(Instant.now().minus(40, ChronoUnit.MINUTES));
        jdbc.update("UPDATE ticket_presence SET last_exit_at = ?, last_event_at = ? WHERE ticket_id = ?",
            left, left, ticket.id);
        return ticket;
    }

    /**
     * Out at 10:00 with a 30-minute re-entry window, back in at 10:20 through a terminal
     * that had lost the network, synced at 10:40. The re-entry happened inside its
     * window; judged at the sync it was refused as late, and the person was left
     * "outside" while standing in the hall.
     */
    @Test void aReplayedReentryIsJudgedWhenItHappenedNotWhenItSynced() {
        long sessionId = newSession();
        gatesOpenedHoursAgo(sessionId, 2);
        sessions.updatePolicy(sessionId, "UNLIMITED", 0, 30, 0, true, "LENIENT");
        Gate entry = gate(sessionId, "IN");
        Gate exit = gate(sessionId, "OUT");
        Ticket ticket = leftFortyMinutesAgo(sessionId, entry, exit);

        Map<String, Object> grant = presentations.issue(ticket, "IN", true);
        long twentyMinutesAgo = Instant.now().getEpochSecond() - 20 * 60;
        openedAt(grant, twentyMinutesAgo - 10);
        String code = TicketCodes.code(grant, 1, twentyMinutesAgo, Secrets.randomAlnum(12));

        Map<String, Object> replayed = offline.replay(entry, List.of(Map.of("code", code,
            "capturedAt", Instant.ofEpochSecond(twentyMinutesAgo + 2).toString())));
        assertEquals(1, replayed.get("applied"), String.valueOf(replayed.get("conflicts")));
        assertEquals(0, replayed.get("flagged"));

        com.plink.ticket.model.Presence presence = ledger.find(ticket.id).orElseThrow();
        assertTrue(presence.inside(), "실제로 장내입니다");
        long sinceSeconds = Instant.now().getEpochSecond() - presence.insideSince.toInstant().getEpochSecond();
        assertTrue(sinceSeconds > 19 * 60 && sinceSeconds < 21 * 60,
            "입장 시각은 읽힌 때로 남습니다: " + sinceSeconds + "초 전");
        Map<String, Object> row = jdbc.queryForMap("SELECT offline, occurred_at FROM admission_event "
            + "WHERE ticket_id = ? AND result = 'ADMITTED' ORDER BY id DESC LIMIT 1", ticket.id);
        assertEquals(Boolean.TRUE, row.get("OFFLINE"), "오프라인 기록으로 표시됩니다");
        long rowAgo = Instant.now().getEpochSecond() - ((Timestamp) row.get("OCCURRED_AT")).toInstant().getEpochSecond();
        assertTrue(rowAgo > 19 * 60, "원장도 읽힌 때로 남습니다: " + rowAgo + "초 전");
    }

    /**
     * The terminal's word on when it read a code is held to the code's own signed time:
     * a capture time claimed from before the code existed cannot stretch a window.
     */
    @Test void aClaimedCaptureTimeCannotReachBeforeTheCode() {
        long sessionId = newSession();
        gatesOpenedHoursAgo(sessionId, 2);
        sessions.updatePolicy(sessionId, "UNLIMITED", 0, 30, 0, true, "LENIENT");
        Gate entry = gate(sessionId, "IN");
        Gate exit = gate(sessionId, "OUT");
        Ticket ticket = leftFortyMinutesAgo(sessionId, entry, exit);

        // Signed just now, claimed to have been read half an hour ago.
        Map<String, Object> grant = presentations.issue(ticket, "IN", true);
        Map<String, Object> replayed = offline.replay(entry, List.of(Map.of("code", TicketCodes.code(grant, 1),
            "capturedAt", Instant.now().minus(35, ChronoUnit.MINUTES).toString())));
        assertEquals(0, replayed.get("applied"));
        assertEquals(1, replayed.get("flagged"));
        assertFalse(ledger.find(ticket.id).orElseThrow().inside());
    }

    @Test void contradictionsAreFlaggedNotForcedIntoTheState() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId);
        Gate entry = gate(sessionId, "IN");
        Map<String, Object> grant = presentations.issue(ticket, "IN", true);
        String code = TicketCodes.code(grant, 1);

        admissions.admit(entry, code, "QR");
        // The terminal also queued the same read while it was offline.
        Map<String, Object> result = offline.replay(entry,
            List.of(Map.of("code", code, "capturedAt", "2026-09-11T10:00:00Z")));

        assertEquals(0, result.get("applied"));
        assertEquals(1, result.get("flagged"));
        assertFalse(ledger.flaggedEvents(sessionId).isEmpty(), "충돌은 조사 큐에 남습니다");
    }

    // --- anomaly signals --------------------------------------------------

    @Test void repeatedRefusalsSurfaceForInvestigation() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId);
        for (int i = 0; i < 3; i++) {
            ledger.append(ticket.id, sessionId, "IN", "g1", "QR", "DENIED", "테스트 거부", null);
        }
        List<Map<String, Object>> refusals = ledger.repeatedRefusals(sessionId, 3);
        assertEquals(1, refusals.size());
        assertEquals(3L, ((Number) refusals.get(0).get("refusals")).longValue());
    }

    @Test void movementsTooFarApartTooFastAreSurfaced() {
        long sessionId = newSession();
        sessions.updatePolicy(sessionId, "UNLIMITED", 0, 45, 0, true, "LENIENT");
        Ticket ticket = boundTicket(sessionId);
        Gate first = gate(sessionId, "BIDIRECTIONAL");
        Gate second = gate(sessionId, "BIDIRECTIONAL");

        admissions.move(first, ticket, "IN", "QR", null, () -> { });
        admissions.move(second, ticketRepository.findById(ticket.id).orElseThrow(), "OUT", "QR", null, () -> { });

        assertFalse(ledger.impossibleMovements(sessionId, 60).isEmpty(),
            "서로 다른 게이트에서 순식간에 일어난 이동은 신호입니다");
    }

    // --- staff corrections ------------------------------------------------

    @Test void aStaffCorrectionIsANewLedgerEntry() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId);
        ledger.markInside(ticket.id, 1, 0, "g1");
        ledger.appendDetailed(ticket.id, sessionId, "IN", null, "STAFF", "ADMITTED",
            "현장 확인 후 수동 입장", null, "staff@example.com", false, false);

        List<Map<String, Object>> recent = ledger.recentEvents(sessionId, 5);
        assertTrue(recent.stream().anyMatch(row -> "STAFF".equals(row.get("method"))));
        assertTrue(ledger.find(ticket.id).orElseThrow().inside());
    }

    @Test void crowdingIsCountedPerPlaceFromTheGates() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId);
        String hall = "g" + Secrets.randomAlnum(8);
        String lobby = "g" + Secrets.randomAlnum(8);
        gates.insert(hall, sessionId, "메인홀 입구", "메인홀", "BIDIRECTIONAL", gateAuth.hash("t"), null, null);
        gates.insert(lobby, sessionId, "로비", "로비", "BIDIRECTIONAL", gateAuth.hash("t"), null, null);

        ledger.append(ticket.id, sessionId, "IN", hall, "QR", "ADMITTED", null, null);
        ledger.append(ticket.id, sessionId, "IN", hall, "QR", "ADMITTED", null, null);
        ledger.append(ticket.id, sessionId, "IN", lobby, "QR", "ADMITTED", null, null);
        ledger.append(ticket.id, sessionId, "OUT", lobby, "QR", "EXITED", null, null);

        Map<String, Integer> inside = new java.util.HashMap<>();
        for (Map<String, Object> row : ledger.byZone(sessionId)) {
            inside.put(String.valueOf(row.get("zone")),
                ((Number) row.get("admitted")).intValue() - ((Number) row.get("exited")).intValue());
        }
        assertEquals(2, inside.get("메인홀"), "들어온 수에서 나간 수를 뺀 값이 그 장소의 인원입니다");
        assertEquals(0, inside.get("로비"), "들어왔다 나간 사람은 그 장소에 남지 않습니다");
    }

    /**
     * A stated capacity changes what "busy" means: two people in a room that holds four
     * is half full, whatever the rest of the building is doing.
     */
    @Test void aStatedCapacityDecidesTheCrowdingLevel() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId);
        String hall = "g" + Secrets.randomAlnum(8);
        String lobby = "g" + Secrets.randomAlnum(8);
        gates.insert(hall, sessionId, "메인홀 입구", "메인홀", "BIDIRECTIONAL", gateAuth.hash("t"), null, null);
        gates.insert(lobby, sessionId, "로비", "로비", "BIDIRECTIONAL", gateAuth.hash("t"), null, null);
        ledger.append(ticket.id, sessionId, "IN", hall, "QR", "ADMITTED", null, null);
        ledger.append(ticket.id, sessionId, "IN", hall, "QR", "ADMITTED", null, null);
        ledger.append(ticket.id, sessionId, "IN", lobby, "QR", "ADMITTED", null, null);

        // Without a number the busiest place reads as full, which ranks the doors but
        // says nothing about the building.
        assertEquals("BUSY", level(snapshots.crowding(sessionId), "메인홀"));

        capacities.save(sessionId, "메인홀", 20);
        Map<String, Object> measured = zone(snapshots.crowding(sessionId), "메인홀");
        assertEquals("QUIET", measured.get("level"), "20명 자리에 2명은 한산합니다");
        assertEquals(10, measured.get("percent"));
        assertEquals("CAPACITY", measured.get("basis"));
        assertEquals("RELATIVE", zone(snapshots.crowding(sessionId), "로비").get("basis"),
            "수용 인원을 적지 않은 장소는 상대적인 읽기로 남습니다");

        // The organiser's own lines decide where the same count tips over.
        sessions.updateCrowdLevels(sessionId, 10, 5);
        assertEquals("BUSY", level(snapshots.crowding(sessionId), "메인홀"));

        capacities.delete(sessionId, "메인홀");
        assertEquals("RELATIVE", zone(snapshots.crowding(sessionId), "메인홀").get("basis"),
            "수용 인원을 지우면 상대적인 읽기로 돌아갑니다");
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> zone(Map<String, Object> crowding, String name) {
        for (Map<String, Object> row : (List<Map<String, Object>>) crowding.get("zones")) {
            if (name.equals(row.get("zone"))) return row;
        }
        throw new AssertionError("장소를 찾지 못했습니다: " + name);
    }

    private static String level(Map<String, Object> crowding, String name) {
        return String.valueOf(zone(crowding, name).get("level"));
    }
}
