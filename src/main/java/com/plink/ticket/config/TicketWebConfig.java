package com.plink.ticket.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class TicketWebConfig implements WebMvcConfigurer {
    /** The routes held to the caller's events. */
    public static final String EVENT_ROUTES = "/api/admin/**";
    /** Console routes under it that are not about one event, and are owners' anyway. */
    public static final String[] OTHER_ADMIN_ROUTES = {
        "/api/admin/data", "/api/admin/data/**", "/api/admin/artworks", "/api/admin/artworks/**" };

    private final MobileGateInterceptor mobileGate;
    private final EventScopeInterceptor eventScope;

    public TicketWebConfig(MobileGateInterceptor mobileGate, EventScopeInterceptor eventScope) {
        this.mobileGate = mobileGate;
        this.eventScope = eventScope;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        // Holder routes only - the ticket page and its face enrolment. Gate terminals and
        // the organiser console are tablets and desktops by design.
        registry.addInterceptor(mobileGate).addPathPatterns("/api/tickets/**");
        // The ticket console: each account its own events. The service's records and the
        // artwork library are owners' screens across every account, and stay so.
        registry.addInterceptor(eventScope).addPathPatterns(EVENT_ROUTES).excludePathPatterns(OTHER_ADMIN_ROUTES);
    }
}
