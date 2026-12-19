-- A ticket event belongs to the account that made it, as links, contents and invitations
-- already do: another account's console neither lists it nor opens it. Owner accounts
-- still see and manage every event.
--
-- Events made before this had no owner. They go to the first owner account, who could
-- already manage everything; failing that, to the first account of any kind. With no
-- account at all the column stays empty, and an event without an owner is managed only
-- by owner accounts.
ALTER TABLE event_session ADD COLUMN owner_sub VARCHAR(255);

UPDATE event_session SET owner_sub = COALESCE(
    (SELECT 'local:' || MIN(id) FROM admin_account WHERE is_owner = TRUE),
    (SELECT 'local:' || MIN(id) FROM admin_account));

CREATE INDEX idx_event_session_owner ON event_session(owner_sub);
