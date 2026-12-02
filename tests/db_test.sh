#!/bin/bash
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Testet schema.sql auf einer lokalen PostgreSQL mit nachgebautem Supabase-Rahmen
set -e
BIN=/usr/lib/postgresql/16/bin
D=/tmp/pgtest
# Einen noch laufenden Test-Server von früher stoppen und beim Beenden immer aufräumen
su postgres -c "$BIN/pg_ctl -D $D/data stop -m fast" >/dev/null 2>&1 || true
trap 'su postgres -c "$BIN/pg_ctl -D $D/data stop -m fast" >/dev/null 2>&1 || true' EXIT
rm -rf $D && mkdir -p $D && chown postgres $D
su postgres -c "$BIN/initdb -D $D/data -A trust >/dev/null"
su postgres -c "$BIN/pg_ctl -D $D/data -o '-p 5544 -k $D' -l $D/log -w start >/dev/null"
P="psql -h $D -p 5544 -U postgres -v ON_ERROR_STOP=1 -q -X"
$P -d postgres -c "create role anon nologin" -c "create role authenticated nologin"
setup_db () { # $1 = Datenbankname, $2 = "ohne-storage": Supabase-Rahmen nachbauen (mit nachgebautem Storage, ausser bei "ohne-storage")
  $P -d postgres -c "create database $1"
  psql -h $D -p 5544 -U postgres -v ON_ERROR_STOP=1 -q -X -d "$1" <<'SQL'
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
SQL
  if [ "$2" != "ohne-storage" ]; then
    psql -h $D -p 5544 -U postgres -v ON_ERROR_STOP=1 -q -X -d "$1" <<'SQL'
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid default auth.uid());
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant all on storage.objects to anon, authenticated;
grant select on storage.buckets to authenticated;
SQL
  fi
}
setup_db t
P="$P -d t"

# Selbstprüfende Ergebnisse (für die neuen Bedarf-Tests)
FAILS=0
expect () { # $1 = Name, $2 = erwarteter Teilstring, $3 = tatsächliche Ausgabe
  if [[ "$3" == *"$2"* ]]; then echo "OK     $1"; else echo "FEHLER $1 (erwartet: '$2', bekommen: '$3')"; FAILS=$((FAILS+1)); fi
}
expect_eq () { # $1 = Name, $2 = genau erwartet, $3 = tatsächliche Ausgabe
  if [[ "$3" == "$2" ]]; then echo "OK     $1"; else echo "FEHLER $1 (erwartet genau: '$2', bekommen: '$3')"; FAILS=$((FAILS+1)); fi
}
expect_not () { # $1 = Name, $2 = Teilstring, der NICHT vorkommen darf, $3 = Ausgabe
  if [[ "$3" != *"$2"* ]]; then echo "OK     $1"; else echo "FEHLER $1 (darf nicht enthalten: '$2', bekommen: '$3')"; FAILS=$((FAILS+1)); fi
}

echo "--- Schema zweimal ausfuehren (muss wiederholbar sein)"
$P -f "$(cd "$(dirname "$0")/.." && pwd)"/supabase/schema.sql
$P -f "$(cd "$(dirname "$0")/.." && pwd)"/supabase/schema.sql
echo "OK"
echo "--- Beispieldaten"
$P -f "$(cd "$(dirname "$0")/.." && pwd)"/supabase/beispieldaten.sql
$P -At -c "select (select count(*) from sites)||' Baustellen, '||(select count(*) from machines)||' Maschinen'"
P="psql -h $D -p 5544 -U postgres -d t -At -X -q"

U1=11111111-1111-1111-1111-111111111111   # erste Person -> Admin
U2=22222222-2222-2222-2222-222222222222   # zweite Person -> nicht freigegeben
U3=33333333-3333-3333-3333-333333333333   # Mitarbeiter, spaeter freigegeben

$P -c "insert into auth.users(id,email,raw_user_meta_data) values ('$U1','chef@firma.test','{\"name\":\"Chef\"}'),('$U2','neu@firma.test','{}')"
$P -c "insert into auth.users(id,email) values ('$U3','ma@firma.test')"

echo "1) Profile nach Registrierung (Erwartung: Chef=admin/true, neu=mitarbeiter/false, ma=mitarbeiter/false)"
$P -c "select name||'='||role||'/'||approved from public.profiles order by created_at, email"

# Hilfsfunktion: als eingeloggter Benutzer ausfuehren (Fehler werden angezeigt, nicht abgebrochen)
as_user () { # $1=uuid  $2=sql
  psql -h $D -p 5544 -U postgres -d t -At -X -q 2>&1 <<SQL
set role authenticated; select set_config('request.jwt.claim.sub','$1',false);
$2
SQL
}
as_anon () { psql -h $D -p 5544 -U postgres -d t -At -X -q 2>&1 <<SQL
set role anon;
$1
SQL
}

echo "2) Nicht angemeldet liest Baustellen (Erwartung: permission denied)"
as_anon "select count(*) from public.sites;" | head -2

echo "3) Nicht freigegebene Person liest Baustellen (Erwartung: 0 Zeilen)"
as_user $U2 "select count(*) from public.sites;"
echo "4) Nicht freigegebene Person legt Baustelle an (Erwartung: Fehler row-level security)"
as_user $U2 "insert into public.sites(name,sparte,lat,lng) values ('Hack','tief',47,8);" | head -2
echo "5) Nicht freigegebene Person gibt sich selbst frei (Erwartung: 0 Zeilen geaendert)"
as_user $U2 "update public.profiles set approved=true, role='admin' where id='$U2' returning id;"
$P -c "select 'danach approved='||approved||' role='||role from public.profiles where id='$U2'"
echo "6) Nicht freigegebene Person sieht fremde Profile (Erwartung: nur 1 = das eigene)"
as_user $U2 "select count(*) from public.profiles;"

echo "7) Admin sieht alles (Erwartung: 5 Baustellen, 3 Profile)"
as_user $U1 "select (select count(*) from public.sites)||' Baustellen, '||(select count(*) from public.profiles)||' Profile';"
echo "8) Admin gibt U3 frei"
as_user $U1 "update public.profiles set approved=true where id='$U3' returning name;"

echo "9) Freigegebener Mitarbeiter sieht 5 Baustellen und legt eine an (Erwartung: 5, dann INSERT-Zeile)"
as_user $U3 "select count(*) from public.sites;"
as_user $U3 "insert into public.sites(name,sparte,lat,lng) values ('Neue Baustelle','garten',47.2,8.8) returning created_by='$U3';"
echo "10) Mitarbeiter aendert Maschinenstatus (Erwartung: 1 Zeile, Status broken)"
as_user $U3 "update public.machines set status='broken', reason='' where name='Bagger 1' returning status;"
echo "11) Mitarbeiter loescht Baustelle (Erwartung: 0 Zeilen, nicht erlaubt)"
as_user $U3 "delete from public.sites where name='Neue Baustelle' returning id;"
$P -c "select 'Baustelle noch da: '||count(*) from public.sites where name='Neue Baustelle'"
echo "12) Mitarbeiter macht sich zum Admin (Erwartung: 0 Zeilen)"
as_user $U3 "update public.profiles set role='admin' where id='$U3' returning id;"
echo "13) Mitarbeiter schreibt Protokoll (Erwartung: eine Zeile), ungueltige Werte (Erwartung: Fehler)"
as_user $U3 "insert into public.activity(text) values ('Bagger 1 ausgefallen') returning id;"
as_user $U3 "insert into public.machines(name,sparte,status) values ('X','tief','kaputt');" | head -1
as_user $U3 "insert into public.sites(name,sparte,lat,lng) values ('Y','tief',999,8);" | head -1

echo "14) Admin loescht Baustelle (Erwartung: eine id)"
as_user $U1 "delete from public.sites where name='Neue Baustelle' returning name;"
echo "15) Admin loescht sich selbst (Erwartung: 0 Zeilen)"
as_user $U1 "delete from public.profiles where id='$U1' returning id;"
echo "16) Maschine nach Loeschen der Baustelle: site_id wird leer (Erwartung: 0 Maschinen mit kaputter Verknuepfung)"
$P -c "delete from public.sites where name='Birkenweg'"
$P -c "select count(*) from public.machines where site_id is not null and site_id not in (select id from public.sites)"
echo "17) updated_at wird gesetzt (Erwartung: t)"
$P -c "select updated_at > now() - interval '1 minute' from public.machines where name='Bagger 1'"


