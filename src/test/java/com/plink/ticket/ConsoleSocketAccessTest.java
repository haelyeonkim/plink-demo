package com.plink.ticket;

import com.plink.account.AdminAccount;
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
    private final ConsoleSocketHandler handler = new ConsoleSocketHandler(events, mock(LiveSnapshots.class));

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
}
