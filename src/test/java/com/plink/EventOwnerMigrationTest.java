package com.plink;

import com.zaxxer.hikari.HikariDataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Events made before events had owners go to the first owner account, or failing that the first account. */
class EventOwnerMigrationTest {
    private HikariDataSource source;
    @AfterEach void close() { if (source != null) source.close(); }

    private JdbcTemplate before() {
        source = new HikariDataSource();
        source.setJdbcUrl("jdbc:h2:mem:" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1");
        source.setUsername("sa"); source.setPassword(""); source.setMaximumPoolSize(2);
        Flyway.configure().dataSource(source).locations("classpath:db/migration").target("75").load().migrate();
        JdbcTemplate jdbc = new JdbcTemplate(source);
        jdbc.update("INSERT INTO event_session(id, name, starts_at) VALUES (1, 'Fair', CURRENT_TIMESTAMP)");
        jdbc.update("INSERT INTO event_session(id, name, starts_at) VALUES (2, 'Expo', CURRENT_TIMESTAMP)");
        return jdbc;
    }

    private void account(JdbcTemplate jdbc, long id, boolean owner) {
        jdbc.update("INSERT INTO admin_account(id, email, password_hash, slug, is_owner) VALUES (?, ?, 'x', ?, ?)",
            id, "a" + id + "@example.com", "a" + id, owner);
    }

    private void migrate() {
        Flyway.configure().dataSource(source).locations("classpath:db/migration").load().migrate();
    }

    @Test void existingEventsGoToTheFirstOwnerAccount() {
        JdbcTemplate jdbc = before();
        account(jdbc, 3, false);
        account(jdbc, 7, true);
        account(jdbc, 9, true);
        migrate();
        assertThat(jdbc.queryForList("SELECT owner_sub FROM event_session ORDER BY id", String.class))
            .containsExactly("local:7", "local:7");
    }

    @Test void withNoOwnerAccountTheyGoToTheFirstAccount() {
        JdbcTemplate jdbc = before();
        account(jdbc, 5, false);
        account(jdbc, 4, false);
        migrate();
        assertThat(jdbc.queryForList("SELECT owner_sub FROM event_session ORDER BY id", String.class))
            .containsExactly("local:4", "local:4");
    }

    @Test void withNoAccountAtAllOnlyOwnersWillManageThem() {
        JdbcTemplate jdbc = before();
        migrate();
        assertThat(jdbc.queryForList("SELECT owner_sub FROM event_session ORDER BY id", String.class))
            .containsExactly(null, null);
    }
}