# ---------------------------------------------------------------- Bedarf
echo
echo "=== Bedarf (needs) ==="
U4=44444444-4444-4444-4444-444444444444   # zweiter freigegebener Mitarbeiter
$P -c "insert into auth.users(id,email) values ('$U4','ma2@firma.test')"
as_user $U1 "update public.profiles set approved=true where id='$U4';" >/dev/null
SITE=$($P -c "select id from public.sites where name='Umfahrung Nord'")

out=$(as_user $U3 "insert into public.needs(site_id,text,author) values ('$SITE','20 m³ Beton bis Mittwoch','Mitarbeiter') returning created_by='$U3';")
expect "Freigegebener Mitarbeiter schreibt Bedarf (created_by = er selbst)" "t" "$(echo "$out" | tail -1)"
NEED=$($P -c "select id from public.needs where text like '20 m³%'")

out=$(as_user $U2 "insert into public.needs(site_id,text) values ('$SITE','Hack');")
expect "Nicht freigegebene Person kann keinen Bedarf schreiben" "row-level security" "$out"
out=$(as_user $U3 "insert into public.needs(site_id,text,created_by) values ('$SITE','Fremd','$U1');")
expect "created_by kann nicht gefälscht werden" "row-level security" "$out"
out=$(as_user $U3 "insert into public.needs(site_id,text) values ('$SITE','');")
expect "Leerer Bedarf wird abgelehnt" "violates check constraint" "$out"
LONG=$(printf 'x%.0s' $(seq 1 201))
out=$(as_user $U3 "insert into public.needs(site_id,text) values ('$SITE','$LONG');")
expect "Bedarf über 200 Zeichen wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.needs(site_id,text) values (gen_random_uuid(),'Ohne Baustelle');")
expect "Bedarf braucht eine echte Baustelle" "foreign key" "$out"

out=$(as_user $U2 "select count(*) from public.needs;")
expect_eq "Nicht freigegebene Person sieht keinen Bedarf" "0" "$(echo "$out" | tail -1)"
out=$(as_anon "select count(*) from public.needs;")
expect "Nicht angemeldet: kein Zugriff auf Bedarf" "permission denied" "$out"
out=$(as_user $U4 "select count(*) from public.needs;")
expect_eq "Anderer Mitarbeiter sieht den Bedarf" "1" "$(echo "$out" | tail -1)"

out=$(as_user $U4 "update public.needs set done=true, done_by='Mitarbeiter 2', done_at=now() where id='$NEED' returning done;")
expect "Anderer Mitarbeiter darf abhaken" "t" "$(echo "$out" | tail -1)"
out=$(as_user $U4 "update public.needs set text='Geändert' where id='$NEED' returning id;")
expect "Mitarbeiter darf den Text eines Bedarfs nicht ändern" "nur von Admins" "$out"
out=$(as_user $U4 "update public.needs set site_id=(select id from public.sites where name='Kanal Bahnhofstr.') where id='$NEED' returning id;")
expect "Mitarbeiter darf den Bedarf nicht auf eine andere Baustelle verschieben" "nur von Admins" "$out"
out=$(as_user $U1 "update public.needs set text='20 m³ Beton bis Donnerstag' where id='$NEED' returning text;")
expect "Admin darf den Text ändern" "Donnerstag" "$out"

out=$(as_user $U4 "delete from public.needs where id='$NEED' returning id;")
expect_not "Fremder Mitarbeiter kann den Bedarf nicht löschen" "$NEED" "$out"
out=$(as_user $U3 "delete from public.needs where id='$NEED' returning id;")
expect "Schreiber löscht seinen eigenen Bedarf" "$NEED" "$out"

$P -c "insert into public.needs(site_id,text,created_by) values ('$SITE','Absperrgitter','$U3'),('$SITE','Kies','$U3')" 
out=$(as_user $U1 "delete from public.needs where text='Absperrgitter' returning text;")
expect "Admin löscht fremden Bedarf" "Absperrgitter" "$out"
$P -c "delete from public.sites where id='$SITE'"
expect_eq "Beim Löschen der Baustelle verschwindet ihr Bedarf" "0" "$($P -c "select count(*) from public.needs where site_id='$SITE'")"

# ---------------------------------------------------------------- Meldungen und Materialien
echo
echo "=== Meldungen an Maschinen (Absender) und Materialien ==="
MCH=$($P -c "select id from public.machines where name='Bagger 1'")
col () { $P -c "select $1 from public.machines where id='$MCH'"; }

as_user $U3 "update public.machines set status='waiting', reason='Material fehlt: Kies 0/32' where id='$MCH';" >/dev/null
expect_eq "Meldung: Name der meldenden Person wird von der Datenbank eingetragen" "ma" "$(col reported_name)"
expect_eq "Meldung: auch die Person selbst (reported_by)" "$U3" "$(col reported_by)"
expect_eq "Meldung: Zeit ist gesetzt" "t" "$(col "reported_at > now() - interval '1 minute'")"

as_user $U4 "update public.machines set status='broken', reason='', reported_name='Chef', reported_by='$U1', reported_at='2000-01-01' where id='$MCH';" >/dev/null
expect_eq "Meldung: Absender kann beim Melden nicht gefälscht werden (Name)" "ma2" "$(col reported_name)"
expect_eq "Meldung: Absender kann nicht gefälscht werden (Person)" "$U4" "$(col reported_by)"
expect_eq "Meldung: Zeit kann nicht gefälscht werden" "t" "$(col "reported_at > now() - interval '1 minute'")"

as_user $U3 "update public.machines set reported_name='Hack', reported_by='$U3', reported_at='2000-01-01' where id='$MCH';" >/dev/null
expect_eq "Meldung: ohne neue Meldung lässt sich der Absender nicht überschreiben" "ma2" "$(col reported_name)"
as_user $U1 "update public.machines set site_id=null where id='$MCH';" >/dev/null
expect_eq "Meldung: andere Änderungen (Ort) behalten den Absender" "ma2" "$(col reported_name)"

as_user $U3 "update public.machines set status='running', reason='' where id='$MCH';" >/dev/null
expect_eq "Meldung: läuft wieder -> Absender und Zeit weg" "|" "$(col "reported_name||'|'||coalesce(reported_at::text,'')")"
as_user $U3 "update public.machines set status='off' where id='$MCH';" >/dev/null
expect_eq "Meldung: Werkhof -> kein Absender" "" "$(col reported_name)"
out=$(as_user $U3 "insert into public.machines(name,sparte,status,reason) values ('Neu gemeldet','tief','waiting','Diesel fehlt') returning reported_name;")
expect_eq "Meldung: neue Maschine, die schon wartet, trägt den Absender" "ma" "$(echo "$out" | tail -1)"

