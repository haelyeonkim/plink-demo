-- When a coupon was taken back. Giving a void coupon back as unused is an undo, and an
-- undo is only honest while nothing has taken its place: a batch top-up or a door's
-- welcome drink replaces a void coupon with a fresh one, and restoring the old one on
-- top of that handed the holder two of something they were meant to have one of.
-- Coupons voided before this column have no time; for those, any newer coupon of the
-- same offer counts as the replacement.
ALTER TABLE coupon ADD COLUMN voided_at TIMESTAMP;

-- A booth counter's read waiting for its choice: which ticket, at which counter, and
-- whether the choice is what to give. It lived in one server's memory, so a confirm
-- answered by another instance found nothing - after the code had already been spent.
-- In the database, any instance can take it, and only once.
CREATE TABLE coupon_pick (
    id          VARCHAR(32)  PRIMARY KEY,
    kind        VARCHAR(16)  NOT NULL,
    counter_key VARCHAR(64)  NOT NULL,
    ticket_id   BIGINT       NOT NULL REFERENCES ticket(id) ON DELETE CASCADE,
    expires_at  TIMESTAMP    NOT NULL
);
CREATE INDEX idx_coupon_pick_expires ON coupon_pick(expires_at);
