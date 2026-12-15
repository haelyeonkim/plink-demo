-- An invitation can lead to a ticket event: its confirmed guests are issued entry tickets
-- there, on the organiser's word, and each guest remembers the ticket made for them.
-- Deleting the event or the ticket leaves the invitation and the guest as they were.
ALTER TABLE invitation ADD COLUMN ticket_session_id BIGINT REFERENCES event_session(id) ON DELETE SET NULL;
ALTER TABLE invitation_guest ADD COLUMN ticket_id BIGINT REFERENCES ticket(id) ON DELETE SET NULL;
