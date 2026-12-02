/* Baustellen-Dashboard: Zeichnen auf der Karte (nur Modus 3D, zusammen mit karte.js geladen).
   Punkte antippen, Strassennetz für "Strasse erneuern", Verlauf ändern. Daten und Listen stehen in zeichnen.js. */
/* Zeichnen auf der Karte: Punkte antippen, "Fertig" speichert. Baum: jeder Tipp ein Baum. */
function startDrawing(s, kind, label, extra){
  if(!lmap || !mapReady) return;
  closeModal();
  extra = extra || {};
  drawState = { site:s.id, kind, label:label || "", pts:[], taps:[], manual:false, seite:"beide", err:"", richtung:"beide", zustand:extra.zustand || "", notiz:extra.notiz || "", sel:-1, hist:[],
    smooth:false, breite:hasBreite(kind) ? numOrNull(extra.breite) : null, leit:isLeitung(kind) ? cleanLeit(extra) : null, garten:cleanGarten(kind, extra) };
  $("drawBar").hidden = false; $("map").classList.add("picking");
  const c = siteCenter(s);
  flyCam(c, Math.max(lmap.getZoom(), 17), null, 900);
  $("map").scrollIntoView({ behavior:"smooth", block:"center" });
  updateDrawing();
}
/* Verlauf einer bestehenden Zeichnung ändern: Punkt antippen (wird markiert), dann die neue Stelle antippen.
   Ein Tipp neben die Punkte hängt bei Linien und Flächen einen Punkt an. "Zurück" nimmt jeden Schritt zurück. */
function startEditGeom(d){
  if(!lmap || !mapReady || !d.geom) return;
  closeModal();
  const g = d.geom, pts = g.type === "Point" ? [g.coordinates.slice()] : g.type === "Polygon" ? g.coordinates[0].slice(0, -1).map(p => p.slice()) : g.coordinates.map(p => p.slice());
  drawState = { site:d.site, kind:d.kind, label:d.label, pts, taps:[], manual:true, seite:d.seite, err:"", richtung:d.richtung, zustand:d.zustand, notiz:d.notiz, edit:d.id, sel:-1, hist:[],
    smooth:false, breite:d.breite };
  $("drawBar").hidden = false; $("map").classList.add("picking");
  flyCam(pts[0], Math.max(lmap.getZoom(), 17), null, 900);
  $("map").scrollIntoView({ behavior:"smooth", block:"center" });
  syncMapSites();                                             // die alte Linie verschwindet, solange bearbeitet wird
  updateDrawing();
}
// Rastet die Art auf das Strassennetz ein? "Strasse erneuern" immer (snap), "Strasse / Weg" wo es eine Strasse gibt (rast)
const snapsTo = (d, k) => (k.snap || k.rast) && !d.manual;
/* Kurven glätten (Chaikin, zwei Durchgänge): jede Ecke wird durch zwei Punkte ersetzt, Anfang und Ende bleiben.
   Höchstens 500 Punkte (Grenze der Datenbank), sonst bleibt die Linie, wie sie ist. */
