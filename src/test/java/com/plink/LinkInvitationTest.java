package com.plink;

import com.plink.account.AdminAccountRepository;
import com.plink.account.AdminAccountService;
import com.plink.repository.LinkRecipientRepository;
import com.plink.service.LinkInvitationService;
import com.plink.ticket.RecordingEmail;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.time.temporal.ChronoUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * A link can carry an invitation. Each recipient answers it for themselves, and only once
 * their passkey has opened their own address in that browser.
 */
// Isolated from ./.env: the suite must not depend on a developer's local configuration.
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:linkinvitationtest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.config.import=", "plink.admin.email=", "plink.admin.password=",
    "plink.auth.base-url=http://localhost:3000"})
@AutoConfigureMockMvc
@Import(RecordingEmail.class)
class LinkInvitationTest {

    @Autowired MockMvc mvc;
    @Autowired AdminAccountService accounts;
    @Autowired AdminAccountRepository repository;
    @Autowired RecordingEmail.Mailbox mailbox;
    @Autowired LinkInvitationService invitations;
    @Autowired LinkRecipientRepository recipients;
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;

    private static final String EMAIL = "invites@example.com";
    private static final String PASSWORD = "a-long-enough-password";
    private final ObjectMapper mapper = new ObjectMapper();
    private MockHttpSession session;

    @BeforeEach void signIn() throws Exception {
        session = signedIn(EMAIL);
    }

