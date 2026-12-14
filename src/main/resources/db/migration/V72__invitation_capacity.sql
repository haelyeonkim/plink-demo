-- How many guests the event takes. With first-come admission, the guests who said yes first
-- up to this number are confirmed and the rest wait in the order they answered.
ALTER TABLE link_invitation ADD COLUMN capacity INTEGER;
