/* Baustellen-Dashboard: Datenbank. Demo-Daten, Änderungen an Maschinen, Wartung, Fotos, Anlegen und Löschen, Material,
   Verlauf (Daten), Live-Modus mit Anmeldung, Laden, Echtzeit und Verbindung, Demo-Simulation. Sicherheit liegt in der Datenbank (schema.sql). */

/* =============================================================== Demo-Daten */
function loadDemo(){
  sites = [
    { id:"s1", name:"Birkenweg",         sparte:"garten",x:16, y:24, lat:47.2300, lng:8.8420 },
    { id:"s2", name:"Umfahrung Nord",    sparte:"strasse",x:55, y:18, lat:47.2560, lng:8.8480 },
    { id:"s3", name:"Kanal Bahnhofstr.", sparte:"tief",x:38, y:52, lat:47.2258, lng:8.8212 },
    { id:"s4", name:"Park Seeblick",     sparte:"garten",x:82, y:46, lat:47.2335, lng:8.8185 },
    { id:"s5", name:"Kreisel Eschenbach",sparte:"strasse",extra:["tief"],x:18, y:76, lat:47.2406, lng:8.9221 }
  ];
  const M = (id,name,typ,sparte,site,status) => ({ id, name, typ, sparte, site, status, reason:"", h:0, hs:0, iv:null, due:null });
  machines = [
    M(1,"Bagger 1","Bagger","tief","s3","running"), M(2,"Minibagger 1","Minibagger","tief","s3","running"),
    M(3,"Dumper 1","Dumper","tief","s3","running"), M(4,"Walze 1","Walze","strasse","s2","running"),
    M(5,"Fertiger 1","Fertiger","strasse","s2","running"), M(6,"LKW 1","LKW","strasse","s2","running"),
    M(7,"Radlader 1","Radlader","strasse","s5","running"), M(8,"Rüttelplatte","Rüttelplatte","strasse","s5","running"),
    M(9,"Minibagger 2","Minibagger","garten","s1","running"), M(10,"Dumper 2","Dumper","garten","s1","running"),
    M(11,"Radlader 2","Radlader","garten","s4","running"), M(12,"Aufsitzmäher","Mäher","garten","s4","running"),
    M(13,"Bagger 2","Bagger","tief",null,"off"), M(14,"LKW 2","LKW","strasse",null,"off"),
    M(15,"Teleskoplader","Teleskoplader","garten",null,"off")
  ];
  // Wartung (Demo): Bagger 1 bald, Walze 1 fällig, LKW 1 Termin in drei Tagen, Dumper 1 in Ordnung
  Object.assign(machines[0], { h:1180, hs:700, iv:500 });
  Object.assign(machines[3], { h:2600, hs:2300, iv:250 });
  Object.assign(machines[5], { h:3400, hs:3300, iv:null, due:isoDay(3) });
  Object.assign(machines[2], { h:900, hs:800, iv:500 });
  const N = (id,site,text,hours) => ({ id, site, text, author:"Demo", createdBy:"demo", createdAt:new Date(Date.now() - hours * 3600000).toISOString(), done:false, doneBy:"" });
  needs = [
    N("b1","s2","Asphalt: 2 Lieferungen bis Mittwoch",20), N("b2","s3","20 m³ Kies bis Mittwoch",5),
    N("b3","s3","10 Absperrgitter",3), N("b4","s4","10 Eichen, Lieferung am Freitag",30)
  ];
  const D = (id, site, kind, geom, label, more) => Object.assign({ id, site, kind, geom, label:label || "", by:"Demo", createdBy:"demo", at:new Date().toISOString() }, more || {});
  drawings = [
    D("z1", "s3", "abwasser", { type:"LineString", coordinates:[[8.8200, 47.2254], [8.8212, 47.2258], [8.8226, 47.2262]] }, "DN 300"),
    D("z2", "s3", "wasser", { type:"LineString", coordinates:[[8.8201, 47.2256], [8.8213, 47.2260], [8.8225, 47.2264]] }, "", { tiefe:1.2, durchmesser:150, material:"PE", werk:"Wasserversorgung" }),
    D("z3", "s4", "baum", { type:"Point", coordinates:[8.8181, 47.2337] }, "Eiche", { hoehe:14, krone:10 }),
    D("z4", "s4", "baum", { type:"Point", coordinates:[8.8190, 47.2338] }, "Eiche"),
    D("z5", "s4", "rasen", { type:"Polygon", coordinates:[[[8.8178, 47.2331], [8.8192, 47.2331], [8.8192, 47.2336], [8.8178, 47.2336], [8.8178, 47.2331]]] }, ""),
    D("z6", "s5", "bereich", { type:"Polygon", coordinates:[[[8.9214, 47.2402], [8.9228, 47.2402], [8.9230, 47.2410], [8.9214, 47.2410], [8.9214, 47.2402]]] }, "")
  ];
  selected = "s3";
  DEPOT.x = 62; DEPOT.y = 84;   // feste Position des Werkhofs auf der Skizze
}


/* =============================================================== Daten: Änderungen */
function onBreak(){ incidents++; }   // zählt jede neue Störung einmal (Wechsel auf "broken"), auch von anderen Handys

async function dbMachine(m, patch, prev, counted){
  const row = {};
  if("status" in patch) row.status = patch.status;
  if("reason" in patch) row.reason = patch.reason;
  if("site" in patch) row.site_id = patch.site;
  const r = await sb.from("machines").update(row).eq("id", m.id);
  if(r.error){
    if(prev){ Object.assign(m, prev); if(counted && incidents > 0) incidents--; render(); }   // nicht gespeichert: nie einen Stand zeigen, den es nicht gibt
    toast("Speichern fehlgeschlagen: " + r.error.message, true); loadAll();
    return;
  }
  if(prev && prev.foto && (m.status !== prev.status || m.reason !== prev.reason)) removeFotoFile(prev.foto);   // Meldung erledigt oder gewechselt: Datei im Speicher löschen
}

