package com.plink.account;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** The raw service log opens to developers - owners the configuration names - and nobody else. */
// Isolated from ./.env: the suite must not depend on a developer's local configuration.
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:developerlogstest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.config.import=", "plink.admin.email=", "plink.admin.password=", "plink.auth.base-url=http://localhost:3000",
    "plink.admin.developers=Dev@Example.com, listed-not-owner@example.com"})
@AutoConfigureMockMvc
class DeveloperLogsTest {
    @Autowired MockMvc mvc;
    @Autowired AdminAccountService accounts;
    @Autowired AdminAccountRepository repository;

    private static final String PASSWORD = "a-long-enough-password";
    private static final String[] LOG_READS = {
        "/api/admin/data/logs", "/api/admin/data/categories", "/api/admin/data/views" };

    private void ensure(String email, boolean owner) {
        repository.findByEmail(email).ifPresentOrElse(account -> {
            repository.updatePermissions(account.id, true, true, owner);
            repository.recordSuccess(account.id);
        }, () -> accounts.create(email, PASSWORD, null, true, true, owner));
    }

    private MockHttpSession signIn(String email) throws Exception {
        MockHttpSession session = new MockHttpSession();
        mvc.perform(post("/api/auth/login").session(session).with(csrf())
                .contentType("application/json")
                .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
            .andExpect(status().isOk());
        return session;
    }

    @BeforeEach void accountsExist() {
        ensure("dev@example.com", true);
        ensure("owner@example.com", true);
        ensure("listed-not-owner@example.com", false);
    }

    @Test void aListedOwnerReadsTheLog() throws Exception {
        MockHttpSession session = signIn("dev@example.com");
        for (String path : LOG_READS) mvc.perform(get(path).session(session)).andExpect(status().isOk());
        mvc.perform(get("/api/auth/session").session(session))
            .andExpect(jsonPath("$.user.canAccounts").value(true))
            .andExpect(jsonPath("$.user.canDevelop").value(true));
    }

    @Test void anOwnerNotListedKeepsTheNumbersAndExportsButNotTheLog() throws Exception {
        MockHttpSession session = signIn("owner@example.com");
        mvc.perform(get("/api/admin/data/overview").session(session)).andExpect(status().isOk());
        mvc.perform(get("/api/admin/data/exports").session(session)).andExpect(status().isOk());
        for (String path : LOG_READS) mvc.perform(get(path).session(session)).andExpect(status().isForbidden());
        mvc.perform(post("/api/admin/data/views").session(session).with(csrf())
                .contentType("application/json").content("{\"name\":\"x\",\"filters\":{}}"))
            .andExpect(status().isForbidden());
        mvc.perform(get("/api/auth/session").session(session))
            .andExpect(jsonPath("$.user.canDevelop").value(false));
    }

    @Test void beingListedIsNotEnoughWithoutBeingAnOwner() throws Exception {
        MockHttpSession session = signIn("listed-not-owner@example.com");
        mvc.perform(get("/api/admin/data/logs").session(session)).andExpect(status().isForbidden());
        mvc.perform(get("/api/auth/session").session(session))
            .andExpect(jsonPath("$.user.canDevelop").value(false));
    }

    @Test void losingOwnershipTakesTheLogAwayFromAnOpenSession() throws Exception {
        MockHttpSession session = signIn("dev@example.com");
        mvc.perform(get("/api/admin/data/logs").session(session)).andExpect(status().isOk());
        repository.findByEmail("dev@example.com").ifPresent(account -> repository.updatePermissions(account.id, true, true, false));
        mvc.perform(get("/api/admin/data/logs").session(session)).andExpect(status().isForbidden());
    }

    @Test void withNoListTheBootstrapAdministratorIsTheDeveloper() {
        var account = new AdminAccount();
        account.email = "boot@example.com"; account.owner = true;
        org.junit.jupiter.api.Assertions.assertTrue(new Developers("", "Boot@Example.com").of(account));
        org.junit.jupiter.api.Assertions.assertFalse(new Developers("someone@example.com", "boot@example.com").of(account));
        org.junit.jupiter.api.Assertions.assertFalse(new Developers("", "").of(account));
    }
}
