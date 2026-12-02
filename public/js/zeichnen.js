/* Baustellen-Dashboard: Zeichnungen. Arten, Daten, Längen und Flächen, Liste "Auf der Karte" und Fenster zum Bearbeiten.
   Wird auch im Modus Leicht gebraucht. Das Zeichnen auf der Karte selbst steht in karte-zeichnen.js (nur Modus 3D). */
/* =============================================================== Zeichnungen auf der Karte
   Strassen, Leitungen, Hecken (Linien), Bäume (Punkte), Flächen. Nur eine Skizze zur Übersicht, keine Vermessung.
   Farben sind nie Statusfarben, jede Linie trägt ihren Namen als Schrift. Längen und Flächen werden aus der Zeichnung
   berechnet und als "ca." angezeigt. Löschen dürfen der Zeichner und Admins (Regeln in der Datenbank). */
const DRAW_KINDS = {
  strasse: { t:"Strasse / Weg", g:"line", color:"#59636e" },
  erneuern:{ t:"Strasse erneuern", g:"line", color:"#d93a3a", snap:true },     // rot-weiss gestreift wie ein Absperrband, folgt der echten Strasse
  wasser:  { t:"Wasserleitung", g:"line", color:"#3b82f6", leitung:true },
  abwasser:{ t:"Abwasser", g:"line", color:"#9a6a48", leitung:true },
  gas:     { t:"Gasleitung", g:"line", color:"#a78bfa", leitung:true },
  strom:   { t:"Stromleitung", g:"line", color:"#ec4899", leitung:true },
  kabel:   { t:"Kabel / Telekom", g:"line", color:"#22d3ee", leitung:true },
  hecke:   { t:"Hecke", g:"line", color:"#7d8f45" },
  baum:    { t:"Baum", g:"point", color:"#7d8f45" },
  bereich: { t:"Baustellenbereich", g:"area" },
  rasen:   { t:"Rasen / Pflanzfläche", g:"area", color:"#8aa05a" },
  belag:   { t:"Belag", g:"area", color:"#a7b1bc" }
};
const DRAW_ORDER = ["erneuern","strasse","wasser","abwasser","gas","strom","kabel","hecke","baum","bereich","rasen","belag"];
const LEITUNG_HINWEIS = "Gezeichnete Leitungen sind eine Skizze und ersetzen keinen Werkleitungsplan. Vor dem Graben Pläne einholen.";
const mapDrawing = r => ({ id:r.id, site:r.site_id, kind:r.kind, geom:r.geom, label:r.label || "", seite:r.seite || "beide",
  richtung:r.richtung || "beide", zustand:r.zustand || "", notiz:r.notiz || "", by:r.author || "", createdBy:r.created_by, at:r.created_at });
let seiteOk = true;    // false, wenn die Spalte drawings.seite noch fehlt (schema.sql erneut ausführen)
let attrOk = true;     // false, wenn richtung/zustand/notiz und das Bearbeiten noch fehlen (schema.sql erneut ausführen)
const UPDATE_HINWEIS = "Das braucht ein Datenbank-Update: schema.sql im Supabase SQL Editor noch einmal ausführen.";
// Zustand einer Zeichnung (frei wählbar, später änderbar) und Fahrtrichtung einer gezeichneten Strasse
const ZUSTAND = { "":"keine Angabe", neu:"neu", bestand:"bestehend", erneuern:"wird erneuert", rueckbau:"Rückbau" };
const hasDir = kind => kind === "strasse" || kind === "erneuern";
function dirNames(pts){ const n = sideNames(pts); return { hin:n.rechts.replace("Fahrtrichtung", "Einbahn Richtung"), her:n.links.replace("Fahrtrichtung", "Einbahn Richtung") }; }
const dirOf = d => hasDir(d.kind) && (d.richtung === "hin" || d.richtung === "her") && d.geom && d.geom.type === "LineString" ? dirNames(d.geom.coordinates)[d.richtung] : "";
// Zusatz hinter der Art: "neu · nur Fahrtrichtung Osten · Einbahn Richtung Osten · DN 150"
const drawingExtra = d => (d.zustand && ZUSTAND[d.zustand] ? " · " + ZUSTAND[d.zustand] : "") + (sideOf(d) ? " · nur " + sideOf(d) : "") + (dirOf(d) ? " · " + dirOf(d) : "") + (d.label ? " · " + d.label : "");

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
  if(!geoms.length) return false;
  if(!LIVE){
    geoms.forEach(g => drawings.push({ id:"zn" + (++localId), site:s.id, kind, geom:g, label, seite, richtung, zustand, notiz, by:"Demo", createdBy:"demo", at:new Date().toISOString() }));
  }else{
    if(!drawingsOk){ toast("Nicht gespeichert: Datenbank-Update nötig (schema.sql erneut ausführen).", true); return false; }
    if(seite !== "beide" && !seiteOk){ toast("Nur eine Strassenseite braucht ein Datenbank-Update (schema.sql erneut ausführen).", true); return false; }
    if(more && !attrOk){ toast("Zustand, Fahrtrichtung und Notiz: " + UPDATE_HINWEIS, true); return false; }
    const r = await sb.from("drawings").insert(geoms.map(g => {
      const row = { site_id:s.id, kind, geom:g, label };
      if(seite !== "beide") row.seite = seite;
      if(more){ row.richtung = richtung; row.zustand = zustand; row.notiz = notiz; }
      return row; })).select();
    if(r.error){ toast("Zeichnung konnte nicht gespeichert werden: " + r.error.message, true); return false; }
    r.data.forEach(row => upsertDrawing(mapDrawing(row)));
  }
  const k = DRAW_KINDS[kind].t + drawingExtra({ kind, geom:geoms[0], seite, richtung, zustand, label:"" }).replace(/ · /g, ", ").replace(/^, /, " ");
  addLog("Gezeichnet: " + (geoms.length > 1 ? geoms.length + " × " : "") + k + (label ? " " + label : "") + " (" + s.name + ")");
  render();
  return true;
}
/* Zeichnung ändern (Art, Bezeichnung, Zustand, Fahrtrichtung, Seite, Notiz oder Verlauf). Erlaubt für den Zeichner und Admins,
   die Datenbank prüft das (Regel drawings_update). patch nutzt die Spaltennamen der Datenbank. */
