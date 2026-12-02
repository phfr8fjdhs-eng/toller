/* Baustellen-Dashboard: 3D-Ansicht einer Baustelle (nur Modus 3D). Dieses Modul wird erst beim ersten Tipp auf "3D-Ansicht" geladen
   (loadDrei in basis.js), three.js danach erst beim Öffnen. */
/* =============================================================== 3D-Ansicht einer Baustelle (nur Modus 3D)
   three.js (Version 1:1 festgelegt) wird erst beim Öffnen geladen. Jede Maschine ist aus einfachen Körpern gebaut, die Baustelle
   hängt von der Sparte und den Maschinen ab. Status: Ring am Boden und Leuchte über der Maschine in den Status-Farben
   (Defekt blinkt), dazu der Status als Text am Namensschild. Texte aus Benutzereingaben nur per fillText auf Zeichenflächen.
   Beim Schliessen werden alle Ressourcen freigegeben. */
const THREE_JS = "https://unpkg.com/three@0.147.0/build/three.min.js";
const ORBIT_JS = "https://unpkg.com/three@0.147.0/examples/js/controls/OrbitControls.js";
const STATUS_HEX = { running:0x2ea043, waiting:0xd4a72c, broken:0xf85149, off:0x6e7681 };
// Farben der Maschinen: neutral (Maschinenweiss, Grau, Schwarz, getöntes Glas), nie Statusfarben. Der Status steht im Ring,
// in der Leuchte und als Text am Schild.
const C3 = { body:0xe3e7eb, body2:0xb4bdc6, dark:0x30363d, rubber:0x1c1f23, rim:0x9aa4ae, glass:0x2d4a63, steel:0x8a949e,
             tool:0x4b525a, seat:0x23272c, light:0xf2f4f6, orange:0xd9895b };
// Ring am Boden (Radius) und Höhe für Leuchte und Schild, je Maschinenart in Metern
const FOOT = { bagger:3.7, mini:2.1, dumper:2.4, lkw:4.6, walze:2.6, fertiger:3.4, lader:3.6, tele:3.6, platte:1.1, maeher:1.4, allg:2.6 };
const TOPH = { bagger:3.3, mini:2.4, dumper:2.4, lkw:3.2, walze:3.0, fertiger:3.3, lader:3.4, tele:3.4, platte:1.2, maeher:1.5, allg:3.1 };
const MAX3D = 24, PER_ROW = 4, GAP_X = 11, GAP_Z = 10, ROW0 = 6;
let v3 = null, open3dToken = 0, v3Opener = null;

async function loadThree(){
  if(window.THREE && window.THREE.OrbitControls) return true;
  if(!window.THREE && !(await loadScript(THREE_JS))) return false;
  if(!(window.THREE && window.THREE.OrbitControls) && !(await loadScript(ORBIT_JS))) return false;
  return !!(window.THREE && window.THREE.OrbitControls);
}