    private MockHttpSession signedIn(String email) throws Exception {
        if (repository.findByEmail(email).isEmpty()) accounts.create(email, PASSWORD, null);
        repository.findByEmail(email).ifPresent(account -> repository.recordSuccess(account.id));
        MockHttpSession signed = new MockHttpSession();
        mvc.perform(post("/api/auth/login").session(signed).with(csrf()).contentType("application/json")
                .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
            .andExpect(status().isOk());
        return signed;
    }

    private JsonNode json(String body) { return mapper.readTree(body); }

    private long createLink() throws Exception {
        String body = mvc.perform(post("/api/links").session(session).with(csrf()).contentType("application/json")
                .content("{\"originalUrl\":\"https://example.com/doc\",\"title\":\"초대 자료\"}"))
            .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return json(body).get("id").asLong();
    }

    private JsonNode issue(long linkId, String email) throws Exception {
        String body = mvc.perform(post("/api/links/" + linkId + "/recipients").session(session).with(csrf())
                .contentType("application/json").content("{\"email\":\"" + email + "\"}"))
            .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return json(body);
    }

    private void invite(long linkId, String replyBy) throws Exception {
        String startsAt = Instant.now().plus(10, ChronoUnit.DAYS).toString();
        mvc.perform(put("/api/links/" + linkId + "/invitation").session(session).with(csrf())
                .contentType("application/json")
                .content("{\"eventTitle\":\"2027 봄 프리뷰\",\"startsAt\":\"" + startsAt + "\",\"place\":\"성수 갤러리\","
                    + "\"message\":\"오셔서 먼저 보세요.\"" + (replyBy == null ? "" : ",\"replyBy\":\"" + replyBy + "\"") + "}"))
            .andExpect(status().isOk());
    }

    /** What a passkey that has just opened this recipient's address leaves in the browser's session. */
    private MockHttpSession openedBy(String code) {
        MockHttpSession browser = new MockHttpSession();
        invitations.granted(browser, recipients.findByCode(code).orElseThrow());
        return browser;
    }

    private org.springframework.test.web.servlet.ResultActions answer(MockHttpSession browser, String code, String answer)
            throws Exception {
        return mvc.perform(post("/api/links/s/" + code + "/rsvp").session(browser).with(csrf())
            .contentType("application/json").content("{\"answer\":\"" + answer + "\"}"));
    }

    @Test void anOwnerPutsAnInvitationOnALinkAndSeesItCounted() throws Exception {
        long linkId = createLink();
        invite(linkId, null);
        issue(linkId, "a@example.com");
        issue(linkId, "b@example.com");

        JsonNode detail = json(mvc.perform(get("/api/links/" + linkId).session(session))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertEquals("2027 봄 프리뷰", detail.get("invitation").get("eventTitle").asText());

        JsonNode list = json(mvc.perform(get("/api/links/invitations").session(session))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        JsonNode mine = null;
        for (JsonNode row : list) if (row.get("linkId").asLong() == linkId) mine = row;
        assertNotNull(mine, "초대 목록에 이 링크가 있어야 합니다");
        assertEquals(2, mine.get("recipients").asInt());
        assertEquals(2, mine.get("pending").asInt());
    }

    @Test void anInvitationNeedsAnEventAndARepliesDeadlineBeforeIt() throws Exception {
        long linkId = createLink();
        mvc.perform(put("/api/links/" + linkId + "/invitation").session(session).with(csrf())
                .contentType("application/json").content("{\"eventTitle\":\"  \"}"))
            .andExpect(status().isBadRequest());
        String startsAt = Instant.now().plus(2, ChronoUnit.DAYS).toString();
        String after = Instant.now().plus(3, ChronoUnit.DAYS).toString();
        mvc.perform(put("/api/links/" + linkId + "/invitation").session(session).with(csrf())
                .contentType("application/json")
                .content("{\"eventTitle\":\"행사\",\"startsAt\":\"" + startsAt + "\",\"replyBy\":\"" + after + "\"}"))
            .andExpect(status().isBadRequest());
    }

    @Test void aRecipientAnswersOnlyAfterTheirPasskeyOpenedTheLink() throws Exception {
        long linkId = createLink();
        invite(linkId, null);
        String code = issue(linkId, "guest@example.com").get("shortCode").asText();

        // An address passed on, or opened without the passkey, cannot answer.
        answer(new MockHttpSession(), code, "ATTENDING").andExpect(status().isForbidden());

        MockHttpSession browser = openedBy(code);
        answer(browser, code, "MAYBE").andExpect(status().isBadRequest());
        JsonNode answered = json(answer(browser, code, "ATTENDING")
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertEquals("ATTENDING", answered.get("rsvp").asText());

        // The same answer again keeps its first time: a first-come order holds.
        String first = recipients.findByCode(code).orElseThrow().rsvpAt.toString();
        Thread.sleep(20);
        answer(browser, code, "ATTENDING").andExpect(status().isOk());
        assertEquals(first, recipients.findByCode(code).orElseThrow().rsvpAt.toString());
        // A later answer replaces the earlier one.
        answer(browser, code, "DECLINED").andExpect(status().isOk());
        JsonNode detail = json(mvc.perform(get("/api/links/" + linkId).session(session))
            .andReturn().getResponse().getContentAsString());
        assertEquals("DECLINED", detail.get("recipients").get(0).get("rsvp").asText());
    }

    @Test void answersStopAtTheDeadline() throws Exception {
        long linkId = createLink();
        invite(linkId, Instant.now().plus(1, ChronoUnit.HOURS).toString());
        // The deadline passes: set it in the past behind the console's back.
        jdbc.update("UPDATE link_invitation SET reply_by = ? WHERE link_id = ?",
            java.sql.Timestamp.from(Instant.now().minus(1, ChronoUnit.HOURS)), linkId);
        String code = issue(linkId, "late@example.com").get("shortCode").asText();
        answer(openedBy(code), code, "ATTENDING").andExpect(status().isConflict());
    }

    @Test void datesBeingSetMustLieAhead() throws Exception {
        long linkId = createLink();
        String past = Instant.now().minus(1, ChronoUnit.DAYS).toString();
        String soon = Instant.now().plus(1, ChronoUnit.DAYS).toString();
        String later = Instant.now().plus(5, ChronoUnit.DAYS).toString();
        save(linkId, "{\"eventTitle\":\"행사\",\"startsAt\":\"" + past + "\"}").andExpect(status().isBadRequest());
        save(linkId, "{\"eventTitle\":\"행사\",\"replyBy\":\"" + past + "\"}").andExpect(status().isBadRequest());
        save(linkId, "{\"eventTitle\":\"행사\",\"startsAt\":\"" + soon + "\",\"replyBy\":\"" + later + "\"}")
            .andExpect(status().isBadRequest());
        save(linkId, "{\"eventTitle\":\"행사\",\"startsAt\":\"" + later + "\",\"replyBy\":\"" + soon + "\"}")
            .andExpect(status().isOk());
        // Once the event has passed, its other details can still be changed.
        java.sql.Timestamp gone = java.sql.Timestamp.from(Instant.now().minus(2, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MINUTES));
        jdbc.update("UPDATE link_invitation SET starts_at = ?, reply_by = NULL WHERE link_id = ?", gone, linkId);
        save(linkId, "{\"eventTitle\":\"행사 (지난 회차)\",\"startsAt\":\"" + gone.toInstant() + "\"}").andExpect(status().isOk());
    }

    private org.springframework.test.web.servlet.ResultActions save(long linkId, String body) throws Exception {
        return mvc.perform(put("/api/links/" + linkId + "/invitation").session(session).with(csrf())
            .contentType("application/json").content(body));
    }

    @Test void aRevokedAddressCannotAnswer() throws Exception {
        long linkId = createLink();
        invite(linkId, null);
        JsonNode recipient = issue(linkId, "off@example.com");
        String code = recipient.get("shortCode").asText();
        MockHttpSession browser = openedBy(code);
        mvc.perform(post("/api/links/" + linkId + "/recipients/" + recipient.get("id").asLong() + "/status")
                .session(session).with(csrf()).contentType("application/json").content("{\"revoked\":true}"))
            .andExpect(status().isOk());
        answer(browser, code, "ATTENDING").andExpect(status().isGone());
    }

    @Test void theMailThatDeliversTheAddressCarriesTheInvitation() throws Exception {
        long linkId = createLink();
        invite(linkId, null);
        mailbox.clear();
        issue(linkId, "mail@example.com");
        assertEquals(1, mailbox.sent.size());
        assertTrue(mailbox.sent.get(0)[1].contains("2027 봄 프리뷰"), "제목에 행사 이름이 있어야 합니다");
        assertTrue(mailbox.lastBody().contains("참석 여부"), "본문에 참석 여부 안내가 있어야 합니다: " + mailbox.lastBody());
        assertTrue(mailbox.lastBody().contains("성수 갤러리"));
        assertTrue(mailbox.lastBody().contains("지도: https://map.naver.com/p/search/%EC%84%B1%EC%88%98"), mailbox.lastBody());
    }

    @Test void theOptionalDetailsAreKeptShownAndMailed() throws Exception {
        long linkId = createLink();
        String startsAt = Instant.now().plus(10, ChronoUnit.DAYS).toString();
        save(linkId, "{\"eventTitle\":\"작가와의 대화\",\"startsAt\":\"" + startsAt + "\",\"duration\":\"약 2시간\","
            + "\"fee\":\"무료\",\"admission\":\"LOTTERY\",\"contact\":\"02-123-4567\","
            + "\"notices\":[\"본 행사는 한국어로 진행됩니다.\",\"  \",\"주차 공간이 협소합니다.\"]}").andExpect(status().isOk());
        JsonNode invitation = json(mvc.perform(get("/api/links/" + linkId).session(session))
            .andReturn().getResponse().getContentAsString()).get("invitation");
        assertEquals("약 2시간", invitation.get("duration").asText());
        assertEquals("LOTTERY", invitation.get("admission").asText());
        assertEquals(2, invitation.get("notices").size(), "빈 줄은 빠져야 합니다");
        assertEquals("02-123-4567", invitation.get("contact").asText());

        mailbox.clear();
        issue(linkId, "detail@example.com");
        String body = mailbox.lastBody();
        assertTrue(body.contains("진행 시간: 약 2시간") && body.contains("요금: 무료") && body.contains("참가 방식: 추첨"), body);
        assertTrue(body.contains("- 주차 공간이 협소합니다.") && body.contains("문의: 02-123-4567"), body);

        save(linkId, "{\"eventTitle\":\"행사\",\"admission\":\"SOMETIMES\"}").andExpect(status().isBadRequest());
        save(linkId, "{\"eventTitle\":\"행사\",\"notices\":[\"" + "가".repeat(181) + "\"]}").andExpect(status().isBadRequest());
    }

    @Test void firstComeConfirmsUpToTheCapacityAndMovesTheLineUp() throws Exception {
        long linkId = createLink();
        String startsAt = Instant.now().plus(10, ChronoUnit.DAYS).toString();
        save(linkId, "{\"eventTitle\":\"선착순 행사\",\"startsAt\":\"" + startsAt + "\",\"admission\":\"FIRST_COME\",\"capacity\":1}")
            .andExpect(status().isOk());
        String one = issue(linkId, "first@example.com").get("shortCode").asText();
        String two = issue(linkId, "second@example.com").get("shortCode").asText();
        MockHttpSession a = openedBy(one), b = openedBy(two);

        JsonNode first = json(answer(a, one, "ATTENDING").andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertEquals("CONFIRMED", first.get("standing").asText());
        assertEquals(0, first.get("seatsLeft").asInt());
        Thread.sleep(20);
        JsonNode second = json(answer(b, two, "ATTENDING").andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertEquals("WAITLIST", second.get("standing").asText());
        assertEquals(1, second.get("waitlistPosition").asInt());

        JsonNode summary = json(mvc.perform(get("/api/links/invitations").session(session))
            .andReturn().getResponse().getContentAsString());
        JsonNode row = null;
        for (JsonNode item : summary) if (item.get("linkId").asLong() == linkId) row = item;
        assertEquals(1, row.get("confirmed").asInt());
        assertEquals(1, row.get("waitlist").asInt());

        // The confirmed guest drops out: the next in line is confirmed at once, and told by mail.
        mailbox.clear();
        answer(a, one, "DECLINED").andExpect(status().isOk());
        assertEquals(1, mailbox.sent.size(), "대기에서 올라간 한 사람에게만 메일이 가야 합니다");
        assertEquals("second@example.com", mailbox.sent.get(0)[0]);
        assertTrue(mailbox.sent.get(0)[1].contains("참석이 확정됐어요"), mailbox.sent.get(0)[1]);
        assertTrue(mailbox.lastBody().contains("/s/") && mailbox.lastBody().contains("불참으로 바꿔"), mailbox.lastBody());
        JsonNode detail = json(mvc.perform(get("/api/links/" + linkId).session(session))
            .andReturn().getResponse().getContentAsString());
        String moved = null;
        for (JsonNode recipient : detail.get("recipients")) {
            if (recipient.get("shortCode").asText().equals(two)) moved = recipient.get("standing").asText();
        }
        assertEquals("CONFIRMED", moved);

        // The capacity grows: whoever waited is confirmed and told; nobody else is mailed.
        Thread.sleep(20);
        answer(a, one, "ATTENDING").andExpect(status().isOk());
        mailbox.clear();
        save(linkId, "{\"eventTitle\":\"선착순 행사\",\"startsAt\":\"" + startsAt + "\",\"admission\":\"FIRST_COME\",\"capacity\":2}")
            .andExpect(status().isOk());
        assertEquals(1, mailbox.sent.size());
        assertEquals("first@example.com", mailbox.sent.get(0)[0]);
        save(linkId, "{\"eventTitle\":\"행사\",\"capacity\":0}").andExpect(status().isBadRequest());
    }

    @Test void removingTheInvitationClearsItsAnswers() throws Exception {
        long linkId = createLink();
        invite(linkId, null);
        String code = issue(linkId, "gone@example.com").get("shortCode").asText();
        answer(openedBy(code), code, "ATTENDING").andExpect(status().isOk());
        mvc.perform(delete("/api/links/" + linkId + "/invitation").session(session).with(csrf()))
            .andExpect(status().isNoContent());
        assertNull(recipients.findByCode(code).orElseThrow().rsvp);
    }

    @Test void anotherAccountCannotTouchSomebodyElsesInvitation() throws Exception {
        long linkId = createLink();
        MockHttpSession theirs = signedIn("stranger-invite@example.com");
        mvc.perform(put("/api/links/" + linkId + "/invitation").session(theirs).with(csrf())
                .contentType("application/json").content("{\"eventTitle\":\"끼어들기\"}"))
            .andExpect(status().isNotFound());
        mvc.perform(delete("/api/links/" + linkId + "/invitation").session(theirs).with(csrf()))
            .andExpect(status().isNotFound());
    }
}
