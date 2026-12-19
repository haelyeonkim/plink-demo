package com.plink.ticket;

import com.jayway.jsonpath.JsonPath;
import com.plink.account.AdminAccount;
import com.plink.account.AdminPrincipal;
import com.plink.ticket.config.EventScopeInterceptor;
import com.plink.ticket.config.TicketWebConfig;
import com.plink.ticket.service.Secrets;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultMatcher;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.util.AntPathMatcher;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Each account its own ticket events. Another account's event, and everything in it, is
 * not there for a console that did not make it - as with another account's link - while
 * an owner account sees and manages every event.
 */
// Isolated from ./.env: the suite must not depend on a developer's local configuration.
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:eventownershiptest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.config.import=", "plink.admin.email=", "plink.admin.password=",
    "plink.auth.base-url=http://localhost:3000", "plink.ticket.token-secret=event-ownership-test-secret"})
@AutoConfigureMockMvc
@Import(RecordingEmail.class)
class EventOwnershipTest {
    private static final long ORG_A = 7101, ORG_B = 7102, OWNER = 7103;

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping mappings;

    @BeforeEach void accounts() {
        for (long id : new long[] { ORG_A, ORG_B, OWNER }) {
            jdbc.update("MERGE INTO admin_account (id, email, password_hash, slug, can_links, can_tickets, is_owner) "
                + "KEY (id) VALUES (?, ?, 'unused', ?, TRUE, TRUE, ?)",
                id, "org" + id + "@example.com", "org-" + id, id == OWNER);
        }
    }

    private static RequestPostProcessor as(long id) {
        AdminAccount account = new AdminAccount();
        account.id = id;
        account.email = "org" + id + "@example.com";
        account.passwordHash = "unused";
        account.canLinks = true;
        account.canTickets = true;
        account.owner = id == OWNER;
        AdminPrincipal principal = new AdminPrincipal(account);
        return authentication(new UsernamePasswordAuthenticationToken(principal, null,
            principal.authorities().stream().map(SimpleGrantedAuthority::new).toList()));
    }

    private String send(MockHttpServletRequestBuilder request, RequestPostProcessor who, String body,
            ResultMatcher expected) throws Exception {
        if (body != null) request = request.contentType(MediaType.APPLICATION_JSON).content(body);
        return mvc.perform(request.with(who).with(csrf())).andExpect(expected)
            .andReturn().getResponse().getContentAsString();
    }

    private long createEvent(RequestPostProcessor who) throws Exception {
        String body = send(post("/api/admin/sessions"), who, "{\"name\":\"이벤트 " + Secrets.randomAlnum(6)
            + "\",\"venue\":\"홀\",\"startsAt\":\"" + Instant.now().plus(3, ChronoUnit.DAYS) + "\"}", status().isCreated());
        return ((Number) JsonPath.read(body, "$.id")).longValue();
    }

    private List<Long> listed(RequestPostProcessor who) throws Exception {
        List<Number> ids = JsonPath.read(send(get("/api/admin/sessions"), who, null, status().isOk()), "$[*].id");
        return ids.stream().map(Number::longValue).toList();
    }

