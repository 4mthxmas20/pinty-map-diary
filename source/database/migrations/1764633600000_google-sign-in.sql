-- Sign in with Google: accounts may have no password, and are linked to a
-- Google account by its stable subject id ("sub" claim), never by email.
-- Up Migration

ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN google_sub TEXT UNIQUE;
-- Every account needs at least one way to log in
ALTER TABLE users ADD CONSTRAINT users_has_login_method
  CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL);

-- Down Migration

DELETE FROM users WHERE password_hash IS NULL;
ALTER TABLE users DROP CONSTRAINT users_has_login_method;
ALTER TABLE users DROP COLUMN google_sub;
ALTER TABLE users ALTER COLUMN password_hash SET NOT NULL;
