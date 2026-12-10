package com.plink.account;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpStatusCode;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.function.IntFunction;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.verify;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// Isolated from ./.env: the suite must not depend on whichever origin or secret a
// developer happens to have configured locally.
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:adminlogintest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.config.import=", "plink.admin.email=", "plink.admin.password=", "plink.auth.base-url=http://localhost:3000",
    // Stated, not inherited: a developer's .env may turn the per-client cap off (0), and the
    // parallel sweep below is about that cap.
    "plink.admin.max-failures-per-client=20"})
@AutoConfigureMockMvc
class AdminLoginTest {

    @Autowired MockMvc mvc;
    @Autowired AdminAccountService accounts;
    @Autowired AdminAccountRepository repository;
    @MockitoSpyBean PasswordEncoder encoder;

    private static final String EMAIL = "owner@example.com";
    private static final String PASSWORD = "a-long-enough-password";

    @BeforeEach void createAccount() {
        if (repository.findByEmail(EMAIL).isEmpty()) {
            accounts.create(EMAIL, PASSWORD, "운영자");
        }
        repository.findByEmail(EMAIL).ifPresent(account -> repository.recordSuccess(account.id));
    }

    private String body(String email, String password) {
        return "{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}";
    }

    @Test void aCorrectPasswordSignsIn() throws Exception {
        mvc.perform(post("/api/auth/login").session(new MockHttpSession()).with(csrf())
                .contentType("application/json").content(body(EMAIL, PASSWORD)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.email").value(EMAIL));
    }

    @Test void theStoredPasswordIsAHashNotThePassword() {
        AdminAccount account = repository.findByEmail(EMAIL).orElseThrow();
        assertNotEquals(PASSWORD, account.passwordHash);
        assertTrue(account.passwordHash.startsWith("$2"), "BCrypt 해시여야 합니다");
    }

    @Test void anUnknownAddressAndAWrongPasswordAnswerTheSame() throws Exception {
        String wrongPassword = mvc.perform(post("/api/auth/login").with(csrf())
                .contentType("application/json").content(body(EMAIL, "not-the-password")))
            .andExpect(status().isUnauthorized()).andReturn().getResponse().getContentAsString();
        String unknownEmail = mvc.perform(post("/api/auth/login").with(csrf())
                .contentType("application/json").content(body("nobody@example.com", PASSWORD)))
            .andExpect(status().isUnauthorized()).andReturn().getResponse().getContentAsString();
        assertEquals(wrongPassword, unknownEmail, "어느 쪽이 틀렸는지 알려주면 계정 존재가 드러납니다");
    }

    @Test void repeatedFailuresLockTheAccount() throws Exception {
        String email = "lockme@example.com";
        accounts.create(email, PASSWORD, null);
        for (int i = 0; i < AdminAccountService.MAX_FAILURES; i++) {
            mvc.perform(post("/api/auth/login").with(csrf())
                    .contentType("application/json").content(body(email, "wrong")))
                .andExpect(status().isUnauthorized());
        }
        // Even the right password waits out the lockout.
        mvc.perform(post("/api/auth/login").with(csrf())
                .contentType("application/json").content(body(email, PASSWORD)))
            .andExpect(status().isTooManyRequests());
    }

    @Test void signingInGivesTheSessionAccessToTheConsole() throws Exception {
        MockHttpSession session = new MockHttpSession();
        mvc.perform(get("/api/admin/sessions").session(session)).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/login").session(session).with(csrf())
                .contentType("application/json").content(body(EMAIL, PASSWORD)))
            .andExpect(status().isOk());
        mvc.perform(get("/api/admin/sessions").session(session)).andExpect(status().isOk());
        mvc.perform(get("/api/links").session(session)).andExpect(status().isOk());
    }

    @Test void loginStillRequiresTheCsrfToken() throws Exception {
        mvc.perform(post("/api/auth/login").contentType("application/json").content(body(EMAIL, PASSWORD)))
            .andExpect(status().isForbidden());
    }

    @Test void shortPasswordsAreRefusedAtCreation() {
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
            () -> accounts.create("short@example.com", "short", null));
    }

