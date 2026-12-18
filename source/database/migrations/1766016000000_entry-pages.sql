-- Keyset pagination of a place's entries (docs/performance.md): pages are read in
-- (visit_date DESC, id DESC) order and start after the last (visit_date, id) of
-- the previous page. With id in the index the database walks straight to the
-- page, instead of sorting all of the place's entries for every page.
-- Up Migration

CREATE INDEX entries_place_page_idx ON entries (place_id, visit_date DESC, id DESC);
-- The new index covers every lookup the old one served
DROP INDEX entries_place_idx;

-- Down Migration

CREATE INDEX entries_place_idx ON entries (place_id, visit_date DESC);
DROP INDEX entries_place_page_idx;
