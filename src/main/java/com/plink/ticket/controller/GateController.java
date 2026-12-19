package com.plink.ticket.controller;

import com.plink.ticket.model.EventSession;
import com.plink.ticket.model.Gate;
import com.plink.ticket.face.FaceService;
import com.plink.ticket.service.AdmissionService;
import com.plink.ticket.service.GateAuthService;
import com.plink.ticket.service.GateSetupService;
import com.plink.ticket.service.OfflineSyncService;
import com.plink.ticket.service.TicketService;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Gate terminal API. Authenticated by the terminal's own token, which also carries the
 * direction - the scanned code never gets to claim whether it is an entry or an exit.
 */
@RestController
@RequestMapping("/api/gates")
public class GateController {
    private final GateAuthService auth;
    private final AdmissionService admissions;
    private final TicketService tickets;
    private final FaceService faces;
    private final OfflineSyncService offline;
    private final GateSetupService setup;
    private final com.plink.ticket.repository.GateRepository gates;
    private final com.plink.ticket.service.CouponService coupons;

    public GateController(GateAuthService auth, AdmissionService admissions, TicketService tickets,
            FaceService faces, OfflineSyncService offline, GateSetupService setup,
            com.plink.ticket.repository.GateRepository gates,
            com.plink.ticket.service.CouponService coupons) {
        this.coupons = coupons;
        this.gates = gates;
        this.auth = auth;
        this.admissions = admissions;
        this.tickets = tickets;
        this.faces = faces;
        this.offline = offline;
        this.setup = setup;
    }

    /** What the setup link shows before the code is entered. Carries no secret. */
    @GetMapping("/setup/{setupToken}")
    public Map<String, Object> setupInfo(@PathVariable String setupToken) {
        return setup.describe(setupToken);
    }

    /** Exchanges the code for the terminal token and claims the gate for this device. */
    @PostMapping("/setup/{setupToken}")
    public Map<String, Object> completeSetup(@PathVariable String setupToken,
            @RequestBody Map<String, String> body) {
        return setup.complete(setupToken, body.get("code"), body.get("deviceId"));
    }

    @GetMapping("/{gateId}")
    public Map<String, Object> info(@PathVariable String gateId,
            @RequestHeader(value = "X-Gate-Token", required = false) String token,
            @RequestHeader(value = "X-Gate-Device", required = false) String device) {
        Gate gate = auth.authenticate(gateId, token, device);
        EventSession session = tickets.requireSession(gate.sessionId);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("gateId", gate.id);
        result.put("label", gate.label);
        result.put("zone", gate.zone);
        result.put("direction", gate.direction);
        result.put("sessionId", session.id);
        result.put("sessionName", session.name);
        result.put("exitScanRequired", session.exitScanRequired);
        // A terminal at an event without face entry does not look for faces.
        result.put("faceEnabled", session.faceEnabled);
        result.put("deviceBound", gate.boundDevice != null);
        // What this terminal is for. A booth terminal reads the same code, to give
        // something rather than to admit somebody.
        result.put("role", gate.booth() ? "BOOTH" : "ADMISSION");
        result.put("booth", gate.boothId == null ? null
            : coupons.requireBooth(gate.sessionId, gate.boothId).name);
        // A booth terminal also says what it is handing out, and how much is left.
        result.put("offers", gate.boothId == null ? List.of()
            : coupons.boothOffers(gate.sessionId, gate.boothId));
        // What it may give, if anything: a terminal with none never shows the giving mode.
        result.put("grants", coupons.gateGrants(gate));
        result.put("tokenExpiresAt", gate.tokenExpiresAt == null ? null
            : gate.tokenExpiresAt.toInstant().toString());
        return result;
    }

    /**
     * The terminal renewing its own end date.
     *
     * <p>Only a terminal that is still valid and still holds the gate can ask, so this
     * is a tablet that has been working all week saying so, not a way back in for a
     * token that has already lapsed - that one has to go through the console.
     */
    @PostMapping("/{gateId}/renew")
    public Map<String, Object> renew(@PathVariable String gateId,
            @RequestHeader(value = "X-Gate-Token", required = false) String token,
            @RequestHeader(value = "X-Gate-Device", required = false) String device) {
        Gate gate = auth.authenticate(gateId, token, device);
        java.sql.Timestamp until = auth.tokenExpiry();
        gates.renewToken(gate.id, until);
        return Map.of("gateId", gate.id, "tokenExpiresAt", until.toInstant().toString());
    }

    /**
     * A challenge for the terminal to render as a light pattern. The server keeps the
     * expected value and grades the response, so a terminal cannot pass itself.
     */
    @GetMapping("/{gateId}/face/challenge")
    public Map<String, Object> faceChallenge(@PathVariable String gateId,
            @RequestHeader(value = "X-Gate-Token", required = false) String token,
            @RequestHeader(value = "X-Gate-Device", required = false) String device) {
        auth.authenticate(gateId, token, device);
        return Map.of("challenge", com.plink.ticket.service.Secrets.randomAlnum(10),
            "issuedAt", java.time.Instant.now().toString());
    }

