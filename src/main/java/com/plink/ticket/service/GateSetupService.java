package com.plink.ticket.service;

import com.plink.activity.Activity;
import com.plink.activity.ActivityLog;
import com.plink.ticket.config.TicketProperties;
import com.plink.ticket.model.Gate;
import com.plink.ticket.repository.GateRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Enrols a gate terminal from a link and a code, the same two-channel shape the ticket
 * claim uses.
 *
 * <p>The link identifies the gate and the code proves whoever holds the tablet was told
 * it separately, so a setup link pasted into a group chat is not enough on its own. The
 * long-lived terminal token is never typed by a person: it is handed to the tablet once
 * the code checks out, and bound to that device in the same step.
 */
@Service
public class GateSetupService {
    static final int MAX_ATTEMPTS = 5;

    private final GateRepository gates;
    private final GateAuthService auth;
    private final TextCipher cipher;
    private final TicketProperties properties;
    private final String baseUrl;
    private final SecureRandom random = new SecureRandom();

    public GateSetupService(GateRepository gates, GateAuthService auth, TextCipher cipher,
            TicketProperties properties, @Value("${plink.auth.base-url}") String baseUrl) {
        this.gates = gates;
        this.auth = auth;
        this.cipher = cipher;
        this.properties = properties;
        this.baseUrl = baseUrl;
    }

    public String setupUrl(String token) {
        return baseUrl + "/tickets/gate/" + token;
    }

    String hashToken(String token) {
        return Secrets.hmacHex(properties.getTokenSecret(), "gate-setup|" + token);
    }

    private String hashCode(String gateId, String code) {
        return Secrets.hmacHex(properties.getTokenSecret(), "gate-code|" + gateId + "|" + code);
    }

