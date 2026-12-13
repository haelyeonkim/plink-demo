package com.plink.service;

import com.plink.model.LinkRecipient;
import com.plink.model.ProtectedLink;
import com.plink.ticket.config.TicketProperties;
import org.junit.jupiter.api.Test;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.TimeZone;

import static org.assertj.core.api.Assertions.assertThat;

/** What a recipient reads about their link, whatever zone the server runs in. */
class LinkServiceMailTest {
    @Test void theExpiryIsWrittenOnTheVenuesClockInWords() {
        TimeZone server = TimeZone.getDefault();
        TimeZone.setDefault(TimeZone.getTimeZone("UTC"));
        try {
            List<String> bodies = new ArrayList<>();
            LinkService links = new LinkService(null, null, null, (to, subject, body) -> bodies.add(body), null,
                new TicketProperties(), null);
            ProtectedLink link = new ProtectedLink();
            link.setTitle("가을 전시");
            // 18:00 in Seoul is 09:00 UTC.
            link.setExpiresAt(Timestamp.from(Instant.parse("2026-05-01T09:00:00Z")));
            LinkRecipient recipient = new LinkRecipient();
            recipient.email = "guest@example.com";

            assertThat(links.notifyRecipient(link, recipient, "https://example.com/s/abc")).isTrue();
            assertThat(bodies.get(0)).contains("2026년 5월 1일 (금) 18:00까지 열 수 있어요.")
                .doesNotContain("09:00").doesNotContain(".0");
        } finally {
            TimeZone.setDefault(server);
        }
    }
}
