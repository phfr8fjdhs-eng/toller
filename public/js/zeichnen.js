/* Baustellen-Dashboard: Zeichnungen. Arten, Daten, Längen und Flächen, Liste "Auf der Karte" und Fenster zum Bearbeiten.
   Wird auch im Modus Leicht gebraucht. Das Zeichnen auf der Karte selbst steht in karte-zeichnen.js (nur Modus 3D). */
/* =============================================================== Zeichnungen auf der Karte
   Strassen, Leitungen, Hecken (Linien), Bäume (Punkte), Flächen. Nur eine Skizze zur Übersicht, keine Vermessung.
   Farben sind nie Statusfarben, jede Linie trägt ihren Namen als Schrift. Längen und Flächen werden aus der Zeichnung
   berechnet und als "ca." angezeigt. Löschen dürfen der Zeichner und Admins (Regeln in der Datenbank). */
const DRAW_KINDS = {
  strasse: { t:"Strasse / Weg", g:"line", color:"#59636e", rast:true },     // rastet auf die Strassen der Karte ein, wo es eine gibt
  erneuern:{ t:"Strasse erneuern", g:"line", color:"#d93a3a", snap:true },     // rot-weiss gestreift wie ein Absperrband, folgt der echten Strasse
  wasser:  { t:"Wasserleitung", g:"line", color:"#3b82f6", leitung:true },
  abwasser:{ t:"Abwasser", g:"line", color:"#9a6a48", leitung:true },
  gas:     { t:"Gasleitung", g:"line", color:"#a78bfa", leitung:true },
  strom:   { t:"Stromleitung", g:"line", color:"#ec4899", leitung:true },
  kabel:   { t:"Kabel / Telekom", g:"line", color:"#22d3ee", leitung:true },
  fernwaerme:{ t:"Fernwärme", g:"line", color:"#c0622f", leitung:true },
  drainage:{ t:"Drainage", g:"line", color:"#6d9eb0", leitung:true },
  meteor:  { t:"Meteorwasser", g:"line", color:"#5b6fd6", leitung:true },
  schutzrohr:{ t:"Schutzrohr", g:"line", color:"#c8b28a", leitung:true },
  hecke:   { t:"Hecke", g:"line", color:"#7d8f45" },
  // Gartenbau: Mauer, Zaun, Treppe, Gartenweg (Linien), Bewässerung (Leitung), Teich, Beet, Böschung (Flächen)
  mauer:   { t:"Mauer", g:"line", color:"#b5aea2" },
  zaun:    { t:"Zaun", g:"line", color:"#8a6f4e" },
  treppe:  { t:"Treppe", g:"line", color:"#c9c2b6", hint:"Von unten nach oben zeichnen." },
  gartenweg:{ t:"Gartenweg", g:"line", color:"#c8b99a" },
  bewaesserung:{ t:"Bewässerung", g:"line", color:"#7fb2d9", leitung:true },
  // Strassenausstattung: Fussgängerstreifen quer über die Fahrbahn zeichnen (weiss, nie gelb: Gelb ist die Statusfarbe "wartet")
  fussgaenger:{ t:"Fussgängerstreifen", g:"line", color:"#f4f4f2", hint:"Quer über die Fahrbahn zeichnen, von einem Rand zum anderen." },
  randstein:{ t:"Randstein", g:"line", color:"#d8d4cc" },
  leitplanke:{ t:"Leitplanke", g:"line", color:"#9aa5b1" },
  baum:    { t:"Baum", g:"point", color:"#7d8f45" },
  pfosten: { t:"Pfosten", g:"point", color:"#e9ecef" },
  schacht: { t:"Schacht", g:"point", color:"#8a96a3", leitung:true },
  bereich: { t:"Baustellenbereich", g:"area" },
  rasen:   { t:"Rasen / Pflanzfläche", g:"area", color:"#8aa05a" },
  belag:   { t:"Belag", g:"area", color:"#a7b1bc" },
  beet:    { t:"Beet", g:"area", color:"#8b6a4a" },
  teich:   { t:"Teich", g:"area", color:"#4f86b5" },
  boeschung:{ t:"Böschung", g:"area", color:"#a39361" },
  tempo30: { t:"Tempo-30-Zone", g:"area", color:"#5b7d9a" }
};
const DRAW_ORDER = ["erneuern","strasse","fussgaenger","randstein","leitplanke","wasser","abwasser","meteor","drainage","gas","fernwaerme","strom","kabel","schutzrohr","bewaesserung",
  "hecke","mauer","zaun","treppe","gartenweg","baum","pfosten","schacht","bereich","rasen","beet","teich","boeschung","belag","tempo30"];
const LEITUNG_HINWEIS = "Gezeichnete Leitungen sind eine Skizze und ersetzen keinen Werkleitungsplan. Vor dem Graben Pläne einholen.";
const mapDrawing = r => ({ id:r.id, site:r.site_id, kind:r.kind, geom:r.geom, label:r.label || "", seite:r.seite || "beide",
  richtung:r.richtung || "beide", zustand:r.zustand || "", notiz:r.notiz || "", by:r.author || "", createdBy:r.created_by, at:r.created_at,
  breite:numOrNull(r.breite), querschnitt:cleanQuerschnitt(r.querschnitt),
  tiefe:numOrNull(r.tiefe), durchmesser:numOrNull(r.durchmesser), material:r.material || "", werk:r.werk || "",
  hoehe:numOrNull(r.hoehe), krone:numOrNull(r.krone) });
let seiteOk = true;    // false, wenn die Spalte drawings.seite noch fehlt (schema.sql erneut ausführen)
let attrOk = true;     // false, wenn richtung/zustand/notiz und das Bearbeiten noch fehlen (schema.sql erneut ausführen)
let breiteOk = true;   // false, wenn breite/querschnitt noch fehlen (schema.sql erneut ausführen)
let leitOk = true;     // false, wenn tiefe/durchmesser/material/werk noch fehlen (schema.sql erneut ausführen)
let gartenOk = true;   // false, wenn hoehe/krone noch fehlen (schema.sql erneut ausführen)
const numOrNull = v => v == null || v === "" || !isFinite(Number(v)) ? null : Number(v);

