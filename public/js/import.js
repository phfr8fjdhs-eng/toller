/* Baustellen-Dashboard: Import von Leitungen und anderen Zeichnungen aus GeoJSON oder DXF. Wird erst beim Tipp auf
   "Importieren" geladen (Knopf nur im Modus 3D, damit der Modus Leicht nicht wächst; die Karte selbst braucht der Import nicht).
   Koordinaten: WGS84 (Längen- und Breitengrad), LV95 oder LV03 (Schweizer Landeskoordinaten, umgerechnet mit den
   Näherungsformeln von swisstopo, etwa 1 m genau). Gespeichert wird nur, was ausgewählt ist, als normale Zeichnungen
   (gleiche Prüfungen und Rechte wie beim Zeichnen). Die Datei selbst wird nie gespeichert. Texte aus der Datei
   (Ebenen, Namen) nur per textContent. Keine neueren Sprachmittel (alte Handys). */
var IMP_MAX_BYTES = 5 * 1024 * 1024, IMP_MAX = 300, IMP_PTS = 500;

// LV95 -> WGS84 (swisstopo, Näherung etwa 1 m)
function lv95ToWgs(E, N){
  var y = (E - 2600000) / 1e6, x = (N - 1200000) / 1e6;
  var lam = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y * y * y;
  var phi = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.0140 * x * x * x;
  return [lam * 100 / 36, phi * 100 / 36];
}
// Koordinatensystem an den Zahlen erkennen (alle Punkte müssen passen)
function impCrs(pts){
  var all = function(f){ return pts.length > 0 && pts.every(f); };
  if(all(function(p){ return p[0] >= 2400000 && p[0] <= 2900000 && p[1] >= 1000000 && p[1] <= 1400000; })) return "lv95";
  if(all(function(p){ return p[0] >= 400000 && p[0] <= 900000 && p[1] >= 0 && p[1] <= 400000; })) return "lv03";
  if(all(function(p){ return Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90; })) return "wgs84";
  return "";
}
var IMP_CRS = { lv95:"LV95 (Schweizer Landeskoordinaten)", lv03:"LV03 (alte Schweizer Landeskoordinaten)", wgs84:"WGS84 (Längen- und Breitengrad)" };
function impToWgs(crs){
  var r = function(p){ return [Math.round(p[0] * 1e7) / 1e7, Math.round(p[1] * 1e7) / 1e7]; };
  if(crs === "lv95") return function(p){ return r(lv95ToWgs(p[0], p[1])); };
  if(crs === "lv03") return function(p){ return r(lv95ToWgs(p[0] + 2000000, p[1] + 1000000)); };
  return r;
}

