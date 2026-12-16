-- The two logins of the running service. Run once with psql, as the owner, after the first migration:
--   psql "$MIGRATION_DATABASE_URL" -f infra/gcp/logins.sql
-- \password asks for each password, so none is written in a file or in the shell history.
CREATE ROLE agendai_api_login LOGIN IN ROLE agendai_api;
CREATE ROLE agendai_worker_login LOGIN IN ROLE agendai_worker;
\password agendai_api_login
\password agendai_worker_login
