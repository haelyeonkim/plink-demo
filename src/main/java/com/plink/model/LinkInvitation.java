package com.plink.model;

import java.sql.Timestamp;

/**
 * The event a protected link invites its recipients to. One per link: every address issued
 * under the link carries it, and each recipient answers for themselves.
 */
public class LinkInvitation {
    public long linkId;
    public String eventTitle, place, message;
    /** Optional details: free text, except admission (FIRST_COME or LOTTERY) and notices (one per line). */
    public String duration, fee, admission, notices, contact;
    /** How many guests it takes, or null for no limit. */
    public Integer capacity;
    public Timestamp startsAt, replyBy, createdAt, updatedAt;

    /** The notes a guest should know, one entry per line. */
    public java.util.List<String> noticeList() {
        if (notices == null || notices.isBlank()) return java.util.List.of();
        return java.util.Arrays.stream(notices.split("\n")).map(String::strip).filter(line -> !line.isEmpty()).toList();
    }

    /** Whether places go to whoever says yes first, up to a set number. */
    public boolean firstComeWithLimit() { return "FIRST_COME".equals(admission) && capacity != null; }

    /** How places are given, as a guest reads it. */
    public String admissionLabel() {
        return "FIRST_COME".equals(admission) ? "선착순" : "LOTTERY".equals(admission) ? "추첨" : null;
    }

    /** Whether answers are still taken at this moment. */
    public boolean open() {
        return replyBy == null || replyBy.after(new Timestamp(System.currentTimeMillis()));
    }
}