function smoothLine(pts, closed){
  let p = pts.map(q => q.slice());
  for(let it = 0; it < 2; it++){
    const n = p.length, out = closed ? [] : [p[0]];
    if(n < 3) return p;
    const last = closed ? n : n - 1;
    for(let i = 0; i < last; i++){
      const a = p[i], b = p[(i + 1) % n];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    if(!closed){ out.splice(1, 1); out.splice(out.length - 1, 1); out.push(p[n - 1]); }
    if(out.length > 500) return p;
    p = out;
  }
  return p.map(q => [Math.round(q[0] * 1e7) / 1e7, Math.round(q[1] * 1e7) / 1e7]);
}
// Punkte, wie sie gespeichert werden (mit "Kurven glätten" geglättet)
function drawPts(d){
  const g = DRAW_KINDS[d.kind].g;
  return d.smooth && g !== "point" && d.pts.length >= 3 ? smoothLine(d.pts, g === "area") : d.pts;
}
// Punkt der Zeichnung in der Nähe eines Tipps (höchstens 16 Pixel), sonst -1
function nearPoint(pts, p){
  if(!lmap.project) return -1;
  const a = lmap.project(p); let best = -1, bd = 16;
  pts.forEach((q, i)=>{ const b = lmap.project(q), dd = Math.hypot(a.x - b.x, a.y - b.y); if(dd <= bd){ bd = dd; best = i; } });
  return best;
}
// Abschnitt der Linie (oder Fläche) in der Nähe eines Tipps (höchstens 14 Pixel, nicht an den Enden): Index des ersten Punkts, sonst -1
function nearSegment(pts, p, closed){
  if(!lmap.project || pts.length < 2) return -1;
  const a = lmap.project(p), q = pts.map(x => lmap.project(x)); let best = -1, bd = 14;
  const n = closed ? pts.length : pts.length - 1;
  for(let i = 0; i < n; i++){
    const A = q[i], B = q[(i + 1) % pts.length], dx = B.x - A.x, dy = B.y - A.y, L2 = dx * dx + dy * dy;
    if(!L2) continue;
    const t = ((a.x - A.x) * dx + (a.y - A.y) * dy) / L2;
    if(t <= 0.05 || t >= 0.95) continue;
    const dd = Math.hypot(A.x + t * dx - a.x, A.y + t * dy - a.y);
    if(dd <= bd){ bd = dd; best = i; }
  }
  return best;
}
function drawTap(p){
  const d = drawState, k = DRAW_KINDS[d.kind];
  if(d.edit){
    const g = k.g, i = nearPoint(d.pts, p);
    if(i >= 0 && d.sel < 0){ d.sel = i; }
    else if(i >= 0 && i === d.sel){ d.sel = -1; }
    else if(i >= 0){ d.sel = i; }
    else {
      const seg = d.sel < 0 && g !== "point" && d.pts.length < 500 ? nearSegment(d.pts, p, g === "area") : -1;
      d.hist.push(d.pts.map(q => q.slice()));
      if(d.sel >= 0){ d.pts[d.sel] = p; d.sel = -1; }
      else if(g === "point") d.pts[0] = p;
      else if(seg >= 0){ d.pts.splice(seg + 1, 0, p); d.sel = seg + 1; }   // Punkt mitten in die Linie einfügen (danach markiert, zum Verschieben)
      else d.pts.push(p);
    }
    updateDrawing();
    return;
  }
  if(snapsTo(d, k)){ d.taps.push(p); if(k.snap) recomputeSnap(); else recomputeRast(); }
  else d.pts.push(p);
  updateDrawing();
}
function drawUndo(){
  const d = drawState; if(!d) return;
  if(d.edit){ if(d.hist.length){ d.pts = d.hist.pop(); d.sel = -1; } updateDrawing(); return; }
  const k = DRAW_KINDS[d.kind];
  if(snapsTo(d, k)){ d.taps.pop(); if(k.snap) recomputeSnap(); else recomputeRast(); }
  else d.pts.pop();
  updateDrawing();
}
// "Kurven glätten": beim Zeichnen ein Schalter (gespeichert wird geglättet), beim Bearbeiten ein Schritt (zurücknehmbar)
function drawSmoothTap(){
  const d = drawState; if(!d) return;
  if(d.edit){
    const g = DRAW_KINDS[d.kind].g, sm = smoothLine(d.pts, g === "area");
    if(sm.length === d.pts.length){ toast("Die Linie hat schon zu viele Punkte zum Glätten.", true); return; }
    d.hist.push(d.pts.map(q => q.slice())); d.pts = sm; d.sel = -1;
  } else d.smooth = !d.smooth;
  updateDrawing();
}
function drawDelPoint(){
  const d = drawState; if(!d || !d.edit || d.sel < 0) return;
  const need = DRAW_KINDS[d.kind].g === "line" ? 2 : DRAW_KINDS[d.kind].g === "area" ? 3 : 1;
  if(d.pts.length <= need) return;
  d.hist.push(d.pts.map(q => q.slice())); d.pts.splice(d.sel, 1); d.sel = -1;
  updateDrawing();
}
// Linie aus den Tipps entlang der echten Strassen (Strassennetz aus den Kartendaten)
function recomputeSnap(){
  const d = drawState;
  d.err = ""; d.pts = [];
  if(!d.taps.length) return;
  const xs = d.taps.map(p => p[0]), ys = d.taps.map(p => p[1]);
  const net = roadNet([Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)]);
  if(!net){ d.err = "Die Strassendaten der Karte sind nicht verfügbar. Zeichne von Hand."; d.pts = d.taps.slice(); return; }
  const snaps = d.taps.map(p => snapToNet(net, p, 30));
  const bad = snaps.findIndex(x => !x);
  if(bad >= 0){
    d.err = "Punkt " + (bad + 1) + " liegt nicht auf einer Strasse der Karte. Tippe direkt auf die Strasse oder zeichne von Hand.";
    d.pts = snaps.filter(Boolean).map(x => x.q);
    return;
  }
  let path = [snaps[0].q];
  for(let i = 1; i < snaps.length; i++){
    const leg = routeOnNet(net, snaps[i-1], snaps[i]);
    if(!leg){ d.err = "Zwischen Punkt " + i + " und " + (i + 1) + " gibt es keine zusammenhängende Strasse in den Kartendaten. Zeichne von Hand."; d.pts = path; return; }
    path = path.concat(leg.slice(1));
  }
  d.pts = path.filter((p, i) => i === 0 || p[0] !== path[i-1][0] || p[1] !== path[i-1][1]);
}
/* "Strasse / Weg": Tipps nahe an einer Strasse der Karte (höchstens 20 m) rasten auf die Strasse ein, zwischen zwei
   eingerasteten Tipps folgt die Linie der Strasse (wenn der Weg nicht viel länger ist als die gerade Linie).
   Tipps neben jeder Strasse (z. B. ein neuer Weg) bleiben, wo sie sind. Ohne Kartendaten: gerade Linie, kein Fehler. */
