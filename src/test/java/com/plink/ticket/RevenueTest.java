package com.plink.ticket;

import com.plink.ticket.controller.RevenueController;
import com.plink.ticket.controller.TicketAdminController;
import com.plink.ticket.model.Gate;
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
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/** Entry prices recorded on tickets, and the revenue report that adds them up against the gate. */
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:revenuetest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.config.import=", "plink.admin.email=", "plink.admin.password=", "plink.auth.base-url=http://localhost:3000"})
@Import(RecordingEmail.class)
class RevenueTest {
    @Autowired TicketService tickets;
    @Autowired TicketRepository ticketRepository;
    @Autowired EventSessionRepository sessions;
    @Autowired HolderRepository holders;
    @Autowired GateRepository gates;
    @Autowired GateAuthService gateAuth;
    @Autowired PresentationService presentations;
    @Autowired AdmissionService admissions;
    @Autowired TicketAdminController admin;
    @Autowired RevenueController revenue;

    private long newSession() {
        return sessions.insert("매출 테스트 " + Secrets.randomAlnum(6), "홀",
            Timestamp.from(Instant.now().plus(2, ChronoUnit.HOURS)),
            Timestamp.from(Instant.now().minus(1, ChronoUnit.HOURS)));
    }

    private long issue(long sessionId, String email, String tier, Object price) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("email", email);
        if (tier != null) body.put("tier", tier);
        if (price != null) body.put("price", price);
        body.put("notify", false);
        return ((Number) admin.issueTicket(sessionId, body).get("ticketId")).longValue();
    }

    private void admit(long sessionId, long ticketId) {
        String email = ticketRepository.findById(ticketId).orElseThrow().issuedToEmail;
        long holder = holders.findByEmail(email).map(h -> h.id)
            .orElseGet(() -> holders.create(email, tickets.userHandleFor(email)));
        ticketRepository.bind(ticketId, holder, email);
        String id = "g" + Secrets.randomAlnum(10);
        gates.insert(id, sessionId, "입구", "A", "IN", gateAuth.hash("t-" + id), null, null);
        Gate gate = gates.findById(id).orElseThrow();
        Map<String, Object> grant = presentations.issue(ticketRepository.findById(ticketId).orElseThrow(), "IN", true);
        assertEquals("ADMITTED", admissions.admit(gate, TicketCodes.code(grant, 1), "QR").get("outcome"));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> totals(Map<String, Object> report) {
        return (Map<String, Object>) report.get("totals");
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> tier(Map<String, Object> report, String name) {
        return ((List<Map<String, Object>>) report.get("tiers")).stream()
            .filter(row -> java.util.Objects.equals(name, row.get("tier"))).findFirst().orElseThrow();
    }

    @Test void ticketsTakeTheirTiersPriceAndTheReportCountsWhoCame() {
        long sessionId = newSession();
        revenue.savePrices(sessionId, Map.of("base", "15,000원", "tiers", Map.of("VIP", 50000, "초대", "0")));

        long vip = issue(sessionId, "vip@example.com", "VIP", null);
        long general = issue(sessionId, "general@example.com", "일반", null);
        long student = issue(sessionId, "student@example.com", "일반", "10000");
        long comp = issue(sessionId, "comp@example.com", "초대", null);
        long revoked = issue(sessionId, "gone@example.com", "VIP", null);
        admin.setTicketsStatus(sessionId, Map.of("ticketIds", List.of(revoked), "revoked", true));

        assertEquals(50000L, ticketRepository.findById(vip).orElseThrow().priceAmount, "등급 가격");
        assertEquals(15000L, ticketRepository.findById(general).orElseThrow().priceAmount, "가격이 없는 등급은 기본 입장료");
        assertEquals(10000L, ticketRepository.findById(student).orElseThrow().priceAmount, "발급할 때 적은 금액이 우선");
        assertEquals(0L, ticketRepository.findById(comp).orElseThrow().priceAmount, "0원은 무료");

        admit(sessionId, vip);
        admit(sessionId, student);

        Map<String, Object> report = revenue.report(sessionId);
        Map<String, Object> totals = totals(report);
        assertEquals(4L, totals.get("tickets"), "무효 입장권은 매출에서 빠집니다");
        assertEquals(75000L, totals.get("revenue"));
        assertEquals(2L, totals.get("admitted"));
        assertEquals(60000L, totals.get("admittedRevenue"));
        assertEquals(2L, totals.get("noShow"));
        assertEquals(15000L, totals.get("noShowRevenue"));
        assertEquals(1L, totals.get("free"));
        assertEquals(3L, totals.get("paid"));
        assertEquals(25000L, totals.get("averagePaid"));
        assertEquals(1L, totals.get("revoked"));
        assertEquals(50000L, totals.get("revokedAmount"));

        Map<String, Object> general_ = tier(report, "일반");
        assertEquals(2L, general_.get("tickets"));
        assertEquals(25000L, general_.get("revenue"));
        assertEquals(15000L, general_.get("listPrice"));
        assertEquals(1L, general_.get("admitted"));
        assertEquals(50000L, tier(report, "VIP").get("listPrice"));
    }

    @Test void anAmountCanBeRecordedLaterAndAnUnpricedTicketIsShownApart() {
        long sessionId = newSession();
        long first = issue(sessionId, "a@example.com", null, null);
        long second = issue(sessionId, "b@example.com", null, null);
        assertNull(ticketRepository.findById(first).orElseThrow().priceAmount, "가격표가 없으면 미기록");
        assertEquals(2L, totals(revenue.report(sessionId)).get("unpriced"));

        long other = issue(newSession(), "c@example.com", null, null);
        assertEquals(Map.of("changed", 1), revenue.setPrice(sessionId,
            Map.of("ticketIds", List.of(first, other), "amount", "12,000")), "다른 이벤트의 입장권은 건드리지 않습니다");
        assertEquals(12000L, ticketRepository.findById(first).orElseThrow().priceAmount);
        assertNull(ticketRepository.findById(other).orElseThrow().priceAmount);

        Map<String, Object> totals = totals(revenue.report(sessionId));
        assertEquals(12000L, totals.get("revenue"));
        assertEquals(1L, totals.get("unpriced"));
        assertNotNull(second);
    }

    @Test void aBadAmountRefusesTheRowAndIssuesNothing() {
        long sessionId = newSession();
        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> issue(sessionId, "x@example.com", null, "-500"));
        assertEquals(HttpStatus.BAD_REQUEST, refused.getStatusCode());
        assertEquals(0L, totals(revenue.report(sessionId)).get("tickets"));

        Map<String, Object> bulk = admin.issueTickets(sessionId, Map.of("notify", false, "rows", List.of(
            Map.of("email", "one@example.com", "입장료", "20,000"),
            Map.of("email", "two@example.com", "입장료", "abc"))));
        assertEquals(1, bulk.get("issued"));
        assertEquals(20000L, totals(revenue.report(sessionId)).get("revenue"));
        assertThrows(ResponseStatusException.class,
            () -> revenue.savePrices(sessionId, Map.of("base", "1.5")));
    }
}