echo "--- Materialien"
out=$(as_user $U3 "insert into public.materials(name) values ('  Kies   0/32 ') returning name||'|'||author||'|'||(created_by='$U3');")
expect_eq "Material: Mitarbeiter schreibt eigenes Material, Leerzeichen bereinigt, Name der Person gesetzt" "Kies 0/32|ma|true" "$(echo "$out" | tail -1)"
MAT=$($P -c "select id from public.materials where name='Kies 0/32'")
out=$(as_user $U3 "insert into public.materials(name,author) values ('Humus siebfein','Chef') returning author;")
expect_eq "Material: Schreiber kann nicht als jemand anderes auftreten" "ma" "$(echo "$out" | tail -1)"
out=$(as_user $U4 "insert into public.materials(name) values ('KIES 0/32');")
expect "Material: gleicher Name (auch gross/klein) wird nicht doppelt gespeichert" "duplicate key" "$out"
out=$(as_user $U3 "insert into public.materials(name,created_by) values ('Fremd','$U1');")
expect "Material: created_by kann nicht gefälscht werden" "row-level security" "$out"
out=$(as_user $U2 "insert into public.materials(name) values ('Hack');")
expect "Material: nicht freigegebene Person kann nichts schreiben" "row-level security" "$out"
out=$(as_user $U2 "select count(*) from public.materials;")
expect_eq "Material: nicht freigegebene Person sieht nichts" "0" "$(echo "$out" | tail -1)"
out=$(as_anon "select count(*) from public.materials;")
expect "Material: nicht angemeldet kein Zugriff" "permission denied" "$out"
out=$(as_user $U3 "insert into public.materials(name) values ('x');")
expect "Material: zu kurzer Name wird abgelehnt" "violates check constraint" "$out"
LONG=$(printf 'y%.0s' $(seq 1 61))
out=$(as_user $U3 "insert into public.materials(name) values ('$LONG');")
expect "Material: Name über 60 Zeichen wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U4 "select count(*) from public.materials;")
expect_eq "Material: anderer Mitarbeiter sieht die eigenen Einträge der anderen (2)" "2" "$(echo "$out" | tail -1)"
out=$(as_user $U4 "update public.materials set name='Geändert' where id='$MAT' returning id;")
expect_not "Material: Name lässt sich nicht ändern" "$MAT" "$out"
expect_eq "Material: Name ist unverändert" "Kies 0/32" "$($P -c "select name from public.materials where id='$MAT'")"
out=$(as_user $U4 "delete from public.materials where id='$MAT' returning id;")
expect_not "Material: fremder Mitarbeiter kann nicht löschen" "$MAT" "$out"
out=$(as_user $U3 "delete from public.materials where id='$MAT' returning id;")
expect "Material: Schreiber löscht sein eigenes Material" "$MAT" "$out"
out=$(as_user $U1 "delete from public.materials where name='Humus siebfein' returning name;")
expect "Material: Admin löscht fremdes Material" "Humus siebfein" "$out"

# ---------------------------------------------------------------- Störungsverlauf
echo
echo "=== Störungsverlauf (downtimes) ==="
VS=$($P -c "select id from public.sites order by name limit 1")
$P -c "insert into public.machines(name,typ,sparte,status,site_id) values ('Verlaufsbagger','Bagger','tief','running','$VS')" >/dev/null
VM=$($P -c "select id from public.machines where name='Verlaufsbagger'")
dt () { $P -c "select $1 from public.downtimes where machine_name='Verlaufsbagger' $2"; }
expect_eq "Verlauf: laufende Maschine hat keinen Eintrag" "0" "$(dt "count(*)")"
as_user $U3 "update public.machines set status='broken', reason='' where id='$VM';" >/dev/null
expect_eq "Verlauf: Defekt öffnet genau einen Eintrag (Art, Baustelle, Absender von der Datenbank)" "1|broken|ma|true" "$(dt "count(*)||'|'||min(kind)||'|'||min(reported_name)||'|'||bool_and(site_name = (select name from public.sites where id='$VS'))" "and ended_at is null")"
expect_eq "Verlauf: Beginn ist jetzt, Ende ist offen" "true|true" "$(dt "(started_at > now() - interval '1 minute')||'|'||(ended_at is null)")"
as_user $U1 "update public.machines set status='running', reason='' where id='$VM';" >/dev/null
expect_eq "Verlauf: Repariert schliesst den Eintrag, es bleibt einer" "1|0" "$(dt "count(*)||'|'||count(*) filter (where ended_at is null)")"
as_user $U3 "update public.machines set status='waiting', reason='Material fehlt: Kies 0/32' where id='$VM';" >/dev/null
SA=$(dt "started_at" "and ended_at is null")
as_user $U3 "update public.machines set reason='Material fehlt: Kies 0/32 · ca. 20 m³' where id='$VM';" >/dev/null
expect_eq "Verlauf: nur der Hinweis ändert sich -> dieselbe Wartezeit, Beginn bleibt, Hinweis wird nachgeführt" "2|Material fehlt: Kies 0/32 · ca. 20 m³|true" "$(dt "count(*)||'|'||min(reason) filter (where ended_at is null)||'|'||(min(started_at) filter (where ended_at is null) = '$SA')")"
as_user $U1 "update public.machines set name='Verlaufsbagger', site_id='$VS' where id='$VM';" >/dev/null
expect_eq "Verlauf: Umbenennen oder Ort ändern macht keinen neuen Eintrag" "2" "$(dt "count(*)")"
as_user $U3 "update public.machines set status='waiting', reason='Diesel fehlt' where id='$VM';" >/dev/null
expect_eq "Verlauf: anderes Material oder Diesel schliesst die alte Wartezeit und öffnet eine neue" "3|1|Diesel fehlt" "$(dt "count(*)||'|'||count(*) filter (where ended_at is null)||'|'||min(reason) filter (where ended_at is null)")"
expect_eq "Verlauf: Defekt mitten in einer Wartezeit wechselt die Art" "1" "$(as_user $U3 "update public.machines set status='broken', reason='' where id='$VM';" >/dev/null; dt "count(*)" "and ended_at is null and kind='broken'")"
out=$($P -c "insert into public.downtimes(machine_id,machine_name,kind) values ('$VM','Doppelt','broken')" 2>&1 || true)
expect "Verlauf: pro Maschine nur ein offener Eintrag (eindeutiger Index)" "duplicate key" "$out"

# Lesen und Schreiben über die Zugriffsregeln
out=$(as_user $U3 "select count(*) > 0 from public.downtimes;")
expect_eq "Verlauf: freigegebener Mitarbeiter darf lesen" "t" "$(echo "$out" | tail -1)"
out=$(as_user $U2 "select count(*) from public.downtimes;")
expect_eq "Verlauf: nicht freigegebene Person sieht nichts" "0" "$(echo "$out" | tail -1)"
out=$(as_anon "select count(*) from public.downtimes;")
expect "Verlauf: nicht angemeldet kein Zugriff" "permission denied" "$out"
for U in $U3 $U1; do
  out=$(as_user $U "insert into public.downtimes(machine_name,kind) values ('Gefälscht','broken');")
  expect "Verlauf: Einfügen von Hand verboten (auch Admin)" "permission denied" "$out"
  out=$(as_user $U "update public.downtimes set ended_at = now(), machine_name='Hack' where machine_name='Verlaufsbagger';")
  expect "Verlauf: Ändern von Hand verboten (auch Admin)" "permission denied" "$out"
  out=$(as_user $U "delete from public.downtimes where machine_name='Verlaufsbagger';")
  expect "Verlauf: Löschen von Hand verboten (auch Admin)" "permission denied" "$out"
done
expect_eq "Verlauf: der Verlauf ist unverändert" "4" "$(dt "count(*)")"

# Maschine löschen: offene Störung wird abgeschlossen, Name bleibt lesbar
as_user $U1 "delete from public.machines where id='$VM';" >/dev/null
expect_eq "Verlauf: Maschine gelöscht -> Eintrag geschlossen, Verbindung leer, Name bleibt" "4|0|4" "$(dt "count(*)||'|'||count(*) filter (where ended_at is null)||'|'||count(*) filter (where machine_id is null)")"
$P -c "insert into public.machines(name,typ,sparte,status,site_id) values ('Gleich defekt','LKW','strasse','broken','$VS')" >/dev/null
expect_eq "Verlauf: neue Maschine, die schon defekt angelegt wird, bekommt einen offenen Eintrag" "1" "$($P -c "select count(*) from public.downtimes where machine_name='Gleich defekt' and ended_at is null and kind='broken'")"

# Erstes Ausführen auf einer Datenbank, in der schon Maschinen gestört sind
$P -c "alter table public.machines disable trigger downtimes_trg" >/dev/null
$P -c "insert into public.machines(name,typ,sparte,status,reason,site_id) values ('Vorher schon kaputt','Walze','strasse','broken','','$VS')" >/dev/null
$P -c "alter table public.machines enable trigger downtimes_trg" >/dev/null
expect_eq "Verlauf: Maschine ohne Eintrag (Trigger war aus)" "0" "$($P -c "select count(*) from public.downtimes where machine_name='Vorher schon kaputt'")"
$P -f "$ROOT/supabase/schema.sql" >/dev/null 2>&1
$P -f "$ROOT/supabase/schema.sql" >/dev/null 2>&1
expect_eq "Verlauf: schema.sql holt den offenen Eintrag nach, und nur einmal (auch nach zweitem Lauf)" "1" "$($P -c "select count(*) from public.downtimes where machine_name='Vorher schon kaputt' and ended_at is null")"
expect_eq "Verlauf: offene Einträge stimmen genau mit den gestörten Maschinen überein" "t" "$($P -c "select (select count(*) from public.downtimes where ended_at is null) = (select count(*) from public.machines where status in ('waiting','broken'))")"