function recomputeRast(){
  const d = drawState;
  d.err = ""; d.pts = [];
  if(!d.taps.length) return;
  const xs = d.taps.map(p => p[0]), ys = d.taps.map(p => p[1]);
  const net = roadNet([Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)]);
  const snaps = d.taps.map(p => net ? snapToNet(net, p, 20) : null);
  let path = [snaps[0] ? snaps[0].q : d.taps[0]];
  for(let i = 1; i < d.taps.length; i++){
    const a = snaps[i-1], b = snaps[i], end = b ? b.q : d.taps[i];
    let leg = null;
    if(a && b){
      leg = routeOnNet(net, a, b);
      if(leg && geoLen(leg) > 1.5 * geoLen([a.q, b.q]) + 30) leg = null;      // Umweg über andere Strassen: lieber gerade
    }
    path = path.concat(leg ? leg.slice(1) : [end]);
  }
  d.pts = path.filter((p, i) => i === 0 || p[0] !== path[i-1][0] || p[1] !== path[i-1][1]);
  d.rastN = snaps.filter(Boolean).length;
}
function updateDrawing(){
  if(!drawState) return;
  const d = drawState, k = DRAW_KINDS[d.kind], n = d.pts.length, snap = k.snap && !d.manual, rast = k.rast && !d.manual;
  const need = k.g === "line" ? 2 : k.g === "area" ? 3 : 1;
  const what = k.g === "point" ? (n === 1 ? "1 " + k.t : n + " × " + k.t) : n + (n === 1 ? " Punkt" : " Punkte");
  let txt;
  if(d.edit){
    txt = "Bearbeiten (" + k.t + "): " + (k.g === "point" ? "Tippe auf die neue Stelle. " : d.sel >= 0 ? "Punkt " + (d.sel + 1) + " ist markiert: jetzt die neue Stelle antippen, oder \"Punkt löschen\". "
      : "Punkt antippen, dann die neue Stelle antippen. Ein Tipp daneben hängt am Ende einen Punkt an. ")
      + (k.g === "line" && n >= 2 ? "Länge " + drawingMeasure({ geom:{ type:"LineString", coordinates:d.pts } }) + "." : "");
  } else if(rast){
    txt = k.t + ": Punkte der Reihe nach tippen. Nahe an einer Strasse der Karte rastet der Punkt ein und die Linie folgt der Strasse. "
      + (n >= 2 ? "Länge " + drawingMeasure({ geom:{ type:"LineString", coordinates:drawPts(d) } }) + (d.rastN ? " (" + d.rastN + " von " + d.taps.length + " Punkten eingerastet)" : "") + "." : d.taps.length ? "Jetzt den nächsten Punkt antippen." : "");
  } else if(snap){
    txt = k.t + ": Tippe auf den Anfang und dann auf das Ende des Abschnitts, weitere Tipps verlängern. Die Linie folgt der Strasse. ";
    txt += d.err ? d.err : n >= 2 ? "Länge " + drawingMeasure({ geom:{ type:"LineString", coordinates:drawPts(d) } }) + "." : (d.taps.length ? "Jetzt das Ende antippen." : "");
  } else {
    txt = k.t + ": " + (k.g === "point" ? "jeder Tipp auf die Karte setzt einen. " : "Punkte der Reihe nach auf die Karte tippen. ") + (k.hint ? k.hint + " " : "")
      + "Bisher " + what + (n < need ? " (mindestens " + need + ")." : ".");
  }
  $("drawText").textContent = txt;
  $("drawDone").disabled = n < need || (snap && !!d.err);
  $("drawUndo").disabled = d.edit ? d.hist.length === 0 : snap || rast ? d.taps.length === 0 : n === 0;
  $("drawUndo").textContent = d.edit ? "Schritt zurück" : "Letzten Punkt zurück";
  $("drawDone").textContent = d.edit ? "Speichern" : "Fertig";
  $("drawManual").hidden = !(snap || rast);
  const sm = $("drawSmooth");
  sm.hidden = !(k.g !== "point" && n >= 3);
  sm.classList.toggle("on", !!d.smooth && !d.edit);
  sm.setAttribute("aria-pressed", d.smooth && !d.edit ? "true" : "false");
  $("drawDel").hidden = !(d.edit && d.sel >= 0 && n > need);
  // Fahrtrichtung wählen (gezeichnete Strasse, sobald es eine Linie gibt; beim Bearbeiten im Fenster "Bearbeiten")
  const dirs = $("drawDirs");
  dirs.innerHTML = "";
  dirs.hidden = !(hasDir(d.kind) && n >= 2 && !d.edit);
  if(!dirs.hidden){
    const dn = dirNames(d.pts);
    [["beide", "Beide Richtungen"], ["hin", dn.hin], ["her", dn.her]].forEach(([v, t])=>{
      const b = el("button", d.richtung === v ? "on" : "", t); b.type = "button"; b.id = "dir-" + v;
      b.onclick = ()=>{ d.richtung = v; updateDrawing(); };
      dirs.appendChild(b);
    });
  }
  // Seite wählen (nur bei Strasse erneuern, sobald es eine Linie gibt)
  const sides = $("drawSides");
  sides.innerHTML = "";
  sides.hidden = !(k.snap && n >= 2 && !d.edit);
  if(!sides.hidden){
    const nm = sideNames(d.pts);
    [["beide", "Ganze Strasse"], ["links", "Nur " + nm.links], ["rechts", "Nur " + nm.rechts]].forEach(([v, t])=>{
      const b = el("button", d.seite === v ? "on" : "", t); b.type = "button"; b.id = "side-" + v;
      b.onclick = ()=>{ d.seite = v; updateDrawing(); };
      sides.appendChild(b);
    });
  }
  const pv = lmap && lmap.getSource("draw-preview"); if(pv) pv.setData(previewGeo());
}

