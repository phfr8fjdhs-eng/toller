/* Baustellen-Dashboard: Basis. Einstellungen, Modus (Leicht oder 3D), gemeinsamer Zustand, Hilfen, Zwei-Schritt-Knopf, Formulare.
   Wird als erstes Modul geladen. Alle Module sind normale Skripte (kein Build-Schritt) und teilen sich die globalen Namen. */
/* =============================================================== Einstellungen */
const CFG = Object.assign({ supabaseUrl:"", supabaseKey:"", depot:{ lat:47.2340, lng:8.8600 } }, window.APP_CONFIG || {});
const LIVE = !!(CFG.supabaseUrl && CFG.supabaseKey);

const SPARTEN = { garten:"Gartenbau", strasse:"Strassenbau", tief:"Tiefbau" };
const TAG = { garten:"G", strasse:"S", tief:"T" };
const LABEL = { running:"Läuft", waiting:"Wartet", broken:"Defekt", off:"Im Werkhof" };
const SHORT = { running:"Läuft", waiting:"Wartet", broken:"Defekt", off:"Werkhof" };
const TYPEN = ["Bagger","Minibagger","Dumper","Walze","Fertiger","LKW","Radlader","Teleskoplader","Rüttelplatte","Mäher"];

/* =============================================================== Modus: Leicht oder 3D
   Leicht: keine Karte, kein 3D, Szenen werden erst beim Hinscrollen gezeichnet. Spart Arbeitsspeicher und Daten (ältere Handys).
   3D: Karte mit Gelände und 3D-Ansicht der Baustelle (Computer). Die Bibliotheken dafür werden erst im 3D-Modus geladen.
   Beim ersten Öffnen wählt die Seite nach Gerät (kleiner Bildschirm, wenig Speicher, Datensparmodus -> Leicht).
   Die Wahl per Knopf wird auf dem Gerät gemerkt. Zum Ausprobieren: Adresse mit ?modus=leicht oder ?modus=3d. */
let MODE = "3d";
const pendingLoads = {};
function loadScript(url){
  if(!pendingLoads[url]){
    pendingLoads[url] = new Promise(res=>{
      const sc = document.createElement("script");
      sc.src = url; sc.onload = ()=>res(true);
      sc.onerror = ()=>{ delete pendingLoads[url]; res(false); };
      document.head.appendChild(sc);
    });
  }
  return pendingLoads[url];
}
function loadCss(url){
  if(document.querySelector('link[href="' + url + '"]')) return;
  const l = document.createElement("link"); l.rel = "stylesheet"; l.href = url; document.head.appendChild(l);
}
// Module, die nur der Modus 3D braucht, werden erst bei Bedarf geladen, im Modus Leicht nie (spart Arbeitsspeicher auf dem Handy):
// Karte und Zeichnen auf der Karte beim Wechsel in den Modus 3D, die 3D-Ansicht beim ersten Tipp auf "3D-Ansicht".
function loadKarte(){ return loadScript("js/karte.js").then(ok => ok && loadScript("js/karte-zeichnen.js")); }
function loadDrei(){ return loadScript("js/drei.js"); }
function detectMode(){
  const q = new URLSearchParams(location.search).get("modus");
  if(q === "leicht" || q === "3d") return q;
  try{ const v = localStorage.getItem("modus"); if(v === "leicht" || v === "3d") return v; }catch(e){}
  const small = Math.min(screen.width || 9999, screen.height || 9999) < 700;           // Handy
  const lowMem = !!navigator.deviceMemory && navigator.deviceMemory <= 2;
  const lowCpu = !!navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2;
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  return (small || lowMem || lowCpu || saveData) ? "leicht" : "3d";
}
function setMode(m, persist){
  MODE = m;
  document.body.classList.toggle("leicht", m === "leicht");
  const b = $("modeBtn");
  b.textContent = m === "leicht" ? "Modus: Leicht" : "Modus: 3D";
  b.setAttribute("aria-label", "Modus wechseln, jetzt " + (m === "leicht" ? "Leicht" : "3D"));
  if(persist){ try{ localStorage.setItem("modus", m); }catch(e){} }
  if(m === "leicht"){
    if(typeof close3D === "function") close3D();
    if(lmap) fallbackToSketch();                       // Karte abbauen, gibt Arbeitsspeicher frei
  } else if(!lmap){
    loadKarte().then(ok => { if(ok) initRealMap(); });   // ohne Modul bleibt die Skizze
  }
  render();
}

