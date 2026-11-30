#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
bin=${NAVOPATH_PG_BIN:-$(pg_config --bindir)}
root=$(mktemp -d /tmp/navopath-reading-pg.XXXXXXXX)
export PGHOST="$root" PGPORT=55432 PGDATABASE=postgres PGUSER="$(id -un)"
cd "$root"
if [[ -n ${NAVOPATH_PG_SHARE:-} ]]; then
  "$bin/initdb" -D "$root/data" -L "$NAVOPATH_PG_SHARE" --auth=trust --no-locale > "$root/init.log"
else
  "$bin/initdb" -D "$root/data" --auth=trust --no-locale > "$root/init.log"
fi
"$bin/pg_ctl" -D "$root/data" -l "$root/server.log" -o "-c listen_addresses='' -k $PGHOST -p $PGPORT" -w start >/dev/null
cleanup() {
  if [[ -n ${desktop_fixture:-} ]]; then rm -f -- "$desktop_fixture"; fi
  if [[ -n ${api_pid:-} ]]; then kill "$api_pid" 2>/dev/null || true; wait "$api_pid" 2>/dev/null || true; fi
  "$bin/pg_ctl" -D "$root/data" -m fast -w stop >/dev/null
  if [[ "$root" == /tmp/navopath-reading-pg.* ]]; then rm -rf -- "$root"; fi
}
trap cleanup EXIT
read_db() { "$bin/psql" -X -v ON_ERROR_STOP=1 -qAt "$@"; }
# Create an isolated representation of the Supabase auth and storage contracts.
read_db <<'SQL'
create role authenticated;
create role anon;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as $$ select coalesce(nullif(current_setting('test.user',true),''), nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
grant usage on schema auth to authenticated, anon;
create schema storage;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit int, allowed_mime_types text[]);
create table storage.objects(bucket_id text, name text);
create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name,'/') $$;
SQL
read_db -f "$here/../migrations/20261102060705_extension_packages_and_values.sql"
read_db -f "$here/../migrations/20261130072000_reading_v2_account_cutover.sql"

a=00000000-0000-4000-8000-000000000001
b=00000000-0000-4000-8000-000000000002
op=10000000-0000-4000-8000-000000000001
initial='{"version":1,"books":[{"id":"test","title":"original"}],"taskLinks":[{"taskId":"t1","bookId":"test"}]}'
updated='{"version":1,"books":[{"id":"test","title":"writer committed"}],"taskLinks":[{"taskId":"t1","bookId":"test"}]}'
read_db -c "insert into auth.users values ('$a'),('$b'); insert into public.navopath_extension_values (user_id,extension_key,key,value) values ('$a','official:reading','library-v1','$initial'),('$b','official:reading','library-v1','$initial');"
as_user() { read_db -c "set role authenticated; select set_config('test.user','$1',false); $2" | tail -1; }
test "$(as_user "$a" "select public.reading_v2_cutover_state()")" = legacy
test "$(as_user "$a" "select public.cutover_reading_v2('$op',1,'$initial',repeat('a',64))")" = not_enabled
read_db -c "insert into navopath_private.reading_cutover (user_id) values ('$a'),('$b');"
test "$(as_user "$a" "select public.reading_v2_cutover_state()")" = eligible
if read_db -c "set role authenticated; select * from navopath_private.reading_cutover;" > forbidden.log 2>&1; then exit 5; fi
grep -Fq 'permission denied' forbidden.log