// ---- GeoJSON: Features mit Punkt, Linie, Fläche (auch Multi...). Eigenschaften name/label, tiefe, durchmesser (oder dn), material, werk
function impNum(v){ var n = Number(v); return v === null || v === undefined || v === "" || !isFinite(n) ? null : n; }
function impStr(v, n){ return v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim().slice(0, n); }
function impAdd(g, base, out, grp){
  if(!g || typeof g !== "object") return;
  var t = g.type, c = g.coordinates;
  var P = function(p){ return Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]) && p[0] !== null && p[1] !== null ? [Number(p[0]), Number(p[1])] : null; };
  var push = function(geo, pts, def){ out.push({ geo:geo, pts:pts, group:grp || def, label:base.label, props:base.props, hint:base.hint }); };
  if(t === "Point"){ var p = P(c); if(p) push("point", [p], "Punkte"); }
  else if(t === "MultiPoint") (c || []).forEach(function(q){ impAdd({ type:"Point", coordinates:q }, base, out, grp); });
  else if(t === "LineString"){ var pts = (c || []).map(P).filter(Boolean); if(pts.length >= 2) push("line", pts, "Linien"); }
  else if(t === "MultiLineString") (c || []).forEach(function(l){ impAdd({ type:"LineString", coordinates:l }, base, out, grp); });
  else if(t === "Polygon"){ var ring = ((c || [])[0] || []).map(P).filter(Boolean); if(ring.length >= 3) push("area", ring, "Flächen"); }
  else if(t === "MultiPolygon") (c || []).forEach(function(pg){ impAdd({ type:"Polygon", coordinates:pg }, base, out, grp); });
  else if(t === "GeometryCollection") (g.geometries || []).forEach(function(x){ impAdd(x, base, out, grp); });
}
function parseGeoJson(text){
  var j = JSON.parse(text), out = [];
  var feats = j && j.type === "FeatureCollection" ? j.features : j && j.type === "Feature" ? [j] : j && j.type ? [{ type:"Feature", geometry:j, properties:{} }] : [];
  (feats || []).forEach(function(f){
    if(!f || !f.geometry) return;
    var pr = f.properties || {};
    var hint = impStr(pr.kind || pr.art || pr.typ || pr.layer || pr.Layer || pr.ebene || "", 60);
    impAdd(f.geometry, { label:impStr(pr.label || pr.name || pr.bezeichnung || "", 60), hint:hint,
      props:{ tiefe:impNum(pr.tiefe), durchmesser:impNum(pr.durchmesser !== undefined ? pr.durchmesser : pr.dn), material:impStr(pr.material, 40), werk:impStr(pr.werk, 60) } }, out, hint);
  });
  return out;
}

// ---- DXF (Text, nicht binär): LINE, LWPOLYLINE, POLYLINE/VERTEX, POINT, CIRCLE und INSERT (als Punkt). Ebene = Gruppe.
function parseDxf(text){
  if(/^AutoCAD Binary DXF/.test(text)) throw new Error("binär");
  var L = text.split(/\r\n|\r|\n/), pairs = [], k;
  for(k = 0; k + 1 < L.length; k += 2) pairs.push([parseInt(L[k], 10), L[k + 1].trim()]);
  var start = -1, end = pairs.length;
  for(k = 0; k + 1 < pairs.length; k++) if(pairs[k][0] === 0 && pairs[k][1] === "SECTION" && pairs[k + 1][0] === 2 && pairs[k + 1][1] === "ENTITIES"){ start = k + 2; break; }
  if(start < 0) throw new Error("ENTITIES fehlt");
  for(k = start; k < pairs.length; k++) if(pairs[k][0] === 0 && pairs[k][1] === "ENDSEC"){ end = k; break; }
  var out = [], skipped = 0, poly = null;
  var item = function(geo, pts, layer){ out.push({ geo:geo, pts:pts, group:layer || "0", label:"", props:{}, hint:"" }); };
  var finish = function(pl){ if(pl.pts.length >= 2) item(pl.flags & 1 && pl.pts.length >= 3 ? "area" : "line", pl.pts, pl.layer); };
  k = start;
  while(k < end){
    if(pairs[k][0] !== 0){ k++; continue; }
    var e = { type:pairs[k][1], layer:"0", xs:[], ys:[], flags:0, x2:null, y2:null };
    k++;
    while(k < end && pairs[k][0] !== 0){
      var c = pairs[k][0], v = pairs[k][1], n = parseFloat(v);
      if(c === 8) e.layer = v.slice(0, 60);
      else if(c === 70) e.flags = parseInt(v, 10) || 0;
      else if(c === 10) e.xs.push(n); else if(c === 20) e.ys.push(n);
      else if(c === 11) e.x2 = n; else if(c === 21) e.y2 = n;
      k++;
    }
    var pts = [];
    for(var i = 0; i < Math.min(e.xs.length, e.ys.length); i++) if(isFinite(e.xs[i]) && isFinite(e.ys[i])) pts.push([e.xs[i], e.ys[i]]);
    if(e.type === "LINE"){ if(pts.length && isFinite(e.x2) && isFinite(e.y2) && e.x2 !== null) item("line", [pts[0], [e.x2, e.y2]], e.layer); }
    else if(e.type === "LWPOLYLINE"){ finish({ pts:pts, flags:e.flags, layer:e.layer }); }
    else if(e.type === "POLYLINE"){ poly = { pts:[], flags:e.flags, layer:e.layer }; }
    else if(e.type === "VERTEX"){ if(poly && pts.length) poly.pts.push(pts[0]); }
    else if(e.type === "SEQEND"){ if(poly) finish(poly); poly = null; }
    else if(e.type === "POINT" || e.type === "CIRCLE" || e.type === "INSERT"){ if(pts.length) item("point", [pts[0]], e.layer); }
    else skipped++;
  }
  out.skipped = skipped;
  return out;
}

