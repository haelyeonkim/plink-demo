package com.plink.ticket;

import com.plink.ticket.model.Gate;
import com.plink.ticket.model.Ticket;
import com.plink.ticket.repository.EventSessionRepository;
import com.plink.ticket.repository.GateRepository;
import com.plink.ticket.repository.TicketRepository;
import com.plink.ticket.service.GateAuthService;
import com.plink.ticket.service.TextCipher;
import com.plink.ticket.service.Secrets;
import com.plink.ticket.service.TicketService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/** Console operations: handing over the link, re-issuing it, and deleting a session. */
// Isolated from ./.env: the suite must not depend on whichever origin, secret or
// face service a developer happens to have configured locally.
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:consoleoperationstest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.config.import=", "plink.admin.email=", "plink.admin.password=", "plink.auth.base-url=http://localhost:3000"})
@Import(RecordingEmail.class)
class ConsoleOperationsTest {

    @Autowired TicketService tickets;
    @Autowired TicketRepository ticketRepository;
    @Autowired EventSessionRepository sessions;
    @Autowired RecordingEmail.Mailbox mailbox;
    @Autowired GateRepository gates;
    @Autowired com.plink.ticket.repository.HolderRepository holders;
    @Autowired GateAuthService gateAuth;
    @Autowired com.plink.ticket.service.GateSetupService gateSetup;
    @Autowired com.plink.ticket.controller.TicketAdminController adminController;
    @Autowired TextCipher cipher;
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
    @Autowired com.plink.ticket.repository.TicketFieldRepository fields;

    private long newSession() {
        return sessions.insert("콘솔 테스트 " + Secrets.randomAlnum(6), null,
            Timestamp.from(Instant.now().plus(5, ChronoUnit.HOURS)), null, "local:" + ORGANISER);
    }

    private static final long ORGANISER = 4242;

    /** The account the events here belong to: a ticket organiser, not an owner. */
    private static org.springframework.security.core.Authentication organiser() {
        com.plink.account.AdminAccount account = new com.plink.account.AdminAccount();
        account.id = ORGANISER;
        account.email = "organiser@example.com";
        account.passwordHash = "unused";
        account.canTickets = true;
        com.plink.account.AdminPrincipal principal = new com.plink.account.AdminPrincipal(account);
        return org.springframework.security.authentication.UsernamePasswordAuthenticationToken.authenticated(
            principal, null, principal.authorities().stream()
                .map(org.springframework.security.core.authority.SimpleGrantedAuthority::new).toList());
    }

    @SuppressWarnings("unchecked")
    private static java.util.List<Map<String, Object>> rows(Map<String, Object> page) {
        return (java.util.List<Map<String, Object>>) page.get("items");
    }

    private long holderFor(String email) {
        return holders.findByEmail(email).map(h -> h.id)
            .orElseGet(() -> holders.create(email, tickets.userHandleFor(email)));
    }

    private String tokenOf(String url) {
        return url.substring(url.lastIndexOf('/') + 1);
    }

    @Test void issuingHandsTheLinkBackOnce() {
        long sessionId = newSession();
        Map<String, Object> issued = tickets.issue(sessionId, "holder@example.com", "A-1", null, null);
        String url = String.valueOf(issued.get("url"));
        assertTrue(url.contains("/tickets/" + sessionId + "/"), url);
        // The link works, which is the point of returning it.
        assertEquals(issued.get("ticketId"), tickets.resolve(sessionId, tokenOf(url)).ticket.id);
    }

    /**
     * The console can be asked for the link again. Reading it must not be a disguised
     * re-issue: the same URL comes back and it still resolves.
     */
    @Test void theIssuedLinkCanBeReadBackWithoutRotating() {
        long sessionId = newSession();
        Map<String, Object> issued = tickets.issue(sessionId, "holder@example.com", "A-1", null, null);
        long ticketId = ((Number) issued.get("ticketId")).longValue();
        String url = String.valueOf(issued.get("url"));

        Map<String, Object> shown = adminController.ticketLink(ticketId);
        assertEquals(url, shown.get("url"), "보여 준 링크는 발급된 그 링크여야 합니다");
        assertEquals(url, String.valueOf(adminController.ticketLink(ticketId).get("url")),
            "두 번 봐도 같은 링크입니다");
        assertEquals(ticketId, tickets.resolve(sessionId, tokenOf(url)).ticket.id);
        assertEquals(0, ticketRepository.findById(ticketId).orElseThrow().reissueCount);

        // A re-issue moves it on, and the console then shows the new one.
        String next = String.valueOf(tickets.reissueForConsole(ticketId, false).get("url"));
        assertEquals(next, adminController.ticketLink(ticketId).get("url"));
        assertNotEquals(url, next);
    }

