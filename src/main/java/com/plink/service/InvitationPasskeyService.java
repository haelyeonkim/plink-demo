package com.plink.service;

import com.plink.model.Invitation;
import com.plink.model.InvitationGuest;
import com.plink.repository.InvitationGuestRepository;
import com.plink.ticket.repository.HolderRepository;
import com.plink.ticket.service.PasskeyClaim;
import com.yubico.webauthn.AssertionRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Opens a guest's invitation with their passkey, the way a link recipient's address opens:
 * the first open binds the person, every later one asks for that person's passkey. Only
 * then may this browser answer for them.
 */
@Service
public class InvitationPasskeyService {
    private static final String PENDING = "plink.invitation.passkey.pending";
    private static final long TTL = 120_000;
    private static final Duration ATTEMPT_WINDOW = Duration.ofMinutes(15);

    private final InvitationGuestRepository guests;
    private final InvitationService invitations;
    private final PasskeyClaim claim;
    private final ObjectMapper mapper;
    private final AttemptLimiter limiter;
    private final int maxPerCode, maxPerClient;

    public InvitationPasskeyService(InvitationGuestRepository guests, InvitationService invitations, PasskeyClaim claim,
            ObjectMapper mapper, AttemptLimiter limiter,
            @Value("${plink.links.max-failures-per-code:10}") int maxPerCode,
            @Value("${plink.links.max-failures-per-client:50}") int maxPerClient) {
        this.guests = guests;
        this.invitations = invitations;
        this.claim = claim;
        this.mapper = mapper;
        this.limiter = limiter;
        this.maxPerCode = maxPerCode;
        this.maxPerClient = maxPerClient;
    }

    /** One ceremony in progress: a new passkey, or an assertion of the bound person or of whoever answers. */
    static class Pending {
        final String code;
        final long guestId;
        final Long holderId;
        final long expires = System.currentTimeMillis() + TTL;
        final PasskeyClaim.NewPasskey registration;
        final AssertionRequest assertion;

        Pending(String code, long guestId, Long holderId, PasskeyClaim.NewPasskey registration, AssertionRequest assertion) {
            this.code = code; this.guestId = guestId; this.holderId = holderId;
            this.registration = registration; this.assertion = assertion;
        }
    }

    private static ResponseStatusException fail(HttpStatus status, String message) {
        return new ResponseStatusException(status, message);
    }

    private InvitationGuest usable(String code) {
        InvitationGuest guest = guests.findByCode(code).orElseThrow(() -> fail(HttpStatus.NOT_FOUND, "초대장을 찾을 수 없어요."));
        if (guest.revoked()) throw fail(HttpStatus.GONE, "사용할 수 없는 초대장이에요.");
        return guest;
    }

    /** Guessing at addresses is limited per address and per client, as for links. */
    private void takeAttempt(String code, String client) {
        String perCode = "invite-code:" + code;
        boolean allowed = limiter.take(perCode, maxPerCode, ATTEMPT_WINDOW);
        if (allowed && maxPerClient > 0 && !limiter.take("invite-client:" + client, maxPerClient, ATTEMPT_WINDOW)) {
            limiter.refund(perCode);
            allowed = false;
        }
        if (!allowed) throw fail(HttpStatus.TOO_MANY_REQUESTS, "시도가 너무 많아요. 15분 뒤에 다시 시도해 주세요.");
    }

    private void refund(String code, String client) {
        limiter.refund("invite-code:" + code);
        if (maxPerClient > 0) limiter.refund("invite-client:" + client);
    }