# ---------------------------------------------------------------- Mehrere Sparten pro Baustelle
echo
echo "=== Mehrere Sparten pro Baustelle ==="
out=$(as_user $U3 "insert into public.sites(name,sparte,weitere_sparten,lat,lng) values ('Gemischt','tief','{strasse,tief,strasse,garten}',47.23,8.83) returning weitere_sparten;")
expect_eq "Weitere Sparten: Hauptsparte und Doppelte fallen weg, feste Reihenfolge" "{garten,strasse}" "$(echo "$out" | tail -1)"
MIX=$($P -c "select id from public.sites where name='Gemischt'")
out=$(as_user $U3 "insert into public.sites(name,sparte,weitere_sparten,lat,lng) values ('Falsch','tief','{hochbau}',47.23,8.83);")
expect "Weitere Sparten: unbekannte Sparte wird abgelehnt (nicht still verschluckt)" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.sites(name,sparte,weitere_sparten,lat,lng) values ('Leer','strasse',null,47.23,8.83) returning weitere_sparten;")
expect_eq "Weitere Sparten: ohne Angabe leer" "{}" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "insert into public.sites(name,sparte,lat,lng) values ('Wie bisher','garten',47.23,8.83) returning weitere_sparten;")
expect_eq "Weitere Sparten: Anlegen wie bisher (ohne Feld) geht weiter" "{}" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "update public.sites set weitere_sparten='{garten}' where id='$MIX' returning weitere_sparten;")
expect_eq "Weitere Sparten: freigegebener Mitarbeiter ändert die Sparten" "{garten}" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "update public.sites set sparte='garten' where id='$MIX' returning sparte||' '||weitere_sparten::text;")
expect_eq "Weitere Sparten: neue Hauptsparte fällt aus den weiteren Sparten weg" "garten {}" "$(echo "$out" | tail -1)"
out=$(as_user $U2 "update public.sites set weitere_sparten='{tief}' where id='$MIX' returning id;")
expect_not "Weitere Sparten: nicht freigegebene Person kann nichts ändern" "$MIX" "$out"
expect_eq "Weitere Sparten: Wert ist danach unverändert" "{}" "$($P -c "select weitere_sparten from public.sites where id='$MIX'")"

# ---------------------------------------------------------------- Zeichnungen auf der Karte
echo
echo "=== Zeichnungen (drawings) ==="
DSITE=$(as_user $U3 "insert into public.sites(name,sparte,lat,lng) values ('Zeichenplatz','tief',47.23,8.84) returning id;" | tail -1)
LINE='{"type":"LineString","coordinates":[[8.84,47.23],[8.841,47.231],[8.842,47.2305]]}'
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,label) values ('$DSITE','wasser','$LINE','  DN   150 ') returning author||'|'||label||'|'||(created_by='$U3');")
expect_eq "Zeichnung: Mitarbeiter zeichnet Wasserleitung, Name setzt die Datenbank, Bezeichnung bereinigt" "ma|DN 150|true" "$(echo "$out" | tail -1)"
DRW=$($P -c "select id from public.drawings where kind='wasser' limit 1")
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','baum','{\"type\":\"Point\",\"coordinates\":[8.84,47.23]}') returning kind;")
expect_eq "Zeichnung: Baum als Punkt" "baum" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','bereich','{\"type\":\"Polygon\",\"coordinates\":[[[8.84,47.23],[8.841,47.23],[8.841,47.231],[8.84,47.23]]]}') returning kind;")
expect_eq "Zeichnung: Baustellenbereich als geschlossene Fläche" "bereich" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,seite) values ('$DSITE','erneuern','$LINE','links') returning kind||' '||seite;")
expect_eq "Zeichnung: Strasse erneuern, nur eine Seite" "erneuern links" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','erneuern','$LINE') returning seite;")
expect_eq "Zeichnung: ohne Angabe ganze Strasse" "beide" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,seite) values ('$DSITE','erneuern','$LINE','oben');")
expect "Zeichnung: unbekannte Seite wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','baum','$LINE');")
expect "Zeichnung: Baum als Linie wird abgelehnt (Art passt nicht zur Geometrie)" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','gas','{\"type\":\"LineString\",\"coordinates\":[[8.84,47.23]]}');")
expect "Zeichnung: Linie mit nur einem Punkt wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','gas','{\"type\":\"LineString\",\"coordinates\":[[8.84,47.23],[\"x\",47.2]]}');")
expect "Zeichnung: Text statt Zahl wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','strom','{\"type\":\"LineString\",\"coordinates\":[[8.84,47.23],[8.84,95]]}');")
expect "Zeichnung: Breitengrad ausserhalb wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','rasen','{\"type\":\"Polygon\",\"coordinates\":[[[8.84,47.23],[8.841,47.23],[8.841,47.231],[8.842,47.24]]]}');")
expect "Zeichnung: offene Fläche (nicht geschlossen) wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','hochbau','$LINE');")
expect "Zeichnung: unbekannte Art wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,created_by) values ('$DSITE','gas','$LINE','$U1');")
expect "Zeichnung: Zeichner kann nicht gefälscht werden" "row-level security" "$out"
out=$(as_user $U2 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','gas','$LINE');")
expect "Zeichnung: nicht freigegebene Person kann nicht zeichnen" "row-level security" "$out"
expect_eq "Zeichnung: nicht freigegebene Person sieht keine Zeichnungen" "0" "$(as_user $U2 "select count(*) from public.drawings;" | tail -1)"
expect "Zeichnung: nicht angemeldet kein Zugriff" "permission denied" "$(as_anon "select count(*) from public.drawings;")"
out=$(as_user $U3 "update public.drawings set label='  DN  200 ', zustand='neu', richtung='hin', notiz='  PE,   1.2 m tief ' where id='$DRW' returning label||'|'||zustand||'|'||richtung||'|'||notiz||'|'||author;")
expect_eq "Zeichnung: Zeichner bearbeitet Bezeichnung, Zustand, Richtung und Notiz (bereinigt, Zeichner bleibt)" "DN 200|neu|hin|PE, 1.2 m tief|ma" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "update public.drawings set geom='{\"type\":\"LineString\",\"coordinates\":[[8.84,47.23],[8.85,47.24],[8.86,47.24]]}' where id='$DRW' returning jsonb_array_length(geom->'coordinates');")
expect_eq "Zeichnung: Zeichner ändert den Verlauf" "3" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "update public.drawings set kind='gas' where id='$DRW' returning kind;")
expect_eq "Zeichnung: Art wechseln geht, wenn die Geometrie passt" "gas" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "update public.drawings set kind='baum' where id='$DRW';")
expect "Zeichnung: Art wechseln auf unpassende Geometrie wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "update public.drawings set zustand='kaputt' where id='$DRW';")
expect "Zeichnung: unbekannter Zustand wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "update public.drawings set richtung='quer' where id='$DRW';")
expect "Zeichnung: unbekannte Richtung wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "update public.drawings set created_by='$U1' where id='$DRW';")
expect "Zeichnung: Zeichner lässt sich nicht umschreiben" "permission denied" "$out"
out=$(as_user $U3 "update public.drawings set author='Chef' where id='$DRW';")
expect "Zeichnung: Name des Zeichners lässt sich nicht umschreiben" "permission denied" "$out"
out=$(as_user $U4 "update public.drawings set label='fremd' where id='$DRW' returning id;")
expect_not "Zeichnung: anderer Mitarbeiter kann fremde Zeichnung nicht bearbeiten" "$DRW" "$out"
out=$(as_user $U1 "update public.drawings set label='vom Admin', kind='wasser' where id='$DRW' returning label||'|'||author||'|'||(created_by='$U3');")
expect_eq "Zeichnung: Admin bearbeitet fremde Zeichnung, Zeichner bleibt derselbe" "vom Admin|ma|true" "$(echo "$out" | tail -1)"
out=$(as_user $U2 "update public.drawings set label='x' where id='$DRW' returning id;")
expect_not "Zeichnung: nicht freigegebene Person kann nichts bearbeiten" "$DRW" "$out"
# Strassen: Breite und Querschnitt
QS='{"links":[{"t":"trottoir","b":2}],"rechts":[{"t":"velo","b":1.5},{"t":"gruen","b":1},{"t":"trottoir","b":2.5}]}'
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,breite,querschnitt) values ('$DSITE','strasse','$LINE',6.5,'$QS') returning breite||'|'||jsonb_array_length(querschnitt->'rechts');")
expect_eq "Strasse: Breite und Querschnitt werden gespeichert" "6.5|3" "$(echo "$out" | tail -1)"
STR=$($P -c "select id from public.drawings where kind='strasse' limit 1")
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,breite) values ('$DSITE','strasse','$LINE',0.5);")
expect "Strasse: Breite unter 1 m wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,breite) values ('$DSITE','strasse','$LINE',55);")
expect "Strasse: Breite über 40 m wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,breite) values ('$DSITE','wasser','$LINE',6);")
expect "Strasse: Breite an einer Leitung wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,querschnitt) values ('$DSITE','strasse','$LINE','{\"rechts\":[{\"t\":\"parkhaus\",\"b\":2}]}');")
expect "Strasse: unbekannter Teil im Querschnitt wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,querschnitt) values ('$DSITE','strasse','$LINE','{\"rechts\":[{\"t\":\"velo\",\"b\":\"breit\"}]}');")
expect "Strasse: Text statt Breite im Querschnitt wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,querschnitt) values ('$DSITE','strasse','$LINE','{\"rechts\":[{\"t\":\"velo\",\"b\":1.5,\"x\":\"<b>\"}]}');")
expect "Strasse: zusätzliche Felder im Querschnitt werden abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,querschnitt) values ('$DSITE','strasse','$LINE','{\"mitte\":[]}');")
expect "Strasse: unbekannte Seite im Querschnitt wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,querschnitt) values ('$DSITE','strasse','$LINE','{\"rechts\":[{\"t\":\"velo\",\"b\":1},{\"t\":\"velo\",\"b\":1},{\"t\":\"velo\",\"b\":1},{\"t\":\"velo\",\"b\":1},{\"t\":\"velo\",\"b\":1},{\"t\":\"velo\",\"b\":1},{\"t\":\"velo\",\"b\":1}]}');")
expect "Strasse: mehr als 6 Teile je Seite werden abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "update public.drawings set breite=7.5, querschnitt='{\"links\":[],\"rechts\":[{\"t\":\"trottoir\",\"b\":3}]}' where id='$STR' returning breite||'|'||(querschnitt->'rechts'->0->>'t');")
expect_eq "Strasse: Zeichner ändert Breite und Querschnitt" "7.5|trottoir" "$(echo "$out" | tail -1)"
out=$(as_user $U4 "update public.drawings set breite=3 where id='$STR' returning id;")
expect_not "Strasse: anderer Mitarbeiter kann die Breite nicht ändern" "$STR" "$out"
out=$(as_user $U3 "update public.drawings set kind='gas' where id='$STR';")
expect "Strasse: Art wechseln auf Leitung geht nur ohne Breite und Querschnitt" "violates check constraint" "$out"
out=$(as_user $U3 "update public.drawings set kind='gas', breite=null, querschnitt=null where id='$STR' returning kind;")
expect_eq "Strasse: mit geleerter Breite wird sie zur Leitung" "gas" "$(echo "$out" | tail -1)"
# Strassenausstattung: Pfosten = Punkt, Fussgängerstreifen/Randstein/Leitplanke = Linie, Tempo-30-Zone = Fläche
AREA='{"type":"Polygon","coordinates":[[[8.84,47.23],[8.841,47.23],[8.841,47.231],[8.84,47.23]]]}'
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','pfosten','{\"type\":\"Point\",\"coordinates\":[8.84,47.23]}') returning kind;")
expect_eq "Ausstattung: Pfosten als Punkt" "pfosten" "$(echo "$out" | tail -1)"
for K in fussgaenger randstein leitplanke; do
  out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','$K','$LINE') returning kind;")
  expect_eq "Ausstattung: $K als Linie" "$K" "$(echo "$out" | tail -1)"