const DEPOT = { id:"depot", name:"Werkhof", sparte:null, lat:CFG.depot.lat, lng:CFG.depot.lng };

/* =============================================================== Zustand */
let sites = [];        // { id, name, sparte, lat, lng, x?, y? }
let machines = [];     // { id, name, typ, sparte, site (Baustellen-Id oder null), status, reason }
let needs = [];        // Bedarf: { id, site, text, author, createdBy, createdAt, done, doneBy }
let needsOk = true;    // false, wenn die Datenbank noch keine Tabelle needs hat (schema.sql erneut ausführen)
let customMats = [];   // eigene Materialien der Mitarbeiter (zusätzlich zum Katalog): { id, name, by, createdBy }
let drawings = [];     // Zeichnungen auf der Karte: { id, site, kind, geom (GeoJSON), label, by, createdBy, at }
let drawingsOk = true; // false, wenn die Datenbank noch keine Tabelle drawings hat (schema.sql erneut ausführen)
let matsOk = true;     // false, wenn die Datenbank noch keine Tabelle materials hat (Katalog und freie Eingabe gehen trotzdem)
let demoDowntimes = []; // nur Demo: Verlauf der Störungen dieser Sitzung (Live: Tabelle downtimes, wird erst beim Öffnen geladen)
let selected = null;
const filter = new Set();      // gewählte Sparten, leer = alle (Mehrfachauswahl)
let incidents = 0;
let pressing = false, pressStart = 0;
let localId = 0;
const logs = [];
const seenLog = new Set();

let sb = null, me = null, channel = null, subscribedOnce = false;
let pickCb = null, pickDraft = null, pickAbort = null;   // pickAbort: was "Abbrechen" in der blauen Leiste tut (sonst zurück zur Baustelle)
let didOverview = false;
/* =============================================================== Hilfen */
function el(tag, cls, text){
  const e = document.createElement(tag);
  if(cls) e.className = cls;
  if(text !== undefined) e.textContent = text;
  return e;
}
const $ = id => document.getElementById(id);
const loc = m => m.site || "depot";
const siteOf = m => sites.find(s => s.id === m.site) || null;
const findSite = id => id === "depot" ? DEPOT : sites.find(s => s.id === id) || null;
const showSparte = sp => filter.size === 0 || filter.has(sp);
const isAdmin = () => !LIVE || (me && me.role === "admin");
const where = m => { const s = siteOf(m); return s ? " (" + s.name + ")" : ""; };
const timeStr = d => new Date(d).toLocaleTimeString("de-CH", { hour:"2-digit", minute:"2-digit", second:"2-digit" });

function siteStatus(s){
  const ms = machines.filter(m => m.site === s.id);
  if(ms.some(m => m.status === "broken")) return "broken";
  if(ms.some(m => m.status === "waiting")) return "waiting";
  if(ms.some(m => m.status === "running")) return "running";
  return "off";
}
const RANK = { broken:0, waiting:1, running:2, off:3 };

// Position auf der Skizze (Prozent). Eigene Werte nutzen, sonst aus lat/lng berechnen.
function pos(s){
  if(typeof s.x === "number" && typeof s.y === "number") return { x:s.x, y:s.y };
  const pts = sites.concat([DEPOT]);
  const lats = pts.map(p => p.lat), lngs = pts.map(p => p.lng);
  const minLat = Math.min.apply(null, lats), maxLat = Math.max.apply(null, lats);
  const minLng = Math.min.apply(null, lngs), maxLng = Math.max.apply(null, lngs);
  return {
    x: 12 + 76 * (s.lng - minLng) / ((maxLng - minLng) || 1),
    y: 12 + 76 * (maxLat - s.lat) / ((maxLat - minLat) || 1)
  };
}

