package com.plink.ticket.face;

import com.plink.ticket.config.TicketProperties;
import com.plink.ticket.model.EventSession;
import com.plink.ticket.model.Ticket;
import com.plink.ticket.repository.FaceRepository;
import com.plink.ticket.repository.TicketRepository;
import com.plink.ticket.service.TicketService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Face enrolment and matching.
 *
 * <p>Three rules shape everything here. Frames are never stored - only the encrypted
 * feature vector. Consent is recorded separately and withdrawing it destroys the
 * template on the spot. And the liveness verdict is reached on the server: a browser
 * that scores its own capture would simply be rewritten.
 */
@Service
public class FaceService {
    private final FaceRepository faces;
    private final TicketRepository tickets;
    private final TicketService ticketService;
    private final FaceEmbedder embedder;
    private final TemplateCipher cipher;
    private final TicketProperties properties;
    private final com.plink.ticket.repository.AdmissionRepository admissions;

    public FaceService(FaceRepository faces, TicketRepository tickets, TicketService ticketService,
            FaceEmbedder embedder, TemplateCipher cipher, TicketProperties properties,
            com.plink.ticket.repository.AdmissionRepository admissions,
            com.plink.ticket.schedule.ScheduleService schedule) {
        this.schedule = schedule;
        this.faces = faces;
        this.tickets = tickets;
        this.ticketService = ticketService;
        this.embedder = embedder;
        this.cipher = cipher;
        this.properties = properties;
        this.admissions = admissions;
    }

    private final com.plink.ticket.schedule.ScheduleService schedule;

    /** Faces are kept for the retention days after the event: after its last day, when it runs over days. */
    private Timestamp keptUntil(EventSession session) {
        java.time.Instant from = schedule.endsAt(session).orElse(session.startsAt.toInstant());
        return Timestamp.from(from.plus(session.faceRetentionDays, ChronoUnit.DAYS));
    }

    public static final String PURPOSES = "게이트 본인 확인, 중복 등록 방지";

    /** One template, opened. */
    private record Opened(long ticketId, float[] vector) {}

    /** A session's opened templates and the fingerprint they were opened at. */
    private record Opening(long count, long newestId, List<Opened> templates) {}

    /** How many events' templates are kept open at once; a venue runs a handful. */
    private static final int OPEN_SESSIONS = 8;

    /**
     * Opened templates per event, so a gate scanning every two seconds does not decrypt
     * the whole event on every frame. Each read checks the database's fingerprint first,
     * so an enrolment, a withdrawal or a purge - on any path, on any
     * instance - is seen on the very next match rather than when something remembers to
     * invalidate. The vectors were decrypted per read before; this only keeps them for
     * the events actually running, and drops the rest.
     */
    private final Map<Long, Opening> opened = java.util.Collections.synchronizedMap(
        new LinkedHashMap<>(16, 0.75f, true) {
            @Override protected boolean removeEldestEntry(Map.Entry<Long, Opening> eldest) {
                return size() > OPEN_SESSIONS;
            }
        });

    private List<Opened> templates(long sessionId) {
        long[] print = faces.fingerprint(sessionId);
        Opening cached = opened.get(sessionId);
        if (cached != null && cached.count == print[0] && cached.newestId == print[1]) {
            return cached.templates;
        }
        List<Opened> fresh = faces.findBySession(sessionId).stream()
            .map(template -> new Opened(template.ticketId, cipher.open(template.vector)))
            .toList();
        // Stamped with the fingerprint read before the rows: a change in between makes
        // the next read open them again rather than trust a stale set.
        opened.put(sessionId, new Opening(print[0], print[1], fresh));
        return fresh;
    }

