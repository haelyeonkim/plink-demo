package com.plink.controller;

import com.plink.model.Invitation;
import com.plink.model.InvitationGuest;
import com.plink.service.InvitationPasskeyService;
import com.plink.service.InvitationService;
import com.plink.service.LinkAddresses;
import com.plink.ticket.service.PasskeyClaim;
import com.plink.ticket.service.TicketService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

/** A guest's own invitation address: what it is, opening it with a passkey, and answering. */
@RestController
@RequestMapping({ "/api/links/i/{code}", "/api/links/i/{slug}/{code}" })
public class InvitationGuestController {
    private final InvitationService invitations;
    private final InvitationPasskeyService passkeys;
    private final LinkAddresses addresses;
    private final PasskeyClaim claim;

    public InvitationGuestController(InvitationService invitations, InvitationPasskeyService passkeys,
            LinkAddresses addresses, PasskeyClaim claim) {
        this.invitations = invitations;
        this.passkeys = passkeys;
        this.addresses = addresses;
        this.claim = claim;
    }

    /**
     * What the page needs before the passkey: whose it is, and which ceremony to offer. Once
     * the guest's passkey has opened it in this browser session, the invitation itself too,
     * so coming back to the page does not ask again.
     */
    @GetMapping
    public ResponseEntity<Map<String, Object>> info(@PathVariable String code, @PathVariable(required = false) String slug,
            HttpServletRequest request) {
        Optional<InvitationGuest> found = invitations.guestByCode(code);
        Optional<Invitation> invitation = found.flatMap(guest -> invitations.find(guest.invitationId));
        if (found.isEmpty() || invitation.isEmpty() || !addresses.matchesOwner(invitation.get().ownerSub, slug)) {
            return ResponseEntity.notFound().build();
        }
        InvitationGuest guest = found.get();
        invitations.recordOpen(guest);
        Map<String, Object> body = new LinkedHashMap<String, Object>();
        body.put("title", invitation.get().eventTitle);
        body.put("issuedTo", TicketService.mask(guest.email));
        body.put("claimed", guest.claimed());
        if (!guest.claimed()) body.put("suggest", claim.suggestion(guest.email, null));
        body.put("revoked", guest.revoked());
        body.put("issuer", addresses.slugForOwner(invitation.get().ownerSub).orElse(null));
        body.put("path", invitations.path(invitation.get(), guest));
        if (!guest.revoked() && guest.claimed() && invitations.isGranted(request.getSession(false), guest.id)) {
            body.put("invitation", invitations.forGuest(invitation.get(), guest));
        }
        return ResponseEntity.ok(body);
    }

    /**
     * Refuses an address whose slug names another account than the one that sent the
     * invitation, as {@link #info} does. Without a slug, or for a code nobody holds, the
     * request goes on as before: the service answers an unknown code itself.
     */
    private void requireIssuer(String code, String slug) {
        if (slug == null || slug.isBlank()) return;
        Optional<Invitation> invitation = invitations.guestByCode(code).flatMap(guest -> invitations.find(guest.invitationId));
        if (invitation.isPresent() && !addresses.matchesOwner(invitation.get().ownerSub, slug)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "초대장을 찾을 수 없어요.");
        }
    }

    @PostMapping("/passkey/options")
    public Map<String, Object> options(@PathVariable String code, @PathVariable(required = false) String slug,
            @RequestBody(required = false) Map<String, String> body, HttpServletRequest request, HttpSession session) {
        requireIssuer(code, slug);
        return passkeys.start(code, body == null ? null : body.get("choice"), request.getRemoteAddr(), session);
    }

    @PostMapping("/passkey/finish")
    public Map<String, Object> finish(@PathVariable String code, @PathVariable(required = false) String slug,
            @RequestBody JsonNode credential, HttpSession session) {
        requireIssuer(code, slug);
        return passkeys.finish(code, credential, session);
    }

    @PostMapping("/rsvp")
    public Map<String, Object> reply(@PathVariable String code, @PathVariable(required = false) String slug,
            @RequestBody Map<String, Object> body, HttpSession session) {
        requireIssuer(code, slug);
        Object answer = body == null ? null : body.get("answer");
        return invitations.reply(code, answer == null ? null : answer.toString(), session);
    }
}
