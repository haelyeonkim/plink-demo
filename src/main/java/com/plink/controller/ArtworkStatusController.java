package com.plink.controller;

import com.plink.service.ArtworkStatusEvents;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
public class ArtworkStatusController {
    private final ArtworkStatusEvents events;
    private final RecipientSlug slugs;
    public ArtworkStatusController(ArtworkStatusEvents events, RecipientSlug slugs) { this.events = events; this.slugs = slugs; }

    @GetMapping(value = {"/api/links/s/{code}/artwork-status/events",
        "/api/links/s/{slug}/{code}/artwork-status/events"}, produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public ResponseEntity<SseEmitter> events(@PathVariable(required = false) String slug, @PathVariable String code,
            HttpServletRequest request) {
        slugs.check(slug, code);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header("X-Accel-Buffering", "no")
            .body(events.subscribe(code, request.getSession(false)));
    }
}
