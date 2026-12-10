-- A pass lists its days as comma-separated dates, 11 characters each, and an event may
-- run for up to 800 days: VARCHAR(400) held only 36 of them. Widening VARCHAR to TEXT
-- keeps every stored value as it is and, on PostgreSQL, rewrites no rows.
ALTER TABLE ticket_pass ALTER COLUMN days SET DATA TYPE TEXT;