let toastTimer = null;
function toast(msg, isErr){
  const t = $("toast");
  t.textContent = msg;
  t.className = isErr ? "err" : "";
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>{ t.hidden = true; }, isErr ? 6000 : 3000);
}

function pushLog(text, ts, id){
  if(id !== undefined && id !== null){
    if(seenLog.has(id)) return;
    seenLog.add(id);
  }
  logs.unshift(timeStr(ts || Date.now()) + "  " + text);
  if(logs.length > 8) logs.length = 8;
}
async function addLog(text){
  if(!LIVE){ pushLog(text); return; }
  const full = (me ? text + " (" + me.name + ")" : text).slice(0, 300);
  const r = await sb.from("activity").insert({ text: full }).select().single();
  if(!r.error && r.data) pushLog(r.data.text, r.data.created_at, r.data.id);
}
// Zwei-Schritt-Knopf statt confirm(): erster Tipp fragt nach, zweiter führt aus
// Der Zustand liegt ausserhalb der Anzeige, damit ein Neuzeichnen (z. B. durch eine Änderung
// von einem anderen Handy) die Rückfrage nicht zurücksetzt.
const armedUntil = {};
function confirmBtn(label, key, onConfirm){
  const isArmed = ()=> (armedUntil[key] || 0) > Date.now();
  const b = el("button", "danger", isArmed() ? "Sicher? Nochmal tippen" : label);
  b.onclick = ()=>{
    if(!isArmed()){
      armedUntil[key] = Date.now() + 4000;
      b.textContent = "Sicher? Nochmal tippen";
      setTimeout(()=>{ if(!isArmed() && b.isConnected) b.textContent = label; }, 4100);
    } else {
      delete armedUntil[key];
      onConfirm();
    }
  };
  return b;
}

let lmap = null, mapReady = false, is3D = true;
let drawState = null;                  // { site, kind, label, pts:[[lng,lat], …] } solange gezeichnet wird
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const STATUS_VAR = { running:"--ok", waiting:"--wait", broken:"--bad", off:"--off" };
let machPopup = null, popupMid = null, hlMachine = null;
/* =============================================================== Formulare */
function closeModal(){ const m = $("modal"); if(m) m.remove(); }
function openModal(title, body, wide){
  closeModal();
  const ov = el("div", "overlay modalov"); ov.id = "modal";
  const card = el("div", "card" + (wide ? " wide" : ""));
  const h = el("div", "cardhead");
  h.appendChild(el("h2", "", title));
  const x = el("button", "", "Schliessen"); x.onclick = closeModal;
  h.appendChild(x);
  card.appendChild(h); card.appendChild(body); ov.appendChild(card);
  document.body.appendChild(ov);
}
function field(label, input){
  const l = el("label"); l.appendChild(el("span", "", label)); l.appendChild(input); return l;
}
// Wie field, aber ohne <label> aussen herum (für Gruppen mit eigenen Kästchen, Labels dürfen nicht verschachtelt sein)
function group(label, content){
  const g = el("div", "fld"); g.appendChild(el("span", "", label)); g.appendChild(content); return g;
}
function input(type, value, id){
  const i = el("input"); i.type = type; i.value = value === undefined ? "" : value; if(id) i.id = id; i.autocomplete = "off"; return i;
}
function select(options, value, id){
  const s = el("select"); if(id) s.id = id;
  options.forEach(o=>{ const op = el("option", "", o[1]); op.value = o[0]; s.appendChild(op); });
  s.value = value; return s;
}
function datalist(id, items){
  const d = el("datalist"); d.id = id;
  items.forEach(i=>{ const o = el("option"); o.value = i; d.appendChild(o); });
  return d;
}