// Wer hat gemeldet und wann: in Live setzt die Datenbank das selbst (Trigger machines_stamp).
// Hier nur die sofortige Anzeige auf diesem Gerät, bis die Antwort der Datenbank kommt.
function stampLocal(m, before){
  if(m.status === before.status && m.reason === before.reason) return;
  if(m.fotoUrl){ try{ URL.revokeObjectURL(m.fotoUrl); }catch(e){} m.fotoUrl = null; }
  m.foto = null;                                  // ein Foto gehört zu einer Meldung: wechselt oder endet sie, ist es weg (die Datenbank macht dasselbe)
  if(m.status === "waiting" || m.status === "broken"){ m.by = LIVE ? (me ? me.name : "") : "Demo"; m.at = new Date().toISOString(); }
  else { m.by = ""; m.at = null; }
}
function reportedBy(m){
  if(!(m.status === "waiting" || m.status === "broken") || !m.by) return "";
  const d = m.at ? new Date(m.at) : null;
  let when = "";
  if(d && !isNaN(d)){
    const today = new Date().toDateString() === d.toDateString();
    when = ", " + (today ? d.toLocaleTimeString("de-CH", { hour:"2-digit", minute:"2-digit" }) : needTime(m.at));
  }
  return "gemeldet von " + m.by + when;
}

function setMachine(m, patch, logText){
  const old = m.status, before = { status:m.status, reason:m.reason };
  const prev = { status:m.status, reason:m.reason, site:m.site, by:m.by, at:m.at, foto:m.foto || null, pos:m.pos || null };
  Object.assign(m, patch);
  if(m.pos && "site" in patch && patch.site !== prev.site) m.pos = null;   // Standort gehört zur Baustelle (die Datenbank macht dasselbe)
  stampLocal(m, before);
  trackDemo(m, before);
  if(old !== "broken" && m.status === "broken") onBreak();
  if(logText) addLog(logText);
  render();
  if(LIVE) dbMachine(m, patch, prev, old !== "broken" && m.status === "broken");
}

let posOk = true;      // false, wenn die Datenbank die Spalten pos_lat/pos_lng noch nicht hat (schema.sql erneut ausführen)

// Der Grund einer Materialmeldung: "Material fehlt: Kies 0/32" oder mit Hinweis "Material fehlt: Kies 0/32 · ca. 20 m³".
// Der Schlüssel ist der Teil vor dem Hinweis. Gleiches Material auf derselben Baustelle wird gemeinsam freigegeben.
const matKey = reason => String(reason || "").split(" · ")[0];
const isMat = m => String(m.reason || "").indexOf("Material") === 0;

// Material ist da: Maschinen der Baustelle, die auf dasselbe Material warten, laufen weiter.
// Wer auf anderes Material wartet, wartet weiter (der Status muss stimmen).
function materialDelivered(s, key){
  const freed = machines.filter(x => x.site === s.id && x.status === "waiting" && isMat(x) && matKey(x.reason) === key);
  freed.forEach(x => setMachine(x, { status:"running", reason:"" }));      // speichert je Maschine (in Live)
  const what = key.replace(/^Material fehlt:?\s*/, "");
  addLog("Material nachgeliefert" + (what ? ": " + what : "") + " (" + s.name + ")");
  render();
}

function report(m, kind){
  if(kind === "broken") setMachine(m, { status:"broken", reason:"" }, m.name + " ausgefallen" + where(m));
  if(kind === "material") modalMaterial(m);                           // Auswahl aus dem Katalog oder eigener Eintrag
  if(kind === "diesel") setMachine(m, { status:"waiting", reason:"Diesel fehlt" }, m.name + ": Diesel fehlt" + where(m));
}
function reportMaterial(m, name, note){
  const reason = "Material fehlt: " + name + (note ? " · " + note : "");
  setMachine(m, { status:"waiting", reason }, m.name + ": Material fehlt, " + name + (note ? " (" + note + ")" : "") + where(m));
}

function resolve(m){
  if(m.status === "broken"){
    setMachine(m, { status:"running", reason:"" }, m.name + " repariert" + where(m));
  } else if(m.status === "waiting"){
    if(isMat(m)){
      const s = siteOf(m);
      if(s) materialDelivered(s, matKey(m.reason));
    } else {
      setMachine(m, { status:"running", reason:"" }, m.name + " getankt" + where(m));
    }
  }
}

function toDepot(m){ setMachine(m, { site:null, status:"off", reason:"" }, m.name + " zurück im Werkhof"); }
function deploy(m, siteId){
  const s = findSite(siteId);
  setMachine(m, { site:siteId, status:"running", reason:"" }, m.name + " im Einsatz: " + (s ? s.name : ""));
}

/* =============================================================== Wartung */
// Betriebsstunden, Service-Intervall und Termin pro Maschine, alles von Hand eingetragen (keine Messung an der Maschine).
// Fällig = Intervall verbraucht oder Termin erreicht. Bald = höchstens SVC_SOON_H Stunden oder SVC_SOON_D Tage davor.
// Das ist ein Hinweis, kein Status: Farbe Violett nur für Service, nie die Status-Farben, und immer auch als Text.
const SVC_SOON_H = 20, SVC_SOON_D = 7;
const SVC_RANK = { due:0, soon:1, ok:2, none:3 };
function daysUntil(iso){
  const p = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  if(!p) return null;
  const d = new Date(+p[1], +p[2] - 1, +p[3]), t = new Date();
  t.setHours(0, 0, 0, 0);
  return Math.round((d - t) / 864e5);
}
function dateCh(iso){
  const p = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return p ? p[3] + "." + p[2] + "." + p[1] : "";
}
function isoDay(offsetDays){                      // heute plus n Tage als JJJJ-MM-TT (Demo)
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
}
function serviceInfo(m){
  const parts = []; let state = "none";
  const up = s => { if(SVC_RANK[s] < SVC_RANK[state]) state = s; };
  const h = m.h || 0, hs = m.hs || 0;
  let left = null;
  if(wartungOk && m.iv){
    left = m.iv - (h - hs);
    if(left < 0){ up("due"); parts.push("Service fällig seit " + (-left) + " Std."); }
    else if(left === 0){ up("due"); parts.push("Service jetzt fällig"); }
    else { up(left <= SVC_SOON_H ? "soon" : "ok"); parts.push("Service in " + left + " Std."); }
  }
  const dd = wartungOk && m.due ? daysUntil(m.due) : null;
  if(dd !== null){
    if(dd < 0){ up("due"); parts.push("Service-Termin überfällig seit " + (-dd) + (dd === -1 ? " Tag" : " Tagen")); }
    else if(dd === 0){ up("due"); parts.push("Service-Termin heute"); }
    else { up(dd <= SVC_SOON_D ? "soon" : "ok"); parts.push("Service-Termin " + dateCh(m.due) + (dd <= SVC_SOON_D ? " (in " + dd + (dd === 1 ? " Tag" : " Tagen") + ")" : "")); }
  }
  return { state, text:parts.join(" · "), left, days:dd };
}