wait_marker() { for i in {1..120}; do if test -f "$1"; then return; fi; sleep 0.05; done; exit 2; }
wait_lock() {
  for i in {1..120}; do
    if test "$(read_db -c "select count(*) from pg_stat_activity where application_name='$1' and wait_event='advisory';")" = 1; then return; fi
    sleep 0.05
  done
  exit 3
}
cat > race-a-writer.sql <<SQL
begin;
set role authenticated;
select set_config('test.user','$a',false);
update public.navopath_extension_values set value='$updated' where user_id='$a' and key='library-v1';
\! touch race-a.lock
\! timeout 10 sh -c 'until test -f race-a.go; do sleep 0.05; done'
commit;
SQL
PGAPPNAME=race-a-writer read_db -f race-a-writer.sql >race-a-writer.log &
writer_pid=$!
wait_marker race-a.lock
PGAPPNAME=race-a-cutover read_db -c "set role authenticated;select set_config('test.user','$a',false);select public.cutover_reading_v2('$op',1,'$initial',repeat('a',64));" >race-a-cutover.log &
cutover_pid=$!
wait_lock race-a-cutover
touch race-a.go
wait "$writer_pid"
wait "$cutover_pid"
grep -Fxq conflict race-a-cutover.log
test "$(read_db -c "select value->'books'->0->>'title' from public.navopath_extension_values where user_id='$a';")" = "writer committed"
printf '%s\n' 'old writer first: cutover waited and rejected the stale revision without writing V2'

cat > race-b-cutover.sql <<SQL
begin;
select navopath_private.lock_reading('$b');
\! touch race-b.lock
\! timeout 10 sh -c 'until test -f race-b.go; do sleep 0.05; done'
set role authenticated;
select set_config('test.user','$b',false);
select public.cutover_reading_v2('$op',1,'$initial',repeat('a',64));
commit;
SQL
PGAPPNAME=race-b-cutover read_db -f race-b-cutover.sql >race-b-cutover.log &
cutover_pid=$!
wait_marker race-b.lock
PGAPPNAME=race-b-writer read_db -c "set role authenticated;select set_config('test.user','$b',false);update public.navopath_extension_values set value='$updated' where user_id='$b' and key='library-v1';" >race-b-writer.log 2>&1 &
writer_pid=$!
wait_lock race-b-writer
touch race-b.go
wait "$cutover_pid"
if wait "$writer_pid"; then exit 4; fi
grep -Fxq committed race-b-cutover.log
grep -Fq 'Reading migrated; update the client to edit' race-b-writer.log
test "$(read_db -c "select value->'command'->'value'->'books'->0->>'title' from public.navopath_extension_values where user_id='$b' and key='library-v2';")" = original
test "$(read_db -c "select value->'command'->'value'->'taskLinks'->0->>'taskId' from public.navopath_extension_values where user_id='$b' and key='library-v2';")" = t1
printf '%s\n' 'cutover first: legacy write rejected after lock release, V2 preserved the library and task link'

