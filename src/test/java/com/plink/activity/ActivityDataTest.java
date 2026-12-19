package com.plink.activity;

import com.plink.account.AdminAccount;
import com.plink.account.AdminPrincipal;
import com.plink.ticket.RecordingEmail;
import com.plink.ticket.repository.EventSessionRepository;
import com.plink.ticket.service.Secrets;
import com.plink.ticket.service.TicketService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** The service's own record, the console that reads it, and the links that hand it out. */
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:activitydatatest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=", "spring.config.import=",
    "plink.admin.email=", "plink.admin.password=", "plink.auth.base-url=http://localhost:3000",
    // The owner below reads the raw log too; DeveloperLogsTest covers an owner who may not.
    "plink.admin.developers=admin999@example.com"})
@AutoConfigureMockMvc
@Import(RecordingEmail.class)
class ActivityDataTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ActivityLog activity;
    @Autowired TicketService tickets;
    @Autowired EventSessionRepository sessions;
    @Autowired RecordingEmail.Mailbox mailbox;
    @Autowired ExportDatasets datasets;
    private final ObjectMapper json = new ObjectMapper();

    @BeforeEach void accounts() {
        for (long id : new long[] { 998, 999 }) {
            jdbc.update("MERGE INTO admin_account (id, email, password_hash, slug, can_links, can_tickets, is_owner) "
                + "KEY (id) VALUES (?, ?, 'unused', ?, TRUE, TRUE, ?)",
                id, "admin" + id + "@example.com", "admin-" + id, id == 999);
        }
    }

    static RequestPostProcessor admin(boolean owner) {
        var account = new AdminAccount();
        account.id = owner ? 999 : 998; account.email = "admin" + account.id + "@example.com";
        account.passwordHash = "unused";
        account.owner = owner; account.canLinks = true; account.canTickets = true;
        var principal = new AdminPrincipal(account);
        return authentication(new UsernamePasswordAuthenticationToken(principal, null,
            principal.authorities().stream().map(SimpleGrantedAuthority::new).toList()));
    }

    private long newSession() {
        return sessions.insert("데이터 테스트 " + Secrets.randomAlnum(6), null,
            Timestamp.from(Instant.now().plus(5, ChronoUnit.HOURS)), null, "local:998");
    }

    private List<Map<String, Object>> rows(String where, Object... args) {
        activity.flush();
        return jdbc.queryForList("SELECT * FROM activity_log WHERE " + where + " ORDER BY id", args);
    }

    @Test void everyRequestIsRecordedWithoutItsSecrets() throws Exception {
        long sessionId = newSession();
        Map<String, Object> issued = tickets.issue(sessionId, "guest@example.com", null, null, null, false);
        String url = String.valueOf(issued.get("url"));
        String token = url.substring(url.lastIndexOf('/') + 1);

        mvc.perform(get("/api/tickets/" + sessionId + "/" + token).header("User-Agent", "Mozilla/5.0 (iPhone)"))
            .andExpect(status().isOk());
        mvc.perform(post("/api/auth/login").with(csrf()).contentType("application/json")
            .content("{\"email\":\"nobody@example.com\",\"password\":\"hunter2-secret\"}"));

        List<Map<String, Object>> requests = rows("category = 'REQUEST'");
        String everything = requests.toString();
        assertThat(everything).doesNotContain(token).doesNotContain("hunter2-secret");
        Map<String, Object> page = requests.stream()
            .filter(r -> String.valueOf(r.get("PATH")).startsWith("/api/tickets/" + sessionId + "/")).findFirst().orElseThrow();
        assertThat(page.get("ACTOR_TYPE")).isEqualTo("HOLDER");
        assertThat(((Number) page.get("TICKET_ID")).longValue()).isEqualTo(((Number) issued.get("ticketId")).longValue());
        assertThat(((Number) page.get("SESSION_ID")).longValue()).isEqualTo(sessionId);
        assertThat(page.get("STATUS")).isEqualTo(200);

        // The meaning, besides the request: the issue, the page view, the refused sign-in.
        assertThat(rows("action = 'ticket.issued' AND ticket_id = ?", issued.get("ticketId"))).hasSize(1);
        assertThat(rows("action = 'ticket.page' AND ticket_id = ?", issued.get("ticketId"))).hasSize(1);
        Map<String, Object> login = rows("action = 'admin.login' AND actor_email = 'nobody@example.com'").get(0);
        assertThat(login.get("OK")).isEqualTo(false);
        assertThat(login.get("RESULT")).isEqualTo("unknown_account");
    }

    @Test void theBrowserBeaconNeedsNoTokenButIsRateLimitedAndShort() throws Exception {
        mvc.perform(post("/api/log/client").contentType("application/json")
            .content("{\"type\":\"error\",\"app\":\"ticket\",\"path\":\"/tickets/3/abcdefghijklmnopqrstuvwxyz\","
                + "\"message\":\"TypeError: x is undefined\",\"stack\":\"at f\"}"))
            .andExpect(status().isNoContent());
        Map<String, Object> error = rows("action = 'client.error' AND summary = 'TypeError: x is undefined'").get(0);
        assertThat(error.get("CATEGORY")).isEqualTo("ERROR");
        assertThat(String.valueOf(error.get("PATH"))).isEqualTo("/tickets/3/abcd…");
    }

    @Test void onlyOwnersReadTheData() throws Exception {
        for (String path : new String[] { "/api/admin/data/overview", "/api/admin/data/logs", "/api/admin/data/exports" }) {
            mvc.perform(get(path)).andExpect(status().isUnauthorized());
            mvc.perform(get(path).with(admin(false))).andExpect(status().isForbidden());
            mvc.perform(get(path).with(oidcLogin())).andExpect(status().isForbidden());
            mvc.perform(get(path).with(admin(true))).andExpect(status().isOk());
        }
    }

    /**
     * An event's console reads its own numbers: any account with the ticket console, not
     * only owners, and without the service's logs, which stay with the data console.
     */
    @Test void anEventsConsoleReadsItsOwnNumbers() throws Exception {
        long sessionId = newSession();
        long other = newSession();
        long first = ((Number) tickets.issue(sessionId, "s1@example.com", null, null, null, false)
            .get("ticketId")).longValue();
        tickets.issue(sessionId, "s2@example.com", null, null, null, false);
        tickets.issue(other, "s3@example.com", null, null, null, false);
        // One ticket in, and two people staff let in without one: three inside, one person known.
        jdbc.update("INSERT INTO admission_event (ticket_id, session_id, direction, method, result) "
            + "VALUES (?, ?, 'IN', 'QR', 'ADMITTED')", first, sessionId);
        for (int i = 0; i < 2; i++) {
            jdbc.update("INSERT INTO admission_event (session_id, direction, method, result) "
                + "VALUES (?, 'IN', 'MANUAL', 'ADMITTED')", sessionId);
        }
        String path = "/api/admin/sessions/" + sessionId + "/stats";
        mvc.perform(get(path)).andExpect(status().isUnauthorized());
        mvc.perform(get(path).with(admin(false)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.kpis.issued").value(2))
            .andExpect(jsonPath("$.kpis.admittedPeople").value(1))
            .andExpect(jsonPath("$.kpis.admittedUnticketed").value(2))
            .andExpect(jsonPath("$.kpis.peakInside").value(3))
            .andExpect(jsonPath("$.hourly").isArray())
            .andExpect(jsonPath("$.gates").isArray())
            .andExpect(jsonPath("$.logs").doesNotExist());
        mvc.perform(get("/api/admin/sessions/999999/stats").with(admin(false))).andExpect(status().isNotFound());
    }

    /**
     * A range that opens mid-event starts with whoever is already inside: they count
     * toward the peak, and the stay of one who leaves in the range runs from their entry.
     */
    @Test void aRangeOpeningMidEventCountsThoseAlreadyInside() throws Exception {
        long sessionId = newSession();
        long[] t = new long[3];
        for (int i = 0; i < 3; i++) {
            t[i] = ((Number) tickets.issue(sessionId, "inside" + i + "@example.com", null, null, null, false)
                .get("ticketId")).longValue();
        }
        Instant noon = Instant.parse("2030-03-01T03:00:00Z");
        String move = "INSERT INTO admission_event (ticket_id, session_id, direction, method, result, occurred_at) "
            + "VALUES (?, ?, ?, 'QR', ?, ?)";
        jdbc.update(move, t[0], sessionId, "IN", "ADMITTED", Timestamp.from(noon.minus(150, ChronoUnit.MINUTES)));
        jdbc.update(move, t[1], sessionId, "IN", "ADMITTED", Timestamp.from(noon.minus(120, ChronoUnit.MINUTES)));
        // The range opens at noon: two are inside. One leaves, one more comes.
        jdbc.update(move, t[0], sessionId, "OUT", "EXITED", Timestamp.from(noon.plus(30, ChronoUnit.MINUTES)));
        jdbc.update(move, t[2], sessionId, "IN", "ADMITTED", Timestamp.from(noon.plus(40, ChronoUnit.MINUTES)));

        mvc.perform(get("/api/admin/data/overview").param("sessionId", String.valueOf(sessionId))
                .param("from", noon.toString()).param("to", noon.plus(3, ChronoUnit.HOURS).toString()).with(admin(true)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.kpis.peakInside").value(2))
            .andExpect(jsonPath("$.kpis.avgStayMinutes").value(180))
            .andExpect(jsonPath("$.kpis.admittedPeople").value(1));
        // Without a start the whole ledger is the range, and the numbers agree.
        mvc.perform(get("/api/admin/data/overview").param("sessionId", String.valueOf(sessionId)).with(admin(true)))
            .andExpect(jsonPath("$.kpis.peakInside").value(2))
            .andExpect(jsonPath("$.kpis.avgStayMinutes").value(180));
    }

    /** Mail is counted as mail: texts share the category but are counted on their own. */
    @Test void mailAndTextsAreCountedApart() throws Exception {
        long sessionId = newSession();
        ActivityLog.emit(Activity.of(Activity.DELIVERY, "mail.send").ok(true).session(sessionId));
        ActivityLog.emit(Activity.of(Activity.DELIVERY, "mail.send").ok(false).session(sessionId));
        ActivityLog.emit(Activity.of(Activity.DELIVERY, "sms.send").ok(true).session(sessionId));
        ActivityLog.emit(Activity.of(Activity.DELIVERY, "sms.send").ok(true).session(sessionId));
        ActivityLog.emit(Activity.of(Activity.DELIVERY, "sms.send").ok(false).session(sessionId));
        activity.flush();
        mvc.perform(get("/api/admin/data/overview").param("sessionId", String.valueOf(sessionId)).with(admin(true)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.kpis.mailSent").value(1))
            .andExpect(jsonPath("$.kpis.mailFailed").value(1))
            .andExpect(jsonPath("$.kpis.smsSent").value(2))
            .andExpect(jsonPath("$.kpis.smsFailed").value(1));
    }

    /**
     * A link re-issued from the console is reached by the ticket's id alone; what it sends
     * is still recorded against the ticket's event.
     */
    @Test void aLinkReissuedByTicketIdIsRecordedWithItsEvent() throws Exception {
        long sessionId = newSession();
        long ticketId = ((Number) tickets.issue(sessionId, "relink@example.com", null, null, null, false)
            .get("ticketId")).longValue();
        mvc.perform(post("/api/admin/tickets/" + ticketId + "/link").with(admin(false)).with(csrf())
                .contentType("application/json").content("{\"notify\":true}"))
            .andExpect(status().isOk());
        List<Map<String, Object>> request = rows("action = 'TicketAdminController.reissueLink' AND path LIKE ?",
            "%/tickets/" + ticketId + "/link");
        assertThat(request).hasSize(1);
        assertThat(((Number) request.get(0).get("SESSION_ID")).longValue()).isEqualTo(sessionId);
    }

    @Test void theOverviewAndTheLogReadOneEvent() throws Exception {
        long sessionId = newSession();
        tickets.issue(sessionId, "a@example.com", null, null, null, false);
        tickets.issue(sessionId, "b@example.com", null, null, null, false);
        activity.flush();
        mvc.perform(get("/api/admin/data/overview").param("sessionId", String.valueOf(sessionId)).with(admin(true)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.kpis.issued").value(2))
            .andExpect(jsonPath("$.kpis.admittedPeople").value(0));
        mvc.perform(get("/api/admin/data/logs").param("sessionId", String.valueOf(sessionId))
                .param("categories", "TICKET").param("q", "b@example").with(admin(true)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.total").value(1))
            .andExpect(jsonPath("$.rows[0].actionLabel").value("발급"))
            .andExpect(jsonPath("$.rows[0].detail.email").value("b@example.com"));
        mvc.perform(get("/api/admin/data/categories").param("sessionId", String.valueOf(sessionId)).with(admin(true)))
            .andExpect(jsonPath("$[?(@.key == 'TICKET')].count").value(2));
    }

    /** Under "가린 정보" no phone number leaves in a log's summary, its JSON or the error file. */
    @Test void maskedLogsCarryNoPhoneNumbers() {
        long sessionId = newSession();
        tickets.issue(sessionId, "phone@example.com", null, null, "010-1234-5678", false);
        ActivityLog.emit(Activity.of(Activity.INVITE, "invite.issued").session(sessionId)
            .summary("invited@example.com").put("email", "invited@example.com").put("phone", "+821098765432")
            .put("values", Map.of("연락처", "02-345-6789")));
        // As HttpMessageSender records a text.
        ActivityLog.emit(Activity.of(Activity.DELIVERY, "sms.send").session(sessionId).ok(false).result("failed")
            .summary("01055556666").put("to", "01055556666").put("length", 42)
            .put("error", "rejected 010-5555-6666 by carrier"));
        ActivityLog.emit(Activity.of(Activity.ERROR, "client.error").session(sessionId).ok(false)
            .summary("전화 +82 10-2222-3333 으로 실패").put("stack", "at call(01077778888)"));
        activity.flush();

        String[] raw = { "01012345678", "010-1234-5678", "821098765432", "02-345-6789", "01055556666", "010-5555-6666",
            "10-2222-3333", "01077778888" };
        for (String key : new String[] { "ACTIVITY", "ERRORS" }) {
            List<String> all = ExportDatasets.require(key).columns().stream().map(ExportDatasets.Column::key).toList();
            String csv = datasets.build(key, all, ExportDatasets.MASKED, DataQueryService.Range.of(sessionId, null, null), null)
                .get(0).content();
            assertThat(csv).as(key).doesNotContain(raw);
            if (key.equals("ACTIVITY")) {
                assertThat(csv).contains("010****78").contains("p***@example.com").contains("\"\"length\"\":42");
            } else {
                assertThat(csv).contains("+82****33");
            }
        }
        // The raw file still has them, for whoever is allowed it.
        List<String> all = ExportDatasets.require("ACTIVITY").columns().stream().map(ExportDatasets.Column::key).toList();
        assertThat(datasets.build("ACTIVITY", all, ExportDatasets.RAW, DataQueryService.Range.of(sessionId, null, null), null)
            .get(0).content()).contains("01012345678").contains("01055556666");
        // A date, a count or a ticket number is not a phone number.
        assertThat(ExportDatasets.mask("summary", "2026-12-10 18:00 · 3장")).isEqualTo("2026-12-10 18:00 · 3장");
        assertThat(ExportDatasets.mask("detail", "{\"to\":\"2026-12-10T18:00:00+09:00\",\"n\":123456789012}"))
            .isEqualTo("{\"to\":\"2026-12-10T18:00:00+09:00\",\"n\":123456789012}");
    }

    /**
     * NUL is refused by PostgreSQL text, and its escape by jsonb: it is taken out of every
     * field. A row the database refuses anyway costs only itself, not the rows written with it.
     */
    @Test void oneUnwritableRowLosesOnlyItself() throws Exception {
        long sessionId = newSession();
        mvc.perform(post("/api/log/client").contentType("application/json")
                .content("{\"kind\":\"error\",\"message\":\"x\\u0000y\",\"path\":\"/a\\u0000b\",\"stack\":\"s\\u0000t\"}"))
            .andExpect(status().isNoContent());
        ActivityLog.emit(Activity.of(Activity.ADMIN, "before.bad").session(sessionId));
        // No category: the database refuses this one.
        ActivityLog.emit(Activity.of(null, "unwritable").session(sessionId));
        ActivityLog.emit(Activity.of(Activity.ADMIN, "after.bad").session(sessionId)
            .summary("a\u0000b").put("k\u0000ey", List.of("v\u0000w")));
        activity.flush();

        assertThat(rows("session_id = ? AND action IN ('before.bad', 'after.bad')", sessionId)).hasSize(2);
        assertThat(rows("action = 'unwritable'")).isEmpty();
        Map<String, Object> after = rows("action = 'after.bad' AND session_id = ?", sessionId).get(0);
        assertThat(after.get("SUMMARY")).isEqualTo("ab");
        assertThat(String.valueOf(after.get("DETAIL"))).isEqualTo("{\"key\":[\"vw\"]}");
        Map<String, Object> client = rows("action = 'client.error' AND summary = 'xy'").get(0);
        assertThat(client.get("PATH")).isEqualTo("/ab");
        assertThat(String.valueOf(client.get("DETAIL"))).doesNotContain("\\u0000").doesNotContain("\u0000").contains("st");
    }

    /**
     * With a range, each step counts what happened in it: a ticket issued the week before
     * and registered and admitted on the day is registered and admitted on the day.
     */
    @Test void aRangeCountsEachStepByWhenItHappened() throws Exception {
        long sessionId = newSession();
        Instant day = Instant.parse("2030-05-01T00:00:00Z");
        long early = ((Number) tickets.issue(sessionId, "early@example.com", null, null, null, false).get("ticketId")).longValue();
        long late = ((Number) tickets.issue(sessionId, "late@example.com", null, null, null, false).get("ticketId")).longValue();
        long never = ((Number) tickets.issue(sessionId, "never@example.com", null, null, null, false).get("ticketId")).longValue();
        String set = "UPDATE ticket SET created_at = ?, bound_at = ?, first_bound_at = ? WHERE id = ?";
        Timestamp weekBefore = Timestamp.from(day.minus(7, ChronoUnit.DAYS));
        Timestamp onTheDay = Timestamp.from(day.plus(2, ChronoUnit.HOURS));
        // Issued and registered a week before, then recovered: no bound time now, first registration kept.
        jdbc.update(set, weekBefore, null, Timestamp.from(day.minus(6, ChronoUnit.DAYS)), early);
        // Issued a week before, registered on the day.
        jdbc.update(set, weekBefore, onTheDay, onTheDay, late);
        // Issued on the day, registered the day after.
        jdbc.update(set, onTheDay, Timestamp.from(day.plus(30, ChronoUnit.HOURS)), Timestamp.from(day.plus(30, ChronoUnit.HOURS)), never);
        jdbc.update("INSERT INTO admission_event (ticket_id, session_id, direction, method, result, occurred_at) "
            + "VALUES (?, ?, 'IN', 'QR', 'ADMITTED', ?)", late, sessionId, Timestamp.from(day.plus(3, ChronoUnit.HOURS)));

        mvc.perform(get("/api/admin/data/overview").param("sessionId", String.valueOf(sessionId))
                .param("from", day.toString()).param("to", day.plus(1, ChronoUnit.DAYS).toString()).with(admin(true)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.kpis.issued").value(1))
            .andExpect(jsonPath("$.kpis.bound").value(1))
            .andExpect(jsonPath("$.kpis.admittedPeople").value(1));
        // Without a range it is who holds a registration now: the recovered ticket is one to chase.
        mvc.perform(get("/api/admin/data/overview").param("sessionId", String.valueOf(sessionId)).with(admin(true)))
            .andExpect(jsonPath("$.kpis.issued").value(3))
            .andExpect(jsonPath("$.kpis.bound").value(2));
        String summary = datasets.build("SUMMARY", List.of(), ExportDatasets.AGGREGATE,
            DataQueryService.Range.of(sessionId, day.toString(), day.plus(1, ChronoUnit.DAYS).toString()), null).get(0).content();
        assertThat(summary).contains("발급,1\r\n").contains("등록,1\r\n").contains("입장한 사람,1\r\n").contains("기준,");
    }

    @Test void savedViewsComeBack() throws Exception {
        String created = mvc.perform(post("/api/admin/data/views").with(admin(true)).with(csrf())
                .contentType("application/json").content("{\"name\":\"거절만\",\"filters\":{\"result\":\"FAIL\"}}"))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        long id = json.readTree(created).get("id").asLong();
        mvc.perform(get("/api/admin/data/views").with(admin(true)))
            .andExpect(jsonPath("$[?(@.id == " + id + ")].filters.result").value("FAIL"));
        mvc.perform(delete("/api/admin/data/views/" + id).with(admin(true)).with(csrf())).andExpect(status().isNoContent());
    }

    /** An export with no download limit is open, with its link, in the list - not used up. */
    @Test void anExportWithoutALimitIsListedAsOpen() throws Exception {
        long sessionId = newSession();
        String body = mvc.perform(post("/api/admin/data/exports").with(admin(true)).with(csrf())
                .contentType("application/json")
                .content("{\"sessionId\":" + sessionId + ",\"pii\":\"AGGREGATE\",\"recipientName\":\"운영사무국\","
                    + "\"recipientEmail\":\"ops@example.com\",\"days\":7,\"datasets\":[{\"key\":\"SUMMARY\"}]}"))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        long id = json.readTree(body).get("id").asLong();
        String url = json.readTree(body).get("url").asString();
        mvc.perform(get("/api/admin/data/exports").with(admin(true)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[?(@.id == " + id + ")].maxDownloads").value(org.hamcrest.Matchers.contains((Object) null)))
            .andExpect(jsonPath("$[?(@.id == " + id + ")].status").value("OPEN"))
            .andExpect(jsonPath("$[?(@.id == " + id + ")].url").value(url));
    }

    @Test void anExportOpensWithItsCodeCountsDownloadsAndCloses() throws Exception {
        long sessionId = newSession();
        tickets.issue(sessionId, "minji@example.com", null, null, "010-1234-5678", false);

        // The raw addresses need a reason on record.
        mvc.perform(post("/api/admin/data/exports").with(admin(true)).with(csrf()).contentType("application/json")
                .content("{\"sessionId\":" + sessionId + ",\"pii\":\"RAW\",\"recipientName\":\"운영사무국\","
                    + "\"recipientEmail\":\"ops@example.com\",\"datasets\":[{\"key\":\"TICKETS\"}]}"))
            .andExpect(status().isBadRequest());
        // Numbers only cannot carry a list of people.
        mvc.perform(post("/api/admin/data/exports").with(admin(true)).with(csrf()).contentType("application/json")
                .content("{\"sessionId\":" + sessionId + ",\"pii\":\"AGGREGATE\",\"recipientName\":\"운영사무국\","
                    + "\"recipientEmail\":\"ops@example.com\",\"datasets\":[{\"key\":\"TICKETS\"}]}"))
            .andExpect(status().isBadRequest());

        String body = mvc.perform(post("/api/admin/data/exports").with(admin(true)).with(csrf())
                .contentType("application/json")
                .content("{\"sessionId\":" + sessionId + ",\"pii\":\"MASKED\",\"recipientName\":\"운영사무국\","
                    + "\"recipientEmail\":\"ops@example.com\",\"days\":7,\"maxDownloads\":2,\"requireCode\":true,"
                    + "\"datasets\":[{\"key\":\"SUMMARY\"},{\"key\":\"TICKETS\",\"columns\":[\"ticketRef\",\"email\",\"phone\"]}]}"))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        JsonNode created = json.readTree(body);
        long id = created.get("id").asLong();
        String token = created.get("url").asString().substring(created.get("url").asString().lastIndexOf('/') + 1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM data_export WHERE token_hmac = ?", Integer.class, token)).isZero();

        MockHttpSession browser = new MockHttpSession();
        String x = "/api/x/" + token;
        mvc.perform(get(x).session(browser)).andExpect(status().isOk())
            .andExpect(jsonPath("$.unlocked").value(false)).andExpect(jsonPath("$.files.length()").value(0));
        mvc.perform(get(x + "/zip").session(browser)).andExpect(status().isForbidden());
        mvc.perform(post(x + "/code").session(browser).with(csrf())).andExpect(status().isOk());
        String code = mailbox.lastCode().orElseThrow();
        mvc.perform(post(x + "/verify").session(browser).with(csrf()).contentType("application/json")
                .content("{\"code\":\"" + code + "\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.unlocked").value(true))
            .andExpect(jsonPath("$.files.length()").value(5));

        String csv = mvc.perform(get(x + "/files/{name}", "발급_등록현황.csv")
                .session(browser))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(csv).contains("입장권 번호,받은 이메일,휴대폰").contains("m***@example.com").doesNotContain("minji@example.com")
            .contains("010****78");
        mvc.perform(get(x + "/zip").session(browser)).andExpect(status().isOk())
            .andExpect(header().string("Content-Type", "application/zip"));
        // Two downloads were allowed, and both are spent.
        mvc.perform(get(x).session(browser)).andExpect(status().isGone());
        String access = mvc.perform(get("/api/admin/data/exports/" + id + "/access").with(admin(true)))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(access.split("\"DOWNLOAD\"", -1).length - 1).isEqualTo(2);

        mvc.perform(post("/api/admin/data/exports/" + id + "/close").with(admin(true)).with(csrf()))
            .andExpect(status().isNoContent());
        mvc.perform(get(x)).andExpect(status().isNotFound());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM data_export_file WHERE export_id = ? AND content IS NOT NULL",
            Integer.class, id)).isZero();
        mvc.perform(get("/api/admin/data/exports").with(admin(true)))
            .andExpect(jsonPath("$[?(@.id == " + id + ")].status").value("CLOSED"));
    }
}
