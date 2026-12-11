package com.plink.ticket.service;

import com.plink.ticket.model.Booth;
import com.plink.ticket.model.Coupon;
import com.plink.ticket.model.CouponOffer;
import com.plink.ticket.model.Gate;
import com.plink.ticket.model.Ticket;
import com.plink.ticket.repository.BoothRepository;
import com.plink.ticket.repository.CouponOfferRepository;
import com.plink.ticket.repository.CouponRepository;
import com.plink.ticket.repository.PresentationRepository;
import com.plink.ticket.repository.TicketRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Coupons: what a ticket can collect once it is inside, booth by booth.
 *
 * <p>Handing one over reads the same rotating code as the door does. That is deliberate:
 * the holder needs no second credential, the code is still single use, and a coupon
 * cannot be spent from a screenshot forwarded to a friend any more than an entry can.
 * What differs is the question asked of the code - not "may this person come in?" but
 * "does this person still have something waiting at this stand?".
 */
@Service
public class CouponService {
    private final CouponRepository coupons;
    private final CouponOfferRepository offers;
    private final BoothRepository booths;
    private final TicketRepository tickets;
    private final PresentationService presentations;
    private final PresentationRepository grants;
    private final com.plink.ticket.live.LiveEvents live;

    public CouponService(CouponRepository coupons, CouponOfferRepository offers, BoothRepository booths,
            TicketRepository tickets, PresentationService presentations, PresentationRepository grants,
            com.plink.ticket.live.LiveEvents live) {
        this.coupons = coupons;
        this.offers = offers;
        this.booths = booths;
        this.tickets = tickets;
        this.presentations = presentations;
        this.grants = grants;
        this.live = live;
    }

