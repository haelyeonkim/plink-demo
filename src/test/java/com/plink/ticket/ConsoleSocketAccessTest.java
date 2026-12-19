package com.plink.ticket;

import com.plink.account.AdminAccount;
import com.plink.account.AdminAccountRepository;
import jakarta.servlet.http.HttpSessionEvent;
import org.springframework.mock.web.MockHttpSession;
import com.plink.account.AdminPrincipal;
import com.plink.ticket.live.ConsoleSocketHandler;
import com.plink.ticket.live.LiveEvents;
import com.plink.ticket.live.LiveSnapshots;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;

import java.net.URI;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

/**
 * Who may open the console's live channel: exactly who may open the console's routes.
 * /api/admin/** lets an allow-listed Google sign-in in; the socket used to ask for the
 * ticket scope only, which a Google sign-in never carries.
 */
class ConsoleSocketAccessTest {
    private final LiveEvents events = mock(LiveEvents.class);
    private final AdminAccountRepository accounts = mock(AdminAccountRepository.class);
    private final com.plink.ticket.service.EventAccess access = mock(com.plink.ticket.service.EventAccess.class);
    private final ConsoleSocketHandler handler = new ConsoleSocketHandler(events, mock(LiveSnapshots.class), accounts, access);

    private WebSocketSession socket(Authentication signedIn) {
        Map<String, Object> attributes = new HashMap<>();
        if (signedIn != null) {
            attributes.put(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(signedIn));
        }
        WebSocketSession socket = mock(WebSocketSession.class);
        when(socket.getAttributes()).thenReturn(attributes);
        when(socket.getUri()).thenReturn(URI.create("ws://localhost/ws/admin/sessions/7"));
        return socket;
    }

    private static Authentication admin(boolean tickets) {
        AdminAccount account = new AdminAccount();
        account.id = 1;
        account.email = "admin@example.com";
        account.passwordHash = "unused";
        account.canLinks = true;
        account.canTickets = tickets;
        AdminPrincipal principal = new AdminPrincipal(account);
        return UsernamePasswordAuthenticationToken.authenticated(principal, null,
            principal.authorities().stream().map(SimpleGrantedAuthority::new).toList());
    }

