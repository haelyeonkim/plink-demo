package com.plink.ticket;

import com.plink.ticket.face.FaceService;
import com.plink.ticket.face.TemplateCipher;
import com.plink.ticket.model.EventSession;
import com.plink.ticket.model.Gate;
import com.plink.ticket.model.Ticket;
import com.plink.ticket.repository.EventSessionRepository;
import com.plink.ticket.repository.FaceRepository;
import com.plink.ticket.repository.GateRepository;
import com.plink.ticket.repository.HolderRepository;
import com.plink.ticket.repository.TicketRepository;
import com.plink.ticket.service.AdmissionService;
import com.plink.ticket.service.GateAuthService;
import com.plink.ticket.service.Secrets;
import com.plink.ticket.service.TicketService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * The face track, exercised through the development embedder. It recognises identical
 * bytes rather than people, which is enough to pin the parts that are ours: consent,
 * encrypted storage, de-duplication, the 1:N margin rule, retention and withdrawal.
 */
// Pinned to the local backend so the suite never depends on a developer's .env
// pointing at a running face service.
// Isolated from ./.env: the suite must not depend on whichever origin, secret or
// face service a developer happens to have configured locally.
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:facetracktest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.config.import=", "plink.admin.email=", "plink.admin.password=", "plink.ticket.face.service-url="})
@Import(RecordingEmail.class)
class FaceTrackTest {

    @Autowired FaceService faces;
    @Autowired FaceRepository faceRepository;
    @Autowired TemplateCipher cipher;
    @Autowired TicketService tickets;
    @Autowired TicketRepository ticketRepository;
    @Autowired HolderRepository holders;
    @Autowired EventSessionRepository sessions;
    @Autowired GateRepository gates;
    @Autowired GateAuthService gateAuth;
    @Autowired AdmissionService admissions;
    @Autowired com.plink.ticket.repository.AdmissionRepository admissionRepository;

    /** An event that admits by face: these tests are about that track. */
    private long newSession() {
        long id = newSessionWithoutFace();
        sessions.updateFaceEnabled(id, true);
        return id;
    }

    private long newSessionWithoutFace() {
        return sessions.insert("얼굴 테스트 " + Secrets.randomAlnum(6), "테스트홀",
            Timestamp.from(Instant.now().plus(4, ChronoUnit.HOURS)),
            Timestamp.from(Instant.now().minus(30, ChronoUnit.MINUTES)));
    }

    private Ticket boundTicket(long sessionId, String email) {
        // A unique seat per ticket: one seat now belongs to one ticket per session.
        Map<String, Object> issued = tickets.issue(sessionId, email, "A-" + Secrets.randomAlnum(5), null);
        long id = ((Number) issued.get("ticketId")).longValue();
        ticketRepository.bind(id, holderFor(email), email);
        return ticketRepository.findById(id).orElseThrow();
    }

    private List<byte[]> capture(String face) {
        // Distinct bytes stand in for distinct faces.
        return List.of((face + "-frame-with-enough-bytes-to-pass-the-size-check").getBytes(StandardCharsets.UTF_8));
    }

    private long holderFor(String email) {
        return holders.findByEmail(email).map(h -> h.id)
            .orElseGet(() -> holders.create(email, tickets.userHandleFor(email)));
    }

    private Gate gate(long sessionId, String direction) {
        String id = "g" + Secrets.randomAlnum(10);
        gates.insert(id, sessionId, direction, "A", direction, gateAuth.hash("t"), null, null);
        return gates.findById(id).orElseThrow();
    }

