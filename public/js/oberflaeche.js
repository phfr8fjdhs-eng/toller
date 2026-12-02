/* Baustellen-Dashboard: Oberfläche. Fenster (Wartung, Foto, Sparten, Material, Verlauf, Tabellen, Export, Offerte, Baustelle,
   Maschine, Benutzer), SVG-Szene, Anzeige (render). Texte aus Benutzereingaben nur mit textContent. */
function modalService(m){
  const body = el("div", "form");
  const intOrNull = x => { const t = String(x).trim(); return t === "" ? null : (/^\d{1,6}$/.test(t) ? Number(t) : NaN); };
  const nf = (id, v, max)=>{ const i = input("number", v === null || v === undefined ? "" : String(v), id); i.min = "0"; i.max = String(max); i.step = "1"; i.inputMode = "numeric"; return i; };
  const fH = nf("sv-h", m.h || 0, 999999), fIv = nf("sv-iv", m.iv, 99999), fHs = nf("sv-hs", m.hs || 0, 999999);
  const fDue = input("date", m.due || "", "sv-due");
  body.appendChild(field("Betriebsstunden (Zählerstand der Maschine)", fH));
  body.appendChild(field("Service-Intervall in Stunden (leer = keines)", fIv));
  body.appendChild(field("Zählerstand beim letzten Service", fHs));
  body.appendChild(field("Nächster Service-Termin (leer = keiner)", fDue));
  const info = el("div", "svc"); info.id = "sv-info"; body.appendChild(info);
  body.appendChild(el("div", "muted", "Die Stunden trägt jemand von Hand ein. Es gibt keine Messung an der Maschine."));
  const msg = el("div", "msg"); msg.id = "sv-msg"; body.appendChild(msg);
  const read = ()=>{
    const h = intOrNull(fH.value), hs = intOrNull(fHs.value), iv = intOrNull(fIv.value);
    const due = fDue.value || null;
    if(h === null || Number.isNaN(h) || hs === null || Number.isNaN(hs)) return { err:"Betriebsstunden und Zählerstand beim letzten Service müssen ganze Zahlen von 0 bis 999999 sein." };
    if(Number.isNaN(iv) || (iv !== null && (iv < 1 || iv > 99999))) return { err:"Das Intervall muss eine ganze Zahl von 1 bis 99999 sein oder leer bleiben." };
    if(hs > h) return { err:"Der Zählerstand beim letzten Service kann nicht höher sein als die Betriebsstunden." };
    if(due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { err:"Das Datum ist ungültig." };
    return { v:{ h, hs, iv, due } };
  };
  const preview = ()=>{
    const r = read();
    if(r.err){ info.textContent = ""; return; }
    const i = serviceInfo(Object.assign({}, m, r.v));
    info.textContent = i.text || "Kein Intervall und kein Termin eingetragen.";
    info.className = "svc" + (i.state === "due" ? " due" : "");
  };
  [fH, fIv, fHs, fDue].forEach(x => x.addEventListener("input", preview));
  preview();
  const save = el("button", "primary", "Speichern"); save.type = "button"; save.id = "sv-save";
  const done = el("button", "", "Service erledigt"); done.type = "button"; done.id = "sv-done";
  done.title = "Setzt den Zählerstand beim letzten Service auf die aktuellen Betriebsstunden und löscht den Termin";
  save.onclick = async ()=>{
    const r = read();
    if(r.err){ msg.className = "msg err"; msg.textContent = r.err; return; }
    save.disabled = done.disabled = true;
    const ok = await setService(m, r.v);
    save.disabled = done.disabled = false;
    if(ok) closeModal();
  };
  done.onclick = async ()=>{
    const r = read();
    if(r.err){ msg.className = "msg err"; msg.textContent = r.err; return; }
    save.disabled = done.disabled = true;
    const ok = await setService(m, { h:r.v.h, hs:r.v.h, iv:r.v.iv, due:null });
    save.disabled = done.disabled = false;
    if(ok){ addLog("Service erledigt: " + m.name + " bei " + r.v.h + " Std." + where(m)); closeModal(); render(); }
  };
  const row = el("div", "acts"); row.appendChild(save); row.appendChild(done); body.appendChild(row);
  openModal("Wartung: " + m.name, body);
}

// Ein einziges verstecktes Dateifeld für alle Maschinen. Ohne "capture": am Handy zur Wahl Kamera oder Galerie.
let fotoTarget = null;
function pickFoto(m){
  let inp = $("fotoPick");
  if(!inp){
    inp = el("input"); inp.type = "file"; inp.accept = "image/*"; inp.id = "fotoPick"; inp.hidden = true; inp.setAttribute("aria-label", "Foto wählen");
    inp.addEventListener("change", async ()=>{
      const f = inp.files && inp.files[0], t = fotoTarget;
      inp.value = "";
      if(f && t){ const ok = await addFoto(t, f); if(ok && $("fotoModal")) closeModal(); }
    });
    document.body.appendChild(inp);
  }
  fotoTarget = m;
  inp.click();
}

function modalFoto(m){
  const body = el("div", "form"); body.id = "fotoModal";
  const img = el("img", "fbig"); img.alt = "Foto zur Meldung: " + m.name;
  body.appendChild(img);
  const note = el("div", "muted", "Wird geladen …"); body.appendChild(note);
  fotoUrl(m).then(url=>{
    if(!img.isConnected) return;
    if(url){ img.src = url; note.textContent = [m.name, hasReport(m) ? (m.status === "broken" ? "Defekt" : m.reason) : "", reportedBy(m)].filter(Boolean).join(" · "); }
    else note.textContent = "Das Foto konnte nicht geladen werden.";
  }, ()=>{ if(note.isConnected) note.textContent = "Das Foto konnte nicht geladen werden."; });
  const row = el("div", "acts"); row.style.justifyContent = "flex-start";
  const rep = el("button", "", "Foto ersetzen"); rep.type = "button"; rep.id = "fotoReplace"; rep.onclick = ()=>pickFoto(m);
  row.appendChild(rep);
  row.appendChild(confirmBtn("Foto entfernen", "f:" + m.id, async ()=>{ if(await removeFoto(m)) closeModal(); }));
  body.appendChild(row);
  openModal("Foto: " + m.name, body, true);
}

// Auswahl der Sparten: eine Hauptsparte und beliebig viele weitere (Mehrfachauswahl)
function spartenPicker(main, extra){
  const sel = select([["garten","Gartenbau"],["strasse","Strassenbau"],["tief","Tiefbau"]], main, "f-sparte");
  const box = el("div", "spExtra"); box.id = "f-extra";
  const cbs = {};
  Object.keys(SPARTEN).forEach(k=>{
    const lab = el("label", "spCb");
    const cb = el("input"); cb.type = "checkbox"; cb.id = "f-sp-" + k; cb.checked = (extra || []).indexOf(k) >= 0;
    lab.appendChild(cb); lab.appendChild(el("span", "", SPARTEN[k]));
    cbs[k] = { lab, cb }; box.appendChild(lab);
  });
  const sync = ()=>Object.keys(cbs).forEach(k=>{ const isMain = k === sel.value; cbs[k].lab.hidden = isMain; if(isMain) cbs[k].cb.checked = false; });
  sel.addEventListener("change", sync); sync();
  if(LIVE && !spartenOk){ box.innerHTML = ""; box.appendChild(el("div", "empty", "Weitere Sparten brauchen ein Datenbank-Update (schema.sql erneut ausführen).")); }
  return { sel, box, sync, get:()=>({ sparte:sel.value, extra:Object.keys(cbs).filter(k => k !== sel.value && cbs[k].cb.checked) }) };
}

function modalSparten(s){
  const body = el("div", "form");
  const sp = spartenPicker(s.sparte, s.extra);
  body.appendChild(field("Hauptsparte", sp.sel));
  body.appendChild(group("Auch dabei (mehrere möglich)", sp.box));
  const save = el("button", "primary", "Sparten speichern"); save.type = "button"; save.id = "spSave";
  save.onclick = async ()=>{
    const v = sp.get();
    save.disabled = true;
    const ok = await setSiteSparten(s, v.sparte, v.extra);
    save.disabled = false;
    if(ok) closeModal();
  };
  body.appendChild(save);
  openModal("Sparten: " + s.name, body);
}

/* =============================================================== Baustellen-Szene (SVG)
   Kleine Szene je Baustelle: Untergrund nach Sparte, Maschinen als Silhouetten nach Art,
   Der Status steht nur in den Status-Farben
   (Punkt an der Maschine, blinkend bei Defekt). Silhouetten und Untergrund sind neutral.
   Benutzereingaben (Maschinenart, Name) dienen nur zur Auswahl bzw. landen per textContent im Tooltip. */
const SVGNS = "http://www.w3.org/2000/svg";
function sv(tag, attrs){
  const e = document.createElementNS(SVGNS, tag);
  for(const k in (attrs || {})) e.setAttribute(k, attrs[k]);
  return e;
}
const svR = (x,y,w,h,f,rx) => sv("rect", { x, y, width:w, height:h, fill:f, rx:rx || 0 });
const svP = (pts,f) => sv("polygon", { points:pts, fill:f });
const svC = (cx,cy,r,f) => sv("circle", { cx, cy, r, fill:f });
const svL = (pts,s,w) => sv("polyline", { points:pts, fill:"none", stroke:s, "stroke-width":w, "stroke-linecap":"round", "stroke-linejoin":"round" });

const SCENE_W = 190, SCENE_H = 86, SCENE_MAX = 5, SLOT = 37;
const MACH = { body:"#d5dbe3", dark:"#4a5460", glass:"#8fa3b8", wheel:"#2b323b", steel:"#aab4bf" };
const MACH_SCALE = { mini:0.8, platte:0.85, maeher:0.9, bagger:0.95, dumper:0.95, lkw:0.95, walze:0.95, fertiger:0.95, lader:0.95, tele:0.95 };
const scenePool = new Map();

function machKind(typ){
  const t = (typ || "").toLowerCase();
  if(t.includes("bagger")) return t.includes("mini") ? "mini" : "bagger";
  if(t.includes("dumper")) return "dumper";
  if(t.includes("lkw") || t.includes("laster")) return "lkw";
  if(t.includes("walze")) return "walze";
  if(t.includes("fertiger")) return "fertiger";
  if(t.includes("teleskop")) return "tele";
  if(t.includes("lader")) return "lader";
  if(t.includes("rüttel") || t.includes("ruettel") || t.includes("platte")) return "platte";
  if(t.includes("mäh") || t.includes("maeh")) return "maeher";
  return "allg";
}

// Silhouette im Feld 32 x 20, Boden bei y = 20
function machShape(kind){
  const g = sv("g");
  const B = MACH.body, D = MACH.dark, G = MACH.glass, W = MACH.wheel;
  const add = (...n) => n.forEach(x => g.appendChild(x));
  const wheel = (cx, cy, r) => { const c = svC(cx, cy, r, W); c.setAttribute("stroke", "#6b7785"); c.setAttribute("stroke-width", ".8"); return c; };
  add(sv("ellipse", { cx:16, cy:20, rx:15, ry:1.8, fill:"#000", opacity:".25" }));
  if(kind === "bagger" || kind === "mini"){
    add(svR(2,15,19,5,W,2.5), svR(2,9,4,5,D,1), svR(4,8,15,7,B,1.5), svR(11,3,8,6,B,1), svR(13,4.5,5,3,G),
        svL("17,9 24,2 29,10", B, 2.4), svP("27,9 31.5,9 30.5,15 27,13", D));
  } else if(kind === "dumper"){
    add(svR(2,11,28,4,D), svP("9,3 29,3 28,11 6,11", B), svR(1,7,7,6,B,1), svR(2,8,3,3,G), wheel(7,16.5,3.5), wheel(24,16.5,3.5));
  } else if(kind === "lkw"){
    add(svR(1,13,30,3,D), svR(11,3,20,10,B,1), svP("1,13 1,6 4,4 10,4 10,13", B), svR(2.5,6,5,3,G),
        wheel(6,17,3), wheel(21,17,3), wheel(27,17,3));
  } else if(kind === "walze"){
    add(svR(7,6,19,7,B,1.5), svR(16,1,8,6,B,1), svR(17.5,2.5,5,3,G), svR(10,12,16,2,D),
        sv("circle", { cx:7, cy:13.5, r:6, fill:MACH.steel, stroke:D, "stroke-width":".8" }), wheel(25,14.5,5));
  } else if(kind === "fertiger"){
    add(svR(3,15,22,5,W,2.5), svP("0,3 9,8 9,14 0,14", B), svR(6,8,20,7,B,1.5), svR(12,2,12,2,D), svR(15,3,6,5,B), svR(26,13,5.5,5,D));
  } else if(kind === "lader"){
    add(svR(8,8,18,7,B,1.5), svR(14,2,9,7,B,1), svR(16,3.5,5,3.5,G), svL("9,11 4,14", B, 2), svP("0,10 5,10 4.5,17 0,17", D),
        wheel(10,16,4), wheel(23,16,4));
  } else if(kind === "tele"){
    add(svR(4,10,24,5,B,1.5), svR(5,6,7,5,B,1), svR(6.5,7,3.5,2.5,G), svL("14,11 30,1.5", B, 2.6), svL("30,1.5 30,7", D, 1.6),
        wheel(7,16.5,3.5), wheel(24,16.5,3.5));
  } else if(kind === "platte"){
    add(svR(6,16,18,3.5,D,1), svR(11,9,9,7,B,1.5), svL("20,10 29,3", D, 1.4));
  } else if(kind === "maeher"){
    add(svR(5,14,20,4,D,2), svR(8,9,14,6,B,1.5), svR(16,4,6,5,B,1), svL("10,9 8,3", D, 1.4), wheel(24,16.5,3), wheel(7,17.5,2.2));
  } else {
    add(svR(3,8,24,8,B,1.5), svR(16,3,8,6,B,1), wheel(8,17,3), wheel(22,17,3));
  }
  return g;
}

function drawGround(svg, kind, kinds){
  const A = (...n) => n.forEach(x => svg.appendChild(x));
  const dashed = (x1,y1,x2,y2,c,w,da) => { const l = sv("line", { x1, y1, x2, y2, stroke:c, "stroke-width":w, "stroke-dasharray":da }); return l; };
  const cone = (x,y) => { A(svP(x + "," + y + " " + (x + 2.5) + "," + (y - 7) + " " + (x + 5) + "," + y, "#d9895b"), svR(x - 1, y, 7, 1.6, "#cfd5dc")); };
  if(kind === "strasse"){
    A(svR(0,0,SCENE_W,SCENE_H,"#4b5148"), svR(0,16,SCENE_W,36,"#2c3036"), svR(0,17,SCENE_W,1,"#aeb5bd"), svR(0,50,SCENE_W,1,"#aeb5bd"),
      dashed(0,34,SCENE_W,34,"#cfd5dc",1.5,"10 8"));
    if(kinds.has("walze") || kinds.has("fertiger")){
      A(svR(12,19,96,30,"#1a1d21"), dashed(12,26,108,26,"#2c3036",1,"14 4"), dashed(12,41,108,41,"#2c3036",1,"14 4"));
    }
    cone(118,52); cone(128,52); cone(138,52);
  } else if(kind === "garten"){
    A(svR(0,0,SCENE_W,SCENE_H,"#2f4a33"));
    if(kinds.has("maeher")){
      for(let x = 0; x < 110; x += 20) A(svR(x,10,10,42,"#3a5a3e"));
    }
    A(svR(0,52,SCENE_W,6,"#7b6f5f"), svR(112,16,40,28,"#5a4636",3), svC(14,28,8,"#3f7a45"), svC(30,20,6,"#3f7a45"));
    [[120,24],[132,24],[144,24],[120,36],[132,36],[144,36]].forEach(p => A(svC(p[0], p[1], 3, "#5f9d5b")));
  } else if(kind === "hof"){
    A(svR(0,0,SCENE_W,SCENE_H,"#394049"), svR(10,8,64,36,"#4a525c",2), svR(32,26,18,18,"#2c3138"), dashed(10,18,74,18,"#5b6570",1,"6 3"));
    for(let x = 6; x <= 186; x += 36) A(sv("line", { x1:x, y1:58, x2:x, y2:84, stroke:"#c9ced6", "stroke-width":".8", opacity:".5" }));
  } else {
    A(svR(0,0,SCENE_W,SCENE_H,"#4a3d31"), svR(8,20,104,3,"#6b5642"), svR(10,23,100,16,"#1c1510"),
      sv("line", { x1:10, y1:31, x2:110, y2:31, stroke:"#2a2018", "stroke-width":1 }),
      svR(14,44,44,5,"#8e98a3",2.5), svR(14,50,44,5,"#7d8792",2.5));
    if(kinds.has("bagger") || kinds.has("mini")) A(svP("114,40 121,28 129,25 137,40", "#6b5642"));
  }
}

function buildScene(s, ms, isDepot, needCount){
  const sorted = ms.slice().sort((a, b) => RANK[a.status] - RANK[b.status]);   // Schlechteste zuerst, die bleiben sichtbar
  const over = sorted.length > SCENE_MAX;
  const shown = over ? sorted.slice(0, SCENE_MAX - 1) : sorted;
  const hidden = over ? sorted.slice(SCENE_MAX - 1) : [];
  const kinds = new Set(sorted.map(m => machKind(m.typ)));
  const ground = isDepot ? "hof" : (s.sparte === "strasse" || s.sparte === "garten") ? s.sparte : "tief";
  const key = [ground, needCount > 0 ? 1 : 0, kinds.has("walze") || kinds.has("fertiger") ? 1 : 0,
    kinds.has("maeher") ? 1 : 0, kinds.has("bagger") || kinds.has("mini") ? 1 : 0,
    shown.map(m => [m.typ, m.status, m.name].join("|")).join(";"), hidden.length, hidden.length ? hidden[0].status : ""].join("#");
  if(scenePool.has(key)) return scenePool.get(key).cloneNode(true);

  const svg = sv("svg", { viewBox:"0 0 " + SCENE_W + " " + SCENE_H, class:"scene", "aria-hidden":"true" });
  drawGround(svg, ground, kinds);
  if(needCount > 0 && !isDepot){                                                      // Bedarfstafel: es gibt offenen Bedarf (keine Menge)
    svg.appendChild(svR(159, 30, 2, 22, "#6b7785")); svg.appendChild(svR(176, 30, 2, 22, "#6b7785"));
    svg.appendChild(svR(152, 12, 32, 22, "#e6edf3", 2));
    [18, 23, 28].forEach(y => svg.appendChild(svR(156, y, y === 28 ? 14 : 24, 2, "#4a5460")));
  }
  svg.appendChild(sv("line", { x1:0, y1:5, x2:SCENE_W, y2:5, stroke:"#9aa3ad", "stroke-width":1 }));                       // Bauzaun
  svg.appendChild(sv("line", { x1:3, y1:5, x2:SCENE_W, y2:5, stroke:"#9aa3ad", "stroke-width":6, "stroke-dasharray":"1.2 11" }));

  const n = shown.length + (hidden.length ? 1 : 0);
  const left = (SCENE_W - n * SLOT) / 2;
  shown.forEach((m, i) => {
    const kind = machKind(m.typ), sc = (MACH_SCALE[kind] || 1) * 1.15;
    const g = sv("g", { class:"mach " + m.status,
      transform:"translate(" + (left + i * SLOT + (SLOT - 32 * sc) / 2) + " " + ((i % 2 ? 76 : 80) - 20 * sc) + ") scale(" + sc + ")" });
    g.appendChild(machShape(kind));
    g.appendChild(sv("circle", { class:"stc " + m.status, cx:29, cy:1, r:3.2 }));
    const t = sv("title"); t.textContent = m.name + ": " + (LABEL[m.status] || m.status);
    g.appendChild(t);
    svg.appendChild(g);
  });
  if(hidden.length){
    const x = left + shown.length * SLOT + 2;
    svg.appendChild(sv("rect", { class:"stc " + hidden[0].status, x, y:60, width:30, height:18, rx:6 }));
    const t = sv("text", { x:x + 15, y:73, "text-anchor":"middle", "font-size":10, "font-weight":700, fill:"#0b0f14" });
    t.textContent = "+" + hidden.length;
    svg.appendChild(t);
  }
  if(!shown.length && !isDepot){                                                    // keine Maschine: Absperrung
    svg.appendChild(svR(40, 66, 110, 8, "#cfd5dc", 1));
    for(let x = 44; x < 146; x += 14) svg.appendChild(svP(x + ",74 " + (x + 7) + ",74 " + (x + 11) + ",66 " + (x + 4) + ",66", "#3a424d"));
  }
  if(scenePool.size > 300) scenePool.clear();
  scenePool.set(key, svg);
  return svg.cloneNode(true);
}

/* =============================================================== Anzeige */
// Leicht-Modus auf der Skizze: bei vielen Baustellen werden die Szenen erst gezeichnet, wenn sie in die Nähe des Bildschirms kommen
let sceneObs = null;
const seenScenes = new Set();     // Szenen, die schon einmal in der Nähe waren, werden danach sofort gebaut (kein Flackern beim Neuzeichnen)
function lazyScene(build, id){
  if(MODE !== "leicht" || lmap || sites.length <= 6 || typeof IntersectionObserver === "undefined" || seenScenes.has(id)) return build();
  const ph = el("div", "scene scene-ph");
  sceneObs = sceneObs || new IntersectionObserver(entries=>{
    entries.forEach(en=>{
      if(!en.isIntersecting) return;
      sceneObs.unobserve(en.target);
      if(en.target._fill) en.target._fill();
    });
  }, { rootMargin:"300px" });
  ph._fill = ()=>{ seenScenes.add(id); if(ph.isConnected) ph.replaceWith(build()); };
  sceneObs.observe(ph);
  return ph;
}

function marker(s, isDepot){
  const ms = machines.filter(m => loc(m) === s.id);
  const st = isDepot ? "off" : siteStatus(s);
  const p = pos(s);
  const d = el("div", "site " + st + (isDepot ? " depot" : "") +
    (selected === s.id ? " sel" : "") +
    (!isDepot && !showSite(s) ? " dim" : ""));
  d.style.left = p.x + "%";
  d.style.top = p.y + "%";

  const nOpen = isDepot ? 0 : openNeeds(s.id).length;
  d.appendChild(lazyScene(()=>buildScene(s, ms, isDepot, nOpen), s.id));

  const top = el("div", "top");
  if(s.sparte) top.appendChild(el("span", "tag", spartenTag(s)));
  top.appendChild(el("span", "nm", s.name));
  if(nOpen){ const b = el("span", "badge", String(nOpen)); b.title = nOpen + (nOpen === 1 ? " offener Bedarf" : " offene Bedarfe"); top.appendChild(b); }
  d.appendChild(top);

  const dots = el("div", "dots");
  ms.slice(0, 24).forEach(m => dots.appendChild(el("span", "dot " + m.status)));
  d.appendChild(dots);

  d.appendChild(el("div", "info", (ms.length === 1 ? "1 Maschine" : ms.length + " Maschinen") + (nOpen ? " · " + nOpen + " Bedarf offen" : "")));
  d.onclick = ()=>selectSite(s.id);
  return d;
}

const needTime = iso => new Date(iso).toLocaleString("de-CH", { day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit" });

// Bedarf einer Baustelle: freier Text, abhaken, löschen (Schreiber und Admin)
function renderNeeds(box, s){
  box.appendChild(el("div", "sub", "Bedarf"));
  if(LIVE && !needsOk){
    box.appendChild(el("div", "empty", "Der Bedarf braucht ein Datenbank-Update: schema.sql im Supabase SQL Editor noch einmal ausführen."));
    return;
  }
  const row = el("div", "needadd");
  const inp = el("input"); inp.type = "text"; inp.id = "needInput"; inp.maxLength = 200; inp.autocomplete = "off";
  inp.placeholder = "Was wird gebraucht?";
  inp.setAttribute("aria-label", "Was wird auf dieser Baustelle gebraucht?");
  const add = el("button", "primary", "Hinzufügen"); add.id = "needAddBtn";
  const submit = ()=>{ const v = inp.value; inp.blur(); if(v.trim()) addNeed(s, v); };   // blur, damit das Neuzeichnen die Liste aktualisiert
  add.onclick = submit;
  inp.addEventListener("keydown", e=>{ if(e.key === "Enter"){ e.preventDefault(); submit(); } });
  row.appendChild(inp); row.appendChild(add);
  box.appendChild(row);

  const mine = needs.filter(n => n.site === s.id);
  const open = mine.filter(n => !n.done), done = mine.filter(n => n.done);
  if(!open.length) box.appendChild(el("div", "empty", "Nichts offen."));
  const line = (n)=>{
    const r = el("div", "need" + (n.done ? " done" : ""));
    const b = el("button", n.done ? "" : "primary", n.done ? "Wieder offen" : "Erledigt");
    b.onclick = ()=>setNeedDone(n, !n.done);
    const t = el("div", "ntxt");
    t.appendChild(el("div", "", n.text));
    t.appendChild(el("div", "muted", (n.author || "–") + " · " + needTime(n.createdAt) + (n.done && n.doneBy ? " · erledigt von " + n.doneBy : "")));
    r.appendChild(b); r.appendChild(t);
    if(canDeleteNeed(n)) r.appendChild(confirmBtn("Löschen", "n:" + n.id, ()=>deleteNeed(n)));
    return r;
  };
  open.forEach(n => box.appendChild(line(n)));
  done.slice(0, 3).forEach(n => box.appendChild(line(n)));
  if(done.length > 3) box.appendChild(el("div", "empty", "… und " + (done.length - 3) + " weitere erledigte"));
}

// Übersicht über allen offenen Bedarf (nur sichtbare Sparten), neuester zuerst
function renderNeedsAll(){
  const box = $("needsAll");
  box.innerHTML = "";
  if(LIVE && !needsOk){ box.appendChild(el("div", "empty", "Datenbank-Update nötig (schema.sql erneut ausführen).")); return; }
  const list = needs.filter(n => !n.done).filter(n => { const s = findSite(n.site); return s && showSite(s); });
  if(!list.length){ box.appendChild(el("div", "empty", "Nichts offen.")); return; }
  list.slice(0, 40).forEach(n=>{
    const s = findSite(n.site);
    const i = el("div", "item");
    i.appendChild(el("span", "tag", spartenTag(s) || "?"));
    i.appendChild(el("span", "", s.name + ": " + n.text));
    i.onclick = ()=>selectSite(n.site);
    box.appendChild(i);
  });
  if(list.length > 40) box.appendChild(el("div", "empty", "… und " + (list.length - 40) + " weitere."));
}

function renderDetail(){
  const box = $("detail");
  const ae = document.activeElement;
  if(ae && box.contains(ae) && ae.tagName === "INPUT") return;   // nicht stören, solange jemand tippt
  box.innerHTML = "";

  if(LIVE && !sites.length && selected === null){
    box.appendChild(el("div", "empty", "Noch keine Baustellen. Lege die erste mit „+ Baustelle“ an."));
    return;
  }
  const s = findSite(selected);
  if(!s){ box.appendChild(el("div", "empty", "Wähle eine Baustelle in der Liste oder auf der Karte.")); return; }

  const head = el("div", "dhead");
  if(s.sparte) head.appendChild(el("span", "tag", spartenTag(s)));
  head.appendChild(el("strong", "", s.name));
  if(s.sparte) head.appendChild(el("span", "muted", spartenText(s)));
  box.appendChild(head);
  if(s.id !== "depot"){
    const spb = el("button", "", "Sparten ändern"); spb.id = "spartenBtn"; spb.type = "button";
    spb.onclick = ()=>modalSparten(s);
    box.appendChild(spb);
  }

  if(MODE === "3d"){                                           // 3D-Ansicht gibt es nur im Modus 3D (Computer)
    const b3 = el("button", "open3d", "3D-Ansicht");
    b3.id = "open3dBtn";
    b3.onclick = ()=>loadDrei().then(ok => ok ? open3D(s.id) : toast("3D konnte nicht geladen werden (kein Internet?). Der Modus Leicht funktioniert auch ohne.", true));
    box.appendChild(b3);
  }

  if(s.id !== "depot") renderNeeds(box, s);
  if(s.id !== "depot") renderDrawings(box, s);

  box.appendChild(el("div", "sub", "Maschinen"));
  const list = machines.filter(m => loc(m) === s.id);
  if(!list.length) box.appendChild(el("div", "empty", "Keine Maschinen hier."));
  list.forEach(m=>{
    const r = el("div", "mrow" + (hlMachine === String(m.id) ? " hl" : ""));
    r.setAttribute("data-mid", String(m.id));
    r.appendChild(el("span", "dot " + m.status));
    const t = el("div", "mtxt");
    t.appendChild(el("div", "mname", m.name));
    const state = m.status === "waiting" ? m.reason : LABEL[m.status];
    t.appendChild(el("div", "muted", (m.typ ? m.typ + " · " : "") + state));
    const who = reportedBy(m);
    if(who) t.appendChild(el("div", "muted who", who));
    const sv = serviceInfo(m);
    if(sv.state !== "none") t.appendChild(el("div", "svc" + (sv.state === "due" ? " due" : ""), sv.text));
    r.appendChild(t);
    const acts = el("div", "acts");
    const add = (label, fn, cls)=>{ const b = el("button", cls || "", label); b.onclick = fn; acts.appendChild(b); };
    if(m.status === "running"){
      add("Defekt", ()=>report(m, "broken"));
      add("Material fehlt", ()=>report(m, "material"));
      add("Diesel fehlt", ()=>report(m, "diesel"));
    } else if(m.status === "broken"){
      add("Repariert", ()=>resolve(m));
    } else if(m.status === "waiting"){
      add(m.reason.indexOf("Material") === 0 ? "Nachgeliefert" : "Getankt", ()=>resolve(m));
    }
    if(m.site) add("Werkhof", ()=>toDepot(m));
    if(hasReport(m) && (fotoOk || !LIVE)){
      if(m.foto){
        const tb = el("button", "fthumb"); tb.type = "button"; tb.setAttribute("data-foto", String(m.id)); tb.title = "Foto zur Meldung ansehen";
        const im = el("img"); im.alt = "Foto zur Meldung: " + m.name; im.loading = "lazy"; tb.appendChild(im);
        fotoUrl(m).then(u=>{ if(u && im.isConnected) im.src = u; }, ()=>{});
        tb.onclick = ()=>modalFoto(m);
        acts.appendChild(tb);
      } else {
        const fb = el("button", "", "Foto"); fb.type = "button"; fb.setAttribute("data-fotoadd", String(m.id)); fb.title = "Foto zur Meldung hinzufügen (Kamera oder Galerie)";
        fb.onclick = ()=>pickFoto(m); acts.appendChild(fb);
      }
    }
    if(wartungOk || !LIVE){ const wb = el("button", "", "Wartung"); wb.type = "button"; wb.setAttribute("data-wartung", String(m.id)); wb.onclick = ()=>modalService(m); acts.appendChild(wb); }
    if(isAdmin()) acts.appendChild(confirmBtn("Löschen", "m:" + m.id, ()=>deleteMachine(m)));
    r.appendChild(acts);
    box.appendChild(r);
  });

  if(s.id !== "depot"){
    const avail = machines.filter(m => !m.site);
    box.appendChild(el("div", "sub", "Aus dem Werkhof einsetzen"));
    if(!avail.length) box.appendChild(el("div", "empty", "Alle Maschinen sind im Einsatz."));
    const wrap = el("div", "avail");
    avail.forEach(m=>{
      const b = el("button", "", "+ " + m.name);
      b.onclick = ()=>deploy(m, s.id);
      wrap.appendChild(b);
    });
    box.appendChild(wrap);
    if(isAdmin()){
      const d = el("div", "sub", "Verwaltung");
      box.appendChild(d);
      box.appendChild(confirmBtn("Baustelle löschen", "s:" + s.id, ()=>deleteSite(s)));
    }
  } else {
    box.appendChild(el("div", "sub", "Hinweis"));
    box.appendChild(el("div", "empty", "Wähle eine Baustelle, um Maschinen aus dem Werkhof einzusetzen."));
  }
}

function renderList(){
  const box = $("siteList");
  const q = $("siteSearch").value.trim().toLowerCase();
  box.innerHTML = "";
  let list = sites.filter(s => showSite(s) && (!q || s.name.toLowerCase().indexOf(q) >= 0));
  list.sort((a, b) => RANK[siteStatus(a)] - RANK[siteStatus(b)] || a.name.localeCompare(b.name, "de"));
  if(!list.length){
    box.appendChild(el("div", "empty", sites.length ? "Keine Baustelle gefunden." : (LIVE ? "Noch keine Baustellen." : "")));
    return;
  }
  list.slice(0, 100).forEach(s=>{
    const i = el("div", "item" + (selected === s.id ? " sel" : ""));
    i.appendChild(el("span", "dot " + siteStatus(s)));
    i.appendChild(el("span", "tag", spartenTag(s)));
    i.appendChild(el("span", "", s.name));
    i.onclick = ()=>selectSite(s.id);
    box.appendChild(i);
  });
  if(list.length > 100) box.appendChild(el("div", "empty", "… und " + (list.length - 100) + " weitere. Nutze die Suche."));
}

function render(){
  // Karte
  if(lmap){
    syncMapSites();
  } else {
    const layer = $("sites");
    if(sceneObs) sceneObs.disconnect();                 // alte Platzhalter nicht weiter beobachten
    layer.innerHTML = "";
    sites.forEach(s => layer.appendChild(marker(s, false)));
    layer.appendChild(marker(DEPOT, true));
  }

  // Zähler und Lebensleiste (nur sichtbare Sparte)
  const vm = machines.filter(m => showSparte(m.sparte));
  const c = { running:0, waiting:0, broken:0, off:0 };
  vm.forEach(m => c[m.status]++);
  const counts = $("counts");
  counts.innerHTML = "";
  ["running","waiting","broken","off"].forEach(k=>{
    const chip = el("span", "chip");
    chip.appendChild(el("span", "dot " + k));
    chip.appendChild(el("span", "", SHORT[k] + ": " + c[k]));
    counts.appendChild(chip);
  });
  const svcDue = vm.filter(m => serviceInfo(m).state === "due").sort(byName);
  if(svcDue.length){
    const chip = el("span", "chip svcchip"); chip.title = "Maschinen mit fälligem Service";
    chip.appendChild(el("span", "dot svc"));
    chip.appendChild(el("span", "", "Service fällig: " + svcDue.length));
    counts.appendChild(chip);
  }

  const active = vm.length - c.off;
  const health = active ? Math.round(100 * c.running / active) : 100;
  const fill = $("hudFill");
  fill.style.width = health + "%";
  fill.style.background = health >= 75 ? "var(--ok)" : health >= 40 ? "var(--wait)" : "var(--bad)";
  $("hudText").textContent = "Einsatzbereitschaft " + health + "%";
  $("incidents").textContent = "Störungen: " + incidents;

  // Banner
  const banner = $("banner");
  const bad = vm.filter(m => m.status === "broken");
  if(bad.length){
    banner.className = "show";
    banner.textContent = "⚠ Störung: " + bad.slice(0, 6).map(m => m.name + where(m)).join(", ") + (bad.length > 6 ? " und " + (bad.length - 6) + " weitere" : "");
  } else banner.className = "";

  // Hinweis Service (ruhig, ohne Blinken und ohne Ton; die Status-Farben bleiben für Störungen)
  const sb2 = $("svcBanner");
  if(svcDue.length){
    sb2.className = "show";
    sb2.textContent = "Service fällig: " + svcDue.slice(0, 5).map(m => m.name + where(m)).join(", ") + (svcDue.length > 5 ? " und " + (svcDue.length - 5) + " weitere" : "");
  } else sb2.className = "";

  // Probleme
  const probs = vm.filter(m => m.status === "broken" || m.status === "waiting");
  const pEl = $("problems");
  pEl.innerHTML = "";
  if(!probs.length) pEl.appendChild(el("div", "empty", "Alles in Ordnung."));
  probs.slice(0, 40).forEach(m=>{
    const i = el("div", "item");
    i.appendChild(el("span", "dot " + m.status));
    const who = reportedBy(m);
    i.appendChild(el("span", "", m.name + where(m) + ": " + (m.status === "broken" ? "defekt" : m.reason) + (who ? " · " + who : "")));
    i.onclick = ()=>selectSite(loc(m));
    pEl.appendChild(i);
  });

  // Protokoll
  const lEl = $("log");
  lEl.innerHTML = "";
  if(!logs.length) lEl.appendChild(el("div", "empty", "Noch nichts passiert."));
  logs.forEach(t => lEl.appendChild(el("div", "log", t)));

  renderNeedsAll();
  renderList();
  renderDetail();
  if(typeof update3D === "function") update3D();     // 3D-Ansicht nur, wenn ihr Modul geladen ist
  if(tablesRefresh){ if($("tblWrap")) tablesRefresh(); else tablesRefresh = null; }   // offene Tabellen live nachführen
}

// Automatisches Neuzeichnen wartet, solange ein Finger oder die Maus gedrückt ist.
// Sonst wird das Element unter dem Finger ersetzt und der Klick geht verloren.
function softRender(){
  if(pressing && Date.now() - pressStart < 4000) return;
  render();
}

function selectSite(id, noFly){
  if(pickCb) return;
  selected = id;
  const s = findSite(id);
  if(lmap && mapReady && s && !noFly){
    flyCam([s.lng, s.lat], Math.max(lmap.getZoom(), 14.5), is3D ? 60 : 0, 1200);
  }
  render();
}

function flashMachine(m){
  hlMachine = String(m.id);
  render();
  const row = document.querySelector('#detail .mrow[data-mid="' + String(m.id).replace(/"/g, "") + '"]');
  if(row && row.scrollIntoView) row.scrollIntoView({ behavior:"smooth", block:"center" });
  setTimeout(()=>{ if(hlMachine === String(m.id)){ hlMachine = null; softRender(); } }, 4000);
}
// Aus der Tabelle: Karte fliegt zur Maschine und zeigt das Fenster. Im Modus Leicht: Baustelle öffnen, Maschine hervorheben.
function gotoMachine(m){
  const p = MODE === "3d" && lmap && mapReady ? machinePositions().get(String(m.id)) : null;
  selectSite(loc(m), !!p);                                     // nur eine Fahrt: direkt zur Maschine
  if(p){
    flyCam(p.pos, 19, 60, 1500);                               // mit Gelände sicher über dem Boden, Maschine in der Mitte
    const mapEl = $("map"); if(mapEl && mapEl.scrollIntoView) mapEl.scrollIntoView({ behavior:"smooth", block:"center" });
    showMachinePopup(m);
    hlMachine = String(m.id); render();
    setTimeout(()=>{ if(hlMachine === String(m.id)){ hlMachine = null; softRender(); } }, 4000);
    return;
  }
  flashMachine(m);
}
function modalMaterial(m){
  const body = el("div", "form");
  const total = materialItems().length;
  let cat = "", chosen = null;

  const search = input("search", "", "matSearch"); search.maxLength = 60; search.placeholder = "Suchen, zum Beispiel Kies, Asphalt, Rohr";
  const catSel = el("select"); catSel.id = "matCat";
  const two = el("div", "row2");
  two.appendChild(field("Was fehlt? (" + total + " Materialien)", search));
  two.appendChild(field("Kategorie", catSel));
  body.appendChild(two);

  const newBox = el("div"); newBox.id = "matNewBox";                         // "neu hinzufügen" steht neben der Suche, nicht in der langen Liste
  body.appendChild(newBox);
  const list = el("div", "matlist results"); list.id = "matList";
  body.appendChild(list);

  const chosenBox = el("div", "matchosen");
  chosenBox.setAttribute("aria-live", "polite");
  body.appendChild(chosenBox);
  const note = input("text", "", "matNote"); note.maxLength = 60; note.placeholder = "zum Beispiel 20 m³ bis Mittwoch";
  body.appendChild(field("Menge oder Hinweis (freiwillig, ohne Prozent)", note));
  const msg = el("div", "msg"); msg.setAttribute("role", "status"); body.appendChild(msg);
  const go = el("button", "primary", "Melden"); go.type = "button"; go.id = "matGo";
  body.appendChild(go);
  if(LIVE && !matsOk) body.appendChild(el("div", "empty", "Eigene Materialien werden erst nach dem Datenbank-Update (schema.sql erneut ausführen) für alle gespeichert. Die Meldung geht trotzdem."));

  const showChosen = ()=>{
    chosenBox.textContent = "";
    if(!chosen) return;
    chosenBox.appendChild(el("span", "muted", "Gewählt: "));
    chosenBox.appendChild(el("strong", "", chosen.name));
    if(chosen.isNew) chosenBox.appendChild(el("span", "muted", " (neu, wird für alle gespeichert)"));
  };
  const pick = (name, isNew)=>{ chosen = { name, isNew:!!isNew }; msg.textContent = ""; showChosen(); const st = list.scrollTop; renderList(); list.scrollTop = st; };

  function renderCats(){
    const names = KATALOG.map(g => g[0]);
    if(customMats.length) names.push(EIGENE);
    if(cat && names.indexOf(cat) < 0) cat = "";
    catSel.innerHTML = "";
    [["", "Alle Kategorien"]].concat(names.map(n => [n, n])).forEach(c=>{ const o = el("option", "", c[1]); o.value = c[0]; catSel.appendChild(o); });
    catSel.value = cat;
  }
  catSel.onchange = ()=>{ cat = catSel.value; renderList(); };

  function renderList(){
    list.innerHTML = "";
    newBox.innerHTML = "";
    const q = search.value, typed = cleanText(q);
    let hits = searchMaterials(q, cat);
    const exact = materialItems().some(i => i.key === fold(typed));
    if(typed.length >= 2 && !exact){                                      // eigenen Namen eintippen: für alle möglich, kein Admin nötig
      const row = el("div", "matrow matnew");
      const b = el("button", "", ""); b.type = "button";
      b.appendChild(el("span", "", "+ Nicht dabei? „" + typed + "“ neu hinzufügen"));
      b.setAttribute("aria-pressed", chosen && chosen.isNew && chosen.name === typed ? "true" : "false");
      b.onclick = ()=>pick(typed, true);
      row.appendChild(b); newBox.appendChild(row);
    }
    if(!typed && !cat){
      hits = hits.filter(i => i.custom).slice().reverse();
      list.appendChild(el("div", "empty", "Tippe oben, was fehlt, oder wähle eine Kategorie. " + total + " Materialien zur Auswahl."
        + (hits.length ? " Zuletzt von Mitarbeitern ergänzt:" : "")));
    }
    const MAXROWS = 40;
    hits.slice(0, MAXROWS).forEach(i=>{
      const row = el("div", "matrow");
      const b = el("button", "", ""); b.type = "button";
      b.appendChild(el("span", "", i.name));
      b.appendChild(el("span", "cat", i.custom ? EIGENE + (i.by ? " · " + i.by : "") : i.cat));
      b.setAttribute("aria-pressed", chosen && !chosen.isNew && fold(chosen.name) === i.key ? "true" : "false");
      b.onclick = ()=>pick(i.name, false);
      row.appendChild(b);
      if(i.custom && canDeleteMaterial(i.ref)){
        row.appendChild(confirmBtn("Löschen", "mat:" + i.ref.id, async ()=>{
          if(chosen && fold(chosen.name) === i.key) { chosen = null; showChosen(); }
          await deleteMaterial(i.ref); renderCats(); renderList();
        }));
      }
      list.appendChild(row);
    });
    if(hits.length > MAXROWS) list.appendChild(el("div", "empty", "… und " + (hits.length - MAXROWS) + " weitere. Suche eingrenzen."));
    if(!hits.length && (typed || cat) && typed.length < 2) list.appendChild(el("div", "empty", "Nichts gefunden."));
    if(!hits.length && typed.length >= 2) list.appendChild(el("div", "empty", "Nichts im Katalog gefunden. Oben kannst du den Namen neu hinzufügen."));
  }
  matRefresh = ()=>{ renderCats(); renderList(); };

  search.addEventListener("input", renderList);
  search.addEventListener("keydown", e=>{
    if(e.key !== "Enter") return;
    e.preventDefault();
    if(chosen){ go.click(); return; }
    const first = searchMaterials(search.value, cat)[0];                 // Enter wählt den ersten Treffer, nie ein neues Material aus Versehen
    if(first) pick(first.name, false);
  });
  go.onclick = async ()=>{
    let c = chosen;
    if(!c){
      const t = cleanText(search.value), known = materialItems().find(i => i.key === fold(t));
      if(known) c = { name:known.name, isNew:false };
    }
    if(!c){ msg.className = "msg err"; msg.textContent = "Bitte ein Material aus der Liste wählen oder „neu hinzufügen“ antippen."; return; }
    const mm = machines.find(x => x.id === m.id);
    if(!mm){ closeModal(); toast("Diese Maschine gibt es nicht mehr."); return; }
    go.disabled = true;
    if(c.isNew) await addMaterial(c.name);
    reportMaterial(mm, c.name, cleanText(note.value));
    closeModal();
  };

  renderCats(); renderList();
  openModal("Material fehlt: " + m.name, body, true);
  search.focus();
}

// Adresse suchen (swisstopo, kostenlos). Liefert Kartenpunkte in WGS84.
async function searchAddress(q){
  const url = "https://api3.geo.admin.ch/rest/services/api/SearchServer?type=locations&limit=5&sr=4326&searchText=" + encodeURIComponent(q);
  const res = await fetch(url);
  if(!res.ok) throw new Error("HTTP " + res.status);
  const j = await res.json();
  return (j.results || []).filter(r => r.attrs && typeof r.attrs.lat === "number" && typeof r.attrs.lon === "number")
    .map(r => ({ label:String(r.attrs.label || "").replace(/<[^>]*>/g, ""), lat:r.attrs.lat, lng:r.attrs.lon }));
}

function fmtDur(ms){
  const min = Math.round(ms / 60000);
  if(min < 1) return "unter 1 Min.";
  if(min < 60) return min + " Min.";
  const h = Math.floor(min / 60), mm = min % 60;
  if(h < 24) return h + " Std." + (mm ? " " + mm + " Min." : "");
  const d = Math.floor(h / 24), hh = h % 24;
  return d + " Tg." + (hh ? " " + hh + " Std." : "");
}

function histRow(r, now){
  const row = el("div", "hrow");
  const top = el("div");
  top.appendChild(el("span", "hk " + r.kind, r.kind === "broken" ? "Defekt" : "wartet"));      // Text, nicht nur Farbe
  top.appendChild(document.createTextNode(" " + r.name + (r.site ? " · " + r.site : "")));
  row.appendChild(top);
  row.appendChild(el("div", "t", (r.kind === "waiting" && r.reason ? r.reason + " · " : "") + "Beginn " + needTime(r.start) + " · " +
    (r.end ? "Dauer " + fmtDur(r.end - r.start) : "läuft noch seit " + fmtDur(now - r.start)) + (r.by ? " · gemeldet von " + r.by : "")));
  return row;
}

function drawHistory(box, rows, capped){
  box.innerHTML = "";
  const note = el("p", "muted", "Beginn ist die Meldung, Ende ist \"Repariert\", \"Nachgeliefert\" oder \"Getankt\". Die Zeiten zeigen, wie lange eine Meldung offen war, nicht eine Messung an der Maschine. Maschinen, bei denen niemand etwas gemeldet hat, erscheinen hier nicht." + (LIVE ? "" : " Demo: nur Meldungen dieser Sitzung."));
  if(!rows.length){ box.appendChild(el("div", "empty", "In diesem Zeitraum wurde keine Störung und keine Wartezeit gemeldet.")); box.appendChild(note); return; }
  const now = Date.now(), dur = r => (r.end || now) - r.start;
  if(capped) box.appendChild(el("div", "msg err", "Gezeigt werden nur die neusten " + HIST_MAX + " Einträge. Für ein vollständiges Bild einen kürzeren Zeitraum wählen."));
  [["broken", "Defekte"], ["waiting", "Wartezeiten (Material oder Diesel)"]].forEach(k=>{
    const l = rows.filter(r => r.kind === k[0]);
    box.appendChild(el("div", "hsum", k[1] + ": " + l.length + " (offen: " + l.filter(r => !r.end).length + ") · Dauer zusammen: " + (l.length ? fmtDur(l.reduce((a, r) => a + dur(r), 0)) : "–")));
  });

  const per = new Map();                                                       // je Maschine; Zeilen sind neueste zuerst, die erste gibt den Namen
  rows.forEach(r=>{
    const key = r.machineId || ("n:" + r.name);
    const p = per.get(key) || { name:r.name, b:0, bt:0, w:0, wt:0 };
    if(r.kind === "broken"){ p.b++; p.bt += dur(r); } else { p.w++; p.wt += dur(r); }
    per.set(key, p);
  });
  const top = Array.from(per.values()).sort((a, b) => (b.bt + b.wt) - (a.bt + a.wt)).slice(0, 15);
  box.appendChild(el("div", "sub", "Nach Maschine (längste Dauer zuerst)"));
  top.forEach(p=>{
    const row = el("div", "hrow"); row.appendChild(el("div", "", p.name));
    row.appendChild(el("div", "t", [p.b ? "Defekt " + p.b + "× · " + fmtDur(p.bt) : "", p.w ? "wartet " + p.w + "× · " + fmtDur(p.wt) : ""].filter(Boolean).join("   |   ")));
    box.appendChild(row);
  });
  if(per.size > top.length) box.appendChild(el("div", "empty", "… und " + (per.size - top.length) + " weitere Maschinen"));

  box.appendChild(el("div", "sub", "Einträge (neueste zuerst)"));
  const listBox = el("div"); box.appendChild(listBox);
  const more = el("button", "", "Weitere anzeigen"); more.type = "button";
  let shown = 0;
  const addMore = ()=>{
    rows.slice(shown, shown + 40).forEach(r => listBox.appendChild(histRow(r, now)));
    shown = Math.min(rows.length, shown + 40); more.hidden = shown >= rows.length;
  };
  more.onclick = addMore; addMore(); box.appendChild(more);
  box.appendChild(note);
}

/* =============================================================== Tabellen: alle Baustellen und alle Maschinen
   Wird erst beim Öffnen gebaut und beim Schliessen entfernt. Läuft live mit (render ruft tablesRefresh).
   Status immer als Punkt UND Text, Sparte nur als Buchstabe. Der Sparten-Filter oben gilt auch hier. */
let tablesRefresh = null;
const TBL_MAX = 500;
const SITE_ST_TEXT = { broken:"Defekt", waiting:"Wartet", running:"Läuft", off:"Keine Maschine aktiv" };
const stCell = (status, text)=>{ const c = el("div", "st"); c.appendChild(el("span", "dot " + status + (status === "broken" ? " blinkdot" : ""))); c.appendChild(el("span", "", text)); return c; };
const whenText = iso => { if(!iso) return ""; const d = new Date(iso); if(isNaN(d)) return "";
  return new Date().toDateString() === d.toDateString() ? d.toLocaleTimeString("de-CH", { hour:"2-digit", minute:"2-digit" }) : needTime(iso); };
const byName = (a, b) => a.name.localeCompare(b.name, "de");

function tableSites(){
  return sites.filter(showSite).map(s=>{
    const ms = machines.filter(m => m.site === s.id).sort((a, b) => RANK[a.status] - RANK[b.status] || byName(a, b));
    const nd = openNeeds(s.id);
    const c = { running:0, waiting:0, broken:0, off:0 }; ms.forEach(m => c[m.status]++);
    return { id:s.id, s, status:siteStatus(s), name:s.name, sparten:spartenTag(s), ms, c, nd,
      text:[s.name, spartenText(s)].concat(ms.map(m => m.name + " " + m.typ)).concat(nd.map(n => n.text)).join(" ").toLowerCase() };
  });
}
function tableMachines(){
  return machines.filter(m => showSparte(m.sparte)).map(m=>{
    const site = m.site ? findSite(m.site) : null;
    const wo = m.site ? (site ? site.name : "Baustelle gelöscht") : "Werkhof";
    const reason = m.status === "broken" ? (m.reason ? "Defekt: " + m.reason : "Defekt") : m.status === "waiting" ? m.reason : "";
    const by = (m.status === "broken" || m.status === "waiting") && m.by ? m.by : "";
    const sv = serviceInfo(m);
    return { id:m.id, m, status:m.status, name:m.name, typ:m.typ || "", sparte:m.sparte ? TAG[m.sparte] : "", wo, reason, by, at:by ? m.at : null, sv, h:m.h || 0,
      siteId:loc(m), text:[m.name, m.typ, wo, reason, by, m.sparte ? SPARTEN[m.sparte] : "", sv.text].join(" ").toLowerCase() };
  });
}

const TBL_COLS = {
  sites:[
    { k:"status", t:"Status", cmp:(a, b) => RANK[a.status] - RANK[b.status] },
    { k:"sparten", t:"Sparten", cmp:(a, b) => a.sparten.localeCompare(b.sparten) },
    { k:"name", t:"Baustelle", cmp:byName },
    { k:"machines", t:"Maschinen", cmp:(a, b) => a.ms.length - b.ms.length },
    { k:"needs", t:"Offener Bedarf", cmp:(a, b) => a.nd.length - b.nd.length }
  ],
  machines:[
    { k:"status", t:"Status", cmp:(a, b) => RANK[a.status] - RANK[b.status] },
    { k:"name", t:"Maschine", cmp:byName },
    { k:"typ", t:"Art", cmp:(a, b) => a.typ.localeCompare(b.typ, "de") },
    { k:"sparte", t:"Sparte", cmp:(a, b) => a.sparte.localeCompare(b.sparte) },
    { k:"wo", t:"Wo", cmp:(a, b) => (a.wo === "Werkhof") - (b.wo === "Werkhof") || a.wo.localeCompare(b.wo, "de") },
    { k:"reason", t:"Grund", cmp:(a, b) => (!a.reason) - (!b.reason) || a.reason.localeCompare(b.reason, "de") },
    { k:"by", t:"Gemeldet", cmp:(a, b) => (!a.at) - (!b.at) || String(b.at || "").localeCompare(String(a.at || "")) },
    { k:"h", t:"Betriebsstunden", cmp:(a, b) => a.h - b.h },
    { k:"service", t:"Service", cmp:(a, b) => SVC_RANK[a.sv.state] - SVC_RANK[b.sv.state] || (a.sv.left === null ? 1e9 : a.sv.left) - (b.sv.left === null ? 1e9 : b.sv.left) }
  ]
};

function tableCell(tab, k, r){
  const td = el("td");
  if(tab === "sites"){
    if(k === "status") td.appendChild(stCell(r.status, SITE_ST_TEXT[r.status]));
    else if(k === "sparten") td.appendChild(el("span", "tag", r.sparten));
    else if(k === "name") td.appendChild(el("strong", "", r.name));
    else if(k === "machines"){
      const box = el("div");
      const parts = [];
      if(r.c.broken) parts.push(r.c.broken + " defekt");
      if(r.c.waiting) parts.push(r.c.waiting + " wartet");
      if(r.c.running) parts.push(r.c.running + " läuft");
      box.appendChild(el("div", "", r.ms.length ? r.ms.length + (r.ms.length === 1 ? " Maschine" : " Maschinen") + (parts.length ? " · " + parts.join(", ") : "") : "Keine Maschinen"));
      if(r.ms.length){
        const ml = el("div", "ml");
        r.ms.slice(0, 8).forEach(m=>{ const x = el("span"); x.appendChild(el("span", "dot " + m.status)); x.appendChild(el("span", "", m.name)); ml.appendChild(x); });
        if(r.ms.length > 8) ml.appendChild(el("span", "sm", "+ " + (r.ms.length - 8) + " weitere"));
        box.appendChild(ml);
      }
      td.appendChild(box);
    }
    else if(k === "needs"){
      const box = el("div");
      if(!r.nd.length) box.appendChild(el("span", "sm", "Nichts offen"));
      r.nd.slice(0, 3).forEach(n => box.appendChild(el("div", "", n.text)));
      if(r.nd.length > 3) box.appendChild(el("div", "sm", "+ " + (r.nd.length - 3) + " weitere"));
      td.appendChild(box);
    }
  }else{
    if(k === "status") td.appendChild(stCell(r.status, SHORT[r.status]));
    else if(k === "name") td.appendChild(el("strong", "", r.name));
    else if(k === "sparte") td.appendChild(el("span", "tag", r.sparte || "?"));
    else if(k === "h"){ td.appendChild(el("span", r.h ? "" : "sm", r.h ? r.h + " Std." : "–")); if(!r.h) td.className = "nil"; }
    else if(k === "service"){
      if(r.sv.state === "none"){ td.appendChild(el("span", "sm", "–")); td.className = "nil"; }
      else td.appendChild(el("span", "svc" + (r.sv.state === "due" ? " due" : ""), r.sv.text));
    }
    else if(k === "by"){ if(r.by){ const b = el("div"); b.appendChild(el("div", "", r.by)); if(r.at) b.appendChild(el("div", "sm", whenText(r.at))); td.appendChild(b); } else { td.appendChild(el("span", "sm", "–")); td.className = "nil"; } }
    else { td.appendChild(el("span", r[k] ? "" : "sm", r[k] || "–")); if(!r[k]) td.className = "nil"; }
  }
  return td;
}

function modalTables(tab){
  let cur = tab === "machines" ? "machines" : "sites";
  const sortBy = { sites:{ k:"status", asc:true }, machines:{ k:"status", asc:true } };
  const body = el("div");
  const tabs = el("div", "tabs");
  const tS = el("button"); tS.id = "tabSites"; tS.type = "button";
  const tM = el("button"); tM.id = "tabMachines"; tM.type = "button";
  tabs.appendChild(tS); tabs.appendChild(tM); body.appendChild(tabs);
  const tools = el("div", "tbltools");
  const q = input("search", "", "tblSearch"); q.placeholder = "Suchen: Name, Art, Baustelle, Grund";
  q.setAttribute("aria-label", "Tabelle durchsuchen");
  const sortSel = el("select", "tblsort"); sortSel.id = "tblSort"; sortSel.setAttribute("aria-label", "Sortieren nach");
  tools.appendChild(q); tools.appendChild(sortSel); body.appendChild(tools);
  const note = el("div", "muted tblnote"); note.id = "tblNote"; body.appendChild(note);
  const wrap = el("div", "tblwrap"); wrap.id = "tblWrap"; body.appendChild(wrap);

  const draw = ()=>{
    if(!wrap.isConnected){ tablesRefresh = null; return; }
    const allS = tableSites(), allM = tableMachines();
    tS.textContent = "Baustellen (" + allS.length + ")"; tM.textContent = "Maschinen (" + allM.length + ")";
    tS.classList.toggle("active", cur === "sites"); tM.classList.toggle("active", cur === "machines");
    const cols = TBL_COLS[cur], sb2 = sortBy[cur];
    // Sortier-Auswahl (Handy, dort gibt es keine Spaltenköpfe)
    sortSel.innerHTML = "";
    cols.forEach(c=>{ [true, false].forEach(asc=>{ const o = el("option", "", c.t + (asc ? " ▲" : " ▼")); o.value = c.k + ":" + (asc ? 1 : 0); sortSel.appendChild(o); }); });
    sortSel.value = sb2.k + ":" + (sb2.asc ? 1 : 0);
    const term = q.value.trim().toLowerCase();
    let list = cur === "sites" ? allS : allM;
    if(term) list = list.filter(r => r.text.indexOf(term) >= 0);
    const col = cols.find(c => c.k === sb2.k) || cols[0];
    list = list.slice().sort((a, b) => (sb2.asc ? 1 : -1) * (col.cmp(a, b) || 0) || RANK[a.status] - RANK[b.status] || byName(a, b));
    const fl = filter.size ? "Sparten-Filter: " + [...filter].map(k => SPARTEN[k]).join(", ") + ". " : "";
    note.textContent = fl + (list.length > TBL_MAX ? TBL_MAX + " von " + list.length + " gezeigt, bitte die Suche nutzen." : list.length + (list.length === 1 ? " Eintrag" : " Einträge") + (term ? " gefunden" : "") + (cur === "machines" ? ". Zeile antippen zeigt die Maschine auf der Karte." : ". Zeile antippen öffnet die Baustelle."));
    const sx = wrap.scrollLeft, sy = wrap.scrollTop;
    wrap.innerHTML = "";
    if(!list.length){ wrap.appendChild(el("div", "empty", term ? "Nichts gefunden." : (cur === "sites" ? "Keine Baustellen." : "Keine Maschinen."))); return; }
    const table = el("table", "tbl"); table.id = cur === "sites" ? "tblSites" : "tblMachines";
    const thead = el("thead"), hr = el("tr");
    cols.forEach(c=>{
      const th = el("th"); th.setAttribute("aria-sort", sb2.k === c.k ? (sb2.asc ? "ascending" : "descending") : "none");
      const b = el("button", sb2.k === c.k ? "on" : "", c.t + (sb2.k === c.k ? (sb2.asc ? " ▲" : " ▼") : "")); b.type = "button";
      b.onclick = ()=>{ if(sb2.k === c.k) sb2.asc = !sb2.asc; else { sb2.k = c.k; sb2.asc = true; } draw(); };
      th.appendChild(b); hr.appendChild(th);
    });
    thead.appendChild(hr); table.appendChild(thead);
    const tb = el("tbody");
    list.slice(0, TBL_MAX).forEach(r=>{
      const tr = el("tr", r.status);
      cols.forEach(c=>{ const td = tableCell(cur, c.k, r); td.setAttribute("data-label", c.t); tr.appendChild(td); });
      tr.onclick = ()=>{
        closeModal(); tablesRefresh = null;
        if(cur === "machines"){ gotoMachine(r.m); return; }      // Maschine: direkt zu ihrem Platz auf der Karte
        selectSite(r.id);
        const d = $("detail"); if(d && d.scrollIntoView) d.scrollIntoView({ behavior:"smooth", block:"start" });
      };
      tb.appendChild(tr);
    });
    table.appendChild(tb); wrap.appendChild(table);
    wrap.scrollLeft = sx; wrap.scrollTop = sy;
  };
  tS.onclick = ()=>{ cur = "sites"; draw(); };
  tM.onclick = ()=>{ cur = "machines"; draw(); };
  q.addEventListener("input", draw);
  sortSel.addEventListener("change", ()=>{ const [k, a] = sortSel.value.split(":"); sortBy[cur] = { k, asc:a === "1" }; draw(); });
  openModal("Tabellen", body);
  const card = $("modal").querySelector(".card"); if(card) card.classList.add("xwide");
  tablesRefresh = draw;
  draw();
}

// Export und Bericht des Verlaufs. Zahlen kommen unverändert aus dem Verlauf (Beginn = Meldung, Ende = Erledigt), offene Einträge
// zählen bis jetzt und sind als offen markiert. Excel in der Schweiz: Semikolon, UTF-8 mit BOM, Zellen, die mit = + - @ beginnen,
// bekommen ein Hochkomma davor (sonst führt Excel Text aus Namen oder Hinweisen als Formel aus).
const pad2 = n => ("0" + n).slice(-2);
const dtCh = ms => { const d = new Date(ms); return pad2(d.getDate()) + "." + pad2(d.getMonth() + 1) + "." + d.getFullYear() + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes()); };
function csvCell(v){
  let t = String(v === null || v === undefined ? "" : v).replace(/[\r\n]+/g, " ");
  if(/^[=+\-@\t]/.test(t)) t = "'" + t;
  return /[";]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}
function historyCsv(rows){
  const now = Date.now();
  const lines = [["Art", "Maschine", "Maschinenart", "Baustelle", "Grund", "Gemeldet von", "Beginn", "Ende", "Dauer in Minuten", "Noch offen"].map(csvCell).join(";")];
  rows.forEach(r => lines.push([r.kind === "broken" ? "Defekt" : "wartet", r.name, r.typ, r.site, r.reason, r.by, dtCh(r.start), r.end ? dtCh(r.end) : "",
    Math.round(((r.end || now) - r.start) / 60000), r.end ? "nein" : "ja"].map(csvCell).join(";")));
  return "﻿" + lines.join("\r\n") + "\r\n";
}
function historyReport(rows, label){
  const now = Date.now(), dur = r => (r.end || now) - r.start;
  const out = ["Störungsbericht: " + label + " (Stand " + dtCh(now) + ")", ""];
  [["broken", "Defekte"], ["waiting", "Wartezeiten (Material oder Diesel)"]].forEach(k=>{
    const l = rows.filter(r => r.kind === k[0]);
    out.push(k[1] + ": " + l.length + " (offen: " + l.filter(r => !r.end).length + ") · Dauer zusammen: " + (l.length ? fmtDur(l.reduce((a, r) => a + dur(r), 0)) : "–"));
  });
  const per = new Map();
  rows.forEach(r=>{
    const key = r.machineId || ("n:" + r.name);
    const p = per.get(key) || { name:r.name, b:0, bt:0, w:0, wt:0 };
    if(r.kind === "broken"){ p.b++; p.bt += dur(r); } else { p.w++; p.wt += dur(r); }
    per.set(key, p);
  });
  const list = Array.from(per.values()).sort((a, b) => (b.bt + b.wt) - (a.bt + a.wt));
  if(list.length){
    out.push("", "Nach Maschine (längste Dauer zuerst):");
    list.forEach(p => out.push("- " + p.name + ": " + [p.b ? "Defekt " + p.b + "× · " + fmtDur(p.bt) : "", p.w ? "wartet " + p.w + "× · " + fmtDur(p.wt) : ""].filter(Boolean).join(" | ")));
  } else out.push("", "In diesem Zeitraum wurde keine Störung und keine Wartezeit gemeldet.");
  out.push("", "Die Zeiten zeigen, wie lange eine Meldung offen war, nicht eine Messung an der Maschine. Maschinen ohne Meldung erscheinen nicht.");
  return out.join("\n");
}
function downloadText(name, text, type){
  const url = URL.createObjectURL(new Blob([text], { type:type + ";charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.style.display = "none";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 4000);
}
async function copyText(text){                       // true, wenn kopiert
  try{ if(navigator.clipboard && navigator.clipboard.writeText){ await navigator.clipboard.writeText(text); return true; } }catch(e){}
  try{
    const t = document.createElement("textarea"); t.value = text; t.style.position = "fixed"; t.style.opacity = "0";
    document.body.appendChild(t); t.select(); const ok = document.execCommand("copy"); t.remove(); return !!ok;
  }catch(e){ return false; }
}

function modalHistory(){
  const body = el("div");
  const range = select([["7", "Letzte 7 Tage (Wochenbericht)"], ["30", "Letzte 30 Tage"], ["90", "Letzte 90 Tage"], ["365", "Letztes Jahr"]], "30", "h-range");
  body.appendChild(field("Zeitraum", range));
  const tools = el("div", "acts"); tools.style.justifyContent = "flex-start";
  const bCsv = el("button", "", "Als CSV exportieren"); bCsv.type = "button"; bCsv.id = "h-csv";
  const bRep = el("button", "", "Bericht kopieren"); bRep.type = "button"; bRep.id = "h-report";
  tools.appendChild(bCsv); tools.appendChild(bRep); body.appendChild(tools);
  const reportBox = el("textarea"); reportBox.id = "h-reportText"; reportBox.readOnly = true; reportBox.hidden = true; reportBox.rows = 10; body.appendChild(reportBox);
  const box = el("div"); box.id = "histBox"; body.appendChild(box);
  let seq = 0;
  const rangeLabel = ()=>range.options[range.selectedIndex].text.replace(/ \(Wochenbericht\)$/, "");
  // Alle Einträge des Zeitraums für Export und Bericht (nicht nur die 500 der Anzeige): Live bis EXPORT_MAX aus der Datenbank
  const EXPORT_MAX = 5000;
  const allRows = async ()=>{
    const since = Date.now() - Number(range.value) * 864e5;
    if(!LIVE) return { rows:demoDowntimes.filter(r => r.start >= since).sort((a, b) => b.start - a.start), capped:false };
    const r = await sb.from("downtimes").select("*").gte("started_at", new Date(since).toISOString()).order("started_at", { ascending:false }).limit(EXPORT_MAX);
    if(r.error) return { error:r.error.message };
    return { rows:r.data.map(mapDowntime), capped:r.data.length >= EXPORT_MAX };
  };
  bCsv.onclick = async ()=>{
    bCsv.disabled = true;
    const x = await allRows();
    bCsv.disabled = false;
    if(x.error){ toast("Export fehlgeschlagen: " + x.error, true); return; }
    if(!x.rows.length){ toast("In diesem Zeitraum gibt es nichts zu exportieren."); return; }
    const d = new Date();
    downloadText("stoerungsverlauf-" + d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + ".csv", historyCsv(x.rows), "text/csv");
    toast(x.rows.length + (x.rows.length === 1 ? " Eintrag" : " Einträge") + " exportiert" + (x.capped ? " (nur die neusten " + EXPORT_MAX + ", bitte einen kürzeren Zeitraum wählen)" : ""), x.capped);
  };
  bRep.onclick = async ()=>{
    bRep.disabled = true;
    const x = await allRows();
    bRep.disabled = false;
    if(x.error){ toast("Bericht fehlgeschlagen: " + x.error, true); return; }
    const text = historyReport(x.rows, rangeLabel()) + (x.capped ? "\n(Nur die neusten " + EXPORT_MAX + " Einträge, bitte einen kürzeren Zeitraum wählen.)" : "");
    if(await copyText(text)){ reportBox.hidden = true; toast("Bericht kopiert. Jetzt in eine Mail oder ein Dokument einfügen."); }
    else { reportBox.value = text; reportBox.hidden = false; reportBox.select(); toast("Kopieren ging nicht. Der Text steht unten, bitte von Hand kopieren.", true); }
  };
  const load = async ()=>{
    const my = ++seq;
    box.innerHTML = ""; box.appendChild(el("div", "empty", "Lade …"));
    const since = Date.now() - Number(range.value) * 864e5;
    let rows;
    if(!LIVE) rows = demoDowntimes.filter(r => r.start >= since).sort((a, b) => b.start - a.start);
    else{
      const r = await sb.from("downtimes").select("*").gte("started_at", new Date(since).toISOString()).order("started_at", { ascending:false }).limit(HIST_MAX);
      if(my !== seq || !box.isConnected) return;                                // anderer Zeitraum gewählt oder Fenster zu
      if(r.error){
        box.innerHTML = "";
        box.appendChild(el("div", "msg err", /downtimes|does not exist|schema cache/i.test(r.error.message) ? "Der Verlauf braucht ein Datenbank-Update: schema.sql im Supabase SQL Editor noch einmal ausführen." : "Laden fehlgeschlagen: " + r.error.message));
        return;
      }
      rows = r.data.map(mapDowntime);
    }
    if(my !== seq || !box.isConnected) return;
    drawHistory(box, rows, LIVE && rows.length >= HIST_MAX);
  };
  range.onchange = load;
  openModal("Verlauf der Störungen", body, true);
  load();
}

/* ---------- Beschreibung / Offerte -> Vorschlag für eine neue Baustelle ----------
   Reiner Text, keine Bibliothek, wird erst beim Tipp auf "Vorschlag erstellen" gebraucht. Nichts wird gespeichert,
   ausser was der Admin danach auswählt. Preise, Summen und Kundendaten werden nicht übernommen. Nur ein Vorschlag. */
const OFFER_WORDS = {
  garten:  ["garten","rasen","bepflanz","pflanz","hecke","baume","baumpflanz","baumschnitt","obstbaum","strauch","staude","rabatte","humus","mulch","bewasser","geholz","wiese","teich"],
  strasse: ["strassenbau","asphalt","belag","deckschicht","tragschicht","randstein","trottoir","fahrbahn","fras","bankett","markierung","strassenkoffer"],
  tief:    ["kanal","leitung","wasserleitung","gasleitung","abwasser","aushub","rohr","schacht","baugrube","fundament","entwasser","drainage","graben","kabel","tiefbau","hinterfull","werkleitung"]
};
let offerRx = null;
const OFFER_QTY = /(?:^|[^A-Za-zÀ-ÖØ-öø-ÿ\d])\d+(?:[.,]\d+)?\s?(?:m³|m3|m²|m2|lfm|stk\.?|stück|stueck|st\.|kg|to|t|l|liter|std\.?|m)(?![A-Za-zÀ-ÖØ-öø-ÿ\d])/i;
const OFFER_SKIP = /\b(?:total|summe|zwischentotal|mwst|mehrwertsteuer|rabatt|skonto|gesamt|netto|brutto|zahlbar|iban|seite)\b|@|www\.|https?:/i;
function parseOffer(text){
  text = String(text || "").slice(0, 20000);
  const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const out = { name:"", nameSure:false, sparte:null, addrs:[], needs:[] };
  const labelled = re => { for(const l of lines){ const m = l.match(re); if(m && m[1].trim().length > 2) return m[1].trim(); } return ""; };

  const first = lines.find(l => /[A-Za-zÀ-ÿ]{3}/.test(l) && !OFFER_QTY.test(l) && !/^(?:offerte|angebot|datum|seite|kunde|rechnung|tel|e-?mail|www)\b/i.test(l)) || "";
  const lab = labelled(/^(?:objekt|projekt|bauvorhaben|bauobjekt|baustelle|betreff|bezeichnung|auftrag)\s*[:\-–]\s*(.+)$/i);
  out.nameSure = !!lab;                                    // Name stand beschriftet im Text (sonst nur die erste Zeile geraten)
  out.name = (lab || first.split(/[:;]|\.\s/)[0].trim().slice(0, 60)).slice(0, 80);

  const addrs = out.addrs;
  const addA = a => {
    a = a.replace(/\s+/g, " ").replace(/^[,;:\s]+|[,;:\s]+$/g, "").slice(0, 100);
    if(a.length > 3 && !addrs.some(x => fold(x) === fold(a))) addrs.push(a);
  };
  addA(labelled(/^(?:adresse|baustellenadresse|objektadresse|standort|bauplatz|ort|baustelle)\s*[:\-–]\s*(.+)$/i));
  const ST = /([A-Za-zÀ-ÿ.\-]*(?:strasse|straße|str\.|weg|gasse|platz|allee|rain|ring|steig|halde|matte|hof)[  ]+\d{1,4}[ ]?[a-z]?)(?:[ ]*,?[ ]*([1-9]\d{3})[ ]+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\-]+))?/gi;
  for(const l of lines){
    let m; ST.lastIndex = 0;
    while((m = ST.exec(l))) addA(m[1] + (m[2] ? ", " + m[2] + " " + m[3] : ""));
    if(addrs.length >= 4) break;
  }
  out.addrs = addrs.slice(0, 4);

  if(!offerRx){
    offerRx = {};
    Object.keys(OFFER_WORDS).forEach(k => { offerRx[k] = new RegExp("(?:^|[^a-z0-9])(?:" + OFFER_WORDS[k].map(fold).join("|") + ")", "g"); });
  }
  const f = fold(text), score = {};
  Object.keys(offerRx).forEach(k => { score[k] = (f.match(offerRx[k]) || []).length; });
  const rank = Object.keys(score).sort((a, b) => score[b] - score[a]);
  if(score[rank[0]] > 0 && score[rank[0]] > score[rank[1]]) out.sparte = rank[0];

  const seen = new Set();
  for(const raw of lines){
    for(let seg of raw.split(/[;•▪●]|\.\s+(?=[A-ZÄÖÜ])/)){
      seg = seg.trim();
      if(seg.length < 4 || seg.length > 300 || OFFER_SKIP.test(seg) || !OFFER_QTY.test(seg)) continue;
      const rest = seg.replace(/^(?:pos(?:ition)?\.?\s*)?\d+(?:\.\d+){1,3}\s+|^pos(?:ition)?\.?\s*\d+[.)]?\s+|^\d+[.)]\s+/i, "");
      if(OFFER_QTY.test(rest)) seg = rest;
      seg = seg.replace(/(?:CHF|Fr\.?)\s*[\d'’.,\-–]+/gi, " ")
               .replace(/(?:\s+(?:[\d'’]+[.,]\d{1,2}|\d{1,3}(?:['’]\d{3})+|\d{4,}))+\s*$/, "")
               .replace(/\s+à\s*$/i, "").replace(/\s+/g, " ").trim().slice(0, 120);
      if(seg.length < 4 || !OFFER_QTY.test(seg) || seen.has(fold(seg))) continue;
      seen.add(fold(seg)); out.needs.push(seg);
      if(out.needs.length >= 20) return out;
    }
  }
  return out;
}

function modalSite(draft){
  draft = draft || { name:"", sparte:"tief", extra:[], lat:"", lng:"", needsAll:[] };
  const body = el("div", "form");
  const name = input("text", draft.name, "f-name"); name.maxLength = 80;
  const sp = spartenPicker(draft.sparte, draft.extra);
  const sparte = sp.sel;
  const lat = input("text", draft.lat, "f-lat"); lat.inputMode = "decimal";
  const lng = input("text", draft.lng, "f-lng"); lng.inputMode = "decimal";
  // Bedarfszeilen aus einer Offerte: Häkchen und Text je Zeile, der Admin darf abwählen und ändern
  let needRows = [];
  const needsBox = el("div", "form"); needsBox.id = "offerNeeds";
  const drawNeeds = list => {
    needsBox.innerHTML = ""; needRows = [];
    if(!list.length) return;
    needsBox.appendChild(el("div", "sub", "Bedarf aus der Offerte (abwählen oder ändern)"));
    list.forEach(n=>{
      const row = el("div", "offneed");
      const cb = input("checkbox", ""); cb.checked = n.on; cb.setAttribute("aria-label", "Zeile übernehmen");
      const inp = input("text", n.t); inp.maxLength = 200;
      row.appendChild(cb); row.appendChild(inp); needsBox.appendChild(row);
      needRows.push({ cb, inp });
    });
  };

  // Nur der Admin: Beschreibung oder Offerte einfügen -> Vorschlag für Name, Sparte, Ort und Bedarf
  if(isAdmin()){
    const det = el("details", "offer"); det.id = "offerBox";
    det.appendChild(el("summary", "", "Aus Beschreibung / Offerte ausfüllen"));
    const inner = el("div", "form");
    inner.appendChild(el("p", "muted", "Text aus der Offerte oder Beschreibung hier einfügen (bei einer PDF-Datei den Text kopieren). Du bekommst einen Vorschlag zum Prüfen. Preise werden nicht übernommen, der Text selbst wird nicht gespeichert."));
    const ta = el("textarea"); ta.id = "f-offer"; ta.rows = 6; ta.maxLength = 20000; ta.placeholder = "Text hier einfügen";
    const go = el("button", "", "Vorschlag erstellen"); go.type = "button"; go.id = "offerGo";
    const om = el("div", "msg"); om.id = "offerMsg";
    inner.appendChild(ta); inner.appendChild(go); inner.appendChild(om);
    det.appendChild(inner); body.appendChild(det);
    go.onclick = ()=>{
      if(!ta.value.trim()){ om.className = "msg err"; om.textContent = "Bitte zuerst den Text einfügen."; return; }
      const p = parseOffer(ta.value), found = [], missing = [];
      if(p.name && (p.nameSure || !name.value.trim())){ name.value = p.name; found.push("Name"); }
      else if(p.name) found.push("Name bleibt wie getippt");
      else missing.push("Name");
      if(p.sparte){ sparte.value = p.sparte; sp.sync(); found.push("Sparte"); } else missing.push("Sparte");
      drawNeeds(p.needs.map(t => ({ t, on:true })));
      if(p.needs.length) found.push(p.needs.length + (p.needs.length === 1 ? " Bedarfszeile" : " Bedarfszeilen")); else missing.push("Bedarf (keine Mengen erkannt)");
      altBox.innerHTML = ""; results.innerHTML = "";
      if(p.addrs.length){
        found.push("Adresse"); addr.value = p.addrs[0]; doSearch(true);
        p.addrs.slice(1).forEach(a=>{
          const b = el("button", "", "Andere Adresse im Text: " + a); b.type = "button";
          b.onclick = ()=>{ addr.value = a; altBox.innerHTML = ""; doSearch(true); };
          altBox.appendChild(b);
        });
      }else missing.push("Adresse");
      om.className = "msg ok";
      om.textContent = "Vorschlag: " + found.join(", ") + "." + (missing.length ? " Nicht erkannt: " + missing.join(", ") + "." : "") + " Bitte alles prüfen.";
    };
  }

  body.appendChild(field("Name der Baustelle", name));
  body.appendChild(field("Hauptsparte", sparte));
  body.appendChild(group("Auch dabei (mehrere möglich)", sp.box));
  drawNeeds(draft.needsAll || []); body.appendChild(needsBox);

  body.appendChild(el("div", "sub", "Ort"));
  const addr = input("search", "", "f-addr"); addr.placeholder = "Adresse oder Ort suchen";
  const find = el("button", "", "Suchen");
  const arow = el("div", "row2"); arow.style.gridTemplateColumns = "1fr auto"; arow.appendChild(addr); arow.appendChild(find);
  body.appendChild(arow);
  const altBox = el("div", "results"); body.appendChild(altBox);
  const results = el("div", "results"); body.appendChild(results);
  const amsg = el("div", "msg"); body.appendChild(amsg);
  const doSearch = async auto =>{
    const q = addr.value.trim(); if(!q) return;
    results.innerHTML = ""; amsg.className = "msg"; amsg.textContent = "Suche …";
    try{
      const list = await searchAddress(q);
      const use = it =>{ lat.value = it.lat.toFixed(5); lng.value = it.lng.toFixed(5); };
      const btn = it =>{
        const b = el("button", "", it.label); b.type = "button";
        b.onclick = ()=>{ use(it); results.innerHTML = ""; amsg.className = "msg ok"; amsg.textContent = "Ort übernommen."; };
        results.appendChild(b);
      };
      if(auto === true && list.length){                       // Vorschlag aus der Offerte: erster Treffer, der Admin prüft
        use(list[0]); amsg.className = "msg ok";
        amsg.textContent = "Vorschlag für den Ort: " + list[0].label + (list.length > 1 ? ". Falsch? Anderen Treffer wählen:" : ". Bitte prüfen.");
        list.slice(1).forEach(btn);
      }else{
        amsg.textContent = list.length ? "Wähle einen Treffer:" : "Nichts gefunden. Tippe auf die Karte oder trage die Koordinaten ein.";
        list.forEach(btn);
      }
    }catch(e){
      amsg.className = "msg err";
      amsg.textContent = "Die Adresssuche ist gerade nicht erreichbar. Tippe auf die Karte oder trage die Koordinaten ein.";
    }
  };
  find.type = "button"; find.onclick = doSearch;
  addr.addEventListener("keydown", e=>{ if(e.key === "Enter"){ e.preventDefault(); doSearch(); } });

  const r2 = el("div", "row2");
  r2.appendChild(field("Breitengrad", lat)); r2.appendChild(field("Längengrad", lng));
  body.appendChild(r2);

  const collect = ()=>({ name:name.value, sparte:sparte.value, extra:sp.get().extra, lat:lat.value, lng:lng.value, needsAll:needRows.map(r => ({ t:r.inp.value, on:r.cb.checked })) });
  if(lmap && mapReady){
    const pick = el("button", "", "Ort auf der Karte wählen"); pick.type = "button";
    pick.onclick = ()=>{
      const d = collect();
      pickDraft = d;
      closeModal();
      $("pickBar").hidden = false; $("map").classList.add("picking");
      $("map").scrollIntoView({ behavior:"smooth", block:"center" });
      pickCb = (la, ln)=>{ d.lat = la.toFixed(5); d.lng = ln.toFixed(5); modalSite(d); };
    };
    body.appendChild(pick);
  }

  const msg = el("div", "msg"); body.appendChild(msg);
  const save = el("button", "primary", "Baustelle speichern"); save.type = "button";
  save.onclick = async ()=>{
    const v = collect();
    const nm = v.name.trim();
    const la = Number(String(v.lat).replace(",", ".")), ln = Number(String(v.lng).replace(",", "."));
    msg.className = "msg err";
    if(!nm){ msg.textContent = "Bitte einen Namen eingeben."; return; }
    if(String(v.lat).trim() === "" || String(v.lng).trim() === "" || !isFinite(la) || !isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180){
      msg.textContent = "Bitte einen gültigen Ort wählen (Adresse suchen, Karte antippen oder Koordinaten eintragen)."; return;
    }
    save.disabled = true;
    const ok = await createSite({ name:nm, sparte:v.sparte, extra:v.extra, lat:la, lng:ln, needs:needRows.filter(r => r.cb.checked).map(r => r.inp.value) });
    save.disabled = false;
    if(ok) closeModal();
  };
  body.appendChild(save);
  openModal("Neue Baustelle", body);
}

function modalMachine(){
  const body = el("div", "form");
  const name = input("text", "", "m-name"); name.maxLength = 80;
  const typ = input("text", "", "m-typ"); typ.setAttribute("list", "dl-typ"); typ.maxLength = 40;
  const sparte = select([["garten","Gartenbau"],["strasse","Strassenbau"],["tief","Tiefbau"]], "tief", "m-sparte");
  const siteSel = select([["", "Werkhof (nicht im Einsatz)"]].concat(sites.map(s => [s.id, s.name])), selected && selected !== "depot" ? selected : "", "m-site");
  body.appendChild(field("Name der Maschine", name));
  body.appendChild(field("Art (z. B. Bagger)", typ)); body.appendChild(datalist("dl-typ", TYPEN));
  body.appendChild(field("Sparte", sparte));
  body.appendChild(field("Standort", siteSel));
  const msg = el("div", "msg"); body.appendChild(msg);
  const save = el("button", "primary", "Maschine speichern"); save.type = "button";
  save.onclick = async ()=>{
    const nm = name.value.trim();
    if(!nm){ msg.className = "msg err"; msg.textContent = "Bitte einen Namen eingeben."; return; }
    save.disabled = true;
    const ok = await createMachine({ name:nm, typ:typ.value.trim(), sparte:sparte.value, site:siteSel.value || null });
    save.disabled = false;
    if(ok) closeModal();
  };
  body.appendChild(save);
  openModal("Neue Maschine", body);
}

async function modalUsers(){
  const body = el("div");
  body.appendChild(el("div", "empty", "Lade …"));
  openModal("Benutzer", body, true);
  const r = await sb.from("profiles").select("*").order("created_at", { ascending:true });
  body.innerHTML = "";
  if(r.error){ body.appendChild(el("div", "msg err", "Laden fehlgeschlagen: " + r.error.message)); return; }
  body.appendChild(el("p", "muted", "Neue Personen sehen nichts, bis du sie freigibst."));
  r.data.forEach(p=>{
    const row = el("div", "urow");
    const t = el("div");
    t.appendChild(el("div", "", (p.name || p.email) + (me && p.id === me.id ? " (du)" : "")));
    t.appendChild(el("div", "muted", p.email + " · " + (p.approved ? "freigegeben" : "wartet") + " · " + (p.role === "admin" ? "Admin" : "Mitarbeiter")));
    row.appendChild(t);
    const acts = el("div", "acts");
    if(!(me && p.id === me.id)){
      const ap = el("button", p.approved ? "" : "primary", p.approved ? "Sperren" : "Freigeben");
      ap.onclick = async ()=>{
        const u = await sb.from("profiles").update({ approved:!p.approved }).eq("id", p.id);
        if(u.error) toast("Fehlgeschlagen: " + u.error.message, true); else modalUsers();
      };
      acts.appendChild(ap);
      const ro = el("button", "", p.role === "admin" ? "Zu Mitarbeiter" : "Zu Admin");
      ro.onclick = async ()=>{
        const u = await sb.from("profiles").update({ role:p.role === "admin" ? "mitarbeiter" : "admin" }).eq("id", p.id);
        if(u.error) toast("Fehlgeschlagen: " + u.error.message, true); else modalUsers();
      };
      acts.appendChild(ro);
    }
    row.appendChild(acts);
    body.appendChild(row);
  });
}