async function updateDrawingRow(d, patch){
  const s = findSite(d.site);
  if(patch.label != null) patch.label = trimText(patch.label, 60);
  if(patch.notiz != null) patch.notiz = trimText(patch.notiz, 200);
  if(LIVE){
    if(!attrOk){ toast("Bearbeiten: " + UPDATE_HINWEIS, true); return false; }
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
  const show = ()=>{ dirWrap.hidden = !hasDir(kindSel.value); sideWrap.hidden = kindSel.value !== "erneuern"; };
  kindSel.onchange = show; show();
  const note = input("text", d.notiz || "", "edNotiz"); note.maxLength = 200; note.placeholder = "z. B. Material, Durchmesser, Tiefe, Termin";
  body.appendChild(field("Notiz", note));
  if(DRAW_KINDS[d.kind] && DRAW_KINDS[d.kind].leitung) body.appendChild(el("div", "warn", LEITUNG_HINWEIS));
  if(LIVE && !attrOk) body.appendChild(el("div", "warn", "Bearbeiten: " + UPDATE_HINWEIS));
  const row = el("div", "inforow");
  const save = el("button", "primary", "Speichern"); save.type = "button"; save.id = "edSave";
  save.onclick = async ()=>{
    save.disabled = true;
    const kind = kindSel.value;
    const ok = await updateDrawingRow(d, { kind, label:lab.value, zustand:zu.value, notiz:note.value,
      richtung:dirSel && hasDir(kind) ? dirSel.value : "beide", seite:sideSel && kind === "erneuern" ? sideSel.value : "beide" });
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
  body.appendChild(el("div", "empty", "Bei Strassen wählst du nach dem Zeichnen die Fahrtrichtung. Alles lässt sich später unter \"Bearbeiten\" ändern."));
  const groups = [["Auf der echten Strasse (Linie folgt der Strasse)", "snap"], ["Linien", "line"], ["Punkte (mehrere nacheinander möglich)", "point"], ["Flächen", "area"]];
  groups.forEach(([title, g])=>{
    body.appendChild(el("div", "sub", title));
    const wrap = el("div", "drawkinds");
    DRAW_ORDER.filter(k => g === "snap" ? DRAW_KINDS[k].snap : DRAW_KINDS[k].g === g && !DRAW_KINDS[k].snap).forEach(k=>{
      const b = el("button", "drawkind"); b.type = "button"; b.id = "dk-" + k;
      const sw = el("span", "swatch" + (k === "erneuern" ? " stripes" : "")); sw.style.background = k === "erneuern" ? "" : (DRAW_KINDS[k].color || "transparent");
      if(k === "bereich") sw.style.border = "2px solid var(--muted)";
      b.appendChild(sw); b.appendChild(el("span", "", DRAW_KINDS[k].t));
      b.onclick = ()=>startDrawing(s, k, lab.value, { zustand:zu.value, notiz:note.value });
      wrap.appendChild(b);
    });
    body.appendChild(wrap);
  });
  body.appendChild(el("div", "warn", LEITUNG_HINWEIS));
  body.appendChild(el("div", "empty", "Der Baustellenbereich ersetzt den Kreis um die Baustelle auf der Karte."));
  openModal("Zeichnen: " + s.name, body);
}