done
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','tempo30','$AREA') returning kind;")
expect_eq "Ausstattung: Tempo-30-Zone als Fläche" "tempo30" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','pfosten','$LINE');")
expect "Ausstattung: Pfosten als Linie wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','leitplanke','$AREA');")
expect "Ausstattung: Leitplanke als Fläche wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','tempo30','$LINE');")
expect "Ausstattung: Tempo-30-Zone als Linie wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,breite) values ('$DSITE','fussgaenger','$LINE',4);")
expect "Ausstattung: Breite nur an Strassen (nicht am Fussgängerstreifen)" "violates check constraint" "$out"
out=$(as_user $U2 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','leitplanke','$LINE');")
expect "Ausstattung: nicht freigegebene Person kann nicht zeichnen" "row-level security" "$out"
# Leitungen: Tiefe, Durchmesser, Material, Werk; neue Arten Fernwärme, Drainage, Meteorwasser, Schutzrohr, Schacht
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,tiefe,durchmesser,material,werk) values ('$DSITE','wasser','$LINE',1.25,150,'  PE   100 ','  Wasser  Jona ') returning tiefe||'|'||durchmesser||'|'||material||'|'||werk;")
expect_eq "Leitung: Tiefe, Durchmesser, Material und Werk gespeichert (Texte bereinigt)" "1.25|150|PE 100|Wasser Jona" "$(echo "$out" | tail -1)"
LTG=$($P -c "select id from public.drawings where kind='wasser' and durchmesser=150 limit 1")
for K in fernwaerme drainage meteor schutzrohr; do
  out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,tiefe) values ('$DSITE','$K','$LINE',0.8) returning kind;")
  expect_eq "Leitung: $K als Linie mit Tiefe" "$K" "$(echo "$out" | tail -1)"
done
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,tiefe,durchmesser) values ('$DSITE','schacht','{\"type\":\"Point\",\"coordinates\":[8.84,47.23]}',2.8,1000) returning kind||'|'||tiefe;")
expect_eq "Leitung: Schacht als Punkt mit Tiefe und Durchmesser" "schacht|2.80" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','schacht','$LINE');")
expect "Leitung: Schacht als Linie wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,tiefe) values ('$DSITE','baum','{\"type\":\"Point\",\"coordinates\":[8.84,47.23]}',1);")
expect "Leitung: Tiefe an einem Baum wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,werk) values ('$DSITE','hecke','$LINE','EW');")
expect "Leitung: Werk an einer Hecke wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,tiefe) values ('$DSITE','gas','$LINE',31);")
expect "Leitung: Tiefe über 30 m wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,tiefe) values ('$DSITE','gas','$LINE',-1);")
expect "Leitung: negative Tiefe wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,durchmesser) values ('$DSITE','gas','$LINE',5);")
expect "Leitung: Durchmesser unter 10 mm wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,material) values ('$DSITE','gas','$LINE',repeat('x',80)) returning length(material);")
expect_eq "Leitung: Material wird auf 40 Zeichen gekürzt" "40" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "update public.drawings set tiefe=1.6, material='Guss' where id='$LTG' returning tiefe||'|'||material;")
expect_eq "Leitung: Zeichner ändert Tiefe und Material" "1.60|Guss" "$(echo "$out" | tail -1)"
out=$(as_user $U4 "update public.drawings set tiefe=3 where id='$LTG' returning id;")
expect_not "Leitung: anderer Mitarbeiter kann die Tiefe nicht ändern" "$LTG" "$out"
out=$(as_user $U3 "update public.drawings set kind='hecke' where id='$LTG';")
expect "Leitung: Art wechseln auf Hecke geht nur ohne Leitungsangaben" "violates check constraint" "$out"
out=$(as_user $U3 "update public.drawings set kind='gas' where id='$LTG' returning kind;")
expect_eq "Leitung: Art wechseln auf andere Leitung behält die Angaben" "gas" "$(echo "$out" | tail -1)"
out=$(as_user $U2 "insert into public.drawings(site_id,kind,geom,tiefe) values ('$DSITE','drainage','$LINE',1);")
expect "Leitung: nicht freigegebene Person kann nicht zeichnen" "row-level security" "$out"
# Gartenbau: Mauer, Zaun, Treppe, Gartenweg, Bewässerung (Linien), Beet, Teich, Böschung (Flächen), Höhe und Krone
for K in mauer zaun treppe gartenweg bewaesserung; do
  out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','$K','$LINE') returning kind;")
  expect_eq "Gartenbau: $K als Linie" "$K" "$(echo "$out" | tail -1)"
