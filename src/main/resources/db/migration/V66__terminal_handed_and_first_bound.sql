-- Two things that used to be forgotten the moment they stopped being true.
--
-- Which terminal token a booth manager's own device was handed. A manager who makes
-- their phone the booth's terminal walks away with the terminal's token; revoking or
-- reissuing the manager shut the booth link but left that token working on the phone
-- for the rest of its life. Kept as the token's keyed hash - the same value the gate
-- row holds, so it hands out nothing - so taking it back rotates the terminal only
-- while that is still the token in use.
ALTER TABLE booth_manager ADD COLUMN handed_token_hmac VARCHAR(128);

-- When a ticket was first registered. Recovery drops the holder and the bound time,
-- so a registered invitee looked unregistered again and the inviter could cancel -
-- delete - a ticket somebody had already taken up. This one is never cleared.
ALTER TABLE ticket ADD COLUMN first_bound_at TIMESTAMP;
UPDATE ticket SET first_bound_at = bound_at WHERE bound_at IS NOT NULL;
-- A ticket recovered before this column existed lost its bound time, but anybody who
-- came through a door had registered first.
UPDATE ticket SET first_bound_at = (SELECT MIN(e.occurred_at) FROM admission_event e
        WHERE e.ticket_id = ticket.id AND e.result = 'ADMITTED')
    WHERE first_bound_at IS NULL
      AND EXISTS (SELECT 1 FROM admission_event e WHERE e.ticket_id = ticket.id AND e.result = 'ADMITTED');