    @Test void aTicketAlreadyInsideCannotEnrolAFace() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId, "inside@example.com");
        faces.consent(ticket, "inside@example.com", true);
        admissionRepository.markInside(ticket.id, 1, 0, "entry");

        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> faces.enrol(ticket, capture("inside")));
        assertTrue(refused.getReason().contains("장내에 있는 동안"), refused.getReason());
    }

    @Test void enrolmentRequiresConsentFirst() {
        Ticket ticket = boundTicket(newSession(), "holder@example.com");
        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> faces.enrol(ticket, capture("a")));
        assertTrue(refused.getReason().contains("동의"), refused.getReason());
    }

    @Test void refusingConsentIsAnAnswerNotAnError() {
        Ticket ticket = boundTicket(newSession(), "holder@example.com");
        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> faces.consent(ticket, "holder@example.com", false));
        assertTrue(refused.getReason().contains("패스키만으로도"), "대체 수단을 안내해야 합니다");
        assertEquals(Boolean.FALSE, faces.status(ticket).get("consented"));
    }

    @Test void consentRecordsPurposeAndRetention() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId, "holder@example.com");
        Map<String, Object> consent = faces.consent(ticket, "holder@example.com", true);
        assertEquals(FaceService.PURPOSES, consent.get("purposes"));
        assertNotNull(consent.get("retainUntil"));
        assertNotNull(consent.get("version"));
    }

    @Test void theStoredTemplateIsEncryptedAndHoldsNoImage() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId, "holder@example.com");
        faces.consent(ticket, "holder@example.com", true);
        faces.enrol(ticket, capture("alpha"));

        FaceRepository.Template stored = faceRepository.findByTicket(ticket.id).orElseThrow();
        assertFalse(stored.vector.contains("alpha"), "원문이 그대로 저장되면 안 됩니다");
        float[] opened = cipher.open(stored.vector);
        assertEquals(stored.dimensions, opened.length);
        assertTrue(stored.purgeAfter.toInstant().isAfter(Instant.now()));
    }

    @Test void theSameFaceCannotBeEnrolledTwiceInOneSession() {
        long sessionId = newSession();
        Ticket first = boundTicket(sessionId, "first@example.com");
        Ticket second = boundTicket(sessionId, "second@example.com");
        faces.consent(first, "first@example.com", true);
        faces.consent(second, "second@example.com", true);
        faces.enrol(first, capture("same-person"));

        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> faces.enrol(second, capture("same-person")));
        assertTrue(refused.getReason().contains("이미 이 이벤트의 다른 입장권"), refused.getReason());
    }

    @Test void aFaceAtTheGateAdmitsThroughTheSameLedger() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId, "holder@example.com");
        faces.consent(ticket, "holder@example.com", true);
        faces.enrol(ticket, capture("beta"));
        EventSession session = tickets.requireSession(sessionId);

        FaceService.Match match = faces.identify(session, capture("beta"), null, "g1");
        assertEquals(ticket.id, match.ticketId);

        Gate entry = gate(sessionId, "IN");
        Map<String, Object> result = admissions.move(entry, ticketRepository.findById(ticket.id).orElseThrow(),
            null, "FACE", null, () -> { });
        assertEquals("ADMITTED", result.get("outcome"));
        assertEquals(Boolean.TRUE, result.get("inside"));
    }

    /**
     * A gate looks at an empty lane most of the day. Nothing in front of the camera is
     * not a refusal, and it must not reach the terminal as one: the screen would flash
     * red at nobody every two seconds.
     */
    @Test void anEmptyLaneIsNotARefusal() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId, "holder@example.com");
        faces.consent(ticket, "holder@example.com", true);
        faces.enrol(ticket, capture("theta"));
        EventSession session = tickets.requireSession(sessionId);

        ResponseStatusException nobody = assertThrows(ResponseStatusException.class,
            () -> faces.identify(session, List.of(new byte[] { 1, 2, 3 }), null, "g1"));
        assertEquals(org.springframework.http.HttpStatus.NOT_FOUND, nobody.getStatusCode(),
            "사람이 없는 것은 거부가 아닙니다");
        assertTrue(faceRepository.recentAttempts(sessionId, 5).stream()
            .anyMatch(row -> "NO_FACE".equals(row.get("result"))), "무엇을 봤는지는 남습니다");
    }

    @Autowired com.plink.ticket.controller.GateController gateController;

    /** What the terminal posts: the frames, base64 as the camera hands them over. */
    private Map<String, Object> framesOf(byte[] frame) {
        return Map.of("frames", List.of(java.util.Base64.getEncoder().encodeToString(frame)));
    }

    private long denials(long sessionId) {
        return admissionRepository.recentEvents(sessionId, 50).stream()
            .filter(row -> "DENIED".equals(row.get("result"))).count();
    }

    /**
     * The terminal asks every few seconds whether anybody is there. An empty lane and a
     * face the event does not know are nothing to act on, and the ledger's refusals -
     * the raw material for spotting shared codes - must not fill up with them.
     */
    @Test void nobodyAtTheCameraWritesNoRefusal() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId, "holder@example.com");
        faces.consent(ticket, "holder@example.com", true);
        faces.enrol(ticket, capture("iota"));
        Gate entry = gate(sessionId, "IN");

        for (int i = 0; i < 3; i++) {
            ResponseStatusException empty = assertThrows(ResponseStatusException.class,
                () -> gateController.face(entry.id, "t", null, framesOf(new byte[] { 1, 2, 3 })));
            assertEquals(HttpStatus.NOT_FOUND, empty.getStatusCode());
        }
        ResponseStatusException stranger = assertThrows(ResponseStatusException.class,
            () -> gateController.face(entry.id, "t", null, framesOf(capture("stranger").get(0))));
        assertEquals(HttpStatus.NOT_FOUND, stranger.getStatusCode());
        assertEquals(0, denials(sessionId), "빈 통로와 모르는 얼굴은 거절 기록이 아닙니다");

        // A face that is known is admitted through the same route.
        Map<String, Object> admitted = gateController.face(entry.id, "t", null, framesOf(capture("iota").get(0)));
        assertEquals("ADMITTED", admitted.get("outcome"));
    }

    /** A known face on a ticket that may not come in is a real refusal, and is kept. */
    @Test void aKnownFaceOnARevokedTicketIsARecordedRefusal() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId, "holder@example.com");
        faces.consent(ticket, "holder@example.com", true);
        faces.enrol(ticket, capture("kappa"));
        Gate entry = gate(sessionId, "IN");
        tickets.setRevoked(ticket.id, true);

        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> gateController.face(entry.id, "t", null, framesOf(capture("kappa").get(0))));
        assertEquals(HttpStatus.FORBIDDEN, refused.getStatusCode());
        assertTrue(refused.getReason().contains("사용할 수 없는 입장권"), refused.getReason());
        assertEquals(1, denials(sessionId), "거절은 원장에 남습니다");
        assertFalse(admissionRepository.find(ticket.id).map(p -> p.inside()).orElse(false));
    }

    @Test void anUnknownFaceIsRefused() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId, "holder@example.com");
        faces.consent(ticket, "holder@example.com", true);
        faces.enrol(ticket, capture("gamma"));
        EventSession session = tickets.requireSession(sessionId);

        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> faces.identify(session, capture("stranger"), null, "g1"));
        assertTrue(refused.getReason().contains("등록된 얼굴을 찾지 못했어요"), refused.getReason());
        // A stranger walking past with a QR in their pocket is not being refused either.
        assertEquals(org.springframework.http.HttpStatus.NOT_FOUND, refused.getStatusCode());
    }

    @Test void reentryCanBeRestrictedToFace() {
        long sessionId = newSession();
        sessions.updateFacePolicy(sessionId, false, true, "PASSIVE", "LOW_SCORE_ONLY", 7);
        sessions.updatePolicy(sessionId, "UNLIMITED", 0, 45, 0, true, "LENIENT");
        Ticket ticket = boundTicket(sessionId, "holder@example.com");
        Gate entry = gate(sessionId, "IN");
        Gate exit = gate(sessionId, "OUT");

        admissions.move(entry, ticketRepository.findById(ticket.id).orElseThrow(), null, "QR", null, () -> { });
        admissions.move(exit, ticketRepository.findById(ticket.id).orElseThrow(), null, "QR", null, () -> { });

        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> admissions.move(entry, ticketRepository.findById(ticket.id).orElseThrow(),
                null, "QR", null, () -> { }));
        assertTrue(refused.getReason().contains("재입장은 얼굴 인식으로만"), refused.getReason());
    }

    @Test void aFaceOnlySessionRefusesTheQrTrack() {
        long sessionId = newSession();
        sessions.updateFacePolicy(sessionId, true, false, "PASSIVE", "ALWAYS", 7);
        Ticket ticket = boundTicket(sessionId, "holder@example.com");
        Gate entry = gate(sessionId, "IN");
        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> admissions.move(entry, ticket, null, "QR", null, () -> { }));
        assertTrue(refused.getReason().contains("얼굴 인식으로만 입장"), refused.getReason());
    }

    @Test void withdrawingConsentDestroysTheTemplateImmediately() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId, "holder@example.com");
        faces.consent(ticket, "holder@example.com", true);
        faces.enrol(ticket, capture("delta"));
        assertTrue(faceRepository.findByTicket(ticket.id).isPresent());

        Map<String, Object> result = faces.withdraw(ticket);
        assertEquals(1, result.get("templatesDeleted"));
        assertTrue(faceRepository.findByTicket(ticket.id).isEmpty(), "철회는 즉시 파기입니다");
        assertEquals(Boolean.FALSE, faces.status(ticket).get("consented"));

        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> faces.enrol(ticket, capture("delta")));
        assertTrue(refused.getReason().contains("동의"));
    }

    @Test void templatesArePurgedWhenTheRetentionWindowEnds() {
        long sessionId = sessions.insert("지난 이벤트", null,
            Timestamp.from(Instant.now().minus(40, ChronoUnit.DAYS)),
            Timestamp.from(Instant.now().minus(40, ChronoUnit.DAYS)));
        sessions.updateFaceEnabled(sessionId, true);
        sessions.updateFacePolicy(sessionId, false, false, "PASSIVE", "LOW_SCORE_ONLY", 7);
        Ticket ticket = boundTicket(sessionId, "holder@example.com");
        faces.consent(ticket, "holder@example.com", true);
        faces.enrol(ticket, capture("epsilon"));

        assertTrue(faces.purgeExpired() >= 1);
        assertTrue(faceRepository.findByTicket(ticket.id).isEmpty());
    }

    @Test void gateAttemptsAreRecordedWithoutFrames() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId, "holder@example.com");
        faces.consent(ticket, "holder@example.com", true);
        faces.enrol(ticket, capture("zeta"));
        EventSession session = tickets.requireSession(sessionId);
        faces.identify(session, capture("zeta"), null, "g1");

        List<Map<String, Object>> attempts = faceRepository.recentAttempts(sessionId, 10);
        assertTrue(attempts.stream().anyMatch(row -> "MATCHED".equals(row.get("result"))));
        assertTrue(attempts.stream().allMatch(row -> row.size() == 5), "점수와 결과만 남습니다");
    }

    /** Matching keeps opened templates between frames, but never past a change. */
    @Test void aWithdrawnFaceStopsMatchingAtOnce() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId, "holder@example.com");
        faces.consent(ticket, "holder@example.com", true);
        faces.enrol(ticket, capture("iota"));
        EventSession session = tickets.requireSession(sessionId);
        assertEquals(ticket.id, faces.identify(session, capture("iota"), null, "g1").ticketId);
        assertEquals(ticket.id, faces.identify(session, capture("iota"), null, "g1").ticketId);

        faces.withdraw(ticket);
        assertThrows(ResponseStatusException.class, () -> faces.identify(session, capture("iota"), null, "g1"));

        // And a new enrolment is seen on the next frame too.
        Ticket other = boundTicket(sessionId, "second@example.com");
        faces.consent(other, "second@example.com", true);
        faces.enrol(other, capture("kappa"));
        assertEquals(other.id, faces.identify(session, capture("kappa"), null, "g1").ticketId);
    }

    /**
     * Re-issuing a link is how a ticket someone else registered first is taken back. The
     * face that person enrolled goes with their binding: left behind, it would still walk
     * them in at a camera once the rightful holder registered again.
     */
    @Test void reissuingFromTheConsoleForgetsTheFaceOfThePreviousRegistration() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId, "first-come@example.com");
        faces.consent(ticket, "first-come@example.com", true);
        faces.enrol(ticket, capture("first-come"));
        EventSession session = tickets.requireSession(sessionId);
        assertEquals(ticket.id, faces.identify(session, capture("first-come"), null, "g1").ticketId);

        tickets.reissueForConsole(ticket.id, false);

        assertTrue(faceRepository.findByTicket(ticket.id).isEmpty(), "이전 등록의 얼굴은 삭제됩니다");
        assertTrue(faceRepository.activeConsent(ticket.id).isEmpty(), "동의도 철회됩니다");
        // The rightful holder registers again; the old face must not match any more.
        ticketRepository.bind(ticket.id, holderFor("rightful@example.com"), "rightful@example.com");
        assertThrows(ResponseStatusException.class,
            () -> faces.identify(session, capture("first-come"), null, "g1"));
        assertTrue(faceRepository.recentAttempts(sessionId, 5).stream()
            .anyMatch(row -> "REISSUE".equals(row.get("stage"))), "삭제한 일은 기록에 남습니다");
    }

    @Test void theHoldersOwnRecoveryForgetsTheFaceToo() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId, "recovering@example.com");
        faces.consent(ticket, "recovering@example.com", true);
        faces.enrol(ticket, capture("recovering"));

        tickets.reissue(ticket);

        assertTrue(faceRepository.findByTicket(ticket.id).isEmpty());
        assertTrue(faceRepository.activeConsent(ticket.id).isEmpty());
        assertEquals(0, faceRepository.countEnrolled(sessionId));
    }

    @Test void anUnboundTicketCannotEnrolAFace() {
        long sessionId = newSession();
        Map<String, Object> issued = tickets.issue(sessionId, "nobody@example.com", "B-1", null);
        Ticket unbound = ticketRepository.findById(((Number) issued.get("ticketId")).longValue()).orElseThrow();
        faceRepository.recordConsent(unbound.id, "nobody@example.com", "v", "test",
            Timestamp.from(Instant.now().plus(1, ChronoUnit.DAYS)));
        assertTrue(assertThrows(ResponseStatusException.class,
            () -> faces.enrol(unbound, capture("eta")))
            .getReason().contains("패스키 등록을 먼저"));
    }

    @Autowired com.plink.ticket.service.SessionPolicyService policies;
    @Autowired com.plink.ticket.repository.FaceRepository faceRows;

    /** An event that does not admit by face takes no face, and a gate there looks for none. */
    @Test void anEventWithoutFaceEntryTakesNoFace() {
        long sessionId = newSessionWithoutFace();
        Ticket ticket = boundTicket(sessionId, "noface@example.com");
        assertEquals(false, faces.status(ticket).get("enabled"));
        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
            () -> faces.consent(ticket, "noface@example.com", true));
        assertEquals(HttpStatus.CONFLICT, refused.getStatusCode());
        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
            () -> faces.identify(sessions.findById(sessionId).orElseThrow(), List.of(new byte[] { 1 }), null, "g"))
            .getStatusCode());
    }

    @Test void requiringAFaceNeedsFaceEntryOn() {
        long sessionId = newSessionWithoutFace();
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
            () -> policies.update(sessionId, java.util.Map.of("faceRequired", true))).getStatusCode());
        policies.update(sessionId, java.util.Map.of("faceEnabled", true, "faceRequired", true));
        assertTrue(sessions.findById(sessionId).orElseThrow().faceRequired);
    }

    /** Turned off, the faces collected for it go, and nothing still requires one at the door. */
    @Test void turningFaceEntryOffForgetsTheFacesItCollected() {
        long sessionId = newSession();
        Ticket ticket = boundTicket(sessionId, "forget@example.com");
        faces.consent(ticket, "forget@example.com", true);
        faceRows.saveTemplate(ticket.id, sessionId, "test", 3, 0.9, "x", Timestamp.from(Instant.now().plus(1, ChronoUnit.DAYS)));
        policies.update(sessionId, java.util.Map.of("faceRequired", true));
        assertEquals(1, faceRows.countEnrolled(sessionId));

        policies.update(sessionId, java.util.Map.of("faceEnabled", false));
        assertEquals(0, faceRows.countEnrolled(sessionId));
        assertTrue(faceRows.activeConsent(ticket.id).isEmpty());
        assertFalse(sessions.findById(sessionId).orElseThrow().faceRequired);
    }
}
