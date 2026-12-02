/* Baustellen-Dashboard: Karte (nur Modus 3D). Wird erst im Modus 3D geladen (loadKarte in basis.js), im Modus Leicht nie.
   MapLibre, Ebenen, Zeichen aus OpenStreetMap, Kamera, Baustellen und Maschinen auf der Karte. */
const MAPLIBRE_JS = "https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js";
const MAPLIBRE_CSS = "https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css";
async function loadMapLibre(){
  if(window.maplibregl) return true;
  loadCss(MAPLIBRE_CSS);
  return (await loadScript(MAPLIBRE_JS)) && !!window.maplibregl;
}
/* =============================================================== Karte (MapLibre + OpenFreeMap) */
// Bewusst schlank für Handys: heller Minimal-Stil, keine 3D-Gebäude, Gelände nur als sanftes Relief.
const MAP_STYLE = "https://tiles.openfreemap.org/styles/positron";
const DEM_TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const SITE_R = 35;                     // Radius der Baustellenfläche in Metern, solange keine Strecke gezeichnet ist
const SITE_LAYERS = ["mach-3d", "mach-ring", "mach-label", "mach-icon", "mach-icon-text", "dr-tree", "dr-leitung", "dr-line", "dr-strasse", "dr-band", "dr-band-gruen", "dr-3d", "dr-point", "dr-zebra", "dr-zone", "dr-ern-full", "dr-ern-half", "dr-belag", "dr-rasen", "site-fill", "site-line", "site-dot", "site-label", "site-label-edge"];
const MACH_KINDS = ["bagger","mini","dumper","lkw","walze","fertiger","lader","tele","platte","maeher","allg"];
let blinkTimer = null, blinkOn = true;

/* Karte hell (Standard, wie Google Maps) oder dunkel. Die Wahl wird im Gerät gemerkt.
   Die dunkle Karte wird beim Laden umgefärbt, nie per CSS-Filter (sonst stimmen die Statusfarben nicht). */
let mapTheme = (()=>{ try{ const v = localStorage.getItem("karte"); return v === "dunkel" || v === "luftbild" || v === "landeskarte" ? v : "hell"; }catch(e){ return "hell"; } })();
const rasterTheme = () => mapTheme === "luftbild" || mapTheme === "landeskarte";      // Bild von swisstopo statt gezeichneter Karte
function styleBasemap(){ if(mapTheme === "dunkel") darkenBasemap(); else if(rasterTheme()) photoBasemap(); else lightenBasemap(); }
// Landeskarte von swisstopo (gedruckte Karte mit Höhenlinien, Wegen, Gewässern, Wald), frei ohne Schlüssel, Quellenangabe Pflicht
const TOPO_TILES = "https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg";
// Grundstücksgrenzen der amtlichen Vermessung (Kantone, über swisstopo), als durchsichtige Ebene über jeder Karte
const PARCEL_TILES = "https://wmts.geo.admin.ch/1.0.0/ch.kantone.cadastralwebmap-farbe/default/current/3857/{z}/{x}/{y}.png";
/* Luftbild: SWISSIMAGE von swisstopo (etwa 10 cm genau, frei nutzbar ohne Schlüssel, Quelle muss genannt werden).
   Darauf sieht man die echten Fahrbahnen mit Markierungen und Abbiegepfeilen. Stand der Aufnahme: einige Jahre alt möglich. */
const PHOTO_TILES = "https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg";
function photoBasemap(){
  const layers = (lmap.getStyle() || {}).layers || [];
  const first = layers.find(l => l.type === "symbol");
  const topo = mapTheme === "landeskarte";
  lmap.addSource("luftbild", { type:"raster", tiles:[topo ? TOPO_TILES : PHOTO_TILES], tileSize:256, maxzoom:topo ? 18 : 19, attribution:"© swisstopo" });
  lmap.addLayer({ id:"luftbild", type:"raster", source:"luftbild" }, first ? first.id : undefined);
  layers.forEach(l=>{                                              // Namen auf dem Foto: weiss mit dunklem Rand, gut lesbar
    if(topo && l.type === "symbol"){ try{ lmap.setLayoutProperty(l.id, "visibility", "none"); }catch(e){} return; }   // die Landeskarte hat eigene Namen
    if(l.type === "symbol" && l.layout && l.layout["text-field"]){
      try{ lmap.setPaintProperty(l.id, "text-color", "#ffffff"); lmap.setPaintProperty(l.id, "text-halo-color", "#0f1419"); }catch(e){}
    }
  });
}
// Helle Karte: Strassen weiss mit deutlichem Rand, Strassennamen dunkel, damit man sie gut findet
function lightenBasemap(){
  ((lmap.getStyle() || {}).layers || []).forEach(l=>{
    const id = l.id.toLowerCase();
    const set = (k, v)=>{ try{ lmap.setPaintProperty(l.id, k, v); }catch(e){} };
    const road = /highway|road|street|transportation|bridge|tunnel/.test(id) && !/rail|name|label|shield/.test(id);
    if(l.type === "background") set("background-color", "#eceef1");
    else if(l.type === "line" && road) set("line-color", /casing/.test(id) ? "#aeb6c0" : /path|track/.test(id) ? "#c9ced5" : "#ffffff");
    else if(l.type === "symbol" && l.layout && l.layout["text-field"] && /highway|road|street|transportation/.test(id)){
      set("text-color", "#2f3640"); set("text-halo-color", "#ffffff");
    }
  });
}
function darkenBasemap(){
  ((lmap.getStyle() || {}).layers || []).forEach(l=>{
    const id = l.id.toLowerCase();
    const set = (k, v)=>{ try{ lmap.setPaintProperty(l.id, k, v); }catch(e){} };
    if(l.type === "background") set("background-color", "#121a22");
    else if(l.type === "fill"){
      set("fill-color", /water|ocean|lake|river/.test(id) ? "#0e2231" : /park|wood|forest|grass|landcover/.test(id) ? "#15211c" : /building/.test(id) ? "#1e2731" : "#151d26");
      set("fill-outline-color", "rgba(0,0,0,0)");
    }
    else if(l.type === "line") set("line-color", /water|river/.test(id) ? "#163449" : /boundary|admin/.test(id) ? "#3a4757"
      : /casing/.test(id) ? "#0b1015" : /motorway|trunk|primary/.test(id) ? "#8592a1" : /rail/.test(id) ? "#39424d" : "#5d6b7c");   // Strassen deutlich heller als der Grund
    else if(l.type === "symbol" && l.layout && l.layout["text-field"]){
      set("text-color", /water/.test(id) ? "#4f7a99" : /highway|road|street|transportation/.test(id) ? "#c9d1d9" : "#8b98a5");
      set("text-halo-color", "#0f1419");
    }
  });
}

function rebuildMap(){
  if(!lmap) return;
  const c = lmap.getCenter();
  const cam = { center:[c.lng, c.lat], zoom:lmap.getZoom(), pitch:lmap.getPitch(), bearing:lmap.getBearing() };
  closeMachPopup();
  if(blinkTimer){ clearInterval(blinkTimer); blinkTimer = null; }
  if(drawState) endDrawing();
  try{ lmap.remove(); }catch(e){}
  lmap = null; mapReady = false; $("lmap").innerHTML = "";
  initRealMap(cam);
}
function setMapTheme(t){
  mapTheme = t;
  try{ localStorage.setItem("karte", t); }catch(e){}
  const sel = $("themeSel"); if(sel) sel.value = t;
  rebuildMap();
}

function fallbackToSketch(){
  if(blinkTimer){ clearInterval(blinkTimer); blinkTimer = null; }
  if(drawState) endDrawing();
  closeMachPopup();
  if(lmap){ try{ lmap.remove(); }catch(e){} }
  lmap = null; mapReady = false;
  $("lmap").innerHTML = "";
  $("map").classList.remove("real");
  render();
}

// Fläche um einen Punkt (Kreis aus 32 Ecken), solange keine Strecke gezeichnet ist
function circleRing(lng, lat, r){
  const dLat = r / 111320, dLng = r / (111320 * Math.cos(lat * Math.PI / 180)), pts = [];
  for(let i = 0; i <= 64; i++){ const a = i / 64 * 2 * Math.PI; pts.push([lng + dLng*Math.cos(a), lat + dLat*Math.sin(a)]); }
  return pts;
}

// Baustellen als Kartendaten: Fläche (nah), Punkt mit Schrift (weit). Farbe = schlechtester Status, Sparte nur als Buchstabe
function siteGeo(){
  const areas = [], pts = [], edge = [];
  sites.concat([DEPOT]).forEach(s=>{
    const depot = s.id === "depot";
    const st = depot ? "off" : siteStatus(s);
    const nOpen = depot ? 0 : openNeeds(s.id).length;
    const nM = machines.filter(m => loc(m) === s.id).length;
    const props = {
      id:s.id, status:st, depot, sel:selected === s.id,
      dim:!depot && !showSite(s),
      color:cssVar(STATUS_VAR[st]),
      label:(s.sparte ? spartenTag(s) + " · " : "") + s.name,
      sub:(depot ? "" : SHORT[st] + " · ") + nM + (nM === 1 ? " Maschine" : " Maschinen") + (nOpen ? " · " + nOpen + " Bedarf" : "")
    };
    props.site = s.id;
    const ber = depot ? [] : drawings.filter(d => d.site === s.id && d.kind === "bereich" && d.geom && d.geom.type === "Polygon");
    if(ber.length) ber.forEach(d => areas.push({ type:"Feature", properties:props, geometry:d.geom }));   // gezeichneter Bereich ersetzt den Kreis
    else areas.push({ type:"Feature", properties:props, geometry:{ type:"Polygon", coordinates:[circleRing(s.lng, s.lat, SITE_R)] } });
    pts.push({ type:"Feature", properties:props, geometry:{ type:"Point", coordinates:[s.lng, s.lat] } });
    let top = s.lat + (SITE_R + 3) / 110574, mid = s.lng;
    if(ber.length){
      const all = [].concat.apply([], ber.map(d => d.geom.coordinates[0]));
      top = Math.max.apply(null, all.map(p => p[1])) + 3 / 110574;
      mid = (Math.min.apply(null, all.map(p => p[0])) + Math.max.apply(null, all.map(p => p[0]))) / 2;
    }
    edge.push({ type:"Feature", properties:props, geometry:{ type:"Point", coordinates:[mid, top] } });
  });
  return { areas:{ type:"FeatureCollection", features:areas }, pts:{ type:"FeatureCollection", features:pts }, edge:{ type:"FeatureCollection", features:edge } };
}

// Maschinen stehen auf ihrer Baustelle, verteilt in einer Spirale um die Mitte (oder um den gezeichneten Bereich).
// Die Position ist nur eine Anordnung zur Übersicht, nicht der echte Standort der Maschine.
function siteCenter(s){
  const ber = drawings.find(d => d.site === s.id && d.kind === "bereich" && d.geom && d.geom.type === "Polygon");
  if(!ber) return [s.lng, s.lat];
  const ring = ber.geom.coordinates[0].slice(0, -1);
  return [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length];
}
// Position und Ausrichtung je Maschine (Spirale um die Mitte, etwa 11 m Abstand, Richtung fest je Maschine)
function machinePositions(){
  const out = new Map();
  sites.concat([DEPOT]).forEach(s=>{
    const ms = machines.filter(m => loc(m) === s.id).sort((a, b) => String(a.name).localeCompare(String(b.name), "de"));
    const [cx, cy] = siteCenter(s);
    const kx = 111320 * Math.cos(cy * Math.PI / 180), ky = 110574;
    ms.forEach((m, i)=>{
      const r = 11 * Math.sqrt(i + 1), a = (i + 1) * 2.39996;            // Sonnenblumen-Spirale
      let h = 0; String(m.id).split("").forEach(c => { h = (h * 31 + c.charCodeAt(0)) % 360; });
      const own = m.pos && s !== DEPOT;                                  // von Hand gesetzter Standort gewinnt
      out.set(String(m.id), { pos:own ? [m.pos[0], m.pos[1]] : [cx + r * Math.cos(a) / kx, cy + r * Math.sin(a) / ky], heading:h * Math.PI / 180, site:s.id, kx, ky, own });
    });
  });
  return out;
}
const machLabel = m => m.name + (m.status === "broken" ? "\nDefekt" : m.status === "waiting" ? "\n" + (m.reason.indexOf("Diesel") === 0 ? "Diesel fehlt" : "Material fehlt") : "");
const STATUS_RANK = { broken:3, waiting:2, running:1, off:0 };
/* Wie hoch die Schrift über dem Modell stehen muss (Meter): Höhe plus halbe Tiefe, so wie man sie schräg von oben sieht */
const liftCache = {};
function machLift(kind){
  if(liftCache[kind] == null){
    let top = 0, rad = 0;
    (MACH3D[kind] || MACH3D.allg).forEach(([x0, x1, y0, y1, , t])=>{
      top = Math.max(top, t);
      rad = Math.max(rad, Math.hypot(x0, y0), Math.hypot(x1, y1), Math.hypot(x0, y1), Math.hypot(x1, y0));
    });
    liftCache[kind] = Math.round((top * 0.9 + rad * 0.55 + 0.6) * 10) / 10;
  }
  return liftCache[kind];
}
function machineGeo(pos){
  pos = pos || machinePositions();
  return { type:"FeatureCollection", features:machines.filter(m => pos.has(String(m.id))).map(m=>{
    const p = pos.get(String(m.id)), k = machKind(m.typ);
    return { type:"Feature", geometry:{ type:"Point", coordinates:p.pos },
      properties:{ id:String(m.id), site:p.site, status:m.status, rank:STATUS_RANK[m.status] || 0, lift:machLift(k),
                   img:"mi-" + k + "-" + m.status, dim:!showSparte(m.sparte), label:machLabel(m) } };
  }) };
}
/* 3D-Modelle der Maschinen aus Blöcken in echter Grösse (Meter): [vorne von, bis, links von, bis, unten, oben, Farbe].
   Farben neutral (nie Statusfarben), der Status steht im Ring am Boden und in der Schrift. */
const M3 = { body:"#e3e7eb", body2:"#b4bdc6", dark:"#30363d", cab:"#2d4a63", arm:"#cfd6dd", tool:"#4b525a", box:"#c3cad2", seat:"#23272c", steel:"#8a949e" };
// Pfosten eines Schutzdachs (vier dünne Säulen) als Blöcke
const posts = (x0, x1, y0, y1, b, t) => [[x0, x0 + 0.08, y0, y0 + 0.08, b, t, "dark"], [x1 - 0.08, x1, y0, y0 + 0.08, b, t, "dark"],
  [x0, x0 + 0.08, y1 - 0.08, y1, b, t, "dark"], [x1 - 0.08, x1, y1 - 0.08, y1, b, t, "dark"]];