// gecachte Körper und Materialien (leben, solange die Ansicht offen ist)
function g3(kind, a){
  const key = kind + ":" + a.join(",");
  return v3.geos[key] || (v3.geos[key] = new THREE[kind + "Geometry"](...a));
}
// Material mit Licht (matt, Metall und Glas etwas glänzender)
const FINISH = { [C3.glass]:[0.25, 0.35], [C3.steel]:[0.45, 0.55], [C3.rim]:[0.4, 0.5], [C3.rubber]:[0.95, 0], [C3.tool]:[0.6, 0.35] };
function m3(hex){
  const f = FINISH[hex] || [0.8, 0.05];
  return v3.mats[hex] || (v3.mats[hex] = new THREE.MeshStandardMaterial({ color:hex, roughness:f[0], metalness:f[1] }));
}
function mb3(hex, opacity){
  const key = "b" + hex + "_" + (opacity || 1);
  return v3.mats[key] || (v3.mats[key] = new THREE.MeshBasicMaterial(opacity ? { color:hex, transparent:true, opacity, depthWrite:false } : { color:hex }));
}
function own(x){ v3.own.push(x); return x; }          // nur für den aktuellen Inhalt, wird beim Neuaufbau freigegeben
function part(p, kind, a, mat, x, y, z, rx, ry, rz){
  const m = new THREE.Mesh(g3(kind, a), mat);
  m.position.set(x || 0, y || 0, z || 0);
  if(rx || ry || rz) m.rotation.set(rx || 0, ry || 0, rz || 0);
  p.add(m);
  return m;
}
const bx = (p, w, h, d, c, x, y, z, rx, ry, rz) => part(p, "Box", [w, h, d], m3(c), x, y, z, rx, ry, rz);
const cy = (p, rt, rb, h, c, x, y, z, rx, ry, rz) => part(p, "Cylinder", [rt, rb, h, 20], m3(c), x, y, z, rx, ry, rz);
const sp = (p, r, c, x, y, z) => part(p, "Sphere", [r, 16, 12], m3(c), x, y, z);
const flat = (p, w, d, c, x, y, z) => part(p, "Plane", [w, d], m3(c), x, y, z, -Math.PI / 2, 0, 0);
const grp = (p, x, y, z, rz)=>{ const g = new THREE.Group(); g.position.set(x, y, z); if(rz) g.rotation.set(0, 0, rz); p.add(g); return g; };
// Balken zwischen zwei Punkten in der Seitenansicht (x nach vorn, y nach oben), für Ausleger, Stiel, Hubarme
function link3(p, x1, y1, x2, y2, t, w, c, z){
  const len = Math.hypot(x2 - x1, y2 - y1);
  return bx(p, len, t, w, c, (x1 + x2) / 2, (y1 + y2) / 2, z || 0, 0, 0, Math.atan2(y2 - y1, x2 - x1));
}
// Rad: Reifen, Felge, Nabe (Achse quer zur Fahrtrichtung)
function wheel3(p, r, w, x, y, z){
  cy(p, r, r, w, C3.rubber, x, y, z, Math.PI / 2, 0, 0);
  cy(p, r * 0.58, r * 0.58, w + 0.02, C3.rim, x, y, z, Math.PI / 2, 0, 0);
  cy(p, r * 0.18, r * 0.18, w + 0.06, C3.dark, x, y, z, Math.PI / 2, 0, 0);
}
// Raupe: gerades Stück und runde Enden
function track3(p, len, h, w, x, z){
  bx(p, len - h, h, w, C3.rubber, x, h / 2, z);
  cy(p, h / 2, h / 2, w, C3.rubber, x - (len - h) / 2, h / 2, z, Math.PI / 2, 0, 0);
  cy(p, h / 2, h / 2, w, C3.rubber, x + (len - h) / 2, h / 2, z, Math.PI / 2, 0, 0);
  bx(p, len - h, h * 0.35, w * 0.6, C3.dark, x, h / 2, z + (z > 0 ? 0.03 : -0.03));          // Rahmen mit Rollen
}
// Fahrerkabine: Glas rundum, Rahmen an den Ecken, Dach (unten auf Höhe y, Mitte x/z)
function cab3(p, l, h, w, x, y, z){
  bx(p, l - 0.06, h - 0.12, w - 0.06, C3.glass, x, y + (h - 0.12) / 2, z);
  [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([a, b]) => bx(p, 0.08, h - 0.12, 0.08, C3.dark, x + a * (l / 2 - 0.04), y + (h - 0.12) / 2, z + b * (w / 2 - 0.04)));
  bx(p, l + 0.08, 0.12, w + 0.08, C3.body, x, y + h - 0.06, z);
  bx(p, l, 0.35, w, C3.body, x, y + 0.17, z);                                                   // Brüstung
}
// offenes Schutzdach (vier Stützen und Dach), z. B. Minibagger, Walze, Fertiger
function canopy3(p, l, h, w, x, y, z){
  [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([a, b]) => bx(p, 0.07, h, 0.07, C3.dark, x + a * (l / 2 - 0.04), y + h / 2, z + b * (w / 2 - 0.04)));
  bx(p, l + 0.06, 0.08, w + 0.06, C3.body, x, y + h, z);
}
function seat3(p, x, y, z){ bx(p, 0.45, 0.12, 0.45, C3.seat, x, y + 0.06, z); bx(p, 0.1, 0.5, 0.45, C3.seat, x - 0.2, y + 0.3, z); }
// Schaufel mit Zähnen (Seitenprofil als Keil)
function bucket3(p, x, y, l, h, w, ang){
  const b = grp(p, x, y, 0, ang || 0);
  bx(b, l, 0.08, w, C3.tool, l / 2, 0, 0); bx(b, 0.08, h, w, C3.tool, 0.04, h / 2, 0);
  bx(b, l * 0.9, h * 0.08, w, C3.tool, l * 0.45, h * 0.95, 0, 0, 0, -0.35);
  [-1, 1].forEach(s => bx(b, l, h, 0.06, C3.tool, l / 2, h / 2, s * (w / 2 - 0.03)));
  for(let i = 0; i < 5; i++) bx(b, 0.18, 0.06, 0.07, C3.steel, l + 0.06, 0.02, -w / 2 + 0.12 + i * (w - 0.24) / 4);
  return b;
}
function beacon3(p, x, y, z){ cy(p, 0.07, 0.07, 0.1, C3.dark, x, y + 0.05, z); }   // Sockel der Rundumleuchte (Licht = Statusleuchte darüber)

