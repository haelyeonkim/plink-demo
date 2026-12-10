-- The administrator's own processing state, assignee and note are versioned on their
-- own. Saving them used to raise the request's version, which the recipient's next
-- choice is checked against, so a staff note made the recipient's button answer 409.
ALTER TABLE artwork_request ADD COLUMN work_version BIGINT NOT NULL DEFAULT 0;