    /**
     * Adds something a booth can give. The name is what the holder and the counter will
     * both read, so it is unique within the booth: two offers with one name are one
     * tally split in half.
     */
    @Transactional
    public CouponOffer defineOffer(long sessionId, long boothId, String title, String detail) {
        Booth booth = requireBooth(sessionId, boothId);
        String name = required(title, "쿠폰 이름을 입력해 주세요.");
        if (name.length() > 80) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "쿠폰 이름은 80자까지예요.");
        }
        boolean taken = offers.findByBooth(booth.id).stream().anyMatch(offer -> offer.title.equals(name));
        if (taken) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                booth.name + "에 같은 이름의 쿠폰이 이미 있어요.");
        }
        long id = offers.insert(sessionId, booth.id, name, blankToNull(detail));
        return offers.findById(id).orElseThrow();
    }

    /**
     * Rewords an offer. Coupons already given keep the wording they were given under:
     * the holder was promised that, not whatever the offer says later.
     */
    public CouponOffer updateOffer(long offerId, String title, String detail) {
        CouponOffer offer = requireOffer(offerId);
        String name = required(title, "쿠폰 이름을 입력해 주세요.");
        if (name.length() > 80) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "쿠폰 이름은 80자까지예요.");
        }
        boolean taken = offers.findByBooth(offer.boothId).stream()
            .anyMatch(other -> other.id != offer.id && other.title.equals(name));
        if (taken) throw new ResponseStatusException(HttpStatus.CONFLICT, "같은 부스에 같은 이름의 쿠폰이 이미 있어요.");
        offers.update(offer.id, name, blankToNull(detail));
        return offers.findById(offer.id).orElseThrow();
    }

    /**
     * Switches an offer on or off. Off stops it being given; coupons already given keep
     * working, because they were promised.
     */
    public CouponOffer setOfferActive(long offerId, boolean active) {
        CouponOffer offer = requireOffer(offerId);
        offers.setActive(offer.id, active);
        offer.active = active;
        return offer;
    }

    /** Removes an offer nobody has been given. One that has been given is switched off. */
    public void deleteOffer(long offerId) {
        CouponOffer offer = requireOffer(offerId);
        if (coupons.anyForOffer(offer.id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "이미 발급한 쿠폰이라 지울 수 없어요. 더 발급하지 않으려면 중지하세요.");
        }
        offers.delete(offer.id);
    }

    public CouponOffer requireOffer(long offerId) {
        return offers.findById(offerId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "쿠폰 종류를 찾을 수 없어요."));
    }

    /** The most of one offer a single ticket can be given. */
    public static final int MAX_PER_TICKET = 20;

    public Map<String, Object> issue(long sessionId, long offerId, List<Long> ticketIds) {
        return issue(sessionId, offerId, ticketIds, 1);
    }

    /**
     * Gives one of a booth's offers to tickets, {@code quantity} apiece.
     *
     * <p>Only an offer the booth has, and only while it is switched on. The quantity is
     * what each ticket should end up holding, counting what it already has, used or not:
     * an organiser adding the latecomers to a batch should not have to work out who was
     * in the last one, and running it twice must not hand out double.
     */
    @Transactional
    public Map<String, Object> issue(long sessionId, long offerId, List<Long> ticketIds, int quantity) {
        if (quantity < 1 || quantity > MAX_PER_TICKET) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "1인당 장수는 1장부터 " + MAX_PER_TICKET + "장까지예요.");
        }
        CouponOffer offer = requireOffer(offerId);
        if (offer.sessionId != sessionId) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "다른 이벤트의 쿠폰이에요.");
        }
        if (!offer.active) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "'" + offer.title + "' 쿠폰은 발급이 중지되어 있어요.");
        }
        Booth booth = requireBooth(sessionId, offer.boothId);
        boolean named = ticketIds != null && !ticketIds.isEmpty();
        List<Long> targets = named ? ticketIds : tickets.liveIds(sessionId);
        if (targets.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "쿠폰을 줄 입장권이 없어요.");
        }
        // Every path that adds coupons holds the ticket rows, and only those: a door
        // admitting one of these people waits for this batch, or this batch for it, but
        // neither ever holds something the other needs next.
        List<Ticket> locked = tickets.lockAll(targets);
        if (named) {
            if (locked.size() != new java.util.HashSet<>(targets).size()) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "입장권을 찾을 수 없어요.");
            }
            for (Ticket ticket : locked) {
                if (ticket.sessionId != sessionId) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "다른 이벤트의 입장권이에요.");
                }
                if (ticket.revoked()) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        ticket.ticketRef + "은(는) 비활성화된 입장권이에요.");
                }
            }
        }
        // Counted after the locks, so nothing can be added between counting and topping up.
        Map<Long, Integer> held = coupons.heldOf(offer.id);
        List<CouponRepository.Grant> rows = new ArrayList<>();
        int given = 0, already = 0;
        for (Ticket ticket : locked) {
            int missing = quantity - held.getOrDefault(ticket.id, 0);
            if (missing <= 0) { already++; continue; }
            rows.add(new CouponRepository.Grant(ticket.id, missing));
            given += missing;
        }
        coupons.insertAll(sessionId, booth.id, offer.id, offer.title, offer.detail, rows);
        // A void coupon the count left out has had its place taken by these.
        Map<Long, Integer> topped = new java.util.HashMap<>();
        for (CouponRepository.Grant row : rows) topped.put(row.ticketId(), row.count());
        coupons.markReplaced(offer.id, topped);
        int reached = rows.size();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("boothId", booth.id);
        result.put("offerId", offer.id);
        result.put("title", offer.title);
        result.put("quantity", quantity);
        // Coupons added, tickets that got some, and tickets that already had enough.
        result.put("given", given);
        result.put("tickets", reached);
        result.put("already", already);
        return result;
    }

    /**
     * Every booth's offers, with how many of each have been given, used, taken back and
     * are still waiting. The console's booth tabs and the terminals both read this.
     */
    public Map<Long, List<Map<String, Object>>> offersByBooth(long sessionId) {
        Map<Long, Map<String, Object>> tallies = new LinkedHashMap<>();
        for (Map<String, Object> row : offers.tallyBySession(sessionId)) {
            tallies.put(((Number) row.get("offer_id")).longValue(), row);
        }
        Map<Long, List<Map<String, Object>>> result = new LinkedHashMap<>();
        for (CouponOffer offer : offers.findBySession(sessionId)) {
            Map<String, Object> tally = tallies.getOrDefault(offer.id, Map.of());
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("offerId", offer.id);
            row.put("title", offer.title);
            row.put("detail", offer.detail);
            row.put("active", offer.active);
            row.put("issued", count(tally.get("issued")));
            row.put("redeemed", count(tally.get("redeemed")));
            row.put("voided", count(tally.get("voided")));
            row.put("waiting", count(tally.get("waiting")));
            result.computeIfAbsent(offer.boothId, key -> new ArrayList<>()).add(row);
        }
        return result;
    }

    /**
     * Who is handing over at a booth: a terminal standing at it, or one of the booth's
     * managers with a phone in hand. Both answer to the same rules - one use per code,
     * the holder's own coupons only, the booth's own offers only. What differs is what
     * each may give, whose picks are whose, and what a used coupon names as where it was
     * used, which {@code key} carries: the terminal's id, or {@code mgr:{id}}.
     */
    public record Counter(long sessionId, Long boothId, String key, Gate gate) {
        public static Counter at(Gate gate) {
            return new Counter(gate.sessionId, gate.boothId, gate.id, gate);
        }

        public static Counter manager(long sessionId, long boothId, long managerId) {
            return new Counter(sessionId, boothId, MANAGER_PREFIX + managerId, null);
        }

        /**
         * A manager answering for one of the booth's terminals: recorded under the
         * terminal's id, but giving what the booth gives, as any manager does.
         */
        public static Counter managerAt(long sessionId, long boothId, String gateId) {
            return new Counter(sessionId, boothId, gateId, null);
        }
    }

    /** What a coupon's redeemed_gate starts with when a booth manager handed it over. */
    public static final String MANAGER_PREFIX = "mgr:";

    /**
     * What this counter may give. A terminal gives what the console set it to give; a
     * manager runs the booth, so whatever the booth has switched on.
     */
    private List<Map<String, Object>> grantable(Counter counter) {
        if (counter.gate() != null) return gateGrants(counter.gate());
        if (counter.boothId() == null) return List.of();
        Booth booth = requireBooth(counter.sessionId(), counter.boothId());
        List<Map<String, Object>> result = new ArrayList<>();
        for (CouponOffer offer : offers.findByBooth(booth.id)) {
            if (!offer.active) continue;
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("offerId", offer.id);
            row.put("title", offer.title);
            row.put("detail", offer.detail);
            row.put("booth", booth.name);
            row.put("auto", false);
            result.add(row);
        }
        return result;
    }

    /** How long a terminal has to say what it is handing over, once a code is read. */
    static final Duration PICK_WINDOW = Duration.ofSeconds(90);

    /**
     * A read that is waiting for the counter to choose: which ticket, at which terminal,
     * and whether the choice is what to give.
     *
     * <p>Kept in the database, not in this instance's memory. The read has already spent
     * the visitor's code, so a confirm that reached another instance and found nothing
     * sent them back to open a fresh one; now whichever instance answers can take it.
     * It is written in the read's own transaction, so a read that is refused leaves no
     * pick behind.
     */
    private String newPick(String kind, Counter counter, long ticketId, Instant now) {
        coupons.purgePicks(Timestamp.from(now));
        String id = Secrets.randomAlnum(24);
        coupons.insertPick(id, new CouponRepository.Pick(kind, counter.key(), ticketId,
            Timestamp.from(now.plus(PICK_WINDOW))));
        return id;
    }

    /**
     * Takes a pick for its own counter only; another terminal naming it does not spend it.
     *
     * <p>A choice that is then refused - too many asked for, nothing chosen, a database
     * that gave up - rolls the take back with everything else, so the counter may answer
     * again with the same pick rather than ask the visitor for a fresh code.
     */
    private CouponRepository.Pick takePick(Counter counter, String pickId, String kind) {
        return (pickId == null ? java.util.Optional.<CouponRepository.Pick>empty()
            : coupons.takePick(pickId, counter.key(), kind, Timestamp.from(Instant.now())))
            .orElseThrow(() -> deny("이미 처리했거나 선택 시간이 지났어요. 입장 QR을 다시 비춰 주세요."));
    }

    /** Each count on its own: at least one, at most what one ticket may ever hold. */
    private static void checkCounts(java.util.Collection<Integer> counts) {
        for (Integer count : counts) {
            if (count == null || count < 0 || count > MAX_PER_TICKET) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "한 번에 " + MAX_PER_TICKET + "장까지 고를 수 있어요.");
            }
        }
    }

    /**
     * The holder opens one coupon's own code to show at its booth. Only an unused coupon
     * of this ticket's opens; the code names it, so the booth needs to ask nothing.
     */
    @Transactional
    public Map<String, Object> openCode(Ticket holder, long couponId) {
        // Read again under lock: a ticket switched off or recovered since spends nothing.
        Ticket ticket = tickets.lockById(holder.id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "입장권을 찾을 수 없어요."));
        if (!ticket.bound()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "사용할 수 없는 입장권이에요.");
        }
        Coupon coupon = coupons.findById(couponId).filter(c -> c.ticketId == ticket.id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "쿠폰을 찾을 수 없어요."));
        if (coupon.redeemed()) throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 사용한 쿠폰이에요.");
        if ("VOID".equals(coupon.status)) throw new ResponseStatusException(HttpStatus.CONFLICT, "운영팀이 거둔 쿠폰이에요.");
        Map<String, Object> result = presentations.issueForCoupon(ticket, coupon.id);
        result.put("title", coupon.title);
        result.put("booth", requireBooth(ticket.sessionId, coupon.boothId).name);
        return result;
    }

    /**
     * The booth terminal's read of a coupon's own code: that coupon, handed over on the
     * spot. A code that reaches the hand-over is spent, as at a door, so a screenshot
     * cannot be tried at another stand; a refusal (wrong booth, the entry code) spends
     * nothing.
     */
    @Transactional
    public Map<String, Object> redeemByCode(Gate gate, String code) {
        return redeemByCode(Counter.at(gate), code);
    }

    /** {@link #redeemByCode(Gate, String)}, for whichever counter is reading. */
    @Transactional
    public Map<String, Object> redeemByCode(Counter counter, String code) {
        if (counter.boothId() == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이 단말에는 부스가 지정되어 있지 않아요.");
        }
        Booth booth = requireBooth(counter.sessionId(), counter.boothId());
        // Ticket before grant, the order every path takes (see ticketNamedBy).
        presentations.ticketNamedBy(code).ifPresent(tickets::lockById);
        PresentationService.Verified verified = presentations.verify(code);
        if (!verified.grant.forCoupon()) {
            throw deny("입장 QR이에요. 관람객 화면의 쿠폰에서 쓸 쿠폰의 QR을 열어 달라고 해 주세요.");
        }
        Ticket ticket = tickets.lockById(verified.grant.ticketId)
            .orElseThrow(() -> deny("입장권을 찾을 수 없어요."));
        if (ticket.sessionId != counter.sessionId()) throw deny("다른 이벤트의 쿠폰이에요.");
        if (ticket.revoked()) throw deny("사용할 수 없는 입장권이에요.");
        if (!ticket.bound()) throw deny("등록을 마치지 않은 입장권의 쿠폰은 쓸 수 없어요.");
        Coupon coupon = coupons.findById(verified.grant.couponId).filter(c -> c.ticketId == ticket.id)
            .orElseThrow(() -> deny("쿠폰을 찾을 수 없어요."));
        if (coupon.boothId != booth.id) {
            Booth owner = requireBooth(counter.sessionId(), coupon.boothId);
            throw deny(owner.name + " 쿠폰이에요. 이 부스에서는 쓸 수 없어요.");
        }
        presentations.consume(verified.grant, verified.counter);

        List<Coupon> live = coupons.lockLiveFor(ticket.id, booth.id);
        if (coupon.redeemed() || live.stream().noneMatch(c -> c.id == coupon.id)) {
            if ("VOID".equals(coupons.findById(coupon.id).map(c -> c.status).orElse("VOID"))) {
                throw deny("운영팀이 거둔 쿠폰이에요.");
            }
            // Already collected: the terminal says when, so staff can settle it on the spot.
            Coupon spent = coupons.findById(coupon.id).orElse(coupon);
            Map<String, Object> result = describe(spent, booth, ticket);
            result.put("outcome", "ALREADY");
            result.put("message", "이미 사용한 쿠폰이에요.");
            announce(ticket, booth, spent.title, "ALREADY");
            return result;
        }
        // This coupon first, so the hand-over spends the one that was shown.
        List<Coupon> ordered = new ArrayList<>();
        live.stream().filter(c -> c.id == coupon.id).forEach(ordered::add);
        live.stream().filter(c -> c.id != coupon.id).forEach(ordered::add);
        return handOver(counter, booth, ticket, ordered, Map.of(coupon.title, 1));
    }

    /**
     * What this terminal may give, switched-on offers only, with the booth each belongs
     * to: the console decides the list, and a stopped offer drops out of it by itself.
     */
    public List<Map<String, Object>> gateGrants(Gate gate) {
        Map<Long, Booth> boothsById = new LinkedHashMap<>();
        booths.findBySession(gate.sessionId).forEach(booth -> boothsById.put(booth.id, booth));
        List<Map<String, Object>> result = new ArrayList<>();
        for (CouponOfferRepository.Granted granted : offers.grantedOffers(gate.id)) {
            CouponOffer offer = granted.offer();
            if (!offer.active || offer.sessionId != gate.sessionId) continue;
            Booth booth = boothsById.get(offer.boothId);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("offerId", offer.id);
            row.put("title", offer.title);
            row.put("detail", offer.detail);
            row.put("booth", booth == null ? null : booth.name);
            row.put("auto", granted.autoOnEntry());
            result.add(row);
        }
        return result;
    }

    public List<CouponOfferRepository.GateOffer> grantsBySession(long sessionId) {
        return offers.grantsBySession(sessionId);
    }

    /**
     * Sets which offers a terminal may give. Giving by itself on entry is for a terminal
     * that admits people; a booth or an exit-only door has no entry to hang it on.
     */
    @Transactional
    public List<CouponOfferRepository.GateOffer> setGateGrants(Gate gate, Map<Long, Boolean> wanted) {
        boolean admits = !gate.booth() && gate.supports("IN");
        List<CouponOfferRepository.GateOffer> grants = new ArrayList<>();
        for (Map.Entry<Long, Boolean> entry : wanted.entrySet()) {
            CouponOffer offer = requireOffer(entry.getKey());
            if (offer.sessionId != gate.sessionId) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "다른 이벤트의 쿠폰이에요.");
            }
            grants.add(new CouponOfferRepository.GateOffer(gate.id, offer.id,
                admits && Boolean.TRUE.equals(entry.getValue())));
        }
        offers.replaceGrants(gate.id, grants);
        return grants;
    }

    /**
     * A terminal in giving mode reads a code: proves it, spends it, and asks the counter
     * what to give. Spending it keeps a screenshot from collecting twice.
     */
    @Transactional
    public Map<String, Object> grantByCode(Gate gate, String code) {
        return grantByCode(Counter.at(gate), code);
    }

    /** {@link #grantByCode(Gate, String)}, for whichever counter is reading. */
    @Transactional
    public Map<String, Object> grantByCode(Counter counter, String code) {
        List<Map<String, Object>> grantable = grantable(counter);
        if (grantable.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, counter.gate() != null
                ? "이 단말에서 줄 수 있는 쿠폰이 없어요." : "지금 줄 수 있는 쿠폰이 없어요. 쿠폰 종류를 켜 주세요.");
        }
        // Ticket before grant, the order every path takes (see ticketNamedBy).
        presentations.ticketNamedBy(code).ifPresent(tickets::lockById);
        PresentationService.Verified verified = presentations.verify(code);
        if (verified.grant.forCoupon()) throw deny("쿠폰 QR이에요. 쿠폰을 받을 때는 입장권 화면의 QR을 보여 주세요.");
        Ticket ticket = tickets.lockById(verified.grant.ticketId)
            .orElseThrow(() -> deny("입장권을 찾을 수 없어요."));
        if (ticket.sessionId != counter.sessionId()) throw deny("다른 이벤트의 입장권이에요.");
        if (ticket.revoked()) throw deny("사용할 수 없는 입장권이에요.");
        if (!ticket.bound()) throw deny("등록을 마치지 않은 입장권에는 쿠폰을 줄 수 없어요.");
        presentations.consume(verified.grant, verified.counter);

        List<Map<String, Object>> choices = new ArrayList<>();
        for (Map<String, Object> offer : grantable) {
            int held = coupons.heldBy((Long) offer.get("offerId"), ticket.id);
            Map<String, Object> row = new LinkedHashMap<>(offer);
            row.remove("auto");
            row.put("held", held);
            row.put("max", Math.max(0, MAX_PER_TICKET - held));
            choices.add(row);
        }
        Instant now = Instant.now();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("outcome", "CHOOSE");
        result.put("pick", newPick("GRANT", counter, ticket.id, now));
        result.put("expiresAt", now.plus(PICK_WINDOW).toString());
        // How long, rather than until when: the tablet's clock is not the server's.
        result.put("ttlMs", PICK_WINDOW.toMillis());
        result.put("ticketRef", ticket.ticketRef);
        result.put("seat", ticket.seat);
        result.put("choices", choices);
        return result;
    }

    /** The counter's answer in giving mode: how many of each offer to add to the ticket. */
    @Transactional
    public Map<String, Object> grantPicked(Gate gate, String pickId, Map<Long, Integer> wanted) {
        return grantPicked(Counter.at(gate), pickId, wanted);
    }

    /** {@link #grantPicked(Gate, String, Map)}, for whichever counter read the code. */
    @Transactional
    public Map<String, Object> grantPicked(Counter counter, String pickId, Map<Long, Integer> wanted) {
        CouponRepository.Pick pick = takePick(counter, pickId, "GRANT");
        return grantChosen(counter, pick, wanted);
    }

    private Map<String, Object> grantChosen(Counter counter, CouponRepository.Pick pick, Map<Long, Integer> wanted) {
        checkCounts(wanted.values());
        Ticket ticket = tickets.lockById(pick.ticketId()).orElseThrow(() -> deny("입장권을 찾을 수 없어요."));
        if (ticket.revoked()) throw deny("사용할 수 없는 입장권이에요.");
        // The ticket may have been recovered while the counter was choosing.
        if (!ticket.bound()) throw deny("등록을 마치지 않은 입장권에는 쿠폰을 줄 수 없어요.");
        Map<Long, Integer> chosen = new LinkedHashMap<>();
        wanted.forEach((offerId, count) -> { if (count != null && count > 0) chosen.put(offerId, count); });
        if (chosen.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "부여할 쿠폰을 골라 주세요.");
        }
        java.util.Set<Long> allowed = new java.util.HashSet<>();
        grantable(counter).forEach(row -> allowed.add((Long) row.get("offerId")));
        List<Map<String, Object>> given = new ArrayList<>();
        int total = 0;
        for (Map.Entry<Long, Integer> entry : chosen.entrySet()) {
            if (!allowed.contains(entry.getKey())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, counter.gate() != null
                    ? "이 단말에서 줄 수 없는 쿠폰이에요." : "이 부스에서 지금 줄 수 없는 쿠폰이에요.");
            }
            CouponOffer offer = requireOffer(entry.getKey());
            // The ticket row is locked above, which is what keeps this count true.
            int held = coupons.heldBy(offer.id, ticket.id);
            if (entry.getValue() > MAX_PER_TICKET - held) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "'" + offer.title + "'은(는) 한 사람에게 " + MAX_PER_TICKET + "장까지 줄 수 있어요.");
            }
            coupons.insert(counter.sessionId(), offer.boothId, offer.id, ticket.id, offer.title, offer.detail,
                entry.getValue());
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("title", offer.title);
            row.put("count", entry.getValue());
            given.add(row);
            total += entry.getValue();
        }
        String summary = summary(given);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("outcome", "GRANTED");
        result.put("title", summary);
        result.put("granted", given);
        result.put("count", total);
        result.put("ticketRef", ticket.ticketRef);
        result.put("seat", ticket.seat);
        live.publishForTicket(ticket.sessionId, ticket.id, "COUPON", handover("GRANTED", null, summary));
        return result;
    }

    /**
     * What an admission gate gives by itself: each offer it is set to give on entry,
     * topped up to one, so coming back in does not collect a second.
     *
     * @return the titles given this time, empty when the ticket already had them
     */
    public List<String> autoGrantOnEntry(Gate gate, Ticket ticket) {
        // The caller holds the ticket row; that alone keeps "already has one" true here.
        List<String> given = new ArrayList<>();
        for (CouponOfferRepository.Granted granted : offers.grantedOffers(gate.id)) {
            CouponOffer offer = granted.offer();
            if (!granted.autoOnEntry() || !offer.active || offer.sessionId != ticket.sessionId) continue;
            if (coupons.heldBy(offer.id, ticket.id) > 0) continue;
            coupons.insert(ticket.sessionId, offer.boothId, offer.id, ticket.id, offer.title, offer.detail, 1);
            coupons.markReplaced(offer.id, Map.of(ticket.id, 1));
            given.add(offer.title);
        }
        return given;
    }

    /** Spends the chosen coupons, oldest of each kind first, and says what is left. */
    private Map<String, Object> handOver(Counter counter, Booth booth, Ticket ticket, List<Coupon> live,
            Map<String, Integer> chosen) {
        Timestamp at = Timestamp.from(Instant.now());
        List<Map<String, Object>> handed = new ArrayList<>();
        List<Coupon> left = new ArrayList<>(live);
        int total = 0;
        for (Map.Entry<String, Integer> entry : chosen.entrySet()) {
            int need = entry.getValue();
            for (java.util.Iterator<Coupon> it = left.iterator(); it.hasNext() && need > 0; ) {
                Coupon coupon = it.next();
                if (!coupon.title.equals(entry.getKey())) continue;
                coupons.redeem(coupon.id, counter.key(), at);
                it.remove();
                need--;
            }
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("title", entry.getKey());
            row.put("count", entry.getValue());
            handed.add(row);
            total += entry.getValue();
        }
        String summary = summary(handed);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("outcome", "REDEEMED");
        result.put("booth", booth.name);
        result.put("title", summary);
        result.put("handed", handed);
        result.put("count", total);
        result.put("ticketRef", ticket.ticketRef);
        result.put("seat", ticket.seat);
        result.put("redeemedAt", at.toInstant().toString());
        result.put("remaining", left.size());
        result.put("left", choices(left));
        announce(ticket, booth, summary, "REDEEMED");
        return result;
    }

    /** What is still waiting, kind by kind, in the order it was given. */
    private static List<Map<String, Object>> choices(List<Coupon> live) {
        Map<String, Map<String, Object>> byTitle = new LinkedHashMap<>();
        for (Coupon coupon : live) {
            Map<String, Object> row = byTitle.computeIfAbsent(coupon.title, title -> {
                Map<String, Object> fresh = new LinkedHashMap<>();
                fresh.put("title", title);
                fresh.put("detail", coupon.detail);
                fresh.put("available", 0);
                return fresh;
            });
            row.put("available", (Integer) row.get("available") + 1);
        }
        return new ArrayList<>(byTitle.values());
    }

    /** "웰컴 드링크" for one, "웰컴 드링크 · 리필 ×2" for more: what the counter says aloud. */
    private static String summary(List<Map<String, Object>> handed) {
        List<String> parts = new ArrayList<>();
        for (Map<String, Object> row : handed) {
            int count = (Integer) row.get("count");
            parts.add(count > 1 ? row.get("title") + " ×" + count : String.valueOf(row.get("title")));
        }
        return String.join(" · ", parts);
    }

    /** Tells the holder's screen, so the phone shows what was handed over. */
    private void announce(Ticket ticket, Booth booth, String title, String outcome) {
        live.publishForTicket(ticket.sessionId, ticket.id, "COUPON", handover(outcome, booth.name, title));
    }

    private static Map<String, Object> handover(String outcome, String booth, String title) {
        Map<String, Object> message = new LinkedHashMap<>();
        message.put("outcome", outcome);
        message.put("booth", booth);
        message.put("title", title);
        message.put("at", Instant.now().toString());
        return message;
    }

    private Map<String, Object> describe(Coupon coupon, Booth booth, Ticket ticket) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("couponId", coupon.id);
        result.put("booth", booth.name);
        result.put("title", coupon.title);
        result.put("ticketRef", ticket.ticketRef);
        result.put("seat", ticket.seat);
        result.put("redeemedAt", coupon.redeemedAt == null ? null : coupon.redeemedAt.toInstant().toString());
        return result;
    }

    /** What the holder's ticket shows: every offer they hold, and what became of it. */
    public List<Map<String, Object>> forTicket(long sessionId, long ticketId) {
        Map<Long, Booth> byId = new LinkedHashMap<>();
        booths.findBySession(sessionId).forEach(booth -> byId.put(booth.id, booth));
        List<Map<String, Object>> result = new ArrayList<>();
        for (Coupon coupon : coupons.findByTicket(ticketId)) {
            if ("VOID".equals(coupon.status)) continue;
            Booth booth = byId.get(coupon.boothId);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("couponId", coupon.id);
            row.put("booth", booth == null ? null : booth.name);
            row.put("boothNote", booth == null ? null : booth.note);
            row.put("title", coupon.title);
            row.put("detail", coupon.detail);
            row.put("status", coupon.status);
            row.put("redeemedAt", coupon.redeemedAt == null ? null : coupon.redeemedAt.toInstant().toString());
            row.put("issuedAt", coupon.issuedAt == null ? null : coupon.issuedAt.toInstant().toString());
            result.add(row);
        }
        return result;
    }

    /**
     * What a booth terminal is standing there to hand out.
     *
     * <p>A stand's screen should say what it gives and how much of it is left, so that
     * somebody taking over the counter can read the tablet instead of asking. An offer
     * that has been switched off still shows while somebody is owed one.
     */
    public List<Map<String, Object>> boothOffers(long sessionId, long boothId) {
        return offersByBooth(sessionId).getOrDefault(boothId, List.of()).stream()
            .filter(offer -> Boolean.TRUE.equals(offer.get("active")) || count(offer.get("waiting")) > 0)
            .toList();
    }

    private static int count(Object value) {
        return value instanceof Number number ? number.intValue() : 0;
    }

    public Booth requireBooth(long sessionId, long boothId) {
        Booth booth = booths.findById(boothId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "부스를 찾을 수 없어요."));
        if (booth.sessionId != sessionId) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "다른 이벤트의 부스예요.");
        }
        return booth;
    }

    private static String required(String value, String message) {
        String text = value == null ? "" : value.trim();
        if (text.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        return text;
    }

    private static String blankToNull(String value) {
        String text = value == null ? "" : value.trim();
        return text.isEmpty() ? null : text;
    }

    private ResponseStatusException deny(String message) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, message);
    }

    /**
     * The console moving many coupons at once. Each moves only where that makes sense -
     * an unused one can be marked used or voided, a used one voided, a void one given back
     * as unused - and each move is made only if the coupon is still where it was read, so
     * a booth handing one over at the same moment is not overwritten or miscounted.
     */
    @Transactional
    public Map<String, Object> setStatuses(long sessionId, List<Long> ids, String status) {
        return setStatuses(sessionId, null, ids, status);
    }

    /**
     * {@link #setStatuses(long, List, String)} within one booth: a booth's manager moves
     * that booth's coupons and no other's, and one named from elsewhere is skipped as if
     * it did not exist.
     */
    @Transactional
    public Map<String, Object> setStatuses(long sessionId, Long boothId, List<Long> ids, String status) {
        Timestamp now = Timestamp.from(Instant.now());
        List<Coupon> found = new ArrayList<>();
        int changed = 0, skipped = 0;
        for (Long id : ids) {
            Coupon coupon = id == null ? null : coupons.findById(id)
                .filter(c -> c.sessionId == sessionId && (boothId == null || c.boothId == boothId)).orElse(null);
            if (coupon == null) skipped++; else found.add(coupon);
        }
        // Giving one back adds a live coupon, and every path that adds coupons holds the
        // ticket rows first (see issue): a top-up for the same ticket waits for this, or
        // this for it, and the count below cannot change under the restore. Voiding
        // takes them too: it changes what a top-up counts, and a top-up must mark as
        // replaced exactly the void coupons its count left out.
        if (!"REDEEMED".equals(status) && !found.isEmpty()) {
            tickets.lockAll(found.stream().map(c -> c.ticketId).distinct().toList());
        }
        for (Coupon coupon : found) {
            boolean moved = switch (status) {
                case "REDEEMED" -> coupons.redeemByStaff(coupon.id, now);
                case "VOID" -> coupons.voidCoupon(coupon.id);
                default -> restorable(coupon) && coupons.restore(coupon.id);
            };
            if (moved) changed++; else skipped++;
        }
        return Map.of("changed", changed, "skipped", skipped, "status", status);
    }

    /**
     * Whether a void coupon can be given back without handing its holder more than the
     * offer lets them hold. Restoring is an undo, and it stops being one once something
     * has taken the coupon's place: a batch top-up and a door's welcome drink both count
     * what a ticket holds without the void ones, so after either the holder already has
     * their one, and restoring the old one made it two. The top-up marks the coupon it
     * replaced, and the mark holds even after the replacement is voided in turn: giving
     * both back, in either order, returns only the replacement. Those are skipped, as is one
     * that would take the ticket past {@link #MAX_PER_TICKET}. A coupon whose offer has
     * been deleted has nothing to be measured against and is given back as before.
     */
    private boolean restorable(Coupon coupon) {
        Long offerId = coupons.offerOf(coupon.id);
        if (offerId == null) return true;
        if (coupons.replacedSinceVoid(coupon.id)) return false;
        return coupons.heldBy(offerId, coupon.ticketId) < MAX_PER_TICKET;
    }
}
