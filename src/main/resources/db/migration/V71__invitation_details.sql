-- What an invitation can say besides its title, time and place: how long it runs, what it
-- costs, whether places go first-come or by draw, the notes a guest should know, and who to
-- ask. All optional. Notes are one per line.
ALTER TABLE link_invitation ADD COLUMN duration VARCHAR(60);
ALTER TABLE link_invitation ADD COLUMN fee VARCHAR(60);
ALTER TABLE link_invitation ADD COLUMN admission VARCHAR(16);
ALTER TABLE link_invitation ADD COLUMN notices VARCHAR(2000);
ALTER TABLE link_invitation ADD COLUMN contact VARCHAR(120);
