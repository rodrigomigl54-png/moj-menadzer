-- Security audit (2026-12-03): the application role never needs to modify migration bookkeeping.
-- Migrations run as mm_owner; mm_app keeps no privileges on schema_migrations.
REVOKE ALL ON schema_migrations FROM mm_app;
