# Local schema tests

These files are **not** applied to Supabase. They exist to prove the migrations run on a
clean Postgres and that the critical database guarantees behave.

`local_stub.sql` stands in for the objects Supabase provides: the `auth` schema
(`auth.users`, `auth.uid()`), the `storage` schema (`buckets`, `objects`,
`foldername()`), and the `anon` / `authenticated` / `service_role` roles.

`smoke.sql` checks, in order:

- `bootstrap_organization()` creates org, owner membership, location, 6 availability rules,
  5 templates, 6 integrations, a starter agent and 7 built-in tools
- `is_member()` returns true for the owner
- the DNC trigger forces `campaign_leads.status = 'do_not_call'`
- `get_available_slots()` returns slots
- `book_appointment()` creates one row and a retry with the same `idempotency_key` returns it
- a second booking for the same slot raises `SLOT_TAKEN`
- `reschedule_appointment()` and `cancel_appointment()` behave
- `aggregate_usage()` and `purge_expired()` run

## Run it

```bash
docker run -d --name vaani-pg \
  -e POSTGRES_PASSWORD=pass -e POSTGRES_DB=vaani \
  -p 55432:5432 pgvector/pgvector:pg15

docker cp supabase/tests/local_stub.sql vaani-pg:/tmp/stub.sql
docker cp supabase/migrations/0001_schema.sql vaani-pg:/tmp/0001.sql
docker cp supabase/migrations/0002_rls_and_functions.sql vaani-pg:/tmp/0002.sql
docker cp supabase/tests/smoke.sql vaani-pg:/tmp/smoke.sql

docker exec -e PGPASSWORD=pass vaani-pg psql -U postgres -d vaani -v ON_ERROR_STOP=1 -f /tmp/stub.sql
docker exec -e PGPASSWORD=pass vaani-pg psql -U postgres -d vaani -v ON_ERROR_STOP=1 -f /tmp/0001.sql
docker exec -e PGPASSWORD=pass vaani-pg psql -U postgres -d vaani -v ON_ERROR_STOP=1 -f /tmp/0002.sql
docker exec -e PGPASSWORD=pass vaani-pg psql -U postgres -d vaani -f /tmp/smoke.sql

docker rm -f vaani-pg
```

Expected: every check prints `t`, the double-booking block prints
`NOTICE: double booking blocked: SLOT_TAKEN`, and the last row is `done`.
