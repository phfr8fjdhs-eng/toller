---
name: neue-maschine
description: Anleitung, um eine neue Maschine ins Baustellen-Dashboard einzubauen. Verwenden, wenn der Nutzer eine Maschine hinzufügen will.
---

# Neue Maschine einbauen

Im Live-Modus legen Mitarbeiter Maschinen selbst in der Seite an (Knopf "+ Maschine"). Dafür ist kein Code nötig.

## Nur wenn der Nutzer Code ändern will

**Neue Maschinenart (Vorschlagsliste):**
1. Öffne `public/js/basis.js` und suche `TYPEN`.
2. Füge die Art als Text hinzu, zum Beispiel `"Kehrmaschine"`.
3. Damit die Maschine in der Szene und in 3D nicht nur als allgemeine Maschine erscheint: in `machKind` die Art erkennen, in `machShape` die Silhouette (SVG) ergänzen (beides `public/js/oberflaeche.js`) und in `MODELS3` (`public/js/drei.js`) das 3D-Modell der 3D-Ansicht, dazu `FOOT` und `TOPH` (Grösse für Ring und Schild) und bei Bedarf `MACH_SCALE`. Für die Karte (`public/js/karte.js`): die Art in `MACH_KINDS` eintragen (sonst fehlt das Bild) und in `MACH3D` das Modell aus Blöcken in Metern (neutrale Farben aus `M3`, nie Statusfarben; der Abstand der Schrift ergibt sich daraus über `machLift`). Ohne diese Schritte wird die allgemeine Form `allg` gezeichnet.

**Neues Material in der Auswahl bei "Material fehlt":** `public/materialien.js`, in die passende Kategorie als Text eintragen (jeder Name nur einmal, höchstens 60 Zeichen). Mitarbeiter können eigene Einträge in der Seite ergänzen, dafür ist kein Code nötig.

**Demo-Daten:**
1. Suche in `public/js/datenbank.js` die Funktion `loadDemo` und die Hilfsfunktion `M(...)`.
2. Füge eine Zeile hinzu: `M(id, name, typ, sparte, site, status)`. Es gibt keinen Tank-Wert mehr, nur die Meldung "Diesel fehlt".
   - `sparte`: `"garten"`, `"strasse"` oder `"tief"`
   - `site`: Id einer Demo-Baustelle oder `null` (Werkhof)
   - `status`: `"running"` auf einer Baustelle, sonst `"off"`

**Neues Feld an Maschinen (zum Beispiel Kennzeichen):**
1. `supabase/schema.sql`: Spalte bei `machines` ergänzen (mit `alter table ... add column if not exists`, damit bestehende Datenbanken funktionieren).
2. `public/js/datenbank.js`: `mapMachine`, `dbMachine`, `createMachine`; `public/js/oberflaeche.js`: das Formular `modalMachine` anpassen.
3. Zugriffsregeln prüfen und `tests/db_test.sh` sowie `tests/app_test.py` ergänzen.

Danach Tests laufen lassen, im Browser prüfen und mit einem Commit auf Deutsch speichern, zum Beispiel "Kennzeichen bei Maschinen ergänzt".
Status-Farben aus `CLAUDE.md` nicht ändern.
