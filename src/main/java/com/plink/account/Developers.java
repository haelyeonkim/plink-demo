package com.plink.account;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Who may read the service's raw log: owners whose address the server's own configuration
 * names. It is not a switch on the accounts screen, so an owner cannot grant it to
 * themselves. With no list configured, the bootstrap administrator - whoever set the
 * server up - is the one developer.
 */
@Component
public class Developers {
    private final Set<String> emails;

    public Developers(@Value("${plink.admin.developers:}") String listed,
            @Value("${plink.admin.email:}") String bootstrap) {
        String source = listed == null || listed.isBlank() ? bootstrap : listed;
        this.emails = Arrays.stream(String.valueOf(source).split("[,\\s]+"))
            .map(email -> email.trim().toLowerCase(Locale.ROOT))
            .filter(email -> !email.isEmpty())
            .collect(Collectors.toUnmodifiableSet());
    }

    /** Whether this account carries the developer scope: an owner, and named. */
    public boolean of(AdminAccount account) {
        return account != null && account.owner && account.email != null
            && emails.contains(account.email.trim().toLowerCase(Locale.ROOT));
    }
}
