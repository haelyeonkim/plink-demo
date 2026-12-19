package com.plink.ticket.config;

import com.plink.ticket.service.EventAccess;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.HandlerMapping;

import java.util.Map;
import java.util.Set;

/**
 * Holds every ticket console route to the event it acts on (see {@link EventAccess}).
 *
 * <p>A route names its event as {@code /api/admin/sessions/{id}/...}, or names something
 * that belongs to one - {@code /tickets/{ticketId}}, {@code /gates/{gateId}}, ... - and
 * either way the event must be the caller's, or the caller an owner account; otherwise the
 * answer is the route's own 404. Asked here, before any controller, rather than in each of
 * them, so a route added later cannot forget. It fails closed: a console route that names
 * nothing this knows how to trace to an event is refused, unless it is one of the few that
 * answer for the caller's own events by themselves.
 */
@Component
public class EventScopeInterceptor implements HandlerInterceptor {
    /** The prefix of every route about one event. */
    static final String SESSION_ROUTE = "/api/admin/sessions/{id}";
    /** Routes that name no event: the list (filtered to the caller's) and making one (theirs). */
    static final Set<String> UNSCOPED = Set.of("/api/admin/sessions");

    private final EventAccess access;

    public EventScopeInterceptor(EventAccess access) { this.access = access; }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (!(handler instanceof HandlerMethod)) return true;
        String pattern = String.valueOf(request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE));
        if (UNSCOPED.contains(pattern)) return true;
        EventAccess.Actor actor = EventAccess.Actor.of(SecurityContextHolder.getContext().getAuthentication())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, EventAccess.NO_EVENT));
        @SuppressWarnings("unchecked")
        Map<String, String> variables = (Map<String, String>) request.getAttribute(
            HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE);
        boolean scoped = false;
        if (pattern.equals(SESSION_ROUTE) || pattern.startsWith(SESSION_ROUTE + "/")) {
            String id = variables == null ? null : variables.get("id");
            try {
                access.requireOwnedSession(Long.parseLong(String.valueOf(id)), actor, EventAccess.NO_EVENT);
            } catch (NumberFormatException malformed) {
                // Not an id at all: the route turns it away as malformed, and acts on nothing.
            }
            scoped = true;
        }
        if (variables != null) {
            for (Map.Entry<String, EventAccess.Part> named : EventAccess.PATH_VARIABLES.entrySet()) {
                String id = variables.get(named.getKey());
                if (id == null) continue;
                access.requireOwnedPart(named.getValue(), id, actor);
                scoped = true;
            }
        }
        if (!scoped) {
            // A console route that names no event this can see: nothing to hold it to.
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, EventAccess.NO_EVENT);
        }
        return true;
    }

    /** Whether a console route is one this holds to an event, for the guard test. */
    public static boolean covers(String pattern) {
        if (UNSCOPED.contains(pattern)) return true;
        if (pattern.equals(SESSION_ROUTE) || pattern.startsWith(SESSION_ROUTE + "/")) return true;
        return EventAccess.PATH_VARIABLES.keySet().stream().anyMatch(name -> pattern.contains("{" + name + "}"));
    }
}
