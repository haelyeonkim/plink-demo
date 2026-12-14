package com.plink.model;

import java.sql.Timestamp;

/** One person invited, with their own address, passkey and answer. */
public class InvitationGuest {
    public long id;
    public long invitationId;
    public String shortCode, email, label, status;
    public Long holderId;
    /** Their own address on the invitation's material, when it has any. */
    public Long linkRecipientId;
    /** ATTENDING, DECLINED, or null before they answer. */
    public String rsvp;
    public Timestamp rsvpAt, openedAt, claimedAt, createdAt;

    public boolean revoked() { return "REVOKED".equals(status); }
    public boolean claimed() { return holderId != null; }
}