const MACH3D = {
  bagger:[[-2.25,2.25,0.9,1.5,0,0.9,"dark"],[-2.25,2.25,-1.5,-0.9,0,0.9,"dark"],[-1.3,1.3,-0.9,0.9,0.5,1.0,"dark"],
          [-2.2,1.0,-1.25,1.25,1.0,1.25,"body2"],[-2.0,-0.3,-1.25,0,1.25,2.2,"body"],[-2.35,-1.9,-1.25,1.25,1.0,2.15,"body2"],
          [0,1.15,0.25,1.2,1.25,3.0,"cab"],[-0.05,1.2,0.2,1.25,3.0,3.15,"body"],
          [1.0,1.8,-0.4,0.1,1.4,2.0,"body"],[1.8,2.6,-0.4,0.1,2.0,2.7,"body"],[2.6,3.6,-0.4,0.1,2.55,3.05,"body"],[3.6,4.3,-0.4,0.1,2.4,2.9,"body"],
          [4.3,4.7,-0.33,0.03,0.75,2.9,"arm"],[4.25,5.25,-0.65,0.35,0,0.8,"tool"]],
  mini:[[-0.85,0.85,0.4,0.7,0,0.42,"dark"],[-0.85,0.85,-0.7,-0.4,0,0.42,"dark"],[0.85,1.0,-0.75,0.75,0,0.42,"body2"],
        [-0.9,0.55,-0.65,0.65,0.45,1.05,"body"],[-0.2,0.35,-0.05,0.45,1.05,1.4,"seat"]].concat(posts(-0.35, 0.5, -0.3, 0.55, 1.05, 2.25),
        [[-0.4,0.55,-0.35,0.6,2.25,2.35,"body"],[0.55,1.0,-0.3,-0.05,0.9,1.4,"body"],[1.0,1.5,-0.3,-0.05,1.3,1.6,"body"],[1.5,1.7,-0.28,-0.08,0.35,1.6,"arm"],[1.5,2.0,-0.42,0.08,0,0.4,"tool"]]),
  dumper:[[0.55,1.45,0.72,1.17,0,1.15,"dark"],[0.55,1.45,-1.17,-0.72,0,1.15,"dark"],[-1.6,-0.7,0.72,1.17,0,1.15,"dark"],[-1.6,-0.7,-1.17,-0.72,0,1.15,"dark"],
          [-1.7,1.6,-0.65,0.65,0.45,0.95,"dark"],[0.2,2.0,-0.95,0.95,0.95,1.85,"body"],[0.3,1.9,-0.85,0.85,1.85,1.9,"tool"],
          [-1.85,-0.6,-0.62,0.62,0.95,1.6,"body"],[-0.6,-0.2,-0.3,0.3,0.95,1.35,"seat"]].concat(posts(-0.97, -0.83, -0.62, 0.62, 0.95, 2.3),
          [[-0.97,-0.83,-0.62,0.62,2.3,2.42,"dark"]]),
  lkw:[[-4.0,3.9,-0.5,0.5,0.5,1.1,"dark"],[2.5,3.5,0.8,1.25,0,1.1,"dark"],[2.5,3.5,-1.25,-0.8,0,1.1,"dark"],[-3.5,-1.1,0.8,1.25,0,1.1,"dark"],[-3.5,-1.1,-1.25,-0.8,0,1.1,"dark"],
       [2.1,4.0,-1.23,1.23,1.1,3.05,"body"],[3.92,4.04,-1.1,1.1,2.1,2.9,"cab"],[-4.0,2.0,-1.23,1.23,1.25,2.6,"box"],[-3.9,1.9,-1.13,1.13,2.6,2.65,"tool"]],
  walze:[[1.0,1.9,-0.85,0.85,0,1.2,"steel"],[-1.9,-1.0,-0.85,0.85,0,1.2,"steel"],[1.0,1.9,-0.92,0.92,1.2,1.45,"body2"],[-1.9,-1.0,-0.92,0.92,1.2,1.45,"body2"],
         [-1.0,1.0,-0.75,0.75,0.4,1.55,"body"],[-0.5,0.4,-0.6,0.6,1.55,1.75,"dark"],[-0.35,0.1,-0.25,0.25,1.75,2.15,"seat"]].concat(posts(-0.65, 0.65, -0.72, 0.72, 1.55, 2.85),
         [[-0.68,0.68,-0.75,0.75,2.85,2.95,"body"]]),
  fertiger:[[-1.3,1.7,0.8,1.25,0,0.7,"dark"],[-1.3,1.7,-1.25,-0.8,0,0.7,"dark"],[-1.5,1.6,-1.2,1.2,0.7,1.9,"body"],
            [1.6,3.0,-1.5,1.5,0.6,1.45,"body2"],[1.7,2.9,-1.35,1.35,1.4,1.46,"tool"],[-2.9,-1.9,-1.75,1.75,0,0.6,"tool"],
            [-1.9,-0.4,-1.2,1.2,1.9,2.05,"dark"]].concat(posts(-2.0, -0.2, -1.3, 1.3, 2.05, 3.0), [[-2.05,-0.15,-1.35,1.35,3.0,3.12,"body"]]),
  lader:[[0.6,1.6,0.7,1.3,0,1.5,"dark"],[0.6,1.6,-1.3,-0.7,0,1.5,"dark"],[-2.2,-1.2,0.7,1.3,0,1.5,"dark"],[-2.2,-1.2,-1.3,-0.7,0,1.5,"dark"],
         [-2.75,-0.5,-0.85,0.85,0.6,1.95,"body"],[-2.95,-2.6,-1.0,1.0,0.5,1.5,"body2"],[-0.3,1.6,-0.55,0.55,0.5,1.1,"dark"],
         [-1.0,0.3,-0.7,0.7,1.6,3.15,"cab"],[-1.05,0.35,-0.75,0.75,3.15,3.28,"body"],
         [0.3,2.4,-0.72,-0.5,1.0,1.4,"arm"],[0.3,2.4,0.5,0.72,1.0,1.4,"arm"],[2.3,3.3,-1.25,1.25,0,1.0,"tool"]],
  tele:[[0.8,1.9,0.7,1.2,0,1.2,"dark"],[0.8,1.9,-1.2,-0.7,0,1.2,"dark"],[-1.9,-0.8,0.7,1.2,0,1.2,"dark"],[-1.9,-0.8,-1.2,-0.7,0,1.2,"dark"],
        [-2.0,2.0,-0.88,0.88,0.6,1.35,"body"],[-0.6,1.0,0.1,0.88,1.35,2.75,"cab"],[-0.65,1.05,0.05,0.93,2.75,2.88,"body"],
        [-1.8,-0.2,-0.6,-0.15,1.6,2.2,"body"],[-0.2,1.5,-0.6,-0.15,2.0,2.6,"body"],[1.5,3.2,-0.55,-0.2,2.4,3.0,"arm"],[3.2,4.3,-0.55,-0.2,2.8,3.3,"arm"],
        [4.3,4.45,-0.6,0.6,2.4,3.3,"dark"],[4.45,5.4,-0.5,0.5,2.4,2.5,"tool"]],
  platte:[[-0.45,0.45,-0.3,0.3,0,0.25,"tool"],[-0.25,0.25,-0.2,0.2,0.25,0.7,"body"],[-1.0,-0.3,-0.2,0.2,0.85,0.95,"dark"]],
  maeher:[[0.4,1.4,-0.65,0.65,0,0.3,"tool"],[-0.9,0.5,-0.45,0.45,0.25,0.9,"body"],[-0.6,-0.2,-0.25,0.25,0.9,1.35,"seat"],
          [-0.95,-0.45,0.45,0.7,0,0.65,"dark"],[-0.95,-0.45,-0.7,-0.45,0,0.65,"dark"]],
  allg:[[-1.8,1.8,-0.95,0.95,0.6,1.7,"body"],[-1.3,0.1,-0.8,0.8,1.7,2.95,"cab"],[-1.35,0.15,-0.85,0.85,2.95,3.08,"body"],
        [0.8,1.8,0.75,1.2,0,1.3,"dark"],[0.8,1.8,-1.2,-0.75,0,1.3,"dark"],[-1.8,-0.8,0.75,1.2,0,1.3,"dark"],[-1.8,-0.8,-1.2,-0.75,0,1.3,"dark"]]
};
function mach3dGeo(pos){
  pos = pos || machinePositions();
  const feats = [];
  machines.forEach(m=>{
    const p = pos.get(String(m.id)); if(!p) return;
    const parts = MACH3D[machKind(m.typ)] || MACH3D.allg, c = Math.cos(p.heading), sn = Math.sin(p.heading), dim = !showSparte(m.sparte);
    const toLL = (x, y) => [p.pos[0] + (x * c - y * sn) / p.kx, p.pos[1] + (x * sn + y * c) / p.ky];
    let rad = 0;
    parts.forEach(([x0, x1, y0, y1, base, top, col])=>{
      const ring = [toLL(x0, y0), toLL(x1, y0), toLL(x1, y1), toLL(x0, y1), toLL(x0, y0)];
      rad = Math.max(rad, Math.hypot(x0, y0), Math.hypot(x1, y1), Math.hypot(x0, y1), Math.hypot(x1, y0));
      feats.push({ type:"Feature", geometry:{ type:"Polygon", coordinates:[ring] },
        properties:{ mid:String(m.id), site:p.site, part:true, base, top, color:dim ? "#4b525b" : M3[col] } });
    });
    // Ring am Boden in der Statusfarbe
    const r = rad + 1, ring = [];
    for(let i = 0; i <= 28; i++){ const a = i / 28 * 2 * Math.PI; ring.push([p.pos[0] + r * Math.cos(a) / p.kx, p.pos[1] + r * Math.sin(a) / p.ky]); }
    feats.push({ type:"Feature", geometry:{ type:"LineString", coordinates:ring },
      properties:{ mid:String(m.id), site:p.site, ring:true, status:m.status, color:cssVar(STATUS_VAR[m.status]), dim } });
  });
  return { type:"FeatureCollection", features:feats };
}

/* Fenster mit den Angaben zur Maschine (beim Antippen auf der Karte oder aus der Tabelle). Nur textContent. */
function machineInfo(m){
  const box = el("div", "mpop");
  box.appendChild(el("strong", "", m.name));
  box.appendChild(el("div", "muted", [m.typ, m.sparte ? SPARTEN[m.sparte] : ""].filter(Boolean).join(" · ")));
  const st = el("div", "st");
  st.appendChild(el("span", "dot " + m.status));
  st.appendChild(el("span", "", m.status === "waiting" ? m.reason : LABEL[m.status]));
  box.appendChild(st);
  const who = reportedBy(m); if(who) box.appendChild(el("div", "muted", who));
  const s = m.site ? findSite(m.site) : null;
  box.appendChild(el("div", "muted", m.site ? "Baustelle: " + (s ? s.name : "gelöscht") : "Im Werkhof"));
  if(m.site && m.pos){
    const t = m.posAt ? new Date(m.posAt) : null;
    box.appendChild(el("div", "muted small", "Standort von Hand gesetzt" + (m.posBy ? " von " + m.posBy : "") + (t && !isNaN(t) ? ", " + needTime(m.posAt) : "") + " (keine Ortung)."));
  }else box.appendChild(el("div", "muted small", m.site ? "Platz auf der Karte: nur angeordnet, nicht der echte Standort." : "Im Werkhof: fester Platz."));
  const b = el("button", "", m.site ? "Zur Baustelle" : "Zum Werkhof"); b.type = "button"; b.id = "popGo";
  b.onclick = ()=>{ selectSite(loc(m)); flashMachine(m); const d = $("detail"); if(d && d.scrollIntoView) d.scrollIntoView({ behavior:"smooth", block:"start" }); };
  box.appendChild(b);
  if(m.site && (!LIVE || posOk)){
    const pl = el("button", "", m.pos ? "Standort verschieben" : "Standort setzen"); pl.type = "button"; pl.id = "popPlace";
    pl.onclick = ()=>startPlaceMachine(m);
    box.appendChild(pl);
    if(m.pos){
      const au = el("button", "", "Automatisch anordnen"); au.type = "button"; au.id = "popAuto";
      au.onclick = ()=>setMachinePos(m, null);
      box.appendChild(au);
    }
  }
  return box;
}
/* Standort einer Maschine auf der Baustelle, von Hand auf der Karte gesetzt (pos = [Längengrad, Breitengrad]), oder gelöscht
   (null = wieder automatisch angeordnet). Kein GPS, keine Ortung. Name und Zeit setzt in Live die Datenbank (Trigger machines_pos),
   die den Standort auch löscht, wenn die Maschine die Baustelle wechselt. Höchstens POS_MAX Meter vom Punkt der Baustelle.
   Nur im Modus 3D (Karte), darum hier und nicht in datenbank.js (spart Speicher im Modus Leicht). */
const POS_MAX = 3000;
async function setMachinePos(m, pos){
  const s = m.site ? findSite(m.site) : null;
  if(!s){ toast("Einen Standort gibt es nur auf einer Baustelle, nicht im Werkhof.", true); return false; }
  if(pos){
    pos = [Math.round(pos[0] * 1e7) / 1e7, Math.round(pos[1] * 1e7) / 1e7];
    const d = Math.hypot((pos[0] - s.lng) * 111320 * Math.cos(s.lat * Math.PI / 180), (pos[1] - s.lat) * 110574);
    if(!(d <= POS_MAX)){ toast("Zu weit von der Baustelle entfernt (über 3 km). Standort nicht gesetzt.", true); return false; }
  }
  if(LIVE){
    if(!posOk){ toast("Standort: " + UPDATE_HINWEIS, true); return false; }
    const r = await sb.from("machines").update({ pos_lat:pos ? pos[1] : null, pos_lng:pos ? pos[0] : null }).eq("id", m.id).select();
    if(r.error){ toast("Standort nicht gespeichert: " + r.error.message, true); return false; }
    if(!r.data || !r.data.length){ toast("Standort nicht gespeichert.", true); return false; }
    const n = mapMachine(r.data[0]);
    if(!n.pos) m.pos = null;
    Object.assign(m, n);
  }else{
    m.pos = pos;
    if(pos){ m.posBy = "Demo"; m.posAt = new Date().toISOString(); }
  }
  addLog(m.name + (pos ? ": Standort auf der Karte gesetzt" : ": Standort gelöscht, wieder automatisch angeordnet") + where(m));
  render();
  return true;
}

// Standort setzen: blaue Leiste, dann ein Tipp auf die Karte, wo die Maschine steht
function startPlaceMachine(m){
  if(!lmap || !mapReady || !m.site) return;
  closeMachPopup();
  if(drawState && typeof endDrawing === "function") endDrawing();
  const bar = $("pickBar"), txt = bar.querySelector("span"), old = txt.textContent;
  txt.textContent = "Tippe auf die Karte, wo " + m.name + " steht.";
  bar.hidden = false; $("map").classList.add("picking");
  const done = ()=>{ txt.textContent = old; pickAbort = null; };
  pickAbort = done;
  pickCb = async (la, ln)=>{ done(); if(await setMachinePos(m, [ln, la])) showMachinePopup(m); };
}
function closeMachPopup(){ if(machPopup){ try{ machPopup.remove(); }catch(e){} } machPopup = null; popupMid = null; }
function showMachinePopup(m){
  if(!lmap || !mapReady || !maplibregl.Popup) return;
  const p = machinePositions().get(String(m.id)); if(!p) return;
  closeMachPopup();
  popupMid = String(m.id);
  machPopup = new maplibregl.Popup({ closeButton:true, maxWidth:"260px", offset:14, className:"machpopup" })
    .setLngLat(p.pos).setDOMContent(machineInfo(m)).addTo(lmap);
  if(machPopup.on) machPopup.on("close", ()=>{ if(popupMid === String(m.id)){ machPopup = null; popupMid = null; } });
}
function drawingGeo(){
  return { type:"FeatureCollection", features:drawings.filter(d => d.kind !== "bereich" && DRAW_KINDS[d.kind] && d.geom && !(drawState && drawState.edit === d.id)).map(d=>{
    const site = findSite(d.site);
    const half = d.seite === "links" || d.seite === "rechts";
    return { type:"Feature", geometry:d.geom, properties:{ id:d.id, drw:true, site:d.site, kind:d.kind, color:DRAW_KINDS[d.kind].color || "#a7b1bc", bw:roadWidth(d),
      w:half ? 0.5 : 1, off:d.seite === "rechts" ? 1 : d.seite === "links" ? -1 : 0, dir:dirOf(d) ? (d.richtung === "hin" ? 1 : -1) : 0,
      text:DRAW_KINDS[d.kind].t.replace(/ \/.*$/, "") + drawingExtra(d), dim:!!(site && !showSite(site)) } };
  }) };
}
function previewGeo(){
  const f = [];
  if(drawState){
    const k = DRAW_KINDS[drawState.kind], g = k.g, pts = drawPts(drawState);
    if(!snapsTo(drawState, k)) drawState.pts.forEach((p, i) => f.push({ type:"Feature", properties:{ sel:drawState.sel === i }, geometry:{ type:"Point", coordinates:p } }));
    const sd = drawState.seite;
    if(g !== "point" && pts.length >= 2) f.push({ type:"Feature", properties:{ band:!!k.snap, w:sd === "beide" ? 1 : 0.5, off:sd === "rechts" ? 1 : sd === "links" ? -1 : 0, bw:roadWidth(drawState) },
      geometry:{ type:"LineString", coordinates:g === "area" && pts.length >= 3 ? pts.concat([pts[0]]) : pts } });
    (drawState.taps || []).forEach(p => f.push({ type:"Feature", properties:{ tap:true }, geometry:{ type:"Point", coordinates:p } }));
    if(g === "area" && pts.length >= 3) f.push({ type:"Feature", properties:{}, geometry:{ type:"Polygon", coordinates:[pts.concat([pts[0]])] } });
  }
  return { type:"FeatureCollection", features:f };
}

