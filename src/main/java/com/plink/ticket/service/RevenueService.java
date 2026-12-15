package com.plink.ticket.service;

import com.plink.activity.DataQueryService;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * Entry prices and what they came to. Passlink takes no payments: the organiser records
 * what each ticket sold for - by the event's price list when it is issued, or by hand - and
 * the report adds that up against who actually came through the gate.
 */
@Service
public class RevenueService {
    /** Generous for an entry fee, and well inside a long. */
    public static final long MAX_AMOUNT = 100_000_000L;
    private static final String BASE = "";

    private final JdbcTemplate jdbc;

    public RevenueService(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    // ---- Prices --------------------------------------------------------------------------

    /** The event's price list: the base price, and one per tier. */
    public Map<String, Object> prices(long sessionId) {
        Long base = null;
        Map<String, Long> tiers = new TreeMap<String, Long>();
        for (Map<String, Object> row : jdbc.queryForList(
                "SELECT tier, amount FROM ticket_price WHERE session_id = ?", sessionId)) {
            String tier = String.valueOf(row.get("tier"));
            long amount = ((Number) row.get("amount")).longValue();
            if (BASE.equals(tier)) base = amount; else tiers.put(tier, amount);
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("base", base);
        out.put("tiers", tiers);
        return out;
    }

    /** Replaces the price list. A tier left out, or a null amount, has no price of its own. */
    @Transactional
    public Map<String, Object> savePrices(long sessionId, Object base, Map<?, ?> tiers) {
        Long baseAmount = amount(base);
        Map<String, Long> list = new LinkedHashMap<String, Long>();
        if (tiers != null) {
            for (Map.Entry<?, ?> entry : tiers.entrySet()) {
                String tier = entry.getKey() == null ? "" : entry.getKey().toString().trim();
                if (tier.isEmpty() || tier.length() > 32) continue;
                Long value = amount(entry.getValue());
                if (value != null) list.put(tier, value);
            }
        }
        jdbc.update("DELETE FROM ticket_price WHERE session_id = ?", sessionId);
        if (baseAmount != null) {
            jdbc.update("INSERT INTO ticket_price (session_id, tier, amount) VALUES (?, ?, ?)", sessionId, BASE, baseAmount);
        }
        for (Map.Entry<String, Long> entry : list.entrySet()) {
            jdbc.update("INSERT INTO ticket_price (session_id, tier, amount) VALUES (?, ?, ?)",
                sessionId, entry.getKey(), entry.getValue());
        }
        return prices(sessionId);
    }

    /**
     * Reads an amount as the console or a spreadsheet writes it: "15,000원", "15000", 0.
     * Blank is no amount; anything else that is not a whole number of won is refused.
     */
    public static Long amount(Object raw) {
        if (raw == null) return null;
        if (raw instanceof Number number) return checked(number.doubleValue() == Math.rint(number.doubleValue())
            ? number.longValue() : -1);
        String text = raw.toString().replace(",", "").replace("원", "").replace("₩", "").replace(" ", "").trim();
        if (text.isEmpty()) return null;
        if (!text.matches("\\d{1,12}")) throw bad();
        return checked(Long.parseLong(text));
    }

    private static Long checked(long value) {
        if (value < 0 || value > MAX_AMOUNT) throw bad();
        return value;
    }

    private static ResponseStatusException bad() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "입장료는 0원 이상의 숫자로 입력해 주세요.");
    }

    // ---- Amounts on tickets ----------------------------------------------------------------

    /** Records the event's price for a ticket just issued: its tier's, else the base price, else nothing. */
    public void applyListPrice(long ticketId) {
        jdbc.update("UPDATE ticket SET price_amount = COALESCE("
            + "(SELECT p.amount FROM ticket_price p WHERE p.session_id = ticket.session_id AND p.tier = ticket.tier), "
            + "(SELECT p.amount FROM ticket_price p WHERE p.session_id = ticket.session_id AND p.tier = '')) "
            + "WHERE id = ?", ticketId);
    }

    /** Records an amount on one ticket; null clears it to "not recorded". */
    public void record(long ticketId, Long amount) {
        jdbc.update("UPDATE ticket SET price_amount = ? WHERE id = ?", amount, ticketId);
    }

    /** Records one amount on many tickets of an event; tickets of other events are left alone. */
    public int record(long sessionId, List<Long> ticketIds, Long amount) {
        int changed = 0;
        for (Long id : ticketIds) {
            changed += jdbc.update("UPDATE ticket SET price_amount = ? WHERE id = ? AND session_id = ?", amount, id, sessionId);
        }
        return changed;
    }

    // ---- The report ------------------------------------------------------------------------

    /** One group's figures: tickets that count, what they came to, and how many of them came. */
    private static final class Tally {
        long tickets, revenue, priced, free, admitted, admittedRevenue, noShow, noShowRevenue;

        void add(Long price, boolean came) {
            tickets++;
            long value = price == null ? 0 : price;
            if (price != null) priced++;
            if (price != null && price == 0) free++;
            revenue += value;
            if (came) { admitted++; admittedRevenue += value; } else { noShow++; noShowRevenue += value; }
        }

