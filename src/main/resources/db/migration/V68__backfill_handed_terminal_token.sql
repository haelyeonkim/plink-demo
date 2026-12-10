-- Booth managers whose phone may hold their terminal's token without a record of it.
--
-- V66 started recording the terminal token a manager's own phone is handed, so that
-- revoking, reissuing or moving the manager takes it back. Phones connected before V66
-- left nothing behind: the column stayed NULL and taking back did nothing, so such a
-- phone kept the booth counter after its owner lost the booth. The raw token is not
-- kept, so what a phone was given cannot be recovered.
--
-- So every manager who has signed in (last_seen_at is set at registration and never
-- cleared) and answers for a terminal is taken to hold that terminal's current token.
-- The take-back then rotates it only while it is still the terminal's token. The cost,
-- once and only for rows that exist now: a tablet set up on such a terminal is set up
-- again when its manager is revoked, reissued or moved. Managers from now on are
-- recorded only when they really connect a phone.
UPDATE booth_manager
   SET handed_token_hmac = (SELECT g.token_hmac FROM gate g WHERE g.id = booth_manager.gate_id)
 WHERE handed_token_hmac IS NULL
   AND gate_id IS NOT NULL
   AND last_seen_at IS NOT NULL
   AND status <> 'REVOKED';
