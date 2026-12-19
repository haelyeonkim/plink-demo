package com.plink.service;

import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Predicate;

/**
 * Counts failed attempts per key inside a fixed window, in memory.
 *
 * <p>Each deployment runs as one process, so a map is enough; a restart forgets the
 * counts, which only ever errs towards letting somebody try again. Keys carry their own
 * prefix ("link-code:", "admin:" ...) so unrelated limits never share a counter.
 */
@Component
public class AttemptLimiter {
    private static final int PRUNE_AT = 10_000;

    private static final class Window {
        final long resetsAt;
        int failures;

        Window(long resetsAt) { this.resetsAt = resetsAt; }
    }

    private final Map<String, Window> windows = new ConcurrentHashMap<>();

    /** Whether this key has already used up its failures for the current window. */
    public boolean blocked(String key, int maxFailures) {
        Window window = windows.get(key);
        if (window == null) return false;
        if (window.resetsAt <= System.currentTimeMillis()) {
            windows.remove(key, window);
            return false;
        }
        synchronized (window) { return window.failures >= maxFailures; }
    }

    /** Counts one failure; the window starts at the first failure, not at a fixed clock. */
    public void fail(String key, Duration window) {
        long now = System.currentTimeMillis();
        if (windows.size() > PRUNE_AT) prune(now);
        Window current = windows.compute(key, (ignored, existing) ->
            existing == null || existing.resetsAt <= now ? new Window(now + window.toMillis()) : existing);
        synchronized (current) { current.failures++; }
    }

    /**
     * Spends one attempt in the step that checks one is left, before the caller compares
     * anything. Checking {@link #blocked} first and counting the failure after the
     * comparison let parallel guesses all read the same count and all get compared; here
     * they queue on the window, and only as many as are allowed get through. A try that
     * turns out right gives its attempt back with {@link #refund} or {@link #clear}.
     *
     * @return false when the attempts for this window are already used up
     */
    public boolean take(String key, int maxAttempts, Duration window) {
        long now = System.currentTimeMillis();
        if (windows.size() > PRUNE_AT) prune(now);
        boolean[] taken = { false };
        windows.compute(key, (ignored, existing) -> {
            Window current = existing == null || existing.resetsAt <= now
                ? new Window(now + window.toMillis()) : existing;
            synchronized (current) {
                if (current.failures < maxAttempts) {
                    current.failures++;
                    taken[0] = true;
                }
            }
            return current;
        });
        return taken[0];
    }

    /** Gives back an attempt {@link #take} spent on a try that was not a failure after all. */
    public void refund(String key) {
        windows.computeIfPresent(key, (ignored, current) -> {
            synchronized (current) { if (current.failures > 0) current.failures--; }
            return current;
        });
    }

    /** Forgets a key, after a success that proves the earlier failures were mistakes. */
    public void clear(String key) {
        windows.remove(key);
    }

    /** Forgets every key the test accepts: one person's limits across all the keys they were counted under. */
    public void clearIf(Predicate<String> key) {
        windows.keySet().removeIf(key);
    }

    /** The keys starting with this prefix that have used up their attempts in the current window. */
    public List<String> blockedKeys(String prefix, int maxFailures) {
        long now = System.currentTimeMillis();
        List<String> blocked = new ArrayList<>();
        windows.forEach((key, window) -> {
            if (!key.startsWith(prefix) || window.resetsAt <= now) return;
            synchronized (window) { if (window.failures >= maxFailures) blocked.add(key); }
        });
        return blocked;
    }

    private void prune(long now) {
        for (Iterator<Window> it = windows.values().iterator(); it.hasNext(); ) {
            if (it.next().resetsAt <= now) it.remove();
        }
    }
}