/* Strassen: Breite der Fahrbahn (Meter) und Querschnitt. Der Querschnitt nennt je Seite (links/rechts in Zeichnungsrichtung)
   die Teile vom Rand der Fahrbahn nach aussen, z. B. rechts: Velostreifen 1.5 m, Grünstreifen 1 m, Trottoir 2 m.
   Ohne Angabe ist die Fahrbahn 6 m breit. Nur eine Skizze, keine Vermessung. */
const ROAD_W = 6;
const hasBreite = kind => kind === "strasse" || kind === "erneuern";
const QS_TYPES = { trottoir:{ t:"Trottoir", b:2 }, velo:{ t:"Velostreifen", b:1.5 }, gruen:{ t:"Grünstreifen", b:1.5 } };
const QS_MAX = 6;                       // höchstens 6 Teile je Seite
function cleanQuerschnitt(q){
  if(!q || typeof q !== "object") return null;
  const side = a => (Array.isArray(a) ? a : []).filter(x => x && QS_TYPES[x.t] && isFinite(Number(x.b)) && Number(x.b) >= 0.2 && Number(x.b) <= 15)
    .slice(0, QS_MAX).map(x => ({ t:x.t, b:Math.round(Number(x.b) * 10) / 10 }));
  const o = { links:side(q.links), rechts:side(q.rechts) };
  return o.links.length || o.rechts.length ? o : null;
}
const roadWidth = d => d && d.breite >= 1 ? d.breite : ROAD_W;
const fmtM = v => String(Math.round(v * 10) / 10).replace(".", ",") + " m";
// Querschnitt als Text, so wie man in Zeichnungsrichtung blickt: von links aussen über die Fahrbahn nach rechts aussen
function querschnittText(d){
  const q = d.querschnitt || { links:[], rechts:[] };
  const parts = q.links.slice().reverse().concat([{ t:"fahrbahn", b:roadWidth(d) }]).concat(q.rechts);
  const total = parts.reduce((a, x) => a + x.b, 0);
  return parts.map(x => (x.t === "fahrbahn" ? "Fahrbahn" : QS_TYPES[x.t].t) + " " + fmtM(x.b)).join(" | ") + (parts.length > 1 ? " · gesamt " + fmtM(total) : "");
}
/* Leitungen und Schächte: Tiefe ab Terrain (m), Durchmesser (mm), Material und Werk (Eigentümer). Von Hand eingetragen oder
   importiert, keine Messung. Gezeichnete Leitungen ersetzen nie einen Werkleitungsplan. */
const isLeitung = kind => !!(DRAW_KINDS[kind] && DRAW_KINDS[kind].leitung);
const LEIT_MAT = ["PE", "PVC", "PP", "Guss", "Stahl", "Beton", "Steinzeug", "GFK", "Kupfer", "Faserzement"];
function cleanLeit(o){
  const t = numOrNull(o.tiefe), dm = numOrNull(o.durchmesser);
  return { tiefe:t != null && t >= 0 && t <= 30 ? Math.round(t * 100) / 100 : null, durchmesser:dm != null && dm >= 10 && dm <= 5000 ? Math.round(dm) : null,
           material:trimText(o.material, 40), werk:trimText(o.werk, 60) };
}
const hasLeit = d => d.tiefe != null || d.durchmesser != null || !!d.material || !!d.werk;
const fmtTiefe = t => String(t).replace(".", ",") + " m tief";
const leitExtra = d => isLeitung(d.kind) ? (d.durchmesser != null ? " · Ø " + d.durchmesser + " mm" : "") + (d.tiefe != null ? " · " + fmtTiefe(d.tiefe) : "") : "";
const leitText = d => [d.material ? "Material: " + d.material : "", d.werk ? "Werk: " + d.werk : ""].filter(Boolean).join(" · ");
/* Höhe (m): Baum, Mauer, Zaun (Höhe), Treppe (Höhenunterschied), Flächen (+ Aufschüttung, − Aushub). Krone (m): nur Baum.
   Von Hand eingetragen, keine Vermessung. Ohne Angabe: Baum 8 m hoch mit 5 m Krone, Mauer 1 m, Zaun 1.2 m, Treppe 1 m (Symbol). */
