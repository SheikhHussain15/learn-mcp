-- Stage 3 follow-up: let the existing least-privilege role authenticate.
-- Only LOGIN is changed here. The restrictive attributes (NOBYPASSRLS,
-- NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOREPLICATION) were set by 0005
-- and are re-verified by scripts/check-connector-role.mjs. Re-stating them
-- requires superuser privileges the owner role does not have.
-- No password is stored here: the real password is generated outside Git.
ALTER ROLE stockroom_connector WITH LOGIN;