/* Linien in Metern versetzen (für Bänder entlang einer Linie): örtliche Projektion um den ersten Punkt, Gehrung an den Ecken
   (höchstens doppelt so weit, damit spitze Ecken nicht ausfransen). off > 0 = rechts in Linienrichtung. */
function toXY(coords){
  const x0 = coords[0][0], y0 = coords[0][1], kx = 111320 * Math.cos(y0 * Math.PI / 180), ky = 110574;
  return { P:coords.map(c => [(c[0] - x0) * kx, (c[1] - y0) * ky]), back:q => [Math.round((x0 + q[0] / kx) * 1e7) / 1e7, Math.round((y0 + q[1] / ky) * 1e7) / 1e7] };
}
function offsetXY(P, off){
  const n = P.length, out = [];
  const nrm = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); return L ? [dy / L, -dx / L] : null; };
  for(let i = 0; i < n; i++){
    let n1 = i > 0 ? nrm(P[i-1], P[i]) : null, n2 = i < n - 1 ? nrm(P[i], P[i+1]) : null;
    n1 = n1 || n2 || [0, 0]; n2 = n2 || n1;
    let mx = n1[0] + n2[0], my = n1[1] + n2[1]; const ml = Math.hypot(mx, my);
    if(ml < 1e-9){ mx = n1[0]; my = n1[1]; } else { mx /= ml; my /= ml; }
    const k = 1 / Math.max(mx * n1[0] + my * n1[1], 0.5);
    out.push([P[i][0] + mx * off * k, P[i][1] + my * off * k]);
  }
  return out;
}
// Band zwischen zwei Abständen von der Linie als Fläche (Ring)
function stripRing(T, a, b, part){
  const P = part || T.P, A = offsetXY(P, a), B = offsetXY(P, b).reverse(), ring = A.concat(B).map(T.back);
  ring.push(ring[0]);
  return ring;
}
// Stück der Linie von s bis e Meter (für die gestrichelte Mittellinie)
function subXY(P, s, e){
  const out = []; let acc = 0;
  for(let i = 1; i < P.length; i++){
    const a = P[i-1], b = P[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if(L && acc + L >= s && acc <= e){
      const t0 = Math.max(0, (s - acc) / L), t1 = Math.min(1, (e - acc) / L);
      if(!out.length) out.push([a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0]);
      out.push([a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1]);
    }
    acc += L;
    if(acc > e) break;
  }
  return out;
}
const pathLen = P => P.reduce((a, p, i) => i ? a + Math.hypot(p[0] - P[i-1][0], p[1] - P[i-1][1]) : 0, 0);
/* Gezeichnete Strassen ab Zoom 16 als flaches 3D-Band in der gezeichneten Breite (Fahrbahn, ohne Angabe 6 m), mit Randstein,
   Teilen aus dem Querschnitt (Velostreifen auf der Fahrbahn, Trottoir und Grünstreifen erhöht) und gestrichelter Mittellinie
   (nur bei beiden Fahrtrichtungen und mindestens 4.5 m Breite). Farben neutral, nie Statusfarben. Nur eine Skizze. */
const BAND = { fahrbahn:{ h:0.04, c:"#3f454c" }, velo:{ h:0.045, c:"#4e4a57" }, rand:{ h:0.15, c:"#d8d4cc" }, trottoir:{ h:0.12, c:"#bdb7ad" },
               gruen:{ h:0.1, c:"#6f7f4c" }, mark:{ h:0.05, c:"#f4f4f2" } };
const BAND_DIM = "#4b525b";
// Neu rechnen nur, wenn sich eine Strasse geändert hat (render läuft oft)
let roadBandLast = "";
function roadBandKey(){
  return drawings.filter(d => d.kind === "strasse" && d.geom && d.geom.coordinates).map(d=>{
    const site = findSite(d.site), c = d.geom.coordinates;
    return [d.id, c.length, c.reduce((a, p) => a + p[0] * 7 + p[1] * 13, 0), d.breite, JSON.stringify(d.querschnitt), d.richtung, !!(site && !showSite(site)), drawState && drawState.edit === d.id].join(":");
  }).join("|");
}
function roadBandGeo(){
  const out = [];
  drawings.forEach(d=>{
    if(d.kind !== "strasse" || !d.geom || d.geom.type !== "LineString" || (d.geom.coordinates || []).length < 2 || (drawState && drawState.edit === d.id)) return;
    const site = findSite(d.site), dim = !!(site && !showSite(site)), T = toXY(d.geom.coordinates), half = roadWidth(d) / 2;
    const push = (t, a, b, part) => out.push({ type:"Feature", geometry:{ type:"Polygon", coordinates:[stripRing(T, a, b, part)] },
      properties:{ id:d.id, drw:true, site:d.site, t, base:0, top:BAND[t].h, color:dim ? BAND_DIM : BAND[t].c } });
    push("fahrbahn", -half, half);
    const q = d.querschnitt || { links:[], rechts:[] };
    [[1, q.rechts], [-1, q.links]].forEach(([sg, parts])=>{
      let cur = half, low = true;
      parts.forEach(x=>{
        const raised = x.t !== "velo";
        if(raised && low){ push("rand", sg * cur, sg * (cur + 0.15)); push(x.t, sg * (cur + 0.15), sg * (cur + x.b)); }
        else {
          push(x.t, sg * cur, sg * (cur + x.b));
          if(x.t === "velo") push("mark", sg * (cur - 0.06), sg * (cur + 0.06));            // Linie zwischen Fahrbahn und Velostreifen
        }
        low = !raised; cur += x.b;
      });
      if(low) push("rand", sg * cur, sg * (cur + 0.15));                                     // Randstein am Rand der Fahrbahn
    });
    if(d.richtung !== "hin" && d.richtung !== "her" && half * 2 >= 4.5){
      const L = pathLen(T.P);
      for(let s0 = 1.5; s0 < L - 1 && out.length < 6000; s0 += 6){
        const part = subXY(T.P, s0, Math.min(L, s0 + 3));
        if(part.length >= 2) push("mark", -0.06, 0.06, part);
      }
    }
  });
  return { type:"FeatureCollection", features:out };
}

/* ===== Kleine 3D-Modelle auf der Karte aus Blöcken in Metern (Strassenausstattung, Zeichnungen) =====
   Teil: { b:[quer von, bis, längs von, bis], z:[unten, oben], c:Farbe } oder rund { r:Radius, z, c } (Achteck).
   rot = Drehung in Grad (0 = längs nach Norden, im Uhrzeigersinn). Farben neutral, nie Statusfarben. */
function blockRing(c, u0, u1, v0, v1, rot){
  const a = (rot || 0) * Math.PI / 180, kx = 111320 * Math.cos(c[1] * Math.PI / 180), ky = 110574;
  const fx = Math.sin(a), fy = Math.cos(a), rx = Math.cos(a), ry = -Math.sin(a);
  const pt = (u, v) => [Math.round((c[0] + (u * rx + v * fx) / kx) * 1e8) / 1e8, Math.round((c[1] + (u * ry + v * fy) / ky) * 1e8) / 1e8];
  return [pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1), pt(u0, v0)];
}
function roundRing(c, r){
  const kx = 111320 * Math.cos(c[1] * Math.PI / 180), ky = 110574, out = [];
  for(let i = 0; i <= 8; i++){ const a = (i % 8) / 8 * 2 * Math.PI; out.push([c[0] + r * Math.cos(a) / kx, c[1] + r * Math.sin(a) / ky]); }
  return out;
}
function partsAt(c, parts, rot, props, out){
  parts.forEach(p => out.push({ type:"Feature", geometry:{ type:"Polygon", coordinates:[p.r ? roundRing(c, p.r) : blockRing(c, p.b[0], p.b[1], p.b[2], p.b[3], rot)] },
    properties:Object.assign({ base:p.z[0], top:p.z[1], color:p.c }, props) }));
}
// Baum: Stamm und Krone aus zwei Achtecken (Höhe h und Kronendurchmesser k in Metern)
function treeParts(h, k){
  h = h > 0 ? h : 8; k = k > 0 ? k : 5;
  const t = Math.min(h * 0.4, Math.max(1, h * 0.3)), mid = t + (h - t) * 0.62;
  return [{ r:Math.max(0.1, Math.min(0.5, k * 0.05)), z:[0, mid], c:"#6b4f36" }, { r:k / 2, z:[t, mid], c:"#5f7a3e" }, { r:k / 2 * 0.62, z:[mid, h], c:"#6f8c4a" }];
}
const SIGN3 = [{ b:[-0.04, 0.04, -0.04, 0.04], z:[0, 2.1], c:"#7d8792" }, { b:[-0.35, 0.35, -0.03, 0.03], z:[2.0, 2.7], c:"#f2f4f6" }];
// Strassenausstattung aus OpenStreetMap (ab Zoom 17): Lampe 8 m, Ampel (ohne farbige Lichter), Signal, Hydrant, Schachtdeckel,
// Haltestelle mit Dach, Baum. Hydrant bewusst grau, nicht rot (Rot ist "defekt").
const OSM3D = {
  lampe:[{ b:[-0.08, 0.08, -0.08, 0.08], z:[0, 8], c:"#5b6470" }, { b:[-0.05, 0.05, 0, 1.6], z:[7.75, 7.9], c:"#5b6470" }, { b:[-0.22, 0.22, 1.2, 1.9], z:[7.55, 7.8], c:"#e8e2c8" }],
  ampel:[{ b:[-0.07, 0.07, -0.07, 0.07], z:[0, 3.4], c:"#4b525a" }, { b:[-0.18, 0.18, -0.13, 0.13], z:[2.2, 3.3], c:"#23272c" }],
  stop:SIGN3, vortritt:SIGN3,
  hydrant:[{ r:0.16, z:[0, 0.75], c:"#8b95a1" }, { r:0.1, z:[0.75, 0.92], c:"#5b6470" }],
  schacht:[{ r:0.35, z:[0, 0.03], c:"#3a3f45" }],
  bus:[{ b:[-1.6, 1.6, -0.8, 0.8], z:[2.3, 2.45], c:"#9aa5b1" }, { b:[-1.6, 1.6, 0.7, 0.8], z:[0, 2.3], c:"#b9cbd8" },
       { b:[-1.6, -1.5, -0.8, -0.7], z:[0, 2.3], c:"#5b6470" }, { b:[1.5, 1.6, -0.8, -0.7], z:[0, 2.3], c:"#5b6470" },
       { b:[1.85, 1.92, -0.04, 0.04], z:[0, 2.6], c:"#7d8792" }, { b:[1.68, 2.1, -0.03, 0.03], z:[2.2, 2.6], c:"#f2f4f6" }],
  baum:treeParts(8, 5)
};
let osm3dCount = 0;
// Nur die Ausstattung im Ausschnitt (mit Rand), nur ab Zoom 16.5 und nur, was unter "Ebenen" an ist: bleibt klein
function osm3dGeo(){
  const out = [];
  osm3dCount = 0;
  if(!lmap || !mapReady || lmap.getZoom() < 16.5) return { type:"FeatureCollection", features:out };
  const b = lmap.getBounds(), w = b.getWest(), e = b.getEast(), n = b.getNorth(), so = b.getSouth(), mx = (e - w) * 0.25, my = (n - so) * 0.25;
  for(const f of osmFeat){
    const k = f.properties.k, parts = OSM3D[k];
    if(!parts || !infoOn[OSM_INFO[k]]) continue;
    const c = f.geometry.coordinates;
    if(c[0] < w - mx || c[0] > e + mx || c[1] < so - my || c[1] > n + my) continue;
    partsAt(c, parts, 0, { k }, out);
    osm3dCount++;
    if(out.length > 6000) break;
  }
  return { type:"FeatureCollection", features:out };
}
function osm3dRefresh(){ const src = lmap && mapReady && lmap.getSource("osm-3d"); if(src) src.setData(osm3dGeo()); }

/* Gezeichnete Strassenausstattung als 3D-Modell (ab Zoom 16): Leitplanke mit Pfosten alle 2 m, Randstein, Pfosten,
   Fussgängerstreifen als weisse Streifen auf der Fahrbahn, Tafel am Anfang einer Tempo-30-Zone. */
