package com.plink.repository;

import com.plink.activity.Activity;
import com.plink.activity.ActivityLog;
import com.plink.model.LinkView;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public class LinkViewRepository {
    private final JdbcTemplate jdbc;

    private static final RowMapper<LinkView> ROW_MAPPER = (rs, rowNum) -> {
        LinkView view = new LinkView();
        view.setId(rs.getLong("id"));
        view.setLinkId(rs.getLong("link_id"));
        view.setRecipientId(rs.getObject("recipient_id", Long.class));
        view.setViewerName(rs.getString("viewer_name"));
        view.setViewedAt(rs.getTimestamp("viewed_at"));
        view.setEventType(rs.getString("event_type"));
        return view;
    };

    public LinkViewRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<LinkView> findByLinkId(Long linkId) {
        return jdbc.query(
                "SELECT * FROM link_view WHERE link_id = ? ORDER BY viewed_at DESC",
                ROW_MAPPER, linkId);
    }

    static final int MAX_VIEWER_NAME = 100;

    public void save(Long linkId, Long recipientId, String viewerName) {
        save(linkId, recipientId, viewerName, "PASSKEY_AUTHENTICATED");
    }

    public void save(Long linkId, Long recipientId, String viewerName, String eventType) {
        // viewer_name is VARCHAR(100); a masked address on a long domain must not fail the
        // passkey finish it is recorded in, and with it the recipient's way in.
        viewerName = com.plink.service.ArtworkFields.truncate(viewerName, MAX_VIEWER_NAME);
        jdbc.update("INSERT INTO link_view (link_id, recipient_id, viewer_name, event_type) "
                + "VALUES (?, ?, ?, ?)", linkId, recipientId, viewerName, eventType);
        ActivityLog.emit(Activity.of(Activity.LINK, "link." + String.valueOf(eventType).toLowerCase())
            .summary(viewerName).put("link", linkId).put("recipient", recipientId).put("viewer", viewerName));
    }

    /**
     * Records that an address was opened, once. Every later visit before registration is
     * the same person finding the message again, and a row per refresh would bury the
     * one fact the sender wants: it arrived.
     */
    public void saveInitialOpen(Long linkId, Long recipientId, String viewerName) {
        Integer seen = jdbc.queryForObject(
            "SELECT COUNT(*) FROM link_view WHERE recipient_id = ? AND event_type = 'INITIAL_OPEN'",
            Integer.class, recipientId);
        if (seen == null || seen == 0) save(linkId, recipientId, viewerName, "INITIAL_OPEN");
    }
}
