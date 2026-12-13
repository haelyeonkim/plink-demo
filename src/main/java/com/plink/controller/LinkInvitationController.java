package com.plink.controller;

import com.plink.service.LinkInvitationService;
import jakarta.servlet.http.HttpSession;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** A recipient's answer to the invitation their link carries. */
@RestController
@RequestMapping({ "/api/links/s/{code}/rsvp", "/api/links/s/{slug}/{code}/rsvp" })
public class LinkInvitationController {
    private final LinkInvitationService invitations;

    public LinkInvitationController(LinkInvitationService invitations) { this.invitations = invitations; }

    @PostMapping
    public Map<String, Object> reply(@PathVariable String code, @RequestBody Map<String, Object> body,
            HttpSession session) {
        Object answer = body == null ? null : body.get("answer");
        return invitations.reply(code, answer == null ? null : answer.toString(), session);
    }
}
