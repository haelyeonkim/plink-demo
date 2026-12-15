package com.plink.ticket.model;

import java.sql.Timestamp;

public class Ticket {
    public long id, sessionId;
    public Long holderId;
    public String ticketRef, seat, tier, status, issuedToEmail, holderEmail, phone, deliveredVia;
    /** The URL token as issued, sealed. Null for tickets issued before it was kept. */
    public String tokenCipher;
    /** The organiser's own fields, as JSON. Seat and tier keep their own columns. */
    public String attributes;
    public Timestamp boundAt, claimExpiresAt, createdAt, deliveredAt;
    /** When the ticket was first registered; kept through recovery, which clears the rest. */
    public Timestamp firstBoundAt;
    public int reissueCount;
    /** The ticket whose holder invited this one; null once that ticket is deleted. */
    public Long invitedBy;
    /** Issued on a holder's invitation: it never invites in turn, even once unlinked. */
    public boolean invitee;
    /** Invites this holder has taken back; capped, so cancelling cannot become a way to send mail. */
    public int invitesCancelled;
    /** The organiser's invite count for this ticket alone; null follows its tier. */
    public Integer inviteQuota;
    /** What the inviter calls this invitee in the group; null shows the masked address. */
    public String inviteName;
    /** How often the inviter has mailed this unregistered invite again, and when last. */
    public int inviteResends;
    public Timestamp inviteResentAt;
    /** The days this ticket admits, by its pass; null admits every day of the event. */
    public Long passId;
    /** What it sold for, as recorded; null when nothing was. */
    public Long priceAmount;

    public boolean bound() { return "BOUND".equals(status); }

    /** Claimed means a person is attached, whatever device they used. */
    public boolean claimed() { return holderId != null; }
    public boolean revoked() { return "REVOKED".equals(status); }
}
