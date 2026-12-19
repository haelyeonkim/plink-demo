package com.plink.ticket;

import com.plink.ticket.controller.GateController;
import com.plink.ticket.face.FaceService;
import com.plink.ticket.model.EventSession;
import com.plink.ticket.repository.AdmissionRepository;
import com.plink.ticket.repository.EventSessionRepository;
import com.plink.ticket.repository.FaceRepository;
import com.plink.ticket.repository.GateRepository;
import com.plink.ticket.service.GateAuthService;
import com.plink.ticket.service.Secrets;
import com.plink.ticket.service.TicketService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * A gate whose face service is down. The terminal polls every two seconds; it has to be
 * told the service is gone - not that the lane is empty - so it can switch the face lane
 * off and say so, and nothing is written for frames nobody looked at.
 */
// Isolated from ./.env, and pointed at a port nothing listens on: the real HTTP
// extractor, failing the way it does when the service is not running.
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:faceservicedowntest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.config.import=", "plink.admin.email=", "plink.admin.password=",
    "plink.ticket.face.service-url=http://127.0.0.1:1", "plink.ticket.face.service-token="})
@Import(RecordingEmail.class)
class FaceServiceDownTest {

    @Autowired FaceService faces;
    @Autowired FaceRepository faceRepository;
    @Autowired TicketService tickets;
    @Autowired EventSessionRepository sessions;
    @Autowired GateRepository gates;
    @Autowired GateAuthService gateAuth;
    @Autowired GateController gateController;
    @Autowired AdmissionRepository admissionRepository;

    private long faceSession() {
        long id = sessions.insert("얼굴 장애 " + Secrets.randomAlnum(6), "테스트홀",
            Timestamp.from(Instant.now().plus(4, ChronoUnit.HOURS)),
            Timestamp.from(Instant.now().minus(30, ChronoUnit.MINUTES)));
        sessions.updateFaceEnabled(id, true);
        return id;
    }

    private static byte[] frame() {
        return "a-frame-with-enough-bytes-to-pass-the-size-check".getBytes(java.nio.charset.StandardCharsets.UTF_8);
    }

    @Test void anUnreachableServiceIsAnOutageNotAnEmptyLane() {
        long sessionId = faceSession();
        EventSession session = tickets.requireSession(sessionId);

        ResponseStatusException down = assertThrows(ResponseStatusException.class,
            () -> faces.identify(session, List.of(frame()), null, "g1"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, down.getStatusCode(),
            "서비스 장애는 '얼굴 없음'(404)이 아니라 503이어야 단말이 얼굴 레인을 끌 수 있습니다");
        assertTrue(faceRepository.recentAttempts(sessionId, 5).isEmpty(),
            "아무도 보지 않은 프레임은 시도 기록을 남기지 않습니다");
    }

    @Test void theGateIsToldTheServiceIsDownAndNothingIsRecorded() {
        long sessionId = faceSession();
        String gateId = "g" + Secrets.randomAlnum(10);
        gates.insert(gateId, sessionId, "IN", "A", "IN", gateAuth.hash("t"), null, null);
        Map<String, Object> body = Map.of("frames", List.of(Base64.getEncoder().encodeToString(frame())));

        for (int i = 0; i < 3; i++) {
            ResponseStatusException down = assertThrows(ResponseStatusException.class,
                () -> gateController.face(gateId, "t", null, body));
            assertEquals(HttpStatus.SERVICE_UNAVAILABLE, down.getStatusCode());
        }
        assertTrue(faceRepository.recentAttempts(sessionId, 10).isEmpty(), "폴링마다 시도 기록이 쌓이면 안 됩니다");
        assertEquals(0, admissionRepository.recentEvents(sessionId, 10).stream()
            .filter(row -> "DENIED".equals(row.get("result"))).count(), "장애는 누군가에 대한 거절이 아닙니다");
    }
}
