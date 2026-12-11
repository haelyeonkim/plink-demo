package com.plink.ticket;

import com.plink.ticket.model.Gate;
import com.plink.ticket.model.Ticket;
import com.plink.ticket.repository.AdmissionRepository;
import com.plink.ticket.repository.EventSessionRepository;
import com.plink.ticket.repository.GateRepository;
import com.plink.ticket.repository.HolderRepository;
import com.plink.ticket.repository.TicketRepository;
import com.plink.ticket.service.AdmissionService;
import com.plink.ticket.service.GateAuthService;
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

/**
 * The presence ledger is what replaces "one ticket, one admission" once re-entry is
 * allowed, so these tests pin the invariant that keeps a forwarded QR useless.
 */
// Isolated from ./.env: the suite must not depend on whichever origin, secret or
// face service a developer happens to have configured locally.
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:admissionledgertest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.config.import=", "plink.admin.email=", "plink.admin.password="})
@Import(RecordingEmail.class)
class AdmissionLedgerTest {

    @Autowired TicketService tickets;
    @Autowired TicketRepository ticketRepository;
    @Autowired HolderRepository holders;
    @Autowired EventSessionRepository sessions;
    @Autowired GateRepository gates;
    @Autowired GateAuthService gateAuth;
    @Autowired PresentationService presentations;
    @Autowired AdmissionService admissions;
    @Autowired AdmissionRepository ledger;
    @Autowired RecordingEmail.Mailbox mailbox;

    /** A bound ticket plus the gates it will be scanned at. */
    class Fixture {
        final long sessionId;
        final Ticket ticket;
        final Gate entry, exit, both;

        Fixture(String reentryMode, int reentryMax, int graceMinutes, int cooldownSeconds, String unmatchedExit) {
            sessionId = sessions.insert("테스트 이벤트 " + Secrets.randomAlnum(6), "테스트홀",
                Timestamp.from(Instant.now().plus(2, ChronoUnit.HOURS)),
                Timestamp.from(Instant.now().minus(1, ChronoUnit.HOURS)));
            sessions.updatePolicy(sessionId, reentryMode, reentryMax, graceMinutes, cooldownSeconds,
                true, unmatchedExit);
            Map<String, Object> issued = tickets.issue(sessionId, "holder@example.com", "A-1", "STANDARD");
            long ticketId = ((Number) issued.get("ticketId")).longValue();
            ticketRepository.bind(ticketId, holderFor("holder@example.com"), "holder@example.com");
            ticket = ticketRepository.findById(ticketId).orElseThrow();
            entry = gate("IN");
            exit = gate("OUT");
            both = gate("BIDIRECTIONAL");
        }

        Gate gate(String direction) {
            String id = "g" + Secrets.randomAlnum(10);
            gates.insert(id, sessionId, direction + " 게이트", "A", direction, gateAuth.hash("t-" + id), null, null);
            return gates.findById(id).orElseThrow();
        }

        Map<String, Object> scan(Gate gate, String direction) {
            Map<String, Object> grant = presentations.issue(ticket, direction, true);
            return admissions.admit(gate, TicketCodes.code(grant, 1), "QR");
        }

        /** A read with no direction of its own: the terminal decides, as the face path does. */
        Map<String, Object> infer(Gate gate) {
            return admissions.move(gate, ticketRepository.findById(ticket.id).orElseThrow(), null,
                "FACE", null, () -> { });
        }

        ResponseStatusException refuse(Gate gate, String direction) {
            return assertThrows(ResponseStatusException.class, () -> scan(gate, direction));
        }
    }

    /** A ticket is claimed by a person now, so tests need an identity to bind to. */
    private long holderFor(String email) {
        return holders.findByEmail(email).map(h -> h.id)
            .orElseGet(() -> holders.create(email, tickets.userHandleFor(email)));
    }

    @Test void entryExitAndReentryAreRecorded() {
        Fixture f = new Fixture("LIMITED", 3, 45, 0, "LENIENT");

        Map<String, Object> in = f.scan(f.entry, "IN");
        assertEquals("ADMITTED", in.get("outcome"));
        assertEquals(Boolean.TRUE, in.get("inside"));
        assertEquals(1, in.get("entryCount"));

        Map<String, Object> out = f.scan(f.exit, "OUT");
        assertEquals("EXITED", out.get("outcome"));
        assertEquals(Boolean.FALSE, out.get("inside"));

        Map<String, Object> back = f.scan(f.entry, "IN");
        assertEquals("ADMITTED", back.get("outcome"));
        assertEquals(2, back.get("entryCount"));
        assertEquals(2, back.get("reentryRemaining"), "3회 한도 중 1회 사용");
    }

    @Test void aTicketThatIsInsideCannotEnterAgain() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        f.scan(f.entry, "IN");