    /** Issues a fresh setup link and code, replacing any outstanding one. */
    @Transactional
    public Map<String, Object> open(String gateId) {
        Gate gate = gates.findById(gateId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "게이트를 찾을 수 없어요."));
        String token = Secrets.randomToken(16);
        String code = String.format("%06d", random.nextInt(1_000_000));
        Timestamp expiresAt = Timestamp.from(Instant.now().plus(Duration.ofHours(properties.getGateSetupHours())));
        gates.saveSetup(gate.id, hashToken(token), cipher.seal(token),
            hashCode(gate.id, code), cipher.seal(code), expiresAt);
        ActivityLog.emit(Activity.of(Activity.BOOTH, "gate.setup_opened").session(gate.sessionId).gate(gate.id)
            .summary(gate.label).put("expiresAt", expiresAt));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("gateId", gate.id);
        result.put("setupUrl", setupUrl(token));
        result.put("setupCode", code);
        result.put("expiresAt", expiresAt.toInstant().toString());
        return result;
    }

    /** What the terminal shows before anyone types the code. Carries no secret. */
    public Map<String, Object> describe(String token) {
        Gate gate = require(token);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("gateId", gate.id);
        result.put("label", gate.label);
        result.put("zone", gate.zone);
        result.put("direction", gate.direction);
        // A booth terminal has no way in or out; the setup screen says what it is for.
        result.put("role", gate.booth() ? "BOOTH" : "ADMISSION");
        result.put("expiresAt", gate.setupExpiresAt.toInstant().toString());
        result.put("deviceBound", gate.boundDevice != null);
        return result;
    }

    /**
     * Exchanges the code for the terminal token and claims the gate for this device.
     * The setup link stays usable until it expires, so a replacement tablet can be set up
     * without going back to the console - but only after the current one is released.
     */
    // A refusal must not roll back the attempt it spent: a wrong code taking its own count
    // with it is what left the 6-digit code open to unlimited guessing.
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public Map<String, Object> complete(String token, String code, String deviceId) {
        Gate gate = require(token);
        if (deviceId == null || deviceId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "단말 정보를 확인할 수 없어요.");
        }
        // Every try spends an attempt before the code is compared, so parallel guesses
        // queue on the counter rather than each reading the same count.
        if (!gates.takeSetupAttempt(gate.id, MAX_ATTEMPTS)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "인증 시도가 많아 잠겼어요. 관리 화면에서 설정 링크를 새로 발급해 주세요.");
        }
        if (code == null || !code.trim().matches("\\d{6}")
                || !Secrets.constantEquals(gate.setupCodeHash, hashCode(gate.id, code.trim()))) {
            ActivityLog.emit(Activity.of(Activity.AUTH, "gate.setup_code").failed("wrong_code").session(gate.sessionId)
                .gate(gate.id).put("device", deviceId).always());
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "인증번호가 일치하지 않아요.");
        }
        gates.refundSetupAttempt(gate.id);
        ActivityLog.emit(Activity.of(Activity.BOOTH, "gate.setup_completed").session(gate.sessionId).gate(gate.id)
            .summary(gate.label).put("device", deviceId));
        return handTo(gate, deviceId,
            "이 게이트는 다른 단말에서 사용 중이에요. 관리 화면에서 연결을 해제한 뒤 다시 시도해 주세요.");
    }

    /**
     * Gives a device the terminal's token and claims the gate for it - what a correct setup
     * code ends in, and what a booth manager's own device gets for their terminal. The
     * caller has already decided this device may have the gate; this only refuses one
     * that another device holds, in the caller's words.
     */
    Map<String, Object> handTo(Gate gate, String deviceId, String busyMessage) {
        if (deviceId == null || deviceId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "단말 정보를 확인할 수 없어요.");
        }
        if (gate.boundDevice != null && !gate.boundDevice.equals(deviceId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, busyMessage);
        }
        String terminalToken = cipher.open(gate.tokenCipher);
        if (terminalToken == null) {
            // The stored token cannot be read back, so mint one rather than stranding the
            // terminal; the previous tablet would have to be set up again anyway.
            terminalToken = Secrets.randomToken(24);
            gates.rotateToken(gate.id, auth.hash(terminalToken), cipher.seal(terminalToken),
                auth.tokenExpiry());
        }
        // Checked again where it counts: of two devices asking at once, only one gets the gate.
        if (!gates.bindDeviceIfFree(gate.id, deviceId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, busyMessage);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("gateId", gate.id);
        result.put("gateToken", terminalToken);
        result.put("label", gate.label);
        result.put("direction", gate.direction);
        return result;
    }

    /** The keyed hash of a terminal token, as the gate row keeps it. */
    String tokenHmac(String terminalToken) {
        return auth.hash(terminalToken);
    }

    /**
     * Takes a terminal token back from a device it was handed to outside the setup code -
     * a booth manager's phone - by giving the terminal a new one, and frees the gate.
     *
     * <p>The token is the terminal's, not the device's: any copy of it opens the
     * terminal's routes, and once the gate has been quiet a while it lets another device
     * take the gate over. Releasing the device alone would leave that copy working, so
     * the token itself changes. Nothing happens when the terminal has moved on to another
     * token since; the tablet holding that one is not the one being shut out. A tablet
     * that shared the old token is set up again from the console, as after a rotation.
     *
     * @return whether the token was still the terminal's, and is not any more
     */
    @Transactional
    public boolean takeBack(String gateId, String handedTokenHmac) {
        if (gateId == null || handedTokenHmac == null) return false;
        String token = Secrets.randomToken(24);
        return gates.replaceTokenIf(gateId, handedTokenHmac, auth.hash(token), cipher.seal(token));
    }

    /**
     * Releases the tablet holding a gate, from the console, so that it really stops.
     *
     * <p>Clearing the binding alone left the tablet its token, and a gate with no device
     * is claimed by the first one to call - so the released tablet bound itself again on
     * its next request and carried on scanning. The token changes with the release: the
     * old tablet is refused from then on, and whichever tablet is to hold the gate next,
     * the same one or another, is connected from the setup link and code, which hand out
     * the new token. The end date is left as it was; replacing it is the token rotation's.
     */
    @Transactional
    public void release(String gateId) {
        Gate gate = gates.findById(gateId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "게이트를 찾을 수 없어요."));
        String token = Secrets.randomToken(24);
        gates.releaseDevice(gate.id, auth.hash(token), cipher.seal(token));
        ActivityLog.emit(Activity.of(Activity.BOOTH, "gate.device_released").session(gate.sessionId).gate(gate.id)
            .summary(gate.label).put("previous", gate.boundDevice));
    }

    /**
     * Registers a terminal and opens its setup at once, so it can be enrolled from the
     * answer. A blank id is made up: it is a name for the log, not something to invent.
     */
    @Transactional
    public Map<String, Object> register(long sessionId, String gateId, String label, String zone,
            String direction, String role, Long boothId) {
        String id = gateId;
        if (id == null) {
            do { id = "g-" + Secrets.randomAlnum(8).toLowerCase(java.util.Locale.ROOT); }
            while (gates.findById(id).isPresent());
        }
        String token = Secrets.randomToken(24);
        gates.insert(id, sessionId, label, zone, direction, auth.hash(token), cipher.seal(token),
            auth.tokenExpiry(), role, boothId);
        return open(id);
    }

    private Gate require(String token) {
        Gate gate = token == null || token.isBlank() ? null
            : gates.findBySetupToken(hashToken(token)).orElse(null);
        if (gate == null || !gate.setupOpen()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                "설정 링크를 찾을 수 없거나 기한이 지났어요.");
        }
        return gate;
    }
}