const HOEHE_KINDS = { baum:"baum", mauer:"pos", zaun:"pos", treppe:"pos", rasen:"area", belag:"area", beet:"area", teich:"area", boeschung:"area" };
const hasHoehe = kind => !!HOEHE_KINDS[kind];
function cleanGarten(kind, o){
  const t = HOEHE_KINDS[kind]; let h = numOrNull(o.hoehe), k = numOrNull(o.krone);
  if(!t) return { hoehe:null, krone:null };
  if(h != null && (t === "area" ? (h === 0 || h < -30 || h > 30) : (h <= 0 || h > 60))) h = null;
  if(t !== "baum" || k == null || k < 0.5 || k > 40) k = null;
  return { hoehe:h == null ? null : Math.round(h * 100) / 100, krone:k == null ? null : Math.round(k * 10) / 10 };
}
const fmtNum = v => String(Math.round(v * 100) / 100).replace(".", ",");
function gartenExtra(d){
  const t = HOEHE_KINDS[d.kind]; if(!t) return "";
  if(t === "area") return d.hoehe > 0 ? " · Aufschüttung " + fmtNum(d.hoehe) + " m" : d.hoehe < 0 ? " · Aushub " + fmtNum(-d.hoehe) + " m" : "";
  return (d.hoehe != null ? " · " + fmtNum(d.hoehe) + (d.kind === "treppe" ? " m Höhenunterschied" : " m hoch") : "") + (d.krone != null ? " · Krone " + fmtNum(d.krone) + " m" : "");
}
const UPDATE_HINWEIS = "Das braucht ein Datenbank-Update: schema.sql im Supabase SQL Editor noch einmal ausführen.";
// Zustand einer Zeichnung (frei wählbar, später änderbar) und Fahrtrichtung einer gezeichneten Strasse
const ZUSTAND = { "":"keine Angabe", neu:"neu", bestand:"bestehend", erneuern:"wird erneuert", rueckbau:"Rückbau" };
const hasDir = kind => kind === "strasse" || kind === "erneuern";
function dirNames(pts){ const n = sideNames(pts); return { hin:n.rechts.replace("Fahrtrichtung", "Einbahn Richtung"), her:n.links.replace("Fahrtrichtung", "Einbahn Richtung") }; }
const dirOf = d => hasDir(d.kind) && (d.richtung === "hin" || d.richtung === "her") && d.geom && d.geom.type === "LineString" ? dirNames(d.geom.coordinates)[d.richtung] : "";
// Zusatz hinter der Art: "neu · nur Fahrtrichtung Osten · Einbahn Richtung Osten · DN 150"
const drawingExtra = d => (d.zustand && ZUSTAND[d.zustand] ? " · " + ZUSTAND[d.zustand] : "") + (sideOf(d) ? " · nur " + sideOf(d) : "") + (dirOf(d) ? " · " + dirOf(d) : "") + leitExtra(d) + gartenExtra(d) + (d.label ? " · " + d.label : "");

/* Welche Fahrtrichtung ist "links" bzw. "rechts" einer Linie (von Anfang zu Ende)? Rechtsverkehr: auf der rechten Seite
   fährt man in Zeichnungsrichtung, auf der linken entgegen. Für "nur Fahrtrichtung Osten" usw. */
function sideNames(pts){
  const a = pts[0], b = pts[pts.length - 1] || a;
  const kx = 111320 * Math.cos(a[1] * Math.PI / 180), ky = 110574;
  let dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky;
  if(Math.hypot(dx, dy) < 1 && pts[1]){ dx = (pts[1][0] - a[0]) * kx; dy = (pts[1][1] - a[1]) * ky; }
  const name = (x, y) => "Fahrtrichtung " + (Math.abs(x) > Math.abs(y) ? (x > 0 ? "Osten" : "Westen") : (y > 0 ? "Norden" : "Süden"));
  return { links:name(-dx, -dy), rechts:name(dx, dy) };
}
const sideOf = d => (d.seite && d.seite !== "beide" && d.geom && d.geom.type === "LineString") ? sideNames(d.geom.coordinates)[d.seite] : "";
function upsertDrawing(d){ const i = drawings.findIndex(x => x.id === d.id); if(i >= 0) drawings[i] = d; else drawings.push(d); }
const canDeleteDrawing = d => isAdmin() || (LIVE && me && d.createdBy === me.id);