        // A forwarded code presented at a different entry gate: the ticket is INSIDE,
        // so there is nothing left to admit. This is the sharing defence.
        Gate otherEntry = f.gate("IN");
        ResponseStatusException refused = f.refuse(otherEntry, "IN");
        assertTrue(refused.getReason().contains("이미 장내에 있는"), refused.getReason());
    }

    @Test void lenientPolicyDoesNotForgiveAnUnmatchedExitImmediately() {
        // auto_exit_after_minutes defaults to 240, so a fresh entry is never forgiven.
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        f.scan(f.entry, "IN");
        assertTrue(f.refuse(f.gate("IN"), "IN").getReason().contains("이미 장내에 있는"));
    }

    @Test void exitRequiresAnInsideState() {
        Fixture f = new Fixture("LIMITED", 3, 45, 0, "LENIENT");
        assertTrue(f.refuse(f.exit, "OUT").getReason().contains("장내 입장 기록이 없어요"));
    }

    @Test void directionComesFromTheTerminal() {
        Fixture f = new Fixture("LIMITED", 3, 45, 0, "LENIENT");
        assertTrue(f.refuse(f.exit, "IN").getReason().contains("퇴장 게이트"));
        f.scan(f.entry, "IN");
        assertTrue(f.refuse(f.entry, "OUT").getReason().contains("입장 게이트"));
    }

    @Test void bidirectionalTerminalInfersDirectionFromPresence() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        assertEquals("ADMITTED", f.scan(f.both, "IN").get("outcome"));
        assertTrue(f.refuse(f.both, "IN").getReason().contains("이미 장내에 있어요"));
        assertEquals("EXITED", f.scan(f.both, "OUT").get("outcome"));
        assertTrue(f.refuse(f.both, "OUT").getReason().contains("장내 기록이 없어요"));
    }

    @Test void aSecondReadTheHolderDidNotAskForDoesNotToggleState() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 60, "LENIENT");
        f.scan(f.both, "IN");
        // The terminal inferred this one - a face passing the camera twice, say. Seconds
        // after an entry that is one arrival, not a departure.
        Map<String, Object> again = f.infer(f.both);
        assertEquals("DUPLICATE", again.get("outcome"));
        assertEquals(Boolean.TRUE, again.get("inside"), "상태는 그대로 장내");
    }

    @Test void leavingRightAfterEnteringWorksAtTheSameGate() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 60, "LENIENT");
        assertEquals("ADMITTED", f.scan(f.both, "IN").get("outcome"));
        // The holder opened an exit code on their own phone; the cooldown is not about
        // them changing their mind.
        Map<String, Object> out = f.scan(f.both, "OUT");
        assertEquals("EXITED", out.get("outcome"));
        assertEquals(Boolean.FALSE, out.get("inside"), "퇴장하면 장외여야 합니다");
        // And back in again, which is what a re-entry actually looks like.
        assertEquals("ADMITTED", f.scan(f.both, "IN").get("outcome"));
    }

    @Test void reentryLimitIsEnforced() {
        Fixture f = new Fixture("LIMITED", 1, 45, 0, "LENIENT");
        f.scan(f.entry, "IN");
        f.scan(f.exit, "OUT");
        f.scan(f.entry, "IN");
        f.scan(f.exit, "OUT");
        assertTrue(f.refuse(f.entry, "IN").getReason().contains("재입장 횟수를 모두 사용했어요"));
    }

    @Test void reentryCanBeDisabledEntirely() {
        Fixture f = new Fixture("DISABLED", 0, 45, 0, "LENIENT");
        f.scan(f.entry, "IN");
        f.scan(f.exit, "OUT");
        assertTrue(f.refuse(f.entry, "IN").getReason().contains("재입장이 허용되지 않는"));
    }

    @Test void reentryGraceWindowExpires() throws Exception {
        Fixture f = new Fixture("UNLIMITED", 0, 0, 0, "LENIENT");
        f.scan(f.entry, "IN");
        f.scan(f.exit, "OUT");
        Thread.sleep(1100); // let the zero-minute grace window lapse
        assertTrue(f.refuse(f.entry, "IN").getReason().contains("재입장 유효 시간이 지났어요"));
    }

    @Test void aNonceIsAcceptedOnlyOnce() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        Map<String, Object> grant = presentations.issue(f.ticket, "IN", true);
        String nonce = Secrets.randomAlnum(12);
        long now = System.currentTimeMillis() / 1000;
        admissions.admit(f.entry, TicketCodes.code(grant, 1, now, nonce), "QR");

        Map<String, Object> second = presentations.issue(f.ticket, "OUT", true);
        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> admissions.admit(f.exit, TicketCodes.code(second, 1, now, nonce), "QR"));
        assertTrue(refused.getReason().contains("이미 사용한 코드"), refused.getReason());
    }

    @Test void aGrantIsSpentByOneSuccessfulScan() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        Map<String, Object> grant = presentations.issue(f.ticket, "IN", true);
        admissions.admit(f.entry, TicketCodes.code(grant, 1), "QR");
        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> admissions.admit(f.gate("IN"), TicketCodes.code(grant, 2), "QR"));
        assertTrue(refused.getReason().contains("이미 사용한 코드"), refused.getReason());
    }

    @Test void theCodeTheScreenHasAlreadyReplacedNoLongerOpensTheGate() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        Map<String, Object> grant = presentations.issue(f.ticket, "IN", true);
        long now = System.currentTimeMillis() / 1000;

        // Rotation is 10s and the grant lives 90s. A code from two rotations ago is
        // still inside the grant's lifetime, and used to be accepted - which made the
        // rotation decorative: a screenshot kept working for half a minute.
        assertTrue(assertThrows(ResponseStatusException.class,
            () -> admissions.admit(f.entry, TicketCodes.code(grant, 1, now - 25, Secrets.randomAlnum(12)), "QR"))
            .getReason().contains("지난 코드"));

        // The one on screen right now still works, latency included.
        assertEquals("ADMITTED", admissions.admit(f.entry,
            TicketCodes.code(grant, 2, now - 2, Secrets.randomAlnum(12)), "QR").get("outcome"));
    }

    @Test void aCodeMintedInTheFutureIsRefused() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        Map<String, Object> grant = presentations.issue(f.ticket, "IN", true);
        long ahead = System.currentTimeMillis() / 1000 + 600;
        assertTrue(assertThrows(ResponseStatusException.class,
            () -> admissions.admit(f.entry, TicketCodes.code(grant, 1, ahead, Secrets.randomAlnum(12)), "QR"))
            .getReason().contains("코드 시각"));
    }

    @Test void aMissedExitYesterdayDoesNotBlockTodaysEntry() {
        // STRICT is the policy that never forgives a missed exit on the same day.
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "STRICT");
        assertEquals("ADMITTED", f.scan(f.entry, "IN").get("outcome"));
        assertTrue(f.refuse(f.entry, "IN").getReason().contains("이미 장내에 있는"),
            "같은 날에는 그대로 막혀야 합니다");

        // The holder went home without scanning out; the ledger still says INSIDE. More
        // than a day back, so it is yesterday whatever hour the suite runs at.
        ledger.backdateInside(f.ticket.id,
            Timestamp.from(Instant.now().minus(30, ChronoUnit.HOURS)));

        Map<String, Object> next = f.scan(f.entry, "IN");
        assertEquals("ADMITTED", next.get("outcome"), "날이 바뀌면 다시 입장할 수 있어야 합니다");
    }

    /** An event that closes the day exits yesterday's open entries without a scan. */
    @Test void anEventThatClosesTheDayExitsYesterdaysEntries(
            @Autowired com.plink.ticket.service.TicketMaintenance maintenance) {
        Fixture closing = new Fixture("UNLIMITED", 0, 45, 0, "STRICT");
        sessions.updateDayClose(closing.sessionId, true, 0);
        Fixture open = new Fixture("UNLIMITED", 0, 45, 0, "STRICT");
        assertEquals("ADMITTED", closing.scan(closing.entry, "IN").get("outcome"));
        assertEquals("ADMITTED", open.scan(open.entry, "IN").get("outcome"));

        // Today's entry is left alone.
        maintenance.closeYesterday();
        assertTrue(ledger.find(closing.ticket.id).orElseThrow().inside());

        Timestamp yesterday = Timestamp.from(Instant.now().minus(30, ChronoUnit.HOURS));
        ledger.backdateInside(closing.ticket.id, yesterday);
        ledger.backdateInside(open.ticket.id, yesterday);
        maintenance.closeYesterday();

        assertFalse(ledger.find(closing.ticket.id).orElseThrow().inside(), "날이 바뀌면 퇴장 처리");
        assertTrue(ledger.find(open.ticket.id).orElseThrow().inside(), "끄면 그대로 둡니다");
        assertTrue(ledger.recentEvents(closing.sessionId, 5).stream()
            .anyMatch(row -> "날짜 변경 자동 퇴장".equals(String.valueOf(row.get("reason")))));
    }

    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;

    /** Moves the last exit back, as if the holder had left the day before yesterday's end. */
    private void exitedHoursAgo(long ticketId, int hours) {
        Timestamp at = Timestamp.from(Instant.now().minus(hours, ChronoUnit.HOURS));
        jdbc.update("UPDATE ticket_presence SET last_exit_at = ?, last_event_at = ? WHERE ticket_id = ?",
            at, at, ticketId);
    }

    /**
     * Someone who left last night is arriving, not returning: the grace window, the
     * re-entry limit and DISABLED all describe stepping out and back in on one day.
     */
    @Test void leavingYesterdayIsNotAReentryToday() {
        Fixture f = new Fixture("DISABLED", 0, 45, 0, "LENIENT");
        f.scan(f.entry, "IN");
        f.scan(f.exit, "OUT");
        assertTrue(f.refuse(f.entry, "IN").getReason().contains("재입장이 허용되지 않는"),
            "같은 날의 재입장은 여전히 막힙니다");

        exitedHoursAgo(f.ticket.id, 30);
        Map<String, Object> nextDay = f.scan(f.entry, "IN");
        assertEquals("ADMITTED", nextDay.get("outcome"), "다음 날 첫 입장은 재입장이 아닙니다");
        assertEquals(0, ledger.find(f.ticket.id).orElseThrow().reentryCount);
    }

    @Test void aNewDayStartsItsOwnReentryAllowanceAndGrace() {
        Fixture f = new Fixture("LIMITED", 1, 45, 0, "LENIENT");
        f.scan(f.entry, "IN");
        f.scan(f.exit, "OUT");
        f.scan(f.entry, "IN");
        f.scan(f.exit, "OUT");
        assertTrue(f.refuse(f.entry, "IN").getReason().contains("재입장 횟수"));

        // Gone well past the 45-minute grace and past the turn of the day.
        exitedHoursAgo(f.ticket.id, 30);
        Map<String, Object> nextDay = f.scan(f.entry, "IN");
        assertEquals("ADMITTED", nextDay.get("outcome"));
        assertEquals(1, nextDay.get("reentryRemaining"), "새 날에는 재입장 한도가 다시 시작됩니다");

        // ...and the same day's rules apply again from here.
        f.scan(f.exit, "OUT");
        assertEquals("ADMITTED", f.scan(f.entry, "IN").get("outcome"));
        f.scan(f.exit, "OUT");
        assertTrue(f.refuse(f.entry, "IN").getReason().contains("재입장 횟수"));
    }

    @Test void anEntryClosedOvernightIsFollowedByAFreshDay(
            @Autowired com.plink.ticket.service.TicketMaintenance maintenance) {
        Fixture f = new Fixture("DISABLED", 0, 45, 0, "STRICT");
        sessions.updateDayClose(f.sessionId, true, 0);
        f.scan(f.entry, "IN");
        ledger.backdateInside(f.ticket.id, Timestamp.from(Instant.now().minus(30, ChronoUnit.HOURS)));
        maintenance.closeYesterday();
        assertFalse(ledger.find(f.ticket.id).orElseThrow().inside());

        assertEquals("ADMITTED", f.scan(f.entry, "IN").get("outcome"),
            "밤사이 자동 퇴장된 사람의 다음 날 입장은 재입장으로 막히지 않습니다");
    }

    @Test void aMissedExitYesterdayIsAFreshDayEvenWithoutReentry() {
        Fixture f = new Fixture("DISABLED", 0, 45, 0, "STRICT");
        f.scan(f.entry, "IN");
        ledger.backdateInside(f.ticket.id, Timestamp.from(Instant.now().minus(30, ChronoUnit.HOURS)));
        assertEquals("ADMITTED", f.scan(f.entry, "IN").get("outcome"));
        assertEquals(0, ledger.find(f.ticket.id).orElseThrow().reentryCount);
    }

    /**
     * In at nine in the evening, given up on by the AUTO_EXIT sweep after midnight, back
     * at ten the next morning. The sweep's exit belongs to the night it closes; dated
     * to the moment the sweep ran, the morning's entry read as a same-day return and a
     * multi-day holder was refused at the door.
     */
    @Test void anAutomaticExitAfterTheDayTurnsBelongsToTheDayItCloses(
            @Autowired com.plink.ticket.service.TicketMaintenance maintenance,
            @Autowired com.plink.ticket.config.TicketProperties properties) {
        Fixture f = new Fixture("DISABLED", 0, 45, 0, "AUTO_EXIT");
        f.scan(f.entry, "IN");
        // Last night's entry, well past the four-hour threshold: more than a day back, so
        // it is yesterday whatever hour the suite runs at.
        Instant lastNight = Instant.now().minus(30, ChronoUnit.HOURS);
        ledger.backdateInside(f.ticket.id, Timestamp.from(lastNight));
        maintenance.closeStalePresence();

        com.plink.ticket.model.Presence closed = ledger.find(f.ticket.id).orElseThrow();
        assertFalse(closed.inside(), "자동 퇴장 처리");
        java.time.ZoneId zone = properties.venueZoneId();
        assertEquals(com.plink.ticket.service.VenueDay.endOf(lastNight, zone, 0),
            closed.lastExitAt.toInstant(), "퇴장은 입장한 날의 끝으로 기록됩니다");

        Map<String, Object> today = f.scan(f.entry, "IN");
        assertEquals("ADMITTED", today.get("outcome"), "다음 날 첫 입장은 재입장이 아닙니다");
        assertEquals(0, ledger.find(f.ticket.id).orElseThrow().reentryCount);
    }

    /** Within the same day the sweep's exit is still dated when it ran. */
    @Test void anAutomaticExitOnTheSameDayIsDatedWhenItRan(
            @Autowired com.plink.ticket.service.TicketMaintenance maintenance,
            @Autowired com.plink.ticket.config.TicketProperties properties) {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "AUTO_EXIT");
        f.scan(f.entry, "IN");
        // The day turns at the hour after now, so an entry five hours ago is today's.
        int hour = (java.time.LocalDateTime.now(properties.venueZoneId()).getHour() + 1) % 24;
        sessions.updateDayClose(f.sessionId, false, hour);
        ledger.backdateInside(f.ticket.id, Timestamp.from(Instant.now().minus(5, ChronoUnit.HOURS)));
        Instant before = Instant.now().minusSeconds(1);
        maintenance.closeStalePresence();
        com.plink.ticket.model.Presence closed = ledger.find(f.ticket.id).orElseThrow();
        assertFalse(closed.inside());
        assertFalse(closed.lastExitAt.toInstant().isBefore(before), "같은 날이면 정리한 시각 그대로");
    }

    /** Zone occupancy as the console and the holder's crowding panel read it. */
    private Map<String, Integer> insideByZone(long sessionId) {
        Map<String, Integer> inside = new java.util.HashMap<>();
        for (Map<String, Object> row : ledger.byZone(sessionId)) {
            inside.put(String.valueOf(row.get("zone")),
                ((Number) row.get("admitted")).intValue() - ((Number) row.get("exited")).intValue());
        }
        return inside;
    }

    private Gate zoneGate(long sessionId, String zone) {
        return zoneGate(sessionId, zone, "BIDIRECTIONAL");
    }

    private Gate zoneGate(long sessionId, String zone, String direction) {
        String id = "g" + Secrets.randomAlnum(10);
        gates.insert(id, sessionId, zone + " 게이트", zone, direction, gateAuth.hash("t-" + id), null, null);
        return gates.findById(id).orElseThrow();
    }

    /**
     * An exit leaves the place its holder came in through, whichever door - or no door -
     * it was recorded at. Counted by door, staff exits, sweeps and the forgiven exit
     * before a re-entry never left anywhere, and a place only ever filled up.
     */
    @Test void everyExitEmptiesThePlaceItsEntryCameThrough() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        Gate hall = zoneGate(f.sessionId, "메인홀");
        Gate lobby = zoneGate(f.sessionId, "로비");

        f.scan(hall, "IN");
        assertEquals(1, insideByZone(f.sessionId).get("메인홀"));

        // A staff exit carries no gate at all.
        admissions.staffMove(f.ticket.id, "OUT", "퇴장 확인", "staff@example.com");
        assertEquals(0, insideByZone(f.sessionId).get("메인홀"), "게이트 없는 퇴장도 그 장소를 비웁니다");

        // In through the hall, out through the lobby's door.
        f.scan(hall, "IN");
        f.scan(lobby, "OUT");
        assertEquals(0, insideByZone(f.sessionId).get("메인홀"));
        assertEquals(0, insideByZone(f.sessionId).get("로비"));

        // In through the hall, never scanned out, back hours later through the lobby: the
        // forgiven exit is written at the lobby's door but closes the hall's entry.
        f.scan(hall, "IN");
        ledger.backdateInside(f.ticket.id, Timestamp.from(Instant.now().minus(5, ChronoUnit.HOURS)));
        // An entry-only door: at a two-way one, a ticket still inside reads as leaving.
        Gate lobbyEntry = zoneGate(f.sessionId, "로비", "IN");
        assertEquals("ADMITTED", f.scan(lobbyEntry, "IN").get("outcome"));
        assertEquals(0, insideByZone(f.sessionId).get("메인홀"), "짝 없는 퇴장 보정은 들어온 장소에서 빠집니다");
        assertEquals(1, insideByZone(f.sessionId).get("로비"));
    }

    @Test void anAutomaticExitEmptiesThePlaceToo(
            @Autowired com.plink.ticket.service.TicketMaintenance maintenance) {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "AUTO_EXIT");
        Gate hall = zoneGate(f.sessionId, "메인홀");
        f.scan(hall, "IN");
        ledger.backdateInside(f.ticket.id, Timestamp.from(Instant.now().minus(30, ChronoUnit.HOURS)));
        maintenance.closeStalePresence();
        assertEquals(0, insideByZone(f.sessionId).get("메인홀"));
    }

    /**
     * The holder opening a code and a gate reading the old one at the same moment. Opening
     * a code locks the ticket and then closes its open grants; the gate used to lock the
     * grant and then the ticket, so each held what the other waited for and one failed
     * as a deadlock. Now the gate queues on the ticket and reads the outcome.
     */
    @Test void aGateReadAndANewCodeForTheSameTicketDoNotDeadlock() throws Exception {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        String code = TicketCodes.code(presentations.issue(f.ticket, "IN", true), 1);
        org.springframework.transaction.support.TransactionTemplate tx =
            new org.springframework.transaction.support.TransactionTemplate(transactionManager);
        java.util.concurrent.CountDownLatch locked = new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.CountDownLatch proceed = new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.atomic.AtomicReference<Throwable> holderFailed = new java.util.concurrent.atomic.AtomicReference<>();
        // The holder's side, in the order openCode and presentForViewer take.
        Thread holder = new Thread(() -> {
            try {
                tx.executeWithoutResult(status -> {
                    ticketRepository.lockById(f.ticket.id);
                    locked.countDown();
                    try { proceed.await(5, java.util.concurrent.TimeUnit.SECONDS); }
                    catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                    presentations.revokeFor(f.ticket.id);
                });
            } catch (Throwable failed) {
                holderFailed.set(failed);
            }
        });
        holder.start();
        assertTrue(locked.await(5, java.util.concurrent.TimeUnit.SECONDS));

        java.util.concurrent.CompletableFuture<Map<String, Object>> gate = java.util.concurrent.CompletableFuture
            .supplyAsync(() -> admissions.admit(f.entry, code, "QR"));
        Thread.sleep(300);
        assertFalse(gate.isDone(), "게이트는 입장권을 기다립니다");
        proceed.countDown();
        holder.join(10_000);
        assertNull(holderFailed.get(), "새 코드 열기가 교착으로 실패하지 않습니다");

        java.util.concurrent.ExecutionException refused = assertThrows(java.util.concurrent.ExecutionException.class,
            () -> gate.get(10, java.util.concurrent.TimeUnit.SECONDS));
        ResponseStatusException denial = assertInstanceOf(ResponseStatusException.class, refused.getCause());
        assertEquals(org.springframework.http.HttpStatus.FORBIDDEN, denial.getStatusCode(),
            "닫힌 코드는 교착(500)이 아니라 거절로 끝납니다");
        assertTrue(denial.getReason().contains("만료된 코드"), denial.getReason());
    }

    // --- staff corrections ----------------------------------------------------

    @Test void aStaffEntryForSomeoneAlreadyInsideIsRefused() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        assertEquals(Boolean.TRUE, admissions.staffMove(f.ticket.id, "IN", "현장 확인", "staff@example.com")
            .get("inside"));
        ResponseStatusException twice = assertThrows(ResponseStatusException.class,
            () -> admissions.staffMove(f.ticket.id, "IN", "다시", "staff@example.com"));
        assertEquals(org.springframework.http.HttpStatus.CONFLICT, twice.getStatusCode());
        assertTrue(twice.getReason().contains("이미 장내"));
        assertEquals(1, ledger.find(f.ticket.id).orElseThrow().entryCount, "입장 횟수는 한 번만 늘어납니다");

        admissions.staffMove(f.ticket.id, "OUT", "퇴장 확인", "staff@example.com");
        assertTrue(assertThrows(ResponseStatusException.class,
            () -> admissions.staffMove(f.ticket.id, "OUT", "다시", "staff@example.com"))
            .getReason().contains("장내에 있지 않은"));
        assertEquals(2, ledger.recentEvents(f.sessionId, 10).stream()
            .filter(row -> "STAFF".equals(row.get("method"))).count(), "거부된 정정은 원장에 남지 않습니다");
    }

    @Test void staffCannotWalkARevokedTicketIn() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        f.scan(f.entry, "IN");
        tickets.setRevoked(f.ticket.id, true);
        // Taking them out is still allowed: revoking never ejects anyone.
        admissions.staffMove(f.ticket.id, "OUT", "퇴장 안내", "staff@example.com");
        assertTrue(assertThrows(ResponseStatusException.class,
            () -> admissions.staffMove(f.ticket.id, "IN", "입장", "staff@example.com"))
            .getReason().contains("비활성화"));
    }

    /** A gate scan waiting on the same ticket sees the correction, not the state before it. */
    @Test void aStaffCorrectionHoldsTheTicketLikeAScan() throws Exception {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        org.springframework.transaction.support.TransactionTemplate tx =
            new org.springframework.transaction.support.TransactionTemplate(transactionManager);
        java.util.concurrent.CountDownLatch locked = new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.CountDownLatch release = new java.util.concurrent.CountDownLatch(1);
        Thread holder = new Thread(() -> tx.executeWithoutResult(status -> {
            ticketRepository.lockById(f.ticket.id);
            locked.countDown();
            try { release.await(5, java.util.concurrent.TimeUnit.SECONDS); }
            catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        }));
        holder.start();
        assertTrue(locked.await(5, java.util.concurrent.TimeUnit.SECONDS));

        java.util.concurrent.CompletableFuture<Map<String, Object>> staff = java.util.concurrent.CompletableFuture
            .supplyAsync(() -> admissions.staffMove(f.ticket.id, "IN", "현장 확인", "staff@example.com"));
        Thread.sleep(300);
        assertFalse(staff.isDone(), "다른 거래가 입장권을 잡고 있는 동안 정정은 기다립니다");
        release.countDown();
        holder.join();
        assertEquals(Boolean.TRUE, staff.get(5, java.util.concurrent.TimeUnit.SECONDS).get("inside"));
    }

    @Autowired org.springframework.transaction.PlatformTransactionManager transactionManager;

    @Test void aRefusedCodeFromAnotherEventIsNotPinnedOnItsTicket() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        Fixture other = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        Map<String, Object> grant = presentations.issue(other.ticket, "IN", true);
        admissions.recordDenied(f.entry, TicketCodes.code(grant, 1), "QR", "다른 이벤트");

        assertTrue(ledger.recentEvents(other.sessionId, 10).stream()
            .noneMatch(row -> "DENIED".equals(row.get("result"))), "다른 이벤트의 원장에 쓰지 않습니다");
        Map<String, Object> written = ledger.recentEvents(f.sessionId, 1).get(0);
        assertEquals("DENIED", written.get("result"));
        assertNull(written.get("ticket_id"));
    }

    /** The venue's day, not the server's: Seoul turns over at its own midnight. */
    @Test void theDayTurnsAtTheVenuesHour() {
        java.time.ZoneId seoul = java.time.ZoneId.of("Asia/Seoul");
        Instant lateNight = java.time.ZonedDateTime.of(2026, 10, 10, 23, 30, 0, 0, seoul).toInstant();
        Instant pastMidnight = java.time.ZonedDateTime.of(2026, 10, 11, 0, 30, 0, 0, seoul).toInstant();
        Instant dawn = java.time.ZonedDateTime.of(2026, 10, 11, 5, 30, 0, 0, seoul).toInstant();
        assertTrue(com.plink.ticket.service.VenueDay.changed(lateNight, pastMidnight, seoul, 0));
        assertFalse(com.plink.ticket.service.VenueDay.changed(lateNight, pastMidnight, seoul, 5),
            "새벽 5시 기준이면 0시 30분은 아직 전날");
        assertTrue(com.plink.ticket.service.VenueDay.changed(lateNight, dawn, seoul, 5));
    }

    @Test void staleAndForgedCodesAreRefused() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        Map<String, Object> grant = presentations.issue(f.ticket, "IN", true);

        long stale = System.currentTimeMillis() / 1000 - 600;
        assertTrue(assertThrows(ResponseStatusException.class,
            () -> admissions.admit(f.entry, TicketCodes.code(grant, 1, stale, Secrets.randomAlnum(12)), "QR"))
            .getReason().contains("지난 코드"));

        String forged = TicketCodes.code(grant, 2).replaceAll("[A-F0-9]{32}$", "0".repeat(32));
        assertTrue(assertThrows(ResponseStatusException.class,
            () -> admissions.admit(f.entry, forged, "QR"))
            .getReason().contains("서명"));
    }

    @Test void onlyTheSessionsOwnGateAdmits() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        Fixture other = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        assertTrue(f.refuse(other.entry, "IN").getReason().contains("다른 이벤트의 입장권"));
    }

    @Test void unboundTicketsAreRefused() {
        long sessionId = sessions.insert("미등록 이벤트", null,
            Timestamp.from(Instant.now().plus(1, ChronoUnit.HOURS)), null);
        Map<String, Object> issued = tickets.issue(sessionId, "nobody@example.com", "B-2", null);
        Ticket unbound = ticketRepository.findById(((Number) issued.get("ticketId")).longValue()).orElseThrow();
        String id = "g" + Secrets.randomAlnum(10);
        gates.insert(id, sessionId, "IN", "A", "IN", gateAuth.hash("t"), null, null);
        Gate gate = gates.findById(id).orElseThrow();

        Map<String, Object> grant = presentations.issue(unbound, "IN", true);
        assertTrue(assertThrows(ResponseStatusException.class,
            () -> admissions.admit(gate, TicketCodes.code(grant, 1), "QR"))
            .getReason().contains("등록이 완료되지 않은"));
    }

    @Test void refusalsAreRecordedInTheLedger() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        Map<String, Object> grant = presentations.issue(f.ticket, "IN", true);
        String code = TicketCodes.code(grant, 1);
        try {
            admissions.admit(f.exit, code, "QR");
            fail("퇴장 게이트에 입장 코드를 제시하면 거부되어야 합니다");
        } catch (ResponseStatusException expected) {
            admissions.recordDenied(f.exit, code, "QR", expected.getReason());
        }
        List<Map<String, Object>> recent = ledger.recentEvents(f.sessionId, 10);
        assertTrue(recent.stream().anyMatch(row -> "DENIED".equals(row.get("result"))),
            "거부도 원장에 남아야 합니다");
    }

    @Test void occupancyCountsLiveAttendance() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        assertEquals(0, ledger.occupancy(f.sessionId).get("inside"));
        f.scan(f.entry, "IN");
        assertEquals(1, ledger.occupancy(f.sessionId).get("inside"));
        assertEquals(1, ledger.stillInside(f.sessionId).size());
        f.scan(f.exit, "OUT");
        assertEquals(0, ledger.occupancy(f.sessionId).get("inside"));
    }

    @Test void issuingATicketMailsItsPersonalUrl() {
        mailbox.clear();
        long sessionId = sessions.insert("메일 이벤트", null,
            Timestamp.from(Instant.now().plus(1, ChronoUnit.HOURS)), null);
        tickets.issue(sessionId, "Holder@Example.com ", "C-3", null);
        assertTrue(mailbox.lastTicketUrl().isPresent(), "발급 메일에 개인 링크가 있어야 합니다");
        assertEquals("holder@example.com", mailbox.sent.get(mailbox.sent.size() - 1)[0],
            "이메일은 정규화되어 저장·발송됩니다");
    }

    // --- audit 2026-12-10 ------------------------------------------------------

    @Autowired com.plink.ticket.controller.GateController gateController;

    /**
     * A QR code is spent by its first scan, so a second entry code for a ticket already
     * inside was opened afresh - the shape a shared ticket takes. Seconds after the
     * entry, at the same door, it used to be shown as "중복 스캔" and kept out of the
     * refusals; it is a refusal, and the grant it brought is left unspent.
     */
    @Test void aFreshEntryCodeForATicketInsideIsRefusedEvenAtTheSameDoor() {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 60, "LENIENT");
        assertEquals("ADMITTED", f.scan(f.entry, "IN").get("outcome"));

        Map<String, Object> second = presentations.issue(f.ticket, "IN", true);
        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> gateController.scan(f.entry.id, "t-" + f.entry.id, null,
                Map.of("code", TicketCodes.code(second, 1))));
        assertEquals(org.springframework.http.HttpStatus.FORBIDDEN, refused.getStatusCode());
        assertTrue(refused.getReason().contains("이미 장내에 있는"), refused.getReason());

        Map<String, Object> last = ledger.recentEvents(f.sessionId, 1).get(0);
        assertEquals("DENIED", last.get("result"), "중복 스캔이 아니라 거부로 남습니다");
        assertEquals(f.ticket.id, ((Number) last.get("ticket_id")).longValue());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM admission_event WHERE session_id = ? "
            + "AND result = 'DUPLICATE'", Integer.class, f.sessionId));
        assertEquals(1, ledger.repeatedRefusals(f.sessionId, 1).size(), "반복 거부 이상 징후에 잡힙니다");
        assertTrue(ledger.find(f.ticket.id).orElseThrow().inside());
    }

    /**
     * A face read at a two-way door says nothing about which way its owner is going.
     * Someone inside who stays by the camera, or passes it again, is not leaving.
     */
    @Test void aFaceAtATwoWayDoorNeverSignsSomeoneOut() {
        // No cooldown, so nothing but the rule itself stands between a read and an exit.
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        assertEquals("ADMITTED", f.infer(f.both).get("outcome"));

        Map<String, Object> again = f.infer(f.both);
        assertEquals("DUPLICATE", again.get("outcome"), "장내인 사람의 얼굴은 퇴장이 아닙니다");
        assertEquals("IN", again.get("direction"));
        assertEquals(Boolean.TRUE, again.get("inside"));
        assertTrue(ledger.find(f.ticket.id).orElseThrow().inside());
        assertEquals(1, ledger.find(f.ticket.id).orElseThrow().entryCount, "재입장도 소모하지 않습니다");

        // Out is by QR, where the holder says so; then a face brings them back in.
        assertEquals("EXITED", f.scan(f.both, "OUT").get("outcome"));
        assertEquals("ADMITTED", f.infer(f.both).get("outcome"));

        // A missed exit from yesterday is still forgiven by a face, as an arrival.
        ledger.backdateInside(f.ticket.id, Timestamp.from(Instant.now().minus(30, ChronoUnit.HOURS)));
        assertEquals("ADMITTED", f.infer(f.both).get("outcome"));
    }

    /**
     * A gate's id can be used again once the gate is deleted, and the ledger keeps the
     * old gate's rows. Another event's door of the same name must not inherit them.
     */
    @Test void aGateIdUsedAgainByAnotherEventStartsWithAnEmptyRecord() {
        Fixture before = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        String id = "g" + Secrets.randomAlnum(10);
        gates.insert(id, before.sessionId, "정문", "메인홀", "IN", gateAuth.hash("t-" + id), null, null);
        Gate old = gates.findById(id).orElseThrow();
        assertEquals("ADMITTED", before.scan(old, "IN").get("outcome"));
        ResponseStatusException refused = before.refuse(old, "IN");
        admissions.recordDenied(old, null, "QR", refused.getReason());
        gates.delete(id);

        Fixture after = new Fixture("UNLIMITED", 0, 45, 0, "LENIENT");
        gates.insert(id, after.sessionId, "정문", "메인홀", "IN", gateAuth.hash("t-" + id), null, null);
        Map<String, Object> hall = ledger.byZone(after.sessionId).stream()
            .filter(row -> "메인홀".equals(row.get("zone"))).findFirst().orElseThrow();
        assertEquals(0, ((Number) hall.get("admitted")).intValue(), "다른 이벤트의 입장이 섞이지 않습니다");
        assertEquals(0, ((Number) hall.get("denied")).intValue(), "다른 이벤트의 거부도 섞이지 않습니다");

        // The new event's own traffic still counts there.
        Gate reused = gates.findById(id).orElseThrow();
        assertEquals("ADMITTED", after.scan(reused, "IN").get("outcome"));
        assertEquals(1, insideByZone(after.sessionId).get("메인홀"));
    }

    /**
     * The day close takes the ticket before the presence, as a gate does. The other way
     * round, PostgreSQL's share lock for the ledger row's reference to the ticket could
     * meet a scan holding the ticket and waiting for the presence: a deadlock.
     */
    @Test void theDayCloseQueuesBehindAScanOfTheSameTicket(
            @Autowired com.plink.ticket.service.TicketMaintenance maintenance) throws Exception {
        Fixture f = new Fixture("UNLIMITED", 0, 45, 0, "STRICT");
        sessions.updateDayClose(f.sessionId, true, 0);
        f.scan(f.entry, "IN");
        ledger.backdateInside(f.ticket.id, Timestamp.from(Instant.now().minus(30, ChronoUnit.HOURS)));

        org.springframework.transaction.support.TransactionTemplate tx =
            new org.springframework.transaction.support.TransactionTemplate(transactionManager);
        java.util.concurrent.CountDownLatch locked = new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.CountDownLatch release = new java.util.concurrent.CountDownLatch(1);
        Thread scan = new Thread(() -> tx.executeWithoutResult(status -> {
            ticketRepository.lockById(f.ticket.id);
            locked.countDown();
            try { release.await(5, java.util.concurrent.TimeUnit.SECONDS); }
            catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        }));
        scan.start();
        assertTrue(locked.await(5, java.util.concurrent.TimeUnit.SECONDS));

        java.util.concurrent.CompletableFuture<Void> sweep =
            java.util.concurrent.CompletableFuture.runAsync(maintenance::closeYesterday);
        Thread.sleep(300);
        assertFalse(sweep.isDone(), "마감 작업은 입장권 잠금을 먼저 기다립니다");
        assertTrue(ledger.find(f.ticket.id).orElseThrow().inside(), "기다리는 동안 상태를 건드리지 않습니다");
        release.countDown();
        scan.join();
        sweep.get(10, java.util.concurrent.TimeUnit.SECONDS);
        assertFalse(ledger.find(f.ticket.id).orElseThrow().inside());
    }
}