/* Strassennetz aus den geladenen Kartendaten (OpenStreetMap, Ebene "transportation"). Kreuzungen teilen sich
   einen Punkt, so entsteht ein Netz. Der Weg zwischen zwei Tipps wird mit Dijkstra gesucht (kürzester Weg). */
const ROAD_SKIP = { rail:1, transit:1, ferry:1, aerialway:1, pier:1 };
function roadNet(bb){
  const style = lmap.getStyle() || {};
  const base = Object.keys(style.sources || {}).find(k => k !== "swisstopo" && style.sources[k].type === "vector");
  if(!lmap.querySourceFeatures) return null;
  // Strassennetz von swisstopo (swissTLM3D), wenn unter "Ebenen" gewählt und geladen, sonst aus der Grundkarte (OpenStreetMap)
  const srcs = (typeof chOn === "function" && chOn() && lmap.getSource("swisstopo") ? [["swisstopo", CH_LAYER.strasse]] : []).concat(base ? [[base, "transportation"]] : []);
  let feats = [];
  for(const [src, layer] of srcs){
    try{ feats = lmap.querySourceFeatures(src, { sourceLayer:layer }) || []; }catch(e){ feats = []; }
    if(feats.length) break;
  }
  if(!feats.length) return null;
  const midLat = (bb[1] + bb[3]) / 2, midLng = (bb[0] + bb[2]) / 2;
  const kx = 111320 * Math.cos(midLat * Math.PI / 180), ky = 110574;
  const padX = 400 / kx, padY = 400 / ky;                     // 400 m um die Tipps
  const box = [bb[0] - padX, bb[1] - padY, bb[2] + padX, bb[3] + padY];
  const inBox = p => p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3];
  const dist = (p, q) => Math.hypot((p[0] - q[0]) * kx, (p[1] - q[1]) * ky);
  const xy = p => [(p[0] - midLng) * kx, (p[1] - midLat) * ky];
  const nodes = new Map(), seen = new Set(), raw = [];
  const node = p => { const k = Math.round(p[0] * 1e5) + "," + Math.round(p[1] * 1e5); let n = nodes.get(k); if(!n){ n = { k, p:[p[0], p[1]], xy:xy(p), e:new Map() }; nodes.set(k, n); } return n; };
  feats.forEach(f=>{
    const pr = f.properties || {}, g = f.geometry || {};
    if(ROAD_SKIP[pr.class]) return;
    const lvl = (pr.brunnel === "bridge" || pr.brunnel === "tunnel" ? pr.brunnel : "") + "|" + (pr.layer || 0);   // Brücken und Tunnel nicht mit der Strasse darunter verbinden
    const lines = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
    lines.forEach(line=>{
      for(let i = 1; i < line.length; i++){
        if(!inBox(line[i-1]) && !inBox(line[i])) continue;
        const A = node(line[i-1]), B = node(line[i]);
        if(A === B) continue;
        const key = A.k < B.k ? A.k + "|" + B.k : B.k + "|" + A.k;
        if(seen.has(key)) continue;                                 // gleiche Strecke aus zwei Kacheln nur einmal
        seen.add(key);
        raw.push({ A, B, lvl, cuts:[] });
      }
    });
  });
  /* Kreuzungen reparieren: Die Kartendaten sind leicht vereinfacht, darum fehlt manchmal der gemeinsame Punkt
     (gerade Strasse mit Einmündung oder Kreuzung). Kreuzende Abschnitte und Enden, die auf einer Strasse liegen,
     werden dort verbunden, aber nur auf gleicher Ebene (keine Brücke mit der Strasse darunter). */
  const CELL = 25, grid = new Map();
  raw.forEach((sg, i)=>{
    const x0 = Math.floor(Math.min(sg.A.xy[0], sg.B.xy[0]) / CELL), x1 = Math.floor(Math.max(sg.A.xy[0], sg.B.xy[0]) / CELL);
    const y0 = Math.floor(Math.min(sg.A.xy[1], sg.B.xy[1]) / CELL), y1 = Math.floor(Math.max(sg.A.xy[1], sg.B.xy[1]) / CELL);
    if((x1 - x0 + 1) * (y1 - y0 + 1) > 400) return;               // sehr lange Abschnitte ohne Raster (selten)
    for(let gx = x0; gx <= x1; gx++) for(let gy = y0; gy <= y1; gy++){ const k = gx + "," + gy; let c = grid.get(k); if(!c){ c = []; grid.set(k, c); } c.push(i); }
  });
  const onSeg = (P, sg)=>{                                          // Lage von P auf dem Abschnitt (t) und Abstand in Metern
    const ax = sg.A.xy[0], ay = sg.A.xy[1], dx = sg.B.xy[0] - ax, dy = sg.B.xy[1] - ay, L2 = dx * dx + dy * dy;
    const t = L2 ? ((P.xy[0] - ax) * dx + (P.xy[1] - ay) * dy) / L2 : 0;
    return { t, d:Math.hypot(ax + t * dx - P.xy[0], ay + t * dy - P.xy[1]) };
  };
  const done = new Set();
  grid.forEach(list=>{
    for(let a = 0; a < list.length; a++) for(let c = a + 1; c < list.length; c++){
      const i = list[a], j = list[c], pk = i < j ? i + "," + j : j + "," + i;
      if(done.has(pk)) continue; done.add(pk);
      const S = raw[i], T = raw[j];
      if(S.lvl !== T.lvl) continue;
      if(S.A === T.A || S.A === T.B || S.B === T.A || S.B === T.B) continue;
      // Ende eines Abschnitts liegt auf dem anderen (Einmündung)
      let joined = false;
      [[S, T], [T, S]].forEach(([P, Q])=>{
        [P.A, P.B].forEach(E=>{
          const r = onSeg(E, Q);
          if(r.t > 0.0005 && r.t < 0.9995 && r.d < 1.5){ Q.cuts.push({ t:r.t, n:E }); joined = true; }
        });
      });
      if(joined) continue;
      // echte Kreuzung zweier Abschnitte
      const p = S.A.xy, r1 = [S.B.xy[0] - p[0], S.B.xy[1] - p[1]], q = T.A.xy, r2 = [T.B.xy[0] - q[0], T.B.xy[1] - q[1]];
      const den = r1[0] * r2[1] - r1[1] * r2[0];
      if(Math.abs(den) < 1e-9) continue;
      const t = ((q[0] - p[0]) * r2[1] - (q[1] - p[1]) * r2[0]) / den, u = ((q[0] - p[0]) * r1[1] - (q[1] - p[1]) * r1[0]) / den;
      if(t <= 0.0005 || t >= 0.9995 || u <= 0.0005 || u >= 0.9995) continue;
      const X = node([S.A.p[0] + (S.B.p[0] - S.A.p[0]) * t, S.A.p[1] + (S.B.p[1] - S.A.p[1]) * t]);
      S.cuts.push({ t, n:X }); T.cuts.push({ t:u, n:X });
    }
  });
  // Abschnitte an den Verbindungspunkten teilen und das Netz bauen
  const segs = [];
  raw.forEach(sg=>{
    const chain = [sg.A].concat(sg.cuts.sort((x, y) => x.t - y.t).map(c => c.n)).concat([sg.B]);
    for(let i = 1; i < chain.length; i++){
      const A = chain[i-1], B = chain[i];
      if(A === B) continue;
      const w = dist(A.p, B.p);
      A.e.set(B.k, w); B.e.set(A.k, w);
      segs.push([A, B]);
    }
  });
  return { nodes, segs, dist, kx, ky };                         // leer = hier gibt es keine Strasse (Hinweis beim Tippen)
}
// Nächster Punkt auf einer Strasse, höchstens maxM Meter entfernt
function snapToNet(net, p, maxM){
  let best = null;
  net.segs.forEach(([A, B])=>{
    const ax = (A.p[0] - p[0]) * net.kx, ay = (A.p[1] - p[1]) * net.ky, bx = (B.p[0] - p[0]) * net.kx, by = (B.p[1] - p[1]) * net.ky;
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
    const dd = Math.hypot(ax + t * dx, ay + t * dy);
    if(!best || dd < best.d) best = { d:dd, A, B, t };
  });
  if(!best || best.d > maxM) return null;
  best.q = [best.A.p[0] + (best.B.p[0] - best.A.p[0]) * best.t, best.A.p[1] + (best.B.p[1] - best.A.p[1]) * best.t];
  return best;
}
function routeOnNet(net, s, e){
  if((s.A === e.A && s.B === e.B) || (s.A === e.B && s.B === e.A)) return [s.q, e.q];   // gleicher Abschnitt
  const S = "S", E = "E", INF = Infinity;
  const adj = k=>{
    if(k === S) return [[s.A.k, net.dist(s.q, s.A.p)], [s.B.k, net.dist(s.q, s.B.p)]];
    const out = [];
    net.nodes.get(k).e.forEach((w, to) => out.push([to, w]));
    if(k === e.A.k) out.push([E, net.dist(e.A.p, e.q)]);
    if(k === e.B.k) out.push([E, net.dist(e.B.p, e.q)]);
    return out;
  };
  const best = new Map([[S, 0]]), prev = new Map(), heap = [[0, S]];
  const push = (dd, k)=>{ heap.push([dd, k]); let i = heap.length - 1; while(i > 0){ const pI = (i - 1) >> 1; if(heap[pI][0] <= heap[i][0]) break; const t = heap[pI]; heap[pI] = heap[i]; heap[i] = t; i = pI; } };
  const pop = ()=>{ const top = heap[0], last = heap.pop(); if(heap.length){ heap[0] = last; let i = 0;
    for(;;){ const l = 2 * i + 1, r = l + 1; let m = i; if(l < heap.length && heap[l][0] < heap[m][0]) m = l; if(r < heap.length && heap[r][0] < heap[m][0]) m = r; if(m === i) break; const t = heap[m]; heap[m] = heap[i]; heap[i] = t; i = m; } }
    return top; };
  let found = false, guard = 0;
  while(heap.length && guard++ < 300000){
    const [dd, k] = pop();
    if(dd > (best.has(k) ? best.get(k) : INF)) continue;
    if(k === E){ found = true; break; }
    if(dd > 8000) break;                                          // höchstens 8 km Weg
    adj(k).forEach(([to, w])=>{ const nd = dd + w; if(nd < (best.has(to) ? best.get(to) : INF)){ best.set(to, nd); prev.set(to, k); push(nd, to); } });
  }
  if(!found) return null;
  const path = []; let k = E;
  while(k !== undefined){ path.push(k === S ? s.q : k === E ? e.q : net.nodes.get(k).p); k = prev.get(k); }
  return path.reverse();
}
function endDrawing(){
  const wasEdit = drawState && drawState.edit;
  drawState = null;
  $("drawBar").hidden = true; $("map").classList.remove("picking");
  const pv = lmap && lmap.getSource("draw-preview"); if(pv) pv.setData(previewGeo());
  if(wasEdit) syncMapSites();                                 // die alte Linie wieder zeigen
}
async function finishDrawing(){
  if(!drawState) return;
  const d = drawState, k = DRAW_KINDS[d.kind], s = findSite(d.site);
  let geoms = [];
  if(k.g === "point") geoms = d.pts.map(p => ({ type:"Point", coordinates:p }));
  else if(k.g === "line" && d.pts.length >= 2){
    let line;
    line = drawPts(d);
    if(line.length > 500){ const step = Math.ceil(line.length / 499); line = line.filter((p, i) => i % step === 0).concat([line[line.length - 1]]); }   // sehr lange Strecken ausdünnen
    geoms = [{ type:"LineString", coordinates:line }];
  }
  else if(k.g === "area" && d.pts.length >= 3){ const ring = drawPts(d).slice(0, 500); geoms = [{ type:"Polygon", coordinates:[ring.concat([ring[0]])] }]; }
  if(!geoms.length || !s) return;
  $("drawDone").disabled = true;
  if(d.edit){
    const cur = drawings.find(x => x.id === d.edit);
    const done = cur ? await updateDrawingRow(cur, { geom:geoms[0] }) : false;
    if(done || !cur) endDrawing(); else updateDrawing();
    return;
  }
  const ok = await addDrawings(s, d.kind, geoms, d.label, d.seite, Object.assign({ richtung:d.richtung, zustand:d.zustand, notiz:d.notiz, breite:d.breite }, d.leit || {}, d.garten || {}));
  if(ok) endDrawing(); else updateDrawing();
}

$("drawUndo").onclick = drawUndo;
$("drawManual").onclick = ()=>{ if(drawState){ drawState.manual = true; drawState.pts = drawState.taps.slice(); drawState.taps = []; drawState.err = ""; updateDrawing(); } };
$("drawDone").onclick = finishDrawing;
$("drawDel").onclick = drawDelPoint;
$("drawSmooth").onclick = drawSmoothTap;
$("drawCancel").onclick = endDrawing;
document.addEventListener("keydown", e=>{ if(e.key === "Escape" && drawState) endDrawing(); });
