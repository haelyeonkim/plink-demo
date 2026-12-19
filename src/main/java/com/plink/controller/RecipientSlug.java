package com.plink.controller;

import com.plink.service.LinkAddresses;
import com.plink.service.LinkService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * The rule {@code GET /api/links/s/{slug}/{code}} applies, for every other endpoint under
 * that address: a slug that names a different account is not this link's address. A
 * bare {@code /s/{code}} carries no slug and is left to the endpoint, as before.
 */
@Component
public class RecipientSlug {
    private final LinkService links;
    private final LinkAddresses addresses;

    public RecipientSlug(LinkService links, LinkAddresses addresses) {
        this.links = links;
        this.addresses = addresses;
    }

    /** Refuses, as not found, an address whose slug is not the issuing account's. */
    public void check(String slug, String code) {
        if (slug == null || slug.isBlank()) return;
        boolean matches = links.recipientByCode(code)
            .flatMap(recipient -> links.getLink(recipient.linkId))
            .map(link -> addresses.matches(link, slug))
            .orElse(true); // an unknown code gets the endpoint's own answer
        if (!matches) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "링크를 찾을 수 없어요.");
    }
}