test "$(as_user "$a" "select public.reading_v2_cutover_state()")" = eligible
test "$(as_user "$b" "select public.reading_v2_cutover_state()")" = migrated
if as_user "$b" "delete from public.navopath_extension_values where key='library-v1'" > legacy-delete.log 2>&1; then exit 7; fi
grep -Fq 'Reading migrated; update the client to edit' legacy-delete.log
if as_user "$b" "insert into public.navopath_extension_values(user_id,extension_key,key,value) values ('$b','official:reading','library-v1','$initial') on conflict (user_id,extension_key,key) do update set value=excluded.value" > legacy-upsert.log 2>&1; then exit 8; fi
grep -Fq 'Reading migrated; update the client to edit' legacy-upsert.log
test "$(as_user "$b" "select public.cutover_reading_v2('$op',1,'$initial',repeat('a',64))")" = committed
test "$(as_user "$a" "select count(*) from public.navopath_extension_values where user_id='$b'")" = 0
expected_update="update public.navopath_extension_values set value=jsonb_set(value,'{command,expectedRevision}','\"1\"') where key='library-v2'"
as_user "$b" "$expected_update" >/dev/null
if as_user "$b" "$expected_update" > stale-v2.log 2>&1; then exit 6; fi
grep -Fq 'Reading V2 revision changed' stale-v2.log
rollback=20000000-0000-4000-8000-000000000001
test "$(as_user "$b" "select public.rollback_reading_v2('$rollback',1)")" = conflict
cat > busy-legacy-row.sql <<SQL
begin;
select value from public.navopath_extension_values where user_id='$b' and key='library-v1' for update;
\! touch busy-legacy-row.lock
\! timeout 10 sh -c 'until test -f busy-legacy-row.go; do sleep 0.05; done'
commit;
SQL
read_db -f busy-legacy-row.sql >busy-legacy-row.log &
legacy_lock_pid=$!
wait_marker busy-legacy-row.lock
test "$(as_user "$b" "select public.rollback_reading_v2('$rollback',2)")" = busy
touch busy-legacy-row.go
wait "$legacy_lock_pid"
test "$(as_user "$b" "select public.reading_v2_cutover_state()")" = migrated
test "$(as_user "$b" "select public.rollback_reading_v2('$rollback',2)")" = committed
test "$(as_user "$b" "select public.rollback_reading_v2('$rollback',2)")" = committed
test "$(as_user "$b" "select public.reading_v2_cutover_state()")" = rolled_back
test "$(as_user "$b" "select public.cutover_reading_v2('$op',1,'$initial',repeat('a',64))")" = rolled_back
test "$(read_db -c "select original_v1='$initial'::jsonb from navopath_private.reading_cutover where user_id='$b'")" = t
if as_user "$b" "update public.navopath_extension_values set value=jsonb_set(value,'{command,expectedRevision}','\"2\"') where key='library-v2'" > offline-v2.log 2>&1; then exit 10; fi
grep -Fq 'Reading V2 is read-only' offline-v2.log
as_user "$b" "update public.navopath_extension_values set value='$updated' where key='library-v1'" >/dev/null
test "$(read_db -c "select revision from public.navopath_extension_values where user_id='$b' and key='library-v2'")" = 2
printf '%s\n' 'rollback retries after a busy legacy row, retains both versions and rejects a queued V2 edit'
read_db -c "delete from auth.users where id='$b';"
test "$(read_db -c "select count(*) from public.navopath_extension_values where user_id='$b'")" = 0
test "$(read_db -c "select count(*) from navopath_private.reading_cutover where user_id='$b'")" = 0
printf '%s\n' 'account eligibility, owner-only state, idempotency, V2 CAS and account cleanup passed'

c=00000000-0000-4000-8000-000000000003
read_db -c "insert into auth.users values ('$c'); insert into navopath_private.reading_cutover(user_id) values ('$c');"
read_db -c "insert into public.navopath_extension_values (user_id,extension_key,key,value) values ('$c','official:reading','library-v1',jsonb_build_object('version',1,'books',jsonb_build_array(),'padding',repeat('x',1048500)));"
if as_user "$c" "select public.cutover_reading_v2('$op',1,(select value from public.navopath_extension_values where key='library-v1'),repeat('a',64))" > oversized.log 2>&1; then exit 9; fi
grep -Fq 'violates check constraint' oversized.log
test "$(as_user "$c" "select public.reading_v2_cutover_state()")" = eligible
test "$(as_user "$c" "select count(*) from public.navopath_extension_values where key='library-v2'")" = 0
printf '%s\n' 'failed V2 insertion rolled back the account cutover marker'