// Maschinen: Blick nach +x, Boden bei y = 0, Masse in Metern (ungefähr wie echte Maschinen)
const MODELS3 = {
  bagger(g){                                                       // Raupenbagger, etwa 20 t
    track3(g, 4.5, 0.9, 0.6, 0, 1.2); track3(g, 4.5, 0.9, 0.6, 0, -1.2);
    bx(g, 2.6, 0.45, 1.8, C3.dark, 0, 0.75, 0); cy(g, 1.0, 1.0, 0.25, C3.dark, 0, 1.05, 0);
    const up = grp(g, 0, 1.15, 0);
    bx(up, 3.4, 0.25, 2.5, C3.body2, -0.4, 0.12, 0);
    bx(up, 1.8, 1.05, 1.5, C3.body, -1.15, 0.77, -0.45);           // Motor
    bx(up, 0.55, 1.05, 2.5, C3.body2, -2.05, 0.77, 0);             // Gegengewicht
    bx(up, 1.15, 0.85, 0.95, C3.body, 0.45, 0.67, -0.75);          // Tank und Kasten
    cab3(up, 1.3, 1.75, 1.0, 0.45, 0.25, 0.72);
    cy(up, 0.06, 0.06, 0.55, C3.dark, -1.2, 1.55, -0.95);          // Auspuff
    // Ausleger (Knick), Stiel, Schaufel, Zylinder
    link3(up, 1.0, 0.75, 2.9, 2.75, 0.5, 0.5, C3.body, -0.15);
    link3(up, 2.85, 2.75, 4.3, 2.5, 0.45, 0.46, C3.body, -0.15);
    link3(up, 4.25, 2.6, 4.75, 0.55, 0.36, 0.36, C3.body, -0.15);
    link3(up, 1.35, 0.45, 2.55, 2.15, 0.16, 0.16, C3.steel, 0.15); link3(up, 1.35, 0.45, 2.55, 2.15, 0.16, 0.16, C3.steel, -0.45);
    link3(up, 2.9, 3.1, 4.15, 2.95, 0.15, 0.15, C3.steel, -0.15);
    bucket3(up, 4.72, 0.62, 0.95, 0.75, 1.0, -1.25);
    beacon3(up, 0.45, 2.0, 0.72); g.userData.beacon = [0.45, 3.3, 0.72];
  },
  mini(g){                                                         // Minibagger, etwa 2.5 t, mit Schild und Schutzdach
    track3(g, 1.7, 0.42, 0.3, 0, 0.55); track3(g, 1.7, 0.42, 0.3, 0, -0.55);
    bx(g, 1.2, 0.22, 0.8, C3.dark, 0, 0.36, 0);
    bx(g, 0.14, 0.38, 1.5, C3.body2, 1.12, 0.22, 0); link3(g, 0.5, 0.35, 1.08, 0.3, 0.1, 0.12, C3.dark, 0.4); link3(g, 0.5, 0.35, 1.08, 0.3, 0.1, 0.12, C3.dark, -0.4);
    const up = grp(g, 0, 0.5, 0);
    bx(up, 1.35, 0.14, 1.25, C3.body2, -0.1, 0.07, 0);
    bx(up, 0.85, 0.55, 1.2, C3.body, -0.35, 0.41, 0);
    bx(up, 0.3, 0.5, 1.25, C3.body2, -0.8, 0.39, 0);
    seat3(up, 0.15, 0.14, 0.15);
    canopy3(up, 0.85, 1.25, 0.85, 0.12, 0.14, 0.15);
    link3(up, 0.5, 0.3, 1.25, 1.45, 0.22, 0.22, C3.body, -0.25);
    link3(up, 1.2, 1.45, 1.75, 1.35, 0.2, 0.22, C3.body, -0.25);
    link3(up, 1.72, 1.4, 1.95, 0.25, 0.16, 0.16, C3.body, -0.25);
    link3(up, 0.62, 0.25, 1.15, 1.15, 0.08, 0.08, C3.steel, -0.08);
    bucket3(up, 1.93, 0.3, 0.45, 0.38, 0.45, -1.25);
    beacon3(up, 0.12, 1.42, 0.15); g.userData.beacon = [0.12, 2.07, 0.15];
  },
  dumper(g){                                                       // Raddumper, Mulde vorne, Fahrersitz hinten mit Bügel
    bx(g, 3.5, 0.35, 1.3, C3.dark, -0.1, 0.62, 0);
    wheel3(g, 0.6, 0.45, 1.0, 0.6, 0.95); wheel3(g, 0.6, 0.45, 1.0, 0.6, -0.95);
    wheel3(g, 0.6, 0.45, -1.15, 0.6, 0.95); wheel3(g, 0.6, 0.45, -1.15, 0.6, -0.95);
    const sh = own(new THREE.Shape());                             // Mulde: Seitenprofil, quer ausgezogen
    sh.moveTo(-0.15, 0); sh.lineTo(1.45, 0); sh.lineTo(1.95, 0.75); sh.lineTo(1.75, 0.85); sh.lineTo(-0.15, 0.95); sh.lineTo(-0.15, 0);
    const mg = own(new THREE.ExtrudeGeometry(sh, { depth:1.9, bevelEnabled:false }));
    const mulde = new THREE.Mesh(mg, m3(C3.body)); mulde.position.set(0.15, 0.85, -0.95); g.add(mulde);
    bx(g, 1.55, 0.04, 1.75, C3.tool, 0.95, 1.79, 0);               // Ladung von oben
    bx(g, 1.25, 0.75, 1.25, C3.body, -1.2, 1.2, 0);                // Motor
    seat3(g, -0.45, 0.95, 0);
    cy(g, 0.2, 0.2, 0.04, C3.dark, -0.05, 1.45, 0, 0, 0, Math.PI / 2 - 0.5);  // Lenkrad
    [-1, 1].forEach(s => bx(g, 0.08, 1.45, 0.08, C3.dark, -0.85, 1.65, s * 0.55));
    bx(g, 0.1, 0.1, 1.2, C3.dark, -0.85, 2.38, 0);
    beacon3(g, -0.85, 2.43, 0); g.userData.beacon = [-0.85, 2.58, 0];
  },
  lkw(g){                                                          // Dreiachs-Kipper
    bx(g, 7.4, 0.3, 1.0, C3.dark, -0.3, 0.95, 0);
    bx(g, 1.9, 2.0, 2.45, C3.body, 3.0, 2.05, 0);
    bx(g, 0.05, 0.85, 2.15, C3.glass, 3.96, 2.55, 0);
    [-1, 1].forEach(s => { bx(g, 1.05, 0.7, 0.05, C3.glass, 3.3, 2.6, s * 1.23); bx(g, 0.12, 0.35, 0.06, C3.dark, 3.95, 2.45, s * 1.38); });
    bx(g, 0.18, 0.45, 2.45, C3.dark, 4.0, 0.95, 0); bx(g, 0.04, 0.5, 1.6, C3.dark, 3.97, 1.55, 0);
    bx(g, 5.0, 1.35, 2.45, C3.body2, -1.0, 2.0, 0);                // Kippmulde
    bx(g, 4.8, 0.04, 2.25, C3.tool, -1.0, 2.69, 0);                // offen, mit Ladung
    cy(g, 0.28, 0.28, 0.9, C3.steel, 1.55, 0.85, 1.05, 0, 0, Math.PI / 2);
    wheel3(g, 0.55, 0.45, 3.0, 0.55, 1.0); wheel3(g, 0.55, 0.45, 3.0, 0.55, -1.0);
    [-1.6, -2.95].forEach(x => { wheel3(g, 0.55, 0.55, x, 0.55, 0.95); wheel3(g, 0.55, 0.55, x, 0.55, -0.95); });
    beacon3(g, 3.0, 3.1, 0); g.userData.beacon = [3.0, 3.25, 0];
  },
  walze(g){                                                        // Tandemwalze
    [-1.45, 1.45].forEach(x => { cy(g, 0.6, 0.6, 1.7, C3.steel, x, 0.6, 0, Math.PI / 2, 0, 0); cy(g, 0.62, 0.62, 0.05, C3.dark, x, 0.6, 0.86, Math.PI / 2, 0, 0); cy(g, 0.62, 0.62, 0.05, C3.dark, x, 0.6, -0.86, Math.PI / 2, 0, 0);
      bx(g, 0.95, 0.3, 1.85, C3.body2, x, 1.3, 0); });
    bx(g, 2.0, 0.9, 1.5, C3.body, 0, 1.1, 0);
    bx(g, 1.3, 0.12, 1.5, C3.dark, 0, 1.6, 0);
    seat3(g, -0.15, 1.6, 0);
    cy(g, 0.18, 0.18, 0.04, C3.dark, 0.35, 2.05, 0, 0, 0, Math.PI / 2 - 0.4);
    canopy3(g, 1.3, 1.35, 1.45, 0, 1.6, 0);
    beacon3(g, 0, 3.0, 0); g.userData.beacon = [0, 3.15, 0];
  },
  fertiger(g){                                                     // Strassenfertiger: Mulde vorne, Bohle hinten
    track3(g, 3.0, 0.7, 0.45, 0.2, 1.05); track3(g, 3.0, 0.7, 0.45, 0.2, -1.05);
    bx(g, 3.1, 1.2, 2.4, C3.body, 0, 1.3, 0);
    bx(g, 1.3, 0.2, 2.6, C3.dark, 2.15, 0.85, 0);
    [-1, 1].forEach(s => bx(g, 1.3, 0.75, 0.12, C3.body2, 2.15, 1.25, s * 1.42, s * -0.35, 0, 0));
    bx(g, 0.12, 0.6, 2.6, C3.body2, 2.8, 1.2, 0);
    bx(g, 1.5, 0.15, 3.0, C3.dark, -1.2, 1.97, 0);
    seat3(g, -1.0, 2.05, 0.8); seat3(g, -1.0, 2.05, -0.8);
    canopy3(g, 1.7, 1.2, 2.7, -1.15, 2.05, 0);
    cy(g, 0.25, 0.25, 3.2, C3.steel, -2.0, 0.3, 0, Math.PI / 2, 0, 0);   // Schnecke
    bx(g, 0.9, 0.55, 3.4, C3.tool, -2.55, 0.32, 0);                       // Bohle
    bx(g, 0.5, 0.06, 3.4, C3.dark, -3.15, 0.65, 0);
    beacon3(g, -1.15, 3.3, 0); g.userData.beacon = [-1.15, 3.45, 0];
  },
  lader(g){                                                        // Radlader, knickgelenkt
    wheel3(g, 0.78, 0.6, 1.05, 0.78, 0.98); wheel3(g, 0.78, 0.6, 1.05, 0.78, -0.98);
    wheel3(g, 0.78, 0.6, -1.65, 0.78, 0.98); wheel3(g, 0.78, 0.6, -1.65, 0.78, -0.98);
    bx(g, 2.3, 1.15, 1.7, C3.body, -1.55, 1.5, 0);                 // Motor hinten
    bx(g, 0.35, 0.95, 2.0, C3.body2, -2.75, 1.25, 0);
    bx(g, 1.7, 0.65, 1.15, C3.dark, 0.75, 1.1, 0);
    cab3(g, 1.35, 1.6, 1.4, -0.35, 1.55, 0);
    [-1, 1].forEach(s => link3(g, 0.3, 1.75, 2.45, 1.05, 0.32, 0.2, C3.body, s * 0.55));
    link3(g, 0.9, 2.05, 2.1, 1.6, 0.14, 0.14, C3.steel, 0);
    bucket3(g, 2.35, 0.08, 0.95, 0.95, 2.4, 0.05);
    beacon3(g, -0.35, 3.15, 0); g.userData.beacon = [-0.35, 3.3, 0];
  },
  tele(g){                                                         // Teleskoplader
    wheel3(g, 0.62, 0.45, 1.35, 0.62, 0.9); wheel3(g, 0.62, 0.45, 1.35, 0.62, -0.9);
    wheel3(g, 0.62, 0.45, -1.35, 0.62, 0.9); wheel3(g, 0.62, 0.45, -1.35, 0.62, -0.9);
    bx(g, 4.0, 0.7, 1.75, C3.body, 0, 1.0, 0);
    cab3(g, 1.6, 1.55, 0.85, 0.25, 1.3, 0.5);
    bx(g, 1.6, 0.7, 0.75, C3.body2, -0.5, 1.7, -0.55);
    link3(g, -1.8, 1.75, 3.0, 3.05, 0.48, 0.48, C3.body, -0.1);
    link3(g, 2.5, 2.92, 4.2, 3.35, 0.34, 0.34, C3.steel, -0.1);
    bx(g, 0.1, 0.95, 1.25, C3.dark, 4.35, 2.85, 0);
    [-1, 1].forEach(s => bx(g, 1.05, 0.06, 0.12, C3.steel, 4.9, 2.42, s * 0.38));
    beacon3(g, 0.25, 2.85, 0.5); g.userData.beacon = [0.25, 3.0, 0.5];
  },
  platte(g){                                                       // Rüttelplatte mit Führungsbügel
    bx(g, 0.9, 0.12, 0.6, C3.tool, 0, 0.06, 0); bx(g, 0.5, 0.18, 0.45, C3.dark, 0.05, 0.21, 0);
    bx(g, 0.45, 0.35, 0.4, C3.body, -0.02, 0.47, 0); bx(g, 0.25, 0.14, 0.3, C3.body2, -0.05, 0.72, 0);
    [-1, 1].forEach(s => link3(g, -0.3, 0.35, -0.95, 1.0, 0.04, 0.04, C3.dark, s * 0.2));
    bx(g, 0.05, 0.05, 0.46, C3.dark, -0.95, 1.0, 0); g.userData.beacon = [0, 1.05, 0];
  },
  maeher(g){                                                       // Aufsitzmäher
    bx(g, 1.0, 0.22, 1.3, C3.tool, 0.45, 0.2, 0);
    bx(g, 1.55, 0.45, 0.85, C3.body, -0.25, 0.6, 0); bx(g, 0.55, 0.35, 0.8, C3.body, 0.35, 0.7, 0);
    seat3(g, -0.45, 0.82, 0);
    cy(g, 0.03, 0.03, 0.45, C3.dark, 0.0, 1.0, 0, 0, 0, -0.5); cy(g, 0.16, 0.16, 0.03, C3.dark, 0.1, 1.2, 0, 0, 0, Math.PI / 2 - 0.5);
    wheel3(g, 0.32, 0.24, -0.7, 0.32, 0.52); wheel3(g, 0.32, 0.24, -0.7, 0.32, -0.52);
    wheel3(g, 0.18, 0.12, 0.65, 0.18, 0.42); wheel3(g, 0.18, 0.12, 0.65, 0.18, -0.42); g.userData.beacon = [-0.45, 1.5, 0];
  },
  allg(g){                                                         // sonstige Maschine
    bx(g, 3.6, 1.1, 1.9, C3.body, 0, 1.15, 0); cab3(g, 1.4, 1.4, 1.6, -0.6, 1.7, 0);
    [-1.2, 1.2].forEach(x => { wheel3(g, 0.65, 0.5, x, 0.65, 0.95); wheel3(g, 0.65, 0.5, x, 0.65, -0.95); });
    beacon3(g, -0.6, 3.1, 0); g.userData.beacon = [-0.6, 3.25, 0];
  }
};