const DRAW3D = {
  leitplanke:(d, T, push)=>{
    push(stripRing(T, -0.05, 0.05), 0.45, 0.75, "#b9c2cc");
    const L = pathLen(T.P);
    for(let m = 0; m <= L && m < 500; m += 2){ const at = alongXY(T.P, Math.max(0.01, Math.min(m, L - 0.01))); if(at) push(blockRing(T.back(at.p), -0.06, 0.06, -0.06, 0.06, at.rot), 0, 0.75, "#7d8792"); }
  },
  randstein:(d, T, push) => push(stripRing(T, -0.075, 0.075), 0, 0.15, "#d8d4cc"),
  fussgaenger:(d, T, push)=>{
    const L = pathLen(T.P);
    for(let s0 = 0.25; s0 < L && s0 < 60; s0 += 1){ const part = subXY(T.P, s0, Math.min(L, s0 + 0.5)); if(part.length >= 2) push(stripRing(T, -2, 2, part), 0, 0.06, "#f4f4f2"); }
  },
  pfosten:(d, c, push)=>{ [[0, 0.72, "#f2f4f6"], [0.72, 0.9, "#26303b"], [0.9, 1.0, "#f2f4f6"]].forEach(([b, t, col]) => push(blockRing(c, -0.06, 0.06, -0.06, 0.06, 0), b, t, col)); },
  tempo30:(d, ring, push)=>{ const c = ring[0]; push(blockRing(c, -0.04, 0.04, -0.04, 0.04, 0), 0, 2.2, "#7d8792"); push(blockRing(c, -0.35, 0.35, -0.03, 0.03, 0), 2.0, 2.75, "#f2f4f6"); },
  // Gartenbau: Baum in eingetragener Höhe und Krone, Mauer, Zaun (Pfosten alle 2.5 m, zwei Latten), Treppe (Stufen von etwa 17 cm,
  // von unten nach oben gezeichnet), Gartenweg 1.2 m, Teich mit Steinrand, Flächen mit Höhe (Aufschüttung als Block, Böschung abgestuft,
  // Aushub als dunkle Fläche: die Karte kann nicht unter den Boden zeichnen, die Tiefe steht in der Schrift)
  baum:(d, c, push) => treeParts(d.hoehe, d.krone).forEach(p => push(roundRing(c, p.r), p.z[0], p.z[1], p.c)),
  mauer:(d, T, push) => push(stripRing(T, -0.15, 0.15), 0, d.hoehe > 0 ? d.hoehe : 1, "#b5aea2"),
  zaun:(d, T, push)=>{
    const h = d.hoehe > 0 ? d.hoehe : 1.2, L = pathLen(T.P);
    for(let m = 0; m <= L && m < 1000; m += 2.5){ const at = alongXY(T.P, Math.max(0.01, Math.min(m, L - 0.01))); if(at) push(blockRing(T.back(at.p), -0.05, 0.05, -0.05, 0.05, at.rot), 0, h, "#6f5a42"); }
    push(stripRing(T, -0.02, 0.02), h * 0.78, h * 0.86, "#8a6f4e"); push(stripRing(T, -0.02, 0.02), h * 0.3, h * 0.38, "#8a6f4e");
  },
  treppe:(d, T, push)=>{
    const h = d.hoehe > 0 ? d.hoehe : 1, L = pathLen(T.P), n = Math.max(1, Math.min(60, Math.round(h / 0.17)));
    for(let i = 0; i < n; i++){ const part = subXY(T.P, L * i / n, L * (i + 1) / n); if(part.length >= 2) push(stripRing(T, -0.75, 0.75, part), 0, h * (i + 1) / n, i % 2 ? "#c9c2b6" : "#bdb6aa"); }
  },
  gartenweg:(d, T, push) => push(stripRing(T, -0.6, 0.6), 0, 0.03, "#c8b99a"),
  teich:(d, ring, push)=>{
    const T = toXY(ring), h = d.hoehe;
    if(h > 0) push(ring, 0, h, "#4f86b5"); else push(ring, 0, 0.02, h < 0 ? "#3b5f80" : "#4f86b5");
    push(stripRing(T, -0.2, 0.2), 0, (h > 0 ? h : 0) + 0.15, "#9a948a");
  },
  rasen:(d, ring, push) => areaHoehe(d, ring, push, "#7f9a52"),
  beet:(d, ring, push) => areaHoehe(d, ring, push, "#8b6a4a"),
  belag:(d, ring, push) => areaHoehe(d, ring, push, "#a7b1bc"),
  boeschung:(d, ring, push) => areaHoehe(d, ring, push, "#a39361", true)
};
function areaHoehe(d, ring, push, color, steps){
  const h = d.hoehe;
  if(!h) return;                                                       // ohne Höhe flach (Fläche auf der Karte genügt)
  if(h < 0){ push(ring, 0, 0.02, "#4a4239"); push(stripRing(toXY(ring), -0.1, 0.1), 0, 0.06, "#8a7a62"); return; }
  if(!steps){ push(ring, 0, h, color); return; }
  // Böschung: vier Stufen, jede näher zur Mitte (etwa wie ein Hang)
  const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length, cy = ring.reduce((a, p) => a + p[1], 0) / ring.length;
  for(let i = 0; i < 4; i++){ const f = 1 - i * 0.2; push(ring.map(p => [cx + (p[0] - cx) * f, cy + (p[1] - cy) * f]), h * i / 4, h * (i + 1) / 4, color); }
}
// Neu rechnen nur, wenn sich eine dieser Zeichnungen geändert hat (render läuft oft)
let draw3dLast = "";
function draw3dKey(){
  return drawings.filter(d => DRAW3D[d.kind] && d.geom).map(d=>{
    const site = findSite(d.site), c = JSON.stringify(d.geom.coordinates || "");
    return [d.id, d.kind, c.length, c.slice(0, 60), c.slice(-60), JSON.stringify([d.hoehe, d.krone, d.breite, d.tiefe, d.durchmesser]), !!(site && !showSite(site)), drawState && drawState.edit === d.id].join("~");
  }).join("|");
}
function draw3dGeo(){
  const out = [];
  drawings.forEach(d=>{
    const f = DRAW3D[d.kind], g = d.geom;
    if(!f || !g || (drawState && drawState.edit === d.id) || out.length > 20000) return;
    const site = findSite(d.site), dim = !!(site && !showSite(site));
    const push = (ring, base, top, color) => out.push({ type:"Feature", geometry:{ type:"Polygon", coordinates:[ring] },
      properties:{ id:d.id, drw:true, site:d.site, kind:d.kind, base, top, color:dim ? BAND_DIM : color } });
    if(g.type === "Point") f(d, g.coordinates, push);
    else if(g.type === "LineString" && g.coordinates.length >= 2) f(d, toXY(g.coordinates), push);
    else if(g.type === "Polygon" && g.coordinates[0] && g.coordinates[0].length >= 4) f(d, g.coordinates[0], push);
  });
  return { type:"FeatureCollection", features:out };
}
// Bild für gezeichnete Punkte (ausser Baum): helles Zeichen auf dunklem Kreis, nie Statusfarben
function pointIconUrl(kind){
  const svg = sv("svg", { xmlns:SVGNS, width:40, height:40, viewBox:"0 0 40 40" });
  svg.appendChild(sv("circle", { cx:20, cy:20, r:16, fill:"#26303b", stroke:"#ffffff", "stroke-width":2.5 }));
  if(kind === "pfosten"){ svg.appendChild(sv("rect", { x:17, y:8, width:6, height:24, fill:"#f2f4f6" })); svg.appendChild(sv("rect", { x:17, y:12, width:6, height:4, fill:"#26303b" })); }
  else if(kind === "schacht"){                                         // Schachtdeckel: Ring mit Gitter
    svg.appendChild(sv("circle", { cx:20, cy:20, r:9, fill:"none", stroke:"#f2f4f6", "stroke-width":2.5 }));
    [16, 20, 24].forEach(x => svg.appendChild(sv("line", { x1:x, y1:13, x2:x, y2:27, stroke:"#f2f4f6", "stroke-width":1.5 })));
  }
  else svg.appendChild(sv("circle", { cx:20, cy:20, r:6, fill:"#f2f4f6" }));
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
}
const POINT_ICONS = ["pfosten", "schacht"];

/* Fahrspuren aus OpenStreetMap (lanes, turn:lanes, Busspur, Velostreifen). Sie stehen nicht in den Kartenkacheln und werden
   wie die Zeichen über Overpass geholt (nur, wenn die Ebene an ist). Jede Spur ist hier 3 m breit (Annahme), Rechtsverkehr:
   Spuren in Richtung der Linie liegen rechts der Mitte. Abbiegepfeile pro Spur ab Zoom 17, etwa 25 m vor dem Ende des
   Strassenstücks (dort, wo man sich einordnet). Alles dunkel und weiss wie die übrigen Zeichen, nie Statusfarben. */
const LANE_W = 3, LANE_MAX = 20000;
let laneFeat = [], laneWays = 0;
const LANE_KEYS = ["u","l","t","r","ul","ut","ur","lt","lr","tr","ult","ulr","utr","ltr","ultr","ml","mr"];
function laneDirs(v){
  const set = {};
  String(v || "").split(";").forEach(x=>{
    x = x.trim();
    if(x === "merge_to_left") set.ml = 1; else if(x === "merge_to_right") set.mr = 1;
    else if(x === "reverse") set.u = 1; else if(x === "through") set.t = 1;
    else if(/^(slight_|sharp_)?left$/.test(x)) set.l = 1; else if(/^(slight_|sharp_)?right$/.test(x)) set.r = 1;
  });
  if(set.ml) return "ml";
  if(set.mr) return "mr";
  return ["u", "l", "t", "r"].filter(k => set[k]).join("");
}
// Punkt und Richtung (Grad, 0 = Norden, im Uhrzeigersinn) auf der Linie, m Meter nach dem Anfang
function alongXY(P, m){
  let acc = 0;
  for(let i = 1; i < P.length; i++){
    const a = P[i-1], b = P[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if(L && acc + L >= m){ const t = (m - acc) / L; return { p:[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], i, rot:(Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI + 360) % 360 }; }
    acc += L;
  }
  return null;
}
function laneAdd(x){
  const tg = x.tags || {};
  let geo = (x.geometry || []).filter(g => g && typeof g.lat === "number" && typeof g.lon === "number").map(g => [g.lon, g.lat]);
  if(geo.length < 2 || laneFeat.length >= LANE_MAX) return;
  const one = tg.oneway === "yes" || tg.oneway === "1" || tg.oneway === "true" || tg.oneway === "-1" || tg.junction === "roundabout" || /^motorway/.test(tg.highway || "");
  if(tg.oneway === "-1") geo = geo.slice().reverse();
  const num = v => { const n = parseInt(v, 10); return n > 0 && n < 12 ? n : 0; };
  const list = v => v == null || v === "" ? null : String(v).split("|");
  const T = toXY(geo), L = pathLen(T.P);
  if(L < 8) return;
  let groups;                                                     // je Fahrtrichtung: Anzahl, Abbiegen und Busspuren je Spur, Lage
  if(one){
    const t = list(tg["turn:lanes"] || tg["turn:lanes:forward"]), bus = list(tg["bus:lanes"] || tg["bus:lanes:forward"]);
    const n = num(tg.lanes) || (t ? t.length : 0) || (bus ? bus.length : 0) || 1;
    groups = [{ sg:1, n, t, bus, pos:i => (i - (n - 1) / 2) * LANE_W, edge:n * LANE_W / 2, one:true }];
  } else {
    const tf = list(tg["turn:lanes:forward"]), tb = list(tg["turn:lanes:backward"]);
    const bf = list(tg["bus:lanes:forward"]), bb = list(tg["bus:lanes:backward"]);
    const n = num(tg.lanes);
    let nf = num(tg["lanes:forward"]) || (tf ? tf.length : 0), nb = num(tg["lanes:backward"]) || (tb ? tb.length : 0);
    if(!nf && !nb){ nf = n ? Math.ceil(n / 2) : 1; nb = n ? n - nf : 1; }
    else if(n && !nb) nb = Math.max(0, n - nf);
    else if(n && !nf) nf = Math.max(0, n - nb);
    groups = [{ sg:1, n:nf, t:tf, bus:bf, pos:i => (i + 0.5) * LANE_W, edge:nf * LANE_W },
              { sg:-1, n:nb, t:tb, bus:bb, pos:i => -(i + 0.5) * LANE_W, edge:nb * LANE_W }];
  }
  const busSide = s => tg.busway === "lane" || tg["busway:both"] === "lane" || tg["busway:" + s] === "lane";
  const line = (P, props) => laneFeat.push({ type:"Feature", geometry:{ type:"LineString", coordinates:P.map(T.back) }, properties:props });
  groups.forEach(G=>{
    if(!G.n) return;
    // Trennlinien zwischen Spuren derselben Richtung (gestrichelt)
    for(let i = 1; i < G.n; i++) line(offsetXY(T.P, G.one ? (i - G.n / 2) * LANE_W : G.sg * i * LANE_W), { k:"teil" });
    // Busspuren: aus bus:lanes je Spur, sonst busway:right/left = äusserste Spur dieser Seite
    const busIdx = [];
    (G.bus || []).forEach((v, i) => { if(v === "designated" && i < G.n) busIdx.push(i); });
    if(!busIdx.length && busSide(G.one ? "right" : G.sg > 0 ? "right" : "left")) busIdx.push(G.n - 1);
    busIdx.forEach(i => line(offsetXY(T.P, G.pos(i)), { k:"bus", txt:"BUS" }));
    // Abbiegepfeile: in Fahrtrichtung kurz vor dem Ende des Stücks
    (G.t || []).slice(0, G.n).forEach((v, i)=>{
      const a = laneDirs(v);
      if(!a) return;
      const m = Math.min(25, L / 2), at = G.sg > 0 ? alongXY(T.P, L - m) : alongXY(T.P, m);
      if(!at) return;
      const seg = [T.P[at.i - 1], T.P[at.i]], q = offsetXY(seg, G.pos(i))[0], base = offsetXY(seg, 0)[0];
      const p = [at.p[0] + q[0] - base[0], at.p[1] + q[1] - base[1]];
      laneFeat.push({ type:"Feature", geometry:{ type:"Point", coordinates:T.back(p) }, properties:{ k:"pfeil", a, rot:G.sg > 0 ? at.rot : (at.rot + 180) % 360 } });
    });
  });
  // Velostreifen am Rand der Fahrbahn (OpenStreetMap zählt sie nicht zu den Spuren)
  const velo = s => /lane/.test(String(tg.cycleway || "")) && (s === "right" || !groups[0].one) || /lane/.test(String(tg["cycleway:both"] || "")) || /lane/.test(String(tg["cycleway:" + s] || ""));
  if(velo("right")) line(offsetXY(T.P, groups[0].edge + 0.75), { k:"velo", txt:"Velo" });
  if(velo("left")) line(offsetXY(T.P, -(groups[0].one ? groups[0].edge : (groups[1].edge || LANE_W)) - 0.75), { k:"velo", txt:"Velo" });
  laneWays++;
}
// Abbiegepfeil als Bild (zeigt nach oben, MapLibre dreht ihn in Fahrtrichtung): weiss mit dunklem Rand
function laneIconUrl(key){
  const svg = sv("svg", { xmlns:SVGNS, width:64, height:64, viewBox:"0 0 64 64" });
  const ds = ["M32 62 L32 36"], heads = [];
  const head = (x, y, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), bx = x - 13 * c, by = y - 13 * s;
    heads.push("M" + x + " " + y + " L" + (bx - 8 * s) + " " + (by + 8 * c) + " L" + (bx + 8 * s) + " " + (by - 8 * c) + " Z"); };
  if(key === "ml" || key === "mr"){
    const sg = key === "ml" ? -1 : 1;
    ds[0] = "M" + (32 - 9 * sg) + " 62 L" + (32 - 9 * sg) + " 46 L" + (32 + 7 * sg) + " 20";
    head(32 + 11 * sg, 13, sg > 0 ? -60 : -120);
  } else {
    if(key.indexOf("t") >= 0){ ds.push("M32 36 L32 16"); head(32, 4, -90); }
    if(key.indexOf("l") >= 0){ ds.push("M32 38 Q32 24 19 24"); head(6, 24, 180); }
    if(key.indexOf("r") >= 0){ ds.push("M32 38 Q32 24 45 24"); head(58, 24, 0); }
    if(key.indexOf("u") >= 0){ ds.push("M32 42 Q32 22 22 22 Q12 22 12 34 L12 40"); head(12, 53, 90); }
  }
  ds.forEach(d => svg.appendChild(sv("path", { d, fill:"none", stroke:"#1b232c", "stroke-width":11, "stroke-linecap":"round", "stroke-linejoin":"round" })));
  heads.forEach(d => svg.appendChild(sv("path", { d, fill:"#1b232c", stroke:"#1b232c", "stroke-width":4, "stroke-linejoin":"round" })));
  ds.forEach(d => svg.appendChild(sv("path", { d, fill:"none", stroke:"#ffffff", "stroke-width":6, "stroke-linecap":"round", "stroke-linejoin":"round" })));
  heads.forEach(d => svg.appendChild(sv("path", { d, fill:"#ffffff" })));
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
}
function laneLayers(font){
  const vis = infoOn.spuren ? "visible" : "none", m = (z, a, b) => ["interpolate", ["exponential", 2], ["zoom"], 16, a, 20, b];
  return [
    { id:"osm-spur-bus", type:"line", source:"osm-spuren", minzoom:16, filter:["==", ["get", "k"], "bus"], layout:{ visibility:vis, "line-join":"round" },
      paint:{ "line-color":"#26303b", "line-opacity":0.35, "line-width":m(16, 3.6, 58) } },
    { id:"osm-spur-velo", type:"line", source:"osm-spuren", minzoom:16, filter:["==", ["get", "k"], "velo"], layout:{ visibility:vis, "line-join":"round" },
      paint:{ "line-color":"#26303b", "line-opacity":0.3, "line-width":m(16, 1.8, 29) } },
    { id:"osm-spur-linie", type:"line", source:"osm-spuren", minzoom:16.5, filter:["==", ["get", "k"], "teil"], layout:{ visibility:vis },
      paint:{ "line-color":mapTheme === "dunkel" || mapTheme === "luftbild" ? "#f2f4f6" : "#5b6672", "line-width":["interpolate", ["linear"], ["zoom"], 16.5, 1, 20, 3], "line-dasharray":[3, 3] } },
    { id:"osm-spur-pfeil", type:"symbol", source:"osm-spuren", minzoom:17, filter:["==", ["get", "k"], "pfeil"],
      layout:{ visibility:vis, "icon-image":["concat", "spur-", ["get", "a"]], "icon-rotate":["get", "rot"], "icon-rotation-alignment":"map", "icon-pitch-alignment":"map",
               "icon-allow-overlap":true, "icon-ignore-placement":true, "icon-size":["interpolate", ["exponential", 2], ["zoom"], 17, 0.4, 20, 3.2] } },
    { id:"osm-spur-text", type:"symbol", source:"osm-spuren", minzoom:17, filter:["has", "txt"],
      layout:{ visibility:vis, "text-field":["get", "txt"], "text-font":font, "text-size":11, "symbol-placement":"line", "symbol-spacing":160, "text-keep-upright":true },
      paint:{ "text-color":"#ffffff", "text-halo-color":"#26303b", "text-halo-width":2 } }
  ];
}