// Vorschlag für die Art aus dem Namen der Ebene oder der Eigenschaft kind/art
var IMP_GUESS = [[/bew(ä|ae)sser/i, "bewaesserung"], [/fernw/i, "fernwaerme"], [/meteor|regenw|sauberw/i, "meteor"], [/drain/i, "drainage"], [/abw|kanal|schmutz|mischw/i, "abwasser"],
  [/schutzr|rohrbl|leerr/i, "schutzrohr"], [/schacht|kontrollsch/i, "schacht"], [/wasser|trinkw/i, "wasser"], [/gas/i, "gas"],
  [/strom|elektr|niederspan|mittelspan/i, "strom"], [/kabel|tele|swisscom|glasf|lwl/i, "kabel"], [/baum|b(ä|ae)ume/i, "baum"], [/hecke/i, "hecke"],
  [/mauer/i, "mauer"], [/zaun/i, "zaun"], [/treppe/i, "treppe"], [/teich|biotop/i, "teich"], [/beet/i, "beet"], [/b(ö|oe)schung/i, "boeschung"],
  [/strasse|strass/i, "strasse"], [/gartenweg|fussweg|gehweg/i, "gartenweg"], [/rasen|pflanz/i, "rasen"], [/belag/i, "belag"], [/bereich|perimeter/i, "bereich"]];
function impKinds(geo){
  return DRAW_ORDER.filter(function(k){ var g = DRAW_KINDS[k].g; return geo === "area" ? g === "area" || g === "line" : g === geo; }).filter(function(k){ return k !== "erneuern"; });
}
function impGuess(name, geo){
  var ks = impKinds(geo);
  if(ks.indexOf(name) >= 0) return name;
  for(var i = 0; i < IMP_GUESS.length; i++) if(IMP_GUESS[i][0].test(name) && ks.indexOf(IMP_GUESS[i][1]) >= 0) return IMP_GUESS[i][1];
  return "";
}
// höchstens 500 Punkte: gleichmässig ausdünnen, Anfang und Ende bleiben
function impThin(pts, max){
  if(pts.length <= max) return pts;
  var out = [], step = (pts.length - 1) / (max - 1);
  for(var i = 0; i < max; i++) out.push(pts[Math.round(i * step)]);
  return out;
}
function impGeom(it, kind){
  var g = DRAW_KINDS[kind].g;
  if(g === "point") return { type:"Point", coordinates:it.pts[0] };
  if(g === "area"){
    var ring = impThin(it.pts, IMP_PTS).slice();
    var a = ring[0], b = ring[ring.length - 1];
    if(a[0] !== b[0] || a[1] !== b[1]) ring.push(a.slice());
    return ring.length >= 4 ? { type:"Polygon", coordinates:[ring] } : null;
  }
  var line = it.geo === "area" ? it.pts.concat([it.pts[0]]) : it.pts;             // geschlossene Polylinie als Linie
  return { type:"LineString", coordinates:impThin(line, IMP_PTS) };
}

