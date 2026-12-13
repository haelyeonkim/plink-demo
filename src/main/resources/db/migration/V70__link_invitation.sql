-- An invitation a protected link can carry: the event its recipients are asked to, and
-- whether each of them will come. The material and the invitation travel together, so a
-- recipient answers on the same page their passkey opened - nobody else can answer for them.
CREATE TABLE link_invitation (
    link_id     BIGINT       PRIMARY KEY REFERENCES protected_link(id) ON DELETE CASCADE,
    event_title VARCHAR(80)  NOT NULL,
    starts_at   TIMESTAMP,
    place       VARCHAR(120),
    message     VARCHAR(500),
    -- Answers are taken until this moment; none set means until the link itself stops.
    reply_by    TIMESTAMP,
    created_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
);

-- Each recipient's answer: ATTENDING or DECLINED, null until they answer. A later answer
-- replaces an earlier one, so rsvp_at is when the current one was given.
ALTER TABLE link_recipient ADD COLUMN rsvp VARCHAR(16);
ALTER TABLE link_recipient ADD COLUMN rsvp_at TIMESTAMP;
