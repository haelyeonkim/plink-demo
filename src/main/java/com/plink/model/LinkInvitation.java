package com.plink.model;

import java.sql.Timestamp;

/**
 * The event a protected link invites its recipients to. One per link: every address issued
 * under the link carries it, and each recipient answers for themselves.
 */
public class LinkInvitation {
    public long linkId;
    public String eventTitle, place, message;
    public Timestamp startsAt, replyBy, createdAt, updatedAt;

    /** Whether answers are still taken at this moment. */
    public boolean open() {
        return replyBy == null || replyBy.after(new Timestamp(System.currentTimeMillis()));
    }
}
