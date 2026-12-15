package com.plink.model;

import java.sql.Timestamp;

public class LinkView {
    private Long id;
    private Long linkId;
    private String viewerName;
    private Timestamp viewedAt;
    /** INITIAL_OPEN when the address was opened, PASSKEY_AUTHENTICATED when it was proven. */
    private String eventType;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Long getLinkId() { return linkId; }
    public void setLinkId(Long linkId) { this.linkId = linkId; }

    /** Whose address it was; null once that recipient has been deleted. */
    private Long recipientId;
    public Long getRecipientId() { return recipientId; }
    public void setRecipientId(Long recipientId) { this.recipientId = recipientId; }

    public String getViewerName() { return viewerName; }
    public void setViewerName(String viewerName) { this.viewerName = viewerName; }

    public Timestamp getViewedAt() { return viewedAt; }
    public void setViewedAt(Timestamp viewedAt) { this.viewedAt = viewedAt; }

    public String getEventType() { return eventType; }
    public void setEventType(String eventType) { this.eventType = eventType; }
}