        Map<String, Object> view() {
            Map<String, Object> out = new LinkedHashMap<String, Object>();
            out.put("tickets", tickets);
            out.put("revenue", revenue);
            out.put("priced", priced);
            out.put("unpriced", tickets - priced);
            out.put("free", free);
            out.put("admitted", admitted);
            out.put("admittedRevenue", admittedRevenue);
            out.put("noShow", noShow);
            out.put("noShowRevenue", noShowRevenue);
            return out;
        }
    }

    /**
     * What the event's tickets came to. Every live ticket counts at its recorded amount;
     * one that has been through the gate at least once is "admitted", the rest are no-shows.
     * Tickets switched off are left out of the revenue and shown on their own.
     */
    public Map<String, Object> report(long sessionId) {
        Map<String, Object> prices = prices(sessionId);
        @SuppressWarnings("unchecked") Map<String, Long> list = (Map<String, Long>) prices.get("tiers");
        Map<Long, String> passNames = new HashMap<Long, String>();
        for (Map<String, Object> row : jdbc.queryForList("SELECT id, name FROM ticket_pass WHERE session_id = ?", sessionId)) {
            passNames.put(((Number) row.get("id")).longValue(), String.valueOf(row.get("name")));
        }

        Tally total = new Tally();
        Map<String, Tally> byTier = new TreeMap<String, Tally>();
        Map<String, Tally> byPass = new TreeMap<String, Tally>();
        Map<String, long[]> byDay = new TreeMap<String, long[]>();
        long paid = 0, paidSum = 0, invited = 0, revoked = 0, revokedAmount = 0;
        for (Map<String, Object> row : jdbc.queryForList(
                "SELECT t.tier, t.pass_id, t.status, t.invited_by, t.created_at, t.price_amount, "
                + "(SELECT COUNT(*) FROM admission_event a WHERE a.ticket_id = t.id AND a.result = 'ADMITTED') AS entries "
                + "FROM ticket t WHERE t.session_id = ?", sessionId)) {
            Long price = row.get("price_amount") == null ? null : ((Number) row.get("price_amount")).longValue();
            if ("REVOKED".equals(row.get("status"))) {
                revoked++;
                revokedAmount += price == null ? 0 : price;
                continue;
            }
            boolean came = ((Number) row.get("entries")).longValue() > 0;
            total.add(price, came);
            String tier = row.get("tier") == null ? "" : row.get("tier").toString();
            byTier.computeIfAbsent(tier, key -> new Tally()).add(price, came);
            if (row.get("pass_id") != null) {
                String pass = passNames.getOrDefault(((Number) row.get("pass_id")).longValue(), "삭제된 입장권 종류");
                byPass.computeIfAbsent(pass, key -> new Tally()).add(price, came);
            } else if (!passNames.isEmpty()) {
                byPass.computeIfAbsent("전 일정", key -> new Tally()).add(price, came);
            }
            if (price != null && price > 0) { paid++; paidSum += price; }
            if (row.get("invited_by") != null) invited++;
            Object created = row.get("created_at");
            if (created instanceof Timestamp at) {
                String day = at.toInstant().atZone(DataQueryService.ZONE).toLocalDate().toString();
                long[] counts = byDay.computeIfAbsent(day, key -> new long[2]);
                counts[0]++;
                counts[1] += price == null ? 0 : price;
            }
        }

        Map<String, Object> totals = total.view();
        totals.put("paid", paid);
        totals.put("averagePaid", paid == 0 ? null : Math.round(paidSum / (double) paid));
        totals.put("invited", invited);
        totals.put("revoked", revoked);
        totals.put("revokedAmount", revokedAmount);

        List<Map<String, Object>> tiers = new ArrayList<Map<String, Object>>();
        for (Map.Entry<String, Tally> entry : byTier.entrySet()) {
            Map<String, Object> view = entry.getValue().view();
            view.put("tier", entry.getKey().isEmpty() ? null : entry.getKey());
            view.put("listPrice", entry.getKey().isEmpty() ? prices.get("base") : list.getOrDefault(entry.getKey(), (Long) prices.get("base")));
            tiers.add(view);
        }
        List<Map<String, Object>> passes = new ArrayList<Map<String, Object>>();
        for (Map.Entry<String, Tally> entry : byPass.entrySet()) {
            Map<String, Object> view = entry.getValue().view();
            view.put("pass", entry.getKey());
            passes.add(view);
        }
        List<Map<String, Object>> daily = new ArrayList<Map<String, Object>>();
        for (Map.Entry<String, long[]> entry : byDay.entrySet()) {
            Map<String, Object> day = new LinkedHashMap<String, Object>();
            day.put("date", entry.getKey());
            day.put("tickets", entry.getValue()[0]);
            day.put("revenue", entry.getValue()[1]);
            daily.add(day);
        }

        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("generatedAt", Instant.now().toString());
        out.put("prices", prices);
        out.put("totals", totals);
        out.put("tiers", tiers);
        out.put("passes", passes);
        out.put("daily", daily);
        return out;
    }
}
