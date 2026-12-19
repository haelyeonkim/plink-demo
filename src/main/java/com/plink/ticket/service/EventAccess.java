package com.plink.ticket.service;

import com.plink.account.AdminAccountRepository;
import com.plink.account.AdminPrincipal;
import com.plink.account.CurrentUser;
import com.plink.ticket.model.EventSession;
import com.plink.ticket.repository.EventSessionRepository;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Whose ticket events are whose. An event belongs to the account that made it, and only
 * that account - or an owner account, which manages every event - may see or change it or
 * anything in it. Everyone else is told it does not exist, as with another account's link.
 *
 * <p>Every console route that names an event, or something that belongs to one (a ticket,
 * a gate, a booth, ...), is held to this in one place: {@code EventScopeInterceptor} asks
 * here before the controller runs. The list, the live channel and invitations ask here
 * directly.
 */
@Component
public class EventAccess {
    /** What the console says of an event that is not there, and of one that is not yours. */
    public static final String NO_EVENT = "이벤트를 찾을 수 없어요.";

    /** Who is asking: their subject, and whether they are an owner account. */
    public record Actor(String subject, boolean owner) {
        public static Optional<Actor> of(Authentication authentication) {
            return CurrentUser.of(authentication).map(user -> new Actor(user.subject,
                authentication.getPrincipal() instanceof AdminPrincipal admin && admin.owner));
        }
    }

    /**
     * The things a console route can name that belong to an event, by the path variable
     * that names them: the table that holds them and what the console says when one is
     * missing. Ids are text because gates are named by text.
     */
    public enum Part {
        TICKET("ticket", "입장권을 찾을 수 없어요."),
        GATE("gate", "게이트를 찾을 수 없어요."),
        FIELD("ticket_field", "항목을 찾을 수 없어요."),
        BOOTH("booth", "부스를 찾을 수 없어요."),
        OFFER("coupon_offer", "쿠폰 종류를 찾을 수 없어요."),
        BOOTH_MANAGER("booth_manager", "부스 관리자를 찾을 수 없어요.");

        final String table;
        public final String missing;

        Part(String table, String missing) {
            this.table = table;
            this.missing = missing;
        }
    }

    /** The path variables that name a part of an event, as the console's routes spell them. */
    public static final Map<String, Part> PATH_VARIABLES = Map.of(
        "ticketId", Part.TICKET,
        "gateId", Part.GATE,
        "fieldId", Part.FIELD,
        "boothId", Part.BOOTH,
        "offerId", Part.OFFER,
        "managerId", Part.BOOTH_MANAGER);

    private final EventSessionRepository sessions;
    private final AdminAccountRepository accounts;
    private final JdbcTemplate jdbc;

    public EventAccess(EventSessionRepository sessions, AdminAccountRepository accounts, JdbcTemplate jdbc) {
        this.sessions = sessions;
        this.accounts = accounts;
        this.jdbc = jdbc;
    }

    public static boolean manages(Actor actor, EventSession session) {
        return actor.owner() || (session.ownerSub != null && session.ownerSub.equals(actor.subject()));
    }

    /** The event, if the signed-in account may manage it; otherwise 404, as if it were not there. */
    public EventSession requireOwnedSession(long id, Authentication user) {
        Actor actor = Actor.of(user).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, NO_EVENT));
        return requireOwnedSession(id, actor, NO_EVENT);
    }

    public EventSession requireOwnedSession(long id, Actor actor, String missing) {
        return sessions.findById(id).filter(session -> manages(actor, session))
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, missing));
    }

    /**
     * That the part named belongs to an event the actor may manage. One that does not exist
     * is let through for its route to answer as it always has.
     */
    public void requireOwnedPart(Part part, String id, Actor actor) {
        Optional<Long> sessionId = sessionOf(part, id);
        if (sessionId.isPresent()) requireOwnedSession(sessionId.get(), actor, part.missing);
    }

    /** The event a ticket, gate, booth, ... belongs to. */
    public Optional<Long> sessionOf(Part part, String id) {
        Object key = id;
        if (part != Part.GATE) {
            try { key = Long.parseLong(id); }
            catch (NumberFormatException malformed) { return Optional.empty(); }
        }
        return jdbc.queryForList("SELECT session_id FROM " + part.table + " WHERE id = ?", Long.class, key)
            .stream().findFirst();
    }

    /** The events this account's console lists: its own, or every one for an owner. */
    public List<EventSession> visible(Actor actor) {
        return actor.owner() ? sessions.findAll() : sessions.findByOwner(actor.subject());
    }

    /**
     * The actor a stored subject stands for, when no request carries one - an invitation's
     * owner, for instance. A local account is an owner if its row says so now.
     */
    public Actor actorFor(String subject) {
        boolean owner = false;
        if (subject != null && subject.startsWith("local:")) {
            try {
                owner = accounts.findById(Long.parseLong(subject.substring("local:".length())))
                    .map(account -> account.owner).orElse(false);
            } catch (NumberFormatException malformed) {
                owner = false;
            }
        }
        return new Actor(subject, owner);
    }

    /** Whether the account behind a stored subject may manage this event. */
    public boolean manages(String subject, EventSession session) {
        return manages(actorFor(subject), session);
    }
}
