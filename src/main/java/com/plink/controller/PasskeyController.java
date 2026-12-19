package com.plink.controller;

import tools.jackson.databind.JsonNode;
import com.plink.service.PasskeyService;
import org.springframework.web.bind.annotation.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import java.util.*;

@RestController
@RequestMapping({ "/api/links/s/{code}/passkey", "/api/links/s/{slug}/{code}/passkey" })
public class PasskeyController {
    private final PasskeyService service;
    private final RecipientSlug slugs;
    public PasskeyController(PasskeyService service, RecipientSlug slugs) { this.service=service; this.slugs=slugs; }

    /**
     * A registration or sign-in ceremony. An unclaimed link makes a new passkey unless the
     * body says {"choice":"existing"}, which asks for one the visitor already has.
     */
    @PostMapping("/options")
    public Map<String,Object> options(@PathVariable(required = false) String slug, @PathVariable String code,
            @RequestBody Map<String,String> body, HttpServletRequest request, HttpSession session) {
        slugs.check(slug, code);
        return service.start(code, body.get("password"), body.get("choice"), request.getRemoteAddr(), session);
    }

    /** Opens without a ceremony, when this session's invitation passkey already stands for the person. */
    @PostMapping("/session")
    public Map<String, Object> session(@PathVariable(required = false) String slug, @PathVariable String code,
            HttpSession session) {
        slugs.check(slug, code);
        return service.openGranted(code, session);
    }

    @PostMapping("/finish")
    public Map<String, Object> finish(@PathVariable(required = false) String slug, @PathVariable String code,
            @RequestBody JsonNode credential, HttpSession session) {
        slugs.check(slug, code);
        return service.finish(code, credential, session);
    }
}
