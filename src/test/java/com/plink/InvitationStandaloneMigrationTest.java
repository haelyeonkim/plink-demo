package com.plink;

import com.zaxxer.hikari.HikariDataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** A link's invitation becomes an invitation of its own, with the link as its material and its recipients as guests. */
class InvitationStandaloneMigrationTest {
    private HikariDataSource source;
    @AfterEach void close() { if (source != null) source.close(); }

    @Test
    void aLinksInvitationAndItsAnswersMoveOver() {
        source = new HikariDataSource();
        source.setJdbcUrl("jdbc:h2:mem:" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1");
        source.setUsername("sa"); source.setPassword(""); source.setMaximumPoolSize(2);
        Flyway.configure().dataSource(source).locations("classpath:db/migration").target("72").load().migrate();
        var jdbc = new JdbcTemplate(source);
        jdbc.update("INSERT INTO protected_link(id, short_code, owner_sub, original_url, title) VALUES (1, 'L1', 'local:7', 'https://example.com', '제안서')");
        jdbc.update("INSERT INTO protected_link(id, short_code, owner_sub, original_url, title) VALUES (2, 'L2', 'local:7', 'https://example.com', '초대 없음')");
        jdbc.update("INSERT INTO holder(id, email, user_handle) VALUES (1, 'a@example.com', 'handle-a')");
        jdbc.update("INSERT INTO link_invitation(link_id, event_title, place, admission, capacity) VALUES (1, '프리뷰', '성수', 'FIRST_COME', 10)");
        jdbc.update("INSERT INTO link_recipient(id, link_id, short_code, email, status, holder_id, rsvp, rsvp_at) "
            + "VALUES (1, 1, 'CODE-A', 'a@example.com', 'BOUND', 1, 'ATTENDING', CURRENT_TIMESTAMP)");
        jdbc.update("INSERT INTO link_recipient(id, link_id, short_code, email, status) VALUES (2, 1, 'CODE-B', 'b@example.com', 'ISSUED')");
        jdbc.update("INSERT INTO link_recipient(id, link_id, short_code, email, status) VALUES (3, 2, 'CODE-C', 'c@example.com', 'ISSUED')");

        Flyway.configure().dataSource(source).locations("classpath:db/migration").load().migrate();

        Map<String, Object> invitation = jdbc.queryForMap("SELECT * FROM invitation");
        assertThat(invitation.get("OWNER_SUB")).isEqualTo("local:7");
        assertThat(((Number) invitation.get("LINK_ID")).longValue()).isEqualTo(1L);
        assertThat(invitation.get("EVENT_TITLE")).isEqualTo("프리뷰");
        assertThat(((Number) invitation.get("CAPACITY")).intValue()).isEqualTo(10);
        assertThat(jdbc.queryForList("SELECT short_code || ':' || COALESCE(rsvp, '-') || ':' || link_recipient_id "
            + "FROM invitation_guest ORDER BY short_code", String.class))
            .containsExactly("CODE-A:ATTENDING:1", "CODE-B:-:2");
        assertThat(jdbc.queryForObject("SELECT holder_id FROM invitation_guest WHERE short_code = 'CODE-A'", Long.class)).isEqualTo(1L);
        // The link's own recipients stay as they were, without the answer columns.
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM link_recipient", Integer.class)).isEqualTo(3);
    }
}
