package com.plink;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.AfterEach;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class MigrationUpgradeTest {
    @TempDir Path legacy;
    private HikariDataSource pool;

    private HikariDataSource dataSource(String url) {
        if (pool == null) {
            pool = new HikariDataSource();
            pool.setJdbcUrl(url);
            pool.setUsername("sa");
            pool.setPassword("");
            pool.setMaximumPoolSize(2);
        }
        return pool;
    }

    @AfterEach void closePool() {
        if (pool != null) pool.close();
    }

    private Flyway flyway(String url, String location) {
        return Flyway.configure().dataSource(dataSource(url)).locations(location).load();
    }

    @Test void upgradesProductionWithoutLosingArtworkOrTestEvents() throws Exception {
        String url = "jdbc:h2:mem:" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1";
        Flyway.configure().dataSource(dataSource(url)).locations("classpath:db/migration")
                .target("32").load().migrate();
        try (var c = dataSource(url).getConnection(); var s = c.createStatement()) {
            s.execute("INSERT INTO link_content(id,owner_sub,title,body) VALUES (1,'owner','Catalog','{}')");
            s.execute("INSERT INTO artwork(id,owner_sub,source_content_id,position,title) VALUES (1,'owner',1,0,'Work')");
            s.execute("INSERT INTO event_session(id,name,starts_at,test_event) VALUES (1,'Rehearsal',CURRENT_TIMESTAMP,TRUE)");
        }
        var current = Flyway.configure().dataSource(dataSource(url)).locations("classpath:db/migration").target("63").load();
        assertThat(current.migrate().migrationsExecuted).isEqualTo(31);
        current.validate();
        try (var c = dataSource(url).getConnection(); var s = c.createStatement()) {
            try (var r = s.executeQuery("SELECT a.title,a.sale_status,a.archived,ca.artwork_id FROM artwork a JOIN content_artwork ca ON ca.artwork_id=a.id")) {
                assertThat(r.next()).isTrue();
                assertThat(r.getString(1)).isEqualTo("Work");
                assertThat(r.getString(2)).isNull();
                assertThat(r.getBoolean(3)).isFalse();
                assertThat(r.getLong(4)).isEqualTo(1);
            }
            try (var r = s.executeQuery("SELECT test_event FROM event_session WHERE id=1")) {
                assertThat(r.next()).isTrue();
                assertThat(r.getBoolean(1)).isTrue();
            }
        }
    }

    @Test void reconcilesLegacyStageAndPreservesSoldStatus() throws Exception {
        Path source = Path.of("src/main/resources/db/migration");
        try (var paths = Files.list(source)) {
            for (Path p : paths.toList()) {
                String name = p.getFileName().toString();
                int version = Integer.parseInt(name.substring(1, name.indexOf("__")));
                if (version == 32 || version >= 35) continue;
                if (name.startsWith("V33__")) name = name.replace("V33__", "V32__");
                else if (name.startsWith("V34__")) name = name.replace("V34__", "V33__");
                Files.copy(p, legacy.resolve(name));
            }
        }
        String url = "jdbc:h2:mem:" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1";
        flyway(url, "filesystem:" + legacy).migrate();
        try (var c = dataSource(url).getConnection(); var s = c.createStatement()) {
            s.execute("INSERT INTO link_content(id,owner_sub,title,body) VALUES (1,'owner','Catalog','{}')");
            s.execute("INSERT INTO artwork(id,owner_sub,source_content_id,position,title,sale_status) VALUES (1,'owner',1,0,'Work','sold')");
            s.execute("INSERT INTO content_artwork(content_id,position,artwork_id) VALUES (1,0,1)");
            s.execute("UPDATE \"flyway_schema_history\" SET \"version\"='34',\"script\"='V34__shared_artwork_status.sql' WHERE \"version\"='33'");
            s.execute("UPDATE \"flyway_schema_history\" SET \"version\"='33',\"script\"='V33__artwork_sale_status.sql' WHERE \"version\"='32'");
        }
        var reconcile = Flyway.configure().dataSource(dataSource(url))
                .locations("classpath:db/migration").outOfOrder(true).target("63").load();
        assertThat(reconcile.migrate().migrationsExecuted).isEqualTo(30);
        Flyway.configure().dataSource(dataSource(url)).locations("classpath:db/migration").target("63").load().validate();
        try (var c = dataSource(url).getConnection(); var s = c.createStatement();
             var r = s.executeQuery("SELECT a.sale_status FROM artwork a JOIN content_artwork ca ON ca.artwork_id=a.id")) {
            assertThat(r.next()).isTrue();
            assertThat(r.getString(1)).isEqualTo("sold");
        }
    }

    @Test void inboxBackfillsExistingHistoryAndRetainsDeletedInvitationRecords() throws Exception {
        String url = "jdbc:h2:mem:" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1";
        Flyway.configure().dataSource(dataSource(url)).locations("classpath:db/migration").target("60").load().migrate();
        try (var c = dataSource(url).getConnection(); var s = c.createStatement()) {
            s.execute("INSERT INTO link_content(id,owner_sub,title,body) VALUES (1,'local:1','Catalog','{}')");
            s.execute("INSERT INTO artwork(id,owner_sub,source_content_id,position,title) VALUES (1,'local:1',1,0,'Work')");
            s.execute("INSERT INTO protected_link(id,short_code,owner_sub,title,content_id) VALUES (1,'inbox','local:1','Delivery',1)");
            s.execute("INSERT INTO holder(id,email,user_handle) VALUES (1,'reader@example.test','reader-handle')");
            s.execute("INSERT INTO link_recipient(id,link_id,short_code,email,holder_id) VALUES (1,1,'reader','reader@example.test',1)");
            s.execute("INSERT INTO artwork_request(id,artwork_id,recipient_id,link_id,recipient_email,artwork_title,purchase_intent) VALUES (1,1,1,1,'reader@example.test','Work',TRUE)");
            s.execute("INSERT INTO artwork_request(id,artwork_id,recipient_id,link_id,recipient_email,artwork_title) VALUES (2,1,2,2,'old@example.test','Work')");
            s.execute("INSERT INTO artwork_request_event(request_id,artwork_id,actor_type,actor_id,action,before_state,after_state,reason,occurred_at) VALUES (1,1,'RECIPIENT','1','INTEREST','{}','{}','',TIMESTAMP '2026-01-01 09:00:00')");
            s.execute("INSERT INTO artwork_request_event(request_id,artwork_id,actor_type,actor_id,action,before_state,after_state,reason,occurred_at) VALUES (1,1,'RECIPIENT','1','PURCHASE','{}','{}','',TIMESTAMP '2026-01-02 09:00:00')");
        }
        var current = Flyway.configure().dataSource(dataSource(url)).locations("classpath:db/migration").target("63").load();
        assertThat(current.migrate().migrationsExecuted).isEqualTo(3); current.validate();
        try (var c = dataSource(url).getConnection(); var s = c.createStatement()) {
            try (var r = s.executeQuery("SELECT * FROM artwork_request WHERE id=1")) {
                assertThat(r.next()).isTrue(); assertThat(r.getString("owner_sub")).isEqualTo("local:1");
                assertThat(r.getLong("holder_id")).isEqualTo(1); assertThat(r.getString("link_title")).isEqualTo("Delivery");
                assertThat(r.getTimestamp("first_requested_at").toLocalDateTime()).isEqualTo(java.time.LocalDateTime.parse("2026-01-01T09:00:00"));
                assertThat(r.getTimestamp("purchase_at").toLocalDateTime()).isEqualTo(java.time.LocalDateTime.parse("2026-01-02T09:00:00"));
            }
            try (var r = s.executeQuery("SELECT * FROM artwork_request WHERE id=2")) {
                assertThat(r.next()).isTrue(); assertThat(r.getString("owner_sub")).isNull();
                assertThat(r.getTimestamp("requested_at")).isNotNull();
            }
        }
    }

    @Test void retryBackfillKeepsOnlyTheLatestCancellationRefusal() throws Exception {
        String url = "jdbc:h2:mem:" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1";
        Flyway.configure().dataSource(dataSource(url)).locations("classpath:db/migration").target("61").load().migrate();
        try (var c = dataSource(url).getConnection(); var s = c.createStatement()) {
            s.execute("INSERT INTO link_content(id,owner_sub,title,body) VALUES (1,'local:1','Catalog','{}')");
            s.execute("INSERT INTO artwork(id,owner_sub,source_content_id,position,title) VALUES (1,'local:1',1,0,'Work')");
            s.execute("INSERT INTO artwork(id,owner_sub,source_content_id,position,title) VALUES (2,'local:1',1,1,'Other')");
            s.execute("INSERT INTO artwork_request(id,artwork_id,recipient_id,link_id,recipient_email,artwork_title,purchased) VALUES (1,1,1,1,'a@example.test','Work',TRUE)");
            s.execute("INSERT INTO artwork_request(id,artwork_id,recipient_id,link_id,recipient_email,artwork_title,purchased) VALUES (2,2,1,1,'a@example.test','Other',TRUE)");
            // 1: sold, cancellation refused. 2: refused once, then sold again afterwards.
            for (String row : new String[] {"(1,1,'SELL')", "(1,1,'KEEP_SALE')", "(2,2,'KEEP_SALE')", "(2,2,'SELL')"})
                s.execute("INSERT INTO artwork_request_event(request_id,artwork_id,action,actor_type,actor_id,before_state,after_state,reason) VALUES "
                    + row.replace(")", ",'ADMIN','1','{}','{}','')"));
        }
        assertThat(Flyway.configure().dataSource(dataSource(url)).locations("classpath:db/migration").target("63").load().migrate().migrationsExecuted).isEqualTo(2);
        try (var c = dataSource(url).getConnection(); var s = c.createStatement();
             var r = s.executeQuery("SELECT id, cancel_rejected, inquiry_pending FROM artwork_request ORDER BY id")) {
            assertThat(r.next()).isTrue(); assertThat(r.getBoolean(2)).isTrue(); assertThat(r.getBoolean(3)).isFalse();
            assertThat(r.next()).isTrue(); assertThat(r.getBoolean(2)).isFalse();
        }
    }
}