if [[ -n ${NAVOPATH_POSTGREST_BIN:-} ]]; then
  read_db -c 'create role authenticator noinherit login; grant anon, authenticated to authenticator;'
  PGRST_DB_URI="postgresql://authenticator@/postgres?host=$PGHOST&port=$PGPORT"
  PGRST_SERVER_PORT=$(python3 -c 'import socket; sock=socket.socket(); sock.bind(("127.0.0.1",0)); print(sock.getsockname()[1]); sock.close()')
  PGRST_JWT_SECRET=$(openssl rand -hex 32)
  export PGRST_DB_URI PGRST_SERVER_PORT PGRST_JWT_SECRET
  export PGRST_DB_ANON_ROLE=anon PGRST_SERVER_HOST=127.0.0.1
  "$NAVOPATH_POSTGREST_BIN" >postgrest.log 2>&1 &
  api_pid=$!
  api="http://127.0.0.1:$PGRST_SERVER_PORT"
  for i in {1..100}; do
    if curl -fsS --max-time 2 "$api/" >/dev/null 2>&1; then break; fi
    sleep 0.05
  done
  base64url() { openssl base64 -A | tr '/+' '_-' | tr -d '='; }
  header=$(printf '%s' '{"alg":"HS256","typ":"JWT"}' | base64url)
  payload=$(printf '{"role":"authenticated","sub":"%s"}' "$a" | base64url)
  signature=$(printf '%s' "$header.$payload" | openssl dgst -sha256 -hmac "$PGRST_JWT_SECRET" -binary | base64url)
  token="$header.$payload.$signature"
  request() { curl -fsS -H "Authorization: Bearer $token" -H 'Content-Type: application/json' "$@"; }

  test "$(request "$api/rpc/reading_v2_cutover_state")" = '"eligible"'
  status=$(curl -sS -o anon.log -w '%{http_code}' "$api/rpc/reading_v2_cutover_state")
  test "$status" = 401
  data=$(printf '{"p_operation":"%s","p_expected_revision":2,"p_expected_legacy":%s,"p_fingerprint":"%s"}' "$op" "$updated" "$(printf '%064d' 0)")
  test "$(request -X POST "$api/rpc/cutover_reading_v2" --data-binary "$data")" = '"committed"'
  test "$(request "$api/rpc/reading_v2_cutover_state")" = '"migrated"'
  status=$(curl -sS -o old-write.log -w '%{http_code}' -X PATCH "$api/navopath_extension_values?key=eq.library-v1" -H "Authorization: Bearer $token" -H 'Content-Type: application/json' --data '{"value":{}}')
  test "$status" = 409
  grep -Fq 'Reading migrated; update the client to edit' old-write.log
  test "$(request "$api/navopath_extension_values?user_id=eq.$b")" = '[]'
  # Each RPC is a separate HTTP request acting as an independently refreshed client.
  installation="$api/rpc/reading_v2_installation"
  set_installation="$api/rpc/set_reading_v2_installation"
  hash_a=$(printf '%064d' 1)
  hash_b=$(printf '%064d' 2)
  package_a=$(printf '{"sha256":"%s","version":"2.0.0"}' "$hash_a")
  package_b=$(printf '{"sha256":"%s","version":"2.0.1"}' "$hash_b")
  install_payload() {
    printf '{"p_operation":"30000000-0000-4000-8000-00000000000%s","p_expected_revision":%s,"p_installation":"%s","p_package":%s}' "$1" "$2" "$3" "$4"
  }
  install_state() {
    request "$installation" | python3 -c 'import json,sys; print(json.dumps(json.load(sys.stdin), separators=(",",":"), sort_keys=True))'
  }
  test "$(install_state)" = '[{"installation":"uninstalled","package":null,"previous_package":null,"revision":0}]'
  unknown_reference=$(printf '{"p_operation":"30000000-0000-4000-8000-000000000009","p_expected_revision":0,"p_installation":"enabled","p_package":{"sha256":"%s","version":"2.0.0","downloadUrl":"https://example.com/package"}}' "$hash_a")
  status=$(curl -sS -o bad-reference.log -w '%{http_code}' -X POST "$set_installation" -H "Authorization: Bearer $token" -H 'Content-Type: application/json' --data-binary "$unknown_reference")
  test "$status" = 400
  grep -Fq 'Invalid Reading package reference' bad-reference.log
  enabled=$(install_payload 1 0 enabled "$package_a")
  test "$(request -X POST "$set_installation" --data-binary "$enabled")" = '"committed"'
  test "$(request -X POST "$set_installation" --data-binary "$enabled")" = '"committed"'
  wrong_reuse=$(install_payload 1 1 enabled "$package_b")
  test "$(request -X POST "$set_installation" --data-binary "$wrong_reuse")" = '"conflict"'
  disabled=$(install_payload 2 1 disabled "$package_a")
  test "$(request -X POST "$set_installation" --data-binary "$disabled")" = '"committed"'
  updated_package=$(install_payload 3 2 disabled "$package_b")
  test "$(request -X POST "$set_installation" --data-binary "$updated_package")" = '"committed"'
  test "$(install_state)" = "[{\"installation\":\"disabled\",\"package\":$package_b,\"previous_package\":$package_a,\"revision\":3}]"
  restored_package=$(install_payload 4 3 disabled "$package_a")
  test "$(request -X POST "$set_installation" --data-binary "$restored_package")" = '"committed"'
  test "$(install_state)" = "[{\"installation\":\"disabled\",\"package\":$package_a,\"previous_package\":$package_b,\"revision\":4}]"
  removed=$(install_payload 5 4 uninstalled null)
  test "$(request -X POST "$set_installation" --data-binary "$removed")" = '"committed"'
  test "$(request -X POST "$set_installation" --data-binary "$enabled")" = '"conflict"'
  test "$(install_state)" = '[{"installation":"uninstalled","package":null,"previous_package":null,"revision":5}]'
  v2="$api/navopath_extension_values?key=eq.library-v2&revision=eq.1&select=revision"
  command=$(printf '{"value":{"version":2,"command":{"expectedRevision":"1","operationId":"test-http-write","kind":"set","value":%s}}}' "$updated")
  test "$(request -X PATCH -H 'Prefer: return=representation' "$v2" --data-binary "$command")" = '[{"revision":2}]'
  test "$(request -X PATCH -H 'Prefer: return=representation' "$v2" --data-binary "$command")" = '[]'
  undo=$(printf '{"p_operation":"%s","p_expected_revision":2}' "$rollback")
  test "$(request -X POST "$api/rpc/rollback_reading_v2" --data-binary "$undo")" = '"committed"'
  test "$(request "$api/rpc/reading_v2_cutover_state")" = '"rolled_back"'
  test "$(request "$installation")" = '[]'
  test "$(request -X POST "$set_installation" --data-binary "$enabled")" = '"not_migrated"'
  test "$(request "$api/navopath_extension_values?key=eq.library-v1&select=value" | python3 -c 'import json,sys; print(json.load(sys.stdin)[0]["value"]["taskLinks"][0]["taskId"])')" = t1
  v2="$api/navopath_extension_values?key=eq.library-v2&revision=eq.2&select=revision"
  command=$(printf '{"value":{"version":2,"command":{"expectedRevision":"2","operationId":"pending-offline","kind":"set","value":%s}}}' "$initial")
  status=$(curl -sS -o offline.log -w '%{http_code}' -X PATCH "$v2" -H "Authorization: Bearer $token" -H 'Content-Type: application/json' --data-binary "$command")
  test "$status" = 409
  grep -Fq 'Reading V2 is read-only' offline.log
  printf '%s\n' 'PostgREST JWT/RPC, package update and rollback, blocked V2 replay passed'

  if [[ -n ${NAVOPATH_READING_WIN_NODE:-} && -d ${NAVOPATH_READING_WIN_BRIDGE:-} ]]; then
    lab_account=00000000-0000-4000-8000-000000000004
    lab_library='{"books":[],"taskLinks":[],"version":1}'
    read_db -c "insert into auth.users values ('$lab_account'); insert into navopath_private.reading_cutover(user_id) values ('$lab_account'); insert into public.navopath_extension_values (user_id,extension_key,key,value) values ('$lab_account','official:reading','library-v1','$lab_library');"
    payload=$(printf '{"role":"authenticated","sub":"%s"}' "$lab_account" | base64url)
    signature=$(printf '%s' "$header.$payload" | openssl dgst -sha256 -hmac "$PGRST_JWT_SECRET" -binary | base64url)
    desktop_fixture=$(mktemp "$NAVOPATH_READING_WIN_BRIDGE/reading-desktop.XXXXXXXX")
    printf '{"api":"%s","account":"%s","token":"%s"}' "$api" "$lab_account" "$header.$payload.$signature" > "$desktop_fixture"
    "$NAVOPATH_READING_WIN_NODE" "$(wslpath -w "$here/../../scripts/reading-account-desktop.cjs")" "$(wslpath -w "$desktop_fixture")"
  fi
fi