done
for K in beet teich boeschung; do
  out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','$K','$AREA') returning kind;")
  expect_eq "Gartenbau: $K als Fläche" "$K" "$(echo "$out" | tail -1)"
  out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','$K','$LINE');")
  expect "Gartenbau: $K als Linie wird abgelehnt" "violates check constraint" "$out"
done
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','mauer','$AREA');")
expect "Gartenbau: Mauer als Fläche wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,hoehe,krone) values ('$DSITE','baum','{\"type\":\"Point\",\"coordinates\":[8.84,47.23]}',12.5,8) returning hoehe||'|'||krone;")
expect_eq "Gartenbau: Baum mit Höhe und Krone" "12.50|8.0" "$(echo "$out" | tail -1)"
GBAUM=$($P -c "select id from public.drawings where kind='baum' and krone=8 limit 1")
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,hoehe) values ('$DSITE','mauer','$LINE',1.2) returning hoehe;")
expect_eq "Gartenbau: Mauer mit Höhe" "1.20" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,hoehe) values ('$DSITE','boeschung','$AREA',-1.5) returning hoehe;")
expect_eq "Gartenbau: Aushub als negative Höhe" "-1.50" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,hoehe) values ('$DSITE','rasen','$AREA',0.8) returning hoehe;")
expect_eq "Gartenbau: Aufschüttung als positive Höhe" "0.80" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,hoehe) values ('$DSITE','mauer','$LINE',-1);")
expect "Gartenbau: negative Höhe an einer Mauer wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,hoehe) values ('$DSITE','beet','$AREA',0);")
expect "Gartenbau: Höhe 0 an einer Fläche wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,hoehe) values ('$DSITE','baum','{\"type\":\"Point\",\"coordinates\":[8.84,47.23]}',61);")
expect "Gartenbau: Baum über 60 m wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,hoehe) values ('$DSITE','wasser','$LINE',1);")
expect "Gartenbau: Höhe an einer Leitung wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,hoehe) values ('$DSITE','bereich','$AREA',1);")
expect "Gartenbau: Höhe am Baustellenbereich wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,krone) values ('$DSITE','hecke','$LINE',2);")
expect "Gartenbau: Krone an einer Hecke wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,krone) values ('$DSITE','baum','{\"type\":\"Point\",\"coordinates\":[8.84,47.23]}',0.2);")
expect "Gartenbau: Krone unter 0.5 m wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.drawings(site_id,kind,geom,tiefe,durchmesser) values ('$DSITE','bewaesserung','$LINE',0.3,25) returning tiefe||'|'||durchmesser;")
expect_eq "Gartenbau: Bewässerung mit Tiefe und Durchmesser (wie Leitungen)" "0.30|25" "$(echo "$out" | tail -1)"
out=$(as_user $U3 "update public.drawings set hoehe=15, krone=10 where id='$GBAUM' returning hoehe||'|'||krone;")
expect_eq "Gartenbau: Zeichner ändert Höhe und Krone" "15.00|10.0" "$(echo "$out" | tail -1)"
out=$(as_user $U4 "update public.drawings set hoehe=3 where id='$GBAUM' returning id;")
expect_not "Gartenbau: anderer Mitarbeiter kann die Höhe nicht ändern" "$GBAUM" "$out"
out=$(as_user $U3 "update public.drawings set kind='pfosten' where id='$GBAUM';")
expect "Gartenbau: Art wechseln auf Pfosten geht nur ohne Höhe und Krone" "violates check constraint" "$out"
out=$(as_user $U2 "insert into public.drawings(site_id,kind,geom) values ('$DSITE','mauer','$LINE');")
expect "Gartenbau: nicht freigegebene Person kann nicht zeichnen" "row-level security" "$out"
out=$(as_user $U4 "delete from public.drawings where id='$DRW' returning id;")
expect_not "Zeichnung: anderer Mitarbeiter kann fremde Zeichnung nicht löschen" "$DRW" "$out"
out=$(as_user $U3 "delete from public.drawings where id='$DRW' returning id;")
expect "Zeichnung: Zeichner löscht seine Zeichnung" "$DRW" "$out"
BAUM=$($P -c "select id from public.drawings where kind='baum' limit 1")
out=$(as_user $U1 "delete from public.drawings where id='$BAUM' returning id;")
expect "Zeichnung: Admin löscht fremde Zeichnung" "$BAUM" "$out"
TMP=$(as_user $U3 "insert into public.sites(name,sparte,lat,lng) values ('Mit Zeichnung','tief',47.2,8.8) returning id;" | tail -1)
as_user $U3 "insert into public.drawings(site_id,kind,geom) values ('$TMP','kabel','$LINE');" >/dev/null
as_user $U1 "delete from public.sites where id='$TMP';" >/dev/null
expect_eq "Zeichnung: mit der Baustelle verschwinden auch ihre Zeichnungen" "0" "$($P -c "select count(*) from public.drawings where site_id='$TMP'")"

# ---------------------------------------------------------------- Wartung
echo
echo "=== Wartung (Betriebsstunden, Service-Intervall, Termin) ==="
W=$($P -c "select id from public.machines where name='Bagger 1'")
wcol () { $P -c "select $1 from public.machines where id='$W'"; }
expect_eq "Wartung: neue Maschinen starten mit 0 Stunden, ohne Intervall und ohne Termin" "0|0||" "$(wcol "stunden||'|'||service_stunden||'|'||coalesce(service_intervall::text,'')||'|'||coalesce(service_termin::text,'')")"
as_user $U3 "update public.machines set status='broken', reason='' where id='$W';" >/dev/null
DT=$($P -c "select count(*) from public.downtimes where machine_id='$W'")
out=$(as_user $U3 "update public.machines set stunden=1180, service_stunden=700, service_intervall=500, service_termin='2031-05-04' where id='$W' returning stunden||'|'||service_stunden||'|'||service_intervall||'|'||service_termin;")
expect "Wartung: freigegebener Mitarbeiter trägt Stunden, Intervall und Termin ein" "1180|700|500|2031-05-04" "$out"
expect_eq "Wartung: der Absender der Störungsmeldung bleibt dabei unverändert" "ma" "$(wcol reported_name)"
expect_eq "Wartung: Eintragen erzeugt keinen neuen Eintrag im Störungsverlauf" "$DT" "$($P -c "select count(*) from public.downtimes where machine_id='$W'")"
out=$(as_user $U3 "update public.machines set stunden=-1 where id='$W';")
expect "Wartung: negative Stunden werden abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "update public.machines set service_intervall=0 where id='$W';")
expect "Wartung: Intervall 0 wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "update public.machines set stunden=1000000 where id='$W';")
expect "Wartung: unsinnig hohe Stunden werden abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "update public.machines set service_intervall=null, service_termin=null where id='$W' returning coalesce(service_intervall::text,'leer');")
expect "Wartung: Intervall und Termin lassen sich wieder leeren" "leer" "$out"
out=$(as_user $U2 "update public.machines set stunden=5 where id='$W' returning id;")
expect_not "Wartung: nicht freigegebene Person darf nichts eintragen" "$W" "$out"
expect_eq "Wartung: Stunden sind nach dem Versuch der nicht freigegebenen Person unverändert" "1180" "$(wcol stunden)"
out=$(as_anon "update public.machines set stunden=5 where id='$W';")
expect "Wartung: ohne Anmeldung kein Zugriff" "permission denied" "$out"
as_user $U3 "update public.machines set status='running', reason='' where id='$W';" >/dev/null

