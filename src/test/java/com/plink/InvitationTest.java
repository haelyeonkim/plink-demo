package com.plink;

import com.plink.account.AdminAccountRepository;
import com.plink.account.AdminAccountService;
import com.plink.repository.InvitationGuestRepository;
import com.plink.repository.LinkRecipientRepository;
import com.plink.service.InvitationService;
import com.plink.ticket.RecordingEmail;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * An invitation stands on its own. Guests are added to it directly, each answers on their own
 * address once their passkey has opened it, and a protected link can go along as material.
 */
// Isolated from ./.env: the suite must not depend on a developer's local configuration.
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:invitationtest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.config.import=", "plink.admin.email=", "plink.admin.password=",
    "plink.auth.base-url=http://localhost:3000"})
@AutoConfigureMockMvc
@Import(RecordingEmail.class)
class InvitationTest {

    @Autowired MockMvc mvc;
    @Autowired AdminAccountService accounts;
    @Autowired AdminAccountRepository repository;
    @Autowired RecordingEmail.Mailbox mailbox;
    @Autowired InvitationService invitations;
    @Autowired InvitationGuestRepository guests;
    @Autowired LinkRecipientRepository recipients;
    @Autowired JdbcTemplate jdbc;
    @Autowired com.plink.ticket.repository.HolderRepository holders;

    private static final String EMAIL = "invites@example.com";
    private static final String PASSWORD = "a-long-enough-password";
    private final ObjectMapper mapper = new ObjectMapper();
    private MockHttpSession session;