async function setService(m, v){                  // v: { h, hs, iv, due }
  const before = { h:m.h, hs:m.hs, iv:m.iv, due:m.due };
  if(LIVE && !wartungOk){ toast("Wartung nicht gespeichert: Datenbank-Update nötig (schema.sql erneut ausführen).", true); return false; }
  Object.assign(m, v);
  render();
  if(LIVE){
    const r = await sb.from("machines").update({ stunden:v.h, service_stunden:v.hs, service_intervall:v.iv, service_termin:v.due }).eq("id", m.id).select().single();
    if(r.error){ Object.assign(m, before); render(); toast("Wartung konnte nicht gespeichert werden: " + r.error.message, true); return false; }
    upsertMachine(mapMachine(r.data));
  }
  return true;
}

/* =============================================================== Fotos zu Meldungen
   Ein Foto gehört zur offenen Meldung (Defekt oder wartet) einer Maschine. Die Seite verkleinert es (höchstens 1280 Pixel, JPEG), dabei
   gehen Ortsdaten und andere Metadaten verloren, und lädt es in den privaten Speicher "meldungsfotos". In der Datenbank steht nur der Pfad
   (machines.foto_pfad). Wechselt oder endet die Meldung, löscht die Datenbank den Pfad und die Seite die Datei. Demo: nur im Arbeitsspeicher. */
const FOTO_BUCKET = "meldungsfotos", FOTO_SIDE = 1280, FOTO_MAX_BYTES = 1400000, FOTO_IN_MAX = 40 * 1024 * 1024;
const fotoUrls = new Map();                      // Pfad -> { url, exp } (signierte Adresse, 1 Stunde gültig)
const hasReport = m => m.status === "waiting" || m.status === "broken";

