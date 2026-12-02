/* Baustellen-Dashboard: Start. Knöpfe verbinden und die Seite starten (Demo oder Live). Wird als letztes Modul geladen. */
/* =============================================================== Start */
$("failBtn").onclick = ()=>{
  const ok = machines.filter(m => m.site && m.status === "running" && showSparte(m.sparte));
  if(ok.length){ const m = ok[Math.floor(Math.random() * ok.length)]; setMachine(m, { status:"broken", reason:"" }, m.name + " ausgefallen" + where(m)); }
};
// Sparten-Filter mit Mehrfachauswahl: jede Sparte einzeln an- und abwählen, "Alle" setzt zurück.
// Sind alle drei gewählt, ist das dasselbe wie "Alle".
function renderFilters(){
  document.querySelectorAll("#filters button").forEach(b=>{
    const f = b.getAttribute("data-f");
    const on = f === "all" ? filter.size === 0 : filter.has(f);
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
}
$("filters").onclick = e=>{
  const f = e.target.getAttribute("data-f");
  if(!f) return;
  if(f === "all") filter.clear();
  else if(filter.has(f)) filter.delete(f);
  else filter.add(f);
  if(filter.size === Object.keys(SPARTEN).length) filter.clear();
  renderFilters();
  render();
};
renderFilters();
$("siteSearch").addEventListener("input", renderList);
function initMode(){
  $("modeBtn").onclick = ()=>{
    const next = MODE === "leicht" ? "3d" : "leicht";
    setMode(next, true);
    toast(next === "leicht" ? "Leicht-Modus: ohne Karte und 3D, spart Arbeitsspeicher." : "3D-Modus: Karte und 3D-Ansicht der Baustelle. Wenn es ruckelt, auf Leicht stellen.");
  };
  setMode(detectMode(), false);
}
$("addSiteBtn").onclick = ()=>modalSite();
$("addMachineBtn").onclick = ()=>modalMachine();
$("historyBtn").onclick = modalHistory;
$("tablesBtn").onclick = ()=>modalTables("sites");
$("pickCancel").onclick = ()=>{
  const ab = pickAbort; pickCb = null; pickAbort = null; $("pickBar").hidden = true; $("map").classList.remove("picking");
  if(ab) ab(); else modalSite(pickDraft || undefined);
};

// Solange ein Finger oder die Maus gedrückt ist, wird nicht automatisch neu gezeichnet.
document.addEventListener("pointerdown", ()=>{ pressing = true; pressStart = Date.now(); }, true);
document.addEventListener("pointercancel", ()=>{ pressing = false; }, true);
document.addEventListener("pointerup", ()=>{ setTimeout(()=>{ pressing = false; render(); }, 0); }, true);

if(LIVE){
  $("failBtn").hidden = true;
  $("incidents").hidden = true;
  // Hinzufügen ist erst nach der Anmeldung möglich: bis dahin Overlay
  initMode();
  render();
  startLive();
} else {
  $("demoNote").hidden = false;
  $("failBtn").hidden = false;
  loadDemo();
  initMode();
  render();
  setInterval(tick, 1500);
}
