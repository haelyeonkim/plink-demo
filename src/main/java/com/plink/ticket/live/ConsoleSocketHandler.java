package com.plink.ticket.live;

import com.plink.account.AdminAccount;
import com.plink.account.AdminAccountRepository;
import com.plink.account.AdminPrincipal;
import com.plink.config.SecurityConfig;
import com.plink.ticket.service.EventAccess;
import jakarta.servlet.http.HttpSession;
import jakarta.servlet.http.HttpSessionEvent;
import jakarta.servlet.http.HttpSessionListener;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import org.springframework.web.socket.server.support.HttpSessionHandshakeInterceptor;

import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The console's live channel: /ws/admin/sessions/{id}.
 *
 * <p>Authorised from the signed-in HTTP session copied onto the handshake, so the same
 * account that may open the ticket console may watch it - by the same rule
 * ({@link SecurityConfig#grants}). A socket is not a way around the permission the filter
 * chain enforces on every other ticket route, nor narrower than it.
 *
 * <p>Nor does it outlast that permission. The filter chain asks on every request; a
 * socket makes one request and then only listens, so it is asked again here: at once
 * when its HTTP session ends - signing out, or the session check throwing it out - and,
 * every few seconds, against the account as it stands now, for the changes that reach a
 * session only on its next request: the ticket permission taken away, the account
 * deleted, the password reset.
 */
@Component
public class ConsoleSocketHandler extends TextWebSocketHandler implements HttpSessionListener {
    /** The signed-in HTTP session itself, not a copy of what it held at the handshake. */
    public static final String HTTP_SESSION_KEY = "plink.live.httpSession";
    /** How often open channels are held to the account as it is now. */
    static final long RECHECK_MILLIS = 5_000;

    private final LiveEvents events;
    private final LiveSnapshots snapshots;
    private final AdminAccountRepository accounts;
    private final EventAccess access;
    private final Set<WebSocketSession> open = ConcurrentHashMap.newKeySet();

    public ConsoleSocketHandler(LiveEvents events, LiveSnapshots snapshots, AdminAccountRepository accounts,
            EventAccess access) {
        this.events = events;
        this.snapshots = snapshots;
        this.accounts = accounts;
        this.access = access;
    }

    /**
     * The handshake for this channel: the session's attributes as usual, and the session
     * too, so the channel can tell later whether it still stands and who it now says
     * is signed in.
     */
    public static HttpSessionHandshakeInterceptor handshake() {
        HttpSessionHandshakeInterceptor handshake = new HttpSessionHandshakeInterceptor() {
            @Override
            public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                    WebSocketHandler handler, Map<String, Object> attributes) throws Exception {
                boolean proceed = super.beforeHandshake(request, response, handler, attributes);
                if (request instanceof ServletServerHttpRequest servlet) {
                    HttpSession session = servlet.getServletRequest().getSession(false);
                    if (session != null) attributes.put(HTTP_SESSION_KEY, session);
                }
                return proceed;
            }
        };
        // Never create a session for a visitor who has none.
        handshake.setCreateSession(false);
        return handshake;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession socket) throws Exception {
        if (!allowed(socket)) { socket.close(CloseStatus.POLICY_VIOLATION); return; }
        String[] parts = socket.getUri() == null ? new String[0] : socket.getUri().getPath().split("/");
        // /ws/admin/sessions/{id}
        if (parts.length < 5) { socket.close(CloseStatus.BAD_DATA); return; }
        long sessionId;
        try { sessionId = Long.parseLong(parts[4]); }
        catch (NumberFormatException malformed) { socket.close(CloseStatus.BAD_DATA); return; }
        // Another account's event is not there for this one, as on every console route.
        if (!manages(authentication(socket), sessionId)) { socket.close(CloseStatus.POLICY_VIOLATION); return; }

        socket.getAttributes().put(TicketSocketHandler.SESSION_KEY, sessionId);
        open.add(socket);
        events.join(sessionId, socket);
        events.send(socket, "OCCUPANCY", snapshots.occupancy(sessionId));
    }

    private boolean allowed(WebSocketSession socket) {
        // The very rule /api/admin/** is held to, Google sign-ins included: the channel
        // only shows what those routes already do.
        return SecurityConfig.grants(authentication(socket), AdminPrincipal.TICKETS, true);
    }

    private static Authentication authentication(WebSocketSession socket) {
        Object context = socket.getAttributes()
            .get(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
        return context instanceof SecurityContext security ? security.getAuthentication() : null;
    }

    /** Whether the signed-in account may watch this event: its own, or any for an owner. */
    private boolean manages(Authentication signedIn, long sessionId) {
        return EventAccess.Actor.of(signedIn)
            .map(actor -> manages(actor, sessionId)).orElse(false);
    }

    private boolean manages(EventAccess.Actor actor, long sessionId) {
        try {
            access.requireOwnedSession(sessionId, actor, EventAccess.NO_EVENT);
            return true;
        } catch (org.springframework.web.server.ResponseStatusException notTheirs) {
            return false;
        }
    }

    /**
     * Whether the channel may go on: its HTTP session still stands and still grants the
     * console, and a local account behind it still exists, still has the password the
     * sign-in proved, and still has the ticket permission.
     */
    boolean stillAllowed(WebSocketSession socket, Map<Long, Optional<AdminAccount>> looked) {
        Object context;
        if (socket.getAttributes().get(HTTP_SESSION_KEY) instanceof HttpSession session) {
            try {
                context = session.getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
            } catch (IllegalStateException invalidated) {
                return false;
            }
        } else {
            context = socket.getAttributes().get(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
        }
        if (!(context instanceof SecurityContext security)) return false;
        Authentication current = security.getAuthentication();
        if (!SecurityConfig.grants(current, AdminPrincipal.TICKETS, true)) return false;
        if (!(current.getPrincipal() instanceof AdminPrincipal admin)) return true;
        Optional<AdminAccount> account = looked.computeIfAbsent(admin.id, accounts::findById);
        if (account.isEmpty()
                || !AdminPrincipal.stamp(account.get().passwordHash).equals(admin.credentialStamp)
                || !account.get().canTickets) {
            return false;
        }
        // An owner watching someone else's event stops once the account is an owner no more.
        if (account.get().owner || !(socket.getAttributes().get(TicketSocketHandler.SESSION_KEY) instanceof Long id)) {
            return true;
        }
        return manages(new EventAccess.Actor(admin.subject(), false), id);
    }

    /** Holds every open console channel to the account as it is now; one read per account. */
    @Scheduled(initialDelay = RECHECK_MILLIS, fixedDelay = RECHECK_MILLIS)
    public void recheck() {
        if (open.isEmpty()) return;
        Map<Long, Optional<AdminAccount>> looked = new HashMap<>();
        for (WebSocketSession socket : open) {
            if (!socket.isOpen()) { forget(socket); continue; }
            boolean allowed;
            try {
                allowed = stillAllowed(socket, looked);
            } catch (RuntimeException unreadable) {
                // A database that cannot answer now is asked again next round.
                continue;
            }
            if (!allowed) shut(socket);
        }
    }

    /** Signing out, or a session thrown out by the session check: its channels end with it. */
    @Override
    public void sessionDestroyed(HttpSessionEvent event) {
        String ended = event.getSession().getId();
        for (WebSocketSession socket : open) {
            if (socket.getAttributes().get(HTTP_SESSION_KEY) instanceof HttpSession session
                    && ended.equals(idOf(session))) {
                shut(socket);
            }
        }
    }

    private static String idOf(HttpSession session) {
        try { return session.getId(); } catch (IllegalStateException gone) { return null; }
    }

    /** Out of the listeners first, so nothing more is sent while the close goes through. */
    private void shut(WebSocketSession socket) {
        forget(socket);
        try { socket.close(CloseStatus.POLICY_VIOLATION); } catch (IOException ignored) { /* already gone */ }
    }

    private void forget(WebSocketSession socket) {
        open.remove(socket);
        Object sessionId = socket.getAttributes().get(TicketSocketHandler.SESSION_KEY);
        if (sessionId instanceof Long id) events.leave(id, socket);
    }

    @Override
    public void afterConnectionClosed(WebSocketSession socket, CloseStatus status) {
        forget(socket);
    }

    @Override
    public void handleTransportError(WebSocketSession socket, Throwable error) {
        afterConnectionClosed(socket, CloseStatus.SERVER_ERROR);
    }
}
