-- Whether a void coupon has had its place taken. A batch top-up and a door's welcome
-- drink count what a ticket holds without the void ones, so each gives a fresh coupon in
-- place of a void one; giving the void one back afterwards would hand the holder one more
-- than they were meant to have. Comparing when the fresh one was issued with when the old
-- one was voided could not say this: once the fresh one was voided in turn, each looked
-- older than the other's void, and both came back. The top-up now marks the coupon it
-- replaces, at the moment it does, and a marked coupon is never given back.
ALTER TABLE coupon ADD COLUMN replaced BOOLEAN NOT NULL DEFAULT FALSE;

-- Coupons voided before this: the rule restoring used until now, except that a newer
-- coupon counts as the replacement even if it has been voided since. Only those with a
-- void time; the older ones keep the rule by place in line, applied when restoring.
UPDATE coupon c SET replaced = TRUE
WHERE c.status = 'VOID' AND c.voided_at IS NOT NULL AND EXISTS (
    SELECT 1 FROM coupon r
    WHERE r.ticket_id = c.ticket_id AND r.offer_id = c.offer_id AND r.id <> c.id
      AND r.issued_at > c.voided_at);