    /** Consent is its own record, taken separately from the ticket's terms. */
    @Transactional
    public Map<String, Object> consent(Ticket ticket, String email, boolean agreed) {
        if (!agreed) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "동의하지 않으면 얼굴 등록을 진행할 수 없어요. 패스키만으로도 입장할 수 있습니다.");
        }
        EventSession session = requireEnabled(ticket.sessionId);
        Timestamp retainUntil = keptUntil(session);
        faces.recordConsent(ticket.id, email, properties.getFace().getConsentVersion(), PURPOSES, retainUntil);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("consented", true);
        result.put("version", properties.getFace().getConsentVersion());
        result.put("purposes", PURPOSES);
        result.put("retainUntil", retainUntil.toInstant().toString());
        return result;
    }

    @Transactional
    public Map<String, Object> enrol(Ticket ticket, List<byte[]> frames) {
        requireEnabled(ticket.sessionId);
        if (ticket.revoked()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "사용할 수 없는 입장권이에요.");
        }
        if (!ticket.bound()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "패스키 등록을 먼저 마쳐 주세요.");
        }
        // Enrolling from inside the venue would attach a face to a ticket that is
        // already through the door, which is the one moment the check cannot help.
        if (admissions.find(ticket.id).filter(com.plink.ticket.model.Presence::inside).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "장내에 있는 동안에는 얼굴을 등록할 수 없어요. 퇴장 후에 등록해 주세요.");
        }
        // One ticket, one way in. A ticket that has already travelled as a QR code stays
        // a QR ticket, so a face cannot be added to it later.
        if (admissions.countQrMovements(ticket.id) > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "이미 QR로 사용한 입장권이에요. 얼굴 등록은 QR을 쓰기 전에만 할 수 있어요.");
        }
        FaceRepository.Consent consent = faces.activeConsent(ticket.id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN,
                "얼굴 정보 수집 동의가 필요해요."));

        TicketProperties.Face config = properties.getFace();
        FaceVector vector = embedder.embed(frames);
        if (vector.quality < config.getMinQuality()) {
            faces.recordAttempt(ticket.sessionId, ticket.id, null, "ENROL", "LOW_QUALITY",
                null, null, null, "품질 " + String.format("%.2f", vector.quality));
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "사진 품질이 낮아요. 정면을 보고 밝은 곳에서 다시 찍어 주세요.");
        }
        double liveness = embedder.liveness(frames, null);
        if (liveness < config.getLivenessThreshold()) {
            faces.recordAttempt(ticket.sessionId, ticket.id, null, "ENROL", "LIVENESS_FAILED",
                null, null, liveness, null);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "실제 얼굴인지 확인하지 못했어요. 화면이나 사진이 아닌 본인 얼굴로 다시 시도해 주세요.");
        }

        // De-duplication runs at a stricter threshold than admission: a false match here
        // locks a real person out, and with no stored image nobody can review the pair.
        for (Opened other : templates(ticket.sessionId)) {
            if (other.ticketId == ticket.id) continue;
            double score = FaceVector.similarity(vector.values, other.vector);
            if (score >= config.getDedupThreshold()) {
                faces.recordAttempt(ticket.sessionId, ticket.id, null, "ENROL", "DUPLICATE",
                    score, null, liveness, "이벤트 내 중복 얼굴");
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "이미 이 이벤트의 다른 입장권에 등록된 얼굴이에요. 안내 데스크에서 확인해 주세요.");
            }
        }

        EventSession session = ticketService.requireSession(ticket.sessionId);
        Timestamp purgeAfter = keptUntil(session);
        faces.saveTemplate(ticket.id, ticket.sessionId, vector.algoVersion, vector.values.length,
            vector.quality, cipher.seal(vector.values), purgeAfter);
        faces.recordAttempt(ticket.sessionId, ticket.id, null, "ENROL", "ENROLLED",
            null, null, liveness, null);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("enrolled", true);
        result.put("quality", vector.quality);
        result.put("algoVersion", vector.algoVersion);
        result.put("purgeAfter", purgeAfter.toInstant().toString());
        result.put("consentVersion", consent.consentVersion);
        return result;
    }

    /** Withdrawal is immediate and total: the template is deleted, not flagged. */
    @Transactional
    public Map<String, Object> withdraw(Ticket ticket) {
        faces.withdrawConsent(ticket.id);
        int removed = faces.deleteTemplate(ticket.id);
        faces.recordAttempt(ticket.sessionId, ticket.id, null, "WITHDRAW", "DELETED",
            null, null, null, null);
        return Map.of("withdrawn", true, "templatesDeleted", removed);
    }

    public Map<String, Object> status(Ticket ticket) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("enabled", ticketService.requireSession(ticket.sessionId).faceEnabled);
        result.put("consented", faces.activeConsent(ticket.id).isPresent());
        result.put("enrolled", faces.findByTicket(ticket.id).isPresent());
        // Why the screen may not offer enrolment, so it can say so rather than fail late.
        result.put("inside", admissions.find(ticket.id)
            .filter(com.plink.ticket.model.Presence::inside).isPresent());
        result.put("qrUsed", admissions.countQrMovements(ticket.id) > 0);
        result.put("consentVersion", properties.getFace().getConsentVersion());
        result.put("purposes", PURPOSES);
        return result;
    }

    /** Face entry is the organiser's choice per event; where it is off, nothing face-related runs. */
    private EventSession requireEnabled(long sessionId) {
        EventSession session = ticketService.requireSession(sessionId);
        if (!session.faceEnabled) throw disabled();
        return session;
    }

    private static ResponseStatusException disabled() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "이 이벤트는 얼굴 입장을 쓰지 않아요.");
    }

    public static class Match {
        public final long ticketId;
        public final double score, runnerUp, liveness;
        Match(long ticketId, double score, double runnerUp, double liveness) {
            this.ticketId = ticketId;
            this.score = score;
            this.runnerUp = runnerUp;
            this.liveness = liveness;
        }
    }

    /**
     * 1:N within one session's holders, then a margin check against the runner-up. The
     * margin matters more than the raw score: a crowded near-tie is the shape a
     * misidentification takes.
     */
    public Match identify(EventSession session, List<byte[]> frames, String challenge, String gateId) {
        if (!session.faceEnabled) throw disabled();
        TicketProperties.Face config = properties.getFace();
        // Is anybody there at all, before judging whether they are real. A gate spends
        // most of its day looking at an empty lane, and an empty lane scores badly on
        // liveness - which is how a terminal with nobody in front of it ended up
        // flashing a refusal every two seconds.
        FaceVector probe;
        try {
            probe = embedder.embed(frames);
        } catch (ResponseStatusException nobody) {
            // A face service that cannot be reached has seen nothing, so there is nothing
            // to record and nobody to call absent. Passed on as it is, the terminal can
            // tell an outage from an empty lane and switch its face lane off; read as "no
            // face" it kept polling into the void and wrote an attempt every two seconds.
            if (nobody.getStatusCode().is5xxServerError()) throw nobody;
            String reason = nobody.getReason();
            faces.recordAttempt(session.id, null, gateId, "GATE", "NO_FACE", null, null, null, reason);
            throw absent(reason == null ? "얼굴이 보이지 않아요." : reason);
        }
        double liveness = embedder.liveness(frames, challenge);
        if (liveness < config.getLivenessThreshold()) {
            faces.recordAttempt(session.id, null, gateId, "GATE", "LIVENESS_FAILED", null, null, liveness, null);
            throw refuse("실제 얼굴인지 확인하지 못했어요. 안내 데스크에서 도움을 받아 주세요.");
        }

        long bestTicket = 0;
        double best = -1, second = -1;
        for (Opened candidate : templates(session.id)) {
            double score = FaceVector.similarity(probe.values, candidate.vector);
            if (score > best) {
                second = best;
                best = score;
                bestTicket = candidate.ticketId;
            } else if (score > second) {
                second = score;
            }
        }
        if (bestTicket == 0 || best < config.getMatchThreshold()) {
            faces.recordAttempt(session.id, null, gateId, "GATE", "NO_MATCH", best, second, liveness, null);
            // Somebody the event does not know is not somebody the event is refusing:
            // most people at a gate are walking past it with a QR in their pocket.
            throw absent("등록된 얼굴을 찾지 못했어요. QR로 입장하거나 안내 데스크로 와 주세요.");
        }
        if (second >= 0 && best - second < config.getMarginThreshold()) {
            faces.recordAttempt(session.id, bestTicket, gateId, "GATE", "AMBIGUOUS", best, second, liveness,
                "후보 간 점수 차 부족");
            throw refuse("본인 확인이 어려워요. QR로 입장하거나 안내 데스크로 와 주세요.");
        }
        faces.recordAttempt(session.id, bestTicket, gateId, "GATE", "MATCHED", best, second, liveness, null);
        return new Match(bestTicket, best, second, liveness);
    }

    /** Templates outlive the event only by the retention window the consent stated. */
    @Transactional
    public int purgeExpired() {
        return faces.purgeExpired(Timestamp.from(Instant.now()));
    }

    /** A verdict about somebody: the terminal shows this. */
    private ResponseStatusException refuse(String message) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, message);
    }

    /**
     * Nothing to act on - an empty lane, or a face this event has never seen. Separated
     * from a refusal by its status so a terminal can stay quiet without reading Korean
     * prose to decide.
     */
    private ResponseStatusException absent(String message) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, message);
    }
}