    /** Face track: 1:N inside the session, then the same movement rules as a scan. */
    @PostMapping("/{gateId}/face")
    public Map<String, Object> face(@PathVariable String gateId,
            @RequestHeader(value = "X-Gate-Token", required = false) String token,
            @RequestHeader(value = "X-Gate-Device", required = false) String device,
            @RequestBody Map<String, Object> body) {
        Gate gate = auth.authenticate(gateId, token, device);
        // A stand hands something over against a code the holder chose to show. Walking
        // past a camera is not that choice, so a booth terminal reads codes only.
        if (gate.booth()) {
            throw new org.springframework.web.server.ResponseStatusException(
                org.springframework.http.HttpStatus.CONFLICT, "부스 단말은 QR만 읽어요.");
        }
        EventSession session = tickets.requireSession(gate.sessionId);
        String challenge = body.get("challenge") == null ? null : String.valueOf(body.get("challenge"));
        try {
            FaceService.Match match = faces.identify(session, Frames.decode(body.get("frames")),
                challenge, gate.id);
            // Direction is left to the terminal, exactly as on the QR path. The ticket is
            // read and locked inside the movement's own transaction, so it cannot be
            // revoked or admitted elsewhere between the read and the move.
            return admissions.admitFace(gate, match.ticketId);
        } catch (ResponseStatusException refused) {
            // Nobody in the lane, or a face the event does not know, is nothing to act
            // on (see FaceService#absent). A terminal asks every few seconds, so writing
            // each of those as a refusal filled the ledger with DENIED rows for an empty
            // corridor and buried the real ones. What it saw is already in the face
            // attempts.
            // An unreachable face service is no verdict about anybody either: the
            // terminal stops asking after a few of these, and the ledger stays clean.
            if (refused.getStatusCode().value() != HttpStatus.NOT_FOUND.value()
                    && !refused.getStatusCode().is5xxServerError()) {
                admissions.recordDenied(gate, null, "FACE", refused.getReason());
            }
            throw refused;
        }
    }

    /**
     * Hands back what the movements the terminal queued while offline. Nothing here is
     * accepted on the terminal's word: each code is re-verified and anything that
     * contradicts the ledger is flagged for investigation instead of applied.
     *
     * <p>Held to the bound device like every other terminal route: a queue is a batch
     * of entries, and the token alone is not enough to post one.
     */
    @PostMapping("/{gateId}/sync")
    public Map<String, Object> sync(@PathVariable String gateId,
            @RequestHeader(value = "X-Gate-Token", required = false) String token,
            @RequestHeader(value = "X-Gate-Device", required = false) String device,
            @RequestBody Map<String, Object> body) {
        Gate gate = auth.authenticate(gateId, token, device);
        Object events = body.get("events");
        if (!(events instanceof List<?> list)) {
            return Map.of("received", 0, "applied", 0, "flagged", 0, "conflicts", List.of());
        }
        List<Map<String, Object>> queued = new java.util.ArrayList<>();
        for (Object item : list) {
            if (item instanceof Map<?, ?> map) {
                Map<String, Object> event = new java.util.LinkedHashMap<>();
                map.forEach((key, value) -> event.put(String.valueOf(key), value));
                queued.add(event);
            }
        }
        return offline.replay(gate, queued);
    }

    /** Giving mode: the terminal reads a code to give coupons rather than to admit or use. */
    @PostMapping("/{gateId}/grant")
    public Map<String, Object> grant(@PathVariable String gateId,
            @RequestHeader(value = "X-Gate-Token", required = false) String token,
            @RequestHeader(value = "X-Gate-Device", required = false) String device,
            @RequestBody Map<String, String> body) {
        Gate gate = auth.authenticate(gateId, token, device);
        return coupons.grantByCode(gate, body.get("code"));
    }

    /** The counter's choice after a giving-mode read: how many of each offer to add. */
    @PostMapping("/{gateId}/grant/confirm")
    public Map<String, Object> confirmGrant(@PathVariable String gateId,
            @RequestHeader(value = "X-Gate-Token", required = false) String token,
            @RequestHeader(value = "X-Gate-Device", required = false) String device,
            @RequestBody Map<String, Object> body) {
        Gate gate = auth.authenticate(gateId, token, device);
        Map<Long, Integer> wanted = new LinkedHashMap<>();
        if (body.get("items") instanceof List<?> items) {
            for (Object item : items) {
                if (item instanceof Map<?, ?> row && row.get("offerId") instanceof Number offerId
                        && row.get("count") instanceof Number count) {
                    wanted.merge(offerId.longValue(), count.intValue(), GateController::addCapped);
                }
            }
        }
        Object pick = body.get("pick");
        return coupons.grantPicked(gate, pick == null ? null : String.valueOf(pick), wanted);
    }

    @PostMapping("/{gateId}/scan")
    public Map<String, Object> scan(@PathVariable String gateId,
            @RequestHeader(value = "X-Gate-Token", required = false) String token,
            @RequestHeader(value = "X-Gate-Device", required = false) String device,
            @RequestBody Map<String, String> body) {
        Gate gate = auth.authenticate(gateId, token, device);
        String code = body.get("code");
        // A code read here is a QR, whatever the terminal says it is. Letting the body
        // claim FACE would walk a QR through an event that requires a face; a face is
        // only ever matched on the face route, by the server.
        String method = "QR";
        // A booth asks a different question of the same code: not "may this person come
        // in?" but "is there still something here for them?".
        if (gate.booth()) return coupons.redeemByCode(gate, code);
        try {
            return admissions.admit(gate, code, method);
        } catch (ResponseStatusException refused) {
            // Refusals are part of the ledger: they are the raw material for
            // detecting shared codes and mis-signed terminals.
            admissions.recordDenied(gate, code, method, refused.getReason());
            throw refused;
        }
    }

    /** Adds two counts for the same item without wrapping; the service refuses the total. */
    private static Integer addCapped(Integer a, Integer b) {
        return (int) Math.min((long) a + b, Integer.MAX_VALUE);
    }
}
