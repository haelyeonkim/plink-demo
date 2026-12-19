package com.plink.account;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.concurrent.atomic.AtomicInteger;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * A session is only as good as the account behind it is now, and sign-in failures are
 * held against whoever is failing rather than against the account.
 */
// Isolated from ./.env: the suite must not depend on a developer's local configuration.
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:adminsessiontest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.config.import=", "plink.admin.email=", "plink.admin.password=",
    "plink.auth.base-url=http://localhost:3000"})
@AutoConfigureMockMvc
class AdminSessionTest {

    @Autowired MockMvc mvc;
    @Autowired AdminAccountService accounts;
    @Autowired AdminAccountRepository repository;

    private static final String PASSWORD = "a-long-enough-password";
    private static final AtomicInteger SEQUENCE = new AtomicInteger();

    private long owner() {
        return repository.findByEmail("session-owner@example.com").map(account -> account.id)
            .orElseGet(() -> accounts.create("session-owner@example.com", PASSWORD, null, true, true, true));
    }

    private String fresh(boolean links, boolean tickets) {
        String email = "staff" + SEQUENCE.incrementAndGet() + "@example.com";
        accounts.create(email, PASSWORD, null, links, tickets, false);
        return email;
    }

    private static RequestPostProcessor from(String address) {
        return request -> { request.setRemoteAddr(address); return request; };
    }