function loadImage(file){
  return new Promise((resolve, reject)=>{
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = ()=>{ URL.revokeObjectURL(url); resolve(img); };
    img.onerror = ()=>{ URL.revokeObjectURL(url); reject(new Error("Dieses Bild konnte nicht gelesen werden.")); };
    img.src = url;
  });
}
async function shrinkPhoto(file){
  if(!file || !/^image\//.test(file.type || "")) throw new Error("Das ist kein Bild.");
  if(file.size > FOTO_IN_MAX) throw new Error("Das Bild ist zu gross (höchstens 40 MB).");
  const img = await loadImage(file);
  let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  if(!w || !h) throw new Error("Dieses Bild konnte nicht gelesen werden.");
  let scale = Math.min(1, FOTO_SIDE / Math.max(w, h));
  for(const q of [0.72, 0.6, 0.5, 0.45]){
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(res => c.toBlob(res, "image/jpeg", q));
    c.width = c.height = 1;
    if(blob && blob.size <= FOTO_MAX_BYTES) return blob;
    scale *= 0.8;
  }
  throw new Error("Das Bild bleibt zu gross. Bitte ein kleineres Bild wählen.");
}

async function fotoUrl(m){                       // Adresse zum Anzeigen oder null
  if(!m.foto) return null;
  if(!LIVE) return m.fotoUrl || null;
  const c = fotoUrls.get(m.foto);
  if(c && c.exp > Date.now()) return c.url;
  const r = await sb.storage.from(FOTO_BUCKET).createSignedUrl(m.foto, 3600);
  if(r.error || !r.data || !/^https:\/\//.test(r.data.signedUrl || "")) return null;
  fotoUrls.set(m.foto, { url:r.data.signedUrl, exp:Date.now() + 50 * 60000 });
  return r.data.signedUrl;
}
function removeFotoFile(path){                   // best effort: bleibt eine Datei übrig, stört sie nicht (siehe SUPABASE-ANLEITUNG.md)
  fotoUrls.delete(path);
  if(LIVE && sb && path) sb.storage.from(FOTO_BUCKET).remove([path]).then(()=>{}, ()=>{});
}

async function addFoto(m, file){
  let blob;
  try{ blob = await shrinkPhoto(file); }catch(e){ toast(e.message || "Das Bild konnte nicht verarbeitet werden.", true); return false; }
  if(!hasReport(m)){ toast("Die Meldung ist inzwischen erledigt. Ein Foto gehört nur zu einer offenen Meldung.", true); return false; }
  if(!LIVE){
    if(m.fotoUrl){ try{ URL.revokeObjectURL(m.fotoUrl); }catch(e){} }
    m.fotoUrl = URL.createObjectURL(blob); m.foto = "demo";
    addLog("Foto zur Meldung: " + m.name + where(m)); render();
    return true;
  }
  if(!fotoOk){ toast("Fotos brauchen ein Datenbank-Update (schema.sql erneut ausführen).", true); return false; }
  const path = m.id + "/" + Date.now() + ".jpg", old = m.foto;
  const up = await sb.storage.from(FOTO_BUCKET).upload(path, blob, { contentType:"image/jpeg", upsert:false });
  if(up.error){ toast("Foto konnte nicht gespeichert werden: " + up.error.message + " (Speicher \"meldungsfotos\" eingerichtet? Siehe SUPABASE-ANLEITUNG.md)", true); return false; }
  const r = await sb.from("machines").update({ foto_pfad:path }).eq("id", m.id).select().single();
  if(r.error || !r.data || r.data.foto_pfad !== path){
    removeFotoFile(path);
    toast(r.error ? "Foto konnte nicht gespeichert werden: " + r.error.message : "Die Meldung ist inzwischen erledigt. Das Foto wurde nicht gespeichert.", true);
    return false;
  }
  upsertMachine(mapMachine(r.data));
  if(old && old !== path) removeFotoFile(old);
  addLog("Foto zur Meldung: " + m.name + where(m)); render();
  return true;
}

async function removeFoto(m){
  const old = m.foto;
  if(!old) return true;
  if(!LIVE){ if(m.fotoUrl){ try{ URL.revokeObjectURL(m.fotoUrl); }catch(e){} } m.fotoUrl = null; m.foto = null; addLog("Foto entfernt: " + m.name + where(m)); render(); return true; }
  const r = await sb.from("machines").update({ foto_pfad:null }).eq("id", m.id).select().single();
  if(r.error){ toast("Foto konnte nicht entfernt werden: " + r.error.message, true); return false; }
  upsertMachine(mapMachine(r.data)); removeFotoFile(old);
  addLog("Foto entfernt: " + m.name + where(m)); render();
  return true;
}

/* =============================================================== Daten: Anlegen und Löschen */
const mapSite = r => ({ id:r.id, name:r.name, sparte:r.sparte, lat:r.lat, lng:r.lng,
  extra:(Array.isArray(r.weitere_sparten) ? r.weitere_sparten : []).filter(k => SPARTEN[k] && k !== r.sparte) });
// Alle Sparten einer Baustelle: zuerst die Hauptsparte (bestimmt den Boden in Szene und 3D), dann die weiteren
const spartenOf = s => s && s.sparte ? [s.sparte].concat((s.extra || []).filter(k => k !== s.sparte)) : [];
const spartenTag = s => spartenOf(s).map(k => TAG[k]).join(" ");
const spartenText = s => spartenOf(s).map(k => SPARTEN[k]).join(" + ");
// Eine Baustelle ist sichtbar, wenn eine ihrer Sparten im Filter gewählt ist
const showSite = s => spartenOf(s).some(showSparte);
let spartenOk = true;  // false, wenn die Datenbank die Spalte weitere_sparten noch nicht hat (schema.sql erneut ausführen)
// Standort (pos, Name und Zeit) nur, wenn er gesetzt ist: spart Speicher bei vielen Maschinen (upsertMachine löscht ihn sonst)
const mapMachine = r => {
  const m = { id:r.id, name:r.name, typ:r.typ || "", sparte:r.sparte, site:r.site_id, status:r.status, reason:r.reason || "", by:r.reported_name || "", at:r.reported_at || null,
    h:Number(r.stunden) || 0, hs:Number(r.service_stunden) || 0, iv:r.service_intervall ? Number(r.service_intervall) : null, due:r.service_termin || null,
    foto:r.foto_pfad || null };
  if(r.pos_lat != null && r.pos_lng != null){ m.pos = [Number(r.pos_lng), Number(r.pos_lat)]; m.posBy = r.pos_name || ""; m.posAt = r.pos_at || null; }
  return m;
};
let fotoOk = true;    // false, wenn die Datenbank die Spalte foto_pfad noch nicht hat (schema.sql erneut ausführen)
let wartungOk = true;  // false, wenn die Datenbank die Wartungs-Spalten noch nicht hat (schema.sql erneut ausführen)

const mapNeed = r => ({ id:r.id, site:r.site_id, text:r.text, author:r.author || "", createdBy:r.created_by, createdAt:r.created_at, done:!!r.done, doneBy:r.done_by || "" });
function upsertNeed(n){
  const i = needs.findIndex(x => x.id === n.id);
  if(i >= 0) Object.assign(needs[i], n); else needs.unshift(n);
}
const openNeeds = siteId => needs.filter(n => n.site === siteId && !n.done);
const canDeleteNeed = n => isAdmin() || (LIVE && me && n.createdBy === me.id);

async function addNeed(s, text){
  text = text.trim().slice(0, 200);
  if(!text) return false;
  if(!LIVE){
    needs.unshift({ id:"b" + (++localId), site:s.id, text, author:"Demo", createdBy:"demo", createdAt:new Date().toISOString(), done:false, doneBy:"" });
    addLog("Bedarf: " + text + " (" + s.name + ")"); render();
    return true;
  }
  const r = await sb.from("needs").insert({ site_id:s.id, text, author:(me.name || "").slice(0, 60) }).select().single();
  if(r.error){ toast("Bedarf konnte nicht gespeichert werden: " + r.error.message, true); return false; }
  upsertNeed(mapNeed(r.data)); addLog("Bedarf: " + text + " (" + s.name + ")"); render();
  return true;
}

async function setNeedDone(n, done){
  const s = findSite(n.site);
  n.done = done; n.doneBy = done ? (LIVE && me ? me.name : "Demo") : "";
  addLog((done ? "Bedarf erledigt: " : "Bedarf wieder offen: ") + n.text + (s ? " (" + s.name + ")" : "")); render();
  if(LIVE){
    const r = await sb.from("needs").update({ done, done_by:(n.doneBy || "").slice(0, 60), done_at:done ? new Date().toISOString() : null }).eq("id", n.id);
    if(r.error){ toast("Speichern fehlgeschlagen: " + r.error.message, true); loadAll(); }
  }
}

async function deleteNeed(n){
  needs = needs.filter(x => x.id !== n.id);
  render();
  if(LIVE){
    const r = await sb.from("needs").delete().eq("id", n.id);
    if(r.error){ toast("Löschen fehlgeschlagen: " + r.error.message, true); loadAll(); }
  }
}

function upsertSite(s){
  const i = sites.findIndex(x => x.id === s.id);
  if(i >= 0) Object.assign(sites[i], s); else sites.push(s);
}
function upsertMachine(m){
  const i = machines.findIndex(x => x.id === m.id);
  if(i >= 0){ if(machines[i].pos && !m.pos) machines[i].pos = null; Object.assign(machines[i], m); } else machines.push(m);
}

async function createSite(v){
  let s;
  if(!LIVE){
    s = { id:"n" + (++localId), name:v.name, sparte:v.sparte, extra:(v.extra || []).slice(), lat:v.lat, lng:v.lng };
    sites.push(s); selectSite(s.id); addLog("Neue Baustelle: " + s.name);
  }else{
    const row = { name:v.name, sparte:v.sparte, lat:v.lat, lng:v.lng };
    const extra = (v.extra || []).filter(k => k !== v.sparte);
    if(extra.length && spartenOk) row.weitere_sparten = extra;
    const r = await sb.from("sites").insert(row).select().single();
    if(r.error){ toast("Baustelle konnte nicht gespeichert werden: " + r.error.message, true); return false; }
    if(extra.length && !spartenOk) toast("Weitere Sparten nicht gespeichert: Datenbank-Update nötig (schema.sql erneut ausführen).", true);
    s = mapSite(r.data);
    upsertSite(s); selectSite(r.data.id); addLog("Neue Baustelle: " + r.data.name);
  }
  if(v.needs && v.needs.length) await addNeeds(s, v.needs);
  return true;
}

// Sparten einer Baustelle ändern (alle Freigegebenen, wie Anlegen)
async function setSiteSparten(s, sparte, extra){
  extra = extra.filter(k => k !== sparte);
  const before = { sparte:s.sparte, extra:(s.extra || []).slice() };
  s.sparte = sparte; s.extra = extra.slice();
  render();
  if(LIVE){
    const row = { sparte };
    if(spartenOk) row.weitere_sparten = extra;
    const r = await sb.from("sites").update(row).eq("id", s.id).select().single();
    if(r.error){ s.sparte = before.sparte; s.extra = before.extra; render(); toast("Sparten konnten nicht gespeichert werden: " + r.error.message, true); return false; }
    upsertSite(mapSite(r.data));
  }
  addLog("Sparten geändert: " + s.name + " (" + spartenText(s) + ")");
  render();
  return true;
}

// Mehrere Bedarfszeilen auf einmal (aus einer Offerte): ein Speichern, ein Neuzeichnen
async function addNeeds(s, texts){
  texts = texts.map(t => String(t).replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean).slice(0, 30);
  if(!texts.length) return false;
  if(!LIVE){
    texts.slice().reverse().forEach(text => needs.unshift({ id:"b" + (++localId), site:s.id, text, author:"Demo", createdBy:"demo", createdAt:new Date().toISOString(), done:false, doneBy:"" }));
  }else{
    if(!needsOk){ toast("Bedarf nicht gespeichert: Datenbank-Update nötig (schema.sql erneut ausführen).", true); return false; }
    const r = await sb.from("needs").insert(texts.map(text => ({ site_id:s.id, text, author:(me.name || "").slice(0, 60) }))).select();
    if(r.error){ toast("Bedarf konnte nicht gespeichert werden: " + r.error.message, true); return false; }
    r.data.forEach(row => upsertNeed(mapNeed(row)));
  }
  addLog("Bedarf aus Offerte: " + texts.length + (texts.length === 1 ? " Zeile" : " Zeilen") + " (" + s.name + ")"); render();
  return true;
}

async function createMachine(v){
  const status = v.site ? "running" : "off";
  if(!LIVE){
    machines.push({ id:"n" + (++localId), name:v.name, typ:v.typ, sparte:v.sparte, site:v.site, status, reason:"", h:0, hs:0, iv:null, due:null });
    addLog("Neue Maschine: " + v.name); render();
    return true;
  }
  const r = await sb.from("machines").insert({ name:v.name, typ:v.typ, sparte:v.sparte, site_id:v.site, status }).select().single();
  if(r.error){ toast("Maschine konnte nicht gespeichert werden: " + r.error.message, true); return false; }
  upsertMachine(mapMachine(r.data)); addLog("Neue Maschine: " + r.data.name); render();
  return true;
}

async function deleteMachine(m){
  machines = machines.filter(x => x.id !== m.id);
  if(m.fotoUrl){ try{ URL.revokeObjectURL(m.fotoUrl); }catch(e){} }
  if(LIVE && m.foto) removeFotoFile(m.foto);
  if(!LIVE) demoDowntimes.forEach(d => { if(d.machineId === m.id){ if(!d.end) d.end = Date.now(); d.machineId = null; } });
  addLog(m.name + " gelöscht"); render();
  if(LIVE){
    const r = await sb.from("machines").delete().eq("id", m.id);
    if(r.error){ toast("Löschen fehlgeschlagen: " + r.error.message, true); loadAll(); }
  }
}

async function deleteSite(s){
  // Maschinen der Baustelle zuerst in den Werkhof, damit keine Maschine ohne Ort "läuft"
  machines.filter(m => m.site === s.id).forEach(m => { m.site = null; m.status = "off"; m.reason = "";
    if(m.fotoUrl){ try{ URL.revokeObjectURL(m.fotoUrl); }catch(e){} m.fotoUrl = null; }
    if(LIVE && m.foto) removeFotoFile(m.foto);
    m.foto = null; });
  sites = sites.filter(x => x.id !== s.id);
  needs = needs.filter(n => n.site !== s.id);
  drawings = drawings.filter(d => d.site !== s.id);       // die Datenbank löscht sie mit (on delete cascade)
  if(selected === s.id) selected = null;
  addLog("Baustelle gelöscht: " + s.name); render();
  if(LIVE){
    const a = await sb.from("machines").update({ site_id:null, status:"off", reason:"" }).eq("site_id", s.id);
    const b = a.error ? a : await sb.from("sites").delete().eq("id", s.id);
    if(b.error){ toast("Löschen fehlgeschlagen: " + b.error.message, true); loadAll(); }
  }
}

/* =============================================================== Material fehlt: Katalog und eigene Einträge
   Der grosse Katalog steht in materialien.js. Jede freigegebene Person darf ein eigenes Material eintippen,
   es wird in der Tabelle materials gespeichert und steht danach allen zur Auswahl (Admins und der Schreiber können es löschen).
   Wer die Meldung abschickt, steht an der Maschine: Name und Zeit setzt die Datenbank (Trigger machines_stamp). */
const KATALOG = Array.isArray(window.MATERIAL_KATALOG) ? window.MATERIAL_KATALOG : [];
const EIGENE = "Eigene Einträge";
let matRefresh = null;                 // zeichnet die Trefferliste des offenen Auswahlfensters neu
const mapMaterial = r => ({ id:r.id, name:r.name, by:r.author || "", createdBy:r.created_by });
function upsertMaterial(x){
  const i = customMats.findIndex(y => y.id === x.id);
  if(i >= 0) Object.assign(customMats[i], x); else customMats.push(x);
}
const canDeleteMaterial = x => isAdmin() || (LIVE && me && x.createdBy === me.id);
// Name bereinigen: Leerzeichen, höchstens 60 Zeichen. Der Punkt in der Mitte trennt in der Meldung den Hinweis ab und ist deshalb im Namen nicht erlaubt.
const cleanText = s => String(s || "").replace(/\s+/g, " ").replace(/·/g, "-").trim().slice(0, 60);
// Suche ohne Rücksicht auf Gross und Klein, Umlaute oder ö/oe
const fold = s => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/oe/g, "o").replace(/ae/g, "a").replace(/ue/g, "u");

let katalogItems = null;
function materialItems(){
  if(!katalogItems){
    katalogItems = [];
    KATALOG.forEach(g => g[1].forEach(n => katalogItems.push({ name:n, cat:g[0], custom:false, key:fold(n), catKey:fold(g[0]) })));
  }
  return katalogItems.concat(customMats.map(c => ({ name:c.name, cat:EIGENE, custom:true, ref:c, by:c.by, key:fold(c.name), catKey:fold(EIGENE) })));
}
function randomMaterial(){
  const all = materialItems();
  return all.length ? all[Math.floor(Math.random() * all.length)].name : "Material";
}

// Treffer: alle Suchwörter müssen im Namen oder in der Kategorie vorkommen. Wer mit dem Suchwort beginnt, kommt zuerst.
function searchMaterials(q, cat){
  const words = fold(q).split(" ").filter(Boolean);
  let list = materialItems().filter(i => (!cat || i.cat === cat) && words.every(w => i.key.indexOf(w) >= 0 || i.catKey.indexOf(w) >= 0));
  if(words.length) list.sort((a, b) => (b.key.indexOf(words[0]) === 0) - (a.key.indexOf(words[0]) === 0) || a.name.length - b.name.length);
  return list;
}

async function addMaterial(name){
  if(materialItems().some(i => i.key === fold(name))) return;             // gibt es schon
  if(!LIVE){ customMats.push({ id:"c" + (++localId), name, by:"Demo", createdBy:"demo" }); return; }
  if(!matsOk) return;                                                      // Tabelle fehlt: nur für diese Meldung nutzen
  const r = await sb.from("materials").insert({ name }).select().single();
  if(r.error){
    if(r.error.code !== "23505") toast("Das Material konnte nicht für alle gespeichert werden: " + r.error.message, true);
    return;                                                                // 23505 = jemand hat es gerade selbst angelegt
  }
  upsertMaterial(mapMaterial(r.data));
}
async function deleteMaterial(x){
  customMats = customMats.filter(y => y.id !== x.id);
  if(LIVE && matsOk){
    const r = await sb.from("materials").delete().eq("id", x.id);
    if(r.error){ toast("Löschen fehlgeschlagen: " + r.error.message, true); loadAll(); }
  }
}

/* =============================================================== Verlauf der Störungen und Wartezeiten
   Live: Tabelle downtimes. Sie wird nur vom Datenbank-Trigger geschrieben, niemand schreibt von Hand hinein, auch kein Admin.
   Demo: eine lokale Liste dieser Sitzung. Geladen wird erst beim Öffnen des Fensters, höchstens 500 Einträge,
   nach dem Schliessen bleibt nichts im Speicher. Keine Prozentzahlen: Anzahl und Dauer sind echte Zählungen. */
const HIST_MAX = 500;
function trackDemo(m, before){            // wie der Trigger downtimes_track, nur für die Demo
  if(LIVE || (m.status === before.status && m.reason === before.reason)) return;
  const bad = x => x === "waiting" || x === "broken";
  const open = demoDowntimes.find(d => d.machineId === m.id && !d.end);
  if(open && bad(m.status) && m.status === before.status && matKey(m.reason) === matKey(before.reason)){ open.reason = m.reason; return; }
  if(open) open.end = Date.now();
  if(bad(m.status)){
    const st = findSite(m.site);
    demoDowntimes.push({ id:++localId, machineId:m.id, name:m.name, typ:m.typ, site:st ? st.name : "", kind:m.status, reason:m.reason || "", by:m.by || "Demo", start:Date.now(), end:null });
    if(demoDowntimes.length > 300) demoDowntimes.shift();
  }
}
const mapDowntime = r => ({ id:r.id, machineId:r.machine_id, name:r.machine_name || "", typ:r.typ || "", site:r.site_name || "", kind:r.kind, reason:r.reason || "", by:r.reported_name || "",
  start:new Date(r.started_at).getTime(), end:r.ended_at ? new Date(r.ended_at).getTime() : null });
/* =============================================================== Live: Anmeldung, Laden, Echtzeit */
// Zustände: login, signup, reset (Link per E-Mail anfordern), newpass (nach dem Klick auf den Link: neues Passwort setzen)
// true und false gelten weiter als signup und login
function setAuthMode(mode){
  mode = mode === true ? "signup" : (!mode || mode === "login") ? "login" : mode;
  const signup = mode === "signup", reset = mode === "reset", np = mode === "newpass";
  $("authTitle").textContent = signup ? "Konto anlegen" : reset ? "Passwort vergessen" : np ? "Neues Passwort" : "Anmelden";
  $("nameRow").hidden = !signup;
  $("mailRow").hidden = np;
  $("passRow").hidden = reset;
  $("passLabel").textContent = np ? "Neues Passwort (mindestens 8 Zeichen)" : "Passwort (mindestens 8 Zeichen)";
  $("authGo").textContent = signup ? "Konto anlegen" : reset ? "Link zum Zurücksetzen senden" : np ? "Passwort speichern" : "Anmelden";
  $("authToggle").textContent = signup ? "Schon ein Konto? Anmelden" : reset ? "Zurück zur Anmeldung" : np ? "Später ändern" : "Neu hier? Konto anlegen";
  $("forgotBtn").hidden = mode !== "login";
  $("aPass").autocomplete = (signup || np) ? "new-password" : "current-password";
  $("authMsg").textContent = ""; $("authMsg").className = "msg";
  $("authForm").dataset.mode = mode;
  $("authForm").dataset.signup = signup ? "1" : "";
}

function authMsg(text, kind){ const m = $("authMsg"); m.textContent = text; m.className = "msg" + (kind ? " " + kind : ""); }

// Link aus der Mail "Passwort zurücksetzen": die Adresse enthält type=recovery. Dann kommt zuerst das neue Passwort, nicht das Dashboard.
let recovering = /[#&]type=recovery/.test(location.hash);
let authNote = "";                 // Hinweis, der nach dem Zurücksetzen der Anmeldeansicht stehen bleiben soll (abgelaufener Link)

async function handleAuthSubmit(e){
  e.preventDefault();
  const mode = $("authForm").dataset.mode || "login", signup = mode === "signup";
  const mail = $("aMail").value.trim(), pass = $("aPass").value, nm = $("aName").value.trim();
  if(mode !== "newpass" && !mail){ authMsg("Bitte die E-Mail-Adresse eingeben.", "err"); return; }
  if(mode !== "reset" && pass.length < 8){ authMsg(mode === "login" ? "Bitte E-Mail und ein Passwort mit mindestens 8 Zeichen eingeben." : "Bitte ein Passwort mit mindestens 8 Zeichen eingeben.", "err"); return; }
  $("authGo").disabled = true; authMsg("Einen Moment …");
  try{
    if(mode === "reset"){
      // Immer dieselbe Antwort, egal ob es die Adresse gibt (sonst lässt sich erraten, wer ein Konto hat)
      const r = await sb.auth.resetPasswordForEmail(mail, { redirectTo:location.origin + location.pathname });
      if(r.error && (r.error.status === 429 || /seconds|rate/i.test(r.error.message))) authMsg("Bitte eine Minute warten und es nochmals versuchen.", "err");
      else if(r.error) authMsg("Das hat nicht geklappt: " + r.error.message, "err");
      else authMsg("Wenn diese Adresse bei uns bekannt ist, ist eine E-Mail mit einem Link unterwegs. Bitte auch den Spam-Ordner prüfen.", "ok");
    } else if(mode === "newpass"){
      const r = await sb.auth.updateUser({ password:pass });
      if(r.error) authMsg(/different from the old/i.test(r.error.message) ? "Das neue Passwort muss anders sein als das alte." : r.error.message, "err");
      else {
        recovering = false; $("aPass").value = ""; toast("Passwort geändert.");
        const sess = await sb.auth.getSession(); handleSession(sess.data.session);
      }
    } else if(signup){
      const r = await sb.auth.signUp({ email:mail, password:pass, options:{ data:{ name:nm } } });
      if(r.error){ authMsg(r.error.message, "err"); }
      else if(!r.data.session){ setAuthMode(false); authMsg("Fast geschafft: Bitte bestätige deine E-Mail über den Link, den wir dir geschickt haben. Danach kannst du dich anmelden.", "ok"); }
    } else {
      const r = await sb.auth.signInWithPassword({ email:mail, password:pass });
      if(r.error) authMsg(r.error.message === "Invalid login credentials" ? "E-Mail oder Passwort stimmt nicht." : r.error.message, "err");
    }
  }catch(err){
    authMsg("Keine Verbindung. Bitte Internet prüfen.", "err");
  }
  $("authGo").disabled = false;
}

function stopLive(){
  if(channel){ try{ sb.removeChannel(channel); }catch(e){} channel = null; }
  sites = []; machines = []; needs = []; needsOk = true; customMats = []; matsOk = true; logs.length = 0; seenLog.clear(); selected = null;
  me = null; subscribedOnce = false; didOverview = false;
  connOk = true; lastSync = null; renderConnBanner();
  $("conn").hidden = true;
}

async function handleSession(session){
  if(!session){
    recovering = false;                                     // abgelaufener oder schon benutzter Link: normal anmelden
    stopLive();
    setAuthMode(false); $("aPass").value = "";
    if(authNote){ authMsg(authNote, "err"); authNote = ""; }
    $("pending").hidden = true; $("auth").hidden = false;
    ["usersBtn","logoutBtn","userChip"].forEach(id => $(id).hidden = true);
    render();
    return;
  }
  if(recovering){                                           // Link aus der Mail: zuerst ein neues Passwort, noch keine Daten laden
    stopLive(); $("pending").hidden = true; $("auth").hidden = false;
    setAuthMode("newpass"); $("aPass").value = "";
    ["usersBtn","logoutBtn","userChip"].forEach(id => $(id).hidden = true);
    return;
  }
  const r = await sb.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
  if(r.error || !r.data){
    $("auth").hidden = true; $("pending").hidden = false;
    $("pendingText").textContent = "Dein Profil konnte nicht geladen werden" + (r.error ? ": " + r.error.message : ".") + " Bitte melde dich neu an oder frage den Admin.";
    return;
  }
  me = { id:r.data.id, email:r.data.email, name:r.data.name || r.data.email, role:r.data.role, approved:r.data.approved };
  $("auth").hidden = true;
  $("logoutBtn").hidden = false; $("userChip").hidden = false; $("userChip").textContent = me.name;
  if(!me.approved){
    $("pending").hidden = false;
    $("pendingText").textContent = "Dein Konto (" + me.email + ") ist angelegt. Eine Person mit Admin-Rechten muss dich freigeben, bevor du Daten siehst.";
    $("usersBtn").hidden = true;
    return;
  }
  $("pending").hidden = true;
  $("usersBtn").hidden = me.role !== "admin";
  await loadAll();
  subscribe();
}

async function loadAll(){
  if(!sb || !me) return;
  const res = await Promise.all([
    sb.from("sites").select("*").order("name"),
    sb.from("machines").select("*").order("name"),
    sb.from("activity").select("*").order("created_at", { ascending:false }).limit(8),
    sb.from("needs").select("*").order("created_at", { ascending:false }).limit(1000),
    sb.from("materials").select("*").order("name").limit(1000),
    sb.from("sites").select("weitere_sparten").limit(1),
    sb.from("drawings").select("*").order("created_at").limit(5000),
    sb.from("drawings").select("seite").limit(1),
    sb.from("machines").select("stunden").limit(1),
    sb.from("machines").select("foto_pfad").limit(1),
    sb.from("drawings").select("richtung,zustand,notiz").limit(1),
    sb.from("drawings").select("breite,querschnitt").limit(1),
    sb.from("drawings").select("tiefe,durchmesser,material,werk").limit(1),
    sb.from("drawings").select("hoehe,krone").limit(1),
    sb.from("machines").select("pos_lat,pos_lng,pos_name,pos_at").limit(1)
  ]);
  const err = res[0].error || res[1].error || res[2].error;
  if(err){ toast("Laden fehlgeschlagen: " + err.message, true); return; }
  sites = res[0].data.map(mapSite);
  machines = res[1].data.map(mapMachine);
  // Fehlt die Tabelle needs (Datenbank noch nicht aktualisiert), läuft alles andere trotzdem
  needsOk = !res[3].error;
  needs = needsOk ? res[3].data.map(mapNeed) : [];
  spartenOk = !res[5].error;
  fotoOk = !res[9].error;
  wartungOk = !res[8].error;                                           // ohne die Spalten läuft alles, nur ohne Wartung
  drawingsOk = !res[6].error;
  attrOk = drawingsOk && !res[10].error;
  breiteOk = drawingsOk && !res[11].error;                            // ohne die Spalten: Strassen ohne Breite und Querschnitt
  leitOk = drawingsOk && !res[12].error;                              // ohne die Spalten: Leitungen ohne Tiefe, Durchmesser, Material und Werk
  gartenOk = drawingsOk && !res[13].error;                            // ohne die Spalten: Bäume, Mauern und Flächen ohne Höhe und Krone
  posOk = !res[14].error;                                             // ohne die Spalten: Maschinen nur automatisch angeordnet
  seiteOk = drawingsOk && !res[7].error;                              // ohne Tabelle drawings: Liste mit Hinweis, alles andere läuft
  drawings = drawingsOk ? res[6].data.map(mapDrawing) : [];                               // ohne Spalte weitere_sparten: nur die Hauptsparte
  matsOk = !res[4].error;                                  // ohne Tabelle materials gehen Katalog und freie Eingabe trotzdem
  customMats = matsOk ? res[4].data.map(mapMaterial) : [];
  logs.length = 0; seenLog.clear();
  res[2].data.slice().reverse().forEach(r => pushLog(r.text, r.created_at, r.id));
  if(selected && !findSite(selected)) selected = null;
  if(!selected && sites.length) selected = sites[0].id;
  lastSync = new Date();
  render();
  if(!didOverview){ didOverview = true; if(typeof showOverview === "function") showOverview(); }   // nur beim ersten Laden, nicht bei jedem Nachladen
}

// Verbindung: Fällt sie weg, steht oben ein Hinweis mit dem Zeitpunkt des letzten Stands. Änderungen werden dann nicht gespeichert
// (die Seite macht sie rückgängig, siehe dbMachine). Nach dem Wiederverbinden lädt die Seite alles neu.
let connOk = true, lastSync = null;
function renderConnBanner(){
  const b = $("connBanner");
  if(!LIVE || !me || connOk){ b.className = ""; b.textContent = ""; return; }
  b.className = "show";
  b.textContent = "Keine Verbindung. " + (lastSync ? "Angezeigt ist der Stand von " + lastSync.toLocaleTimeString("de-CH", { hour:"2-digit", minute:"2-digit" }) + ". " : "") + "Änderungen werden jetzt nicht gespeichert.";
}
function setConn(ok){
  connOk = ok;
  if(ok) lastSync = new Date();
  const c = $("conn");
  c.hidden = false;
  c.textContent = ok ? "● live" : "○ getrennt";
  c.style.color = ok ? "var(--ok)" : "var(--wait)";
  renderConnBanner();
}
window.addEventListener("offline", ()=>{ if(LIVE && me) setConn(false); });
window.addEventListener("online", ()=>{ if(LIVE && me && sb) loadAll(); });

function subscribe(){
  if(channel) return;
  const ch = sb.channel("dashboard");
  ch.on("postgres_changes", { event:"*", schema:"public", table:"sites" }, p=>{ lastSync = new Date();
    if(p.eventType === "DELETE") sites = sites.filter(s => s.id !== p.old.id); else upsertSite(mapSite(p.new));
    softRender();
  });
  ch.on("postgres_changes", { event:"*", schema:"public", table:"machines" }, p=>{ lastSync = new Date();
    if(p.eventType === "DELETE"){ machines = machines.filter(m => m.id !== p.old.id); }
    else {
      const n = mapMachine(p.new);
      const old = machines.find(m => m.id === n.id);
      const was = old ? old.status : null;
      upsertMachine(n);
      if(was !== null && was !== "broken" && n.status === "broken") onBreak();   // Störung von einem anderen Handy
    }
    softRender();
  });
  ch.on("postgres_changes", { event:"*", schema:"public", table:"needs" }, p=>{ lastSync = new Date();
    if(p.eventType === "DELETE") needs = needs.filter(n => n.id !== p.old.id); else upsertNeed(mapNeed(p.new));
    softRender();
  });
  ch.on("postgres_changes", { event:"*", schema:"public", table:"materials" }, p=>{ lastSync = new Date();
    if(p.eventType === "DELETE") customMats = customMats.filter(x => x.id !== p.old.id); else upsertMaterial(mapMaterial(p.new));
    if(matRefresh && $("matList")) matRefresh();            // offenes Auswahlfenster nachführen
  });
  ch.on("postgres_changes", { event:"*", schema:"public", table:"drawings" }, p=>{ lastSync = new Date();
    if(p.eventType === "DELETE") drawings = drawings.filter(d => d.id !== p.old.id); else upsertDrawing(mapDrawing(p.new));
    softRender();
  });
  ch.on("postgres_changes", { event:"INSERT", schema:"public", table:"activity" }, p=>{ lastSync = new Date();
    pushLog(p.new.text, p.new.created_at, p.new.id);
    softRender();
  });
  ch.subscribe(status=>{
    if(status === "SUBSCRIBED"){
      setConn(true);
      if(subscribedOnce) loadAll();      // nach Verbindungsabbruch verpasste Änderungen nachladen
      subscribedOnce = true;
    } else if(status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED"){
      setConn(false);
    }
  });
  channel = ch;
}

async function startLive(){
  if(typeof supabase === "undefined"){
    $("auth").hidden = false;
    authMsg("Die Verbindung zum Datenspeicher konnte nicht geladen werden. Bitte Internet prüfen und Seite neu laden.", "err");
    $("authGo").disabled = true;
    return;
  }
  sb = supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey);
  setAuthMode(false);
  if(/error_code=otp_expired|error=access_denied/.test(location.hash)) authNote = "Der Link ist abgelaufen oder wurde schon benutzt. Bitte unten über \"Passwort vergessen?\" einen neuen anfordern.";
  $("authForm").addEventListener("submit", handleAuthSubmit);
  $("forgotBtn").onclick = ()=>{ const m = $("aMail").value; setAuthMode("reset"); $("aMail").value = m; };
  $("authToggle").onclick = ()=>{
    const mode = $("authForm").dataset.mode;
    if(mode === "newpass"){ recovering = false; sb.auth.getSession().then(x => handleSession(x.data.session)); }    // Passwort später ändern: man ist über den Link schon angemeldet
    else setAuthMode(mode === "login" ? "signup" : "login");
  };
  $("logoutBtn").onclick = ()=>sb.auth.signOut();
  $("pendingOut").onclick = ()=>sb.auth.signOut();
  $("pendingCheck").onclick = async ()=>{
    const s = await sb.auth.getSession();
    handleSession(s.data.session);
  };
  $("usersBtn").onclick = modalUsers;
  sb.auth.onAuthStateChange((ev, session)=>{
    if(ev === "PASSWORD_RECOVERY"){ recovering = true; setTimeout(()=>handleSession(session), 0); }
    else if(ev === "SIGNED_OUT") setTimeout(()=>handleSession(null), 0);
    else if(ev === "SIGNED_IN" && (!me || !session || session.user.id !== me.id)) setTimeout(()=>handleSession(session), 0);
  });
  const s = await sb.auth.getSession();
  handleSession(s.data.session || null);
}

/* =============================================================== Demo: Simulation */
function tick(){
  // Nur zur Vorführung: ab und zu fällt eine Maschine aus oder wartet auf Material oder Diesel.
  machines.forEach(m=>{
    if(m.status !== "running" || !m.site) return;
    const r = Math.random();
    if(r < 0.003) setMachine(m, { status:"broken", reason:"" }, m.name + " ausgefallen" + where(m));
    else if(r < 0.006) reportMaterial(m, randomMaterial(), "");
    else if(r < 0.008) setMachine(m, { status:"waiting", reason:"Diesel fehlt" }, m.name + ": Diesel fehlt" + where(m));
    else return;
    m.by = "Simulation";                      // die Vorführung meldet selbst, das soll man sehen
    const od = demoDowntimes.find(d => d.machineId === m.id && !d.end); if(od) od.by = "Simulation";
  });
  softRender();
}

