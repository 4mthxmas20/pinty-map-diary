\timing off
CREATE TEMP TABLE picks AS SELECT entry_id, user_id FROM entry_authors WHERE rating IS NOT NULL ORDER BY random() LIMIT 2000;
CREATE OR REPLACE FUNCTION pg_temp.bench(triggers boolean) RETURNS numeric LANGUAGE plpgsql AS $$
DECLARE t0 timestamptz; r record;
BEGIN
  IF NOT triggers THEN
    ALTER TABLE entry_authors DISABLE TRIGGER entry_authors_rate;
  END IF;
  t0 := clock_timestamp();
  FOR r IN SELECT * FROM picks LOOP
    UPDATE entry_authors SET rating = 1 + (rating % 5) WHERE entry_id = r.entry_id AND user_id = r.user_id;
  END LOOP;
  RETURN round(extract(epoch FROM clock_timestamp() - t0) * 1000 / 2000, 3);
END $$;
BEGIN; SELECT 'with triggers, ms per rating change' AS what, pg_temp.bench(true); ROLLBACK;
BEGIN; SELECT 'without triggers, ms per rating change' AS what, pg_temp.bench(false); ROLLBACK;
BEGIN; SELECT 'with triggers, ms per rating change' AS what, pg_temp.bench(true); ROLLBACK;
BEGIN; SELECT 'without triggers, ms per rating change' AS what, pg_temp.bench(false); ROLLBACK;