// Bild je Maschinenart und Status: Silhouette auf dunklem Grund, Ring in der Statusfarbe (Grösse bleibt beim Zoomen gleich)
function machIconUrl(kind, status){
  const svg = sv("svg", { xmlns:SVGNS, width:64, height:64, viewBox:"0 0 64 64" });
  svg.appendChild(sv("circle", { cx:32, cy:32, r:27, fill:"#1a222c", stroke:cssVar(STATUS_VAR[status]), "stroke-width":7 }));
  const g = sv("g", { transform:"translate(9.6 18) scale(1.4)" });
  g.appendChild(machShape(kind));
  svg.appendChild(g);
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
}
function treeIconUrl(){
  const svg = sv("svg", { xmlns:SVGNS, width:48, height:48, viewBox:"0 0 48 48" });
  svg.appendChild(sv("circle", { cx:24, cy:24, r:19, fill:"#55703a", stroke:"#2c3a1f", "stroke-width":3 }));
  svg.appendChild(sv("circle", { cx:19, cy:19, r:7, fill:"#6f8c4a" }));
  svg.appendChild(sv("circle", { cx:24, cy:24, r:3, fill:"#3a2a1a" }));
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
}
/* ===== Ebenen der Karte: alles einzeln ein- und ausschaltbar (Knopf "Ebenen"), im Gerät gemerkt =====
   layers = Ebenen der Karte, die es schon gibt. ks = Arten aus OpenStreetMap (Punkte, live über Overpass geholt, siehe osmLoad).
   Farben der Zeichen: dunkel auf weiss, nie Statusfarben. */
const INFOS = [
  { id:"richtung", g:"Strasse", t:"Fahrtrichtungen", d:"Pfeile je Fahrtrichtung, Einbahnstrassen", on:true, layers:["road-dir-one", "road-dir-hin", "road-dir-her"] },
  { id:"spuren",   g:"Strasse", t:"Fahrspuren und Abbiegepfeile", d:"Spuren, Abbiegepfeile je Spur (ab Zoom 17), Busspuren und Velostreifen, soweit in OpenStreetMap erfasst", on:true, lanes:true,
    layers:["osm-spur-bus", "osm-spur-velo", "osm-spur-linie", "osm-spur-pfeil", "osm-spur-text"] },
  { id:"zebra",    g:"Strasse", t:"Fussgängerstreifen", d:"Zebrastreifen und andere Übergänge", on:true, ks:["zebra"], z:16 },
  { id:"ampel",    g:"Strasse", t:"Ampeln", d:"Lichtsignale", on:true, ks:["ampel"], z:15.5 },
  { id:"vortritt", g:"Strasse", t:"Stopp und kein Vortritt", d:"Signale an Einmündungen", on:true, ks:["stop", "vortritt"], z:16 },
  { id:"kreisel",  g:"Strasse", t:"Kreisel", d:"Kreisverkehr", on:true, ks:["kreisel"], z:15 },
  { id:"tempo",    g:"Strasse", t:"Tempolimits", d:"Höchstgeschwindigkeit je Strassenstück", on:true, ks:["tempo"], z:16 },
  { id:"bus",      g:"Strasse", t:"Bushaltestellen", d:"mit Namen", on:true, ks:["bus"], z:15.5 },
  { id:"parken",   g:"Strasse", t:"Parkplätze", d:"", on:false, ks:["parken"], z:16 },
  { id:"schacht",  g:"Tiefbau", t:"Schächte", d:"Schachtdeckel, soweit in OpenStreetMap erfasst (oft lückenhaft)", on:false, ks:["schacht"], z:17 },
  { id:"hydrant",  g:"Tiefbau", t:"Hydranten", d:"soweit erfasst", on:false, ks:["hydrant"], z:16.5 },
  { id:"lampe",    g:"Tiefbau", t:"Strassenlampen", d:"soweit erfasst", on:false, ks:["lampe"], z:17 },
  { id:"parzellen", g:"Tiefbau", t:"Grundstücksgrenzen", d:"Amtliche Vermessung (swisstopo, Kantone), nur zur Übersicht", on:false, layers:["parzellen"] },
  { id:"baum",     g:"Gartenbau", t:"Bäume", d:"einzelne Bäume, soweit erfasst", on:false, ks:["baum"], z:17 },
  { id:"haeuser",  g:"Karte", t:"3D-Häuser", d:"", on:true, layers:["bauten"] },
  { id:"swisstopo", g:"Karte", t:"Häuser und Strassen von swisstopo", d:"Amtliche Daten (Landschaftsmodell swissTLM3D) statt OpenStreetMap: 3D-Häuser und Strassennetz für «Strasse erneuern». Nur Schweiz. Noch nicht mit dem echten Dienst geprüft", on:false, layers:[], src:true },
  { id:"relief",   g:"Karte", t:"Relief", d:"Schattierung des Geländes", on:true, layers:["relief"] },
  { id:"zeichnungen", g:"Baustellen", t:"Zeichnungen", d:"Strassen, Leitungen, Bäume, Flächen der Baustellen", on:true,
    layers:["dr-belag", "dr-rasen", "dr-zone", "dr-area-line", "dr-strasse", "dr-band", "dr-band-gruen", "dr-3d", "dr-zebra", "dr-zebra-w", "dr-point", "dr-ern-full", "dr-ern-full-w", "dr-ern-half", "dr-ern-half-w", "dr-ern-dir", "dr-dir", "dr-line", "dr-leitung", "dr-tree", "dr-label", "dr-label-area"] },
  { id:"maschinen", g:"Baustellen", t:"Maschinen", d:"Bilder, 3D-Modelle und Namen", on:true, layers:["mach-3d", "mach-ring", "mach-label", "mach-icon", "mach-icon-text"] }
];
const OSM_INFO = {};                       // Art aus OpenStreetMap -> Schalter in "Ebenen"
INFOS.forEach(i => (i.ks || []).forEach(k => { OSM_INFO[k] = i.id; }));
let infoOn = (()=>{ let s = {}; try{ s = JSON.parse(localStorage.getItem("karteInfos") || "{}") || {}; }catch(e){}
  const o = {}; INFOS.forEach(i => { o[i.id] = typeof s[i.id] === "boolean" ? s[i.id] : i.on; }); return o; })();
function applyInfos(){
  if(!lmap || !mapReady) return;
  INFOS.forEach(i=>{
    (i.layers || ["osm-" + i.id]).forEach(id=>{ if(lmap.getLayer(id)) lmap.setLayoutProperty(id, "visibility", infoOn[i.id] ? "visible" : "none"); });
  });
  chApply();
  osm3dRefresh();
  osmLoad();
}
/* Häuser und Strassen von swisstopo: Basiskarte als Vektorkacheln (ch.swisstopo.base.vt, aus dem Landschaftsmodell swissTLM3D,
   Schema wie OpenMapTiles mit den Ebenen building und transportation). Frei (Open Government Data) mit Quellenangabe
   "© swisstopo", Fair Use, nur Schweiz. Erst geladen, wenn der Schalter unter "Ebenen" an ist, und beim Ausschalten entfernt.
   swissBUILDINGS3D selbst (genaue Dächer) gibt es nur als 3D Tiles für Cesium oder als Download (CityGML, DXF): MapLibre kann das
   nicht zeigen, eine zweite 3D-Bibliothek wäre zu schwer. Kommen keine Häuser, zeigt die Karte wieder OpenStreetMap (chFallback). */
const CH_VT = "https://vectortiles.geo.admin.ch/tiles/ch.swisstopo.base.vt/v1.0.0/tiles.json";
const CH_LAYER = { haus:"building", strasse:"transportation" };
let chFail = false, chErr = 0;
const chOn = () => !!infoOn.swisstopo && !chFail && !rasterTheme();
const bautenPaint = () => ({
  "fill-extrusion-color":mapTheme === "dunkel" ? "#3b4654" : "#d4d8de",
  "fill-extrusion-height":["interpolate", ["linear"], ["zoom"], 14, 0, 14.6, ["coalesce", ["get", "render_height"], 8]],
  "fill-extrusion-base":["coalesce", ["get", "render_min_height"], 0],
  "fill-extrusion-opacity":0.85 });
function chApply(){
  if(!lmap || !mapReady) return;
  const want = chOn();
  if(want && !lmap.getSource("swisstopo")){
    chErr = 0;
    lmap.addSource("swisstopo", { type:"vector", url:CH_VT, attribution:"© swisstopo" });
    lmap.addLayer({ id:"bauten-ch", type:"fill-extrusion", source:"swisstopo", "source-layer":CH_LAYER.haus, minzoom:14, paint:bautenPaint() }, lmap.getLayer("bauten") ? "bauten" : undefined);
  }else if(!want && lmap.getSource("swisstopo")){
    if(lmap.getLayer("bauten-ch")) lmap.removeLayer("bauten-ch");
    lmap.removeSource("swisstopo");
  }
  const h = infoOn.haeuser ? "visible" : "none";
  if(lmap.getLayer("bauten")) lmap.setLayoutProperty("bauten", "visibility", want ? "none" : h);
  if(lmap.getLayer("bauten-ch")) lmap.setLayoutProperty("bauten-ch", "visibility", h);
}
function chFallback(why){
  if(chFail) return;
  chFail = true; chApply();
  toast("swisstopo: " + why + ". Die Karte zeigt wieder Häuser und Strassen aus OpenStreetMap.", true);
}
// Nach dem Laden prüfen: zeigt OpenStreetMap hier Häuser, swisstopo aber keine, stimmt etwas nicht (Dienst, Schema)
function chCheck(){
  if(!chOn() || !lmap.getSource("swisstopo") || lmap.getZoom() < 15) return;
  const c = lmap.getCenter();
  if(c.lng < 6 || c.lng > 10.4 || c.lat < 45.9 || c.lat > 47.75) return;          // nur in der Schweiz
  if(lmap.isSourceLoaded && !lmap.isSourceLoaded("swisstopo")) return;
  const style = lmap.getStyle() || {}, vec = Object.keys(style.sources || {}).find(k => k !== "swisstopo" && style.sources[k].type === "vector");
  let ch = 0, osm = 0;
  try{ ch = (lmap.querySourceFeatures("swisstopo", { sourceLayer:CH_LAYER.haus }) || []).length; osm = vec ? (lmap.querySourceFeatures(vec, { sourceLayer:"building" }) || []).length : 0; }catch(e){ return; }
  if(!ch && osm) chFallback("keine Häuser erhalten");
}
function setInfo(id, on){
  infoOn[id] = on;
  try{ localStorage.setItem("karteInfos", JSON.stringify(infoOn)); }catch(e){}
  applyInfos();
}
/* Punkte aus OpenStreetMap (Zebrastreifen, Ampeln, Schächte, Bäume usw.) stehen nicht in den Kartenkacheln. Sie werden für den
   sichtbaren Ausschnitt beim Dienst Overpass geholt (gratis, ohne Schlüssel, Fair Use): erst ab Zoom 15, je Feld von etwa
   1.5 km nur einmal, eine Anfrage nach der anderen. Gesendet wird nur der Kartenausschnitt, nie Daten der Firma.
   Fällt der Dienst aus, fehlen nur diese Zeichen, die Karte läuft weiter. */