# ---------------------------------------------------------------- Fotos zu Meldungen
echo
echo "=== Fotos zu Meldungen (foto_pfad und Speicher meldungsfotos) ==="
F1="$W/1731240000.jpg"
fcol () { $P -c "select coalesce(foto_pfad,'leer') from public.machines where id='$W'"; }
as_user $U3 "update public.machines set foto_pfad='$F1' where id='$W';" >/dev/null
expect_eq "Foto: ohne offene Meldung (Maschine läuft) wird kein Foto gespeichert" "leer" "$(fcol)"
as_user $U3 "update public.machines set status='broken', reason='' where id='$W';" >/dev/null
as_user $U3 "update public.machines set foto_pfad='$F1' where id='$W';" >/dev/null
expect_eq "Foto: zu einer offenen Meldung (Defekt) wird es gespeichert" "$F1" "$(fcol)"
as_user $U3 "update public.machines set stunden=7 where id='$W';" >/dev/null
expect_eq "Foto: andere Änderungen (Wartung) lassen es stehen" "$F1" "$(fcol)"
as_user $U3 "update public.machines set site_id=site_id where id='$W';" >/dev/null
expect_eq "Foto: auch ohne neue Meldung bleibt es" "$F1" "$(fcol)"
as_user $U3 "update public.machines set status='waiting', reason='Diesel fehlt' where id='$W';" >/dev/null
expect_eq "Foto: wechselt die Meldung (Defekt -> Diesel fehlt), gehört das Foto nicht mehr dazu" "leer" "$(fcol)"
as_user $U3 "update public.machines set foto_pfad='$F1' where id='$W';" >/dev/null
as_user $U3 "update public.machines set status='running', reason='', foto_pfad='$F1' where id='$W';" >/dev/null
expect_eq "Foto: Meldung erledigt -> Foto weg, auch wenn die Seite es noch mitschickt" "leer" "$(fcol)"
as_user $U3 "update public.machines set status='broken', reason='', foto_pfad='$F1' where id='$W';" >/dev/null
expect_eq "Foto: neue Meldung mit gleichzeitig mitgeschicktem Foto: das Foto wird nicht übernommen" "leer" "$(fcol)"
out=$(as_user $U3 "update public.machines set foto_pfad='../evil.sh' where id='$W';")
expect "Foto: ungültiger Pfad wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "update public.machines set foto_pfad='$W/17312400.jpg' where id='$W';")
expect "Foto: zu kurzer Zeitstempel wird abgelehnt" "violates check constraint" "$out"
out=$(as_user $U3 "insert into public.machines(name,sparte,status,foto_pfad) values ('Mit Foto','tief','broken','$F1') returning coalesce(foto_pfad,'leer');")
expect "Foto: neue Maschine kann kein Foto mitbringen" "leer" "$out"
as_user $U3 "update public.machines set status='running', reason='' where id='$W';" >/dev/null

echo "--- Speicher meldungsfotos"
expect_eq "Speicher: Bucket ist privat, höchstens 1,5 MB, nur JPEG" "false|1572864|image/jpeg" "$($P -c "select public::text||'|'||file_size_limit||'|'||array_to_string(allowed_mime_types, ',') from storage.buckets where id='meldungsfotos'")"
expect_eq "Speicher: Bucket-Einrichtung ist wiederholbar (nur einer)" "1" "$($P -c "select count(*) from storage.buckets")"
out=$(as_user $U3 "insert into storage.objects(bucket_id,name) values ('meldungsfotos','$F1') returning name;")
expect "Speicher: freigegebene Person lädt ein Foto mit gültigem Pfad hoch" "$F1" "$out"
out=$(as_user $U3 "insert into storage.objects(bucket_id,name) values ('meldungsfotos','boese.sh') returning name;")
expect "Speicher: ungültiger Dateiname wird abgelehnt" "row-level security" "$out"
out=$(as_user $U3 "insert into storage.objects(bucket_id,name) values ('meldungsfotos','$W/abc.jpg') returning name;")
expect "Speicher: Pfad ohne Zeitstempel wird abgelehnt" "row-level security" "$out"
$P -c "insert into storage.buckets(id,name) values ('anderer','anderer')"
out=$(as_user $U3 "insert into storage.objects(bucket_id,name) values ('anderer','$F1') returning name;")
expect "Speicher: andere Buckets bleiben unberührt (keine Regel dafür)" "row-level security" "$out"
out=$(as_user $U2 "insert into storage.objects(bucket_id,name) values ('meldungsfotos','$W/1731240001.jpg') returning name;")
expect "Speicher: nicht freigegebene Person darf nichts hochladen" "row-level security" "$out"
expect_eq "Speicher: freigegebene Person sieht das Foto" "1" "$(as_user $U3 "select count(*) from storage.objects where bucket_id='meldungsfotos';" | tail -1)"
expect_eq "Speicher: nicht freigegebene Person sieht keine Fotos" "0" "$(as_user $U2 "select count(*) from storage.objects where bucket_id='meldungsfotos';" | tail -1)"
out=$(as_anon "select count(*) from storage.objects;")
expect_not "Speicher: ohne Anmeldung sieht niemand etwas" "1" "$(echo "$out" | tail -1)"
expect_eq "Speicher: nicht freigegebene Person kann nichts löschen" "0" "$(as_user $U2 "with d as (delete from storage.objects where bucket_id='meldungsfotos' returning 1) select count(*) from d;" | tail -1)"
expect_eq "Speicher: freigegebene Person löscht das Foto" "1" "$(as_user $U3 "with d as (delete from storage.objects where bucket_id='meldungsfotos' returning 1) select count(*) from d;" | tail -1)"

# ---------------------------------------------------------------- Standort der Maschinen (von Hand auf der Karte)
echo
echo "=== Standort der Maschinen (pos_lat, pos_lng) ==="
PS1=$(as_user $U3 "insert into public.sites(name,sparte,lat,lng) values ('Standortplatz','tief',47.23,8.84) returning id;" | tail -1)
PS2=$(as_user $U3 "insert into public.sites(name,sparte,lat,lng) values ('Zweiter Platz','tief',47.25,8.86) returning id;" | tail -1)
PM=$(as_user $U3 "insert into public.machines(name,sparte,status,site_id) values ('Standortbagger','tief','running','$PS1') returning id;" | tail -1)
pcol () { $P -c "select coalesce(pos_lat::text,'leer')||'|'||coalesce(pos_lng::text,'leer')||'|'||pos_name||'|'||(pos_at is not null)::text from public.machines where id='$PM'"; }
expect_eq "Standort: neue Maschine ohne Standort (automatisch angeordnet)" "leer|leer||false" "$(pcol)"
as_user $U3 "update public.machines set pos_lat=47.2305, pos_lng=8.8406, pos_name='Fremd', pos_at='2020-01-01' where id='$PM';" >/dev/null
expect_eq "Standort: Mitarbeiter setzt den Standort, Name und Zeit setzt die Datenbank" "47.2305|8.8406|ma|true" "$(pcol)"
as_user $U3 "update public.machines set status='waiting', reason='Diesel fehlt' where id='$PM';" >/dev/null
expect_eq "Standort: andere Änderung (Meldung) lässt den Standort stehen" "47.2305|8.8406|ma|true" "$(pcol)"
as_user $U4 "update public.machines set pos_name='Fremd' where id='$PM';" >/dev/null
expect_eq "Standort: Name lässt sich nicht von Hand ändern" "47.2305|8.8406|ma|true" "$(pcol)"
out=$(as_user $U3 "update public.machines set pos_lat=47.30, pos_lng=8.84 where id='$PM';")
expect "Standort: mehr als 3 km von der Baustelle wird abgelehnt" "zu weit" "$out"
out=$(as_user $U3 "update public.machines set pos_lat=47.231, pos_lng=null where id='$PM';")
expect "Standort: nur Breitengrad ohne Längengrad wird abgelehnt" "Breiten- und Längengrad" "$out"
out=$(as_user $U3 "update public.machines set pos_lat=95, pos_lng=8.84 where id='$PM';")
expect "Standort: ungültiger Breitengrad wird abgelehnt" "ERROR" "$out"
out=$(as_user $U2 "update public.machines set pos_lat=47.2301, pos_lng=8.8401 where id='$PM' returning id;")
expect_not "Standort: nicht freigegebene Person kann ihn nicht setzen" "$PM" "$out"
out=$(as_anon "update public.machines set pos_lat=47.2301, pos_lng=8.8401 where id='$PM';")
expect "Standort: ohne Anmeldung kein Zugriff" "permission denied" "$out"
as_user $U3 "update public.machines set pos_lat=null, pos_lng=null where id='$PM';" >/dev/null
expect_eq "Standort: löschen = wieder automatisch angeordnet (Name und Zeit weg)" "leer|leer||false" "$(pcol)"
as_user $U3 "update public.machines set pos_lat=47.2302, pos_lng=8.8402 where id='$PM';" >/dev/null
as_user $U3 "update public.machines set site_id='$PS2' where id='$PM';" >/dev/null
expect_eq "Standort: Wechsel auf eine andere Baustelle löscht ihn" "leer|leer||false" "$(pcol)"
as_user $U3 "update public.machines set pos_lat=47.2502, pos_lng=8.8602 where id='$PM';" >/dev/null
as_user $U3 "update public.machines set site_id=null, status='off', reason='' where id='$PM';" >/dev/null
expect_eq "Standort: Werkhof löscht ihn" "leer|leer||false" "$(pcol)"
out=$(as_user $U3 "update public.machines set pos_lat=47.2502, pos_lng=8.8602 where id='$PM' returning coalesce(pos_lat::text,'leer');")
expect "Standort: im Werkhof gibt es keinen Standort" "leer" "$out"
out=$(as_user $U3 "insert into public.machines(name,sparte,status,site_id,pos_lat,pos_lng) values ('Gleich platziert','tief','running','$PS1',47.2303,8.8403) returning pos_name;")
expect "Standort: neue Maschine mit Standort bekommt den Namen der Person" "ma" "$out"
as_user $U1 "delete from public.sites where id='$PS1';" >/dev/null
expect_eq "Standort: Baustelle gelöscht -> Maschine im Werkhof ohne Standort" "leer" "$($P -c "select coalesce(pos_lat::text,'leer') from public.machines where name='Gleich platziert'")"

