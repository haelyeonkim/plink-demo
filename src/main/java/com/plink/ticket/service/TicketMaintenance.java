package com.plink.ticket.service;

import com.plink.ticket.repository.AdmissionRepository;
import com.plink.ticket.repository.NonceRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;

/**
 * Spent nonces only need to outlive the freshness window they protect; keeping them
 * forever would grow without bound for no security gain.
 */
@Configuration
@EnableScheduling
public class TicketMaintenance {
    private static final Logger log = LoggerFactory.getLogger(TicketMaintenance.class);
    private final NonceRepository nonces;
    private final AdmissionRepository admissions;
    private final com.plink.ticket.repository.TicketRepository tickets;
    private final com.plink.ticket.face.FaceService faces;

    private final com.plink.ticket.config.TicketProperties properties;
    private final com.plink.ticket.live.LiveEvents live;
    private final com.plink.ticket.live.LiveSnapshots snapshots;

    /**
     * One transaction per closed row: the presence change and the ledger row that
     * explains it land together or not at all, and one failing row does not undo the
     * rows before it.
     */
    private final org.springframework.transaction.support.TransactionTemplate transactions;

    public TicketMaintenance(NonceRepository nonces, AdmissionRepository admissions,
            com.plink.ticket.repository.TicketRepository tickets,
            com.plink.ticket.face.FaceService faces,
            com.plink.ticket.config.TicketProperties properties, com.plink.ticket.live.LiveEvents live,
            com.plink.ticket.live.LiveSnapshots snapshots,
            org.springframework.transaction.PlatformTransactionManager transactionManager) {
        this.transactions = new org.springframework.transaction.support.TransactionTemplate(transactionManager);
        this.properties = properties;
        this.live = live;
        this.snapshots = snapshots;
        this.nonces = nonces;
        this.admissions = admissions;
        this.tickets = tickets;
        this.faces = faces;
    }

    /**
     * Face templates are destroyed when the retention window stated in the consent ends.
     * A biometric cannot be reissued, so keeping one a day longer than promised is the
     * kind of debt that never gets paid back.
     */
    @Scheduled(initialDelay = 90_000, fixedDelay = 3_600_000)
    public void purgeExpiredFaceTemplates() {
        int removed = faces.purgeExpired();
        if (removed > 0) log.info("Purged {} face templates past their retention window", removed);
    }

    @Scheduled(initialDelay = 300_000, fixedDelay = 300_000)
    public void purgeSpentNonces() {
        int removed = nonces.purgeBefore(Timestamp.from(Instant.now().minus(10, ChronoUnit.MINUTES)));
        if (removed > 0) log.debug("Purged {} spent QR nonces", removed);
    }

    /**
     * Closes presence rows the AUTO_EXIT policy has given up on. The gate never forgives
     * an unmatched exit on the spot, so this is what keeps live occupancy from drifting
     * upward over a long event.
     */
    @Scheduled(initialDelay = 120_000, fixedDelay = 300_000)
    public void closeStalePresence() {
        Instant now = Instant.now();
        for (java.util.Map<String, Object> row : admissions.autoExitCandidates()) {
            Timestamp insideSince = (Timestamp) row.get("inside_since");
            int threshold = ((Number) row.get("auto_exit_after_minutes")).intValue();
            if (insideSince.toInstant().isAfter(now.minus(threshold, ChronoUnit.MINUTES))) continue;
            long ticketId = ((Number) row.get("ticket_id")).longValue();
            long sessionId = ((Number) row.get("session_id")).longValue();
            // The exit belongs to the day the entry was made, not to whenever this job got
            // round to it. An evening entry given up on after midnight would otherwise
            // leave last night's exit dated this morning, and the holder's first entry of
            // the new day would be measured as a late return - refused under DISABLED or
            // once the grace window had passed. Same day, nothing changes: it is now.
            int hour = ((Number) row.get("day_close_hour")).intValue();
            Instant endOfDay = VenueDay.endOf(insideSince.toInstant(), properties.venueZoneId(), hour);
            Timestamp exitAt = now.isAfter(endOfDay) ? Timestamp.from(endOfDay) : null;
            if (!closeEntry(ticketId, sessionId, insideSince, exitAt, "AUTO_EXIT 정책에 따른 자동 정리")) continue;
            announce(sessionId, ticketId);
            log.info("Auto-exited ticket {} after {} minutes inside", ticketId, threshold);
        }
    }