    public Map<String, Object> start(String code, String choice, String client, HttpSession session) {
        synchronized (session) { session.removeAttribute(PENDING); }
        takeAttempt(code, client);
        InvitationGuest guest;
        boolean unknown = false;
        try {
            guest = guests.findByCode(code).orElse(null);
            if (guest == null) { unknown = true; throw fail(HttpStatus.NOT_FOUND, "초대장을 찾을 수 없어요."); }
            if (guest.revoked()) throw fail(HttpStatus.GONE, "사용할 수 없는 초대장이에요.");
        } finally {
            if (!unknown) refund(code, client);
        }
        Pending pending;
        String options;
        try {
            if (guest.claimed()) {
                AssertionRequest request = claim.startHolder(guest.holderId, TTL);
                pending = new Pending(code, guest.id, guest.holderId, null, request);
                options = request.toCredentialsGetJson();
            } else if ("existing".equals(choice)) {
                AssertionRequest request = claim.startExisting(TTL);
                pending = new Pending(code, guest.id, null, null, request);
                options = request.toCredentialsGetJson();
            } else {
                PasskeyClaim.NewPasskey request = claim.startNew(guest.email, null, false, TTL);
                pending = new Pending(code, guest.id, null, request, null);
                options = request.options().toCredentialsCreateJson();
            }
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("mode", pending.registration != null ? "register" : "authenticate");
            result.put("options", mapper.readTree(options));
            synchronized (session) { session.setAttribute(PENDING, pending); }
            return result;
        } catch (java.io.IOException e) {
            throw new IllegalStateException("Cannot encode passkey options", e);
        }
    }

    @Transactional
    public Map<String, Object> finish(String code, JsonNode credential, HttpSession session) {
        Pending pending;
        synchronized (session) {
            pending = (Pending) session.getAttribute(PENDING);
            session.removeAttribute(PENDING); // consume even invalid responses, before validation
        }
        if (pending == null || !pending.code.equals(code) || pending.expires <= System.currentTimeMillis()) {
            throw fail(HttpStatus.BAD_REQUEST, "인증 시간이 지났어요. 버튼을 눌러 다시 시도해 주세요.");
        }
        if (credential == null || credential.toString().length() > 65536) {
            throw fail(HttpStatus.BAD_REQUEST, "패스키 응답을 확인할 수 없어요.");
        }
        InvitationGuest guest = usable(code);
        if (pending.holderId != null && !pending.holderId.equals(guest.holderId)) {
            throw fail(HttpStatus.CONFLICT, "이미 다른 분이 확인한 초대장이에요.");
        }
        long holderId;
        if (pending.registration != null) {
            if (guest.claimed()) throw fail(HttpStatus.CONFLICT, "이미 다른 분이 확인한 초대장이에요.");
            holderId = claim.create(pending.registration, claim.verify(pending.registration, credential));
            if (guests.bindIfUnclaimed(guest.id, holderId) == 0) throw notBound(guest.id);
        } else {
            HolderRepository.Credential used = claim.answer(pending.assertion, credential, "등록한 패스키로 다시 시도해 주세요.");
            holderId = used.holderId;
            if (pending.holderId != null) {
                if (holderId != pending.holderId) throw fail(HttpStatus.FORBIDDEN, "이 초대장에 등록된 패스키가 아니에요.");
            } else if (guests.bindIfUnclaimed(guest.id, holderId) == 0) {
                InvitationGuest now = guests.findById(guest.id).orElse(null);
                if (now == null || now.revoked() || now.holderId == null || now.holderId != holderId) throw notBound(guest.id);
            }
        }
        InvitationGuest proven = guests.findById(guest.id).orElseThrow();
        invitations.boundTo(proven, holderId);
        invitations.granted(session, proven);
        Invitation invitation = invitations.find(proven.invitationId)
            .orElseThrow(() -> fail(HttpStatus.NOT_FOUND, "초대장을 찾을 수 없어요."));
        Map<String, Object> opened = new LinkedHashMap<>();
        opened.put("invitation", invitations.forGuest(invitation, proven));
        return opened;
    }

    private ResponseStatusException notBound(long guestId) {
        InvitationGuest now = guests.findById(guestId).orElse(null);
        if (now == null || now.revoked()) return fail(HttpStatus.GONE, "사용할 수 없는 초대장이에요.");
        return fail(HttpStatus.CONFLICT, "이미 다른 분이 확인한 초대장이에요.");
    }
}