    @Test void bootstrapCreatesThenResetsTheSameAccount() {
        accounts.bootstrap("boot@example.com", "first-password-long");
        AdminAccount created = repository.findByEmail("boot@example.com").orElseThrow();
        accounts.bootstrap("boot@example.com", "second-password-long");
        AdminAccount reset = repository.findByEmail("boot@example.com").orElseThrow();
        assertEquals(created.id, reset.id, "같은 계정을 재사용합니다");
        assertNotEquals(created.passwordHash, reset.passwordHash, "비밀번호는 갱신됩니다");
    }

    @Test void aLocalAdministratorOwnsTheLinksTheyCreate() throws Exception {
        MockHttpSession session = new MockHttpSession();
        mvc.perform(post("/api/auth/login").session(session).with(csrf())
                .contentType("application/json").content(body(EMAIL, PASSWORD))).andExpect(status().isOk());
        mvc.perform(post("/api/links").session(session).with(csrf()).contentType("application/json")
                .content("{\"originalUrl\":\"https://example.com\",\"title\":\"내 링크\"}"))
            .andExpect(status().isCreated());
        mvc.perform(get("/api/links").session(session))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[0].title").value("내 링크"));
    }

    /**
     * Signs in from many threads at once, each try with its own client address and email
     * as given, and returns the status each one ended in.
     */
    private List<Integer> race(int tries, IntFunction<String> email, IntFunction<String> client) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(tries);
        CountDownLatch start = new CountDownLatch(1);
        try {
            List<Future<Integer>> results = new ArrayList<>();
            for (int i = 0; i < tries; i++) {
                int n = i;
                results.add(pool.submit(() -> {
                    MockHttpServletRequest request = new MockHttpServletRequest();
                    request.setRemoteAddr(client.apply(n));
                    start.await();
                    try {
                        accounts.signIn(email.apply(n), "not-the-password", request, new MockHttpServletResponse());
                        return 200;
                    } catch (ResponseStatusException refused) {
                        HttpStatusCode status = refused.getStatusCode();
                        return status.value();
                    }
                }));
            }
            start.countDown();
            List<Integer> statuses = new ArrayList<>();
            for (Future<Integer> result : results) statuses.add(result.get());
            return statuses;
        } finally {
            pool.shutdownNow();
        }
    }

    /**
     * Forty wrong passwords sent at once: only as many as the lockout allows reach the
     * comparison, the rest are turned away before it. Counting after the comparison let
     * all forty read "no failures yet".
     */
    @Test void parallelGuessesStopAtTheLockout() throws Exception {
        String email = "parallel@example.com";
        accounts.create(email, PASSWORD, null);
        List<Integer> statuses = race(40, n -> email, n -> "10.1.0.1");
        assertEquals(AdminAccountService.MAX_FAILURES, statuses.stream().filter(s -> s == 401).count(), statuses.toString());
        assertEquals(40 - AdminAccountService.MAX_FAILURES, statuses.stream().filter(s -> s == 429).count());
    }

    /** The same for the cap a client has across every account, guessing a different address each time. */
    @Test void parallelGuessesAcrossAccountsStopAtTheClientCap() throws Exception {
        List<Integer> statuses = race(40, n -> "sweep" + n + "@example.com", n -> "10.1.0.2");
        assertEquals(AdminAccountService.MAX_CLIENT_FAILURES, statuses.stream().filter(s -> s == 401).count(),
            statuses.toString());
        assertEquals(40 - AdminAccountService.MAX_CLIENT_FAILURES, statuses.stream().filter(s -> s == 429).count());
    }

    /** An address with no account is still put through BCrypt, so the time taken does not tell. */
    @Test void anUnknownAddressCostsAPasswordComparison() throws Exception {
        clearInvocations(encoder);
        mvc.perform(post("/api/auth/login").with(csrf())
                .contentType("application/json").content(body("nobody-timed@example.com", "some-password")))
            .andExpect(status().isUnauthorized());
        verify(encoder, atLeastOnce()).matches(eq("some-password"), any());
    }
}