    /** Tickets issued before the link was kept have only the hash, and say so. */
    @Test void aTicketFromBeforeTheChangeSaysTheLinkIsGone() {
        long sessionId = newSession();
        long ticketId = ((Number) tickets.issue(sessionId, "holder@example.com", "B-2", null, null)
            .get("ticketId")).longValue();
        jdbc.update("UPDATE ticket SET token_cipher = NULL WHERE id = ?", ticketId);

        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> adminController.ticketLink(ticketId));
        assertEquals(HttpStatus.NOT_FOUND, refused.getStatusCode());
        assertTrue(String.valueOf(refused.getReason()).contains("재발급"));
    }

    @Test void reIssuingRotatesSoTheOldLinkStopsWorking() {
        long sessionId = newSession();
        Map<String, Object> issued = tickets.issue(sessionId, "holder@example.com", "A-1", null, null);
        long ticketId = ((Number) issued.get("ticketId")).longValue();
        String first = tokenOf(String.valueOf(issued.get("url")));

        Map<String, Object> again = tickets.reissueForConsole(ticketId, false);
        String second = tokenOf(String.valueOf(again.get("url")));

        assertNotEquals(first, second);
        assertEquals(ticketId, tickets.resolve(sessionId, second).ticket.id);
        assertThrows(ResponseStatusException.class, () -> tickets.resolve(sessionId, first),
            "이전 링크는 즉시 무효가 되어야 합니다");
    }

    @Test void reIssuingQuietlySendsNothing() {
        long sessionId = newSession();
        Map<String, Object> issued = tickets.issue(sessionId, "holder@example.com", null, null, null);
        mailbox.clear();
        tickets.reissueForConsole(((Number) issued.get("ticketId")).longValue(), false);
        assertTrue(mailbox.sent.isEmpty(), "notify=false면 아무것도 보내지 않습니다");
    }

    @Test void reIssuingWithNotifyMailsTheNewLink() {
        long sessionId = newSession();
        Map<String, Object> issued = tickets.issue(sessionId, "holder@example.com", null, null, null);
        mailbox.clear();
        Map<String, Object> again = tickets.reissueForConsole(((Number) issued.get("ticketId")).longValue(), true);
        assertEquals(String.valueOf(again.get("url")), mailbox.ticketUrlFor("holder@example.com").orElseThrow());
    }

    @Test void aPhoneNumberIsStoredWithoutItsFormatting() {
        long sessionId = newSession();
        Map<String, Object> issued = tickets.issue(sessionId, "holder@example.com", null, null, "010-1234-5678");
        Ticket ticket = ticketRepository.findById(((Number) issued.get("ticketId")).longValue()).orElseThrow();
        assertEquals("01012345678", ticket.phone);
        // No SMS provider is configured in tests, so delivery stays email-only.
        assertEquals("EMAIL", issued.get("deliveredVia"));
    }

    @Test void anImplausiblePhoneNumberIsRefused() {
        long sessionId = newSession();
        assertTrue(assertThrows(ResponseStatusException.class,
            () -> tickets.issue(sessionId, "holder@example.com", null, null, "123"))
            .getReason().contains("휴대폰 번호"));
    }

    @Test void aGateTokenStaysReadableToTheConsoleButNeverInTheClear() {
        long sessionId = newSession();
        String gateId = "g" + Secrets.randomAlnum(8);
        String token = Secrets.randomToken(24);
        gates.insert(gateId, sessionId, "정문", "A", "IN", gateAuth.hash(token), cipher.seal(token), gateAuth.tokenExpiry());

        Gate stored = gates.findById(gateId).orElseThrow();
        assertNotEquals(token, stored.tokenCipher, "평문으로 보관하지 않습니다");
        assertEquals(token, cipher.open(stored.tokenCipher), "콘솔에서는 다시 읽을 수 있어야 합니다");
    }

    @Test void oneGateBelongsToOneTerminal() {
        long sessionId = newSession();
        String gateId = "g" + Secrets.randomAlnum(8);
        String token = Secrets.randomToken(24);
        gates.insert(gateId, sessionId, null, null, "IN", gateAuth.hash(token), cipher.seal(token), gateAuth.tokenExpiry());

        assertEquals(gateId, gateAuth.authenticate(gateId, token, "tablet-1").id);
        // The same tablet keeps working; a second one is turned away.
        assertEquals(gateId, gateAuth.authenticate(gateId, token, "tablet-1").id);
        ResponseStatusException conflict = assertThrows(ResponseStatusException.class,
            () -> gateAuth.authenticate(gateId, token, "tablet-2"));
        assertTrue(conflict.getReason().contains("다른 단말에서 사용 중"), conflict.getReason());

        // Releasing it from the console lets the replacement in, with the token the setup
        // code now hands out.
        gateSetup.release(gateId);
        String handedOut = cipher.open(gates.findById(gateId).orElseThrow().tokenCipher);
        assertEquals(gateId, gateAuth.authenticate(gateId, handedOut, "tablet-2").id);
    }

    /**
     * "단말 연결 해제" promises the tablet stops scanning. Freeing the binding alone let the
     * released tablet - still holding the token - claim the empty gate again on its next
     * request. Released, it is refused; the setup link and code connect a tablet again.
     */
    @Test void aReleasedTabletCannotBindItselfAgain() {
        long sessionId = newSession();
        Map<String, Object> setup = gateSetup.register(sessionId, null, "정문", "A", "IN", "ADMISSION", null);
        String gateId = (String) setup.get("gateId");
        String setupToken = tokenOf((String) setup.get("setupUrl"));
        String token = (String) gateSetup.complete(setupToken, (String) setup.get("setupCode"), "tablet-1")
            .get("gateToken");
        assertEquals(gateId, gateAuth.authenticate(gateId, token, "tablet-1").id);
        Timestamp until = gates.findById(gateId).orElseThrow().tokenExpiresAt;

        adminController.releaseGate(gateId);

        assertNull(gates.findById(gateId).orElseThrow().boundDevice);
        for (String device : new String[] { "tablet-1", "tablet-2", null }) {
            ResponseStatusException refused = assertThrows(ResponseStatusException.class,
                () -> gateAuth.authenticate(gateId, token, device), "해제한 단말의 토큰은 더 이상 통하지 않습니다");
            assertEquals(HttpStatus.UNAUTHORIZED, refused.getStatusCode());
        }
        assertNull(gates.findById(gateId).orElseThrow().boundDevice, "해제한 태블릿이 다시 묶이면 안 됩니다");
        assertEquals(until, gates.findById(gateId).orElseThrow().tokenExpiresAt, "해제는 유효기간을 바꾸지 않습니다");

        // The same tablet - or another - is connected again from the link and code.
        String again = (String) gateSetup.complete(setupToken, (String) setup.get("setupCode"), "tablet-1")
            .get("gateToken");
        assertNotEquals(token, again);
        assertEquals(gateId, gateAuth.authenticate(gateId, again, "tablet-1").id);
        assertEquals("tablet-1", gates.findById(gateId).orElseThrow().boundDevice);
    }

    @Test void rotatingAGateTokenAlsoFreesTheTerminal() {
        long sessionId = newSession();
        String gateId = "g" + Secrets.randomAlnum(8);
        String first = Secrets.randomToken(24);
        gates.insert(gateId, sessionId, null, null, "IN", gateAuth.hash(first), cipher.seal(first), gateAuth.tokenExpiry());
        gateAuth.authenticate(gateId, first, "tablet-1");

        String second = Secrets.randomToken(24);
        gates.rotateToken(gateId, gateAuth.hash(second), cipher.seal(second), gateAuth.tokenExpiry());

        assertThrows(ResponseStatusException.class, () -> gateAuth.authenticate(gateId, first, "tablet-1"),
            "이전 토큰은 더 이상 통하지 않습니다");
        assertEquals(gateId, gateAuth.authenticate(gateId, second, "tablet-2").id);
    }

    /**
     * A terminal's token has an end date, and renewing it moves the date without
     * disturbing the tablet: the token, and the device holding the gate, both stand.
     */
    @Test void aGateTokenExpiresAndTheConsoleCanRenewIt() {
        long sessionId = newSession();
        String gateId = "g" + Secrets.randomAlnum(8);
        String token = Secrets.randomToken(24);
        gates.insert(gateId, sessionId, null, null, "IN", gateAuth.hash(token), cipher.seal(token),
            gateAuth.tokenExpiry());
        gateAuth.authenticate(gateId, token, "tablet-1");

        gates.renewToken(gateId, Timestamp.from(Instant.now().minus(1, ChronoUnit.MINUTES)));
        ResponseStatusException lapsed = assertThrows(ResponseStatusException.class,
            () -> gateAuth.authenticate(gateId, token, "tablet-1"));
        assertEquals(HttpStatus.UNAUTHORIZED, lapsed.getStatusCode());
        assertTrue(String.valueOf(lapsed.getReason()).contains("유효기간"), lapsed.getReason());

        adminController.renewGate(gateId, null);
        assertEquals(gateId, gateAuth.authenticate(gateId, token, "tablet-1").id,
            "갱신은 토큰도 단말 연결도 건드리지 않습니다");
        assertEquals("tablet-1", gates.findById(gateId).orElseThrow().boundDevice);

        // Zero days is a terminal that should not expire at all, and it is reversible.
        assertNull(adminController.renewGate(gateId, 0).get("tokenExpiresAt"));
        assertNull(gates.findById(gateId).orElseThrow().tokenExpiresAt);
        assertEquals(gateId, gateAuth.authenticate(gateId, token, "tablet-1").id);
        assertNotNull(adminController.renewGate(gateId, 7).get("tokenExpiresAt"));
    }

    /** Terminals registered before tokens had an end date keep working until renewed. */
    @Test void agateWithNoEndDateStillWorks() {
        long sessionId = newSession();
        String gateId = "g" + Secrets.randomAlnum(8);
        String token = Secrets.randomToken(24);
        gates.insert(gateId, sessionId, null, null, "IN", gateAuth.hash(token), cipher.seal(token), null);

        assertEquals(gateId, gateAuth.authenticate(gateId, token, "tablet-1").id);
        assertNotNull(adminController.renewGate(gateId, null).get("tokenExpiresAt"));
        assertNotNull(gates.findById(gateId).orElseThrow().tokenExpiresAt);
    }

    @Test void aSeatOutsideTheCatalogueIsRefused() {
        long sessionId = newSession();
        fields.insert(sessionId, "좌석", "SEAT", "A-1\nA-2");
        fields.insert(sessionId, "등급", "TIER", "VIP\nR석");

        assertTrue(assertThrows(ResponseStatusException.class,
            () -> tickets.issue(sessionId, "holder@example.com", "Z-9", null, null))
            .getReason().contains("좌석 목록에 없는 값"));
        assertTrue(assertThrows(ResponseStatusException.class,
            () -> tickets.issue(sessionId, "holder@example.com", "A-1", "없는등급", null))
            .getReason().contains("등급 목록에 없는 값"));
        assertNotNull(tickets.issue(sessionId, "holder@example.com", "A-1", "VIP", null).get("ticketId"));
    }

    /**
     * A field the organiser invented behaves like the two that were built in: its values
     * are offered, anything else is refused, and what was chosen rides on the ticket.
     */
    @Test void anOrganisersOwnFieldIsOfferedAndEnforced() {
        long sessionId = newSession();
        fields.insert(sessionId, "트랙", "CUSTOM", "디자인\n엔지니어링");
        fields.insert(sessionId, "식사", "CUSTOM", null);   // no list: free text

        assertTrue(assertThrows(ResponseStatusException.class,
            () -> adminController.issueTicket(sessionId, Map.of(
                "email", "holder@example.com", "values", Map.of("트랙", "마케팅"))))
            .getReason().contains("트랙 목록에 없는 값"));

        Map<String, Object> issued = adminController.issueTicket(sessionId, Map.of(
            "email", "holder@example.com",
            "values", Map.of("트랙", "디자인", "식사", "채식")));
        long ticketId = ((Number) issued.get("ticketId")).longValue();

        Map<String, Object> row = rows(adminController.listTickets(sessionId, 0, 50, null, "ALL")).stream()
            .filter(r -> ((Number) r.get("ticketId")).longValue() == ticketId).findFirst().orElseThrow();
        assertEquals(Map.of("트랙", "디자인", "식사", "채식"), row.get("attributes"));

        // Removing the field leaves the ticket that was issued with it untouched.
        long trackId = fields.findBySession(sessionId).stream()
            .filter(f -> "트랙".equals(f.label)).findFirst().orElseThrow().id;
        adminController.deleteField(trackId);
        assertEquals(Map.of("트랙", "디자인", "식사", "채식"),
            rows(adminController.listTickets(sessionId, 0, 50, null, "ALL")).stream()
                .filter(r -> ((Number) r.get("ticketId")).longValue() == ticketId)
                .findFirst().orElseThrow().get("attributes"));
    }

    /**
     * 발급 현황 comes a page at a time: searched, narrowed by the label on the rows, and
     * counted without reading the tickets themselves.
     */
    /** A real event masks recipients; one marked as a test shows the testers' addresses. */
    @Test void aTestEventShowsEmailsInFull() {
        long sessionId = newSession();
        tickets.issue(sessionId, "tester01@example.com", "A-1", null, null);
        assertEquals("t***@example.com",
            rows(adminController.listTickets(sessionId, 0, 50, null, "ALL")).get(0).get("issuedToEmail"));
        assertEquals(false, adminController.listSessions(organiser()).stream()
            .filter(row -> ((Number) row.get("id")).longValue() == sessionId).findFirst().orElseThrow()
            .get("testEvent"));

        java.util.Map<String, String> details = new java.util.HashMap<>(Map.of(
            "name", "리허설", "testEvent", "true"));
        assertEquals(true, adminController.updateSession(sessionId, details).get("testEvent"));
        assertEquals("tester01@example.com",
            rows(adminController.listTickets(sessionId, 0, 50, null, "ALL")).get(0).get("issuedToEmail"));

        // Saving the details without the setting leaves it as it was.
        details.remove("testEvent");
        assertEquals(true, adminController.updateSession(sessionId, details).get("testEvent"));
    }

    /** Walking someone in from the console is for rehearsals; a real event's door is the gate. */
    @Test void onlyATestEventAdmitsFromTheConsole() {
        long sessionId = newSession();
        long ticketId = ((Number) tickets.issue(sessionId, "tester02@example.com", "A-1", null, null)
            .get("ticketId")).longValue();
        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> adminController.staffMovement(ticketId, Map.of("direction", "IN", "reason", "테스트"), null));
        assertEquals(HttpStatus.FORBIDDEN, refused.getStatusCode());
        assertEquals(Boolean.FALSE, rows(adminController.listTickets(sessionId, 0, 50, null, "ALL")).get(0).get("inside"));

        sessions.updateTestEvent(sessionId, true);
        assertEquals(true, adminController.staffMovement(ticketId,
            Map.of("direction", "IN", "reason", "테스트"), null).get("inside"));
        assertEquals(Boolean.TRUE, rows(adminController.listTickets(sessionId, 0, 50, null, "ALL")).get(0).get("inside"));
        assertEquals(false, adminController.staffMovement(ticketId,
            Map.of("direction", "OUT", "reason", "테스트"), null).get("inside"));
    }

    @Test void theTicketListComesAPageAtATime() {
        long sessionId = newSession();
        for (int i = 1; i <= 7; i++) tickets.issue(sessionId, "p" + i + "@example.com", "B-" + i, null, null);

        Map<String, Object> first = adminController.listTickets(sessionId, 0, 3, null, "ALL");
        assertEquals(7L, first.get("total"));
        assertEquals(3, rows(first).size());
        assertEquals(1, rows(adminController.listTickets(sessionId, 2, 3, null, "ALL")).size());

        assertEquals(1L, adminController.listTickets(sessionId, 0, 50, "b-5", "ALL").get("total"), "좌석");
        assertEquals(1L, adminController.listTickets(sessionId, 0, 50, "P6@Example", "ALL").get("total"),
            "이메일, 대소문자 무시");
        assertEquals(0L, adminController.listTickets(sessionId, 0, 50, "%", "ALL").get("total"),
            "입력한 %는 와일드카드가 아니라 글자예요");

        long revoked = ((Number) rows(first).get(0).get("ticketId")).longValue();
        ticketRepository.updateStatus(revoked, "REVOKED");
        assertEquals(1L, adminController.listTickets(sessionId, 0, 50, null, "REVOKED").get("total"));
        assertEquals(6L, adminController.listTickets(sessionId, 0, 50, null, "LIVE").get("total"));
        assertEquals(400, assertThrows(ResponseStatusException.class,
            () -> adminController.listTickets(sessionId, 0, 50, null, "nonsense")).getStatusCode().value());

        Map<String, Object> summary = adminController.ticketSummary(sessionId);
        @SuppressWarnings("unchecked")
        Map<String, Object> counts = (Map<String, Object>) summary.get("counts");
        assertEquals(7L, counts.get("all"));
        assertEquals(1L, counts.get("revoked"));
        assertEquals(6L, counts.get("unclaimed"));
        assertEquals(7, ((java.util.Collection<?>) summary.get("seats")).size(), "비활성 좌석도 점유 중");
    }

    /** An organiser should not have to invent a name for the log: a blank ID is made. */
    @Test void aGateWithoutAnIdGetsOne() {
        long sessionId = newSession();
        Map<String, Object> made = adminController.createGate(sessionId,
            Map.of("label", "정문", "zone", "로비", "direction", "IN"));
        String gateId = String.valueOf(made.get("gateId"));
        assertTrue(gateId.matches("g-[a-z0-9]{8}"), gateId);
        assertEquals("IN", gates.findById(gateId).orElseThrow().direction);
        // The setup link lasts the configured window, a day unless an environment says otherwise.
        long hours = java.time.Duration.between(Instant.now(),
            Instant.parse(String.valueOf(made.get("expiresAt")))).toHours();
        assertTrue(hours >= 23 && hours <= 24, "setup window " + hours + "h");
    }

    /** The list of events says how many tickets each has, registered and inside, without opening them. */
    @Test void theEventListCountsItsTickets() {
        long sessionId = newSession();
        long one = ((Number) tickets.issue(sessionId, "one@example.com", null, null, null).get("ticketId")).longValue();
        tickets.issue(sessionId, "two@example.com", null, null, null);
        jdbc.update("UPDATE ticket SET status = 'BOUND', holder_id = ?, holder_email = ? WHERE id = ?",
            holderFor("one@example.com"), "one@example.com", one);
        jdbc.update("UPDATE ticket_presence SET state = 'INSIDE' WHERE ticket_id = ?", one);
        Map<String, Object> row = adminController.listSessions(organiser()).stream()
            .filter(r -> ((Number) r.get("id")).longValue() == sessionId).findFirst().orElseThrow();
        assertEquals(2L, row.get("ticketCount"));
        assertEquals(1L, row.get("boundCount"));
        assertEquals(1L, row.get("insideCount"));
        // An event with no tickets still says so, rather than leaving the counts out.
        long empty = newSession();
        Map<String, Object> none = adminController.listSessions(organiser()).stream()
            .filter(r -> ((Number) r.get("id")).longValue() == empty).findFirst().orElseThrow();
        assertEquals(0L, none.get("insideCount"));
    }

    /** A reminder sends the link the ticket already has: nothing rotates, a revoked ticket is skipped. */
    @Test void resendingSendsTheSameLinkAndSkipsRevokedTickets() {
        long sessionId = newSession();
        Map<String, Object> first = tickets.issue(sessionId, "keep@example.com", null, null, null);
        long keep = ((Number) first.get("ticketId")).longValue();
        long off = ((Number) tickets.issue(sessionId, "off@example.com", null, null, null).get("ticketId")).longValue();
        tickets.setRevoked(off, true);
        mailbox.clear();
        Map<String, Object> result = adminController.resendLinks(sessionId, Map.of("ticketIds", java.util.List.of(keep, off)));
        assertEquals(1, result.get("sent"));
        assertEquals(1, ((java.util.List<?>) result.get("skipped")).size());
        assertEquals(first.get("url"), mailbox.lastTicketUrl().orElseThrow(), "the link is the same one, not a new one");
    }

    /** Switching several off at once leaves the ones already off alone, and only touches this event. */
    @Test void ticketsCanBeSwitchedOffTogether() {
        long sessionId = newSession();
        long a = ((Number) tickets.issue(sessionId, "a@example.com", null, null, null).get("ticketId")).longValue();
        long b = ((Number) tickets.issue(sessionId, "b@example.com", null, null, null).get("ticketId")).longValue();
        long other = ((Number) tickets.issue(newSession(), "c@example.com", null, null, null).get("ticketId")).longValue();
        Map<String, Object> first = adminController.setTicketsStatus(sessionId,
            Map.of("ticketIds", java.util.List.of(a, b, other), "revoked", true));
        assertEquals(2, first.get("changed"));
        assertEquals(1, first.get("skipped"));
        Map<String, Object> again = adminController.setTicketsStatus(sessionId,
            Map.of("ticketIds", java.util.List.of(a, b), "revoked", true));
        assertEquals(0, again.get("changed"));
    }

    /** A list about to be uploaded is told which addresses already hold a ticket, case aside. */
    @Test void anUploadIsToldWhichAddressesAreTaken() {
        long sessionId = newSession();
        tickets.issue(sessionId, "taken@example.com", null, null, null);
        Map<String, Object> result = adminController.checkEmails(sessionId,
            Map.of("emails", java.util.List.of("Taken@Example.com", "free@example.com")));
        assertEquals(java.util.List.of("taken@example.com"), result.get("issued"));
    }

    /** A ticket's detail lists its own movements, named the same way whatever the database. */
    @Test void aTicketsHistoryListsItsMovements() {
        long sessionId = newSession();
        long id = ((Number) tickets.issue(sessionId, "moves@example.com", null, null, null).get("ticketId")).longValue();
        jdbc.update("INSERT INTO admission_event (ticket_id, session_id, direction, gate_id, method, result, occurred_at) "
            + "VALUES (?, ?, 'IN', NULL, 'QR', 'ADMITTED', CURRENT_TIMESTAMP)", id, sessionId);
        Map<String, Object> history = adminController.ticketHistory(id);
        java.util.List<?> moves = (java.util.List<?>) history.get("movements");
        assertEquals(1, moves.size());
        assertEquals("ADMITTED", ((Map<?, ?>) moves.get(0)).get("result"));
    }

    @Test void oneSeatCannotBeIssuedTwice() {
        long sessionId = newSession();
        fields.insert(sessionId, "좌석", "SEAT", "A-1");
        tickets.issue(sessionId, "first@example.com", "A-1", null, null);

        ResponseStatusException taken = assertThrows(ResponseStatusException.class,
            () -> tickets.issue(sessionId, "second@example.com", "A-1", null, null));
        assertTrue(taken.getReason().contains("이미 발급되었어요"), taken.getReason());
    }

    @Test void aSessionWithoutACatalogueTakesAnySeat() {
        long sessionId = newSession();
        assertNotNull(tickets.issue(sessionId, "holder@example.com", "무대 옆 보조석", "초대", null)
            .get("ticketId"));
    }

    @Test void aRevokedTicketStopsOpeningAndStopsAdmitting() {
        long sessionId = newSession();
        Map<String, Object> issued = tickets.issue(sessionId, "holder@example.com", "A-1", null, null);
        long ticketId = ((Number) issued.get("ticketId")).longValue();
        String token = tokenOf(String.valueOf(issued.get("url")));
        assertEquals(ticketId, tickets.resolve(sessionId, token).ticket.id);

        assertEquals("REVOKED", tickets.setRevoked(ticketId, true).get("status"));
        assertEquals(HttpStatus.GONE, assertThrows(ResponseStatusException.class,
            () -> tickets.resolve(sessionId, token)).getStatusCode(),
            "비활성화된 입장권의 링크는 열리지 않아야 합니다");

        // Turning it back on restores the state it had, and the same link works again.
        assertEquals("ISSUED", tickets.setRevoked(ticketId, false).get("status"));
        assertEquals(ticketId, tickets.resolve(sessionId, token).ticket.id);
    }

    @Test void reEnablingRestoresABoundTicketToBound() {
        long sessionId = newSession();
        Map<String, Object> issued = tickets.issue(sessionId, "holder@example.com", "B-1", null, null);
        long ticketId = ((Number) issued.get("ticketId")).longValue();
        ticketRepository.bind(ticketId, holderFor("holder@example.com"), "holder@example.com");

        tickets.setRevoked(ticketId, true);
        assertEquals("BOUND", tickets.setRevoked(ticketId, false).get("status"));
    }

    @Test void onlyARevokedTicketCanBeReEnabled() {
        long sessionId = newSession();
        Map<String, Object> issued = tickets.issue(sessionId, "holder@example.com", "C-1", null, null);
        long ticketId = ((Number) issued.get("ticketId")).longValue();
        assertTrue(assertThrows(ResponseStatusException.class,
            () -> tickets.setRevoked(ticketId, false)).getReason().contains("비활성화된 입장권이 아니"));
    }

    @Test void aBulkIssueReportsEachRowOnItsOwn() {
        long sessionId = newSession();
        fields.insert(sessionId, "좌석", "SEAT", "A-1\nA-2");
        Map<String, Object> result = adminController.issueTickets(sessionId, Map.of(
            "notify", false,
            "rows", java.util.List.of(
                Map.of("email", "first@example.com", "seat", "A-1"),
                Map.of("email", "second@example.com", "seat", "A-1"),   // seat already gone
                Map.of("email", "not-an-address", "seat", "A-2"),
                Map.of("email", "third@example.com", "seat", "A-2"))));

        assertEquals(2, result.get("issued"));
        assertEquals(2, result.get("failed"));
        @SuppressWarnings("unchecked")
        java.util.List<Map<String, Object>> rows =
            (java.util.List<Map<String, Object>>) result.get("results");
        assertEquals(Boolean.TRUE, rows.get(0).get("ok"));
        assertTrue(String.valueOf(rows.get(1).get("error")).contains("A-1"), "좌석 중복 사유가 보여야 합니다");
        assertEquals(Boolean.FALSE, rows.get(2).get("ok"));
        assertEquals(Boolean.TRUE, rows.get(3).get("ok"), "앞 행이 실패해도 뒷 행은 발급됩니다");
    }

    @Test void aQuietBulkIssueSendsNothing() {
        long sessionId = newSession();
        mailbox.clear();
        adminController.issueTickets(sessionId, Map.of("notify", false,
            "rows", java.util.List.of(Map.of("email", "quiet@example.com"))));
        assertTrue(mailbox.sent.isEmpty(), "보내지 않기로 했으면 메일이 나가면 안 됩니다");

        adminController.issueTickets(sessionId, Map.of("notify", true,
            "rows", java.util.List.of(Map.of("email", "loud@example.com"))));
        assertEquals(1, mailbox.sent.size());
    }

    @Test void aSingleIssueSendsUnlessToldNotTo() {
        long sessionId = newSession();
        mailbox.clear();
        Map<String, Object> quiet = adminController.issueTicket(sessionId,
            Map.of("email", "desk@example.com", "notify", false));
        assertTrue(mailbox.sent.isEmpty(), "보내지 않기로 했으면 메일이 나가면 안 됩니다");
        assertEquals("LINK", quiet.get("deliveredVia"));
        assertTrue(String.valueOf(quiet.get("url")).contains("/tickets/"), "링크는 그대로 돌려줘야 합니다");

        adminController.issueTicket(sessionId, Map.of("email", "usual@example.com"));
        assertEquals(1, mailbox.sent.size(), "notify를 빼면 예전처럼 보냅니다");
    }

    @Test void aListIssuedQuietlyIsMailedLaterAsTheTicketArriving() {
        long sessionId = newSession();
        mailbox.clear();
        Map<String, Object> done = adminController.issueTickets(sessionId, Map.of("notify", false,
            "rows", java.util.List.of(Map.of("email", "list1@example.com"), Map.of("email", "list2@example.com"))));
        assertTrue(mailbox.sent.isEmpty(), "명단 발급은 메일 없이 끝나야 합니다");
        java.util.List<Long> ids = new java.util.ArrayList<>();
        for (Object row : (java.util.List<?>) done.get("results")) {
            ids.add(((Number) ((Map<?, ?>) row).get("ticketId")).longValue());
        }
        assertEquals(2, ids.size());

        Map<String, Object> sent = adminController.resendLinks(sessionId, Map.of("ticketIds", ids, "first", true));
        assertEquals(2, sent.get("sent"));
        assertEquals(2, mailbox.sent.size());
        assertTrue(mailbox.sent.get(0)[1].endsWith("입장권이 발급되었어요"), mailbox.sent.get(0)[1]);
    }

    /**
     * One address, one ticket. Two links to the same inbox cannot both be used - the
     * second device to register wins and the other link is dead mail - so the console
     * refuses instead of quietly creating the confusion.
     */
    @Test void asecondTicketForTheSameAddressIsRefused() {
        long sessionId = newSession();
        tickets.issue(sessionId, "twice@example.com", "A-1", null, null);

        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> tickets.issue(sessionId, "TWICE@example.com", "A-2", null, null));
        assertEquals(HttpStatus.CONFLICT, refused.getStatusCode());
        assertEquals(1, ticketRepository.findBySession(sessionId).size());

        // Another event is another question entirely.
        assertNotNull(tickets.issue(newSession(), "twice@example.com", "A-1", null, null));
    }

    /** Revoking a ticket is how the address is freed for a replacement. */
    /**
     * Revoke one, issue another to the same address, switch the first back on: that would
     * be two live tickets for one address, so the switch is refused and the first stays off.
     */
    @Test void reEnablingIsRefusedWhileAnotherTicketHoldsTheAddress() {
        long sessionId = newSession();
        long first = ((Number) tickets.issue(sessionId, "twice@example.com", null, null, null)
            .get("ticketId")).longValue();
        tickets.setRevoked(first, true);
        long second = ((Number) tickets.issue(sessionId, "Twice@Example.com", null, null, null)
            .get("ticketId")).longValue();

        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> tickets.setRevoked(first, false));
        assertEquals(HttpStatus.CONFLICT, refused.getStatusCode());
        assertTrue(refused.getReason().contains("twice@example.com"), refused.getReason());
        assertTrue(ticketRepository.findById(first).orElseThrow().revoked());

        // The bulk switch refuses the same, and changes nothing.
        refused = assertThrows(ResponseStatusException.class, () -> adminController.setTicketsStatus(sessionId,
            Map.of("ticketIds", java.util.List.of(first), "revoked", false)));
        assertEquals(HttpStatus.CONFLICT, refused.getStatusCode());
        assertTrue(ticketRepository.findById(first).orElseThrow().revoked());

        // Once the other is off, the first may come back.
        tickets.setRevoked(second, true);
        assertEquals("ISSUED", tickets.setRevoked(first, false).get("status"));
    }

    /** Two revoked tickets of one address chosen together cannot both come back; neither does. */
    @Test void reEnablingTogetherRefusesTwoForOneAddressAndChangesNothing() {
        long sessionId = newSession();
        long first = ((Number) tickets.issue(sessionId, "pair@example.com", null, null, null)
            .get("ticketId")).longValue();
        tickets.setRevoked(first, true);
        long second = ((Number) tickets.issue(sessionId, "pair@example.com", null, null, null)
            .get("ticketId")).longValue();
        tickets.setRevoked(second, true);
        long fine = ((Number) tickets.issue(sessionId, "fine@example.com", null, null, null)
            .get("ticketId")).longValue();
        tickets.setRevoked(fine, true);

        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> adminController.setTicketsStatus(sessionId,
                Map.of("ticketIds", java.util.List.of(first, second, fine), "revoked", false)));
        assertEquals(HttpStatus.CONFLICT, refused.getStatusCode());
        assertTrue(refused.getReason().contains("pair@example.com"), refused.getReason());
        assertFalse(refused.getReason().contains("fine@example.com"), refused.getReason());
        for (long id : new long[] { first, second, fine }) {
            assertTrue(ticketRepository.findById(id).orElseThrow().revoked(), "all or nothing");
        }

        Map<String, Object> restored = adminController.setTicketsStatus(sessionId,
            Map.of("ticketIds", java.util.List.of(first, fine), "revoked", false));
        assertEquals(2, restored.get("changed"));
        assertFalse(ticketRepository.findById(first).orElseThrow().revoked());
    }

    /**
     * Renaming a field carries every ticket's value with it, so the list still shows it
     * and a coupon matched by the field still finds those tickets. A name over 40
     * characters is refused as when adding one.
     */
    @Test void renamingAFieldCarriesTheTicketsValues() {
        long sessionId = newSession();
        fields.insert(sessionId, "트랙", "CUSTOM", "디자인\n엔지니어링");
        fields.insert(sessionId, "식사", "CUSTOM", null);
        long ticketId = ((Number) adminController.issueTicket(sessionId, Map.of(
            "email", "renamed@example.com", "values", Map.of("트랙", "디자인", "식사", "채식")))
            .get("ticketId")).longValue();
        long untouched = ((Number) adminController.issueTicket(sessionId, Map.of(
            "email", "plain@example.com")).get("ticketId")).longValue();
        long trackId = fields.findBySession(sessionId).stream()
            .filter(f -> "트랙".equals(f.label)).findFirst().orElseThrow().id;

        ResponseStatusException tooLong = assertThrows(ResponseStatusException.class,
            () -> adminController.updateField(trackId, Map.of("label", "가".repeat(41))));
        assertEquals(HttpStatus.BAD_REQUEST, tooLong.getStatusCode());
        assertEquals("트랙", fields.findById(trackId).orElseThrow().label);

        adminController.updateField(trackId, Map.of("label", "세션"));
        Map<String, Object> row = rows(adminController.listTickets(sessionId, 0, 50, null, "ALL")).stream()
            .filter(r -> ((Number) r.get("ticketId")).longValue() == ticketId).findFirst().orElseThrow();
        assertEquals(Map.of("세션", "디자인", "식사", "채식"), row.get("attributes"));
        assertNull(ticketRepository.findById(untouched).orElseThrow().attributes);

        // A coupon for "everybody whose 세션 is 디자인" finds the ticket under the new name:
        // it gets as far as the offer (which does not exist here) instead of finding nobody.
        ResponseStatusException none = assertThrows(ResponseStatusException.class,
            () -> adminController.issueCoupons(sessionId, Map.of("offerId", -1L,
                "match", Map.of("field", "세션", "value", "엔지니어링"))));
        assertTrue(none.getReason().contains("인 입장권이 없어요"), none.getReason());
        ResponseStatusException found = assertThrows(ResponseStatusException.class,
            () -> adminController.issueCoupons(sessionId, Map.of("offerId", -1L,
                "match", Map.of("field", "세션", "value", "디자인"))));
        assertFalse(found.getReason().contains("인 입장권이 없어요"), found.getReason());
    }

    @Test void arevokedTicketNoLongerHoldsTheAddress() {
        long sessionId = newSession();
        long first = ((Number) tickets.issue(sessionId, "again@example.com", "A-1", null, null)
            .get("ticketId")).longValue();
        tickets.setRevoked(first, true);

        Map<String, Object> second = tickets.issue(sessionId, "again@example.com", "A-2", null, null);
        assertNotEquals(first, ((Number) second.get("ticketId")).longValue());
    }

    /**
     * Deleting is for a ticket issued by mistake. It frees the address, and because the
     * ledger hangs off the ticket, one that has already been through a gate is refused
     * until the operator says they mean that too.
     */
    @Test void aticketCanBeDeletedAndTheAddressReused() {
        long sessionId = newSession();
        long ticketId = ((Number) tickets.issue(sessionId, "oops@example.com", "A-1", null, null)
            .get("ticketId")).longValue();

        Map<String, Object> gone = tickets.delete(ticketId, false);
        assertEquals(true, gone.get("deleted"));
        assertTrue(ticketRepository.findById(ticketId).isEmpty());
        assertTrue(jdbc.queryForList("SELECT 1 FROM ticket_presence WHERE ticket_id = ?", ticketId).isEmpty(),
            "입장권에 매달린 기록도 함께 사라집니다");

        // The address is free again, which is the reason to delete rather than revoke.
        assertNotNull(tickets.issue(sessionId, "oops@example.com", "A-1", null, null));
    }

    @Test void deletingATicketThatHasEnteredNeedsSayingSo() {
        long sessionId = newSession();
        long ticketId = ((Number) tickets.issue(sessionId, "inside@example.com", "A-9", null, null)
            .get("ticketId")).longValue();
        jdbc.update("INSERT INTO admission_event (ticket_id, session_id, direction, method, result) "
            + "VALUES (?, ?, 'IN', 'QR', 'ADMITTED')", ticketId, sessionId);

        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> tickets.delete(ticketId, false));
        assertEquals(HttpStatus.CONFLICT, refused.getStatusCode());
        assertTrue(ticketRepository.findById(ticketId).isPresent(), "거부됐으면 남아 있어야 합니다");

        assertEquals(1, ((Number) tickets.delete(ticketId, true).get("movements")).intValue());
        assertTrue(ticketRepository.findById(ticketId).isEmpty());
    }

    @Test void deletingASessionTakesItsTicketsWithIt() {
        long sessionId = newSession();
        Map<String, Object> issued = tickets.issue(sessionId, "holder@example.com", "A-1", null, null);
        long ticketId = ((Number) issued.get("ticketId")).longValue();

        assertEquals(1, sessions.delete(sessionId));
        assertTrue(ticketRepository.findById(ticketId).isEmpty(), "입장권도 함께 지워집니다");
        assertTrue(sessions.findById(sessionId).isEmpty());
    }

    /** Two issues to one address at once: the check and the insert are one step now. */
    @Test void racingIssuesToOneAddressMakeOneTicket() throws Exception {
        long sessionId = newSession();
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(4);
        try {
            java.util.List<java.util.concurrent.Future<Boolean>> tries = new java.util.ArrayList<>();
            for (int i = 0; i < 4; i++) {
                String seat = "R-" + i;
                tries.add(pool.submit(() -> {
                    try {
                        tickets.issue(sessionId, "race@example.com", seat, null, null);
                        return true;
                    } catch (ResponseStatusException refused) {
                        return false;
                    }
                }));
            }
            int issued = 0;
            for (var attempt : tries) if (attempt.get(10, java.util.concurrent.TimeUnit.SECONDS)) issued++;
            assertEquals(1, issued);
        } finally {
            pool.shutdownNow();
        }
        assertEquals(1, ticketRepository.findLiveBySessionAndEmail(sessionId, "race@example.com").size());
    }

    // --- gate setup and terminal binding ---------------------------------------

    @Autowired com.plink.ticket.controller.GateController gateController;

    private String setupToken(Map<String, Object> opened) {
        String url = String.valueOf(opened.get("setupUrl"));
        return url.substring(url.lastIndexOf('/') + 1);
    }

    /**
     * Five wrong codes lock the link. The count used to roll back with the refusal it
     * belonged to, which left a 6-digit code open to guessing for as long as one liked.
     */
    @Test void fiveWrongSetupCodesLockTheLink() {
        long sessionId = newSession();
        String gateId = "g" + Secrets.randomAlnum(8);
        String token = Secrets.randomToken(24);
        gates.insert(gateId, sessionId, "정문", "A", "IN", gateAuth.hash(token), cipher.seal(token), gateAuth.tokenExpiry());
        Map<String, Object> opened = gateSetup.open(gateId);
        String link = setupToken(opened);
        String right = String.valueOf(opened.get("setupCode"));
        String wrong = right.equals("000000") ? "111111" : "000000";

        for (int i = 0; i < 5; i++) {
            ResponseStatusException refused = assertThrows(ResponseStatusException.class,
                () -> gateSetup.complete(link, wrong, "tablet-1"));
            assertEquals(HttpStatus.FORBIDDEN, refused.getStatusCode());
        }
        assertEquals(5, gates.findById(gateId).orElseThrow().setupAttempts, "틀린 시도는 모두 남습니다");
        ResponseStatusException locked = assertThrows(ResponseStatusException.class,
            () -> gateSetup.complete(link, right, "tablet-1"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, locked.getStatusCode(), "맞는 번호여도 잠긴 뒤에는 통하지 않습니다");

        // A fresh link starts over, and a right code does not wear it down.
        Map<String, Object> again = gateSetup.open(gateId);
        assertEquals(token, gateSetup.complete(setupToken(again), String.valueOf(again.get("setupCode")), "tablet-1")
            .get("gateToken"));
        assertEquals(0, gates.findById(gateId).orElseThrow().setupAttempts);
    }

    @Test void aBoundGateRefusesARequestThatDoesNotNameItsDevice() {
        long sessionId = newSession();
        String gateId = "g" + Secrets.randomAlnum(8);
        String token = Secrets.randomToken(24);
        gates.insert(gateId, sessionId, null, null, "IN", gateAuth.hash(token), cipher.seal(token), gateAuth.tokenExpiry());
        // Not yet held by anyone: the header is not demanded of a gate nobody has claimed.
        assertEquals(gateId, gateAuth.authenticate(gateId, token, null).id);

        gateAuth.authenticate(gateId, token, "tablet-1");
        ResponseStatusException anonymous = assertThrows(ResponseStatusException.class,
            () -> gateAuth.authenticate(gateId, token, null));
        assertEquals(HttpStatus.UNAUTHORIZED, anonymous.getStatusCode());

        // The offline queue is held to the same device as every other terminal route.
        Map<String, Object> empty = Map.of("events", java.util.List.of());
        assertThrows(ResponseStatusException.class, () -> gateController.sync(gateId, token, null, empty));
        assertThrows(ResponseStatusException.class, () -> gateController.sync(gateId, token, "tablet-2", empty));
        assertEquals(0, gateController.sync(gateId, token, "tablet-1", empty).get("received"));
    }

    // --- email codes ----------------------------------------------------------------

    @Autowired com.plink.ticket.service.EmailOtpService otp;

    @Test void anEmailCodeAllowsFiveTriesInAll() throws Exception {
        String email = "otp-" + Secrets.randomAlnum(6).toLowerCase(java.util.Locale.ROOT) + "@example.com";
        otp.issue(email, "TEST", "인증번호", "테스트");
        String right = mailbox.lastCode().orElseThrow();
        String wrong = right.equals("000000") ? "111111" : "000000";

        // Fired together, the guesses still cannot outnumber the allowance.
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(8);
        java.util.List<java.util.concurrent.Future<HttpStatus>> tries = new java.util.ArrayList<>();
        for (int i = 0; i < 8; i++) {
            tries.add(pool.submit(() -> {
                try {
                    otp.verify(email, "TEST", wrong);
                    return HttpStatus.OK;
                } catch (ResponseStatusException refused) {
                    return HttpStatus.valueOf(refused.getStatusCode().value());
                }
            }));
        }
        long compared = 0;
        for (var attempt : tries) {
            if (attempt.get(10, java.util.concurrent.TimeUnit.SECONDS) == HttpStatus.BAD_REQUEST) compared++;
        }
        pool.shutdownNow();
        assertEquals(5, compared, "다섯 번까지만 비교합니다");
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, assertThrows(ResponseStatusException.class,
            () -> otp.verify(email, "TEST", right)).getStatusCode());
    }

    @Test void anEmailCodeIsUsedOnce() {
        String email = "once-" + Secrets.randomAlnum(6).toLowerCase(java.util.Locale.ROOT) + "@example.com";
        otp.issue(email, "TEST", "인증번호", "테스트");
        String right = mailbox.lastCode().orElseThrow();
        otp.verify(email, "TEST", right);
        assertThrows(ResponseStatusException.class, () -> otp.verify(email, "TEST", right));
    }

    /** Moves every code sent to this address back past the resend interval. */
    private void resendLater(String email) {
        jdbc.update("UPDATE email_otp SET created_at = ? WHERE email = ?",
            java.sql.Timestamp.from(java.time.Instant.now().minus(java.time.Duration.ofMinutes(2))), email);
    }

    private HttpStatus guess(String email, String code) {
        try {
            otp.verify(email, "TEST", code);
            return HttpStatus.OK;
        } catch (ResponseStatusException refused) {
            return HttpStatus.valueOf(refused.getStatusCode().value());
        }
    }

    /**
     * A new code every minute must not start the guessing over: across the codes sent in
     * a day the tries are capped, and once they are spent no further code is sent.
     */
    @Test void freshCodesDoNotStartTheGuessingOver() {
        String email = "resend-" + Secrets.randomAlnum(6).toLowerCase(java.util.Locale.ROOT) + "@example.com";
        int perCode = 5;
        for (int round = 0; round < 20 / perCode; round++) {
            otp.issue(email, "TEST", "인증번호", "테스트");
            String right = mailbox.lastCode().orElseThrow();
            String wrong = right.equals("000000") ? "111111" : "000000";
            for (int i = 0; i < perCode; i++) assertEquals(HttpStatus.BAD_REQUEST, guess(email, wrong));
            assertEquals(HttpStatus.TOO_MANY_REQUESTS, guess(email, wrong));
            resendLater(email);
        }
        int sent = mailbox.sent.size();
        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> otp.issue(email, "TEST", "인증번호", "테스트"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, refused.getStatusCode());
        assertEquals(sent, mailbox.sent.size(), "더 이상 인증번호를 보내지 않습니다");
        // Another purpose for the same address keeps its own count.
        otp.issue(email, "OTHER", "인증번호", "테스트");
    }

    /** Asking again a few times and mistyping now and then still ends in a proven mailbox. */
    @Test void aFewResendsAndTyposStillVerify() {
        String email = "typo-" + Secrets.randomAlnum(6).toLowerCase(java.util.Locale.ROOT) + "@example.com";
        for (int round = 0; round < 3; round++) {
            otp.issue(email, "TEST", "인증번호", "테스트");
            String right = mailbox.lastCode().orElseThrow();
            assertEquals(HttpStatus.BAD_REQUEST, guess(email, right.equals("000000") ? "111111" : "000000"));
            assertEquals(HttpStatus.BAD_REQUEST, guess(email, right.equals("222222") ? "333333" : "222222"));
            resendLater(email);
        }
        otp.issue(email, "TEST", "인증번호", "테스트");
        assertEquals(HttpStatus.OK, guess(email, mailbox.lastCode().orElseThrow()));
    }

    // --- event policy ---------------------------------------------------------------

    /** A save with one bad value saves nothing, not the fields that came before it. */
    @Test void aPolicySaveWithABadValueChangesNothing() {
        long sessionId = newSession();
        com.plink.ticket.model.EventSession before = tickets.requireSession(sessionId);

        Map<String, Object> body = new java.util.LinkedHashMap<>();
        body.put("crowdBusyPercent", 90);
        body.put("crowdSteadyPercent", 40);
        body.put("seats", "A-1\nA-2");
        body.put("dayCloseHour", 4);
        body.put("reentryMode", "LIMITED");
        body.put("reentryMax", -1);
        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> adminController.updatePolicy(sessionId, body));
        assertEquals(HttpStatus.BAD_REQUEST, refused.getStatusCode());

        com.plink.ticket.model.EventSession after = tickets.requireSession(sessionId);
        assertEquals(before.crowdBusyPercent, after.crowdBusyPercent);
        assertEquals(before.dayCloseHour, after.dayCloseHour);
        assertEquals(before.reentryMode, after.reentryMode);
        assertTrue(fields.findBySession(sessionId).isEmpty(), "좌석 목록도 저장되지 않습니다");

        body.put("reentryMax", 2);
        adminController.updatePolicy(sessionId, body);
        com.plink.ticket.model.EventSession saved = tickets.requireSession(sessionId);
        assertEquals(2, saved.reentryMax);
        assertEquals("LIMITED", saved.reentryMode);
        assertEquals(4, saved.dayCloseHour);
    }

    @Test void negativePolicyNumbersAreRefused() {
        long sessionId = newSession();
        for (String key : java.util.List.of("reentryGraceMinutes", "reentryCooldownSeconds",
                "faceRetentionDays", "geoRadiusMeters")) {
            ResponseStatusException refused = assertThrows(ResponseStatusException.class,
                () -> adminController.updatePolicy(sessionId, Map.of(key, -1)), key);
            assertEquals(HttpStatus.BAD_REQUEST, refused.getStatusCode(), key);
        }
    }
}