    @BeforeEach void signIn() throws Exception {
        session = signedIn(EMAIL);
        mailbox.clear();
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

    private JsonNode json(ResultActions result) throws Exception {
        return mapper.readTree(result.andReturn().getResponse().getContentAsString());
    }

    private static String future(int days) { return Instant.now().plus(days, ChronoUnit.DAYS).toString(); }

    private ResultActions create(String body) throws Exception {
        return mvc.perform(post("/api/links/invitations").session(session).with(csrf())
            .contentType("application/json").content(body));
    }

    private ResultActions update(long id, String body) throws Exception {
        return mvc.perform(put("/api/links/invitations/" + id).session(session).with(csrf())
            .contentType("application/json").content(body));
    }

    private long invitation(String extra) throws Exception {
        return json(create("{\"eventTitle\":\"2027 봄 프리뷰\",\"startsAt\":\"" + future(10) + "\",\"place\":\"성수 갤러리\","
                + "\"message\":\"오셔서 먼저 보세요.\"" + extra + "}").andExpect(status().isCreated()))
            .get("id").asLong();
    }

    private JsonNode addGuest(long id, String email) throws Exception {
        return json(mvc.perform(post("/api/links/invitations/" + id + "/guests").session(session).with(csrf())
                .contentType("application/json").content("{\"email\":\"" + email + "\"}"))
            .andExpect(status().isCreated()));
    }

    private String codeOf(JsonNode guest) {
        String url = guest.get("url").asText();
        return url.substring(url.lastIndexOf('/') + 1);
    }

    /** What a passkey that has just opened this guest's invitation leaves in the browser's session. */
    private MockHttpSession openedBy(String code) {
        MockHttpSession browser = new MockHttpSession();
        invitations.granted(browser, guests.findByCode(code).orElseThrow());
        return browser;
    }

    private ResultActions answer(MockHttpSession browser, String code, String answer) throws Exception {
        return mvc.perform(post("/api/links/i/" + code + "/rsvp").session(browser).with(csrf())
            .contentType("application/json").content("{\"answer\":\"" + answer + "\"}"));
    }

    private JsonNode summary(long id) throws Exception {
        for (JsonNode row : json(mvc.perform(get("/api/links/invitations").session(session)))) {
            if (row.get("id").asLong() == id) return row;
        }
        return null;
    }

    @Test void anInvitationIsWrittenAndSentWithoutAnyLink() throws Exception {
        long id = invitation(",\"contact\":\"02-123-4567\"");
        JsonNode guest = addGuest(id, "a@example.com");
        addGuest(id, "b@example.com");

        assertTrue(guest.get("url").asText().startsWith("http://localhost:3000/i/"), guest.toString());
        assertEquals("EMAIL", guest.get("deliveredVia").asText());
        assertEquals(2, mailbox.sent.size());
        String[] first = mailbox.sent.get(0);
        assertEquals("a@example.com", first[0]);
        assertEquals("[2027 봄 프리뷰] 초대장이 도착했어요", first[1]);
        assertTrue(first[2].contains(guest.get("url").asText()) && first[2].contains("문의: 02-123-4567"), first[2]);
        assertFalse(first[2].contains("자료"), "자료가 없으면 자료 이야기를 하지 않습니다: " + first[2]);

        JsonNode row = summary(id);
        assertNotNull(row);
        assertEquals(2, row.get("guests").asInt());
        assertEquals(2, row.get("pending").asInt());
        assertTrue(row.get("linkId").isNull());

        JsonNode detail = json(mvc.perform(get("/api/links/invitations/" + id).session(session)).andExpect(status().isOk()));
        assertEquals("2027 봄 프리뷰", detail.get("invitation").get("eventTitle").asText());
        assertEquals(2, detail.get("guests").size());

        // The guest's address tells the page only what it needs before the passkey.
        String code = codeOf(guest);
        JsonNode info = json(mvc.perform(get("/api/links/i/" + code)).andExpect(status().isOk()));
        assertEquals("2027 봄 프리뷰", info.get("title").asText());
        assertFalse(info.get("claimed").asBoolean());
        assertFalse(info.toString().contains("성수 갤러리"), "패스키 전에는 초대장 내용을 보여 주지 않습니다");
        mvc.perform(get("/api/links/i/somebody-else/" + code)).andExpect(status().isNotFound());
    }

    @Test void aGuestAnswersOnlyAfterTheirPasskeyOpenedTheInvitation() throws Exception {
        long id = invitation("");
        String code = codeOf(addGuest(id, "guest@example.com"));

        answer(new MockHttpSession(), code, "ATTENDING").andExpect(status().isForbidden());
        MockHttpSession browser = openedBy(code);
        answer(browser, code, "MAYBE").andExpect(status().isBadRequest());
        assertEquals("ATTENDING", json(answer(browser, code, "ATTENDING").andExpect(status().isOk())).get("rsvp").asText());

        // The same answer again keeps its first time: a first-come order holds.
        String first = guests.findByCode(code).orElseThrow().rsvpAt.toString();
        Thread.sleep(20);
        answer(browser, code, "ATTENDING").andExpect(status().isOk());
        assertEquals(first, guests.findByCode(code).orElseThrow().rsvpAt.toString());
        answer(browser, code, "DECLINED").andExpect(status().isOk());
        assertEquals(1, summary(id).get("declined").asInt());

        // Switched off, the address answers for nobody.
        long guestId = guests.findByCode(code).orElseThrow().id;
        mvc.perform(post("/api/links/invitations/" + id + "/guests/" + guestId + "/status").session(session).with(csrf())
                .contentType("application/json").content("{\"revoked\":true}"))
            .andExpect(status().isOk());
        answer(browser, code, "ATTENDING").andExpect(status().isGone());
    }

    @Test void answersStopAtTheDeadline() throws Exception {
        long id = invitation(",\"replyBy\":\"" + future(2) + "\"");
        String code = codeOf(addGuest(id, "late@example.com"));
        jdbc.update("UPDATE invitation SET reply_by = ? WHERE id = ?", Timestamp.from(Instant.now().minusSeconds(60)), id);
        answer(openedBy(code), code, "ATTENDING").andExpect(status().isConflict());
    }

    @Test void whatIsWrittenIsChecked() throws Exception {
        create("{\"eventTitle\":\"  \"}").andExpect(status().isBadRequest());
        create("{\"eventTitle\":\"지난 행사\",\"startsAt\":\"" + Instant.now().minus(1, ChronoUnit.DAYS) + "\"}")
            .andExpect(status().isBadRequest());
        create("{\"eventTitle\":\"행사\",\"startsAt\":\"" + future(2) + "\",\"replyBy\":\"" + future(3) + "\"}")
            .andExpect(status().isBadRequest());
        create("{\"eventTitle\":\"행사\",\"admission\":\"RAFFLE\"}").andExpect(status().isBadRequest());
        create("{\"eventTitle\":\"행사\",\"capacity\":0}").andExpect(status().isBadRequest());
        create("{\"eventTitle\":\"행사\",\"notices\":[\"" + "가".repeat(181) + "\"]}").andExpect(status().isBadRequest());

        long id = invitation(",\"duration\":\"약 2시간\",\"fee\":\"무료\",\"admission\":\"LOTTERY\",\"capacity\":30,"
            + "\"notices\":[\"한국어로 진행됩니다.\",\"  \",\"주차 공간이 협소합니다.\"]");
        JsonNode saved = json(mvc.perform(get("/api/links/invitations/" + id).session(session))).get("invitation");
        assertEquals("약 2시간", saved.get("duration").asText());
        assertEquals("LOTTERY", saved.get("admission").asText());
        assertEquals(30, saved.get("capacity").asInt());
        assertEquals(2, saved.get("notices").size());

        addGuest(id, "mail@example.com");
        String body = mailbox.lastBody();
        assertTrue(body.contains("진행 시간: 약 2시간") && body.contains("참가 방식: 추첨") && body.contains("정원: 30명")
            && body.contains("- 주차 공간이 협소합니다.") && body.contains("지도: https://map.naver.com/p/search/"), body);
    }

    @Test void anotherAccountCannotSeeOrTouchIt() throws Exception {
        long id = invitation("");
        MockHttpSession other = signedIn("other-inviter@example.com");
        mvc.perform(get("/api/links/invitations/" + id).session(other)).andExpect(status().isNotFound());
        mvc.perform(put("/api/links/invitations/" + id).session(other).with(csrf())
                .contentType("application/json").content("{\"eventTitle\":\"가로채기\"}"))
            .andExpect(status().isNotFound());
        mvc.perform(post("/api/links/invitations/" + id + "/guests").session(other).with(csrf())
                .contentType("application/json").content("{\"email\":\"x@example.com\"}"))
            .andExpect(status().isNotFound());
        for (JsonNode row : json(mvc.perform(get("/api/links/invitations").session(other)))) {
            assertNotEquals(id, row.get("id").asLong());
        }
    }

    @Test void aLinkGoesAlongAsMaterialWithEachGuestsOwnAddress() throws Exception {
        long linkId = json(mvc.perform(post("/api/links").session(session).with(csrf()).contentType("application/json")
                .content("{\"originalUrl\":\"https://example.com/doc\",\"title\":\"제안서\"}"))
            .andExpect(status().isCreated())).get("id").asLong();
        long id = invitation(",\"linkId\":" + linkId);
        JsonNode guest = addGuest(id, "reader@example.com");
        assertTrue(guest.get("hasMaterial").asBoolean());
        assertEquals(1, recipients.findByLink(linkId).size(), "자료 링크에 이 분의 주소가 하나 생겨야 합니다");
        assertTrue(mailbox.lastBody().contains("함께 보내 드린 자료"), mailbox.lastBody());

        String code = codeOf(guest);
        JsonNode seen = json(answer(openedBy(code), code, "ATTENDING").andExpect(status().isOk()));
        assertEquals("제안서", seen.get("material").get("title").asText());
        assertTrue(seen.get("material").get("url").asText().startsWith("/s/"), seen.toString());

        // Switching the guest off closes their material too; removing them removes it.
        long guestId = guests.findByCode(code).orElseThrow().id;
        mvc.perform(post("/api/links/invitations/" + id + "/guests/" + guestId + "/status").session(session).with(csrf())
                .contentType("application/json").content("{\"revoked\":true}")).andExpect(status().isOk());
        assertTrue(recipients.findByLink(linkId).get(0).revoked());
        mvc.perform(delete("/api/links/invitations/" + id + "/guests/" + guestId).session(session).with(csrf()))
            .andExpect(status().isNoContent());
        assertTrue(recipients.findByLink(linkId).isEmpty());

        // An expired link cannot be newly attached.
        jdbc.update("UPDATE protected_link SET expires_at = ? WHERE id = ?", Timestamp.from(Instant.now().minusSeconds(60)), linkId);
        create("{\"eventTitle\":\"새 행사\",\"linkId\":" + linkId + "}").andExpect(status().isBadRequest());
        // Nor somebody else's.
        long theirs = json(mvc.perform(post("/api/links").session(signedIn("other-linker@example.com")).with(csrf())
                .contentType("application/json").content("{\"originalUrl\":\"https://example.com/x\",\"title\":\"남의 것\"}"))
            .andExpect(status().isCreated())).get("id").asLong();
        create("{\"eventTitle\":\"새 행사\",\"linkId\":" + theirs + "}").andExpect(status().isBadRequest());
    }

    /** The passkey of a person who has just proven this guest's address, as the real ceremony leaves it. */
    private MockHttpSession provenBy(String code, String email) {
        var guest = guests.findByCode(code).orElseThrow();
        long holder = holders.create(email, java.util.UUID.randomUUID().toString());
        guests.bindIfUnclaimed(guest.id, holder);
        var bound = guests.findById(guest.id).orElseThrow();
        invitations.boundTo(bound, holder);
        MockHttpSession browser = new MockHttpSession();
        invitations.granted(browser, bound);
        return browser;
    }

    @Test void anOpenedInvitationAndItsMaterialDoNotAskForThePasskeyAgain() throws Exception {
        long linkId = json(mvc.perform(post("/api/links").session(session).with(csrf()).contentType("application/json")
                .content("{\"originalUrl\":\"https://example.com/doc\",\"title\":\"제안서\"}"))
            .andExpect(status().isCreated())).get("id").asLong();
        long id = invitation(",\"linkId\":" + linkId);
        String code = codeOf(addGuest(id, "again@example.com"));
        String material = recipients.findByLink(linkId).get(0).shortCode;

        // Another browser, or none at all, sees only what the page needs before the passkey.
        JsonNode stranger = json(mvc.perform(get("/api/links/i/" + code)).andExpect(status().isOk()));
        assertTrue(stranger.get("invitation") == null, stranger.toString());
        JsonNode link = json(mvc.perform(get("/api/links/s/" + material)).andExpect(status().isOk()));
        assertTrue(link.get("granted") == null, link.toString());
        mvc.perform(post("/api/links/s/" + material + "/passkey/session").session(new MockHttpSession()).with(csrf()))
            .andExpect(status().isForbidden());

        // Coming back to the page in the browser that opened it shows the invitation again.
        MockHttpSession browser = provenBy(code, "again@example.com");
        JsonNode back = json(mvc.perform(get("/api/links/i/" + code).session(browser)).andExpect(status().isOk()));
        assertEquals("2027 봄 프리뷰", back.get("invitation").get("eventTitle").asText());
        assertEquals("제안서", back.get("invitation").get("material").get("title").asText());

        // Its material opens in that browser without a second ceremony, and counts as an open.
        link = json(mvc.perform(get("/api/links/s/" + material).session(browser)).andExpect(status().isOk()));
        assertTrue(link.get("granted").asBoolean(), link.toString());
        JsonNode opened = json(mvc.perform(post("/api/links/s/" + material + "/passkey/session").session(browser).with(csrf()))
            .andExpect(status().isOk()));
        assertEquals("https://example.com/doc", opened.get("originalUrl").asText());
        assertEquals(1, jdbc.queryForObject("SELECT view_count FROM protected_link WHERE id = ?", Integer.class, linkId));

        // Switched off, neither opens on the session any more.
        long guestId = guests.findByCode(code).orElseThrow().id;
        mvc.perform(post("/api/links/invitations/" + id + "/guests/" + guestId + "/status").session(session).with(csrf())
                .contentType("application/json").content("{\"revoked\":true}")).andExpect(status().isOk());
        back = json(mvc.perform(get("/api/links/i/" + code).session(browser)).andExpect(status().isOk()));
        assertTrue(back.get("invitation") == null, back.toString());
        mvc.perform(post("/api/links/s/" + material + "/passkey/session").session(browser).with(csrf()))
            .andExpect(status().isGone());
    }

    @Test void aChangeIsMailedToGuestsOnlyWhenAskedAndOnlyWhatChanged() throws Exception {
        long id = invitation("");
        String starts = json(mvc.perform(get("/api/links/invitations/" + id).session(session))).get("invitation").get("startsAt").asText();
        String still = "still-" + System.nanoTime() + "@example.com";
        String gone = "gone-" + System.nanoTime() + "@example.com";
        addGuest(id, still);
        long goneId = guests.findByCode(codeOf(addGuest(id, gone))).orElseThrow().id;
        mvc.perform(post("/api/links/invitations/" + id + "/guests/" + goneId + "/status").session(session).with(csrf())
                .contentType("application/json").content("{\"revoked\":true}")).andExpect(status().isOk());
        String same = "{\"eventTitle\":\"2027 봄 프리뷰\",\"startsAt\":\"" + starts + "\",\"message\":\"오셔서 먼저 보세요.\",";

        // Not asked: saved, nobody mailed.
        mailbox.clear();
        JsonNode quiet = json(update(id, same + "\"place\":\"한남 갤러리\"}").andExpect(status().isOk()));
        assertTrue(quiet.get("changed").asBoolean());
        assertEquals(0, quiet.get("notified").asInt());
        assertTrue(mailbox.sent.isEmpty(), "알리지 않기로 했으면 메일이 나가면 안 됩니다");

        // Asked: everyone still invited hears what changed, and only that.
        JsonNode told = json(update(id, same + "\"place\":\"성수 갤러리\",\"fee\":\"무료\",\"notifyGuests\":true}")
            .andExpect(status().isOk()));
        assertEquals(1, told.get("notified").asInt());
        assertEquals(0, told.get("notifyFailed").asInt());
        assertEquals(1, mailbox.sent.size(), "비활성화한 분에게는 보내지 않아야 합니다");
        String[] mail = mailbox.sent.get(0);
        assertEquals(still, mail[0]);
        assertEquals("[2027 봄 프리뷰] 초대장 내용이 바뀌었어요", mail[1]);
        assertTrue(mail[2].contains("- 장소: 한남 갤러리 → 성수 갤러리"), mail[2]);
        assertTrue(mail[2].contains("- 요금: 없음 → 무료"), mail[2]);
        assertTrue(!mail[2].contains("행사 이름") && !mail[2].contains("일시:"), mail[2]);
        assertTrue(mail[2].contains("/i/"), mail[2]);

        // Asked, but nothing a guest sees changed: no mail.
        mailbox.clear();
        JsonNode unchanged = json(update(id, same + "\"place\":\"성수 갤러리\",\"fee\":\"무료\",\"notifyGuests\":true}")
            .andExpect(status().isOk()));
        assertTrue(!unchanged.get("changed").asBoolean());
        assertTrue(mailbox.sent.isEmpty());

        // A mail that does not go is counted, and the change still stands.
        mailbox.refuse = true;
        JsonNode failed = json(update(id, same + "\"place\":\"성수 갤러리\",\"fee\":\"5,000원\",\"notifyGuests\":true}")
            .andExpect(status().isOk()));
        assertEquals(0, failed.get("notified").asInt());
        assertEquals(1, failed.get("notifyFailed").asInt());
        assertEquals("5,000원", failed.get("fee").asText());
        mailbox.clear();
    }

    private ResultActions issueTickets(long id, String body) throws Exception {
        return mvc.perform(post("/api/links/invitations/" + id + "/tickets").session(session).with(csrf())
            .contentType("application/json").content(body));
    }

    private String ticketOf(long id, String email) throws Exception {
        for (JsonNode row : json(mvc.perform(get("/api/links/invitations/" + id).session(session))).get("guests")) {
            if (row.get("email").asText().equals(email)) return row.get("ticket").isNull() ? null : row.get("ticket").asText();
        }
        throw new AssertionError("no guest " + email);
    }

    @Test void confirmedGuestsAreIssuedEntryTicketsOnTheOrganisersWord() throws Exception {
        long id = invitation(",\"admission\":\"FIRST_COME\",\"capacity\":1");
        String first = "first-" + System.nanoTime() + "@example.com", second = "second-" + System.nanoTime() + "@example.com";
        String firstCode = codeOf(addGuest(id, first)), secondCode = codeOf(addGuest(id, second));
        MockHttpSession a = openedBy(firstCode), b = openedBy(secondCode);
        answer(a, firstCode, "ATTENDING").andExpect(status().isOk());
        answer(b, secondCode, "ATTENDING").andExpect(status().isOk());

        // Nothing to issue on until an event is chosen or made.
        issueTickets(id, "{}").andExpect(status().isBadRequest());

        // A new event from the invitation itself: only the confirmed guest gets a ticket.
        mailbox.clear();
        JsonNode run = json(issueTickets(id, "{\"createEvent\":true}").andExpect(status().isOk()));
        assertEquals("2027 봄 프리뷰", run.get("sessionName").asText());
        assertEquals(1, run.get("issued").asInt());
        assertEquals("ISSUED", ticketOf(id, first));
        assertEquals(null, ticketOf(id, second));
        assertEquals(1, mailbox.sent.size());
        assertEquals(first, mailbox.sent.get(0)[0]);
        assertEquals("[2027 봄 프리뷰] 입장권이 발급되었어요", mailbox.sent.get(0)[1]);
        JsonNode detail = json(mvc.perform(get("/api/links/invitations/" + id).session(session)));
        assertEquals(run.get("sessionId").asLong(), detail.get("invitation").get("ticketSessionId").asLong());

        // The guest finds their ticket on the invitation.
        JsonNode seen = json(answer(a, firstCode, "ATTENDING").andExpect(status().isOk()));
        assertTrue(seen.get("ticket").get("url").asText().contains("/tickets/" + run.get("sessionId").asLong() + "/"), seen.toString());

        // Pressing again issues nothing twice.
        assertEquals(0, json(issueTickets(id, "{}").andExpect(status().isOk())).get("issued").asInt());
        // Nor can the event change under tickets already out.
        issueTickets(id, "{\"createEvent\":true}").andExpect(status().isBadRequest());

        // Saying no switches the ticket off; whoever moves up is issued on the next press.
        answer(a, firstCode, "DECLINED").andExpect(status().isOk());
        assertEquals("REVOKED", ticketOf(id, first));
        assertTrue(json(answer(a, firstCode, "DECLINED")).get("ticket").isNull());
        JsonNode next = json(issueTickets(id, "{\"notify\":false}").andExpect(status().isOk()));
        assertEquals(1, next.get("issued").asInt());
        assertEquals("ISSUED", ticketOf(id, second));

        // A guest switched off loses the ticket, and gets the same one back once on again.
        long secondId = guests.findByCode(secondCode).orElseThrow().id;
        String status = "/api/links/invitations/" + id + "/guests/" + secondId + "/status";
        mvc.perform(post(status).session(session).with(csrf()).contentType("application/json").content("{\"revoked\":true}"))
            .andExpect(status().isOk());
        assertEquals("REVOKED", ticketOf(id, second));
        mvc.perform(post(status).session(session).with(csrf()).contentType("application/json").content("{\"revoked\":false}"))
            .andExpect(status().isOk());
        mailbox.clear();
        JsonNode back = json(issueTickets(id, "{}").andExpect(status().isOk()));
        assertEquals(1, back.get("restored").asInt());
        assertEquals(0, back.get("mailFailed").asInt());
        assertEquals("ISSUED", ticketOf(id, second));
        // And is told so, with the link they already have.
        assertEquals(1, mailbox.sent.size());
        assertEquals(second, mailbox.sent.get(0)[0]);
        assertEquals("[2027 봄 프리뷰] 입장권을 다시 사용할 수 있어요", mailbox.sent.get(0)[1]);
        assertTrue(mailbox.sent.get(0)[2].contains("/tickets/" + run.get("sessionId").asLong() + "/"), mailbox.sent.get(0)[2]);
        assertTrue(mailbox.sent.get(0)[2].contains("처음 받은 링크와 같은 링크입니다."), mailbox.sent.get(0)[2]);

        // Removing the guest switches their ticket off for good.
        long ticketId = guests.findById(secondId).orElseThrow().ticketId;
        mvc.perform(delete("/api/links/invitations/" + id + "/guests/" + secondId).session(session).with(csrf()))
            .andExpect(status().isNoContent());
        assertEquals("REVOKED", jdbc.queryForObject("SELECT status FROM ticket WHERE id = ?", String.class, ticketId));
    }

    /**
     * An invitation issues tickets only into an event its owner may manage: one they made,
     * or the one it makes for them - never another account's.
     */
    @Test void ticketsGoOnlyIntoTheOwnersOwnEvents() throws Exception {
        String mine = "own-events-" + System.nanoTime() + "@example.com";
        String theirs = "other-events-" + System.nanoTime() + "@example.com";
        accounts.create(mine, PASSWORD, null, true, true, false);
        accounts.create(theirs, PASSWORD, null, true, true, false);
        MockHttpSession organiser = signedIn(mine), other = signedIn(theirs);
        String event = "{\"name\":\"남의 행사\",\"startsAt\":\"" + future(5) + "\"}";
        long othersEvent = json(mvc.perform(post("/api/admin/sessions").session(other).with(csrf())
                .contentType("application/json").content(event)).andExpect(status().isCreated())).get("id").asLong();
        long ownEvent = json(mvc.perform(post("/api/admin/sessions").session(organiser).with(csrf())
                .contentType("application/json").content(event)).andExpect(status().isCreated())).get("id").asLong();

        long id = json(mvc.perform(post("/api/links/invitations").session(organiser).with(csrf())
                .contentType("application/json").content("{\"eventTitle\":\"내 행사\",\"startsAt\":\"" + future(5) + "\"}"))
            .andExpect(status().isCreated())).get("id").asLong();
        mvc.perform(post("/api/links/invitations/" + id + "/tickets").session(organiser).with(csrf())
                .contentType("application/json").content("{\"sessionId\":" + othersEvent + "}"))
            .andExpect(status().isNotFound());
        assertEquals(null, invitations.owned(id, "local:" + repository.findByEmail(mine).orElseThrow().id).ticketSessionId);

        // Their own is fine.
        JsonNode run = json(mvc.perform(post("/api/links/invitations/" + id + "/tickets").session(organiser).with(csrf())
                .contentType("application/json").content("{\"sessionId\":" + ownEvent + "}"))
            .andExpect(status().isOk()));
        assertEquals(ownEvent, run.get("sessionId").asLong());

        // One made from the invitation is the invitation owner's.
        long made = json(mvc.perform(post("/api/links/invitations").session(organiser).with(csrf())
                .contentType("application/json").content("{\"eventTitle\":\"새 행사\",\"startsAt\":\"" + future(6) + "\"}"))
            .andExpect(status().isCreated())).get("id").asLong();
        long createdEvent = json(mvc.perform(post("/api/links/invitations/" + made + "/tickets").session(organiser).with(csrf())
                .contentType("application/json").content("{\"createEvent\":true}"))
            .andExpect(status().isOk())).get("sessionId").asLong();
        assertEquals("local:" + repository.findByEmail(mine).orElseThrow().id,
            jdbc.queryForObject("SELECT owner_sub FROM event_session WHERE id = ?", String.class, createdEvent));
        mvc.perform(get("/api/admin/sessions/" + createdEvent + "/tickets").session(other))
            .andExpect(status().isNotFound());

        // An invitation already pointing at another account's event (attached before events
        // had owners) issues nothing there.
        jdbc.update("UPDATE invitation SET ticket_session_id = ? WHERE id = ?", othersEvent, made);
        mvc.perform(post("/api/links/invitations/" + made + "/tickets").session(organiser).with(csrf())
                .contentType("application/json").content("{}"))
            .andExpect(status().isNotFound());
    }

    @Test void issuingTicketsTakesTheTicketScope() throws Exception {
        String email = "links-only-" + System.nanoTime() + "@example.com";
        accounts.create(email, PASSWORD, null, true, false, false);
        MockHttpSession linksOnly = signedIn(email);
        long id = json(mvc.perform(post("/api/links/invitations").session(linksOnly).with(csrf())
                .contentType("application/json").content("{\"eventTitle\":\"링크만\",\"startsAt\":\"" + future(5) + "\"}"))
            .andExpect(status().isCreated())).get("id").asLong();
        mvc.perform(post("/api/links/invitations/" + id + "/tickets").session(linksOnly).with(csrf())
                .contentType("application/json").content("{\"createEvent\":true}"))
            .andExpect(status().isForbidden());
    }

    @Test void firstComeConfirmsUpToTheCapacityAndMailsWhoeverMovesUp() throws Exception {
        String startsAt = future(10);
        long id = json(create("{\"eventTitle\":\"선착순 행사\",\"startsAt\":\"" + startsAt
            + "\",\"admission\":\"FIRST_COME\",\"capacity\":1}").andExpect(status().isCreated())).get("id").asLong();
        String one = codeOf(addGuest(id, "first@example.com"));
        String two = codeOf(addGuest(id, "second@example.com"));
        MockHttpSession a = openedBy(one), b = openedBy(two);

        JsonNode first = json(answer(a, one, "ATTENDING").andExpect(status().isOk()));
        assertEquals("CONFIRMED", first.get("standing").asText());
        assertEquals(0, first.get("seatsLeft").asInt());
        Thread.sleep(20);
        JsonNode second = json(answer(b, two, "ATTENDING").andExpect(status().isOk()));
        assertEquals("WAITLIST", second.get("standing").asText());
        assertEquals(1, second.get("waitlistPosition").asInt());
        assertEquals(1, summary(id).get("confirmed").asInt());
        assertEquals(1, summary(id).get("waitlist").asInt());

        // The confirmed guest drops out: the next in line is confirmed at once, and told by mail.
        mailbox.clear();
        answer(a, one, "DECLINED").andExpect(status().isOk());
        assertEquals(1, mailbox.sent.size(), "대기에서 올라간 한 사람에게만 메일이 가야 합니다");
        assertEquals("second@example.com", mailbox.sent.get(0)[0]);
        assertTrue(mailbox.sent.get(0)[1].contains("참석이 확정됐어요"));
        assertTrue(mailbox.lastBody().contains("/i/"), mailbox.lastBody());
        String moved = null;
        for (JsonNode guest : json(mvc.perform(get("/api/links/invitations/" + id).session(session))).get("guests")) {
            if (guest.get("email").asText().equals("second@example.com")) moved = guest.get("standing").asText();
        }
        assertEquals("CONFIRMED", moved);

        // The capacity grows: whoever waited is confirmed and told; nobody else is mailed.
        Thread.sleep(20);
        answer(a, one, "ATTENDING").andExpect(status().isOk());
        mailbox.clear();
        update(id, "{\"eventTitle\":\"선착순 행사\",\"startsAt\":\"" + startsAt + "\",\"admission\":\"FIRST_COME\",\"capacity\":2}")
            .andExpect(status().isOk());
        assertEquals(1, mailbox.sent.size());
        assertEquals("first@example.com", mailbox.sent.get(0)[0]);
    }

    @Test void aMailThatDidNotGoIsReported() throws Exception {
        long id = invitation("");
        mailbox.refuse = true;
        try {
            JsonNode guest = addGuest(id, "down@example.com");
            assertTrue(guest.get("mailFailed").asBoolean());
            JsonNode bulk = json(mvc.perform(post("/api/links/invitations/" + id + "/guests/bulk").session(session).with(csrf())
                    .contentType("application/json")
                    .content("{\"rows\":[{\"email\":\"x-down@example.com\"},{\"email\":\"nope\"}]}"))
                .andExpect(status().isOk()));
            assertEquals(1, bulk.get("issued").asInt());
            assertEquals(1, bulk.get("failed").asInt());
            assertEquals(1, bulk.get("mailFailed").asInt());
        } finally {
            mailbox.refuse = false;
        }
    }

    @Test void deletingTheInvitationTakesItsGuestsAndTheirMaterialAddresses() throws Exception {
        long linkId = json(mvc.perform(post("/api/links").session(session).with(csrf()).contentType("application/json")
                .content("{\"originalUrl\":\"https://example.com/doc2\",\"title\":\"자료\"}"))
            .andExpect(status().isCreated())).get("id").asLong();
        long id = invitation(",\"linkId\":" + linkId);
        String code = codeOf(addGuest(id, "gone@example.com"));
        mvc.perform(delete("/api/links/invitations/" + id).session(session).with(csrf())).andExpect(status().isNoContent());
        assertTrue(guests.findByCode(code).isEmpty());
        assertTrue(recipients.findByLink(linkId).isEmpty());
        mvc.perform(get("/api/links/i/" + code)).andExpect(status().isNotFound());
    }

    private String standingOf(long id, String email) throws Exception {
        for (JsonNode row : json(mvc.perform(get("/api/links/invitations/" + id).session(session))).get("guests")) {
            if (row.get("email").asText().equals(email)) {
                return row.get("standing").isNull() ? null : row.get("standing").asText() + " " + row.get("standingPosition").asInt();
            }
        }
        throw new AssertionError("no guest " + email);
    }

    private ResultActions setRevoked(long id, String code, boolean revoked) throws Exception {
        long guestId = guests.findByCode(code).orElseThrow().id;
        return mvc.perform(post("/api/links/invitations/" + id + "/guests/" + guestId + "/status").session(session).with(csrf())
            .contentType("application/json").content("{\"revoked\":" + revoked + "}"));
    }

    @Test void aGuestSwitchedBackOnJoinsTheEndOfTheLineAndDisplacesNobody() throws Exception {
        long id = invitation(",\"admission\":\"FIRST_COME\",\"capacity\":1");
        String a = "a-" + System.nanoTime() + "@example.com", b = "b-" + System.nanoTime() + "@example.com",
            c = "c-" + System.nanoTime() + "@example.com";
        String aCode = codeOf(addGuest(id, a)), bCode = codeOf(addGuest(id, b)), cCode = codeOf(addGuest(id, c));
        MockHttpSession aBrowser = openedBy(aCode), bBrowser = openedBy(bCode), cBrowser = openedBy(cCode);
        answer(aBrowser, aCode, "ATTENDING").andExpect(status().isOk());
        Thread.sleep(20);
        answer(bBrowser, bCode, "ATTENDING").andExpect(status().isOk());
        Thread.sleep(20);
        answer(cBrowser, cCode, "ATTENDING").andExpect(status().isOk());
        answer(aBrowser, aCode, "DECLINED").andExpect(status().isOk());
        assertEquals("CONFIRMED 1", standingOf(id, b));
        assertEquals(1, json(issueTickets(id, "{\"createEvent\":true,\"notify\":false}").andExpect(status().isOk())).get("issued").asInt());
        assertEquals("ISSUED", ticketOf(id, b));

        // B is switched off: C moves up, is told, and is issued a ticket.
        mailbox.clear();
        Thread.sleep(20);
        setRevoked(id, bCode, true).andExpect(status().isOk());
        assertEquals("CONFIRMED 1", standingOf(id, c));
        assertEquals(1, mailbox.sent.size());
        assertEquals(c, mailbox.sent.get(0)[0]);
        assertTrue(mailbox.sent.get(0)[1].contains("참석이 확정됐어요"));
        assertEquals("REVOKED", ticketOf(id, b));
        assertEquals(1, json(issueTickets(id, "{\"notify\":false}").andExpect(status().isOk())).get("issued").asInt());
        assertEquals("ISSUED", ticketOf(id, c));

        // B back on: C, who was told the place is theirs, keeps it and the ticket; B waits behind.
        mailbox.clear();
        Thread.sleep(20);
        setRevoked(id, bCode, false).andExpect(status().isOk());
        assertEquals("CONFIRMED 1", standingOf(id, c));
        assertEquals("WAITLIST 1", standingOf(id, b));
        assertEquals("ISSUED", ticketOf(id, c));
        assertEquals("REVOKED", ticketOf(id, b));
        assertTrue(mailbox.sent.isEmpty(), "아무도 자리가 바뀌지 않았으니 메일도 없습니다: " + mailbox.sent.size());
        assertEquals(0, json(issueTickets(id, "{\"notify\":false}").andExpect(status().isOk())).get("restored").asInt());
        JsonNode seen = json(answer(bBrowser, bCode, "ATTENDING").andExpect(status().isOk()));
        assertEquals("WAITLIST", seen.get("standing").asText());
        assertTrue(seen.get("ticket").isNull(), seen.toString());

        // When C drops out, B is next: moved up, told, and the old ticket comes back.
        answer(cBrowser, cCode, "DECLINED").andExpect(status().isOk());
        assertEquals("CONFIRMED 1", standingOf(id, b));
        assertEquals(1, mailbox.sent.size());
        assertEquals(b, mailbox.sent.get(0)[0]);
        assertEquals("REVOKED", ticketOf(id, c));
        assertEquals(1, json(issueTickets(id, "{\"notify\":false}").andExpect(status().isOk())).get("restored").asInt());
        assertEquals("ISSUED", ticketOf(id, b));
        // Asked not to mail, the restored ticket goes back without one.
        assertEquals(1, mailbox.sent.size(), "메일 없이 발급을 골랐으니 되살린 입장권도 메일이 없습니다");

        // Switching on a guest who is already on does not move them.
        Timestamp before = guests.findByCode(bCode).orElseThrow().rsvpAt;
        Thread.sleep(20);
        setRevoked(id, bCode, false).andExpect(status().isOk());
        assertEquals(before, guests.findByCode(bCode).orElseThrow().rsvpAt);
    }

    @Test void aSwitchedOffGuestIsNotMailedAgain() throws Exception {
        long id = invitation("");
        String code = codeOf(addGuest(id, "off@example.com"));
        long guestId = guests.findByCode(code).orElseThrow().id;
        String resend = "/api/links/invitations/" + id + "/guests/" + guestId + "/resend";
        setRevoked(id, code, true).andExpect(status().isOk());
        mailbox.clear();
        JsonNode refused = json(mvc.perform(post(resend).session(session).with(csrf())).andExpect(status().isConflict()));
        assertTrue(refused.toString().contains("비활성화된 받는 분에게는 보낼 수 없어요"), refused.toString());
        assertTrue(mailbox.sent.isEmpty());

        // Back on, the mail goes again.
        setRevoked(id, code, false).andExpect(status().isOk());
        assertTrue(json(mvc.perform(post(resend).session(session).with(csrf())).andExpect(status().isOk()))
            .get("delivered").asBoolean());
        assertEquals(1, mailbox.sent.size());
        assertEquals("off@example.com", mailbox.sent.get(0)[0]);
    }

    /**
     * One guest per email, as one ticket per address per event: the same email, whatever its
     * case or spacing, is refused alone and skipped in a list. One switched off still counts
     * - it is switched back on instead - and one deleted does not.
     */
    @Test void anEmailIsInvitedOnce() throws Exception {
        long id = invitation("");
        String code = codeOf(addGuest(id, "once@example.com"));
        mailbox.clear();
        mvc.perform(post("/api/links/invitations/" + id + "/guests").session(session).with(csrf())
                .contentType("application/json").content("{\"email\":\" Once@EXAMPLE.com \"}"))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.error").value("이미 받는 분으로 등록된 이메일이에요."));
        assertTrue(mailbox.sent.isEmpty(), "거절한 추가는 메일을 보내지 않습니다");

        mvc.perform(post("/api/links/invitations/" + id + "/guests/bulk").session(session).with(csrf())
                .contentType("application/json")
                .content("{\"notify\":false,\"rows\":[{\"email\":\"new@example.com\"},{\"email\":\"ONCE@example.com\"},"
                    + "{\"email\":\"New@example.com\"}]}"))
            .andExpect(jsonPath("$.issued").value(1))
            .andExpect(jsonPath("$.failed").value(2))
            .andExpect(jsonPath("$.results[0].ok").value(true))
            .andExpect(jsonPath("$.results[1].row").value(2))
            .andExpect(jsonPath("$.results[1].ok").value(false))
            .andExpect(jsonPath("$.results[1].error").value("이미 받는 분으로 등록된 이메일이에요."))
            .andExpect(jsonPath("$.results[2].row").value(3))
            .andExpect(jsonPath("$.results[2].error").value("이미 받는 분으로 등록된 이메일이에요."));

        setRevoked(id, code, true).andExpect(status().isOk());
        mvc.perform(post("/api/links/invitations/" + id + "/guests").session(session).with(csrf())
                .contentType("application/json").content("{\"email\":\"once@example.com\"}"))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.error").value(org.hamcrest.Matchers.containsString("다시 사용")));

        long guestId = guests.findByCode(code).orElseThrow().id;
        mvc.perform(delete("/api/links/invitations/" + id + "/guests/" + guestId).session(session).with(csrf()))
            .andExpect(status().isNoContent());
        addGuest(id, "once@example.com");
        assertEquals(2, guests.findByInvitation(id).size());

        // Another invitation is another guest list.
        addGuest(invitation(""), "once@example.com");
    }

    @Test void anAddressWithAnotherAccountsSlugIsRefusedForAnswersAndPasskeysToo() throws Exception {
        String email = "slugged-" + System.nanoTime() + "@example.com";
        accounts.create(email, PASSWORD, null);
        String slug = "inviter-" + System.nanoTime();
        jdbc.update("UPDATE admin_account SET slug = ? WHERE email = ?", slug, email);
        String other = "other-slugged-" + System.nanoTime() + "@example.com", otherSlug = "other-" + System.nanoTime();
        accounts.create(other, PASSWORD, null);
        jdbc.update("UPDATE admin_account SET slug = ? WHERE email = ?", otherSlug, other);
        session = signedIn(email);
        long id = invitation("");
        JsonNode guest = addGuest(id, "slug-guest@example.com");
        assertTrue(guest.get("url").asText().endsWith("/i/" + slug + "/" + codeOf(guest)), guest.get("url").asText());
        String code = codeOf(guest);
        MockHttpSession browser = openedBy(code);

        for (String wrong : new String[] { otherSlug, "nobody-has-this" }) {
            String base = "/api/links/i/" + wrong + "/" + code;
            mvc.perform(get(base).session(browser)).andExpect(status().isNotFound());
            mvc.perform(post(base + "/rsvp").session(browser).with(csrf())
                    .contentType("application/json").content("{\"answer\":\"ATTENDING\"}"))
                .andExpect(status().isNotFound());
            mvc.perform(post(base + "/passkey/options").session(browser).with(csrf())
                    .contentType("application/json").content("{}"))
                .andExpect(status().isNotFound());
            mvc.perform(post(base + "/passkey/finish").session(browser).with(csrf())
                    .contentType("application/json").content("{}"))
                .andExpect(status().isNotFound());
        }
        assertNull(guests.findByCode(code).orElseThrow().rsvp, "잘못된 주소로는 응답이 기록되지 않습니다");

        // The right slug, and no slug at all, answer as before.
        String right = "/api/links/i/" + slug + "/" + code;
        assertEquals("ATTENDING", json(mvc.perform(post(right + "/rsvp").session(browser).with(csrf())
                .contentType("application/json").content("{\"answer\":\"ATTENDING\"}"))
            .andExpect(status().isOk())).get("rsvp").asText());
        assertEquals("DECLINED", json(answer(browser, code, "DECLINED").andExpect(status().isOk())).get("rsvp").asText());
        mvc.perform(post(right + "/passkey/options").session(new MockHttpSession()).with(csrf())
                .contentType("application/json").content("{}"))
            .andExpect(status().isOk());
        mvc.perform(post("/api/links/i/" + code + "/passkey/options").session(new MockHttpSession()).with(csrf())
                .contentType("application/json").content("{}"))
            .andExpect(status().isOk());
    }
}