function wrapText(ctx, text, maxW, maxLines){
  const words = String(text).split(/\s+/), lines = [];
  let cur = "";
  words.forEach(w=>{
    // sehr lange Wörter hart kürzen
    while(ctx.measureText(w).width > maxW && w.length > 1) w = w.slice(0, -1);
    const t = cur ? cur + " " + w : w;
    if(ctx.measureText(t).width <= maxW) cur = t; else { lines.push(cur); cur = w; }
  });
  if(cur) lines.push(cur);
  if(lines.length > maxLines){ lines.length = maxLines; lines[maxLines - 1] += " …"; }
  return lines;
}
function canvas3(w, h){ const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
function hexCss(h){ return "#" + ("000000" + h.toString(16)).slice(-6); }

function nameSprite(m){
  const c = canvas3(320, 84), x = c.getContext("2d");
  x.fillStyle = "rgba(15,20,25,.88)"; x.fillRect(0, 0, 320, 84);
  x.fillStyle = hexCss(STATUS_HEX[m.status] || STATUS_HEX.off); x.fillRect(0, 0, 14, 84);
  x.fillStyle = "#e6edf3"; x.font = "bold 30px system-ui, sans-serif"; x.textBaseline = "alphabetic";
  let nm = m.name; while(x.measureText(nm).width > 280 && nm.length > 1) nm = nm.slice(0, -1);
  x.fillText(nm, 28, 36);
  x.fillStyle = "#c3ccd6"; x.font = "24px system-ui, sans-serif";
  let st = m.status === "waiting" && m.reason ? m.reason : (LABEL[m.status] || m.status);
  while(x.measureText(st).width > 280 && st.length > 1) st = st.slice(0, -1);
  x.fillText(st, 28, 68);
  const tex = own(new THREE.CanvasTexture(c));
  const sm = own(new THREE.SpriteMaterial({ map:tex, transparent:true, depthWrite:false }));
  const s = new THREE.Sprite(sm);
  s.scale.set(5, 5 * 84 / 320, 1);
  return s;
}

function needBoard(list, extra){
  const c = canvas3(512, 384), x = c.getContext("2d");
  x.fillStyle = "#e6edf3"; x.fillRect(0, 0, 512, 384);
  x.fillStyle = "#1a222c"; x.fillRect(0, 0, 512, 56);
  x.fillStyle = "#e6edf3"; x.font = "bold 34px system-ui, sans-serif"; x.fillText("Bedarf", 18, 40);
  x.fillStyle = "#1a222c"; x.font = "26px system-ui, sans-serif";
  let y = 92;
  for(const n of list){
    const lines = wrapText(x, n.text, 450, 2);
    if(y + lines.length * 30 > 372) break;
    lines.forEach((t, i)=>{ x.fillText((i === 0 ? "• " : "   ") + t, 18, y); y += 30; });
    y += 8;
  }
  if(extra > 0){ x.fillStyle = "#4a5460"; x.fillText("… und " + extra + " weitere", 18, Math.min(y, 370)); }
  const tex = own(new THREE.CanvasTexture(c));
  const mat = own(new THREE.MeshBasicMaterial({ map:tex }));
  return new THREE.Mesh(g3("Plane", [6, 4.5]), mat);
}

function fence3(p, x1, z1, x2, z2){
  const len = Math.hypot(x2 - x1, z2 - z1), ang = -Math.atan2(z2 - z1, x2 - x1);
  const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
  bx(p, len, 0.08, 0.08, C3.light, cx, 1.55, cz, 0, ang, 0); bx(p, len, 0.08, 0.08, C3.light, cx, 0.7, cz, 0, ang, 0);
  const n = Math.max(1, Math.round(len / 4));
  for(let i = 0; i <= n; i++) bx(p, 0.14, 1.8, 0.14, C3.steel, x1 + (x2 - x1) * i / n, 0.9, z1 + (z2 - z1) * i / n);
}
function tree3(p, x, z, h){
  cy(p, 0.3, 0.35, h, 0x6b4f35, x, h / 2, z); sp(p, 1.8, 0x3f7a45, x, h + 1.1, z);
}

// Boden und Ausstattung je nach Sparte und vorhandenen Maschinen
function ground3(p, site, kinds, zFront){
  const zMin = -22, zMax = zFront + 6, isDepot = site.id === "depot";
  const kind = isDepot ? "hof" : site.sparte;
  const base = { strasse:0x4b5148, garten:0x2f4a33, hof:0x394049, tief:0x4a3d31 }[kind] || 0x4a3d31;
  if(kind === "tief"){
    const sh = new THREE.Shape();                                    // Boden mit Loch für den Graben (Form liegt in x/y, wird gekippt)
    sh.moveTo(-32, -zMax); sh.lineTo(32, -zMax); sh.lineTo(32, -zMin); sh.lineTo(-32, -zMin); sh.lineTo(-32, -zMax);
    const hole = new THREE.Path();
    hole.moveTo(-20, 7); hole.lineTo(8, 7); hole.lineTo(8, 12); hole.lineTo(-20, 12); hole.lineTo(-20, 7);
    sh.holes.push(hole);
    const gm = own(new THREE.ShapeGeometry(sh));
    const ground = new THREE.Mesh(gm, m3(base)); ground.rotation.set(-Math.PI / 2, 0, 0); ground.receiveShadow = true; p.add(ground);
    flat(p, 28, 5, 0x1c1510, -6, -1.4, -9.5);
    bx(p, 28, 1.4, 0.12, 0x3a2e24, -6, -0.7, -12); bx(p, 28, 1.4, 0.12, 0x3a2e24, -6, -0.7, -7);
    bx(p, 0.12, 1.4, 5, 0x3a2e24, -20, -0.7, -9.5); bx(p, 0.12, 1.4, 5, 0x3a2e24, 8, -0.7, -9.5);
    [-16, -11, -6].forEach(x => cy(p, 0.45, 0.45, 4, 0x8e98a3, x, 0.45, -4.5, 0, 0, Math.PI / 2));   // Rohre bereit zum Einlegen
    cy(p, 0.45, 0.45, 4, 0x8e98a3, -14, -0.9, -9.5, 0, 0, Math.PI / 2);
    cy(p, 0, 2.6, 2, 0x6b5642, -3, 1, -14.5, 0, 0, 0);                                                // Aushub
    if(kinds.has("bagger") || kinds.has("mini")) cy(p, 0, 3.2, 2.6, 0x6b5642, 12, 1.3, -9, 0, 0, 0);
  } else {
    flat(p, 64, zMax - zMin, base, 0, 0, (zMax + zMin) / 2).receiveShadow = true;
  }
  // Umgebung (dunkel) als vier Flächen rund um den Boden: kein Deckel über dem Graben
  const zc = (zMax + zMin) / 2, SU = 0x1a2129;
  [[98, 260, -81, zc], [98, 260, 81, zc], [64, zMin - zc + 130, 0, (zc - 130 + zMin) / 2], [64, zc + 130 - zMax, 0, (zMax + zc + 130) / 2]]
    .forEach(([w, d, x, z]) => { flat(p, w, d, SU, x, -0.02, z).receiveShadow = true; });
  if(kind === "strasse"){
    flat(p, 64, 9, 0x2c3036, 0, 0.02, -7.5).receiveShadow = true;
    bx(p, 64, 0.06, 0.3, 0xaeb5bd, 0, 0.05, -12); bx(p, 64, 0.06, 0.3, 0xaeb5bd, 0, 0.05, -3);
    for(let x = -28; x <= 28; x += 4) bx(p, 2, 0.04, 0.25, C3.light, x, 0.06, -7.5);
    if(kinds.has("walze") || kinds.has("fertiger")) flat(p, 24, 6, 0x1a1d21, -6, 0.04, -7.5);          // frischer Belag
    [10, 12.5, 15].forEach(x => { cy(p, 0.05, 0.4, 0.9, C3.orange, x, 0.45, -1.5); bx(p, 0.9, 0.08, 0.9, C3.light, x, 0.04, -1.5); });
  } else if(kind === "garten"){
    if(kinds.has("maeher")) for(let i = 0; i < 8; i++) flat(p, 3, 12, 0x3a5a3e, -21 + i * 6, 0.02, -8);       // Mähstreifen
    bx(p, 64, 0.05, 2, 0x7b6f5f, 0, 0.03, -0.5);
    bx(p, 8, 0.25, 5, 0x5a4636, 12, 0.12, -8);
    for(let i = 0; i < 3; i++) for(let j = 0; j < 4; j++) sp(p, 0.35, 0x5f9d5b, 9 + j * 2, 0.5, -9.5 + i * 1.6);
    tree3(p, -22, -13, 2.2); tree3(p, -16, -15, 2.6); tree3(p, 20, -14, 2.4); tree3(p, 25, -2, 2);
  } else if(kind === "hof"){
    bx(p, 18, 5, 10, 0x4a525c, -12, 2.5, -10); bx(p, 18.4, 0.3, 10.4, 0x2c3138, -12, 5.1, -10); bx(p, 5, 3.5, 0.1, 0x20252b, -12, 1.75, -4.95);
    for(let x = -28; x <= 28; x += 7) bx(p, 0.15, 0.04, 6, 0xc9ced6, x, 0.04, zFront - 1);
  }
  const back = -16;
  fence3(p, -24, back, 24, back); fence3(p, -24, back, -24, zFront); fence3(p, 24, back, 24, zFront);
}

function buildContent3D(site){
  const root = v3.content;
  const list = machines.filter(m => loc(m) === site.id);
  const shown = list.slice(0, MAX3D);
  const rows = Math.max(1, Math.ceil(shown.length / PER_ROW));
  const zFront = ROW0 + (rows - 1) * GAP_Z + 6;
  const kinds = new Set(list.map(m => machKind(m.typ)));
  ground3(root, site, kinds, zFront);

  const open = site.id === "depot" ? [] : openNeeds(site.id);
  if(open.length && (!LIVE || needsOk)){                                              // Bedarfstafel: die offenen Texte
    const bx0 = 20.5, bz = -1.5;
    bx(root, 0.2, 2.6, 0.2, C3.steel, bx0 - 2.4, 1.3, bz - 0.2); bx(root, 0.2, 2.6, 0.2, C3.steel, bx0 + 2.4, 1.3, bz - 0.2);
    bx(root, 6.3, 4.8, 0.12, C3.dark, bx0, 4.4, bz - 0.12);
    const board = needBoard(open.slice(0, 6), Math.max(0, open.length - 6));
    board.position.set(bx0, 4.4, bz - 0.04); root.add(board);
  }

  v3.blinkers = [];
  shown.forEach((m, i)=>{
    const kind = machKind(m.typ), row = Math.floor(i / PER_ROW), inRow = Math.min(PER_ROW, shown.length - row * PER_ROW), col = i % PER_ROW;
    const w = new THREE.Group();
    w.userData.machine = m.id;
    w.position.set((col - (inRow - 1) / 2) * GAP_X, 0, ROW0 + row * GAP_Z);
    w.rotation.set(0, ((i % 3) - 1) * 0.25, 0);
    const body = new THREE.Group();
    (MODELS3[kind] || MODELS3.allg)(body);
    body.traverse(o => { if(o.isMesh){ o.castShadow = true; o.receiveShadow = true; } });
    w.add(body);
    const R = FOOT[kind] || 2.6, top = TOPH[kind] || 3.1, bc = body.userData.beacon || [0, top, 0];
    const ring = part(w, "Ring", [R, R + 0.32, 48], mb3(STATUS_HEX[m.status] || STATUS_HEX.off), 0, 0.05, 0, -Math.PI / 2, 0, 0);
    const lamp = part(w, "Sphere", [0.26, 14, 10], mb3(STATUS_HEX[m.status] || STATUS_HEX.off), bc[0], bc[1] + 0.12, bc[2]);   // Rundumleuchte in der Statusfarbe
    if(m.status === "broken"){ v3.blinkers.push(ring, lamp); }
    const lab = nameSprite(m); lab.position.set(0, top + 1.7, 0); w.add(lab);
    root.add(w);
  });
  if(!shown.length){                                                                   // keine Maschine: Absperrung
    bx(root, 9, 0.5, 0.15, C3.light, 0, 1.1, 5); bx(root, 0.2, 1.1, 0.2, C3.steel, -4, 0.55, 5); bx(root, 0.2, 1.1, 0.2, C3.steel, 4, 0.55, 5);
  }
  return { rows, zFront, shown: shown.length, total: list.length, open: open.length };
}

function sig3(site){
  return [site.id, site.name, site.sparte,
    machines.filter(m => loc(m) === site.id).map(m => [m.id, m.name, m.typ, m.status, m.reason].join("|")).join(";"),
    site.id === "depot" ? "" : openNeeds(site.id).map(n => n.id + ":" + n.text).join(";"), needsOk].join("#");
}

function fill3D(site){
  const v = v3;
  v.own.forEach(o => { try{ o.dispose(); }catch(e){} });
  v.own = [];
  v.scene.remove(v.content);
  v.content = new THREE.Group();
  v.scene.add(v.content);
  const r = buildContent3D(site);
  v.blinkers.forEach(o => { o.visible = v.lastOn; });
  v.sig = sig3(site);
  v.dirty = true;
  $("v3Title").textContent = site.name + (site.sparte ? " · " + spartenText(site) : "");
  $("v3Info").textContent = (r.total === 1 ? "1 Maschine" : r.total + " Maschinen") + (r.total > r.shown ? " (" + r.shown + " davon gezeigt)" : "")
    + (r.open ? " · " + r.open + " Bedarf offen" : "") + ". Ziehen: drehen · Mausrad oder zwei Finger: zoomen · Rechte Maustaste: verschieben";
  return r;
}

function loop3D(t){
  const v = v3;
  if(!v) return;
  v.raf = requestAnimationFrame(loop3D);
  if(document.hidden) return;
  const on = v.still || Math.floor(t / 450) % 2 === 0;
  if(on !== v.lastOn){ v.blinkers.forEach(o => { o.visible = on; }); v.lastOn = on; v.dirty = true; }
  const moved = v.controls.update();
  if(moved || v.dirty){ v.renderer.render(v.scene, v.camera); v.dirty = false; }
}

async function open3D(id){
  if(MODE !== "3d") return;
  const site = findSite(id);
  if(!site) return;
  close3D();
  const token = ++open3dToken;
  v3Opener = document.activeElement;
  const box = $("v3Box");
  $("v3d").hidden = false;
  $("v3Title").textContent = site.name;
  $("v3Info").textContent = "3D wird geladen …";
  $("v3Alarm").hidden = true;
  $("v3Close").focus();
  const ok = await loadThree();
  if(token !== open3dToken) return;                                // inzwischen geschlossen oder anderes geöffnet
  if(!ok){ close3D(); toast("3D konnte nicht geladen werden (kein Internet?). Der Modus Leicht funktioniert auch ohne.", true); return; }

  let renderer;
  try{ renderer = new THREE.WebGLRenderer({ antialias:true }); }
  catch(e){ close3D(); toast("Dieses Gerät kann kein 3D darstellen. Bitte den Modus Leicht verwenden.", true); return; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x121a22);
  renderer.shadowMap.enabled = true;                                 // weiche Schatten: Maschinen stehen sichtbar auf dem Boden
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  box.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x121a22, 70, 160);
  scene.add(new THREE.HemisphereLight(0xf4f7fb, 0x3b4450, 0.75));
  const sun = new THREE.DirectionalLight(0xffffff, 0.95); sun.position.set(-22, 38, 26);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005;
  Object.assign(sun.shadow.camera, { left:-38, right:38, top:38, bottom:-38, near:5, far:120 });
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbfd2ff, 0.25); fill.position.set(25, 18, -20); scene.add(fill);
  const camera = new THREE.PerspectiveCamera(42, 1.6, 0.5, 400);
  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.maxPolarAngle = Math.PI / 2 - 0.05; controls.minDistance = 6; controls.maxDistance = 90;

  const v = v3 = { siteId:id, renderer, scene, camera, controls, canvas:renderer.domElement, geos:{}, mats:{}, own:[], keep:[], content:new THREE.Group(),
    blinkers:[], sig:"", dirty:true, raf:0, lastOn:true,
    still: !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) };
  scene.add(v.content);
  const r = fill3D(site);
  const zc = (-16 + r.zFront) / 2;
  controls.target.set(0, 1, zc + 3);
  camera.position.set(-8, 18 + r.rows * 4, r.zFront + 20 + r.rows * 3);     // leicht von der Seite, damit die Formen gut lesbar sind
  camera.lookAt(0, 1, zc + 3);

  v.onResize = ()=>{
    const w = Math.max(1, box.clientWidth), h = Math.max(1, box.clientHeight);
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); v.dirty = true;
  };
  v.onLost = e=>{ e.preventDefault(); close3D(); toast("3D wurde vom Gerät beendet (zu wenig Grafikspeicher). Bitte den Modus Leicht verwenden.", true); };
  v.canvas.addEventListener("webglcontextlost", v.onLost);
  window.addEventListener("resize", v.onResize);
  if(typeof ResizeObserver !== "undefined"){ v.ro = new ResizeObserver(v.onResize); v.ro.observe(box); }
  v.onResize();
  update3D();
  v.raf = requestAnimationFrame(loop3D);
}