const OSM_URL = "https://overpass-api.de/api/interpreter", OSM_CELL = 14, OSM_MAX = 30000;
let osmCells = {}, osmFeat = [], osmSeen = {}, osmBusy = false, osmState = "", osmTimer = 0;
const osmWanted = () => INFOS.some(i => (i.ks || i.lanes) && infoOn[i.id]);
const lanesWanted = () => !!infoOn.spuren;
function osmQuery(s, w, n, e, lanes){
  const b = "(" + [s, w, n, e].map(v => v.toFixed(5)).join(",") + ")";
  const hw = 'way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|busway)(_link)?$"]';
  return "[out:json][timeout:25];(" +
    'node["highway"~"^(crossing|traffic_signals|bus_stop|stop|give_way|street_lamp|mini_roundabout)$"]' + b + ";" +
    'node["man_made"="manhole"]' + b + ';node["emergency"="fire_hydrant"]' + b + ';node["natural"="tree"]' + b + ";" +
    'way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)$"]["maxspeed"]' + b + ";" +
    'way["junction"="roundabout"]' + b + ';nwr["amenity"="parking"]' + b + ";);out center tags qt;" +
    (lanes ? "(" + ["lanes", "turn:lanes", "turn:lanes:forward", "turn:lanes:backward", "bus:lanes", "bus:lanes:forward", "bus:lanes:backward",
                    "busway", "busway:right", "busway:left", "busway:both", "cycleway", "cycleway:right", "cycleway:left", "cycleway:both"]
                    .map(t => hw + '["' + t + '"]' + b + ";").join("") + ");out geom tags qt;" : "");
}
// Ein Element von OpenStreetMap -> Art und kurzer Text (oder null, wenn es nicht gezeigt wird)
function osmKind(tg){
  const h = tg.highway;
  if(h === "crossing") return ["zebra", ""];
  if(h === "traffic_signals") return ["ampel", ""];
  if(h === "bus_stop") return ["bus", String(tg.name || "").slice(0, 40)];
  if(h === "stop") return ["stop", ""];
  if(h === "give_way") return ["vortritt", ""];
  if(h === "street_lamp") return ["lampe", ""];
  if(h === "mini_roundabout" || tg.junction === "roundabout") return ["kreisel", ""];
  if(tg.man_made === "manhole") return ["schacht", ""];
  if(tg.emergency === "fire_hydrant") return ["hydrant", ""];
  if(tg.natural === "tree") return ["baum", ""];
  if(tg.amenity === "parking") return ["parken", ""];
  if(h && /^[0-9]{1,3}$/.test(String(tg.maxspeed || ""))) return ["tempo", String(tg.maxspeed)];
  return null;
}
function osmAdd(json){
  let lanes = false;
  ((json && json.elements) || []).forEach(x=>{
    if(Array.isArray(x.geometry)){                                  // Strassenstück mit Spuren (zweiter Teil der Anfrage)
      const lk = "L" + x.type + x.id; if(osmSeen[lk]) return;
      osmSeen[lk] = 1; laneAdd(x); lanes = true; return;
    }
    const key = x.type + x.id; if(osmSeen[key] || osmFeat.length >= OSM_MAX) return;
    const lat = x.lat != null ? x.lat : x.center && x.center.lat, lon = x.lon != null ? x.lon : x.center && x.center.lon;
    const k = osmKind(x.tags || {});
    if(!k || typeof lat !== "number" || typeof lon !== "number") return;
    osmSeen[key] = 1;
    osmFeat.push({ type:"Feature", geometry:{ type:"Point", coordinates:[lon, lat] }, properties:{ k:k[0], t:k[1] } });
  });
  const src = lmap && lmap.getSource("osm"); if(src) src.setData({ type:"FeatureCollection", features:osmFeat });
  const ls = lanes && lmap && lmap.getSource("osm-spuren"); if(ls) ls.setData({ type:"FeatureCollection", features:laneFeat });
  osm3dRefresh();
}
function osmLoad(){
  clearTimeout(osmTimer);
  if(!lmap || !mapReady || osmBusy || !osmWanted() || lmap.getZoom() < 15 || typeof fetch !== "function") return;
  const b = lmap.getBounds(), n = Math.pow(2, OSM_CELL);
  const tx = lng => Math.floor((lng + 180) / 360 * n);
  const ty = lat => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n); };
  const lngOf = x => x / n * 360 - 180, latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
  const x0 = tx(b.getWest()), x1 = tx(b.getEast()), y0 = ty(b.getNorth()), y1 = ty(b.getSouth());
  if((x1 - x0 + 1) * (y1 - y0 + 1) > 9) return;                   // sehr flacher Blick über ein grosses Gebiet: nichts holen
  let cell = null;
  for(let x = x0; x <= x1 && !cell; x++) for(let y = y0; y <= y1 && !cell; y++){
    const st = osmCells[x + "/" + y];
    if(!st || (st.err && Date.now() - st.err > 60000) || (st.ok && lanesWanted() && !st.lanes)) cell = [x, y];
  }
  if(!cell) return;
  const key = cell[0] + "/" + cell[1], m = lmap, withLanes = lanesWanted();
  osmBusy = true; osmCells[key] = { busy:1 }; osmState = "lädt"; infosRefresh();
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const kill = setTimeout(()=>{ if(ctl) ctl.abort(); }, 30000);
  fetch(OSM_URL, { method:"POST", body:"data=" + encodeURIComponent(osmQuery(latOf(cell[1] + 1), lngOf(cell[0]), latOf(cell[1]), lngOf(cell[0] + 1), withLanes)),
                   headers:{ "Content-Type":"application/x-www-form-urlencoded" }, signal:ctl ? ctl.signal : undefined })
    .then(r => { if(!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(j => { osmCells[key] = { ok:1, lanes:withLanes }; osmState = "geladen"; if(lmap === m) osmAdd(j); })
    .catch(()=>{ osmCells[key] = { err:Date.now() }; osmState = "nicht erreichbar"; })
    .then(()=>{ clearTimeout(kill); osmBusy = false; infosRefresh(); if(lmap === m) osmTimer = setTimeout(osmLoad, 1200); });
}
// Zeichen für die Punkte aus OpenStreetMap: weisses Schild mit dunklem Bild (keine Statusfarben)
function osmIconUrl(k){
  const svg = sv("svg", { xmlns:SVGNS, width:44, height:44, viewBox:"0 0 44 44" }), ink = "#26303b";
  const add = (tag, a) => { const n = sv(tag, a); svg.appendChild(n); return n; };
  const txt = (s, size) => { add("text", { x:22, y:22 + size * 0.36, "text-anchor":"middle", "font-family":"Arial, Helvetica, sans-serif", "font-weight":"bold", "font-size":size, fill:ink }).textContent = s; };
  if(k === "tempo"){ add("circle", { cx:22, cy:22, r:18, fill:"#ffffff", stroke:ink, "stroke-width":4 }); }
  else if(k === "vortritt"){ add("path", { d:"M4 7 H40 L22 39 Z", fill:"#ffffff", stroke:ink, "stroke-width":4, "stroke-linejoin":"round" }); }
  else if(k === "stop"){ add("path", { d:"M14 3 H30 L41 14 V30 L30 41 H14 L3 30 V14 Z", fill:ink, stroke:"#ffffff", "stroke-width":2 });
    add("text", { x:22, y:27, "text-anchor":"middle", "font-family":"Arial, Helvetica, sans-serif", "font-weight":"bold", "font-size":13, fill:"#ffffff" }).textContent = "STOP"; }
  else {
    add("rect", { x:3, y:3, width:38, height:38, rx:9, fill:"#ffffff", stroke:ink, "stroke-width":3 });
    if(k === "zebra") [9, 16.5, 24, 31.5].forEach(x => add("rect", { x:x, y:10, width:4.5, height:24, fill:ink }));
    else if(k === "ampel"){ add("rect", { x:15, y:7, width:14, height:30, rx:4, fill:ink }); [13, 22, 31].forEach(y => add("circle", { cx:22, cy:y, r:3.2, fill:"#ffffff" })); }
    else if(k === "kreisel"){ add("circle", { cx:22, cy:22, r:10, fill:"none", stroke:ink, "stroke-width":5, "stroke-dasharray":"15 6" }); }
    else if(k === "bus") txt("H", 26);
    else if(k === "parken") txt("P", 26);
    else if(k === "hydrant") txt("Hy", 19);
    else if(k === "schacht"){ add("circle", { cx:22, cy:22, r:12, fill:"none", stroke:ink, "stroke-width":3.5 }); add("path", { d:"M13.5 13.5 L30.5 30.5 M30.5 13.5 L13.5 30.5", stroke:ink, "stroke-width":3 }); }
    else if(k === "lampe"){ add("path", { d:"M17 36 V14 Q17 9 24 9 H30", fill:"none", stroke:ink, "stroke-width":3.5, "stroke-linecap":"round" }); add("circle", { cx:30, cy:13, r:4.5, fill:ink }); }
  }
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
}
const OSM_ICONS = ["zebra", "ampel", "stop", "vortritt", "kreisel", "tempo", "bus", "parken", "schacht", "hydrant", "lampe"];
// Zeichen, die ab Zoom 17 als 3D-Modell stehen: in der geneigten Ansicht dort ohne Bild (Haltestelle behält Bild und Namen)
const osmModeled = i => !!i.ks && i.id !== "bus" && i.ks.every(k => OSM3D[k]);
function osmIconRange(){
  if(!lmap || !mapReady || !lmap.setLayerZoomRange) return;
  INFOS.filter(osmModeled).forEach(i => { if(lmap.getLayer("osm-" + i.id)) lmap.setLayerZoomRange("osm-" + i.id, Math.min(i.z, 16), is3D ? 17 : 24); });
  if(lmap.getLayer("dr-tree")) lmap.setLayerZoomRange("dr-tree", 14, is3D ? 17 : 24);   // gezeichnete Bäume stehen nah als 3D-Modell
}
function osmLayers(font){
  return INFOS.filter(i => i.ks).map(i=>{
    const l = { id:"osm-" + i.id, type:"symbol", source:"osm", minzoom:osmModeled(i) ? Math.min(i.z, 16) : i.z, filter:["match", ["get", "k"], i.ks, true, false],
      layout:{ "icon-image":i.id === "baum" ? "baum" : ["concat", "osm-", ["get", "k"]], "icon-allow-overlap":true, "icon-ignore-placement":true,
               "icon-size":["interpolate", ["linear"], ["zoom"], 15, 0.6, 19, i.id === "baum" ? 0.8 : 1.2], "visibility":infoOn[i.id] ? "visible" : "none" },
      paint:{} };
    if(i.id === "tempo"){ Object.assign(l.layout, { "text-field":["get", "t"], "text-font":font, "text-size":["interpolate", ["linear"], ["zoom"], 15, 7, 19, 12], "text-allow-overlap":true, "text-ignore-placement":true });
      l.paint = { "text-color":"#26303b" }; }
    if(i.id === "bus"){ Object.assign(l.layout, { "text-field":["get", "t"], "text-font":font, "text-size":11, "text-anchor":"top", "text-offset":[0, 1.1], "text-optional":true });
      l.paint = Object.assign({ "text-halo-width":1.5 }, labelInk()); }
    return l;
  });
}
/* Fenster "Ebenen": Tabelle aller Informationen mit Schalter */
let infosRefresh = ()=>{};
function modalInfos(){
  const body = el("div");
  body.appendChild(el("p", "infohint", "Wähle, was die Karte zeigt. Die Auswahl bleibt in diesem Gerät gespeichert. Die meisten Zeichen erscheinen erst, wenn du nah heranzoomst."));
  const st = el("p", "infohint"); st.id = "infoState"; body.appendChild(st);
  const tbl = el("table", "infotbl"), tb = el("tbody");
  let grp = "";
  INFOS.forEach(i=>{
    if(i.g !== grp){ grp = i.g; const r = el("tr", "grp"); const th = el("th", "", grp); th.colSpan = 2; r.appendChild(th); tb.appendChild(r); }
    const r = el("tr"), c1 = el("td"), c2 = el("td", "sw");
    const lab = el("label"); lab.htmlFor = "info-" + i.id;
    lab.appendChild(el("strong", "", i.t));
    if(i.d) lab.appendChild(el("span", "idesc", i.d));
    c1.appendChild(lab);
    const cb = input("checkbox", "", "info-" + i.id); cb.checked = !!infoOn[i.id];
    cb.onchange = ()=>setInfo(i.id, cb.checked);
    c2.appendChild(cb); r.appendChild(c1); r.appendChild(c2); tb.appendChild(r);
  });
  tbl.appendChild(tb); body.appendChild(tbl);
  const row = el("div", "inforow");
  const all = el("button", "", "Alle ein"); all.type = "button"; all.id = "infoAll";
  const none = el("button", "", "Alle aus"); none.type = "button"; none.id = "infoNone";
  const setAll = v => { INFOS.forEach(i => { if(i.src) return; infoOn[i.id] = v; const c = $("info-" + i.id); if(c) c.checked = v; }); setInfo(INFOS[0].id, v); };   // Quelle der Daten bleibt
  all.onclick = ()=>setAll(true); none.onclick = ()=>setAll(false);
  row.appendChild(all); row.appendChild(none); body.appendChild(row);
  body.appendChild(el("p", "infohint", "Quellen: © OpenStreetMap-Mitwirkende (Strassen, Zeichen), © swisstopo und Kantone (Grundstücke, Luftbild, Landeskarte, Häuser und Strassen von swisstopo). Die Angaben können unvollständig oder veraltet sein und ersetzen keine Signalisation vor Ort und keinen Werkleitungsplan."));
  infosRefresh = ()=>{
    const s = $("infoState"); if(!s){ infosRefresh = ()=>{}; return; }
    s.textContent = !osmWanted() ? "" : !lmap || !mapReady ? "" : lmap.getZoom() < 15 ? "Zeichen aus OpenStreetMap: näher heranzoomen, dann werden sie geladen."
      : "Zeichen aus OpenStreetMap: " + (osmState || "bereit") + (osmFeat.length ? " (" + osmFeat.length + " Punkte" + (laneWays ? ", " + laneWays + " Strassenstücke mit Spuren" : "") + ")" : "") + ".";
  };
  openModal("Ebenen der Karte", body);
  infosRefresh();
}

// Pfeil in Fahrtrichtung (zeigt nach rechts, MapLibre dreht ihn entlang der Strasse)
function arrowIconUrl(fill, edge){
  const svg = sv("svg", { xmlns:SVGNS, width:40, height:40, viewBox:"0 0 40 40" });
  svg.appendChild(sv("path", { d:"M5 16 H21 V8 L36 20 L21 32 V24 H5 Z", fill:fill, stroke:edge, "stroke-width":2.5, "stroke-linejoin":"round" }));
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
}
/* Fahrtrichtungen auf den Strassen der Grundkarte (Daten: OpenStreetMap, Feld oneway). Einbahnstrassen: Pfeile in der Mitte.
   Übrige Strassen: nah je ein Pfeil pro Richtung, rechts von der Mitte (Rechtsverkehr), wie in einer Navigationskarte.
   Abbiegespuren stehen nicht in den Daten. src/srcLayer als Parameter, damit sich die Ebenen einzeln prüfen lassen. */
function roadDirLayers(src, srcLayer){
  const one = ["match", ["coalesce", ["get", "oneway"], 0], [1, -1], true, false];
  const cls = ["match", ["get", "class"], ["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service"], true, false];
  const two = ["match", ["get", "class"], ["trunk", "primary", "secondary", "tertiary", "minor"], true, false];
  const lane = ["interpolate", ["exponential", 2], ["zoom"], 16.5, ["literal", [0, 5]], 20, ["literal", [0, 56]]];   // etwa 1.5 m neben der Mitte
  const base = (id, minzoom, filter, layout) => {
    const l = { id, type:"symbol", source:src, minzoom, filter,
      layout:Object.assign({ "symbol-placement":"line", "symbol-spacing":["interpolate", ["linear"], ["zoom"], 15, 90, 19, 220],
        "icon-image":"pfeil", "icon-rotation-alignment":"map", "icon-pitch-alignment":"map", "icon-allow-overlap":true, "icon-ignore-placement":true,
        "icon-size":["interpolate", ["linear"], ["zoom"], 15, 0.6, 19, 1.1] }, layout),
      paint:{ "icon-opacity":0.85 } };
    if(srcLayer) l["source-layer"] = srcLayer;
    return l;
  };
  return [
    base("road-dir-one", 15, ["all", cls, one], { "icon-rotate":["case", ["==", ["get", "oneway"], -1], 180, 0] }),
    base("road-dir-hin", 16.5, ["all", two, ["!", one]], { "icon-offset":lane }),
    base("road-dir-her", 16.5, ["all", two, ["!", one]], { "icon-offset":lane, "icon-rotate":180 })
  ];
}
function addMapImage(id, url, size){
  return new Promise(res=>{
    const img = new Image(size, size);
    img.onload = ()=>{ try{ if(lmap && !lmap.hasImage(id)) lmap.addImage(id, img, { pixelRatio:2 }); }catch(e){} res(); };
    img.onerror = ()=>res();
    img.src = url;
  });
}
// Schraffur für Rasen- und Pflanzflächen (damit sie nicht wie eine grüne Statusfläche aussieht)
function addHatch(){
  const n = 16, data = new Uint8Array(n * n * 4);
  for(let y = 0; y < n; y++) for(let x = 0; x < n; x++){
    const on = (x + y) % 8 < 2, i = (y * n + x) * 4;
    data[i] = 0x8a; data[i+1] = 0xa0; data[i+2] = 0x5a; data[i+3] = on ? 200 : 40;
  }
  try{ if(!lmap.hasImage("hatch-rasen")) lmap.addImage("hatch-rasen", { width:n, height:n, data }, { pixelRatio:2 }); }catch(e){}
}

// Schrift auf der Karte: auf heller Karte dunkel mit weissem Rand, sonst weiss mit dunklem Rand
const labelInk = () => mapTheme === "hell" || mapTheme === "landeskarte" ? { "text-color":"#1f2328", "text-halo-color":"#ffffff" } : { "text-color":"#ffffff", "text-halo-color":"#0f1419" };
function addMapLayers(){
  const style = lmap.getStyle() || {};
  /* Reihenfolge wichtig für das Gelände (3D): Flächen und Linien liegen alle zusammen direkt unter der ersten Schrift
     der Grundkarte. Mit Gelände werden sie als ein Block auf das Gelände gelegt. Liegen sie verstreut zwischen Schriften
     und 3D-Ebenen, braucht MapLibre viele Zwischenbilder und lässt bei nahem Zoom Ebenen einfach weg. */
  const firstSym = (style.layers || []).find(l => l.type === "symbol");
  const under = firstSym ? firstSym.id : undefined;
  const DRAPE = { fill:1, line:1, raster:1, hillshade:1, background:1 };
  const add = def => DRAPE[def.type] && under ? lmap.addLayer(def, under) : lmap.addLayer(def);
  const vec = Object.keys(style.sources || {}).find(k => style.sources[k].type === "vector");
  const sym = (style.layers || []).find(l => l.type === "symbol" && l.layout && l.layout["text-font"]);
  const font = sym ? sym.layout["text-font"] : ["Noto Sans Regular"];
  // 3D-Häuser aus den Kartendaten (OpenStreetMap-Höhen), erst ab Strassen-Zoom, damit es flüssig bleibt
  if(vec && !rasterTheme()){
    add({ id:"bauten", type:"fill-extrusion", source:vec, "source-layer":"building", minzoom:14,
      filter:["!=", ["get", "hide_3d"], true], paint:bautenPaint() });
  }
  addMapImage("baum", treeIconUrl(), 48);
  addMapImage("pfeil", mapTheme === "hell" || mapTheme === "landeskarte" ? arrowIconUrl("#5b6672", "#ffffff") : arrowIconUrl("#f2f4f6", "#1b232c"), 40);
  addMapImage("pfeil-ern", arrowIconUrl("#ffffff", "#7a1414"), 40);
  if(vec) roadDirLayers(vec, "transportation").forEach(add);
  OSM_ICONS.forEach(k => addMapImage("osm-" + k, osmIconUrl(k), 44));
  lmap.addSource("parzellen", { type:"raster", tiles:[PARCEL_TILES], tileSize:256, minzoom:14, maxzoom:19, attribution:"© swisstopo, Kantone" });
  add({ id:"parzellen", type:"raster", source:"parzellen", minzoom:15, layout:{ visibility:infoOn.parzellen ? "visible" : "none" }, paint:{ "raster-opacity":0.7 } });
  lmap.addSource("osm", { type:"geojson", data:{ type:"FeatureCollection", features:osmFeat } });
  osmLayers(font).forEach(add);
  lmap.addSource("osm-3d", { type:"geojson", data:{ type:"FeatureCollection", features:[] } });
  add({ id:"osm-3d", type:"fill-extrusion", source:"osm-3d", minzoom:17,
    paint:{ "fill-extrusion-color":["get", "color"], "fill-extrusion-base":["get", "base"], "fill-extrusion-height":["get", "top"], "fill-extrusion-opacity":1 } });
  LANE_KEYS.forEach(k => addMapImage("spur-" + k, laneIconUrl(k), 64));
  lmap.addSource("osm-spuren", { type:"geojson", data:{ type:"FeatureCollection", features:laneFeat } });
  laneLayers(font).forEach(add);
  MACH_KINDS.forEach(k => ["running", "waiting", "broken", "off"].forEach(st => addMapImage("mi-" + k + "-" + st, machIconUrl(k, st), 64)));
  const g = siteGeo();
  lmap.addSource("site-areas", { type:"geojson", data:g.areas });
  lmap.addSource("site-pts", { type:"geojson", data:g.pts });
  lmap.addSource("site-edge", { type:"geojson", data:g.edge });
  const op = (on, off) => ["case", ["get", "dim"], off, on];
  add({ id:"site-fill", type:"fill", source:"site-areas", minzoom:13,
    paint:{ "fill-color":["get", "color"],
            "fill-opacity":["interpolate", ["linear"], ["zoom"], 13, op(0.35, 0.08), 17, op(0.2, 0.06), 19, op(0.13, 0.05)] } });   // nah heller, damit Maschinen und Zeichnungen gut sichtbar bleiben
  // Zeichnungen (unter dem Rand der Baustelle)
  addHatch();
  lmap.addSource("drawings", { type:"geojson", data:drawingGeo() });
  const dop = (on) => ["case", ["get", "dim"], 0.2, on];
  add({ id:"dr-belag", type:"fill", source:"drawings", filter:["match", ["get", "kind"], ["belag", "beet", "teich", "boeschung"], true, false],
    paint:{ "fill-color":["get", "color"], "fill-opacity":dop(["case", ["==", ["get", "kind"], "teich"], 0.55, 0.3]) } });
  add({ id:"dr-rasen", type:"fill", source:"drawings", filter:["==", ["get", "kind"], "rasen"],
    paint:{ "fill-pattern":"hatch-rasen", "fill-opacity":dop(1) } });
  add({ id:"dr-area-line", type:"line", source:"drawings", filter:["==", ["geometry-type"], "Polygon"],
    paint:{ "line-color":["get", "color"], "line-width":1.5, "line-opacity":dop(0.9) } });
  // Breite in Pixeln aus der Breite in Metern (bw, ohne Angabe 6 m): wie bisher 6 m = 1.6 px bei Zoom 14 und 95 px bei Zoom 20
  const bwPx = (f14, f20) => ["interpolate", ["exponential", 2], ["zoom"], 14, ["*", ["get", "bw"], f14], 20, ["*", ["get", "bw"], f20]];
  add({ id:"dr-strasse", type:"line", source:"drawings", maxzoom:16, filter:["==", ["get", "kind"], "strasse"],
    layout:{ "line-cap":"round", "line-join":"round" },
    paint:{ "line-color":["get", "color"], "line-opacity":dop(0.95), "line-width":bwPx(0.25, 15) } });     // ab Zoom 16 als 3D-Band (dr-band)
  // Strasse erneuern: rot-weiss gestreift wie ein Absperrband (nicht blinkend, nicht mit "defekt" zu verwechseln).
  // Ganze Strasse etwa 6 m breit, eine Seite halb so breit und zur Seite versetzt.
  const fullW = bwPx(1.6 / 6, 95 / 6);
  const halfW = bwPx(0.8 / 6, 48 / 6);
  const halfOff = ["interpolate", ["exponential", 2], ["zoom"], 14, ["*", ["*", ["get", "off"], ["get", "bw"]], 0.4 / 6], 20, ["*", ["*", ["get", "off"], ["get", "bw"]], 4]];
  const ern = ["==", ["get", "kind"], "erneuern"];
  add({ id:"dr-ern-full", type:"line", source:"drawings", filter:["all", ern, ["==", ["get", "w"], 1]],
    paint:{ "line-color":"#d93a3a", "line-width":fullW, "line-opacity":dop(0.95) } });
  add({ id:"dr-ern-full-w", type:"line", source:"drawings", filter:["all", ern, ["==", ["get", "w"], 1]],
    paint:{ "line-color":"#ffffff", "line-width":fullW, "line-dasharray":[1, 1], "line-opacity":dop(0.9) } });
  add({ id:"dr-ern-half", type:"line", source:"drawings", filter:["all", ern, ["<", ["get", "w"], 1]],
    paint:{ "line-color":"#d93a3a", "line-width":halfW, "line-offset":halfOff, "line-opacity":dop(0.95) } });
  add({ id:"dr-ern-half-w", type:"line", source:"drawings", filter:["all", ern, ["<", ["get", "w"], 1]],
    paint:{ "line-color":"#ffffff", "line-width":halfW, "line-offset":halfOff, "line-dasharray":[1, 1], "line-opacity":dop(0.9) } });
  // Nur eine Fahrtrichtung: weisse Pfeile auf dem Band zeigen, welche Richtung betroffen ist
  add({ id:"dr-ern-dir", type:"symbol", source:"drawings", minzoom:15, filter:["all", ern, ["<", ["get", "w"], 1]],
    layout:{ "symbol-placement":"line", "symbol-spacing":["interpolate", ["linear"], ["zoom"], 15, 70, 19, 170], "icon-image":"pfeil-ern",
             "icon-rotation-alignment":"map", "icon-pitch-alignment":"map", "icon-allow-overlap":true, "icon-ignore-placement":true,
             "icon-size":["interpolate", ["linear"], ["zoom"], 15, 0.55, 19, 1],
             "icon-rotate":["case", ["==", ["get", "off"], -1], 180, 0],
             "icon-offset":["interpolate", ["exponential", 2], ["zoom"], 14, ["literal", [0, 0.8]], 20, ["literal", [0, 48]]] },
    paint:{ "icon-opacity":dop(1) } });
  // Gezeichnete Strasse mit Fahrtrichtung (Einbahn): Pfeile in der Mitte
  add({ id:"dr-dir", type:"symbol", source:"drawings", minzoom:14.5, filter:["all", ["!=", ["get", "dir"], 0], ["==", ["get", "w"], 1]],
    layout:{ "symbol-placement":"line", "symbol-spacing":["interpolate", ["linear"], ["zoom"], 15, 70, 19, 170], "icon-image":["case", ern, "pfeil-ern", "pfeil"],
             "icon-rotation-alignment":"map", "icon-pitch-alignment":"map", "icon-allow-overlap":true, "icon-ignore-placement":true,
             "icon-size":["interpolate", ["linear"], ["zoom"], 15, 0.6, 19, 1.1], "icon-rotate":["case", ["==", ["get", "dir"], -1], 180, 0] },
    paint:{ "icon-opacity":dop(1) } });
  add({ id:"dr-zone", type:"fill", source:"drawings", filter:["==", ["get", "kind"], "tempo30"],
    paint:{ "fill-color":["get", "color"], "fill-opacity":dop(0.14) } });
  // Fussgängerstreifen: weisse Streifen auf dunklem Grund, etwa 4 m breit (bis Zoom 16, danach als 3D-Streifen auf der Fahrbahn)
  const zebW = ["interpolate", ["exponential", 2], ["zoom"], 14, 1.2, 20, 78];
  add({ id:"dr-zebra", type:"line", source:"drawings", maxzoom:16, filter:["==", ["get", "kind"], "fussgaenger"],
    paint:{ "line-color":"#26303b", "line-width":zebW, "line-opacity":dop(0.9) } });
  add({ id:"dr-zebra-w", type:"line", source:"drawings", maxzoom:16, filter:["==", ["get", "kind"], "fussgaenger"],
    paint:{ "line-color":"#f4f4f2", "line-width":zebW, "line-dasharray":[0.125, 0.125], "line-opacity":dop(1) } });
  add({ id:"dr-line", type:"line", source:"drawings", filter:["match", ["get", "kind"], ["hecke", "randstein", "leitplanke", "mauer", "zaun", "treppe", "gartenweg"], true, false],
    layout:{ "line-cap":"round", "line-join":"round" },
    paint:{ "line-color":["get", "color"], "line-opacity":dop(1), "line-width":["interpolate", ["linear"], ["zoom"], 14, 2, 19, 7] } });
  add({ id:"dr-leitung", type:"line", source:"drawings",
    filter:["match", ["get", "kind"], DRAW_ORDER.filter(k => DRAW_KINDS[k].leitung && DRAW_KINDS[k].g === "line"), true, false],
    layout:{ "line-join":"round" },
    paint:{ "line-color":["get", "color"], "line-opacity":dop(1), "line-width":3, "line-dasharray":[2, 1.2] } });
  add({ id:"site-line", type:"line", source:"site-areas", minzoom:13,
    paint:{ "line-color":["case", ["get", "sel"], cssVar("--sel"), ["get", "color"]],
            "line-width":["case", ["get", "sel"], 5, 3], "line-opacity":op(1, 0.25) } });
  // Gezeichnete Strassen nah als flaches 3D-Band (Fahrbahn, Randstein, Trottoir, Velostreifen, Mittellinie), Grünstreifen schraffiert
  roadBandLast = roadBandKey();
  lmap.addSource("road-band", { type:"geojson", data:roadBandGeo() });
  add({ id:"dr-band", type:"fill-extrusion", source:"road-band", minzoom:16, filter:["!=", ["get", "t"], "gruen"],
    paint:{ "fill-extrusion-color":["get", "color"], "fill-extrusion-base":["get", "base"], "fill-extrusion-height":["get", "top"], "fill-extrusion-opacity":1 } });
  add({ id:"dr-band-gruen", type:"fill-extrusion", source:"road-band", minzoom:16, filter:["==", ["get", "t"], "gruen"],
    paint:{ "fill-extrusion-pattern":"hatch-rasen", "fill-extrusion-base":["get", "base"], "fill-extrusion-height":["get", "top"], "fill-extrusion-opacity":1 } });
  // Gezeichnete Ausstattung als 3D-Modell (Leitplanke, Randstein, Pfosten, Fussgängerstreifen, Tafel der Tempo-30-Zone)
  draw3dLast = draw3dKey();
  lmap.addSource("draw-3d", { type:"geojson", data:draw3dGeo() });
  add({ id:"dr-3d", type:"fill-extrusion", source:"draw-3d", minzoom:16,
    paint:{ "fill-extrusion-color":["get", "color"], "fill-extrusion-base":["get", "base"], "fill-extrusion-height":["get", "top"], "fill-extrusion-opacity":1 } });
  POINT_ICONS.forEach(k => addMapImage("dk-" + k, pointIconUrl(k), 40));
  add({ id:"dr-point", type:"symbol", source:"drawings", minzoom:15, filter:["match", ["get", "kind"], POINT_ICONS, true, false],
    layout:{ "icon-image":["concat", "dk-", ["get", "kind"]], "icon-allow-overlap":true, "icon-size":["interpolate", ["linear"], ["zoom"], 15, 0.5, 19, 1] },
    paint:{ "icon-opacity":dop(1) } });
  // Bäume, Beschriftung der Zeichnungen, Maschinen
  add({ id:"dr-tree", type:"symbol", source:"drawings", filter:["==", ["get", "kind"], "baum"], minzoom:14,
    layout:{ "icon-image":"baum", "icon-allow-overlap":true, "icon-size":["interpolate", ["linear"], ["zoom"], 14, 0.5, 18, 1.4] },
    paint:{ "icon-opacity":dop(1) } });
  const labPaint = Object.assign({ "text-halo-width":1.5, "text-opacity":dop(1) }, labelInk());
  add({ id:"dr-label", type:"symbol", source:"drawings", minzoom:15.5,
    filter:["==", ["geometry-type"], "LineString"],
    layout:{ "text-field":["get", "text"], "text-font":font, "text-size":11, "symbol-placement":"line", "text-max-angle":40 },
    paint:labPaint });
  add({ id:"dr-label-area", type:"symbol", source:"drawings", minzoom:15.5,
    filter:["==", ["geometry-type"], "Polygon"],
    layout:{ "text-field":["get", "text"], "text-font":font, "text-size":11 },
    paint:labPaint });
  const mpos = machinePositions();
  lmap.addSource("machines", { type:"geojson", data:machineGeo(mpos) });
  lmap.addSource("machines3d", { type:"geojson", data:mach3dGeo(mpos) });
  // Nah: Maschinen als 3D-Modelle in echter Grösse, Ring am Boden in der Statusfarbe, Name darüber
  add({ id:"mach-ring", type:"line", source:"machines3d", minzoom:16.5, filter:["==", ["get", "ring"], true],
    paint:{ "line-color":["get", "color"], "line-width":["interpolate", ["linear"], ["zoom"], 16.5, 2, 20, 6], "line-opacity":["case", ["get", "dim"], 0.3, 1] } });
  add({ id:"mach-3d", type:"fill-extrusion", source:"machines3d", minzoom:16.5, filter:["==", ["get", "part"], true],
    paint:{ "fill-extrusion-color":["get", "color"], "fill-extrusion-base":["get", "base"], "fill-extrusion-height":["get", "top"], "fill-extrusion-opacity":1 } });
  /* Schrift über dem Modell: Abstand in Schrifthöhen = Meter (lift) mal Pixel pro Meter. Gerechnet für die Mitte jeder Zoomstufe,
     weil MapLibre den Abstand nur je ganze Zoomstufe neu setzt. Defekte zuerst, damit ihre Schrift bei Platzmangel bleibt. */
  add({ id:"mach-label", type:"symbol", source:"machines", minzoom:17.5,
    layout:{ "text-field":["get", "label"], "text-font":font, "text-size":12, "text-anchor":"bottom",
             "text-radial-offset":["interpolate", ["exponential", 2], ["zoom"], 17, ["*", ["get", "lift"], 0.29], 20, ["*", ["get", "lift"], 2.33]],
             "symbol-sort-key":["-", 3, ["get", "rank"]] },
    paint:Object.assign({ "text-halo-width":1.8, "text-opacity":["case", ["get", "dim"], 0.35, 1] }, labelInk()) });
  // Weiter weg: Bild je Art und Status (die Modelle wären nur ein paar Pixel gross). Defekte liegen obenauf.
  add({ id:"mach-icon", type:"symbol", source:"machines", minzoom:14.5, maxzoom:17.5,
    layout:{ "icon-image":["get", "img"], "icon-allow-overlap":true, "icon-ignore-placement":true,
             "icon-size":["interpolate", ["linear"], ["zoom"], 14.5, 0.6, 16.5, 0.85, 17.5, 1],
             "symbol-sort-key":["get", "rank"] },
    paint:{ "icon-opacity":["case", ["get", "dim"], 0.25, 1] } });
  add({ id:"mach-icon-text", type:"symbol", source:"machines", minzoom:15.5, maxzoom:17.5,
    layout:{ "text-field":["get", "label"], "text-font":font, "text-size":11, "text-anchor":"top",
             "text-offset":["interpolate", ["linear"], ["zoom"], 15.5, ["literal", [0, 1.1]], 17.5, ["literal", [0, 1.5]]],
             "symbol-sort-key":["-", 3, ["get", "rank"]] },
    paint:Object.assign({ "text-halo-width":1.5, "text-opacity":["case", ["get", "dim"], 0.3, 1] }, labelInk()) });
  // Vorschau beim Zeichnen (ganz oben)
  lmap.addSource("draw-preview", { type:"geojson", data:previewGeo() });
  add({ id:"dp-fill", type:"fill", source:"draw-preview", filter:["==", ["geometry-type"], "Polygon"],
    paint:{ "fill-color":cssVar("--sel"), "fill-opacity":0.2 } });
  add({ id:"dp-band", type:"line", source:"draw-preview", filter:["all", ["==", ["geometry-type"], "LineString"], ["==", ["get", "band"], true]],
    paint:{ "line-color":"#d93a3a", "line-opacity":0.55,
            "line-width":["interpolate", ["exponential", 2], ["zoom"], 14, ["*", ["get", "w"], 1.6], 20, ["*", ["get", "w"], 95]],
            "line-offset":halfOff } });
  add({ id:"dp-line", type:"line", source:"draw-preview", filter:["==", ["geometry-type"], "LineString"],
    paint:{ "line-color":cssVar("--sel"), "line-width":3, "line-dasharray":[1.5, 1] } });
  add({ id:"dp-pts", type:"circle", source:"draw-preview", filter:["==", ["geometry-type"], "Point"],
    paint:{ "circle-radius":["case", ["==", ["get", "sel"], true], 11, ["==", ["get", "tap"], true], 7, 6], "circle-color":["case", ["any", ["==", ["get", "tap"], true], ["==", ["get", "sel"], true]], cssVar("--sel"), "#ffffff"],
            "circle-stroke-color":["case", ["==", ["get", "tap"], true], "#ffffff", cssVar("--sel")], "circle-stroke-width":3 } });
  add({ id:"site-dot", type:"circle", source:"site-pts", maxzoom:13.5,
    paint:{ "circle-radius":["case", ["get", "sel"], 9, 7], "circle-color":["get", "color"],
            "circle-stroke-width":["case", ["get", "sel"], 3, 1.5],
            "circle-stroke-color":["case", ["get", "sel"], cssVar("--sel"), "#0f1419"],
            "circle-opacity":op(1, 0.25), "circle-stroke-opacity":op(1, 0.25) } });
  const siteText = { "text-font":font, "text-size":12, "text-max-width":16,
             "symbol-sort-key":["case", ["get", "sel"], 0, ["==", ["get", "status"], "broken"], 1, 2] };
  const sitePaint = Object.assign({ "text-halo-width":1.6, "text-opacity":op(1, 0.35) }, labelInk());
  add({ id:"site-label", type:"symbol", source:"site-pts", minzoom:11, maxzoom:16.5,
    layout:Object.assign({ "text-field":["step", ["zoom"], ["get", "label"], 13.5, ["concat", ["get", "label"], "\n", ["get", "sub"]]],
             "text-offset":[0, 1.3], "text-anchor":"top" }, siteText), paint:sitePaint });
  // Nah: Name und Zustand oben am Rand der Baustelle, nicht mitten zwischen den Maschinen
  add({ id:"site-label-edge", type:"symbol", source:"site-edge", minzoom:16.5,
    layout:Object.assign({ "text-field":["concat", ["get", "label"], "\n", ["get", "sub"]], "text-anchor":"bottom" }, siteText), paint:sitePaint });
  SITE_LAYERS.forEach(id=>{
    lmap.on("mouseenter", id, ()=>{ lmap.getCanvas().style.cursor = "pointer"; });
    lmap.on("mouseleave", id, ()=>{ lmap.getCanvas().style.cursor = ""; });
  });
  // Störung: rot blinkend wie überall sonst (nur der Rand, nur solange eine Baustelle gestört ist)
  blinkTimer = setInterval(()=>{
    if(!lmap || !mapReady || !lmap.getLayer("site-line")) return;
    const any = sites.some(x => siteStatus(x) === "broken");
    blinkOn = any ? !blinkOn : true;
    const v = blinkOn ? 1 : 0.15;
    lmap.setPaintProperty("site-line", "line-opacity", ["case", ["get", "dim"], 0.25, ["==", ["get", "status"], "broken"], v, 1]);
    lmap.setPaintProperty("site-dot", "circle-opacity", ["case", ["get", "dim"], 0.25, ["==", ["get", "status"], "broken"], v, 1]);
    if(lmap.getLayer("mach-icon")) lmap.setPaintProperty("mach-icon", "icon-opacity", ["case", ["get", "dim"], 0.25, ["==", ["get", "status"], "broken"], v, 1]);
    if(lmap.getLayer("mach-ring")) lmap.setPaintProperty("mach-ring", "line-opacity", ["case", ["get", "dim"], 0.3, ["==", ["get", "status"], "broken"], v, 1]);
  }, 700);
}

async function initRealMap(cam){
  if(MODE !== "3d" || lmap) return;
  if(!(await loadMapLibre())) return;                    // ohne Internet bleibt die Skizze
  if(MODE !== "3d" || lmap) return;                      // inzwischen umgestellt
  try{
    $("map").classList.add("real");
    lmap = new maplibregl.Map({
      container:"lmap", style:MAP_STYLE, center:cam ? cam.center : [8.85, 47.235], zoom:cam ? cam.zoom : 11.5,
      pitch:cam ? cam.pitch : 55, bearing:cam ? cam.bearing : -15,
      maxPitch:70, maxZoom:20, attributionControl:{ compact:true }
    });
    lmap.addControl(new maplibregl.NavigationControl({ visualizePitch:true }), "top-right");
    lmap.on("load", ()=>{
      if(!lmap) return;
      lmap.addSource("dem", { type:"raster-dem", tiles:[DEM_TILES], encoding:"terrarium", tileSize:256, maxzoom:15,
        attribution:"Höhen © Mapzen" });
      lmap.addSource("dem-hs", { type:"raster-dem", tiles:[DEM_TILES], encoding:"terrarium", tileSize:256, maxzoom:15 });   // eigene Quelle fürs Relief (bessere Darstellung)
      const first = lmap.getStyle().layers.find(l => l.type === "symbol");
      if(!rasterTheme()) lmap.addLayer({ id:"relief", type:"hillshade", source:"dem-hs",
        paint:mapTheme === "dunkel" ? { "hillshade-exaggeration":0.6, "hillshade-shadow-color":"#05080b", "hillshade-highlight-color":"#2a3542" }
                                     : { "hillshade-exaggeration":0.35, "hillshade-shadow-color":"#6b7380", "hillshade-highlight-color":"#ffffff" } }, first ? first.id : undefined);
      styleBasemap();
      addMapLayers();
      mapReady = true;
      set3D(cam ? cam.pitch > 0 : true, !!cam);
      applyInfos();
      lmap.on("idle", settleTerrain);
      lmap.on("idle", chCheck);
      lmap.on("error", e=>{ if(e && e.sourceId === "swisstopo" && (!e.tile || ++chErr >= 5)) chFallback("Dienst nicht erreichbar"); });
      lmap.on("moveend", settleSoon);
      lmap.on("moveend", ()=>{ clearTimeout(osmTimer); osmTimer = setTimeout(osmLoad, 600); infosRefresh(); osm3dRefresh(); });
      lmap.on("sourcedata", e=>{ if(e && e.sourceId === "dem" && e.tile) settleSoon(); });   // Höhendaten neu da
      lmap.on("movestart", e=>{ if(e && e.originalEvent) flySeq++; });                       // Finger oder Maus: keine Nachfahrt
      if(!cam) showOverview(0);
      render();
    });
    lmap.on("click", e=>{
      if(pickCb){
        const cb = pickCb; pickCb = null;
        $("map").classList.remove("picking"); $("pickBar").hidden = true;
        cb(e.lngLat.lat, e.lngLat.lng);
        return;
      }
      if(drawState){ drawTap([e.lngLat.lng, e.lngLat.lat]); return; }
      if(!mapReady || !e.point) return;
      const f = lmap.queryRenderedFeatures(e.point, { layers:SITE_LAYERS.filter(id => lmap.getLayer(id)) });
      if(!f.length) return;
      const pr = f[0].properties || {};
      if(pr.drw){ tapDrawing(pr.id); return; }                    // Zeichnung antippen: Bearbeiten (wer darf) oder Angaben
      const mid = pr.mid || (f[0].layer && /^mach-/.test(f[0].layer.id) ? pr.id : null) || (pr.img ? pr.id : null);
      const m = mid ? machines.find(x => String(x.id) === String(mid)) : null;
      selectSite(pr.site || pr.id);
      if(m){ showMachinePopup(m); hlMachine = String(m.id); render(); setTimeout(()=>{ if(hlMachine === String(m.id)){ hlMachine = null; softRender(); } }, 4000); }
    });
    // Wenn der Kartenstil nicht lädt (kein Internet, gesperrt), zurück zur Skizze
    lmap.on("error", e=>{
      if(!mapReady && !(e && (e.sourceId || e.tile))) setTimeout(fallbackToSketch, 0);
    });
    setTimeout(()=>{ if(lmap && !mapReady) fallbackToSketch(); }, 10000);
  }catch(e){
    fallbackToSketch();
  }
}

// Zeichnung auf der Karte angetippt: Baustelle öffnen, dann "Bearbeiten" (Zeichner und Admins) oder nur die Angaben zeigen
function tapDrawing(id){
  const d = drawings.find(x => String(x.id) === String(id));
  if(!d) return;
  selectSite(d.site, true);
  if(canDeleteDrawing(d)) modalEditDrawing(d);
  else toast(drawingTitle(d) + (drawingMeasure(d) ? ", " + drawingMeasure(d) : "") + ", gezeichnet von " + (d.by || "?") + ". Ändern darf nur, wer gezeichnet hat, oder ein Admin.");
}
function set3D(on, keepView){
  is3D = on;
  const b = $("btn3d");
  if(b) b.classList.toggle("active", on);
  if(!lmap || !mapReady) return;
  lmap.setTerrain(on ? { source:"dem", exaggeration:1.4 } : null);
  osmIconRange();
  if(!keepView) lmap.easeTo({ pitch:on ? 55 : 0, bearing:on ? -15 : 0, duration:800 });   // nach "Kartenart" bleibt der Blickwinkel
}
/* Gelände (MapLibre 4.7.1): Nach Kamerafahrten aus dem Code (Baustelle, Maschine, Übersicht) bleibt die Höhe der Kartenmitte
   auf dem alten Wert stehen, oft 0 m, weil die Höhendaten noch nicht da waren. Eine Fahrt nah heran (Zoom 19) endet dann
   unter dem Gelände: MapLibre hebt die Kamera auf den Boden, der Blick wird flach und die Karte leer. Darum die Höhe vor jeder
   Fahrt und nach dem Laden nachführen. Die Kamera bleibt dabei, wo sie ist (gleiches Bild), nur die Mitte liegt danach richtig
   auf dem Gelände. freezeElevation ist eine Option von MapLibre selbst (so beenden die Finger-Gesten ihre Bewegung). */
function settleTerrain(){
  if(!lmap || !mapReady || !lmap.getTerrain() || lmap.isMoving()) return;
  const d = lmap.queryTerrainElevation(lmap.getCenter());
  if(d && Math.abs(d) > 3) lmap.easeTo({ center:lmap.getCenter(), duration:0, freezeElevation:true });
}
let settleTimer = 0;
const settleSoon = () => { clearTimeout(settleTimer); settleTimer = setTimeout(settleTerrain, 300); };
/* Kamerafahrt mit Gelände. MapLibre 4.7.1 rechnet das Ziel mit der Höhe der jetzigen Mitte. Liegt das Ziel höher oder tiefer,
   landet die Kamera zu tief (bei Zoom 19 sogar im Boden) und schaut neben das Ziel. Darum Zoom und Mitte so anpassen, dass die
   Kamera in der gewünschten Höhe über dem Ziel steht und genau auf das Ziel am Boden schaut. Ohne Höhendaten: normale Fahrt. */
let flySeq = 0;                                                  // jede neue Fahrt oder Geste bricht die alte Nachfahrt ab
function flyCam(center, zoom, pitch, duration){
  if(lmap.isMoving()) lmap.stop();                             // laufende Fahrt beenden, damit die Höhe stimmt
  settleTerrain();
  const id = ++flySeq, o = { center, zoom, duration };
  if(pitch != null) o.pitch = pitch;
  let again = false;
  if(lmap.getTerrain()){
    const dh = lmap.queryTerrainElevation(center), base = lmap.transform ? lmap.transform.elevation : 0;
    if(dh && Math.abs(dh) > 1 && Math.abs(dh + base) > 1){                 // Ziel hat Höhendaten und liegt anders hoch
      const lat = center[1] * Math.PI / 180, p = (pitch == null ? lmap.getPitch() : pitch) * Math.PI / 180, b = lmap.getBearing() * Math.PI / 180;
      const ppm = Math.pow(2, zoom) * 512 / (40075016.686 * Math.cos(lat));                                 // Pixel pro Meter beim Zielzoom
      const h = Math.cos(p) * 0.5 * (lmap.getCanvas().clientHeight || 600) / Math.tan(0.6435 / 2) / ppm;   // Kamerahöhe über der Mitte (m)
      const f = 1 + dh / h;
      again = f < 0.5;                                          // Ziel viel tiefer: so tief kommt die Fahrt nicht, danach hinunter
      o.zoom = Math.min(20, zoom - Math.log(Math.max(0.25, f)) / Math.LN2);
      const s = dh * Math.tan(p);                                       // die gerechnete Mitte liegt um dh tiefer: so weit hinter dem Ziel
      o.center = [center[0] + s * Math.sin(b) / (111320 * Math.cos(lat)), center[1] + s * Math.cos(b) / 110574];
    }
  }
  lmap.flyTo(o);
  if(again) lmap.once("moveend", ()=>{
    if(id !== flySeq || !lmap) return;
    settleTerrain();                                           // jetzt stimmt die Höhe am Ziel
    lmap.easeTo({ center, zoom, duration:700 });
  });
}

function showOverview(ms){
  if(!lmap || !mapReady) return;
  const b = new maplibregl.LngLatBounds();
  sites.concat([DEPOT]).forEach(s => b.extend([s.lng, s.lat]));
  settleTerrain();
  lmap.fitBounds(b, { padding:70, maxZoom:14, pitch:is3D ? 55 : 0, bearing:is3D ? -15 : 0, duration:typeof ms === "number" ? ms : 900 });
}

// Baustellen auf der echten Karte aktualisieren (keine Kärtchen mehr, alles ist Teil der Karte)
function syncMapSites(){
  if(!lmap || !mapReady) return;
  const a = lmap.getSource("site-areas"), p = lmap.getSource("site-pts");
  if(!a || !p) return;
  const g = siteGeo();
  a.setData(g.areas); p.setData(g.pts);
  const ed = lmap.getSource("site-edge"); if(ed) ed.setData(g.edge);
  const mpos = machinePositions();
  const ms = lmap.getSource("machines"); if(ms) ms.setData(machineGeo(mpos));
  const m3 = lmap.getSource("machines3d"); if(m3) m3.setData(mach3dGeo(mpos));
  if(machPopup && popupMid){                                   // offenes Fenster live nachführen
    const m = machines.find(x => String(x.id) === popupMid), p = mpos.get(popupMid);
    if(!m || !p) closeMachPopup(); else { machPopup.setLngLat(p.pos); if(machPopup.setDOMContent) machPopup.setDOMContent(machineInfo(m)); }
  }
  const dr = lmap.getSource("drawings"); if(dr) dr.setData(drawingGeo());
  const rb = lmap.getSource("road-band"), rk = roadBandKey(); if(rb && rk !== roadBandLast){ roadBandLast = rk; rb.setData(roadBandGeo()); }
  const d3 = lmap.getSource("draw-3d"), dk = draw3dKey(); if(d3 && dk !== draw3dLast){ draw3dLast = dk; d3.setData(draw3dGeo()); }
}

$("btn3d").onclick = ()=>set3D(!is3D);
$("themeSel").value = mapTheme;
$("themeSel").onchange = e => setMapTheme(e.target.value);
$("btnOverview").onclick = ()=>showOverview();
$("btnInfos").onclick = ()=>modalInfos();