// Datei lesen und in Gruppen (Ebene + Art der Geometrie) zerlegen
function impRead(name, text){
  var dxf = /\.dxf$/i.test(name) || /^\s*0\s*[\r\n]+\s*SECTION/.test(text.slice(0, 200));
  var items;
  try{ items = dxf ? parseDxf(text) : parseGeoJson(text); }
  catch(e){ return { err:dxf ? "DXF nicht lesbar (nur DXF als Text, nicht binär)." : "Datei nicht lesbar (GeoJSON oder DXF erwartet)." }; }
  var skipped = items.skipped || 0;
  if(!items.length) return { err:"Keine Linien, Flächen oder Punkte gefunden." + (skipped ? " " + skipped + " andere Elemente (z. B. Texte, Bögen) werden nicht übernommen." : "") };
  var cut = items.length > IMP_MAX ? items.length - IMP_MAX : 0;
  items = items.slice(0, IMP_MAX);
  var all = [];
  items.forEach(function(it){ it.pts.forEach(function(p){ all.push(p); }); });
  var crs = impCrs(all);
  if(!crs) return { err:"Koordinaten nicht erkannt. Unterstützt: LV95, LV03 (Schweizer Landeskoordinaten) und WGS84 (Längen- und Breitengrad). Alle Punkte müssen im selben System sein." };
  var conv = impToWgs(crs);
  items.forEach(function(it){ it.pts = it.pts.map(conv); });
  var groups = [], byKey = {};
  items.forEach(function(it){
    var key = it.group + "|" + it.geo;
    if(!byKey[key]){ byKey[key] = { name:it.group, geo:it.geo, items:[], kind:impGuess(it.hint || it.group, it.geo) }; groups.push(byKey[key]); }
    byKey[key].items.push(it);
  });
  return { dxf:dxf, crs:crs, groups:groups, cut:cut, skipped:skipped, count:items.length };
}
// Entfernung der Daten von der Baustelle (km, ungefähr)
function impDistance(res, s){
  var n = 0, x = 0, y = 0;
  res.groups.forEach(function(g){ g.items.forEach(function(it){ it.pts.forEach(function(p){ x += p[0]; y += p[1]; n++; }); }); });
  if(!n) return 0;
  return geoLen([[x / n, y / n], [s.lng, s.lat]]) / 1000;
}