    private MockHttpSession signIn(String email) throws Exception {
        MockHttpSession session = new MockHttpSession();
        mvc.perform(post("/api/auth/login").session(session).with(csrf()).contentType("application/json")
                .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
            .andExpect(status().isOk());
        return session;
    }

    @Test void takingAPermissionAwayReachesASessionAlreadyOpen() throws Exception {
        String email = fresh(true, true);
        MockHttpSession session = signIn(email);
        mvc.perform(get("/api/links").session(session)).andExpect(status().isOk());

        accounts.updatePermissions(owner(), repository.findByEmail(email).orElseThrow().id, false, true, false);
        mvc.perform(get("/api/links").session(session)).andExpect(status().isForbidden());
        // The rest of what the account may still do keeps working without signing in again.
        mvc.perform(get("/api/admin/sessions").session(session)).andExpect(status().isOk());
    }

    @Test void aDeletedAccountsSessionEnds() throws Exception {
        String email = fresh(true, true);
        MockHttpSession session = signIn(email);
        accounts.delete(owner(), repository.findByEmail(email).orElseThrow().id);
        mvc.perform(get("/api/links").session(session)).andExpect(status().isUnauthorized());
    }

    @Test void aPasswordResetEndsSessionsThatProvedTheOldOne() throws Exception {
        String email = fresh(true, true);
        MockHttpSession session = signIn(email);
        accounts.resetPassword(owner(), repository.findByEmail(email).orElseThrow().id, "a-brand-new-password");
        mvc.perform(get("/api/links").session(session)).andExpect(status().isUnauthorized());
    }

    @Test void changingYourOwnPasswordKeepsThisSession() throws Exception {
        String email = fresh(true, true);
        MockHttpSession session = signIn(email);
        MockHttpSession elsewhere = signIn(email);
        mvc.perform(post("/api/auth/password").session(session).with(csrf()).contentType("application/json")
                .content("{\"currentPassword\":\"" + PASSWORD + "\",\"newPassword\":\"another-long-password\"}"))
            .andExpect(status().isOk());
        mvc.perform(get("/api/links").session(session)).andExpect(status().isOk());
        mvc.perform(get("/api/links").session(elsewhere)).andExpect(status().isUnauthorized());
    }

    /**
     * A session taken over cannot guess the current password without end: after as many
     * wrong tries as sign-in allows, even the right one waits - from any address. A
     * missing current password is a bad request, not a server error.
     */
    @Test void guessingTheCurrentPasswordIsCutOff() throws Exception {
        String email = fresh(true, true);
        MockHttpSession session = signIn(email);
        mvc.perform(post("/api/auth/password").session(session).with(csrf()).contentType("application/json")
                .content("{\"newPassword\":\"another-long-password\"}"))
            .andExpect(status().isBadRequest());
        for (int i = 0; i < AdminAccountService.MAX_FAILURES; i++) {
            mvc.perform(post("/api/auth/password").session(session).with(csrf()).with(from("203.0.113." + (50 + i)))
                    .contentType("application/json")
                    .content("{\"currentPassword\":\"guess-" + i + "\",\"newPassword\":\"another-long-password\"}"))
                .andExpect(status().isForbidden());
        }
        mvc.perform(post("/api/auth/password").session(session).with(csrf()).with(from("198.51.100.99"))
                .contentType("application/json")
                .content("{\"currentPassword\":\"" + PASSWORD + "\",\"newPassword\":\"another-long-password\"}"))
            .andExpect(status().isTooManyRequests());
        // Nothing was changed: the old password still signs in.
        mvc.perform(get("/api/links").session(signIn(email))).andExpect(status().isOk());
    }

    /** A wrong try or two before the right one does not hold the next change back. */
    @Test void theRightCurrentPasswordClearsEarlierMistakes() throws Exception {
        String email = fresh(true, true);
        MockHttpSession session = signIn(email);
        for (int i = 0; i < AdminAccountService.MAX_FAILURES - 1; i++) {
            mvc.perform(post("/api/auth/password").session(session).with(csrf()).contentType("application/json")
                    .content("{\"currentPassword\":\"typo-" + i + "\",\"newPassword\":\"another-long-password\"}"))
                .andExpect(status().isForbidden());
        }
        mvc.perform(post("/api/auth/password").session(session).with(csrf()).contentType("application/json")
                .content("{\"currentPassword\":\"" + PASSWORD + "\",\"newPassword\":\"another-long-password\"}"))
            .andExpect(status().isOk());
        mvc.perform(post("/api/auth/password").session(session).with(csrf()).contentType("application/json")
                .content("{\"currentPassword\":\"wrong-again\",\"newPassword\":\"yet-another-password\"}"))
            .andExpect(status().isForbidden());
        mvc.perform(post("/api/auth/password").session(session).with(csrf()).contentType("application/json")
                .content("{\"currentPassword\":\"another-long-password\",\"newPassword\":\"yet-another-password\"}"))
            .andExpect(status().isOk());
    }

    @Test void failuresFromElsewhereDoNotLockTheOwnerOut() throws Exception {
        String email = fresh(true, true);
        for (int i = 0; i < AdminAccountService.MAX_FAILURES; i++) {
            mvc.perform(post("/api/auth/login").with(csrf()).with(from("203.0.113.7"))
                    .contentType("application/json").content("{\"email\":\"" + email + "\",\"password\":\"wrong\"}"))
                .andExpect(status().isUnauthorized());
        }
        mvc.perform(post("/api/auth/login").with(csrf()).with(from("203.0.113.7")).contentType("application/json")
                .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
            .andExpect(status().isTooManyRequests());
        mvc.perform(post("/api/auth/login").with(csrf()).with(from("198.51.100.20")).contentType("application/json")
                .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
            .andExpect(status().isOk());
    }

    @Test void signingInIssuesANewCsrfToken() throws Exception {
        String email = fresh(true, true);
        MockHttpSession session = new MockHttpSession();
        ObjectMapper mapper = new ObjectMapper();
        JsonNode before = mapper.readTree(mvc.perform(get("/api/auth/session").session(session))
            .andReturn().getResponse().getContentAsString());
        String header = before.get("csrfHeader").asText();
        String token = before.get("csrfToken").asText();
        mvc.perform(post("/api/auth/login").session(session).header(header, token)
                .contentType("application/json")
                .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
            .andExpect(status().isOk());
        // A token read before sign-in no longer works after it.
        mvc.perform(post("/api/links").session(session).header(header, token).contentType("application/json")
                .content("{\"originalUrl\":\"https://example.com\"}"))
            .andExpect(status().isForbidden());
        String after = mapper.readTree(mvc.perform(get("/api/auth/session").session(session))
            .andReturn().getResponse().getContentAsString()).get("csrfToken").asText();
        mvc.perform(post("/api/links").session(session).header(header, after).contentType("application/json")
                .content("{\"originalUrl\":\"https://example.com\"}"))
            .andExpect(status().isCreated());
    }

    private String ownerEmail() {
        owner();
        return "session-owner@example.com";
    }

    private org.springframework.test.web.servlet.ResultActions login(String email, String password, String client)
            throws Exception {
        return mvc.perform(post("/api/auth/login").with(csrf()).with(from(client)).contentType("application/json")
            .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}"));
    }

    /**
     * The owner's reset is for somebody else. Their own password goes through the change
     * that asks for the current one; otherwise a stolen owner session could set a password
     * without knowing the old one, past its limit.
     */
    @Test void anOwnerCannotResetTheirOwnPasswordWithoutTheCurrentOne() throws Exception {
        long me = owner();
        MockHttpSession session = signIn(ownerEmail());
        mvc.perform(post("/api/accounts/" + me + "/password").session(session).with(csrf())
                .contentType("application/json").content("{\"newPassword\":\"taken-over-password\"}"))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.error").value("본인 비밀번호는 현재 비밀번호를 확인한 뒤 바꿔 주세요."));
        // Nothing changed: the session goes on and the old password still signs in.
        mvc.perform(get("/api/accounts").session(session)).andExpect(status().isOk());
        signIn(ownerEmail());
        // Somebody else's is still the owner's to reset.
        String staff = fresh(true, true);
        mvc.perform(post("/api/accounts/" + repository.findByEmail(staff).orElseThrow().id + "/password")
                .session(session).with(csrf()).contentType("application/json")
                .content("{\"newPassword\":\"a-brand-new-password\"}"))
            .andExpect(status().isOk());
    }

    /**
     * Somebody locked out after too many tries is who a reset is for: the new password works
     * at once, and the account list says who is locked until then.
     */
    @Test void aResetLiftsTheSignInLockTheListShows() throws Exception {
        String email = fresh(true, true);
        long id = repository.findByEmail(email).orElseThrow().id;
        MockHttpSession ownerSession = signIn(ownerEmail());
        String locked = "$[?(@.email == '" + email + "')].locked";
        mvc.perform(get("/api/accounts").session(ownerSession)).andExpect(jsonPath(locked).value(false));
        for (int i = 0; i < AdminAccountService.MAX_FAILURES; i++) {
            login(email, "wrong", "203.0.113.30").andExpect(status().isUnauthorized());
        }
        login(email, PASSWORD, "203.0.113.30").andExpect(status().isTooManyRequests());
        mvc.perform(get("/api/accounts").session(ownerSession)).andExpect(jsonPath(locked).value(true));

        mvc.perform(post("/api/accounts/" + id + "/password").session(ownerSession).with(csrf())
                .contentType("application/json").content("{\"newPassword\":\"a-brand-new-password\"}"))
            .andExpect(status().isOk());
        mvc.perform(get("/api/accounts").session(ownerSession)).andExpect(jsonPath(locked).value(false));
        login(email, "a-brand-new-password", "203.0.113.30").andExpect(status().isOk());
    }

    /** Only that account's lock is lifted, not a similar address's. */
    @Test void aResetLeavesOtherAccountsLocked() throws Exception {
        String email = fresh(true, true);
        String longer = email.replace("@", ".other@");
        accounts.create(longer, PASSWORD, null, true, true, false);
        for (int i = 0; i < AdminAccountService.MAX_FAILURES; i++) {
            login(longer, "wrong", "203.0.113.31").andExpect(status().isUnauthorized());
        }
        accounts.resetPassword(owner(), repository.findByEmail(email).orElseThrow().id, "a-brand-new-password");
        login(longer, PASSWORD, "203.0.113.31").andExpect(status().isTooManyRequests());
    }

    /** A name longer than the column is a reason to fix the form, not a server error. */
    @Test void aNameTooLongIsRefusedWithAReason() throws Exception {
        MockHttpSession session = signIn(ownerEmail());
        String email = "named" + SEQUENCE.incrementAndGet() + "@example.com";
        mvc.perform(post("/api/accounts").session(session).with(csrf()).contentType("application/json")
                .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\",\"displayName\":\""
                    + "가".repeat(101) + "\"}"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.error").value("이름은 100자 이하로 적어 주세요."));
        org.junit.jupiter.api.Assertions.assertTrue(repository.findByEmail(email).isEmpty());
        mvc.perform(post("/api/accounts").session(session).with(csrf()).contentType("application/json")
                .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\",\"displayName\":\"  "
                    + "가".repeat(100) + "  \"}"))
            .andExpect(status().isCreated());
        org.junit.jupiter.api.Assertions.assertEquals("가".repeat(100),
            repository.findByEmail(email).orElseThrow().displayName);
        String tooLong = "a".repeat(250) + "@example.com";
        mvc.perform(post("/api/accounts").session(session).with(csrf()).contentType("application/json")
                .content("{\"email\":\"" + tooLong + "\",\"password\":\"" + PASSWORD + "\"}"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.error").value("이메일은 255자 이하로 적어 주세요."));
    }
}