    /**
     * Closes yesterday's open entries in events that asked for it. Runs every few
     * minutes, so the day closes shortly after the venue's turn of the day rather than at
     * the holder's next scan - which may never come.
     */
    @Scheduled(initialDelay = 150_000, fixedDelay = 300_000)
    public void closeYesterday() {
        Instant now = Instant.now();
        java.time.ZoneId zone = properties.venueZoneId();
        java.util.Set<Long> touched = new java.util.HashSet<>();
        for (java.util.Map<String, Object> row : admissions.dayCloseCandidates()) {
            Timestamp insideSince = (Timestamp) row.get("inside_since");
            int hour = ((Number) row.get("day_close_hour")).intValue();
            if (!VenueDay.changed(insideSince.toInstant(), now, zone, hour)) continue;
            long ticketId = ((Number) row.get("ticket_id")).longValue();
            long sessionId = ((Number) row.get("session_id")).longValue();
            // Only the entry that was read: one made since then is today's, and stays. The
            // exit is dated to the end of the day it closes, so the holder's first entry
            // tomorrow reads as a new day rather than a late return.
            Timestamp endOfDay = Timestamp.from(VenueDay.endOf(insideSince.toInstant(), zone, hour));
            if (!closeEntry(ticketId, sessionId, insideSince, endOfDay, "날짜 변경 자동 퇴장")) continue;
            live.publishForTicket(sessionId, ticketId, "PRESENCE", snapshots.presence(ticketId));
            touched.add(sessionId);
        }
        // One update per event, not one per person: a whole hall can close at midnight.
        for (long sessionId : touched) {
            live.publishToConsoles(sessionId, "OCCUPANCY", snapshots.occupancy(sessionId));
            live.publish(sessionId, "CROWDING", snapshots.crowding(sessionId));
        }
        if (!touched.isEmpty()) log.info("Closed overnight entries in {} event(s)", touched.size());
    }

    /**
     * Closes one entry under the locks a gate scan takes, in the order it takes them:
     * the ticket, then its presence. Updating the presence first and then writing the
     * ledger row - whose reference to the ticket makes PostgreSQL share-lock the ticket
     * row - could meet a scan of the same person holding the ticket and waiting for the
     * presence, and one of the two would be killed as a deadlock.
     *
     * <p>A row that fails anyway is logged and skipped, not thrown: the rest of the
     * sweep still closes, rather than waiting five minutes for the next run.
     */
    private boolean closeEntry(long ticketId, long sessionId, Timestamp insideSince, Timestamp exitAt,
            String reason) {
        try {
            return Boolean.TRUE.equals(transactions.execute(status -> {
                if (tickets.lockById(ticketId).isEmpty()) return false;
                if (admissions.lock(ticketId).isEmpty()) return false;
                if (!admissions.markOutsideIfSince(ticketId, insideSince, exitAt)) return false;
                admissions.append(ticketId, sessionId, "OUT", null, "STAFF", "EXITED", reason, null);
                return true;
            }));
        } catch (RuntimeException failed) {
            log.warn("Could not close the entry of ticket {} ({}); the next run tries again", ticketId,
                failed.toString());
            return false;
        }
    }

    /** The holder's screen and the console hear about an exit nobody scanned. */
    private void announce(long sessionId, long ticketId) {
        live.publishForTicket(sessionId, ticketId, "PRESENCE", snapshots.presence(ticketId));
        live.publishToConsoles(sessionId, "OCCUPANCY", snapshots.occupancy(sessionId));
        live.publish(sessionId, "CROWDING", snapshots.crowding(sessionId));
    }
}