function close3D(){
  open3dToken++;
  const v = v3;
  v3 = null;
  $("v3d").hidden = true;
  if(!v) return;
  cancelAnimationFrame(v.raf);
  if(v.ro) v.ro.disconnect();
  window.removeEventListener("resize", v.onResize);
  v.canvas.removeEventListener("webglcontextlost", v.onLost);
  const kill = o => { try{ o.dispose(); }catch(e){} };
  kill(v.controls);
  v.own.forEach(kill);
  (v.keep || []).forEach(kill);
  Object.keys(v.geos).forEach(k => kill(v.geos[k]));
  Object.keys(v.mats).forEach(k => kill(v.mats[k]));
  try{ v.renderer.dispose(); v.renderer.forceContextLoss(); }catch(e){}
  v.canvas.remove();
  const back = v3Opener && v3Opener.isConnected ? v3Opener : $("open3dBtn");      // die Detailansicht wird oft neu gezeichnet, dann gibt es den alten Knopf nicht mehr
  if(back){ try{ back.focus(); }catch(e){} }
  v3Opener = null;
}

// Aus render() aufgerufen: Inhalt neu aufbauen, wenn sich Maschinen, Status oder Bedarf geändert haben
function update3D(){
  if(!v3) return;
  const site = findSite(v3.siteId);
  if(!site){ close3D(); toast("Diese Baustelle gibt es nicht mehr."); return; }
  if(sig3(site) !== v3.sig) fill3D(site);
  const ban = $("banner");
  const alarm = $("v3Alarm");
  alarm.hidden = !ban.classList.contains("show");                   // Störungen auch in der 3D-Ansicht als Banner
  if(!alarm.hidden) alarm.textContent = ban.textContent;
}
$("v3Close").onclick = close3D;
document.addEventListener("keydown", e=>{ if(e.key === "Escape" && v3) close3D(); });