    private static Authentication google() {
        DefaultOidcUser user = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")),
            OidcIdToken.withTokenValue("id-token").claim("sub", "google-1").claim("email", "staff@example.com").build());
        return new OAuth2AuthenticationToken(user, user.getAuthorities(), "google");
    }

    private void joins(Authentication signedIn) throws Exception {
        WebSocketSession socket = socket(signedIn);
        handler.afterConnectionEstablished(socket);
        verify(socket, never()).close(any(CloseStatus.class));
        verify(events).join(eq(7L), eq(socket));
        reset(events);
    }

    private void refused(Authentication signedIn) throws Exception {
        WebSocketSession socket = socket(signedIn);
        handler.afterConnectionEstablished(socket);
        verify(socket).close(CloseStatus.POLICY_VIOLATION);
        verify(events, never()).join(anyLong(), any());
    }

    @Test void theChannelOpensForWhoeverTheConsoleRoutesDo() throws Exception {
        joins(admin(true));
        joins(google());
        refused(admin(false));
        refused(null);
    }

    /** Another account's event is not there for this one: the channel closes before it joins. */
    @Test void anotherAccountsEventDoesNotOpen() throws Exception {
        when(access.requireOwnedSession(eq(7L), any(com.plink.ticket.service.EventAccess.Actor.class), any()))
            .thenThrow(new org.springframework.web.server.ResponseStatusException(
                org.springframework.http.HttpStatus.NOT_FOUND));
        refused(admin(true));
        refused(google());
    }

    /** An owner watching someone else's event is cut off once the account is no longer an owner. */
    @Test void anOwnerLosingTheRoleStopsWatchingOthersEvents() throws Exception {
        AdminAccount owner = account(true, "unused");
        owner.owner = true;
        when(accounts.findById(1L)).thenReturn(Optional.of(owner));
        WebSocketSession socket = opened(signedIn(admin(true)));
        handler.recheck();
        verify(socket, never()).close(any(CloseStatus.class));

        AdminAccount demoted = account(true, "unused");
        when(accounts.findById(1L)).thenReturn(Optional.of(demoted));
        when(access.requireOwnedSession(eq(7L), any(com.plink.ticket.service.EventAccess.Actor.class), any()))
            .thenThrow(new org.springframework.web.server.ResponseStatusException(
                org.springframework.http.HttpStatus.NOT_FOUND));
        handler.recheck();
        cutOff(socket);
    }

    // ---- After the handshake ----

    private static AdminAccount account(boolean tickets, String passwordHash) {
        AdminAccount account = new AdminAccount();
        account.id = 1;
        account.email = "admin@example.com";
        account.passwordHash = passwordHash;
        account.canLinks = true;
        account.canTickets = tickets;
        return account;
    }

    private static MockHttpSession signedIn(Authentication who) {
        MockHttpSession http = new MockHttpSession();
        http.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, new SecurityContextImpl(who));
        return http;
    }

    /** A console channel opened as the real handshake opens it: the session's copy, and the session. */
    private WebSocketSession opened(MockHttpSession http) throws Exception {
        WebSocketSession socket = socket(null);
        for (String name : java.util.Collections.list(http.getAttributeNames())) {
            socket.getAttributes().put(name, http.getAttribute(name));
        }
        socket.getAttributes().put(ConsoleSocketHandler.HTTP_SESSION_KEY, http);
        when(socket.isOpen()).thenReturn(true);
        handler.afterConnectionEstablished(socket);
        verify(socket, never()).close(any(CloseStatus.class));
        return socket;
    }

    private void cutOff(WebSocketSession socket) throws Exception {
        verify(socket).close(CloseStatus.POLICY_VIOLATION);
        verify(events).leave(7L, socket);
    }

    @Test void signingOutEndsTheChannel() throws Exception {
        when(accounts.findById(1L)).thenReturn(Optional.of(account(true, "unused")));
        MockHttpSession http = signedIn(admin(true));
        MockHttpSession other = signedIn(admin(true));
        WebSocketSession socket = opened(http);
        WebSocketSession kept = opened(other);

        // The container tells its listeners as the session ends.
        handler.sessionDestroyed(new HttpSessionEvent(http));
        http.invalidate();

        cutOff(socket);
        verify(kept, never()).close(any(CloseStatus.class));
    }

    /** Should the end of a session go unannounced, the next round finds it gone. */
    @Test void anInvalidatedSessionIsFoundOnTheNextRound() throws Exception {
        when(accounts.findById(1L)).thenReturn(Optional.of(account(true, "unused")));
        MockHttpSession http = signedIn(admin(true));
        WebSocketSession socket = opened(http);
        handler.recheck();
        verify(socket, never()).close(any(CloseStatus.class));

        http.invalidate();
        handler.recheck();
        cutOff(socket);
    }

    @Test void theAccountIsHeldToWhatItSaysNow() throws Exception {
        WebSocketSession unchanged = opened(signedIn(admin(true)));
        when(accounts.findById(1L)).thenReturn(Optional.of(account(true, "unused")));
        handler.recheck();
        verify(unchanged, never()).close(any(CloseStatus.class));

        // The owner takes the ticket permission away.
        when(accounts.findById(1L)).thenReturn(Optional.of(account(false, "unused")));
        handler.recheck();
        cutOff(unchanged);

        // The password is reset.
        WebSocketSession reset = opened(signedIn(admin(true)));
        when(accounts.findById(1L)).thenReturn(Optional.of(account(true, "a-new-hash")));
        handler.recheck();
        cutOff(reset);

        // The account is deleted.
        WebSocketSession deleted = opened(signedIn(admin(true)));
        when(accounts.findById(1L)).thenReturn(Optional.empty());
        handler.recheck();
        cutOff(deleted);
    }

    /** The session check writes a narrower sign-in into the session on the next request; the channel reads it. */
    @Test void aNarrowerSignInWrittenIntoTheSessionCountsAtOnce() throws Exception {
        when(accounts.findById(1L)).thenReturn(Optional.of(account(true, "unused")));
        MockHttpSession http = signedIn(admin(true));
        WebSocketSession socket = opened(http);
        http.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
            new SecurityContextImpl(admin(false)));
        handler.recheck();
        cutOff(socket);
    }

    @Test void aGoogleSignInStaysForAsLongAsItsSession() throws Exception {
        MockHttpSession http = signedIn(google());
        WebSocketSession socket = opened(http);
        handler.recheck();
        verify(socket, never()).close(any(CloseStatus.class));
        verifyNoInteractions(accounts);
        http.invalidate();
        handler.recheck();
        cutOff(socket);
    }
}
