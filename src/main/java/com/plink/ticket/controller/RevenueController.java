package com.plink.ticket.controller;

import com.plink.ticket.service.RevenueService;
import com.plink.ticket.service.TicketService;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** An event's entry prices, the amount on its tickets, and the revenue report they add up to. */
@RestController
@RequestMapping("/api/admin/sessions/{id}")
public class RevenueController {
    private final TicketService tickets;
    private final RevenueService revenue;

    public RevenueController(TicketService tickets, RevenueService revenue) {
        this.tickets = tickets;
        this.revenue = revenue;
    }

    @GetMapping("/prices")
    public Map<String, Object> prices(@PathVariable long id) {
        tickets.requireSession(id);
        return revenue.prices(id);
    }

    /** {"base": 15000, "tiers": {"VIP": 50000}}; a blank or missing amount has no price. Only tickets issued afterwards take it. */
    @PutMapping("/prices")
    public Map<String, Object> savePrices(@PathVariable long id, @RequestBody Map<String, Object> body) {
        tickets.requireSession(id);
        return revenue.savePrices(id, body.get("base"), body.get("tiers") instanceof Map<?, ?> map ? map : Map.of());
    }

    /** {"ticketIds": [...], "amount": 10000}; a blank amount clears it to "not recorded". */
    @PostMapping("/tickets/price")
    public Map<String, Object> setPrice(@PathVariable long id, @RequestBody Map<String, Object> body) {
        tickets.requireSession(id);
        List<Long> ids = new ArrayList<Long>();
        if (body.get("ticketIds") instanceof List<?> list) {
            for (Object value : list) if (value instanceof Number number) ids.add(number.longValue());
        }
        if (ids.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "입장권을 골라 주세요.");
        if (ids.size() > 5000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "한 번에 5,000장까지 바꿀 수 있어요.");
        return Map.of("changed", revenue.record(id, ids, RevenueService.amount(body.get("amount"))));
    }

    @GetMapping("/revenue")
    public Map<String, Object> report(@PathVariable long id) {
        tickets.requireSession(id);
        return revenue.report(id);
    }
}