function modalImport(s){
  var body = el("div", "form");
  body.appendChild(el("div", "empty", "Leitungen, Strassen, Bäume oder Flächen aus einer Datei übernehmen: GeoJSON oder DXF (als Text) mit Koordinaten in LV95, LV03 oder WGS84. Die Datei wird nicht gespeichert, nur die ausgewählten Zeichnungen."));
  var file = input("file", "", "impFile"); file.accept = ".geojson,.json,.dxf,application/json,application/geo+json";
  body.appendChild(field("Datei", file));
  var state = el("div", "muted", ""); state.id = "impState"; body.appendChild(state);
  var box = el("div", ""); box.id = "impGroups"; body.appendChild(box);
  var leitBox = el("details", "leitbox"); leitBox.id = "impLeitBox";
  leitBox.appendChild(el("summary", "", "Für alle Leitungen ohne eigene Angabe in der Datei (freiwillig)"));
  var lf = leitFields(leitBox, "imp");
  var zu = select(Object.keys(ZUSTAND).map(function(x){ return [x, x ? ZUSTAND[x].charAt(0).toUpperCase() + ZUSTAND[x].slice(1) : "Keine Angabe"]; }), "", "impZustand");
  leitBox.appendChild(field("Zustand (alle importierten Zeichnungen)", zu));
  body.appendChild(leitBox);
  body.appendChild(el("div", "warn", LEITUNG_HINWEIS + " Importierte Daten sind eine Kopie zur Übersicht, keine Vermessung."));
  var row = el("div", "inforow");
  var save = el("button", "primary", "Importieren"); save.type = "button"; save.id = "impSave"; save.disabled = true;
  row.appendChild(save); body.appendChild(row);
  var res = null;
  var refresh = function(){ save.disabled = !res || !res.groups || !res.groups.some(function(g){ return g.on && g.kind; }); };
  var show = function(){
    box.innerHTML = "";
    if(!res || res.err){ state.textContent = res ? res.err : ""; refresh(); return; }
    var km = impDistance(res, s);
    state.textContent = res.count + " Elemente in " + res.groups.length + " Gruppe(n), Koordinaten " + IMP_CRS[res.crs] + "."
      + (res.cut ? " Nur die ersten " + IMP_MAX + " Elemente (" + res.cut + " weggelassen)." : "")
      + (res.skipped ? " " + res.skipped + " andere Elemente (z. B. Texte, Bögen) werden nicht übernommen." : "")
      + (km > 5 ? " Achtung: die Daten liegen etwa " + Math.round(km) + " km von der Baustelle entfernt. Richtige Datei?" : "");
    box.appendChild(el("div", "sub", "Was ist was? Gruppe ankreuzen und Art wählen"));
    res.groups.forEach(function(g, i){
      var r = el("div", "qsrow impRow");
      var cb = input("checkbox", "", "impOn-" + i); cb.checked = !!g.kind; g.on = !!g.kind;
      cb.onchange = function(){ g.on = cb.checked; refresh(); };
      var name = el("span", "mtxt", g.name + " · " + g.items.length + " " + (g.geo === "point" ? "Punkte" : g.geo === "area" ? "Flächen" : "Linien"));
      var sel = select([["", "Art wählen …"]].concat(impKinds(g.geo).map(function(k){ return [k, DRAW_KINDS[k].t + (g.geo === "area" && DRAW_KINDS[k].g === "line" ? " (als Linie)" : "")]; })), g.kind, "impKind-" + i);
      sel.onchange = function(){ g.kind = sel.value; g.on = !!sel.value; cb.checked = g.on; refresh(); };
      r.appendChild(cb); r.appendChild(name); r.appendChild(sel);
      box.appendChild(r);
    });
    refresh();
  };
  file.onchange = function(){
    var f = file.files && file.files[0];
    res = null; show();
    if(!f) return;
    if(f.size > IMP_MAX_BYTES){ res = { err:"Datei zu gross (höchstens 5 MB)." }; show(); return; }
    state.textContent = "Datei wird gelesen …";
    var fr = new FileReader();
    fr.onload = function(){ res = impRead(f.name, String(fr.result || "")); show(); };
    fr.onerror = function(){ res = { err:"Datei konnte nicht gelesen werden." }; show(); };
    fr.readAsText(f);
  };
  save.onclick = async function(){
    var lv = lf.read();
    if(!lv) return;
    save.disabled = true;
    var n = 0, ok = true;
    for(var gi = 0; gi < res.groups.length; gi++){
      var g = res.groups[gi];
      if(!g.on || !g.kind) continue;
      // gleiche Bezeichnung und Angaben zusammen speichern
      var buckets = {}, order = [];
      g.items.forEach(function(it){
        var geom = impGeom(it, g.kind); if(!geom) return;
        var p = it.props || {}, leit = isLeitung(g.kind) ? cleanLeit({ tiefe:p.tiefe != null ? p.tiefe : lv.tiefe, durchmesser:p.durchmesser != null ? p.durchmesser : lv.durchmesser,
          material:p.material || lv.material, werk:p.werk || lv.werk }) : {};
        var key = JSON.stringify([it.label, leit]);
        if(!buckets[key]){ buckets[key] = { label:it.label, leit:leit, geoms:[] }; order.push(key); }
        buckets[key].geoms.push(geom);
      });
      for(var bi = 0; bi < order.length; bi++){
        var b = buckets[order[bi]];
        var done = await addDrawings(s, g.kind, b.geoms, b.label, "beide", Object.assign({ zustand:zu.value, verb:"Importiert" }, b.leit));
        if(!done){ ok = false; break; }
        n += b.geoms.length;
      }
      if(!ok) break;
    }
    if(n) toast(n + (n === 1 ? " Zeichnung" : " Zeichnungen") + " importiert.");
    if(ok) closeModal(); else save.disabled = false;
  };
  openModal("Importieren: " + s.name, body);
}
