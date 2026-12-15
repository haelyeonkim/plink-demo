-- What tickets are sold for, as the organiser records it; the money itself changes hands
-- elsewhere. An event has a price per tier and a base price ('' as the tier) for any other
-- ticket, and each ticket keeps the amount recorded for it when it was issued, which the
-- organiser may change (a discount, a comp). Null is "not recorded", unlike 0, "free".
CREATE TABLE ticket_price (
    session_id BIGINT      NOT NULL REFERENCES event_session(id) ON DELETE CASCADE,
    tier       VARCHAR(32) NOT NULL,
    amount     BIGINT      NOT NULL,
    PRIMARY KEY (session_id, tier)
);
ALTER TABLE ticket ADD COLUMN price_amount BIGINT;