# ---------------------------------------------------------------- Update einer bestehenden (alten) Datenbank
echo
echo "=== Update einer alten Datenbank (mit Prozent-Spalten) ==="
setup_db t_alt
PA="psql -h $D -p 5544 -U postgres -d t_alt -At -X -q"
$PA -v ON_ERROR_STOP=1 -f "$ROOT/tests/schema_alt.sql" >/dev/null 2>&1
$PA -v ON_ERROR_STOP=1 -f "$ROOT/tests/beispieldaten_alt.sql" >/dev/null 2>&1
expect "Alte Datenbank: 5 Baustellen und 13 Maschinen vorhanden" "5 Baustellen, 13 Maschinen" "$($PA -c "select (select count(*) from sites)||' Baustellen, '||(select count(*) from machines)||' Maschinen'")"
expect_eq "Alte Datenbank hat noch keine Tabelle needs" "t" "$($PA -c "select to_regclass('public.needs') is null")"
out=$($PA -v ON_ERROR_STOP=1 -f "$ROOT/supabase/schema.sql" 2>&1 | grep -i "error" || true)
expect_not "Update: neues schema.sql läuft ohne Fehler über die alte Datenbank" "ERROR" "$out"
expect_eq "Update: Tabelle needs ist da" "t" "$($PA -c "select to_regclass('public.needs') is not null")"
expect_eq "Update: Tabelle drawings ist da (mit Spalten seite, richtung, zustand, notiz, breite, querschnitt)" "true 6" "$($PA -c "select (to_regclass('public.drawings') is not null)::text||' '||(select count(*) from information_schema.columns where table_name='drawings' and column_name in ('seite','richtung','zustand','notiz','breite','querschnitt'))")"
expect_eq "Update: Tabelle materials ist da" "t" "$($PA -c "select to_regclass('public.materials') is not null")"
expect_eq "Update: Tabelle downtimes ist da, offene Einträge stimmen mit den gestörten Maschinen überein" "t" "$($PA -c "select (select count(*) from public.downtimes where ended_at is null) = (select count(*) from public.machines where status in ('waiting','broken'))")"
expect_eq "Update: Spalten für den Absender sind an machines ergänzt" "3" "$($PA -c "select count(*) from information_schema.columns where table_schema='public' and table_name='machines' and column_name in ('reported_by','reported_name','reported_at')")"
expect_eq "Update: Spalte weitere_sparten ist an sites ergänzt, alte Baustellen haben keine weiteren Sparten" "1 true" "$($PA -c "select (select count(*) from information_schema.columns where table_schema='public' and table_name='sites' and column_name='weitere_sparten')||' '||(select bool_and(weitere_sparten = '{}') from public.sites)")"
expect_eq "Update: Wartungs-Spalten sind an machines ergänzt, alte Maschinen haben 0 Stunden und kein Intervall" "4 true" "$($PA -c "select (select count(*) from information_schema.columns where table_schema='public' and table_name='machines' and column_name in ('stunden','service_stunden','service_intervall','service_termin'))||' '||(select bool_and(stunden=0 and service_intervall is null and service_termin is null) from public.machines)")"
expect_eq "Update: Spalte foto_pfad und Speicher meldungsfotos sind da" "1 1" "$($PA -c "select (select count(*) from information_schema.columns where table_schema='public' and table_name='machines' and column_name='foto_pfad')||' '||(select count(*) from storage.buckets where id='meldungsfotos')")"
expect_eq "Update: alte Daten sind unverändert" "5 Baustellen, 13 Maschinen" "$($PA -c "select (select count(*) from sites)||' Baustellen, '||(select count(*) from machines)||' Maschinen'")"
out=$($PA -c "insert into public.sites(name,sparte,lat,lng) values ('Ohne Prozent','tief',47.2,8.8) returning name;" 2>&1)
expect "Update: Baustelle ohne Material-Spalten anlegen geht weiter" "Ohne Prozent" "$out"
out=$($PA -c "insert into public.machines(name,sparte,status) values ('Ohne Tank','tief','off') returning name;" 2>&1)
expect "Update: Maschine ohne Tank-Spalte anlegen geht weiter" "Ohne Tank" "$out"
out=$($PA -v ON_ERROR_STOP=1 -f "$ROOT/supabase/schema.sql" 2>&1 | grep -i "error" || true)
expect_not "Update: nochmals ausführen ist harmlos" "ERROR" "$out"
# Optionales Aufräumen aus SUPABASE-ANLEITUNG.md (alte, nicht mehr genutzte Spalten entfernen)
out=$($PA -v ON_ERROR_STOP=1 -c "alter table public.sites drop column if exists material_name, drop column if exists material_level; alter table public.machines drop column if exists tank;" 2>&1 | grep -i "error" || true)
expect_not "Aufräumen: alte Spalten lassen sich wie in der Anleitung entfernen" "ERROR" "$out"
expect_eq "Aufräumen: die alten Spalten sind weg" "0" "$($PA -c "select count(*) from information_schema.columns where table_schema='public' and column_name in ('material_name','material_level','tank')")"
out=$($PA -c "insert into public.machines(name,sparte,status) values ('Nach dem Aufräumen','tief','off') returning name;" 2>&1)
expect "Aufräumen: Maschine anlegen geht danach weiter" "Nach dem Aufräumen" "$out"
out=$($PA -v ON_ERROR_STOP=1 -f "$ROOT/supabase/schema.sql" 2>&1 | grep -i "error" || true)
expect_not "Aufräumen: schema.sql läuft danach weiterhin ohne Fehler" "ERROR" "$out"

echo
echo "=== Datenbank ohne Supabase Storage ==="
setup_db t_ns ohne-storage
PN="psql -h $D -p 5544 -U postgres -d t_ns -At -X -q"
out=$($PN -v ON_ERROR_STOP=1 -f "$ROOT/supabase/schema.sql" 2>&1 || true)
expect_not "Ohne Storage: schema.sql läuft ohne Fehler durch" "ERROR" "$out"
expect "Ohne Storage: ein Hinweis sagt, dass Fotos ihn brauchen" "Supabase Storage ist hier nicht vorhanden" "$out"
expect_eq "Ohne Storage: Spalte foto_pfad ist trotzdem da, alles andere läuft" "1" "$($PN -c "select count(*) from information_schema.columns where table_schema='public' and table_name='machines' and column_name='foto_pfad'")"

echo
if [ "$FAILS" -eq 0 ]; then echo "Bedarf- und Update-Tests: alle bestanden"; else echo "Bedarf- und Update-Tests: $FAILS FEHLER"; exit 1; fi