    @Test void makingAnEventRecordsWhoMadeIt() throws Exception {
        long event = createEvent(as(ORG_A));
        assertEquals("local:" + ORG_A,
            jdbc.queryForObject("SELECT owner_sub FROM event_session WHERE id = ?", String.class, event));

        // A Google sign-in is its subject, as its links are.
        String body = mvc.perform(post("/api/admin/sessions").with(oidcLogin().idToken(t -> t.subject("google-sub-1")))
                .with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"구글 이벤트\",\"startsAt\":\"" + Instant.now().plus(3, ChronoUnit.DAYS) + "\"}"))
            .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        long google = ((Number) JsonPath.read(body, "$.id")).longValue();
        assertEquals("google-sub-1",
            jdbc.queryForObject("SELECT owner_sub FROM event_session WHERE id = ?", String.class, google));
        mvc.perform(get("/api/admin/sessions/" + google + "/tickets").with(oidcLogin().idToken(t -> t.subject("google-sub-1"))))
            .andExpect(status().isOk());
        mvc.perform(get("/api/admin/sessions/" + google + "/tickets").with(oidcLogin().idToken(t -> t.subject("google-sub-2"))))
            .andExpect(status().isNotFound());
        mvc.perform(get("/api/admin/sessions/" + google + "/tickets").with(as(ORG_A))).andExpect(status().isNotFound());
    }

    @Test void theListShowsAnAccountItsOwnEventsAndAnOwnerEveryOne() throws Exception {
        long mine = createEvent(as(ORG_A));
        long theirs = createEvent(as(ORG_B));
        List<Long> a = listed(as(ORG_A));
        assertTrue(a.contains(mine) && !a.contains(theirs), a.toString());
        List<Long> b = listed(as(ORG_B));
        assertTrue(b.contains(theirs) && !b.contains(mine), b.toString());
        List<Long> owner = listed(as(OWNER));
        assertTrue(owner.contains(mine) && owner.contains(theirs), owner.toString());
    }

    /** Everything B's event holds, made by B. */
    private record Event(long id, long ticketId, String gateId, long fieldId, long boothId, long offerId,
            long managerId) {}

    private Event bsEvent() throws Exception {
        RequestPostProcessor b = as(ORG_B);
        long id = createEvent(b);
        long ticketId = ((Number) JsonPath.read(send(post("/api/admin/sessions/" + id + "/tickets"), b,
            "{\"email\":\"guest-" + Secrets.randomAlnum(6).toLowerCase() + "@example.com\",\"notify\":false}",
            status().isCreated()), "$.ticketId")).longValue();
        String gateId = JsonPath.read(send(post("/api/admin/sessions/" + id + "/gates"), b,
            "{\"label\":\"정문\",\"zone\":\"홀\",\"direction\":\"IN\"}", status().isCreated()), "$.gateId");
        long fieldId = ((Number) JsonPath.read(send(post("/api/admin/sessions/" + id + "/fields"), b,
            "{\"label\":\"트랙\"}", status().isCreated()), "$.id")).longValue();
        long boothId = ((Number) JsonPath.read(send(post("/api/admin/sessions/" + id + "/booths"), b,
            "{\"name\":\"커피\"}", status().isCreated()), "$.boothId")).longValue();
        long offerId = ((Number) JsonPath.read(send(post("/api/admin/booths/" + boothId + "/offers"), b,
            "{\"title\":\"아메리카노\"}", status().isCreated()), "$.offerId")).longValue();
        long managerId = ((Number) JsonPath.read(send(post("/api/admin/booths/" + boothId + "/managers"), b,
            "{\"email\":\"mgr-" + Secrets.randomAlnum(6).toLowerCase() + "@example.com\"}", status().isCreated()),
            "$.managerId")).longValue();
        return new Event(id, ticketId, gateId, fieldId, boothId, offerId, managerId);
    }

    /** What A asks of B's event; every one of these must come back as if it were not there. */
    private List<MockHttpServletRequestBuilder> reaches(Event e) {
        String s = "/api/admin/sessions/" + e.id();
        List<MockHttpServletRequestBuilder> all = new ArrayList<>(List.of(
            get(s + "/tickets"), get(s + "/tickets/summary"), get(s + "/booths"), get(s + "/coupons"),
            get(s + "/coupons/export"), get(s + "/gates"), get(s + "/occupancy"), get(s + "/anomalies"),
            get(s + "/venue"), get(s + "/schedule"), get(s + "/chat"), get(s + "/ads"), get(s + "/stats"),
            get(s + "/prices"), get(s + "/revenue"),
            put(s).contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"가로챔\",\"venue\":\"다른 곳\"}"),
            put(s + "/policy").contentType(MediaType.APPLICATION_JSON).content("{}"),
            post(s + "/tickets").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"intruder@example.com\",\"notify\":false}"),
            post(s + "/tickets/check").contentType(MediaType.APPLICATION_JSON).content("{\"emails\":[]}"),
            post(s + "/gates").contentType(MediaType.APPLICATION_JSON).content("{\"zone\":\"홀\"}"),
            post(s + "/chat/notice").contentType(MediaType.APPLICATION_JSON).content("{\"body\":\"공지\"}"),
            delete(s).param("force", "true"),
            get("/api/admin/tickets/" + e.ticketId() + "/link"),
            post("/api/admin/tickets/" + e.ticketId() + "/link"),
            get("/api/admin/tickets/" + e.ticketId() + "/history"),
            get("/api/admin/tickets/" + e.ticketId() + "/group"),
            post("/api/admin/tickets/" + e.ticketId() + "/status").contentType(MediaType.APPLICATION_JSON)
                .content("{\"revoked\":true}"),
            delete("/api/admin/tickets/" + e.ticketId()).param("force", "true"),
            put("/api/admin/gates/" + e.gateId()).contentType(MediaType.APPLICATION_JSON).content("{\"label\":\"가로챔\"}"),
            post("/api/admin/gates/" + e.gateId() + "/token"),
            post("/api/admin/gates/" + e.gateId() + "/setup"),
            delete("/api/admin/gates/" + e.gateId()),
            put("/api/admin/fields/" + e.fieldId()).contentType(MediaType.APPLICATION_JSON).content("{\"label\":\"가로챔\"}"),
            delete("/api/admin/fields/" + e.fieldId()),
            get("/api/admin/booths/" + e.boothId() + "/managers"),
            delete("/api/admin/booths/" + e.boothId()),
            put("/api/admin/offers/" + e.offerId()).contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"가로챔\"}"),
            post("/api/admin/offers/" + e.offerId() + "/active").contentType(MediaType.APPLICATION_JSON)
                .content("{\"active\":false}"),
            delete("/api/admin/offers/" + e.offerId()),
            post("/api/admin/booth-managers/" + e.managerId() + "/reissue"),
            delete("/api/admin/booth-managers/" + e.managerId())));
        return all;
    }

    @Test void anotherAccountsEventAndEverythingInItIsNotThere() throws Exception {
        Event e = bsEvent();
        for (MockHttpServletRequestBuilder request : reaches(e)) {
            mvc.perform(request.with(as(ORG_A)).with(csrf())).andExpect(status().isNotFound());
        }
        // Nothing A sent reached it.
        assertEquals("홀", jdbc.queryForObject("SELECT venue FROM event_session WHERE id = ?", String.class, e.id()));
        assertEquals("ISSUED", jdbc.queryForObject("SELECT status FROM ticket WHERE id = ?", String.class, e.ticketId()));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ticket WHERE session_id = ?", Integer.class, e.id()));
        assertEquals("정문", jdbc.queryForObject("SELECT label FROM gate WHERE id = ?", String.class, e.gateId()));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM ticket_field WHERE id = ?", Integer.class, e.fieldId()));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM booth WHERE id = ?", Integer.class, e.boothId()));
        assertEquals("아메리카노", jdbc.queryForObject("SELECT title FROM coupon_offer WHERE id = ?", String.class, e.offerId()));

        // B, who made it, and an owner account still reach it.
        for (long who : new long[] { ORG_B, OWNER }) {
            send(get("/api/admin/sessions/" + e.id() + "/tickets"), as(who), null, status().isOk());
            send(get("/api/admin/tickets/" + e.ticketId() + "/link"), as(who), null, status().isOk());
            send(get("/api/admin/sessions/" + e.id() + "/gates"), as(who), null, status().isOk());
        }
        send(put("/api/admin/sessions/" + e.id()), as(OWNER), "{\"name\":\"주최 수정\",\"venue\":\"본관\"}", status().isOk());
        send(put("/api/admin/gates/" + e.gateId()), as(OWNER), "{\"label\":\"주최 정문\"}", status().isOk());
        send(delete("/api/admin/sessions/" + e.id()).param("force", "true"), as(OWNER), null, status().isOk());
    }

    /** A body naming another event's ticket, coupon kind or terminal is held to the event in the path. */
    @Test void idsInTheBodyAreHeldToTheEventInThePath() throws Exception {
        Event theirs = bsEvent();
        long mine = createEvent(as(ORG_A));
        send(post("/api/admin/sessions/" + mine + "/tickets/status"), as(ORG_A),
            "{\"ticketIds\":[" + theirs.ticketId() + "],\"revoked\":true}", status().isOk());
        send(post("/api/admin/sessions/" + mine + "/coupons"), as(ORG_A),
            "{\"offerId\":" + theirs.offerId() + ",\"ticketIds\":[" + theirs.ticketId() + "]}", status().isBadRequest());
        assertEquals("ISSUED", jdbc.queryForObject("SELECT status FROM ticket WHERE id = ?", String.class, theirs.ticketId()));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM coupon WHERE ticket_id = ?", Integer.class, theirs.ticketId()));
    }

    /**
     * Every console route is held to an event, or is one of the few that answer for the
     * caller's own by themselves: a route added later cannot slip past by naming its event
     * some new way.
     */
    @Test void everyConsoleRouteIsHeldToAnEvent() {
        AntPathMatcher paths = new AntPathMatcher();
        List<String> uncovered = new ArrayList<>();
        int checked = 0;
        for (var info : mappings.getHandlerMethods().keySet()) {
            for (String pattern : info.getPatternValues()) {
                if (!paths.match(TicketWebConfig.EVENT_ROUTES, pattern)) continue;
                boolean excluded = false;
                for (String other : TicketWebConfig.OTHER_ADMIN_ROUTES) excluded |= paths.match(other, pattern);
                if (excluded) continue;
                checked++;
                if (!EventScopeInterceptor.covers(pattern)) uncovered.add(pattern);
            }
        }
        assertTrue(checked > 50, "found only " + checked + " console routes");
        assertTrue(uncovered.isEmpty(), "not held to an event: " + uncovered);
    }
}