// Länge (Meter) entlang der Punkte, Fläche (m²) über eine örtliche Projektion. Genau genug für eine Skizze.
function geoLen(pts){
  let m = 0;
  for(let i = 1; i < pts.length; i++){
    const [a, b] = [pts[i-1], pts[i]], r = Math.PI / 180;
    const dLat = (b[1] - a[1]) * r, dLng = (b[0] - a[0]) * r;
    const h = Math.sin(dLat/2) ** 2 + Math.cos(a[1]*r) * Math.cos(b[1]*r) * Math.sin(dLng/2) ** 2;
    m += 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  return m;
}
function geoArea(ring){
  if(ring.length < 4) return 0;
  const lat0 = ring[0][1] * Math.PI / 180, kx = 111320 * Math.cos(lat0), ky = 110574;
  let a = 0;
  for(let i = 1; i < ring.length; i++){
    const x1 = (ring[i-1][0] - ring[0][0]) * kx, y1 = (ring[i-1][1] - ring[0][1]) * ky;
    const x2 = (ring[i][0] - ring[0][0]) * kx, y2 = (ring[i][1] - ring[0][1]) * ky;
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}
function drawingMeasure(d){
  const g = d.geom || {};
  if(g.type === "LineString"){ const m = geoLen(g.coordinates || []); return "ca. " + (m < 100 ? Math.round(m) : Math.round(m / 5) * 5) + " m"; }
  if(g.type === "Polygon"){ const a = geoArea((g.coordinates || [])[0] || []); return "ca. " + (a < 1000 ? Math.round(a) : Math.round(a / 10) * 10) + " m²"; }
  return "";
}
const drawingTitle = d => (DRAW_KINDS[d.kind] ? DRAW_KINDS[d.kind].t : d.kind) + drawingExtra(d);

const trimText = (v, n) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
async function addDrawings(s, kind, geoms, label, seite, extra){
  label = trimText(label, 60);
  seite = seite === "links" || seite === "rechts" ? seite : "beide";
  extra = extra || {};
  const richtung = hasDir(kind) && (extra.richtung === "hin" || extra.richtung === "her") ? extra.richtung : "beide";
  const zustand = ZUSTAND[extra.zustand] && extra.zustand ? extra.zustand : "", notiz = trimText(extra.notiz, 200);
  const more = richtung !== "beide" || zustand || notiz;
  const br = hasBreite(kind) ? numOrNull(extra.breite) : null, breite = br != null && br >= 1 && br <= 40 ? Math.round(br * 10) / 10 : null;
  const leit = isLeitung(kind) ? cleanLeit(extra) : cleanLeit({}), withLeit = hasLeit(leit);
  const gart = cleanGarten(kind, extra), withGarten = gart.hoehe != null || gart.krone != null;
  if(!geoms.length) return false;
  if(!LIVE){
    geoms.forEach(g => drawings.push(Object.assign({ id:"zn" + (++localId), site:s.id, kind, geom:g, label, seite, richtung, zustand, notiz, breite, querschnitt:null, by:"Demo", createdBy:"demo", at:new Date().toISOString() }, leit, gart)));
  }else{
    if(withLeit && !leitOk){ toast("Tiefe, Durchmesser, Material und Werk: " + UPDATE_HINWEIS, true); return false; }
    if(withGarten && !gartenOk){ toast("Höhe und Krone: " + UPDATE_HINWEIS, true); return false; }
    if(!drawingsOk){ toast("Nicht gespeichert: Datenbank-Update nötig (schema.sql erneut ausführen).", true); return false; }
    if(seite !== "beide" && !seiteOk){ toast("Nur eine Strassenseite braucht ein Datenbank-Update (schema.sql erneut ausführen).", true); return false; }
    if(more && !attrOk){ toast("Zustand, Fahrtrichtung und Notiz: " + UPDATE_HINWEIS, true); return false; }
    if(breite != null && !breiteOk){ toast("Breite der Strasse: " + UPDATE_HINWEIS, true); return false; }
    const r = await sb.from("drawings").insert(geoms.map(g => {
      const row = { site_id:s.id, kind, geom:g, label };
      if(seite !== "beide") row.seite = seite;
      if(more){ row.richtung = richtung; row.zustand = zustand; row.notiz = notiz; }
      if(breite != null) row.breite = breite;
      if(withLeit) Object.assign(row, leit);
      if(withGarten) Object.assign(row, gart);
      return row; })).select();
    if(r.error){ toast("Zeichnung konnte nicht gespeichert werden: " + r.error.message, true); return false; }
    r.data.forEach(row => upsertDrawing(mapDrawing(row)));
  }
  const k = DRAW_KINDS[kind].t + drawingExtra({ kind, geom:geoms[0], seite, richtung, zustand, label:"" }).replace(/ · /g, ", ").replace(/^, /, " ");
  addLog((extra.verb || "Gezeichnet") + ": " + (geoms.length > 1 ? geoms.length + " × " : "") + k + (label ? " " + label : "") + " (" + s.name + ")");
  render();
  return true;
}
/* Zeichnung ändern (Art, Bezeichnung, Zustand, Fahrtrichtung, Seite, Notiz oder Verlauf). Erlaubt für den Zeichner und Admins,
   die Datenbank prüft das (Regel drawings_update). patch nutzt die Spaltennamen der Datenbank. */
async function updateDrawingRow(d, patch){
  const s = findSite(d.site);
  if(patch.label != null) patch.label = trimText(patch.label, 60);
  if(patch.notiz != null) patch.notiz = trimText(patch.notiz, 200);
  if(patch.kind && !hasBreite(patch.kind)){ patch.breite = null; patch.querschnitt = null; }      // Breite und Querschnitt gibt es nur bei Strassen
  if("querschnitt" in patch) patch.querschnitt = cleanQuerschnitt(patch.querschnitt);
  const leitKeys = ["tiefe", "durchmesser", "material", "werk"].some(x => x in patch);
  if(!isLeitung(patch.kind || d.kind)){ if(patch.kind || leitKeys) Object.assign(patch, cleanLeit({})); }      // Tiefe usw. gibt es nur bei Leitungen und Schächten
  else if(leitKeys) Object.assign(patch, cleanLeit(Object.assign({}, d, patch)));
  if(patch.kind || "hoehe" in patch || "krone" in patch) Object.assign(patch, cleanGarten(patch.kind || d.kind, Object.assign({ hoehe:d.hoehe, krone:d.krone }, patch)));   // nur, wo es zur Art passt
  if(LIVE){
    if(!attrOk){ toast("Bearbeiten: " + UPDATE_HINWEIS, true); return false; }
    if(!breiteOk){
      if(patch.breite != null || patch.querschnitt){ toast("Breite und Querschnitt: " + UPDATE_HINWEIS, true); return false; }
      delete patch.breite; delete patch.querschnitt;
    }
    if(!leitOk){
      if(hasLeit(cleanLeit(patch))){ toast("Tiefe, Durchmesser, Material und Werk: " + UPDATE_HINWEIS, true); return false; }
      ["tiefe", "durchmesser", "material", "werk"].forEach(x => { delete patch[x]; });
    }
    if(!gartenOk){
      if(patch.hoehe != null || patch.krone != null){ toast("Höhe und Krone: " + UPDATE_HINWEIS, true); return false; }
      delete patch.hoehe; delete patch.krone;
    }
    const r = await sb.from("drawings").update(patch).eq("id", d.id).select();
    if(r.error){ toast("Ändern fehlgeschlagen: " + r.error.message, true); return false; }
    if(!r.data || !r.data.length){ toast("Ändern nicht erlaubt: nur wer gezeichnet hat oder ein Admin.", true); return false; }
    upsertDrawing(mapDrawing(r.data[0]));
  }else{
    Object.assign(d, patch);
  }
  const now = drawings.find(x => x.id === d.id) || d;
  addLog("Zeichnung geändert: " + drawingTitle(now) + (s ? " (" + s.name + ")" : ""));
  render();
  return true;
}
// Felder für Leitungen und Schächte (Tiefe, Durchmesser, Material, Werk), pre = Anfang der ids ("draw" oder "ed")
function leitFields(box, pre, d){
  d = d || {};
  const t = input("number", d.tiefe != null ? String(d.tiefe) : "", pre + "Tiefe"); t.min = "0"; t.max = "30"; t.step = "0.05"; t.placeholder = "z. B. 1.2";
  box.appendChild(field("Tiefe in m (ab Terrain bis Mitte Rohr, beim Schacht bis zur Sohle)", t));
  const dm = input("number", d.durchmesser != null ? String(d.durchmesser) : "", pre + "Durchmesser"); dm.min = "10"; dm.max = "5000"; dm.step = "1"; dm.placeholder = "z. B. 150";
  box.appendChild(field("Durchmesser in mm", dm));
  const ma = input("text", d.material || "", pre + "Material"); ma.maxLength = 40; ma.placeholder = "z. B. PE, Guss, Beton"; ma.setAttribute("list", pre + "MatList");
  box.appendChild(field("Material", ma)); box.appendChild(datalist(pre + "MatList", LEIT_MAT));
  const wk = input("text", d.werk || "", pre + "Werk"); wk.maxLength = 60; wk.placeholder = "z. B. Wasserversorgung, EW, Swisscom";
  box.appendChild(field("Werk (Eigentümer der Leitung)", wk));
  return { tiefe:t, durchmesser:dm, material:ma, werk:wk,
    // Werte prüfen: leer ist erlaubt, sonst im gültigen Bereich (sonst Hinweis und null)
    read(){
      const tv = numOrNull(t.value), dv = numOrNull(dm.value);
      if(t.value !== "" && (tv == null || tv < 0 || tv > 30)){ toast("Tiefe: zwischen 0 und 30 m.", true); return null; }
      if(dm.value !== "" && (dv == null || dv < 10 || dv > 5000)){ toast("Durchmesser: zwischen 10 und 5000 mm.", true); return null; }
      return cleanLeit({ tiefe:tv, durchmesser:dv, material:ma.value, werk:wk.value });
    } };
}
// Felder Höhe und Krone (Bäume, Mauern, Zäune, Treppen, Flächen). show(kind) passt Beschriftung und Sichtbarkeit an.
function gartenFields(box, pre, d){
  d = d || {};
  const h = input("number", d.hoehe != null ? String(d.hoehe) : "", pre + "Hoehe"); h.step = "0.1"; h.min = "-30"; h.max = "60";
  const hf = field("Höhe in m", h); box.appendChild(hf);
  const k = input("number", d.krone != null ? String(d.krone) : "", pre + "Krone"); k.step = "0.5"; k.min = "0.5"; k.max = "40"; k.placeholder = "z. B. 6";
  const kf = field("Kronendurchmesser in m (nur Bäume)", k); box.appendChild(kf);
  const lab = hf.querySelector("label") || hf.firstChild;
  return { hoehe:h, krone:k,
    show(kind){
      const t = HOEHE_KINDS[kind];
      hf.hidden = !t; kf.hidden = t !== "baum";
      if(lab) lab.textContent = t === "area" ? "Höhe in m: plus = Aufschüttung, minus = Aushub (z. B. -1.5)" : kind === "treppe" ? "Höhenunterschied in m (unten bis oben)" : "Höhe in m";
      h.placeholder = t === "area" ? "z. B. 0.5 oder -1.5" : t === "baum" ? "z. B. 12" : "z. B. 1.2";
    },
    read(kind){
      const t = HOEHE_KINDS[kind], hv = numOrNull(h.value), kv = numOrNull(k.value);
      if(!t) return { hoehe:null, krone:null };
      if(h.value !== "" && (hv == null || (t === "area" ? (hv === 0 || hv < -30 || hv > 30) : (hv <= 0 || hv > 60)))){ toast(t === "area" ? "Höhe: zwischen -30 und 30 m, nicht 0." : "Höhe: grösser als 0 und höchstens 60 m.", true); return null; }
      if(t === "baum" && k.value !== "" && (kv == null || kv < 0.5 || kv > 40)){ toast("Kronendurchmesser: zwischen 0.5 und 40 m.", true); return null; }
      return cleanGarten(kind, { hoehe:hv, krone:kv });
    } };
}
// Fenster "Bearbeiten": alle Angaben einer Zeichnung, dazu der Knopf, um den Verlauf auf der Karte zu ändern
function modalEditDrawing(d){
  const k = DRAW_KINDS[d.kind] || {}, body = el("div", "form"), line = d.geom && d.geom.type === "LineString";
  const kinds = DRAW_ORDER.filter(x => DRAW_KINDS[x].g === k.g).map(x => [x, DRAW_KINDS[x].t]);
  const kindSel = select(kinds, d.kind, "edKind");
  body.appendChild(field("Art", kindSel));
  const lab = input("text", d.label || "", "edLabel"); lab.maxLength = 60; lab.placeholder = "z. B. DN 150, Linde, Zufahrt Nord";
  body.appendChild(field("Bezeichnung", lab));
  const zu = select(Object.keys(ZUSTAND).map(x => [x, x ? ZUSTAND[x].charAt(0).toUpperCase() + ZUSTAND[x].slice(1) : "Keine Angabe"]), d.zustand || "", "edZustand");
  body.appendChild(field("Zustand", zu));
  const dirWrap = el("div"), sideWrap = el("div");
  let dirSel = null, sideSel = null;
  if(line){
    const dn = dirNames(d.geom.coordinates), sn = sideNames(d.geom.coordinates);
    dirSel = select([["beide", "Beide Richtungen"], ["hin", dn.hin], ["her", dn.her]], d.richtung || "beide", "edRichtung");
    dirWrap.appendChild(field("Fahrtrichtung", dirSel));
    sideSel = select([["beide", "Ganze Strasse"], ["links", "Nur " + sn.links], ["rechts", "Nur " + sn.rechts]], d.seite || "beide", "edSeite");
    sideWrap.appendChild(field("Betroffen", sideSel));
    body.appendChild(dirWrap); body.appendChild(sideWrap);
  }
  // Breite der Fahrbahn und Querschnitt (nur Strassen)
  const qsWrap = el("div");
  const brIn = input("number", d.breite != null ? String(d.breite) : "", "edBreite"); brIn.min = "1"; brIn.max = "40"; brIn.step = "0.1"; brIn.placeholder = String(ROAD_W);
  qsWrap.appendChild(field("Breite der Fahrbahn in m (leer = " + ROAD_W + " m)", brIn));
  const qs = { links:(d.querschnitt ? d.querschnitt.links : []).map(x => Object.assign({}, x)), rechts:(d.querschnitt ? d.querschnitt.rechts : []).map(x => Object.assign({}, x)) };
  const qsBox = el("div", "qsbox"); qsBox.id = "qsBox";
  qsWrap.appendChild(el("div", "sub", "Querschnitt"));
  qsWrap.appendChild(qsBox);
  const drawQs = ()=>{
    qsBox.innerHTML = "";
    const sn = line ? sideNames(d.geom.coordinates) : { links:"links", rechts:"rechts" };
    const cur = { breite:numOrNull(brIn.value), querschnitt:cleanQuerschnitt(qs) };
    qsBox.appendChild(querschnittSvg(cur));
    qsBox.appendChild(el("div", "muted", querschnittText(cur)));
    [["links", "Links (Seite der " + sn.links + ")"], ["rechts", "Rechts (Seite der " + sn.rechts + ")"]].forEach(([side, title])=>{
      qsBox.appendChild(el("div", "muted", title + ", vom Rand der Fahrbahn nach aussen:"));
      qs[side].forEach((x, i)=>{
        const r = el("div", "qsrow");
        const t = select(Object.keys(QS_TYPES).map(k => [k, QS_TYPES[k].t]), x.t, "qs-" + side + "-t-" + i);
        t.onchange = ()=>{ x.t = t.value; drawQs(); };
        const b = input("number", String(x.b), "qs-" + side + "-b-" + i); b.min = "0.2"; b.max = "15"; b.step = "0.1";
        b.onchange = ()=>{ x.b = Number(b.value) || QS_TYPES[x.t].b; drawQs(); };
        const del = el("button", "", "Entfernen"); del.type = "button"; del.id = "qs-" + side + "-del-" + i;
        del.onclick = ()=>{ qs[side].splice(i, 1); drawQs(); };
        r.appendChild(t); r.appendChild(b); r.appendChild(el("span", "muted", "m")); r.appendChild(del);
        qsBox.appendChild(r);
      });
      if(qs[side].length < QS_MAX){
        const add = el("button", "", "+ Teil " + (side === "links" ? "links" : "rechts")); add.type = "button"; add.id = "qs-" + side + "-add";
        add.onclick = ()=>{ qs[side].push({ t:"trottoir", b:QS_TYPES.trottoir.b }); drawQs(); };
        qsBox.appendChild(add);
      }
    });
  };
  brIn.oninput = drawQs;
  drawQs();
  body.appendChild(qsWrap);
  const leitWrap = el("div"), lf = leitFields(leitWrap, "ed", d);
  body.appendChild(leitWrap);
  const gWrap = el("div"), gf = gartenFields(gWrap, "ed", d);
  body.appendChild(gWrap);
  const show = ()=>{ dirWrap.hidden = !hasDir(kindSel.value); sideWrap.hidden = kindSel.value !== "erneuern"; qsWrap.hidden = !(line && hasBreite(kindSel.value)); leitWrap.hidden = !isLeitung(kindSel.value);
    gWrap.hidden = !hasHoehe(kindSel.value); gf.show(kindSel.value); };
  kindSel.onchange = show; show();
  const note = input("text", d.notiz || "", "edNotiz"); note.maxLength = 200; note.placeholder = "z. B. Material, Durchmesser, Tiefe, Termin";
  body.appendChild(field("Notiz", note));
  if(DRAW_KINDS[d.kind] && DRAW_KINDS[d.kind].leitung) body.appendChild(el("div", "warn", LEITUNG_HINWEIS));
  if(LIVE && !attrOk) body.appendChild(el("div", "warn", "Bearbeiten: " + UPDATE_HINWEIS));
  else if(LIVE && !leitOk && isLeitung(d.kind)) body.appendChild(el("div", "warn", "Tiefe, Durchmesser, Material und Werk: " + UPDATE_HINWEIS));
  else if(LIVE && !gartenOk && hasHoehe(d.kind)) body.appendChild(el("div", "warn", "Höhe und Krone: " + UPDATE_HINWEIS));
  const row = el("div", "inforow");
  const save = el("button", "primary", "Speichern"); save.type = "button"; save.id = "edSave";
  save.onclick = async ()=>{
    save.disabled = true;
    const kind = kindSel.value;
    const patch = { kind, label:lab.value, zustand:zu.value, notiz:note.value,
      richtung:dirSel && hasDir(kind) ? dirSel.value : "beide", seite:sideSel && kind === "erneuern" ? sideSel.value : "beide" };
    if(line && hasBreite(kind)){
      const br = numOrNull(brIn.value);
      if(br != null && (br < 1 || br > 40)){ toast("Breite der Fahrbahn: zwischen 1 und 40 m.", true); save.disabled = false; return; }
      const q = cleanQuerschnitt(qs);
      if(br != null || q || d.breite != null || d.querschnitt){ patch.breite = br != null ? Math.round(br * 10) / 10 : null; patch.querschnitt = q; }
    }
    if(isLeitung(kind)){
      const lv = lf.read();
      if(!lv){ save.disabled = false; return; }
      if(hasLeit(lv) || hasLeit(d)) Object.assign(patch, lv);
    }
    if(hasHoehe(kind)){
      const gv = gf.read(kind);
      if(!gv){ save.disabled = false; return; }
      if(gv.hoehe != null || gv.krone != null || d.hoehe != null || d.krone != null) Object.assign(patch, gv);
    }
    const ok = await updateDrawingRow(d, patch);
    if(ok) closeModal(); else save.disabled = false;
  };
  row.appendChild(save);
  if(MODE === "3d" && lmap && mapReady){
    const geo = el("button", "", d.geom && d.geom.type === "Point" ? "Auf der Karte verschieben" : "Verlauf auf der Karte ändern"); geo.type = "button"; geo.id = "edGeom";
    geo.onclick = ()=>startEditGeom(d);
    row.appendChild(geo);
  }
  body.appendChild(row);
  if(MODE !== "3d") body.appendChild(el("div", "empty", "Den Verlauf ändern geht im Modus 3D auf der Karte."));
  openModal("Bearbeiten: " + (k.t || d.kind), body);
}
// Querschnitt als kleine Zeichnung: Fahrbahn dunkel, Trottoir hell und erhöht, Velostreifen mit Linie, Grünstreifen schraffiert
// (Farben nie Statusfarben). Texte nur über textContent.
function querschnittSvg(d){
  const q = d.querschnitt || { links:[], rechts:[] };
  const parts = q.links.slice().reverse().concat([{ t:"fahrbahn", b:roadWidth(d) }]).concat(q.rechts);
  const total = parts.reduce((a, x) => a + x.b, 0), W = 300, H = 74, k = (W - 10) / total;
  const svg = sv("svg", { viewBox:"0 0 " + W + " " + H, width:"100%", height:H, class:"qssvg", role:"img", "aria-label":"Querschnitt" });
  const defs = sv("defs"), pat = sv("pattern", { id:"qsHatch", width:6, height:6, patternUnits:"userSpaceOnUse", patternTransform:"rotate(45)" });
  pat.appendChild(sv("rect", { width:6, height:6, fill:"#3a4630" })); pat.appendChild(sv("rect", { width:2, height:6, fill:"#8aa05a" }));
  defs.appendChild(pat); svg.appendChild(defs);
  let x = 5;
  parts.forEach((p, i)=>{
    const w = p.b * k, raised = p.t === "trottoir" || p.t === "gruen", y = raised ? 22 : 28;
    svg.appendChild(sv("rect", { x, y, width:Math.max(1, w), height:H - 28 - y + 20, fill:p.t === "fahrbahn" ? "#3f454c" : p.t === "velo" ? "#4e4a57" : p.t === "trottoir" ? "#bdb7ad" : "url(#qsHatch)" }));
    if(p.t === "fahrbahn" && d.richtung !== "hin" && d.richtung !== "her" && roadWidth(d) >= 4.5) svg.appendChild(sv("line", { x1:x + w / 2, y1:30, x2:x + w / 2, y2:46, stroke:"#f4f4f2", "stroke-width":1.5, "stroke-dasharray":"3 3" }));
    if(p.t === "velo") svg.appendChild(sv("line", { x1:x + (i > parts.findIndex(z => z.t === "fahrbahn") ? 1 : w - 1), y1:28, x2:x + (i > parts.findIndex(z => z.t === "fahrbahn") ? 1 : w - 1), y2:46, stroke:"#f4f4f2", "stroke-width":1.5, "stroke-dasharray":"4 2" }));
    const lab = sv("text", { x:x + w / 2, y:H - 4, "text-anchor":"middle", "font-size":9, fill:"#9aa4af" });
    lab.textContent = w > 26 ? (p.t === "fahrbahn" ? "Fahrbahn" : QS_TYPES[p.t].t.replace("streifen", "")) : "";
    svg.appendChild(lab);
    const num = sv("text", { x:x + w / 2, y:14, "text-anchor":"middle", "font-size":9, fill:"#c9d1d9" });
    num.textContent = w > 16 ? String(p.b).replace(".", ",") : "";
    svg.appendChild(num);
    x += w;
  });
  return svg;
}
async function deleteDrawing(d){
  const s = findSite(d.site);
  if(LIVE){
    const r = await sb.from("drawings").delete().eq("id", d.id).select();
    if(r.error){ toast("Löschen fehlgeschlagen: " + r.error.message, true); return; }
    if(!r.data || !r.data.length){ toast("Löschen nicht erlaubt: nur wer gezeichnet hat oder ein Admin.", true); return; }
  }
  drawings = drawings.filter(x => x.id !== d.id);
  addLog("Zeichnung gelöscht: " + drawingTitle(d) + (s ? " (" + s.name + ")" : ""));
  render();
}

// Liste in der Detailansicht (auch im Modus Leicht, dort ohne Karte)
function renderDrawings(box, s){
  box.appendChild(el("div", "sub", "Auf der Karte"));
  if(LIVE && !drawingsOk){
    box.appendChild(el("div", "empty", "Zeichnen braucht ein Datenbank-Update: schema.sql im Supabase SQL Editor noch einmal ausführen."));
    return;
  }
  if(MODE === "3d" && lmap && mapReady){
    const b = el("button", "", "Zeichnen"); b.id = "drawBtn"; b.type = "button";
    b.onclick = ()=>modalDraw(s);
    box.appendChild(b);
  } else if(MODE !== "3d"){
    box.appendChild(el("div", "empty", "Zeichnen geht im Modus 3D auf der Karte."));
  }
  // Import aus GeoJSON oder DXF (Modus 3D, am Computer): das Modul wird erst beim Tipp geladen
  if(MODE === "3d"){
    const ib = el("button", "", "Importieren (GeoJSON, DXF)"); ib.id = "importBtn"; ib.type = "button";
    ib.onclick = ()=>loadScript("js/import.js").then(ok => ok && typeof modalImport === "function" ? modalImport(s) : toast("Import konnte nicht geladen werden (kein Internet?).", true));
    box.appendChild(ib);
  }
  const list = drawings.filter(d => d.site === s.id)
    .sort((a, b) => DRAW_ORDER.indexOf(a.kind) - DRAW_ORDER.indexOf(b.kind) || String(a.at).localeCompare(String(b.at)));
  if(!list.length){ box.appendChild(el("div", "empty", "Noch nichts gezeichnet.")); return; }
  if(list.some(d => DRAW_KINDS[d.kind] && DRAW_KINDS[d.kind].leitung)) box.appendChild(el("div", "warn", LEITUNG_HINWEIS));
  list.slice(0, 40).forEach(d=>{
    const r = el("div", "drow");
    const sw = el("span", "swatch" + (d.kind === "erneuern" ? " stripes" : "")); if(d.kind !== "erneuern") sw.style.background = (DRAW_KINDS[d.kind] && DRAW_KINDS[d.kind].color) || "transparent";
    if(d.kind === "bereich") sw.style.border = "2px solid var(--muted)";
    r.appendChild(sw);
    const t = el("div", "mtxt");
    t.appendChild(el("div", "", drawingTitle(d)));
    const meas = drawingMeasure(d);
    t.appendChild(el("div", "muted", (meas ? meas + " (aus der Zeichnung) · " : "") + "gezeichnet von " + (d.by || "?")));
    if(hasBreite(d.kind) && (d.breite != null || d.querschnitt)) t.appendChild(el("div", "muted", "Querschnitt: " + querschnittText(d)));
    if(isLeitung(d.kind) && leitText(d)) t.appendChild(el("div", "muted", leitText(d)));
    if(d.notiz) t.appendChild(el("div", "muted", "Notiz: " + d.notiz));
    r.appendChild(t);
    if(canDeleteDrawing(d)){
      const eb = el("button", "", "Bearbeiten"); eb.type = "button"; eb.id = "ed-" + d.id; eb.onclick = ()=>modalEditDrawing(d);
      r.appendChild(eb);
      r.appendChild(confirmBtn("Löschen", "d:" + d.id, ()=>deleteDrawing(d)));
    }
    box.appendChild(r);
  });
  if(list.length > 40) box.appendChild(el("div", "empty", "… und " + (list.length - 40) + " weitere."));
}

// Auswahl, was gezeichnet wird. Danach tippt man die Punkte auf der Karte.
function modalDraw(s){
  const body = el("div", "form");
  const lab = input("text", "", "drawLabel"); lab.maxLength = 60; lab.placeholder = "z. B. DN 150, Linde, Zufahrt Nord";
  body.appendChild(field("Bezeichnung (freiwillig)", lab));
  const zu = select(Object.keys(ZUSTAND).map(x => [x, x ? ZUSTAND[x].charAt(0).toUpperCase() + ZUSTAND[x].slice(1) : "Keine Angabe"]), "", "drawZustandSel");
  body.appendChild(field("Zustand (freiwillig, z. B. neu oder bestehend)", zu));
  const note = input("text", "", "drawNote"); note.maxLength = 200; note.placeholder = "z. B. Material, Durchmesser, Tiefe, Termin";
  body.appendChild(field("Notiz (freiwillig)", note));
  const br = input("number", "", "drawBreite"); br.min = "1"; br.max = "40"; br.step = "0.1"; br.placeholder = String(ROAD_W);
  body.appendChild(field("Breite der Fahrbahn in m (nur Strassen, freiwillig, leer = " + ROAD_W + " m)", br));
  const leitBox = el("details", "leitbox"); leitBox.id = "drawLeitBox";
  leitBox.appendChild(el("summary", "", "Leitungen und Schacht: Tiefe, Durchmesser, Material, Werk (freiwillig)"));
  const lf = leitFields(leitBox, "draw");
  body.appendChild(leitBox);
  const gBox = el("details", "leitbox"); gBox.id = "drawGartenBox";
  gBox.appendChild(el("summary", "", "Bäume, Mauern, Zäune, Treppen und Flächen: Höhe, Krone (freiwillig)"));
  const gf = gartenFields(gBox, "draw");
  gf.show("baum");
  const gHint = el("div", "muted", "Flächen: plus = Aufschüttung, minus = Aushub. Treppe: Höhenunterschied. Krone nur bei Bäumen.");
  gBox.appendChild(gHint);
  body.appendChild(gBox);
  body.appendChild(el("div", "empty", "Bei Strassen wählst du nach dem Zeichnen die Fahrtrichtung. Querschnitt (Trottoir, Velostreifen, Grünstreifen) und alles andere lässt sich später unter \"Bearbeiten\" ändern."));
  const groups = [["Auf der echten Strasse (Linie folgt der Strasse)", "snap"], ["Linien (Strasse / Weg rastet auf Strassen der Karte ein)", "line"], ["Punkte (mehrere nacheinander möglich)", "point"], ["Flächen", "area"]];
  groups.forEach(([title, g])=>{
    body.appendChild(el("div", "sub", title));
    const wrap = el("div", "drawkinds");
    DRAW_ORDER.filter(k => g === "snap" ? DRAW_KINDS[k].snap : DRAW_KINDS[k].g === g && !DRAW_KINDS[k].snap).forEach(k=>{
      const b = el("button", "drawkind"); b.type = "button"; b.id = "dk-" + k;
      const sw = el("span", "swatch" + (k === "erneuern" ? " stripes" : "")); sw.style.background = k === "erneuern" ? "" : (DRAW_KINDS[k].color || "transparent");
      if(k === "bereich") sw.style.border = "2px solid var(--muted)";
      b.appendChild(sw); b.appendChild(el("span", "", DRAW_KINDS[k].t));
      b.onclick = ()=>{
        const lv = isLeitung(k) ? lf.read() : {}, gv = lv && hasHoehe(k) ? gf.read(k) : {};
        if(lv && gv) startDrawing(s, k, lab.value, Object.assign({ zustand:zu.value, notiz:note.value, breite:br.value }, lv, gv));
      };
      wrap.appendChild(b);
    });
    body.appendChild(wrap);
  });
  body.appendChild(el("div", "warn", LEITUNG_HINWEIS));
  body.appendChild(el("div", "empty", "Der Baustellenbereich ersetzt den Kreis um die Baustelle auf der Karte."));
  openModal("Zeichnen: " + s.name, body);
}

