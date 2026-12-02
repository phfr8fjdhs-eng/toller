import re
import os
from playwright.sync_api import sync_playwright
import json, math

DIR = os.path.dirname(os.path.abspath(__file__))
URL = "file://" + os.path.join(os.path.dirname(DIR), "public", "index.html")
STUBS = open(DIR + "/stubs.js", encoding="utf-8").read()
# Die Demo meldet von selbst zufaellige Stoerungen. Fuer feste Testergebnisse gibt es im Test keinen Zufall (Math.random liefert immer 0.5).
NO_RANDOM = "Math.random = () => 0.5;"
CONFIG = 'window.APP_CONFIG={supabaseUrl:"https://x.supabase.co",supabaseKey:"anon-test",depot:{lat:47.234,lng:8.86}};'

# Erfundene Offerte. Enthaelt absichtlich Preise, Kundendaten und Zeichen, die nie in der Datenbank landen duerfen.
OFFERTE = """Muster Bau AG
Industriestrasse 5, 8640 Rapperswil
Tel. 055 123 45 67  info@muster.ch

Offerte Nr. 2026-118
Bauvorhaben: Werkleitungen und Belag Bahnhofstrasse
Baustellenadresse: Bahnhofstrasse 12, 8645 Jona
Kunde: Hans Beispiel, Geheimweg 9

1.1 Aushub Graben, Material seitlich lagern 120 m\u00b3 45.00 5'400.00
1.2 Kanalrohr PP DN 200 liefern und verlegen 85 m 120.50 10'242.50
1.3.1 Kies 0/32 ca. 20 m\u00b3 \u00e0 CHF 38.00 CHF 760.00
2.2 Deckbelag AC 11 12 t 210.00 2'520.00
Zwischentotal 22'122.50
Total CHF 23'914.63
Zahlbar innert 30 Tagen <img src=x onerror="window.__xss=1">
"""

errors = []
checks = []

def check(name, cond, extra=""):
    checks.append((name, bool(cond)))
    print(("OK    " if cond else "FEHLER"), name, extra)

def new_page(b, live, w=1280, h=900):
    pg = b.new_page(viewport={"width": w, "height": h})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    pg.route("**/unpkg.com/**", lambda r: r.abort())
    pg.route("**/config.js", lambda r: r.fulfill(body=CONFIG if live else "window.APP_CONFIG={};", content_type="application/javascript"))
    pg.route("**/api3.geo.admin.ch/**", lambda r: r.fulfill(
        body=json.dumps({"results": [{"attrs": {"label": "<b>Bahnhofstrasse 1</b> 8645 Jona", "lat": 47.2271, "lon": 8.8404}}]}),
        content_type="application/json", headers={"access-control-allow-origin": "*"}))
    pg.add_init_script(NO_RANDOM + STUBS)
    return pg

with sync_playwright() as p:
    b = p.chromium.launch()

    # ============================================================ DEMO
    print("=== DEMO-MODUS ===")
    d = new_page(b, False)
    d.goto(URL + "?modus=leicht"); d.wait_for_timeout(800)
    check("Demo: Hinweis sichtbar", d.locator("#demoNote").is_visible())
    check("Demo: kein Login", not d.locator("#auth").is_visible())
    check("Demo: 6 Marker (5 Baustellen + Werkhof)", d.locator("#sites .site").count() == 6, str(d.locator("#sites .site").count()))
    check("Demo: Baustellenliste hat 5 Eintraege", d.locator("#siteList .item").count() == 5)
    d.fill("#siteSearch", "kanal")
    check("Demo: Suche findet 1", d.locator("#siteList .item").count() == 1)
    d.fill("#siteSearch", "")
    # Sparten-Filter: Mehrfachauswahl
    d.click('#filters [data-f="garten"]'); d.click('#filters [data-f="strasse"]')
    check("Filter: Garten und Strasse zusammen gewaehlt", d.locator("#siteList .item").count() == 4 and d.locator('#filters [data-f="garten"].active').count() == 1 and d.locator('#filters [data-f="strasse"].active').count() == 1 and d.locator('#filters [data-f="all"].active').count() == 0)
    check("Filter: Tiefbau-Baustelle ist ausgeblendet", d.locator("#siteList .item", has_text="Kanal Bahnhofstr.").count() == 0 and d.locator("#sites .site.dim").count() == 1)
    d.click('#filters [data-f="garten"]')
    check("Filter: Garten wieder abwaehlen", d.locator("#siteList .item").count() == 2)
    d.click('#filters [data-f="garten"]'); d.click('#filters [data-f="tief"]')
    check("Filter: alle drei gewaehlt = Alle", d.locator("#siteList .item").count() == 5 and d.locator('#filters [data-f="all"].active').count() == 1)
    d.click('#filters [data-f="tief"]'); d.click('#filters [data-f="all"]')
    check("Filter: Alle setzt zurueck", d.locator("#siteList .item").count() == 5 and d.locator("#filters button.active").count() == 1)
    # Mehrere Sparten: Kreisel Eschenbach ist Strassenbau und Tiefbau
    check("Sparten: Baustelle mit zwei Sparten zeigt beide Buchstaben", d.locator("#siteList .item", has_text="Kreisel Eschenbach").locator(".tag").inner_text() == "S T")
    d.click('#filters [data-f="tief"]')
    check("Sparten: Filter Tiefbau findet auch die Baustelle, bei der Tiefbau nur dabei ist", sorted(d.locator("#siteList .item").all_inner_texts()) == sorted(["T\nKanal Bahnhofstr.", "S T\nKreisel Eschenbach"]) or (d.locator("#siteList .item").count() == 2 and d.locator("#siteList .item", has_text="Kreisel Eschenbach").count() == 1), str(d.locator("#siteList .item").all_inner_texts()))
    d.click('#filters [data-f="all"]')
    d.click("#failBtn")
    check("Demo: Stoerung -> Banner", d.locator("#banner.show").count() == 1)
    check("Demo: Stoerung wird einmal gezaehlt", d.evaluate("incidents") == 1, str(d.evaluate("incidents")))
    check("Demo: kein Ton-Knopf und kein Audio", d.locator("#soundBtn").count() == 0 and d.evaluate("window.__audio") == 0)
    d.click("#addSiteBtn")
    d.fill("#f-name", "Testbaustelle"); d.select_option("#f-sparte", "garten")
    d.fill("#f-lat", "47.24"); d.fill("#f-lng", "8.83")
    d.click("text=Baustelle speichern")
    check("Demo: neue Baustelle in Liste", d.locator("#siteList .item", has_text="Testbaustelle").count() == 1)
    check("Demo: Detail zeigt neue Baustelle", "Testbaustelle" in d.inner_text("#detail"))
    d.click("#addMachineBtn")
    d.fill("#m-name", "Testbagger"); d.fill("#m-typ", "Bagger")
    d.click("text=Maschine speichern")
    check("Demo: Maschine auf der Baustelle", "Testbagger" in d.inner_text("#detail"))
    d.click("#addSiteBtn"); d.click("text=Baustelle speichern")
    check("Demo: leeres Formular wird abgelehnt", "Bitte einen Namen" in d.inner_text("#modal"))
    d.click("#modal >> text=Schliessen")

    # Baustelle aus Offerte (Admin): Vorschlag, pruefen, speichern
    od = new_page(b, False); od.goto(URL + "?modus=3d"); od.wait_for_timeout(600)
    pr = od.evaluate("t => parseOffer(t)", OFFERTE)
    check("Offerte: Name, Sparte und Adresse werden erkannt", pr["name"] == "Werkleitungen und Belag Bahnhofstrasse" and pr["sparte"] == "tief" and pr["addrs"][0] == "Bahnhofstrasse 12, 8645 Jona", str(pr))
    check("Offerte: Bedarfszeilen ohne Preise, Summen und Positionsnummern", pr["needs"] == ["Aushub Graben, Material seitlich lagern 120 m\u00b3", "Kanalrohr PP DN 200 liefern und verlegen 85 m", "Kies 0/32 ca. 20 m\u00b3", "Deckbelag AC 11 12 t"], str(pr["needs"]))
    check("Offerte: beschriftete Baustellenadresse steht zuerst, Absender und Kunde nur als weitere Wahl", len(pr["addrs"]) == 3 and "Industriestrasse" in pr["addrs"][1] and "Geheimweg" in pr["addrs"][2], str(pr["addrs"]))
    ge = od.evaluate("t => parseOffer(t)", "Neue Bepflanzung mit Hecke und Rasen, Humus 15 m\u00b3; Mulch 8 m\u00b3")
    check("Offerte: Beschreibung fuer Gartenbau wird als Garten erkannt, mehrere Mengen werden getrennt", ge["sparte"] == "garten" and ge["needs"] == ["Neue Bepflanzung mit Hecke und Rasen, Humus 15 m\u00b3", "Mulch 8 m\u00b3"], str(ge))
    check("Offerte: unklare Sparte bleibt leer (kein Raten)", od.evaluate("t => parseOffer(t).sparte", "Bauleitung und Besprechung") is None and od.evaluate("t => parseOffer(t).sparte", "Asphalt Rasen") is None)
    check("Offerte: leerer Text gibt nichts", od.evaluate("parseOffer('')") == {"name": "", "nameSure": False, "sparte": None, "addrs": [], "needs": []})
    check("Offerte: riesiger Text bleibt schnell (20000 Zeichen)", od.evaluate("(()=>{const t0=performance.now(); parseOffer('Kies 20 m\u00b3 '.repeat(5000)); return performance.now()-t0})()") < 500)

    od.click("#addSiteBtn")
    check("Offerte: Feld ist fuer den Admin da und zunaechst zugeklappt", od.locator("#offerBox").count() == 1 and not od.locator("#f-offer").is_visible())
    od.click("#offerBox summary"); od.fill("#f-offer", OFFERTE)
    od.click("#offerGo"); od.wait_for_timeout(500)
    check("Offerte: Vorschlag fuellt Name, Sparte und Ort", od.input_value("#f-name") == "Werkleitungen und Belag Bahnhofstrasse" and od.input_value("#f-sparte") == "tief" and od.input_value("#f-lat") == "47.22710" and od.input_value("#f-lng") == "8.84040")
    check("Offerte: Meldung nennt, was erkannt wurde, und bittet um Pruefung", "Bitte alles prüfen" in od.inner_text("#offerMsg") and "4 Bedarfszeilen" in od.inner_text("#offerMsg"), od.inner_text("#offerMsg"))
    check("Offerte: 4 Bedarfszeilen mit Haekchen, andere Adresse als Knopf", od.locator("#offerNeeds input[type=checkbox]:checked").count() == 4 and od.locator("#modal .results button", has_text="Industriestrasse").count() == 1)
    check("Offerte: ohne Speichern ist noch nichts angelegt", not any(x["name"].startswith("Werkleitungen") for x in od.evaluate("sites")))
    od.locator("#offerNeeds .offneed input[type=checkbox]").nth(3).uncheck()
    od.locator("#offerNeeds .offneed input[type=text]").nth(2).fill("Kies 0/32 · 25 m\u00b3 bis Mittwoch")
    od.click("text=Baustelle speichern"); od.wait_for_timeout(300)
    ns = od.evaluate("(()=>{const s=sites.find(x=>x.name.startsWith('Werkleitungen')); return s ? needs.filter(n=>n.site===s.id).map(n=>n.text) : null})()")
    check("Offerte: Baustelle angelegt, nur gewaehlte und geaenderte Zeilen sind als Bedarf gespeichert", ns is not None and sorted(ns) == sorted(["Aushub Graben, Material seitlich lagern 120 m\u00b3", "Kanalrohr PP DN 200 liefern und verlegen 85 m", "Kies 0/32 · 25 m\u00b3 bis Mittwoch"]), str(ns))
    check("Offerte: Bedarf steht in der Detailansicht der neuen Baustelle", od.locator("#detail .need").count() == 3 and "Bedarf aus Offerte: 3 Zeilen" in od.inner_text("#log"), str(od.locator("#detail .need").count()))
    check("Offerte: Preise, Kundendaten und Rohtext stehen nirgends", not any(w in od.evaluate("JSON.stringify([sites, needs])") for w in ["5'400", "38.00", "Geheimweg", "Hans Beispiel", "Zahlbar", "Total", "info@muster"]))
    check("Offerte: Fremdtext wird nur als Text gezeigt (kein Skript, kein Bild)", od.evaluate("window.__xss") is None and od.locator("#modal img, #detail img").count() == 0)

    # Baustellen-Szene (SVG)
    check("Szene: jeder Marker hat eine Szene", d.locator("#sites .site .scene").count() == d.locator("#sites .site").count())
    kanal = d.locator("#sites .site", has_text="Kanal Bahnhofstr.")
    check("Szene: Kanal Bahnhofstr. zeigt 3 Maschinen", kanal.locator(".mach").count() == 3, str(kanal.locator(".mach").count()))
    check("Szene: Werkhof zeigt seine Maschinen gedimmt", d.locator("#sites .site.depot .mach.off").count() == 3)
    check("Szene: Stoerung -> eine Maschine blinkt rot", d.locator("#sites .site .mach.broken").count() >= 1 and d.locator("#sites .site .mach.broken").count() == d.locator("#sites .site .mach.broken .stc.broken").count())
    d.evaluate("""(()=>{
      for(let i=0;i<7;i++) machines.push({id:'x'+i,name:'Extra '+i,typ:'Dumper',sparte:'garten',site:'s1',status:'running',reason:''});
      machines.push({id:'xw',name:'Wartend',typ:'Mäher',sparte:'garten',site:'s1',status:'waiting',reason:'Material fehlt'});
      render();
    })()""")
    birke = d.locator("#sites .site", has_text="Birkenweg")
    check("Szene: mehr als 5 Maschinen -> 4 gezeichnet plus Zaehler", birke.locator(".mach").count() == 4 and "+" in birke.locator(".scene text").text_content(), birke.locator(".scene text").text_content())
    check("Szene: wartende Maschine bleibt sichtbar (Schlechteste zuerst)", birke.locator(".mach.waiting").count() >= 1)
    check("Szene: Zaehler zeigt echte Restzahl", birke.locator(".scene text").text_content() == "+" + str(d.evaluate("machines.filter(m=>m.site==='s1').length - 4")))
    d.evaluate("""(()=>{ machines.filter(m=>m.site==='s1').forEach(m=>{ m.site=null; m.status='off'; }); render(); })()""")
    check("Szene: ohne Maschinen keine Silhouetten", d.locator("#sites .site", has_text="Birkenweg").locator(".mach").count() == 0)
    # Bedarf (Demo)
    d.click("#siteList .item >> text=Kanal Bahnhofstr.")
    badge = lambda: d.locator("#sites .site", has_text="Kanal Bahnhofstr.").locator(".badge").inner_text()
    check("Bedarf: Kanal Bahnhofstr. zeigt 2 offene Eintraege aus der Demo", d.locator("#detail .need").count() == 2, str(d.locator("#detail .need").count()))
    check("Bedarf: Zaehler am Marker", badge() == "2", badge())
    check("Bedarf: Uebersicht zeigt alle 4 offenen", d.locator("#needsAll .item").count() == 4)
    check("Bedarf: Marker mit Bedarf hat die Tafel in der Szene, ohne Bedarf nicht",
          d.locator("#sites .site", has_text="Kanal Bahnhofstr.").locator('.scene rect[fill="#e6edf3"]').count() == 1
          and d.locator("#sites .site", has_text="Birkenweg").locator('.scene rect[fill="#e6edf3"]').count() == 0)
    d.fill("#needInput", "<b>5 Paletten</b> Pflaster"); d.click("#needAddBtn")
    check("Bedarf: neuer Eintrag erscheint, Text wird nicht als HTML gelesen", "<b>5 Paletten</b> Pflaster" in d.inner_text("#detail") and d.locator("#detail .need b").count() == 0)
    check("Bedarf: Zaehler steigt auf 3 und Feld ist wieder leer", badge() == "3" and d.input_value("#needInput") == "")
    d.fill("#needInput", "   "); d.click("#needAddBtn")
    check("Bedarf: leerer Eintrag wird ignoriert", d.locator("#detail .need").count() == 3)
    d.fill("#needInput", "Sand 3 Tonnen"); d.press("#needInput", "Enter")
    check("Bedarf: Enter speichert", d.locator("#detail .need", has_text="Sand 3 Tonnen").count() == 1)
    d.locator("#detail .need", has_text="Sand 3 Tonnen").locator("button", has_text="Erledigt").click()
    check("Bedarf: abhaken -> nicht mehr offen, Zaehler 3", badge() == "3" and d.locator("#detail .need.done").count() == 1 and d.locator("#needsAll .item", has_text="Sand 3 Tonnen").count() == 0)
    d.locator("#detail .need.done button", has_text="Wieder offen").click()
    check("Bedarf: Wieder offen", d.locator("#detail .need.done").count() == 0 and badge() == "4")
    d.click('#filters [data-f="garten"]')
    check("Bedarf: Sparten-Filter wirkt auf die Uebersicht (nur Gartenbau: 1)", d.locator("#needsAll .item").count() == 1)
    d.click('#filters [data-f="all"]')
    d.locator("#detail .need", has_text="Sand 3 Tonnen").locator("button", has_text="Löschen").click()
    d.locator("#detail .need", has_text="Sand 3 Tonnen").locator("button", has_text="Sicher").click()
    check("Bedarf: Loeschen mit zweitem Tipp", d.locator("#detail .need", has_text="Sand 3 Tonnen").count() == 0)
    # Material fehlt (Demo): Katalog, eigener Eintrag, Absender "Demo"
    d.click("#siteList .item >> text=Kanal Bahnhofstr.")
    d.locator('#detail .mrow', has_text="Minibagger 1").locator('button:has-text("Material fehlt")').click(); d.wait_for_timeout(100)
    check("Demo Material: Fenster mit Titel und Suchfeld", "Minibagger 1" in d.inner_text("#modal h2") and d.locator("#matSearch").count() == 1)
    d.fill("#matSearch", "moertel"); d.wait_for_timeout(100)
    check("Demo Material: Suche ohne Umlaute findet Moertel-Materialien", d.locator("#matList .matrow button", has_text="Fertigmörtel").count() == 1 and d.locator("#matList .matrow button", has_text="Mörtelsand 0/2").count() == 1)
    d.fill("#matSearch", "rohr"); d.wait_for_timeout(100)
    check("Demo Material: Suche findet auch ueber die Kategorie (Rohre)", d.locator("#matList .matrow", has_text="KG-Rohr DN 200").count() == 1 and d.locator("#matList .matrow", has_text="Rohre, Schächte, Leitungen").count() >= 1)
    d.fill("#matSearch", "fertigmoertel"); d.press("#matSearch", "Enter")
    check("Demo Material: Enter waehlt den ersten Treffer, meldet noch nicht", "Fertigmörtel" in d.inner_text(".matchosen") and d.locator("#modal").count() == 1)
    d.press("#matSearch", "Enter"); d.wait_for_timeout(200)
    mm = d.evaluate("machines.find(m => m.id === 2)")
    check("Demo Material: zweites Enter meldet, Grund mit Material, Absender Demo", mm["status"] == "waiting" and mm["reason"] == "Material fehlt: Fertigmörtel" and mm["by"] == "Demo" and d.locator("#modal").count() == 0, str(mm))
    check("Demo Material: Zeile zeigt 'gemeldet von Demo', Baustelle wird gelb", "gemeldet von Demo" in d.inner_text("#detail") and d.locator("#sites .site.waiting", has_text="Kanal Bahnhofstr.").count() + d.locator("#sites .site.broken", has_text="Kanal Bahnhofstr.").count() >= 1)
    d.locator('#detail .mrow', has_text="Dumper 1").locator('button:has-text("Material fehlt")').click(); d.wait_for_timeout(100)
    d.fill("#matSearch", "Sonderfarbe Zeta"); d.wait_for_timeout(100)
    d.click("#modal .matnew button"); d.fill("#matNote", "2 Kessel"); d.click("#matGo"); d.wait_for_timeout(200)
    check("Demo Material: eigenes Material wird gemeldet und ist danach in der Auswahl", d.evaluate("machines.find(m => m.id === 3).reason") == "Material fehlt: Sonderfarbe Zeta · 2 Kessel" and d.evaluate("customMats.map(c => c.name)") == ["Sonderfarbe Zeta"], d.evaluate("machines.find(m => m.id === 3).reason"))
    d.locator('#detail .mrow', has_text="Bagger 1").locator('button:has-text("Material fehlt")').click(); d.wait_for_timeout(100)
    check("Demo Material: ohne Suche stehen die eigenen Eintraege zuerst", d.locator("#matList .matrow", has_text="Sonderfarbe Zeta").count() == 1 and "Zuletzt von Mitarbeitern" in d.inner_text("#matList"))
    d.click("#modal >> text=Schliessen")
    d.locator('#detail .mrow', has_text="Minibagger 1").locator('button:has-text("Nachgeliefert")').click(); d.wait_for_timeout(200)
    check("Demo Material: Nachgeliefert gibt nur die Maschine mit demselben Material frei", d.evaluate("machines.find(m => m.id === 2).status") == "running" and d.evaluate("machines.find(m => m.id === 3).status") == "waiting")
    d.locator('#detail .mrow', has_text="Dumper 1").locator('button:has-text("Nachgeliefert")').click(); d.wait_for_timeout(200)
    check("Demo Material: danach laufen beide", d.evaluate("machines.find(m => m.id === 3).status") == "running" and "gemeldet von" not in d.inner_text("#detail"))
    d.screenshot(path="/tmp/" + os.path.basename(DIR + "/app_demo.png"), full_page=False)
    # Mehrere Sparten beim Anlegen und spaeter aendern
    d.click("#addSiteBtn"); d.fill("#f-name", "Mischbaustelle"); d.select_option("#f-sparte", "garten")
    check("Sparten: Hauptsparte steht nicht nochmals bei 'Auch dabei'", not d.locator("#f-sp-garten").is_visible() and d.locator("#f-sp-strasse").is_visible() and d.locator("#f-sp-tief").is_visible())
    d.click("#f-sp-strasse"); d.select_option("#f-sparte", "strasse")
    check("Sparten: neue Hauptsparte wird bei 'Auch dabei' ausgeblendet und abgewaehlt", not d.locator("#f-sp-strasse").is_visible() and not d.locator("#f-sp-strasse").is_checked())
    d.click("#f-sp-garten")
    d.fill("#f-lat", "47.25"); d.fill("#f-lng", "8.86"); d.click("text=Baustelle speichern"); d.wait_for_timeout(100)
    mix = d.evaluate("(()=>{ const s = sites.find(x => x.name === 'Mischbaustelle'); return { sparte:s.sparte, extra:s.extra }; })()")
    check("Sparten: neue Baustelle mit Hauptsparte und weiterer Sparte", mix == {"sparte": "strasse", "extra": ["garten"]}, str(mix))
    check("Sparten: Detail nennt beide Sparten", "Strassenbau + Gartenbau" in d.inner_text("#detail"))
    d.click("#spartenBtn"); d.click("#f-sp-tief"); d.click("#spSave"); d.wait_for_timeout(100)
    check("Sparten: aendern fuegt Tiefbau dazu, Liste zeigt S G T", d.locator("#siteList .item", has_text="Mischbaustelle").locator(".tag").inner_text() == "S G T" and "Sparten geändert: Mischbaustelle" in d.inner_text("#log"))
    d.click("#spartenBtn")
    check("Sparten: Kaestchen nicht in einem anderen Label verschachtelt (Antippen trifft das richtige)", d.evaluate("document.querySelectorAll('#modal label label').length") == 0)
    d.click("#modal >> text=Schliessen")
    # ---- Tabellen: alle Baustellen und alle Maschinen
    d.evaluate("sites.push({ id:'xss', name:'<img src=x onerror=window.__xss2=1>', sparte:'garten', extra:[], lat:47.24, lng:8.84, x:50, y:50 }); render();")
    d.click("#tablesBtn"); d.wait_for_timeout(150)
    ns, nm = d.evaluate("sites.filter(showSite).length"), d.evaluate("machines.filter(m => showSparte(m.sparte)).length")
    check("Tabellen: Reiter zeigen die Anzahl", d.inner_text("#tabSites") == "Baustellen (%d)" % ns and d.inner_text("#tabMachines") == "Maschinen (%d)" % nm, d.inner_text("#tabSites") + " / " + d.inner_text("#tabMachines"))
    check("Tabellen: jede Baustelle eine Zeile", d.locator("#tblSites tbody tr").count() == ns)
    check("Tabellen: Benutzertext nur als Text (kein HTML)", d.evaluate("window.__xss2") is None and d.locator("#tblSites td", has_text="<img src=x").count() == 1)
    first = d.evaluate("(()=>{ const r = sites.filter(showSite).map(siteStatus).sort((a,b)=>RANK[a]-RANK[b]); return r[0]; })()")
    check("Tabellen: schlechtester Status steht zuoberst", d.get_attribute("#tblSites tbody tr:first-child", "class") == first, first)
    check("Tabellen: Status als Text, nicht nur Farbe", all(x.strip() in ("Defekt", "Wartet", "Läuft", "Keine Maschine aktiv") for x in d.locator("#tblSites tbody tr td:first-child").all_inner_texts()))
    check("Tabellen: keine Prozentzahl", "%" not in d.inner_text("#tblWrap"))
    d.click("#tblSites th >> text=Baustelle"); d.wait_for_timeout(50)
    names = d.locator("#tblSites tbody tr td:nth-child(3)").all_inner_texts()
    check("Tabellen: Klick auf Spaltenkopf sortiert nach Name", names == d.evaluate("a => a.slice().sort((x, y) => x.localeCompare(y, 'de'))", names), str(names))
    d.click("#tblSites th >> text=Baustelle"); d.wait_for_timeout(50)
    names2 = d.locator("#tblSites tbody tr td:nth-child(3)").all_inner_texts()
    check("Tabellen: nochmals Klick sortiert umgekehrt", names2 == list(reversed(names)), str(names2))
    d.fill("#tblSearch", "kanal"); d.wait_for_timeout(50)
    check("Tabellen: Suche findet die Baustelle", d.locator("#tblSites tbody tr").count() == 1 and "Kanal Bahnhofstr." in d.inner_text("#tblSites"))
    d.fill("#tblSearch", "dumper 1"); d.wait_for_timeout(50)
    check("Tabellen: Suche findet auch ueber Maschinennamen", d.locator("#tblSites tbody tr").count() == 1 and "Kanal Bahnhofstr." in d.inner_text("#tblSites"))
    d.fill("#tblSearch", ""); d.click("#tabMachines"); d.wait_for_timeout(50)
    check("Tabellen: jede Maschine eine Zeile", d.locator("#tblMachines tbody tr").count() == nm)
    check("Tabellen: Maschinen im Werkhof stehen mit 'Werkhof'", d.locator('#tblMachines tbody tr:has(td:nth-child(2) strong:text-is("Bagger 2")) td:nth-child(5)').inner_text() == "Werkhof")
    check("Tabellen: Maschinen-Status als Text", all(x.strip() in ("Defekt", "Wartet", "Läuft", "Werkhof") for x in d.locator("#tblMachines tbody tr td:first-child").all_inner_texts()))
    d.evaluate("(()=>{ const m = machines.find(x => x.name === 'Walze 1'); setMachine(m, { status:'waiting', reason:'Diesel fehlt' }); })()"); d.wait_for_timeout(150)
    wrow = d.locator('#tblMachines tbody tr:has(td:nth-child(2) strong:text-is("Walze 1"))')
    check("Tabellen: aendert sich live (Walze wartet, Grund und Absender)", wrow.locator("td:first-child").inner_text().strip() == "Wartet" and wrow.locator("td:nth-child(6)").inner_text() == "Diesel fehlt" and "Demo" in wrow.locator("td:nth-child(7)").inner_text())
    d.click('#filters [data-f="tief"]') if False else d.evaluate("filter.clear(); filter.add('tief'); render();")
    d.wait_for_timeout(50)
    check("Tabellen: Sparten-Filter gilt auch hier", d.locator("#tblMachines tbody tr").count() == d.evaluate("machines.filter(m => m.sparte === 'tief').length") and "Sparten-Filter: Tiefbau" in d.inner_text("#tblNote"))
    d.evaluate("filter.clear(); render();"); d.wait_for_timeout(50)
    d.locator('#tblMachines tbody tr:has(td:nth-child(2) strong:text-is("Walze 1"))').click(); d.wait_for_timeout(100)
    check("Tabellen: Zeile antippen schliesst und oeffnet die Baustelle der Maschine", d.locator("#modal").count() == 0 and d.locator("#detail strong").first.inner_text() == "Umfahrung Nord")
    check("Tabellen: nach dem Schliessen laeuft nichts mehr mit", d.evaluate("tablesRefresh") is None)
    check("Tabellen: im Modus Leicht wird die Maschine in der Baustelle hervorgehoben", d.locator("#detail .mrow.hl").count() == 1 and "Walze 1" in d.locator("#detail .mrow.hl").inner_text())
    d.evaluate("sites = sites.filter(s => s.id !== 'xss'); render();")
    # Die Vorfuehrung meldet selbst: Absender ist "Simulation", nie eine echte Person, und es ist ein Material aus dem Katalog
    sim = new_page(b, False); sim.goto(URL + "?modus=leicht"); sim.wait_for_timeout(500)
    sim.evaluate("Math.random = () => 0.004; tick(); Math.random = () => 0.5;")
    ws = sim.evaluate("machines.filter(m => m.status === 'waiting')")
    check("Demo: die Simulation meldet Material mit Katalog-Namen und Absender 'Simulation'", len(ws) >= 5 and all(m["by"] == "Simulation" and m["reason"].startswith("Material fehlt: ") and len(m["reason"]) > 17 for m in ws), str(ws[:1]))

    # ============================================================ LIVE
    print("=== LIVE-MODUS (Ersatz-Datenbank) ===")
    pg = new_page(b, True)
    pg.goto(URL + "?modus=3d"); pg.wait_for_timeout(800)
    check("Live: Login-Fenster sichtbar", pg.locator("#auth").is_visible())
    check("Live: keine Demo-Daten", len(pg.evaluate("__mapSites()")) <= 1 and pg.locator("#siteList .item").count() == 0)
    check("Live: kein Demo-Hinweis", not pg.locator("#demoNote").is_visible())

    # Registrierung: erste Person wird Admin
    pg.click("#authToggle")
    pg.fill("#aName", "Chef"); pg.fill("#aMail", "chef@firma.test"); pg.fill("#aPass", "kurz")
    pg.click("#authGo")
    check("Live: kurzes Passwort wird abgelehnt", "mindestens 8" in pg.inner_text("#authMsg"))
    pg.fill("#aPass", "langes-passwort")
    pg.click("#authGo"); pg.wait_for_timeout(600)
    check("Live: nach Registrierung eingeloggt", not pg.locator("#auth").is_visible() and not pg.locator("#pending").is_visible())
    check("Live: erste Person ist Admin (Benutzer-Knopf)", pg.locator("#usersBtn").is_visible())
    check("Live: Verbindung 'live' angezeigt", "live" in pg.inner_text("#conn"))
    check("Live: Leer-Hinweis", "Noch keine Baustellen" in pg.inner_text("#detail"))

    # Baustelle ueber Adresssuche
    pg.click("#addSiteBtn")
    pg.fill("#f-name", "Kanal Jona"); pg.select_option("#f-sparte", "tief"); pg.click("#f-sp-strasse")
    pg.fill("#f-addr", "Bahnhofstrasse Jona"); pg.click("#modal >> text=Suchen"); pg.wait_for_timeout(300)
    check("Live: Adresssuche zeigt Treffer ohne HTML-Tags", pg.locator("#modal .results button").count() == 1 and "<b>" not in pg.inner_text("#modal .results"))
    pg.click("#modal .results button")
    check("Live: Treffer setzt Koordinaten", pg.input_value("#f-lat") == "47.22710" and pg.input_value("#f-lng") == "8.84040")
    pg.click("text=Baustelle speichern"); pg.wait_for_timeout(300)
    check("Live: Baustelle in Datenbank", len(pg.evaluate("window.__db.sites")) == 1)
    check("Live: Baustelle in Liste", pg.locator("#siteList .item", has_text="Kanal Jona").count() == 1)
    check("Live: weitere Sparte wird gespeichert", pg.evaluate("window.__db.sites[0].weitere_sparten") == ["strasse"] and pg.locator("#siteList .item", has_text="Kanal Jona").locator(".tag").inner_text() == "T S")
    pg.click("#spartenBtn"); pg.click("#f-sp-strasse"); pg.click("#spSave"); pg.wait_for_timeout(300)
    check("Live: Sparten aendern schreibt in die Datenbank", pg.evaluate("window.__db.sites[0].weitere_sparten") == [] and pg.locator("#siteList .item", has_text="Kanal Jona").locator(".tag").inner_text() == "T")
    pg.evaluate("((id)=>{const r=window.__db.sites.find(x=>x.id===id); const old=Object.assign({},r); r.weitere_sparten=['garten']; window.__db.emit('sites','UPDATE',r,old);})(window.__db.sites[0].id)"); pg.wait_for_timeout(300)
    check("Live: Sparten von einem anderen Handy erscheinen per Echtzeit", pg.locator("#siteList .item", has_text="Kanal Jona").locator(".tag").inner_text() == "T G")
    pg.click("#drawBtn"); pg.fill("#drawLabel", "Hauptleitung"); pg.click("#dk-wasser")
    pg.evaluate("__mapClick(47.2271, 8.8404)"); pg.evaluate("__mapClick(47.2275, 8.8410)"); pg.click("#drawDone"); pg.wait_for_timeout(300)
    dr = pg.evaluate("window.__db.drawings")
    check("Live: Zeichnung in der Datenbank (Art, Geometrie, Bezeichnung, Name von der Datenbank)", len(dr) == 1 and dr[0]["kind"] == "wasser" and dr[0]["geom"]["type"] == "LineString" and dr[0]["label"] == "Hauptleitung" and dr[0]["author"] == "Chef", str(dr))
    pg.evaluate("((sid)=>{const r={id:'rd1',site_id:sid,kind:'baum',geom:{type:'Point',coordinates:[8.8405,47.2272]},label:'Linde',author:'Fremd',created_by:'other',created_at:new Date().toISOString()};window.__db.drawings.push(r);window.__db.emit('drawings','INSERT',r);})(window.__db.drawings[0].site_id)"); pg.wait_for_timeout(300)
    check("Live: Zeichnung von einem anderen Handy erscheint per Echtzeit", "Baum · Linde" in pg.inner_text("#detail") and "gezeichnet von Fremd" in pg.inner_text("#detail"))
    pg.evaluate("(()=>{const r=window.__db.drawings.find(x=>x.id==='rd1'); window.__db.drawings.splice(window.__db.drawings.indexOf(r),1); window.__db.emit('drawings','DELETE',null,{id:'rd1'});})()"); pg.wait_for_timeout(300)
    check("Live: geloeschte Zeichnung verschwindet per Echtzeit", "Baum · Linde" not in pg.inner_text("#detail"))
    wr = pg.locator("#detail .drow", has_text="Wasserleitung · Hauptleitung")
    wr.locator("button", has_text="Bearbeiten").click(); pg.select_option("#edZustand", "neu"); pg.fill("#edNotiz", "  PE  160 "); pg.click("#edSave"); pg.wait_for_timeout(300)
    row = pg.evaluate("window.__db.drawings[0]")
    check("Live: Zeichnung bearbeiten schreibt Zustand und Notiz in die Datenbank, Zeichner bleibt", row["zustand"] == "neu" and row["notiz"] == "PE 160" and row["author"] == "Chef" and "Wasserleitung · neu · Hauptleitung" in pg.inner_text("#detail") and "Notiz: PE 160" in pg.inner_text("#detail"), str(row))
    wr = pg.locator("#detail .drow", has_text="Wasserleitung · neu · Hauptleitung")
    wr.locator("button.danger").click(); wr.locator("button.danger").click(); pg.wait_for_timeout(300)
    check("Live: eigene Zeichnung loeschen entfernt sie in der Datenbank", pg.evaluate("window.__db.drawings.length") == 0)
    pg.click("#drawBtn"); pg.fill("#drawBreite", "7"); pg.click("#dk-strasse")
    pg.evaluate("__mapClick(47.2271, 8.8404)"); pg.evaluate("__mapClick(47.2275, 8.8410)"); pg.click("#drawDone"); pg.wait_for_timeout(300)
    srow = [r for r in pg.evaluate("window.__db.drawings") if r["kind"] == "strasse"]
    check("Live: Strasse mit Breite in der Datenbank", len(srow) == 1 and srow[0]["breite"] == 7, str(srow))
    pg.locator("#detail .drow", has_text="Strasse / Weg").locator("button", has_text="Bearbeiten").click(); pg.click("#qs-rechts-add"); pg.click("#edSave"); pg.wait_for_timeout(300)
    srow = [r for r in pg.evaluate("window.__db.drawings") if r["kind"] == "strasse"]
    check("Live: Querschnitt in der Datenbank", srow[0]["querschnitt"] == {"links": [], "rechts": [{"t": "trottoir", "b": 2}]} and "Trottoir 2 m" in pg.inner_text("#detail"), str(srow[0].get("querschnitt")))
    sr = pg.locator("#detail .drow", has_text="Strasse / Weg"); sr.locator("button.danger").click(); sr.locator("button.danger").click(); pg.wait_for_timeout(300)

    # Baustelle ueber Kartenklick
    pg.click("#addSiteBtn"); pg.fill("#f-name", "Park Nord")
    pg.click("text=Ort auf der Karte wählen")
    check("Live: Auswahl-Leiste sichtbar", pg.locator("#pickBar").is_visible() and not pg.locator("#modal").count())
    pg.evaluate("window.__mapClick(47.25, 8.85)"); pg.wait_for_timeout(200)
    check("Live: Kartenklick fuellt Formular, Name bleibt", pg.input_value("#f-lat") == "47.25000" and pg.input_value("#f-name") == "Park Nord")
    pg.click("text=Baustelle speichern"); pg.wait_for_timeout(300)
    check("Live: 2 Baustellen in Datenbank", len(pg.evaluate("window.__db.sites")) == 2)

    # Ungueltige Koordinaten
    pg.click("#addSiteBtn"); pg.fill("#f-name", "X"); pg.fill("#f-lat", "999"); pg.fill("#f-lng", "8")
    pg.click("text=Baustelle speichern")
    check("Live: ungueltiger Ort wird abgelehnt", "gültigen Ort" in pg.inner_text("#modal") and len(pg.evaluate("window.__db.sites")) == 2)
    pg.click("#modal >> text=Schliessen")

    # Maschine
    pg.click("#siteList .item >> nth=0")
    pg.click("#addMachineBtn"); pg.fill("#m-name", "Bagger A"); pg.fill("#m-typ", "Bagger")
    pg.click("text=Maschine speichern"); pg.wait_for_timeout(300)
    mach = pg.evaluate("window.__db.machines")
    check("Live: Maschine gespeichert, laeuft auf Baustelle", len(mach) == 1 and mach[0]["status"] == "running" and mach[0]["site_id"] is not None)

    # Stoerung melden
    b0 = pg.evaluate("incidents")
    pg.click("#detail >> text=Defekt"); pg.wait_for_timeout(300)
    check("Live: Stoerung in Datenbank", pg.evaluate("window.__db.machines[0].status") == "broken")
    check("Live: Banner", pg.locator("#banner.show").count() == 1)
    check("Live: Stoerung genau einmal gezaehlt (Echo aus Echtzeit zaehlt nicht doppelt)", pg.evaluate("incidents") - b0 == 1, str(pg.evaluate("incidents") - b0))
    check("Live: Protokoll in Datenbank mit Name", any("Bagger A ausgefallen" in a["text"] and "Chef" in a["text"] for a in pg.evaluate("window.__db.activity")))
    pg.click("#detail >> text=Repariert"); pg.wait_for_timeout(300)
    check("Live: Repariert", pg.evaluate("window.__db.machines[0].status") == "running")

    # Material fehlt: Auswahl aus dem Katalog, eigener Eintrag, Absender
    mfb = lambda: pg.locator('#detail .mrow button:has-text("Material fehlt")').first
    mfb().click(); pg.wait_for_timeout(200)
    check("Material: Tipp oeffnet die Auswahl, gemeldet wird noch nichts", pg.locator("#modal #matSearch").count() == 1 and pg.evaluate("window.__db.machines[0].status") == "running")
    check("Material: Titel nennt die Maschine, Katalog hat ueber 400 Eintraege", "Bagger A" in pg.inner_text("#modal h2") and int("".join(c for c in pg.inner_text("#modal label span").split("(")[1] if c.isdigit())) > 400, pg.inner_text("#modal label span"))
    pg.click("#matGo")
    check("Material: ohne Auswahl wird nicht gemeldet, Hinweis erscheint", "aus der Liste" in pg.inner_text("#modal .msg") and pg.evaluate("window.__db.machines[0].status") == "running")
    pg.fill("#matSearch", "kies 0/32"); pg.wait_for_timeout(100)
    check("Material: Suche findet Kies 0/32", pg.locator("#matList .matrow button", has_text="Kies 0/32").count() >= 1)
    pg.locator("#matList .matrow button", has_text="Kies 0/32").first.click()
    check("Material: Auswahl wird angezeigt", "Kies 0/32" in pg.inner_text(".matchosen"))
    pg.fill("#matNote", "ca. 20 m³ bis Mittwoch"); pg.click("#matGo"); pg.wait_for_timeout(300)
    m0 = pg.evaluate("window.__db.machines[0]")
    check("Material: Meldung in Datenbank mit Material und Hinweis", m0["status"] == "waiting" and m0["reason"] == "Material fehlt: Kies 0/32 · ca. 20 m³ bis Mittwoch", m0["reason"])
    check("Material: Absender steht in der Datenbank (Chef)", m0["reported_name"] == "Chef" and m0["reported_at"])
    check("Material: Fenster ist zu", pg.locator("#modal").count() == 0)
    check("Material: Maschine zeigt wer es gemeldet hat", "Material fehlt: Kies 0/32" in pg.inner_text("#detail .mrow") and "gemeldet von Chef" in pg.inner_text("#detail .mrow"), pg.inner_text("#detail .mrow"))
    check("Material: Problemliste zeigt Material und Absender", "Kies 0/32" in pg.inner_text("#problems") and "gemeldet von Chef" in pg.inner_text("#problems"), pg.inner_text("#problems"))
    check("Material: Protokoll nennt das Material", any("Kies 0/32" in a["text"] for a in pg.evaluate("window.__db.activity")))
    pg.click("#detail .mrow >> text=Nachgeliefert"); pg.wait_for_timeout(300)
    check("Live: Nachgeliefert -> laeuft wieder, Absender weg", pg.evaluate("window.__db.machines[0].status") == "running" and pg.evaluate("window.__db.machines[0].reason") == "" and pg.evaluate("window.__db.machines[0].reported_name") == "" and "gemeldet von" not in pg.inner_text("#detail"))

    check("Live: keine Prozent-Anzeige fuer Material oder Diesel", "%" not in pg.inner_text("#detail") and pg.locator("#levelInput").count() == 0)
    pg.click("#detail .mrow >> text=Diesel fehlt"); pg.wait_for_timeout(300)
    check("Live: Diesel fehlt wartet, Absender steht dabei", pg.evaluate("window.__db.machines[0].status") == "waiting" and pg.evaluate("window.__db.machines[0].reason") == "Diesel fehlt" and pg.evaluate("window.__db.machines[0].reported_name") == "Chef" and "gemeldet von Chef" in pg.inner_text("#detail .mrow"))
    pg.click("#detail .mrow >> text=Getankt"); pg.wait_for_timeout(300)
    check("Live: Getankt -> laeuft wieder", pg.evaluate("window.__db.machines[0].status") == "running")

    # Eigenes Material eintippen (jede freigegebene Person darf), steht danach allen zur Verfuegung
    mfb().click(); pg.wait_for_timeout(100)
    pg.fill("#matSearch", "Zierkies Rosa 16/32"); pg.wait_for_timeout(100)
    check("Material: unbekannter Name bietet 'neu hinzufuegen' an", pg.locator("#modal .matnew button").count() == 1 and "neu hinzufügen" in pg.inner_text("#modal .matnew"))
    pg.press("#matSearch", "Enter")
    check("Material: Enter legt kein neues Material aus Versehen an", pg.locator(".matchosen").inner_text() == "" and pg.locator("#modal").count() == 1 and len(pg.evaluate("window.__db.materials")) == 0)
    pg.click("#matGo")
    check("Material: getippter Name ohne Tipp auf 'neu hinzufuegen' wird nicht gemeldet", pg.locator("#modal").count() == 1 and pg.evaluate("window.__db.machines[0].status") == "running")
    pg.click("#modal .matnew button"); pg.click("#matGo"); pg.wait_for_timeout(400)
    mat = pg.evaluate("window.__db.materials")
    check("Material: eigener Eintrag in der Datenbank mit Name der Person", len(mat) == 1 and mat[0]["name"] == "Zierkies Rosa 16/32" and mat[0]["author"] == "Chef", str(mat))
    check("Material: Meldung nennt das eigene Material", pg.evaluate("window.__db.machines[0].reason") == "Material fehlt: Zierkies Rosa 16/32")
    pg.click("#detail .mrow >> text=Nachgeliefert"); pg.wait_for_timeout(300)
    mfb().click(); pg.wait_for_timeout(100)
    check("Material: eigener Eintrag steht danach im Katalog und als Kategorie Eigene Eintraege", pg.locator("#matCat option", has_text="Eigene Einträge").count() == 1 and pg.locator("#matList .matrow", has_text="Zierkies Rosa 16/32").count() == 1)
    pg.fill("#matSearch", "ZIERKIES ROSA 16/32"); pg.wait_for_timeout(100)
    check("Material: Gross/Klein egal, schon vorhanden -> nichts Neues", pg.locator("#modal .matnew").count() == 0 and pg.locator("#matList .matrow", has_text="Zierkies Rosa 16/32").count() == 1)
    pg.fill("#matSearch", "moertel"); pg.wait_for_timeout(100)
    check("Material: Suche ohne Umlaute findet Moertel", pg.locator("#matList .matrow button", has_text="Fertigmörtel").count() >= 1)
    pg.fill("#matSearch", "kies"); pg.wait_for_timeout(100)
    check("Material: lange Trefferlisten sind begrenzt, mit ehrlichem Hinweis", pg.locator("#matList .matrow").count() <= 42 and "weitere" in pg.inner_text("#matList"), str(pg.locator("#matList .matrow").count()))
    pg.fill("#matSearch", ""); pg.select_option("#matCat", label="Folien, Vliese, Abdichtung")
    check("Material: Kategorie filtert", pg.locator("#matList .matrow").count() == 20 and pg.locator("#matList .matrow", has_text="Geotextil 200").count() == 1, str(pg.locator("#matList .matrow").count()))
    pg.select_option("#matCat", label="Alle Kategorien")
    pg.fill("#matSearch", "<b>x</b> Pulver"); pg.wait_for_timeout(100)
    pg.click("#modal .matnew button"); pg.click("#matGo"); pg.wait_for_timeout(400)
    check("Material: Eingabe wird nur als Text angezeigt, nie als HTML", "<b>x</b> Pulver" in pg.inner_text("#detail .mrow") and pg.locator("#detail .mrow b").count() == 0 and pg.locator("#problems b").count() == 0)
    pg.click("#detail .mrow >> text=Nachgeliefert"); pg.wait_for_timeout(300)
    mfb().click(); pg.wait_for_timeout(100)
    pg.fill("#matSearch", "Zierkies Rosa 16/32"); pg.wait_for_timeout(100)
    check("Material: Schreiber/Admin sieht bei eigenen Eintraegen Loeschen", pg.locator("#matList .matrow", has_text="Zierkies Rosa").locator("button", has_text="Löschen").count() == 1)
    pg.fill("#matSearch", "kies 0/32"); pg.wait_for_timeout(100)
    check("Material: Katalogeintraege haben kein Loeschen", pg.locator("#matList .matrow", has_text="Kies 0/32").count() >= 1 and pg.locator("#matList .matrow", has_text="Kies 0/32").locator("button", has_text="Löschen").count() == 0)
    pg.fill("#matSearch", "Zierkies Rosa 16/32"); pg.wait_for_timeout(100)
    pg.locator("#matList .matrow", has_text="Zierkies Rosa").locator("button", has_text="Löschen").click()
    pg.locator("#matList .matrow", has_text="Zierkies Rosa").locator("button", has_text="Sicher").click(); pg.wait_for_timeout(300)
    check("Material: eigenen Eintrag loeschen (zweiter Tipp) entfernt ihn auch in der Datenbank", all(x["name"] != "Zierkies Rosa 16/32" for x in pg.evaluate("window.__db.materials")))
    # Ein anderes Handy ergaenzt ein Material, waehrend das Fenster offen ist
    pg.evaluate("(()=>{const r={id:'mx1',name:'Spezialkleber Delta',author:'Anna',created_by:'u-anna',created_at:new Date().toISOString()};window.__db.materials.push(r);window.__db.emit('materials','INSERT',r);})()")
    pg.fill("#matSearch", "delta"); pg.wait_for_timeout(200)
    check("Material: Eintrag von einem anderen Handy erscheint im offenen Fenster", pg.locator("#matList .matrow", has_text="Spezialkleber Delta").count() == 1 and "Anna" in pg.inner_text("#matList"))
    pg.click("#modal >> text=Schliessen")
    check("Material: Schliessen meldet nichts", pg.locator("#modal").count() == 0 and pg.evaluate("window.__db.machines[0].status") == "running")
    # Meldung von einem anderen Handy: der Absender kommt mit
    pg.evaluate("(()=>{const m=window.__db.machines[0];const old=Object.assign({},m);m.status='waiting';m.reason='Material fehlt: Humus (Oberboden)';m.reported_name='Anna';m.reported_at=new Date().toISOString();window.__db.emit('machines','UPDATE',m,old);})()")
    pg.wait_for_timeout(300)
    check("Material: fremde Meldung zeigt den Absender per Echtzeit", "gemeldet von Anna" in pg.inner_text("#detail .mrow") and "Anna" in pg.inner_text("#problems"))
    pg.evaluate("(()=>{const m=window.__db.machines[0];const old=Object.assign({},m);m.status='running';m.reason='';m.reported_name='';m.reported_at=null;window.__db.emit('machines','UPDATE',m,old);})()")
    pg.wait_for_timeout(200)

    # Zwei Maschinen warten auf dasselbe Material: ein Tipp auf Nachgeliefert gibt beide frei. Anderes Material wartet weiter.
    pg.click("#addMachineBtn"); pg.fill("#m-name", "Bagger B"); pg.fill("#m-typ", "Minibagger")
    pg.click("text=Maschine speichern"); pg.wait_for_timeout(300)
    def melden(nth, suche, wahl):
        pg.locator('#detail .mrow button:has-text("Material fehlt")').nth(nth).click(); pg.wait_for_timeout(100)
        pg.fill("#matSearch", suche); pg.wait_for_timeout(100)
        pg.locator("#matList .matrow button", has_text=wahl).first.click(); pg.click("#matGo"); pg.wait_for_timeout(300)
    melden(0, "kies 0/32", "Kies 0/32"); melden(0, "kies 0/32", "Kies 0/32")
    check("Live: zwei Maschinen warten auf Material", sum(1 for m in pg.evaluate("window.__db.machines") if m["status"] == "waiting") == 2)
    pg.click('#detail .mrow button:has-text("Nachgeliefert") >> nth=0'); pg.wait_for_timeout(400)
    check("Live: Nachgeliefert gibt alle Maschinen frei, die auf dasselbe Material warten", all(m["status"] == "running" for m in pg.evaluate("window.__db.machines")))
    melden(0, "kies 0/32", "Kies 0/32"); melden(0, "asphalt ac 8", "Asphalt AC 8 N")
    check("Live: zwei verschiedene Materialien -> beide wartend", sorted(m["reason"] for m in pg.evaluate("window.__db.machines")) == ["Material fehlt: Asphalt AC 8 N (Deckschicht)", "Material fehlt: Kies 0/32"], str([m["reason"] for m in pg.evaluate("window.__db.machines")]))
    pg.locator('#detail .mrow', has_text="Kies 0/32").locator('button:has-text("Nachgeliefert")').click(); pg.wait_for_timeout(400)
    st = {m["reason"] or "-": m["status"] for m in pg.evaluate("window.__db.machines")}
    check("Live: Kies geliefert -> die Maschine, die auf Asphalt wartet, wartet weiter (Status bleibt ehrlich)", st.get("Material fehlt: Asphalt AC 8 N (Deckschicht)") == "waiting" and st.get("-") == "running", str(st))
    pg.locator('#detail .mrow', has_text="Asphalt AC 8 N").locator('button:has-text("Nachgeliefert")').click(); pg.wait_for_timeout(400)
    check("Live: danach laufen alle wieder", all(m["status"] == "running" for m in pg.evaluate("window.__db.machines")))

    # Stoerung von einem anderen Handy (Echtzeit)
    b1 = pg.evaluate("incidents")
    pg.evaluate("(()=>{const m=window.__db.machines[0];const old=Object.assign({},m);m.status='broken';window.__db.emit('machines','UPDATE',m,old);})()")
    pg.wait_for_timeout(300)
    check("Live: fremde Stoerung zeigt Banner", pg.locator("#banner.show").count() == 1)
    check("Live: fremde Stoerung wird gezaehlt, ohne Ton", pg.evaluate("incidents") - b1 == 1 and pg.evaluate("window.__audio") == 0)
    pg.evaluate("(()=>{const m=window.__db.machines[0];const old=Object.assign({},m);m.status='running';window.__db.emit('machines','UPDATE',m,old);})()")
    # Neue Baustelle von einem anderen Handy erscheint
    pg.evaluate("(()=>{const r={id:'remote1',name:'Fremde Baustelle',sparte:'strasse',lat:47.3,lng:8.9};window.__db.sites.push(r);window.__db.emit('sites','INSERT',r);})()")
    pg.wait_for_timeout(300)
    check("Live: fremde Baustelle erscheint", pg.locator("#siteList .item", has_text="Fremde Baustelle").count() == 1)

    # Bedarf (Live)
    pg.click("#siteList .item >> text=Kanal Jona")
    jona = pg.evaluate("window.__db.sites.find(s=>s.name=='Kanal Jona').id")
    pg.fill("#needInput", "20 m³ Beton bis Mittwoch"); pg.press("#needInput", "Enter"); pg.wait_for_timeout(300)
    nd = pg.evaluate("window.__db.needs")
    check("Live: Bedarf in Datenbank mit Name und Baustelle", len(nd) == 1 and nd[0]["author"] == "Chef" and nd[0]["site_id"] == jona and nd[0]["text"] == "20 m³ Beton bis Mittwoch", str(nd))
    check("Live: Bedarf in der Liste und Zaehler am Marker", pg.locator("#detail .need").count() == 1 and "1 Bedarf" in next(x["sub"] for x in pg.evaluate("__mapSites()") if x["label"].endswith("Kanal Jona")))
    check("Live: Protokoll nennt den Bedarf", any("Bedarf: 20 m³ Beton" in a["text"] for a in pg.evaluate("window.__db.activity")))
    pg.evaluate("((id)=>{const r={id:'rn1',site_id:id,text:'Kies 10 t',author:'Fremd',created_by:'other',created_at:new Date().toISOString(),done:false,done_by:'',done_at:null};window.__db.needs.push(r);window.__db.emit('needs','INSERT',r);})(%s)" % json.dumps(jona))
    pg.wait_for_timeout(300)
    check("Live: Bedarf von einem anderen Handy erscheint per Echtzeit", pg.locator("#detail .need", has_text="Kies 10 t").count() == 1 and "2 Bedarf" in next(x["sub"] for x in pg.evaluate("__mapSites()") if x["label"].endswith("Kanal Jona")))
    check("Live: Admin darf fremden Bedarf loeschen", pg.locator("#detail .need", has_text="Kies 10 t").locator("button", has_text="Löschen").count() == 1)
    pg.locator("#detail .need", has_text="Kies 10 t").locator("button", has_text="Erledigt").click(); pg.wait_for_timeout(300)
    rn = [n for n in pg.evaluate("window.__db.needs") if n["id"] == "rn1"][0]
    check("Live: Abhaken wird gespeichert mit Name", rn["done"] is True and rn["done_by"] == "Chef")
    pg.locator("#detail .need", has_text="Kies 10 t").locator("button", has_text="Löschen").click()
    pg.locator("#detail .need", has_text="Kies 10 t").locator("button", has_text="Sicher").click(); pg.wait_for_timeout(300)
    check("Live: Loeschen entfernt den Bedarf aus der Datenbank", len(pg.evaluate("window.__db.needs")) == 1)
    pg.evaluate("window.__db.failNext={table:'needs',msg:'relation needs does not exist'}")
    pg.evaluate("loadAll()"); pg.wait_for_timeout(300)
    check("Live: fehlt die Tabelle needs, bricht nichts ab und ein Hinweis erscheint", "Datenbank-Update" in pg.inner_text("#detail") and pg.locator("#siteList .item").count() >= 2)
    pg.evaluate("loadAll()"); pg.wait_for_timeout(300)
    check("Live: nach dem Update ist der Bedarf wieder da", pg.locator("#needInput").count() == 1 and pg.locator("#detail .need").count() == 1)

    # Tabelle materials fehlt (Datenbank noch nicht aktualisiert): Katalog und freie Eingabe gehen trotzdem
    pg.evaluate("window.__db.failNext={table:'materials',msg:'relation materials does not exist'}")
    pg.evaluate("loadAll()"); pg.wait_for_timeout(300)
    n_mat = len(pg.evaluate("window.__db.materials"))
    pg.locator('#detail .mrow button:has-text("Material fehlt")').first.click(); pg.wait_for_timeout(100)
    check("Material: fehlt die Tabelle, steht ein Hinweis im Fenster und der Katalog geht", "Datenbank-Update" in pg.inner_text("#modal") and pg.locator("#matList").count() == 1)
    pg.fill("#matSearch", "Sonderharz Omega"); pg.wait_for_timeout(100)
    pg.click("#modal .matnew button"); pg.click("#matGo"); pg.wait_for_timeout(300)
    check("Material: ohne Tabelle geht die Meldung trotzdem, es wird nichts in materials geschrieben", pg.evaluate("window.__db.machines[0].reason") == "Material fehlt: Sonderharz Omega" and len(pg.evaluate("window.__db.materials")) == n_mat)
    pg.click("#detail .mrow >> text=Nachgeliefert"); pg.wait_for_timeout(300)
    pg.evaluate("loadAll()"); pg.wait_for_timeout(300)

    # Fehler beim Speichern
    pg.evaluate("window.__db.failNext={table:'machines',msg:'Netzwerkfehler'}")
    pg.click("#detail >> text=Defekt"); pg.wait_for_timeout(400)
    check("Live: Speicherfehler wird gemeldet", pg.locator("#toast.err").count() == 1 and "Netzwerkfehler" in pg.inner_text("#toast"))
    check("Live: nach Speicherfehler wieder Stand der Datenbank", pg.evaluate("window.__db.machines[0].status") == "running")

    # Baustelle aus Offerte (Admin) mit echter Speicherung, Ortswahl ueber die Karte behaelt die Zeilen
    pg.click("#addSiteBtn"); pg.click("#offerBox summary"); pg.fill("#f-offer", OFFERTE)
    pg.click("#offerGo"); pg.wait_for_timeout(500)
    pg.click("#modal >> text=Ort auf der Karte wählen")
    pg.evaluate("window.__mapClick(47.26, 8.86)"); pg.wait_for_timeout(200)
    check("Live Offerte: Ortswahl auf der Karte behaelt Name und Bedarfszeilen", pg.input_value("#f-name") == "Werkleitungen und Belag Bahnhofstrasse" and pg.input_value("#f-lat") == "47.26000" and pg.locator("#offerNeeds input[type=checkbox]:checked").count() == 4)
    n_before = len(pg.evaluate("window.__db.needs"))
    pg.click("text=Baustelle speichern"); pg.wait_for_timeout(500)
    sid = pg.evaluate("window.__db.sites.find(s => s.name.startsWith('Werkleitungen')).id")
    nn = [n["text"] for n in pg.evaluate("window.__db.needs") if n["site_id"] == sid]
    check("Live Offerte: Baustelle und 4 Bedarfszeilen stehen in der Datenbank (ein Speichern)", len(nn) == 4 and len(pg.evaluate("window.__db.needs")) == n_before + 4, str(nn))
    check("Live Offerte: in der Datenbank nur Auswahl, keine Preise, Kundendaten, Rohtext", not any(w in json.dumps([pg.evaluate("window.__db.sites"), pg.evaluate("window.__db.needs"), pg.evaluate("window.__db.activity")]) for w in ["5'400", "38.00", "Geheimweg", "Hans Beispiel", "Zahlbar", "info@muster", "onerror"]))
    pg.evaluate("window.__db.failNext = {table:'needs', msg:'kaputt'}")
    pg.click("#addSiteBtn"); pg.fill("#f-name", "Mit Fehler"); pg.fill("#f-lat", "47.2"); pg.fill("#f-lng", "8.8")
    pg.click("#offerBox summary"); pg.fill("#f-offer", "Kies 0/32 20 m\u00b3"); pg.click("#offerGo"); pg.wait_for_timeout(400)
    check("Live Offerte: ein getippter Name wird nicht durch eine geratene erste Zeile ersetzt", pg.input_value("#f-name") == "Mit Fehler")
    pg.fill("#f-lat", "47.2"); pg.fill("#f-lng", "8.8")
    pg.click("text=Baustelle speichern"); pg.wait_for_timeout(500)
    check("Live Offerte: scheitert nur der Bedarf, bleibt die Baustelle bestehen und der Fehler wird gemeldet", any(x["name"] == "Mit Fehler" for x in pg.evaluate("window.__db.sites")) and "Bedarf konnte nicht gespeichert werden" in pg.inner_text("#toast"), pg.inner_text("#toast"))

    pg.screenshot(path="/tmp/" + os.path.basename(DIR + "/app_live_admin.png"), full_page=False)

    # Zweite Person: nicht freigegeben
    pg.click("#logoutBtn"); pg.wait_for_timeout(300)
    check("Live: nach Abmelden wieder Login, Daten weg", pg.locator("#auth").is_visible() and pg.locator("#siteList .item").count() == 0)
    pg.click("#authToggle")
    pg.fill("#aName", "Neuling"); pg.fill("#aMail", "neu@firma.test"); pg.fill("#aPass", "langes-passwort")
    pg.click("#authGo"); pg.wait_for_timeout(500)
    check("Live: zweite Person wartet auf Freigabe", pg.locator("#pending").is_visible())
    check("Live: ohne Freigabe keine Daten", pg.locator("#siteList .item").count() == 0 and "Noch keine" in pg.inner_text("#siteList") or pg.locator("#siteList .item").count() == 0)
    check("Live: ohne Freigabe kein Benutzer-Knopf", not pg.locator("#usersBtn").is_visible())
    # Admin gibt frei (direkt in Ersatz-Datenbank), Person prueft neu
    pg.evaluate("window.__db.profiles.find(p=>p.email=='neu@firma.test').approved=true")
    pg.click("#pendingCheck"); pg.wait_for_timeout(500)
    check("Live: nach Freigabe sieht Mitarbeiter Daten", not pg.locator("#pending").is_visible() and pg.locator("#siteList .item").count() >= 2)
    check("Live: Mitarbeiter hat keinen Benutzer-Knopf", not pg.locator("#usersBtn").is_visible())
    pg.click("#addSiteBtn")
    check("Live: Mitarbeiter (kein Admin) sieht das Offerten-Feld nicht, normales Formular geht weiter", pg.locator("#offerBox").count() == 0 and pg.locator("#f-name").count() == 1)
    pg.click("#modal >> text=Schliessen")
    pg.click("#siteList .item >> text=Kanal Jona"); pg.wait_for_timeout(200)
    check("Live: Mitarbeiter sieht fremden Bedarf, aber keinen Loeschen-Knopf dafuer", pg.locator("#detail .need").count() == 1 and pg.locator("#detail .need button", has_text="Löschen").count() == 0)
    pg.fill("#needInput", "Eigener Eintrag"); pg.press("#needInput", "Enter"); pg.wait_for_timeout(300)
    check("Live: Mitarbeiter darf eigenen Bedarf schreiben und loeschen", pg.locator("#detail .need", has_text="Eigener Eintrag").locator("button", has_text="Löschen").count() == 1)
    pg.locator("#detail .need", has_text="Eigener Eintrag").locator("button", has_text="Löschen").click()
    pg.locator("#detail .need", has_text="Eigener Eintrag").locator("button", has_text="Sicher").click(); pg.wait_for_timeout(300)
    check("Live: eigener Bedarf geloescht", pg.locator("#detail .need", has_text="Eigener Eintrag").count() == 0)
    check("Live: Mitarbeiter sieht keine Loeschen-Knoepfe", pg.locator("#detail >> text=Löschen").count() == 0 and pg.locator("text=Baustelle löschen").count() == 0)
    # Mitarbeiter (kein Admin) meldet Material, tippt ein eigenes Material ein und sieht den Absender
    pg.evaluate("(()=>{const r={id:'ma1',name:'Gartenerde Premium',author:'Chef',created_by:window.__db.profiles.find(p=>p.email=='chef@firma.test').id,created_at:new Date().toISOString()};window.__db.materials.push(r);})()")
    pg.evaluate("loadAll()"); pg.wait_for_timeout(300)
    pg.locator('#detail .mrow button:has-text("Material fehlt")').first.click(); pg.wait_for_timeout(100)
    pg.fill("#matSearch", "gartenerde"); pg.wait_for_timeout(100)
    check("Mitarbeiter: sieht das Material, das der Chef eingetippt hat, mit Namen", pg.locator("#matList .matrow", has_text="Gartenerde Premium").count() == 1 and "Chef" in pg.inner_text("#matList .matrow >> nth=0"), pg.inner_text("#matList"))
    check("Mitarbeiter: darf fremde eigene Eintraege nicht loeschen (kein Knopf)", pg.locator("#matList .matrow", has_text="Gartenerde Premium").locator("button", has_text="Löschen").count() == 0)
    pg.fill("#matSearch", "Splittbett Spezial"); pg.wait_for_timeout(100)
    pg.click("#modal .matnew button"); pg.click("#matGo"); pg.wait_for_timeout(400)
    ma = pg.evaluate("window.__db.machines.find(m => m.reason.indexOf('Splittbett') > 0)")
    check("Mitarbeiter (kein Admin) darf eigenes Material eintippen und damit melden", ma is not None and ma["reported_name"] == "Neuling" and any(x["name"] == "Splittbett Spezial" and x["author"] == "Neuling" for x in pg.evaluate("window.__db.materials")), str(ma))
    check("Mitarbeiter: sieht an der Maschine, dass er selbst gemeldet hat", "gemeldet von Neuling" in pg.inner_text("#detail"))
    pg.click("#historyBtn"); pg.wait_for_timeout(300)
    check("Verlauf: Mitarbeiter (kein Admin) darf den Verlauf sehen, die Meldung steht mit Material und Absender drin", "Material fehlt: Splittbett Spezial" in pg.inner_text("#histBox") and "gemeldet von Neuling" in pg.inner_text("#histBox"), pg.inner_text("#histBox"))
    pg.click("#modal >> text=Schliessen")
    pg.locator('#detail .mrow button:has-text("Material fehlt")').first.click(); pg.wait_for_timeout(100)
    pg.fill("#matSearch", "splittbett"); pg.wait_for_timeout(100)
    check("Mitarbeiter: darf den eigenen Eintrag loeschen", pg.locator("#matList .matrow", has_text="Splittbett Spezial").locator("button", has_text="Löschen").count() == 1)
    pg.click("#modal >> text=Schliessen")
    pg.locator("#detail .mrow", has_text="Splittbett").locator("button", has_text="Nachgeliefert").click(); pg.wait_for_timeout(300)

    # Admin: Benutzerverwaltung und Loeschen
    pg.click("#logoutBtn"); pg.wait_for_timeout(300)
    pg.fill("#aMail", "chef@firma.test"); pg.fill("#aPass", "falsch-falsch")
    pg.click("#authGo"); pg.wait_for_timeout(300)
    check("Live: falsches Passwort -> deutsche Meldung", "stimmt nicht" in pg.inner_text("#authMsg"))
    pg.fill("#aPass", "langes-passwort"); pg.click("#authGo"); pg.wait_for_timeout(600)
    check("Live: Admin wieder da", pg.locator("#usersBtn").is_visible())
    pg.click("#usersBtn"); pg.wait_for_timeout(300)
    check("Live: Benutzerliste zeigt 2 Personen", pg.locator("#modal .urow").count() == 2)
    pg.click("#modal >> text=Sperren"); pg.wait_for_timeout(300)
    check("Live: Sperren wirkt in Datenbank", pg.evaluate("window.__db.profiles.find(p=>p.email=='neu@firma.test').approved") is False)
    pg.click("#modal >> text=Schliessen")

    pg.click("#siteList .item >> text=Kanal Jona")
    n_sites = len(pg.evaluate("window.__db.sites"))
    pg.click("#detail >> text=Baustelle löschen")
    check("Live: Loeschen braucht zweiten Tipp", len(pg.evaluate("window.__db.sites")) == n_sites and "Sicher" in pg.inner_text("#detail"))
    pg.click("#detail >> text=Sicher"); pg.wait_for_timeout(400)
    check("Live: Baustelle geloescht", pg.evaluate("window.__db.sites.some(s=>s.name=='Kanal Jona')") is False)
    check("Live: Maschine der Baustelle im Werkhof", pg.evaluate("window.__db.machines[0].site_id") is None and pg.evaluate("window.__db.machines[0].status") == "off")

    # ============================================================ WARTUNG
    print("=== WARTUNG ===")
    wd = new_page(b, False); wd.goto(URL + "?modus=leicht"); wd.wait_for_timeout(700)
    check("Wartung Demo: Chip zaehlt faellige Maschinen (Walze 1)", wd.locator(".svcchip").count() == 1 and "Service fällig: 1" in wd.locator(".svcchip").inner_text())
    check("Wartung Demo: ruhiger Hinweis nennt die faellige Maschine, nicht die bald faelligen", wd.locator("#svcBanner.show").count() == 1 and "Walze 1" in wd.inner_text("#svcBanner") and "Bagger 1" not in wd.inner_text("#svcBanner"), wd.inner_text("#svcBanner"))
    check("Wartung Demo: Stoerungs-Banner bleibt aus (Service ist keine Stoerung)", wd.locator("#banner.show").count() == 0)
    check("Wartung Demo: Hinweis blinkt nicht und hat keine Status-Farbe", wd.evaluate("getComputedStyle($('svcBanner')).animationName") == "none" and wd.evaluate("getComputedStyle($('svcBanner')).backgroundColor") != wd.evaluate("getComputedStyle($('banner')).backgroundColor"))
    txt = wd.inner_text("#detail")
    check("Wartung Demo: Baustelle zeigt Service als Text (Bagger 1 in 20 Std., Dumper 1 in 400 Std.)", "Service in 20 Std." in txt and "Service in 400 Std." in txt)
    check("Wartung Demo: Status der Maschinen bleibt unveraendert", wd.evaluate("machines.filter(m => m.status === 'running').length") == 12 and wd.evaluate("machines.find(m => m.id === 4).status") == "running")
    wd.click('[data-wartung="1"]')
    check("Wartung Demo: Fenster zeigt die Werte und den Hinweis zur Handeingabe", wd.locator("#modal").count() == 1 and wd.input_value("#sv-h") == "1180" and wd.input_value("#sv-iv") == "500" and wd.input_value("#sv-hs") == "700" and "von Hand" in wd.inner_text("#modal"))
    wd.fill("#sv-h", "1300")
    check("Wartung Demo: Vorschau rechnet live (fällig seit 100 Std.)", "Service fällig seit 100 Std." in wd.inner_text("#sv-info"), wd.inner_text("#sv-info"))
    wd.fill("#sv-hs", "9999"); wd.click("#sv-save")
    check("Wartung Demo: Zaehlerstand beim letzten Service hoeher als Betriebsstunden wird abgelehnt, nichts gespeichert", "nicht höher" in wd.inner_text("#sv-msg") and wd.evaluate("machines.find(m => m.id === 1).h") == 1180 and wd.locator("#modal").count() == 1)
    wd.fill("#sv-hs", "1.5"); wd.click("#sv-save")
    check("Wartung Demo: keine ganze Zahl wird abgelehnt", "ganze Zahlen" in wd.inner_text("#sv-msg") and wd.evaluate("machines.find(m => m.id === 1).h") == 1180)
    wd.fill("#sv-hs", "700"); wd.click("#sv-save"); wd.wait_for_timeout(100)
    check("Wartung Demo: Speichern schliesst das Fenster, Bagger 1 ist jetzt faellig, Chip und Hinweis nennen zwei", wd.locator("#modal").count() == 0 and "Service fällig: 2" in wd.locator(".svcchip").inner_text() and "Bagger 1" in wd.inner_text("#svcBanner") and "Service fällig seit 100 Std." in wd.inner_text("#detail"), wd.inner_text("#svcBanner"))
    wd.click('[data-wartung="1"]'); wd.click("#sv-done"); wd.wait_for_timeout(100)
    check("Wartung Demo: Service erledigt setzt den Stand zurueck (in 500 Std.), Chip zaehlt wieder eins", wd.evaluate("machines.find(m => m.id === 1).hs") == 1300 and "Service in 500 Std." in wd.inner_text("#detail") and "Service fällig: 1" in wd.locator(".svcchip").inner_text())
    check("Wartung Demo: Service erledigt steht im Protokoll", "Service erledigt: Bagger 1 bei 1300 Std." in wd.inner_text("#log"), wd.inner_text("#log"))
    wd.click('[data-wartung="3"]'); wd.fill("#sv-iv", ""); wd.fill("#sv-due", ""); wd.click("#sv-save"); wd.wait_for_timeout(100)
    check("Wartung Demo: Intervall leer = kein Intervall, dann keine Servicezeile", wd.evaluate("machines.find(m => m.id === 3).iv") is None and "Service in 400" not in wd.inner_text("#detail"))
    wd.click('#siteList .item >> text=Umfahrung Nord'); wd.wait_for_timeout(100)
    check("Wartung Demo: Termin in drei Tagen steht als Text mit Datum und 'in 3 Tagen', ist aber noch nicht faellig", "in 3 Tagen" in wd.inner_text("#detail") and "LKW 1" not in wd.inner_text("#svcBanner"))
    wd.evaluate("machines.find(m => m.id === 6).due = isoDay(-2); render();")
    check("Wartung Demo: ueberfaelliger Termin ist faellig (ueberfaellig seit 2 Tagen)", "überfällig seit 2 Tagen" in wd.inner_text("#detail") and "LKW 1" in wd.inner_text("#svcBanner"))
    wd.evaluate("machines.find(m => m.id === 6).due = isoDay(0); render();")
    check("Wartung Demo: Termin heute ist faellig", "Service-Termin heute" in wd.inner_text("#detail"))
    wd.evaluate("machines.find(m => m.id === 6).due = null; render();")
    wd.click("#tablesBtn"); wd.click("#tabMachines"); wd.wait_for_timeout(100)
    check("Wartung Demo: Tabelle Maschinen hat die Spalten Betriebsstunden und Service", all(w in wd.inner_text("#tblMachines thead") for w in ["Betriebsstunden", "Service"]))
    wd.fill("#tblSearch", "fällig seit")
    check("Wartung Demo: Suche nach 'fällig seit' findet nur Walze 1", wd.locator("#tblMachines tbody tr").count() == 1 and "Walze 1" in wd.inner_text("#tblMachines tbody"), wd.inner_text("#tblNote"))
    wd.click("#modal >> text=Schliessen")
    check("Wartung Demo: keine Prozentzahlen im Wartungsfenster, kein Ton", "%" not in wd.evaluate("(()=>{ modalService(machines[0]); const t = $('modal').innerText; closeModal(); return t; })()") and wd.evaluate("window.__audio") == 0)

    WSEED = """(()=>{
      const d = window.__db;
      d.users['chef@firma.test'] = {id:'u1', email:'chef@firma.test', password:'x'};
      d.profiles.push({id:'u1', email:'chef@firma.test', name:'Chef', role:'admin', approved:true});
      d.session = {user:{id:'u1', email:'chef@firma.test'}};
      d.sites.push({id:'a', name:'Testweg', sparte:'tief', lat:47.23, lng:8.83});
      d.machines.push({id:'m1', name:'Bagger A', typ:'Bagger', sparte:'tief', site_id:'a', status:'running', reason:'', stunden:100, service_stunden:0, service_intervall:100, service_termin:null},
                      {id:'m2', name:'Walze B', typ:'Walze', sparte:'strasse', site_id:'a', status:'running', reason:'', stunden:0, service_stunden:0, service_intervall:null, service_termin:null});
    })();"""
    wl = new_page(b, True); wl.add_init_script(WSEED); wl.goto(URL + "?modus=leicht"); wl.wait_for_timeout(900)
    check("Wartung Live: faellige Maschine aus der Datenbank (jetzt faellig) steht im Hinweis", "Bagger A (Testweg)" in wl.inner_text("#svcBanner") and "Service jetzt fällig" in wl.inner_text("#detail"), wl.inner_text("#svcBanner"))
    wl.click('[data-wartung="m2"]'); wl.fill("#sv-h", "50"); wl.fill("#sv-iv", "100"); wl.fill("#sv-due", "2031-05-04"); wl.click("#sv-save"); wl.wait_for_timeout(300)
    row = wl.evaluate("window.__db.machines.find(m => m.id === 'm2')")
    check("Wartung Live: Speichern schreibt Stunden, Intervall und Termin in die Datenbank", row["stunden"] == 50 and row["service_intervall"] == 100 and row["service_termin"] == "2031-05-04" and row["service_stunden"] == 0, str(row))
    check("Wartung Live: Status und Absender der Maschine bleiben unberuehrt", row["status"] == "running" and not row.get("reported_name"))
    check("Wartung Live: Termin steht mit Datum im Detail", "04.05.2031" in wl.inner_text("#detail"))
    wl.evaluate("((r)=>{ const old = Object.assign({}, r); r.stunden = 10; window.__db.emit('machines', 'UPDATE', r, old); })(window.__db.machines.find(m => m.id === 'm1'))"); wl.wait_for_timeout(300)
    check("Wartung Live: anderes Handy traegt Stunden ein -> Hinweis verschwindet von selbst", wl.locator("#svcBanner.show").count() == 0 and "Service in 90 Std." in wl.inner_text("#detail"))
    wl.click('[data-wartung="m1"]'); wl.fill("#sv-h", "190"); wl.click("#sv-done"); wl.wait_for_timeout(300)
    row = wl.evaluate("window.__db.machines.find(m => m.id === 'm1')")
    check("Wartung Live: Service erledigt schreibt den Stand und den Eintrag im Protokoll", row["stunden"] == 190 and row["service_stunden"] == 190 and row["service_termin"] is None and any("Service erledigt: Bagger A bei 190 Std." in a["text"] for a in wl.evaluate("window.__db.activity")))
    wl.evaluate("window.__db.failNext = { table:'machines', msg:'kaputt' }")
    wl.click('[data-wartung="m1"]'); wl.fill("#sv-h", "500"); wl.click("#sv-save"); wl.wait_for_timeout(300)
    check("Wartung Live: Fehler beim Speichern -> alter Wert bleibt, Fehler wird gemeldet", wl.evaluate("machines.find(m => m.id === 'm1').h") == 190 and "kaputt" in wl.inner_text("#toast"), wl.inner_text("#toast"))
    wl.evaluate("closeModal()")

    wo = new_page(b, True); wo.add_init_script(WSEED + "window.__db.noWartungCol = true;"); wo.goto(URL + "?modus=leicht"); wo.wait_for_timeout(900)
    check("Wartung alte DB ohne Spalten: Seite laeuft, keine Wartung, kein Hinweis, kein Knopf", wo.locator("#detail .mrow").count() == 2 and wo.locator("[data-wartung]").count() == 0 and wo.locator("#svcBanner.show").count() == 0 and wo.locator(".svcchip").count() == 0)
    wo.evaluate("setMachine(machines.find(m => m.id === 'm1'), { status:'broken', reason:'' }, 'x')"); wo.wait_for_timeout(300)
    check("Wartung alte DB: Stoerung melden geht weiter", wo.evaluate("window.__db.machines.find(m => m.id === 'm1').status") == "broken")

    # ============================================================ VERBINDUNG
    print("=== VERBINDUNG ===")
    cn = new_page(b, True); cn.add_init_script(WSEED); cn.goto(URL + "?modus=leicht"); cn.wait_for_timeout(900)
    check("Verbindung: online -> kein Hinweis, live angezeigt", cn.locator("#connBanner.show").count() == 0 and "live" in cn.inner_text("#conn"))
    cn.evaluate("window.dispatchEvent(new Event('offline'))"); cn.wait_for_timeout(100)
    hint = cn.inner_text("#connBanner")
    check("Verbindung: offline -> Hinweis mit Uhrzeit des letzten Stands und dass nichts gespeichert wird", cn.locator("#connBanner.show").count() == 1 and re.search(r"Stand von \d\d:\d\d", hint) and "nicht gespeichert" in hint and "getrennt" in cn.inner_text("#conn"), hint)
    check("Verbindung: der Hinweis blinkt nicht und ist kein Stoerungs-Banner", cn.evaluate("getComputedStyle($('connBanner')).animationName") == "none" and cn.locator("#banner.show").count() == 0)
    cn.evaluate("window.__db.failNext = { table:'machines', msg:'TypeError: Failed to fetch' }")
    cn.click('#detail .mrow >> nth=0 >> text=Defekt'); cn.wait_for_timeout(400)
    check("Verbindung: Melden ohne Verbindung wird nicht gespeichert, die Seite zeigt wieder den echten Stand (laeuft)", cn.evaluate("machines.find(m => m.id === 'm1').status") == "running" and cn.evaluate("window.__db.machines.find(m => m.id === 'm1').status") == "running" and cn.locator("#banner.show").count() == 0)
    check("Verbindung: Fehler wird gemeldet und die Stoerung wird nicht mitgezaehlt", "Speichern fehlgeschlagen" in cn.inner_text("#toast") and "Störungen: 0" in cn.inner_text("#incidents"), cn.inner_text("#incidents"))
    cn.evaluate("setConn(true)"); cn.wait_for_timeout(100)
    check("Verbindung: wieder da -> Hinweis weg", cn.locator("#connBanner.show").count() == 0 and "live" in cn.inner_text("#conn"))
    cn.click('#detail .mrow >> nth=0 >> text=Defekt'); cn.wait_for_timeout(300)
    check("Verbindung: mit Verbindung wird die Stoerung gespeichert und gezaehlt", cn.evaluate("window.__db.machines.find(m => m.id === 'm1').status") == "broken" and "Störungen: 1" in cn.inner_text("#incidents"))
    cn.evaluate("window.dispatchEvent(new Event('online'))"); cn.wait_for_timeout(300)
    check("Verbindung: 'online' laedt den Stand neu, ohne die Seite zu stoeren", cn.evaluate("machines.find(m => m.id === 'm1').status") == "broken" and cn.locator("#connBanner.show").count() == 0)
    dn = new_page(b, False); dn.goto(URL + "?modus=leicht"); dn.wait_for_timeout(600)
    dn.evaluate("window.dispatchEvent(new Event('offline'))"); dn.wait_for_timeout(100)
    check("Verbindung: Demo hat keinen Verbindungshinweis (nichts wird geteilt)", dn.locator("#connBanner.show").count() == 0)

    # ============================================================ VERLAUF DER STOERUNGEN
    print("=== VERLAUF ===")
    hd = new_page(b, False); hd.goto(URL + "?modus=leicht"); hd.wait_for_timeout(600)
    check("Verlauf Demo: Knopf ist da", hd.locator("#historyBtn").is_visible())
    hd.click("#historyBtn")
    check("Verlauf Demo: ohne Meldungen steht das ehrlich da (keine erfundenen Zahlen), mit Hinweis zur Demo", "keine Störung und keine Wartezeit" in hd.inner_text("#histBox") and "Demo: nur Meldungen dieser Sitzung" in hd.inner_text("#histBox"))
    hd.click("#modal >> text=Schliessen")
    hd.evaluate("setMachine(machines.find(m => m.id === 1), { status:'broken', reason:'' }, 'Bagger 1 ausgefallen')"); hd.wait_for_timeout(100)
    hd.click("#historyBtn")
    check("Verlauf Demo: Defekt erscheint mit Maschine, Baustelle, Art als Text und 'läuft noch'", all(w in hd.inner_text("#histBox") for w in ["Defekt", "Bagger 1", "Kanal Bahnhofstr.", "läuft noch", "Defekte: 1 (offen: 1)"]), hd.inner_text("#histBox"))
    hd.click("#modal >> text=Schliessen")
    hd.evaluate("setMachine(machines.find(m => m.id === 1), { status:'running', reason:'' }, 'repariert')")
    hd.evaluate("setMachine(machines.find(m => m.id === 4), { status:'waiting', reason:'Material fehlt: Kies 0/32' }, 'x'); setMachine(machines.find(m => m.id === 4), { status:'waiting', reason:'Material fehlt: Kies 0/32 · ca. 20 m\u00b3' }, 'x')")
    hd.click("#historyBtn")
    txt = hd.inner_text("#histBox")
    check("Verlauf Demo: repariert -> Dauer statt 'läuft noch', Defekte offen 0", "Defekte: 1 (offen: 0)" in txt and "Dauer unter 1 Min." in txt, txt)
    check("Verlauf Demo: gleiches Material mit neuem Hinweis bleibt eine Wartezeit, der Hinweis wird nachgeführt", "Wartezeiten (Material oder Diesel): 1 (offen: 1)" in txt and "ca. 20 m\u00b3" in txt, txt)
    check("Verlauf: keine Prozentzahlen", "%" not in hd.inner_text("#modal"))
    hd.click("#modal >> text=Schliessen")
    check("Verlauf: nach dem Schliessen ist das Fenster samt Inhalt weg (kein Speicher)", hd.locator("#modal").count() == 0 and hd.locator("#histBox").count() == 0)

    HSEED = """(()=>{
      const d = window.__db, T = Date.now(), M = 60000;
      d.users['chef@firma.test'] = {id:'u1', email:'chef@firma.test', password:'x'};
      d.profiles.push({id:'u1', email:'chef@firma.test', name:'Chef', role:'admin', approved:true});
      d.session = {user:{id:'u1', email:'chef@firma.test'}};
      d.sites.push({id:'a', name:'Testweg', sparte:'tief', lat:47.23, lng:8.83});
      d.machines.push({id:'m1', name:'Bagger A', typ:'Bagger', sparte:'tief', site_id:'a', status:'broken', reason:''}, {id:'m2', name:'Walze B', typ:'Walze', sparte:'strasse', site_id:'a', status:'running', reason:''});
      const R = (o) => d.downtimes.push(Object.assign({id:d.seq++, typ:'', site_name:'Testweg', reason:'', reported_name:'Chef', ended_at:null}, o));
      const iso = ms => new Date(ms).toISOString();
      R({machine_id:'m1', machine_name:'Bagger A', kind:'broken', started_at:iso(T-180*M), ended_at:iso(T-60*M)});
      R({machine_id:'m2', machine_name:'Walze B', kind:'waiting', reason:'Material fehlt: Kies 0/32', started_at:iso(T-90*M), ended_at:iso(T-60*M)});
      R({machine_id:'m1', machine_name:'Bagger A', kind:'broken', started_at:iso(T-45*M)});
      R({machine_id:'m2', machine_name:'Walze B', kind:'broken', started_at:iso(T-40*1440*M), ended_at:iso(T-40*1440*M+60*M)});
      R({machine_id:null, machine_name:'Alter Dumper', site_name:'Park', kind:'broken', started_at:iso(T-600*M), ended_at:iso(T-300*M)});
      R({machine_id:null, machine_name:'<img src=x onerror="window.__xss=1">', kind:'broken', reported_name:'<b>Hack</b>', started_at:iso(T-20*M), ended_at:iso(T-10*M)});
    })();"""
    hm = new_page(b, True, 390, 800); hm.add_init_script(HSEED); hm.goto(URL + "?modus=leicht"); hm.wait_for_timeout(800)
    hm.click("#historyBtn"); hm.wait_for_timeout(300)
    ht = hm.inner_text("#histBox")
    check("Verlauf Live: Handy ohne seitliches Scrollen, Knopf gross genug", not hm.evaluate("document.documentElement.scrollWidth > window.innerWidth") and hm.evaluate("document.querySelector('#historyBtn').getBoundingClientRect().height") >= 30)
    check("Verlauf Live: Zahlen für 30 Tage (4 Defekte, einer offen, 1 Wartezeit; der 40 Tage alte fehlt)", "Defekte: 4 (offen: 1)" in ht and "Wartezeiten (Material oder Diesel): 1 (offen: 0) · Dauer zusammen: 30 Min." in ht, ht)
    check("Verlauf Live: Dauer eines geschlossenen Defekts wird richtig berechnet (2 Std.)", "Dauer 2 Std." in ht and "Dauer 5 Std." in ht, ht)
    check("Verlauf Live: offener Eintrag zeigt 'läuft noch seit' mit sinnvoller Dauer (um 45 Min.)", any(("läuft noch seit %d Min." % n) in ht for n in (44, 45, 46)), ht)
    check("Verlauf Live: Wartezeit zeigt Material, Absender kommt aus der Datenbank", "Material fehlt: Kies 0/32" in ht and "gemeldet von Chef" in ht)
    check("Verlauf Live: je Maschine, längste Dauer zuerst (gelöschte Maschine nach Name, Alter Dumper vor Bagger A vor Walze B)", ht.index("Alter Dumper") < ht.index("Bagger A") < ht.index("Walze B"), ht)
    check("Verlauf Live: Fremdtext nur als Text (kein Bild, kein Skript)", hm.evaluate("window.__xss") is None and hm.locator("#histBox img").count() == 0 and "<img src=x" in ht and "<b>Hack</b>" in ht)
    check("Verlauf Live: Handy-Ansicht ohne seitliches Scrollen auch mit Daten", not hm.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth + 1"))
    hm.screenshot(path="/tmp/" + os.path.basename(DIR + "/app_verlauf_handy.png"))
    hm.select_option("#h-range", "90"); hm.wait_for_timeout(300)
    check("Verlauf Live: Zeitraum 90 Tage nimmt den älteren Eintrag dazu", "Defekte: 5 (offen: 1)" in hm.inner_text("#histBox"), hm.inner_text("#histBox"))
    check("Verlauf Live: Seite schreibt nie in die Tabelle (nur lesen)", len(hm.evaluate("window.__db.downtimes")) == 6)
    hm.click("#modal >> text=Schliessen")
    hm.evaluate("window.__db.failNext = {table:'downtimes', msg:'relation \"public.downtimes\" does not exist'}")
    hm.click("#historyBtn"); hm.wait_for_timeout(300)
    check("Verlauf Live: fehlt die Tabelle, steht ein Hinweis zum Datenbank-Update statt einer leeren Seite", "Datenbank-Update" in hm.inner_text("#histBox") and hm.locator("#histBox .hrow").count() == 0, hm.inner_text("#histBox"))
    hm.click("#modal >> text=Schliessen")
    # Die Datenbank schreibt mit: Meldung und Reparatur ueber die Seite
    hm.evaluate("setMachine(machines.find(m => m.id === 'm2'), { status:'waiting', reason:'Diesel fehlt' }, 'x')"); hm.wait_for_timeout(300)
    hm.evaluate("setMachine(machines.find(m => m.id === 'm2'), { status:'running', reason:'' }, 'x')"); hm.wait_for_timeout(300)
    n_dt = [d for d in hm.evaluate("window.__db.downtimes") if d["machine_id"] == "m2" and d["reason"] == "Diesel fehlt"]
    check("Verlauf Live: Melden und Beheben ueber die Seite ergibt genau einen geschlossenen Eintrag (schreibt die Datenbank)", len(n_dt) == 1 and n_dt[0]["ended_at"] is not None and n_dt[0]["reported_name"] == "Chef", str(n_dt))
    # Viele Eintraege: nur 500 geladen, 40 gezeigt, Rest auf Wunsch
    hm.evaluate("(()=>{const d=window.__db, T=Date.now(); for(let i=0;i<520;i++) d.downtimes.push({id:d.seq++, machine_id:'m1', machine_name:'Bagger A', typ:'', site_name:'Testweg', kind:'broken', reason:'', reported_name:'Chef', started_at:new Date(T-(i+100)*60000).toISOString(), ended_at:new Date(T-(i+99)*60000).toISOString()});})()")
    hm.click("#historyBtn"); hm.wait_for_timeout(400)
    check("Verlauf Live: bei sehr vielen Eintraegen steht ehrlich, dass nur die neusten 500 gezeigt werden", "nur die neusten 500" in hm.inner_text("#histBox"))
    check("Verlauf Live: zunächst nur 40 Zeilen im Dokument (wenig Speicher), 'Weitere anzeigen' zeigt 40 mehr", hm.locator("#histBox .hrow .hk").count() == 40 and hm.locator("#histBox >> text=Weitere anzeigen").count() == 1)
    hm.click("#histBox >> text=Weitere anzeigen")
    check("Verlauf Live: nach 'Weitere anzeigen' sind es 80", hm.locator("#histBox .hrow .hk").count() == 80)
    hm.click("#modal >> text=Schliessen")

    # ============================================================ EXPORT UND BERICHT DES VERLAUFS
    print("=== EXPORT UND BERICHT ===")
    ex = new_page(b, False); ex.goto(URL + "?modus=leicht"); ex.wait_for_timeout(600)
    ex.evaluate("machines.find(m => m.id === 1).name = '=HYPERLINK(\"http://x.test\";\"Klick\")'; setMachine(machines.find(m => m.id === 1), { status:'broken', reason:'' }, 'x'); setMachine(machines.find(m => m.id === 1), { status:'running', reason:'' }, 'x')")
    ex.evaluate("setMachine(machines.find(m => m.id === 4), { status:'waiting', reason:'Material fehlt: Kies; \"0/32\"' }, 'x')")
    ex.click("#historyBtn")
    check("Export: Zeitraum 'Letzte 7 Tage (Wochenbericht)' ist waehlbar", ex.locator("#h-range option").first.inner_text() == "Letzte 7 Tage (Wochenbericht)")
    ex.select_option("#h-range", "7"); ex.wait_for_timeout(100)
    with ex.expect_download() as dl:
        ex.click("#h-csv")
    path = dl.value.path()
    raw = open(path, "rb").read()
    csv = raw.decode("utf-8")
    lines = csv.strip().split("\r\n")
    check("Export: Datei heisst stoerungsverlauf-JJJJ-MM-TT.csv", re.fullmatch(r"stoerungsverlauf-\d{4}-\d\d-\d\d\.csv", dl.value.suggested_filename) is not None, dl.value.suggested_filename)
    check("Export: UTF-8 mit BOM (Umlaute stimmen in Excel)", raw[:3] == b"\xef\xbb\xbf" and "Maschinenart" in lines[0])
    check("Export: Kopfzeile, Semikolon als Trenner, Zeilenende fuer Windows", lines[0].lstrip("\ufeff") == "Art;Maschine;Maschinenart;Baustelle;Grund;Gemeldet von;Beginn;Ende;Dauer in Minuten;Noch offen" and csv.endswith("\r\n"))
    check("Export: zwei Eintraege (Defekt erledigt, Wartezeit offen)", len(lines) == 3, str(len(lines)))
    check("Export: Name mit = am Anfang bekommt ein Hochkomma (keine Excel-Formel)", any(l.startswith('Defekt;"\'=HYPERLINK(') for l in lines))
    check("Export: Semikolon und Anfuehrungszeichen im Grund sind sauber maskiert", '"Material fehlt: Kies; ""0/32"""' in csv)
    check("Export: offene Wartezeit ist als offen markiert, erledigter Defekt nicht", any(l.startswith("wartet;") and l.endswith(";ja") for l in lines) and any(l.startswith("Defekt;") and l.endswith(";nein") for l in lines))
    check("Export: Beginn im Format TT.MM.JJJJ HH:MM", re.search(r";\d\d\.\d\d\.\d{4} \d\d:\d\d;", csv) is not None)
    check("Export: Toast nennt die Anzahl", "2 Einträge exportiert" in ex.inner_text("#toast"))
    ex.click("#h-report"); ex.wait_for_timeout(300)
    rep = ex.evaluate("(()=>{ const t = $('h-reportText'); return t.hidden ? null : t.value; })()")
    toast_txt = ex.inner_text("#toast")
    check("Bericht: kopiert (oder, wenn der Browser es verbietet, steht der Text zum Kopieren da)", ("kopiert" in toast_txt and "Kopieren ging nicht" not in toast_txt) or (rep and "Störungsbericht" in rep), toast_txt)
    txt = ex.evaluate("historyReport(demoDowntimes, 'Letzte 7 Tage')")
    check("Bericht: Titel, Defekte, Wartezeiten, je Maschine und der ehrliche Hinweis", all(w in txt for w in ["Störungsbericht: Letzte 7 Tage (Stand ", "Defekte: 1 (offen: 0)", "Wartezeiten (Material oder Diesel): 1 (offen: 1)", "Nach Maschine", "Walze 1: wartet 1×", "nicht eine Messung an der Maschine"]) and "%" not in txt)
    check("Bericht: Titel ohne den Zusatz (Wochenbericht)", "(Wochenbericht)" not in txt)
    ex.click("#modal >> text=Schliessen")
    check("Export: nach dem Schliessen ist alles weg (Fenster, Textfeld, Download-Link)", ex.locator("#modal").count() == 0 and ex.locator("#h-reportText").count() == 0 and ex.locator("a[download]").count() == 0)
    ex.evaluate("demoDowntimes.length = 0"); ex.click("#historyBtn"); ex.click("#h-csv"); ex.wait_for_timeout(150)
    check("Export: ohne Eintraege wird keine leere Datei gebaut", "nichts zu exportieren" in ex.inner_text("#toast"))
    ex.click("#modal >> text=Schliessen")

    EXSEED = WSEED + """(()=>{ const d = window.__db, T = Date.now(); for(let i = 0; i < 620; i++) d.downtimes.push({ id:1000 + i, machine_id:'m1', machine_name:'Bagger A', typ:'Bagger', site_name:'Testweg', kind:'broken', reason:'', reported_name:'Chef', started_at:new Date(T - (i + 1) * 600000).toISOString(), ended_at:new Date(T - i * 600000 - 300000).toISOString() }); })();"""
    el_ = new_page(b, True); el_.add_init_script(EXSEED); el_.goto(URL + "?modus=leicht"); el_.wait_for_timeout(900)
    el_.click("#historyBtn"); el_.wait_for_timeout(300)
    check("Export Live: Anzeige ist auf 500 begrenzt und sagt es", "nur die neusten 500" in el_.inner_text("#histBox"))
    with el_.expect_download() as dl2:
        el_.click("#h-csv")
    rows2 = dl2.value.path()
    n2 = len(open(rows2, "rb").read().decode("utf-8").strip().split("\r\n")) - 1
    check("Export Live: CSV enthaelt alle 620 Eintraege, nicht nur die 500 der Anzeige", n2 == 620, str(n2))
    el_.evaluate("window.__db.failNext = { table:'downtimes', msg:'kaputt' }"); el_.click("#h-csv"); el_.wait_for_timeout(300)
    check("Export Live: Fehler der Datenbank wird gemeldet, kein Absturz", "Export fehlgeschlagen" in el_.inner_text("#toast") and el_.locator("#modal").count() == 1)
    el_.click("#modal >> text=Schliessen")

    # ============================================================ FOTOS ZU MELDUNGEN
    print("=== FOTOS ===")
    import tempfile, random
    from PIL import Image
    TMP = tempfile.mkdtemp()
    def make_img(name, w, h, fmt="PNG"):
        random.seed(5)
        im = Image.new("RGB", (w, h))
        px = im.load()
        for x in range(0, w, 4):
            for y in range(0, h, 4):
                c = (x * 255 // w, y * 255 // h, random.randint(0, 255))
                for dx in range(4):
                    for dy in range(4):
                        if x + dx < w and y + dy < h: px[x + dx, y + dy] = c
        path = os.path.join(TMP, name); im.save(path, fmt); return path
    IMG_A = make_img("a.png", 3000, 2000)
    IMG_B = make_img("b.jpg", 900, 600, "JPEG")
    TXT = os.path.join(TMP, "x.txt"); open(TXT, "w").write("kein Bild")
    PNG1 = open(IMG_B, "rb").read()
    MA, MB = "aaaaaaaa-0000-4000-8000-000000000001", "aaaaaaaa-0000-4000-8000-000000000002"
    FSEED = """(()=>{
      const d = window.__db;
      d.users['chef@firma.test'] = {id:'u1', email:'chef@firma.test', password:'x'};
      d.profiles.push({id:'u1', email:'chef@firma.test', name:'Chef', role:'admin', approved:true});
      d.session = {user:{id:'u1', email:'chef@firma.test'}};
      d.sites.push({id:'a', name:'Testweg', sparte:'tief', lat:47.23, lng:8.83});
      d.machines.push({id:'%s', name:'Bagger A', typ:'Bagger', sparte:'tief', site_id:'a', status:'running', reason:''},
                      {id:'%s', name:'<img src=x onerror=window.__xssF=1>', typ:'Walze', sparte:'strasse', site_id:'a', status:'running', reason:''});
    })();""" % (MA, MB)
    def foto_page(extra=""):
        pg_ = new_page(b, True)
        pg_.route("**/storage/v1/object/sign/**", lambda r: r.fulfill(body=PNG1, content_type="image/jpeg", headers={"access-control-allow-origin": "*"}))
        pg_.add_init_script(FSEED + extra); pg_.goto(URL + "?modus=leicht"); pg_.wait_for_timeout(900)
        return pg_
    fp = foto_page()
    check("Foto: laeuft die Maschine, gibt es keinen Foto-Knopf", fp.locator("[data-fotoadd]").count() == 0)
    fp.evaluate("setMachine(machines.find(m => m.id === '%s'), { status:'broken', reason:'' }, 'x')" % MA); fp.wait_for_timeout(300)
    check("Foto: bei einer offenen Meldung (Defekt) gibt es den Foto-Knopf", fp.locator('[data-fotoadd="%s"]' % MA).count() == 1)
    with fp.expect_file_chooser() as fc:
        fp.click('[data-fotoadd="%s"]' % MA)
    fc.value.set_files(TXT); fp.wait_for_timeout(300)
    check("Foto: eine Textdatei wird abgelehnt (kein Bild), nichts hochgeladen", "kein Bild" in fp.inner_text("#toast") and fp.evaluate("Object.keys(window.__db.storage.files).length") == 0)
    fp.evaluate("window.__db.storageFail = 'Bucket not found'")
    with fp.expect_file_chooser() as fc:
        fp.click('[data-fotoadd="%s"]' % MA)
    fc.value.set_files(IMG_A); fp.wait_for_timeout(1200)
    check("Foto: Fehler beim Hochladen wird gemeldet (mit Hinweis auf die Einrichtung), nichts in der Datenbank", "Foto konnte nicht gespeichert werden" in fp.inner_text("#toast") and "SUPABASE-ANLEITUNG" in fp.inner_text("#toast") and fp.evaluate("window.__db.machines.find(m => m.id === '%s').foto_pfad" % MA) in (None, "") )
    with fp.expect_file_chooser() as fc:
        fp.click('[data-fotoadd="%s"]' % MA)
    fc.value.set_files(IMG_A); fp.wait_for_timeout(1500)
    row = fp.evaluate("window.__db.machines.find(m => m.id === '%s')" % MA)
    path1 = row.get("foto_pfad")
    check("Foto: gespeichert, Pfad ist <Maschinen-Id>/<Zeitstempel>.jpg", bool(path1) and re.fullmatch(MA + r"/\d{13}\.jpg", path1) is not None, str(path1))
    dims = fp.evaluate("(async()=>{ const b = window.__db.storage.files[%s]; const i = await createImageBitmap(b); return { w:i.width, h:i.height, size:b.size, type:b.type }; })()" % json.dumps(path1))
    check("Foto: verkleinert auf hoechstens 1280 Pixel, Seitenverhaeltnis bleibt, JPEG unter 1,4 MB", max(dims["w"], dims["h"]) == 1280 and abs(dims["w"] / dims["h"] - 1.5) < 0.01 and dims["type"] == "image/jpeg" and dims["size"] < 1400000, str(dims))
    check("Foto: Miniatur steht an der Maschine statt des Knopfs", fp.locator('[data-foto="%s"]' % MA).count() == 1 and fp.locator('[data-fotoadd="%s"]' % MA).count() == 0)
    check("Foto: Miniatur laedt die signierte Adresse", fp.evaluate("document.querySelector('[data-foto] img').src").startswith("https://x.supabase.co/storage/v1/object/sign/meldungsfotos/" + MA))
    check("Foto: Eintrag im Protokoll", "Foto zur Meldung: Bagger A" in fp.inner_text("#log"))
    fp.click('[data-foto="%s"]' % MA); fp.wait_for_timeout(300)
    check("Foto: Fenster zeigt das grosse Foto mit Alternativtext und Meldung", fp.locator("#fotoModal img.fbig").count() == 1 and "Foto zur Meldung: Bagger A" in fp.get_attribute("#fotoModal img.fbig", "alt") and "Defekt" in fp.inner_text("#fotoModal"))
    with fp.expect_file_chooser() as fc:
        fp.click("#fotoReplace")
    fc.value.set_files(IMG_B); fp.wait_for_timeout(1200)
    path2 = fp.evaluate("window.__db.machines.find(m => m.id === '%s').foto_pfad" % MA)
    files = fp.evaluate("Object.keys(window.__db.storage.files)")
    check("Foto: ersetzen speichert das neue und loescht die alte Datei", path2 and path2 != path1 and files == [path2] and fp.locator("#modal").count() == 0, str(files))
    fp.click('[data-foto="%s"]' % MA); fp.click("#modal >> text=Foto entfernen"); fp.wait_for_timeout(100)
    check("Foto: entfernen braucht zwei Tipps (erster Tipp fragt nur)", "Sicher? Nochmal tippen" in fp.inner_text("#modal") and fp.evaluate("window.__db.machines.find(m => m.id === '%s').foto_pfad" % MA) == path2)
    fp.click("#modal >> text=Sicher? Nochmal tippen"); fp.wait_for_timeout(400)
    check("Foto: entfernen loescht Pfad und Datei, Knopf Foto ist wieder da", fp.evaluate("window.__db.machines.find(m => m.id === '%s').foto_pfad" % MA) in (None, "") and fp.evaluate("Object.keys(window.__db.storage.files).length") == 0 and fp.locator('[data-fotoadd="%s"]' % MA).count() == 1)
    with fp.expect_file_chooser() as fc:
        fp.click('[data-fotoadd="%s"]' % MA)
    fc.value.set_files(IMG_B); fp.wait_for_timeout(1000)
    path3 = fp.evaluate("window.__db.machines.find(m => m.id === '%s').foto_pfad" % MA)
    fp.click('#detail .mrow:has-text("Bagger A") >> text=Repariert'); fp.wait_for_timeout(500)
    check("Foto: Meldung erledigt -> Pfad weg und die Seite loescht die Datei im Speicher", fp.evaluate("window.__db.machines.find(m => m.id === '%s').foto_pfad" % MA) in (None, "") and path3 in fp.evaluate("window.__db.storage.removed") and fp.evaluate("Object.keys(window.__db.storage.files).length") == 0 and fp.locator("[data-foto]").count() == 0)
    # Meldung wechselt, waehrend das Bild hochgeladen wird: das Foto wird nicht uebernommen, die Datei wird geloescht
    fp.evaluate("setMachine(machines.find(m => m.id === '%s'), { status:'broken', reason:'' }, 'x')" % MA); fp.wait_for_timeout(300)
    fp.evaluate("window.__db.afterUpload = p => { const r = window.__db.machines.find(m => m.id === '%s'); r.status = 'running'; r.reason = ''; }" % MA)
    with fp.expect_file_chooser() as fc:
        fp.click('[data-fotoadd="%s"]' % MA)
    fc.value.set_files(IMG_B); fp.wait_for_timeout(1000)
    check("Foto: Meldung inzwischen erledigt -> nicht gespeichert, Datei geloescht, Hinweis", "inzwischen erledigt" in fp.inner_text("#toast") and fp.evaluate("Object.keys(window.__db.storage.files).length") == 0)
    # Datenbank lehnt das Speichern des Pfads ab: hochgeladene Datei wird wieder geloescht
    fp.evaluate("window.__db.machines.find(m => m.id === '%s').status = 'broken'; loadAll();" % MA); fp.wait_for_timeout(300)
    fp.evaluate("window.__db.afterUpload = p => { window.__db.failNext = { table:'machines', msg:'kaputt' }; }")
    with fp.expect_file_chooser() as fc:
        fp.click('[data-fotoadd="%s"]' % MA)
    fc.value.set_files(IMG_B); fp.wait_for_timeout(1000)
    check("Foto: Speichern des Pfads scheitert -> Datei wird wieder geloescht, Fehler gemeldet", "kaputt" in fp.inner_text("#toast") and fp.evaluate("Object.keys(window.__db.storage.files).length") == 0)
    # Benutzertext nie als HTML
    fp.evaluate("setMachine(machines.find(m => m.id === '%s'), { status:'broken', reason:'' }, 'x')" % MB); fp.wait_for_timeout(300)
    with fp.expect_file_chooser() as fc:
        fp.click('[data-fotoadd="%s"]' % MB)
    fc.value.set_files(IMG_B); fp.wait_for_timeout(1000)
    fp.click('[data-foto="%s"]' % MB); fp.wait_for_timeout(300)
    check("Foto: Maschinenname mit HTML wird nur als Text gezeigt (Alternativtext und Titel)", fp.evaluate("window.__xssF") is None and "<img" in fp.get_attribute("#fotoModal img.fbig", "alt"))
    fp.click("#modal >> text=Schliessen")
    check("Foto: nach dem Schliessen ist das Fenster weg, kein Ton", fp.locator("#fotoModal").count() == 0 and fp.evaluate("window.__audio") == 0)

    fo = foto_page("window.__db.noFotoCol = true;")
    fo.evaluate("setMachine(machines.find(m => m.id === '%s'), { status:'broken', reason:'' }, 'x')" % MA); fo.wait_for_timeout(300)
    check("Foto alte DB ohne Spalte: kein Foto-Knopf, Melden geht weiter", fo.locator("[data-fotoadd]").count() == 0 and fo.evaluate("window.__db.machines.find(m => m.id === '%s').status" % MA) == "broken")

    fd = new_page(b, False); fd.goto(URL + "?modus=leicht"); fd.wait_for_timeout(600)
    fd.evaluate("setMachine(machines.find(m => m.id === 1), { status:'broken', reason:'' }, 'x')"); fd.wait_for_timeout(200)
    with fd.expect_file_chooser() as fc:
        fd.click('[data-fotoadd="1"]')
    fc.value.set_files(IMG_B); fd.wait_for_timeout(800)
    check("Foto Demo: Miniatur erscheint, Bild nur im Arbeitsspeicher (blob), nichts wird gespeichert", fd.locator('[data-foto="1"]').count() == 1 and fd.evaluate("document.querySelector('[data-foto] img').src").startswith("blob:"))
    fd.evaluate("resolve(machines.find(m => m.id === 1))"); fd.wait_for_timeout(200)
    check("Foto Demo: Meldung erledigt -> Foto weg", fd.locator("[data-foto]").count() == 0 and fd.evaluate("machines.find(m => m.id === 1).foto") is None and fd.evaluate("machines.find(m => m.id === 1).fotoUrl") is None)

    # ============================================================ PASSWORT VERGESSEN
    print("=== PASSWORT VERGESSEN ===")
    SEED = "(()=>{const d=window.__db; d.users['chef@firma.test']={id:'u1',email:'chef@firma.test',password:'altes-passwort'}; d.profiles.push({id:'u1',email:'chef@firma.test',name:'Chef',role:'admin',approved:true}); d.sites.push({id:'a',name:'Testweg',sparte:'tief',lat:47.23,lng:8.83});})();"
    # Alte Datenbank ohne Spalte weitere_sparten: alles geht weiter, nur die Hauptsparte, mit Hinweis
    oc = new_page(b, True); oc.add_init_script(SEED + "window.__db.session={user:{id:'u1',email:'chef@firma.test'}}; window.__db.noSpartenCol=true; delete window.__db.drawings;")
    oc.goto(URL + "?modus=leicht"); oc.wait_for_timeout(600)
    oc.click("#addSiteBtn")
    check("Alte DB: Formular zeigt Hinweis statt Kaestchen fuer weitere Sparten", "Datenbank-Update" in oc.inner_text("#f-extra") and oc.locator("#f-sp-strasse").count() == 0)
    oc.fill("#f-name", "Ohne Spalte"); oc.select_option("#f-sparte", "garten"); oc.fill("#f-lat", "47.24"); oc.fill("#f-lng", "8.84")
    oc.click("text=Baustelle speichern"); oc.wait_for_timeout(300)
    check("Alte DB: Baustelle wird trotzdem gespeichert (nur Hauptsparte)", oc.evaluate("window.__db.sites.some(s => s.name === 'Ohne Spalte' && s.sparte === 'garten' && !('weitere_sparten' in s))") and oc.locator("#modal").count() == 0)
    oc.click("#spartenBtn"); oc.select_option("#f-sparte", "tief"); oc.click("#spSave"); oc.wait_for_timeout(300)
    check("Alte DB: Hauptsparte aendern geht weiter", oc.evaluate("window.__db.sites.find(s => s.name === 'Ohne Spalte').sparte") == "tief" and oc.locator("#modal").count() == 0)
    check("Alte DB: ohne Tabelle drawings steht ein Hinweis, die Seite laeuft weiter", "Zeichnen braucht ein Datenbank-Update" in oc.inner_text("#detail"))
    ob = new_page(b, True); ob.add_init_script(SEED + "window.__db.session={user:{id:'u1',email:'chef@firma.test'}}; window.__db.noDrawCols=['breite','querschnitt'];")
    ob.goto(URL + "?modus=3d"); ob.wait_for_timeout(800)
    ob.click("#drawBtn"); ob.fill("#drawBreite", "7"); ob.click("#dk-strasse"); ob.evaluate("__mapClick(47.23, 8.83)"); ob.evaluate("__mapClick(47.231, 8.831)"); ob.click("#drawDone"); ob.wait_for_timeout(300)
    check("Alte DB: Strasse mit Breite ohne Spalte -> Hinweis, nichts gespeichert", "Datenbank-Update" in ob.inner_text("#toast") and len(ob.evaluate("window.__db.drawings")) == 0 and ob.locator("#drawBar").is_visible())
    ob.click("#drawCancel"); ob.click("#drawBtn"); ob.click("#dk-strasse"); ob.evaluate("__mapClick(47.23, 8.83)"); ob.evaluate("__mapClick(47.231, 8.831)"); ob.click("#drawDone"); ob.wait_for_timeout(300)
    check("Alte DB: Strasse ohne Breite wird gespeichert", len(ob.evaluate("window.__db.drawings")) == 1)
    ob.locator("#detail .drow", has_text="Strasse / Weg").locator("button", has_text="Bearbeiten").click(); ob.fill("#edNotiz", "Belag"); ob.click("#edSave"); ob.wait_for_timeout(300)
    check("Alte DB: Bearbeiten ohne Breite geht weiter", ob.evaluate("window.__db.drawings[0].notiz") == "Belag" and ob.locator("#modal").count() == 0)
    ob.locator("#detail .drow", has_text="Strasse / Weg").locator("button", has_text="Bearbeiten").click(); ob.click("#qs-rechts-add"); ob.click("#edSave"); ob.wait_for_timeout(300)
    check("Alte DB: Querschnitt ohne Spalte -> Hinweis zum Datenbank-Update", "Datenbank-Update" in ob.inner_text("#toast") and ob.locator("#modal").count() == 1)
    lv = new_page(b, True); lv.add_init_script(SEED + "window.__db.session={user:{id:'u1',email:'chef@firma.test'}};")
    lv.goto(URL + "?modus=3d"); lv.wait_for_timeout(800)
    lv.click("#drawBtn"); lv.click("#drawLeitBox summary"); lv.fill("#drawTiefe", "1.5"); lv.fill("#drawDurchmesser", "125"); lv.fill("#drawMaterial", "PE"); lv.click("#dk-meteor")
    lv.evaluate("__mapClick(47.23, 8.83)"); lv.evaluate("__mapClick(47.231, 8.831)"); lv.click("#drawDone"); lv.wait_for_timeout(300)
    dr = lv.evaluate("window.__db.drawings")
    check("Live Leitung: Meteorwasser mit Tiefe, Durchmesser, Material in der Datenbank", len(dr) == 1 and dr[0]["kind"] == "meteor" and dr[0]["tiefe"] == 1.5 and dr[0]["durchmesser"] == 125 and dr[0]["material"] == "PE", str(dr))
    lv.locator("#detail .drow", has_text="Meteorwasser").locator("button", has_text="Bearbeiten").click(); lv.fill("#edTiefe", "1.8"); lv.click("#edSave"); lv.wait_for_timeout(300)
    check("Live Leitung: Tiefe bearbeitet", lv.evaluate("window.__db.drawings[0].tiefe") == 1.8 and lv.locator("#modal").count() == 0)
    lv.evaluate("window.__db.drawings.push({id:'x9', site_id:'a', kind:'hecke', geom:{type:'LineString',coordinates:[[8.83,47.23],[8.831,47.231]]}, label:'', created_by:'u1', author:'Chef', created_at:new Date().toISOString()}); loadAll()"); lv.wait_for_timeout(400)
    lv.evaluate("updateDrawingRow(drawings.find(d => d.id === 'x9'), { tiefe:2 })"); lv.wait_for_timeout(300)
    check("Live Leitung: Tiefe an einer Hecke gibt es nicht (Seite schickt nichts Falsches)", lv.evaluate("window.__db.drawings.find(d => d.id === 'x9').tiefe") in (None, ))
    ol = new_page(b, True); ol.add_init_script(SEED + "window.__db.session={user:{id:'u1',email:'chef@firma.test'}}; window.__db.noDrawCols=['tiefe','durchmesser','material','werk'];")
    ol.goto(URL + "?modus=3d"); ol.wait_for_timeout(800)
    ol.click("#drawBtn"); ol.click("#drawLeitBox summary"); ol.fill("#drawTiefe", "1"); ol.click("#dk-wasser"); ol.evaluate("__mapClick(47.23, 8.83)"); ol.evaluate("__mapClick(47.231, 8.831)"); ol.click("#drawDone"); ol.wait_for_timeout(300)
    check("Alte DB: Leitung mit Tiefe ohne Spalte -> Hinweis, nichts gespeichert", "Datenbank-Update" in ol.inner_text("#toast") and len(ol.evaluate("window.__db.drawings")) == 0)
    ol.click("#drawCancel"); ol.click("#drawBtn"); ol.click("#dk-wasser"); ol.evaluate("__mapClick(47.23, 8.83)"); ol.evaluate("__mapClick(47.231, 8.831)"); ol.click("#drawDone"); ol.wait_for_timeout(300)
    check("Alte DB: Leitung ohne Tiefe wird gespeichert, Bearbeiten geht weiter", len(ol.evaluate("window.__db.drawings")) == 1)
    ol.locator("#detail .drow", has_text="Wasserleitung").locator("button", has_text="Bearbeiten").click(); ol.fill("#edNotiz", "alt"); ol.click("#edSave"); ol.wait_for_timeout(300)
    check("Alte DB: Notiz einer Leitung ohne die neuen Spalten aendern", ol.evaluate("window.__db.drawings[0].notiz") == "alt" and ol.locator("#modal").count() == 0, ol.inner_text("#toast"))
    pv = new_page(b, True); pv.add_init_script(SEED); pv.goto(URL + "?modus=leicht"); pv.wait_for_timeout(600)
    check("Passwort: im Login steht 'Passwort vergessen?' (grosser Knopf)", pv.locator("#forgotBtn").is_visible() and pv.evaluate("document.querySelector('#forgotBtn').getBoundingClientRect().height") >= 40)
    pv.fill("#aMail", "chef@firma.test"); pv.click("#forgotBtn")
    check("Passwort: Ansicht ohne Passwortfeld, E-Mail bleibt stehen, passender Knopf", pv.locator("#passRow").is_hidden() and pv.input_value("#aMail") == "chef@firma.test" and pv.inner_text("#authGo") == "Link zum Zurücksetzen senden" and pv.inner_text("#authTitle") == "Passwort vergessen" and pv.locator("#forgotBtn").is_hidden())
    pv.fill("#aMail", ""); pv.click("#authGo")
    check("Passwort: ohne E-Mail wird nichts gesendet", "E-Mail-Adresse" in pv.inner_text("#authMsg") and len(pv.evaluate("window.__db.resets")) == 0)
    pv.fill("#aMail", "chef@firma.test"); pv.click("#authGo"); pv.wait_for_timeout(300)
    msg_known = pv.inner_text("#authMsg")
    rs = pv.evaluate("window.__db.resets")
    check("Passwort: E-Mail-Anforderung geht an Supabase, mit Rueckkehr-Adresse dieser Seite", len(rs) == 1 and rs[0]["email"] == "chef@firma.test" and rs[0]["redirectTo"].endswith("index.html"), str(rs))
    pv.fill("#aMail", "gibtsnicht@firma.test"); pv.click("#authGo"); pv.wait_for_timeout(300)
    check("Passwort: gleiche Antwort fuer bekannte und unbekannte Adresse (man kann nicht erraten, wer ein Konto hat)", pv.inner_text("#authMsg") == msg_known and "unterwegs" in msg_known and "Spam" in msg_known, msg_known)
    pv.evaluate("window.__db.failReset = {message:'For security purposes, you can only request this after 60 seconds.', status:429}")
    pv.click("#authGo"); pv.wait_for_timeout(300)
    check("Passwort: zu schnell wiederholt -> verstaendliche Meldung", "eine Minute warten" in pv.inner_text("#authMsg"), pv.inner_text("#authMsg"))
    pv.click("#authToggle")
    check("Passwort: Zurueck zur Anmeldung zeigt wieder Passwortfeld und 'Passwort vergessen?'", pv.locator("#passRow").is_visible() and pv.locator("#forgotBtn").is_visible() and pv.inner_text("#authGo") == "Anmelden")
    pv.click("#authToggle")
    check("Passwort: Konto anlegen blendet 'Passwort vergessen?' aus", pv.locator("#forgotBtn").is_hidden() and pv.locator("#nameRow").is_visible())

    # Klick auf den Link in der Mail: zuerst neues Passwort, noch keine Daten
    rc = new_page(b, True); rc.add_init_script(SEED + "window.__db.session={user:{id:'u1',email:'chef@firma.test'}};")
    rc.goto(URL + "?modus=leicht#access_token=abc&refresh_token=def&type=recovery"); rc.wait_for_timeout(700)
    check("Passwort Link: zuerst 'Neues Passwort', E-Mail-Feld weg, kein Dashboard", rc.inner_text("#authTitle") == "Neues Passwort" and rc.locator("#auth").is_visible() and rc.locator("#mailRow").is_hidden() and rc.locator("#siteList .item").count() == 0 and rc.evaluate("sites.length") == 0)
    rc.fill("#aPass", "kurz"); rc.click("#authGo")
    check("Passwort Link: kurzes Passwort wird abgelehnt", "mindestens 8" in rc.inner_text("#authMsg") and rc.evaluate("window.__db.passwordChanges || 0") == 0)
    rc.fill("#aPass", "altes-passwort"); rc.click("#authGo"); rc.wait_for_timeout(300)
    check("Passwort Link: gleiches Passwort wie vorher wird mit klarer Meldung abgelehnt", "anders sein als das alte" in rc.inner_text("#authMsg") and rc.locator("#auth").is_visible(), rc.inner_text("#authMsg"))
    rc.fill("#aPass", "neues-passwort-1"); rc.click("#authGo"); rc.wait_for_timeout(700)
    check("Passwort Link: neues Passwort gespeichert, danach Dashboard mit Daten", rc.evaluate("window.__db.users['chef@firma.test'].password") == "neues-passwort-1" and rc.locator("#auth").is_hidden() and rc.locator("#siteList .item").count() == 1 and "Passwort geändert" in rc.inner_text("#toast"))
    rc.click("#logoutBtn"); rc.wait_for_timeout(300)
    rc.fill("#aMail", "chef@firma.test"); rc.fill("#aPass", "altes-passwort"); rc.click("#authGo"); rc.wait_for_timeout(400)
    check("Passwort: das alte Passwort geht danach nicht mehr", rc.locator("#auth").is_visible() and "stimmt nicht" in rc.inner_text("#authMsg"))
    rc.fill("#aPass", "neues-passwort-1"); rc.click("#authGo"); rc.wait_for_timeout(600)
    check("Passwort: mit dem neuen Passwort geht die Anmeldung", rc.locator("#auth").is_hidden() and rc.locator("#siteList .item").count() == 1)

    # Ereignis PASSWORD_RECOVERY (ohne Adresse mit Hash) und 'Später ändern'
    ev = new_page(b, True); ev.add_init_script(SEED); ev.goto(URL + "?modus=leicht"); ev.wait_for_timeout(500)
    ev.evaluate("window.__db.recoverAs('chef@firma.test')"); ev.wait_for_timeout(600)
    check("Passwort Ereignis: PASSWORD_RECOVERY zeigt ebenfalls zuerst 'Neues Passwort'", ev.inner_text("#authTitle") == "Neues Passwort" and ev.locator("#siteList .item").count() == 0)
    check("Passwort Ereignis: 'Später ändern' statt Passwort", ev.inner_text("#authToggle") == "Später ändern")
    ev.click("#authToggle"); ev.wait_for_timeout(600)
    check("Passwort Ereignis: 'Später ändern' führt ins Dashboard, Passwort bleibt wie es war", ev.locator("#auth").is_hidden() and ev.locator("#siteList .item").count() == 1 and ev.evaluate("window.__db.users['chef@firma.test'].password") == "altes-passwort")

    # Abgelaufener oder benutzter Link
    ex = new_page(b, True); ex.add_init_script(SEED); ex.goto(URL + "?modus=leicht#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired"); ex.wait_for_timeout(600)
    check("Passwort Link abgelaufen: verstaendliche Meldung und normale Anmeldung", "abgelaufen" in ex.inner_text("#authMsg") and ex.inner_text("#authTitle") == "Anmelden" and ex.locator("#forgotBtn").is_visible(), ex.inner_text("#authMsg"))
    d_demo = new_page(b, False); d_demo.goto(URL); d_demo.wait_for_timeout(500)
    check("Passwort: im Demo-Modus gibt es keine Anmeldung und keinen Knopf", d_demo.locator("#auth").is_hidden())

    # Tabellen am Handy (Demo-Daten)
    mt = new_page(b, False, 390, 800); mt.goto(URL + "?modus=leicht"); mt.wait_for_timeout(500)
    mt.click("#tablesBtn"); mt.wait_for_timeout(150)
    check("Handy: Tabellen als Karten, ohne seitliches Scrollen, Sortieren per Auswahl", mt.evaluate("document.documentElement.scrollWidth <= window.innerWidth") and mt.locator("#tblSort").is_visible() and not mt.locator("#tblSites thead").is_visible())
    mt.click("#tabMachines"); mt.wait_for_timeout(100)
    check("Handy: Maschinen-Tabelle ohne seitliches Scrollen", mt.evaluate("document.documentElement.scrollWidth <= window.innerWidth"))
    mt.select_option("#tblSort", "name:0"); mt.wait_for_timeout(50)
    mn = mt.locator("#tblMachines tbody tr td:nth-child(2)").all_inner_texts()
    check("Handy: Sortier-Auswahl sortiert (Name absteigend)", mn == mt.evaluate("a => a.slice().sort((x, y) => y.localeCompare(x, 'de'))", mn), str(mn[:3]))
    mt.click("#modal >> text=Schliessen")
    # Handy-Ansicht
    mob = new_page(b, True, 390, 800)
    mob.goto(URL + "?modus=leicht"); mob.wait_for_timeout(500)
    mob.fill("#aMail", "chef@firma.test"); mob.fill("#aPass", "x")
    check("Handy: Login ohne seitliches Scrollen", not mob.evaluate("document.documentElement.scrollWidth > window.innerWidth"))
    mob.evaluate("window.__db.users['chef@firma.test']={id:'u1',email:'chef@firma.test',password:'langes-passwort'};window.__db.profiles.push({id:'u1',email:'chef@firma.test',name:'Chef',role:'admin',approved:true});window.__db.sites.push({id:'a',name:'Testweg',sparte:'tief',lat:47.23,lng:8.83});window.__db.machines.push({id:'m',name:'Bagger',typ:'Bagger',sparte:'tief',site_id:'a',status:'running',reason:''});")
    mob.fill("#aPass", "langes-passwort"); mob.click("#authGo"); mob.wait_for_timeout(600)
    check("Handy: Dashboard ohne seitliches Scrollen", not mob.evaluate("document.documentElement.scrollWidth > window.innerWidth"))
    mob.click("#addSiteBtn")
    check("Handy: Formular ohne seitliches Scrollen", not mob.evaluate("document.documentElement.scrollWidth > window.innerWidth"))
    mob.screenshot(path="/tmp/" + os.path.basename(DIR + "/app_live_form_handy.png"))
    mob.click("#offerBox summary"); mob.fill("#f-offer", OFFERTE); mob.click("#offerGo"); mob.wait_for_timeout(400)
    check("Handy: Offerten-Vorschlag ohne seitliches Scrollen", not mob.evaluate("document.documentElement.scrollWidth > window.innerWidth") and mob.locator("#offerNeeds .offneed").count() == 4)
    check("Handy: Haekchen und Knoepfe im Offerten-Formular sind gross genug (mind. 22 px Haekchen, 40 px Knopf)", mob.evaluate("document.querySelector('#offerNeeds input[type=checkbox]').getBoundingClientRect().height") >= 22 and mob.evaluate("document.querySelector('#offerGo').getBoundingClientRect().height") >= 40, str(mob.evaluate("document.querySelector('#offerGo').getBoundingClientRect().height")))
    mob.screenshot(path="/tmp/" + os.path.basename(DIR + "/app_live_offerte_handy.png"))
    mob.click("#modal >> text=Schliessen")
    mob.locator('#detail .mrow button:has-text("Material fehlt")').first.click(); mob.wait_for_timeout(200)
    mob.fill("#matSearch", "kies")
    check("Handy: Materialauswahl ohne seitliches Scrollen", not mob.evaluate("document.documentElement.scrollWidth > window.innerWidth"))
    check("Handy: Treffer sind grosse Knoepfe (mindestens 40 px hoch)", mob.evaluate("document.querySelector('#matList .matrow button').getBoundingClientRect().height") >= 40)
    mob.screenshot(path="/tmp/" + os.path.basename(DIR + "/app_live_material_handy.png"))
    mob.click("#modal >> text=Schliessen")
    mob.screenshot(path="/tmp/" + os.path.basename(DIR + "/app_live_handy.png"), full_page=True)

    # ============================================================ MODI
    print("=== MODI (Leicht / 3D) ===")
    def raw_page(w, h, cores=8, mem=8, saved=None, stubs=False, urls=None):
        ctx = b.new_context(viewport={"width": w, "height": h}, screen={"width": w, "height": h})
        pg2 = ctx.new_page()
        pg2.on("pageerror", lambda e: errors.append(str(e)))
        if urls is not None: pg2.on("request", lambda r: urls.append(r.url))
        pg2.route("**/unpkg.com/**", lambda r: r.abort())
        pg2.route("**/config.js", lambda r: r.fulfill(body="window.APP_CONFIG={};", content_type="application/javascript"))
        init = "Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>%d});Object.defineProperty(navigator,'deviceMemory',{get:()=>%d});" % (cores, mem)
        if saved: init += "try{localStorage.setItem('modus','%s')}catch(e){}" % saved
        pg2.add_init_script(NO_RANDOM + init + (STUBS if stubs else ""))
        return pg2

    g = raw_page(1280, 800); g.goto(URL); g.wait_for_timeout(300)
    check("Modus: Computer (grosser Bildschirm, 8 Kerne) startet im 3D-Modus", g.evaluate("MODE") == "3d" and g.locator("#modeBtn").inner_text() == "Modus: 3D")
    g = raw_page(390, 800); g.goto(URL); g.wait_for_timeout(300)
    check("Modus: Handy (kleiner Bildschirm) startet im Leicht-Modus", g.evaluate("MODE") == "leicht" and g.evaluate("document.body.classList.contains('leicht')"))
    g = raw_page(1280, 800, cores=2); g.goto(URL); g.wait_for_timeout(300)
    check("Modus: Geraet mit 2 Kernen startet im Leicht-Modus", g.evaluate("MODE") == "leicht")
    g = raw_page(1280, 800, mem=2); g.goto(URL); g.wait_for_timeout(300)
    check("Modus: Geraet mit 2 GB Speicher startet im Leicht-Modus", g.evaluate("MODE") == "leicht")
    g = raw_page(390, 800, saved="3d"); g.goto(URL); g.wait_for_timeout(300)
    check("Modus: gespeicherte Wahl gewinnt gegen die Erkennung", g.evaluate("MODE") == "3d")
    g = raw_page(390, 800, saved="3d"); g.goto(URL + "?modus=leicht"); g.wait_for_timeout(300)
    check("Modus: Adresszusatz ?modus=leicht gewinnt gegen gespeicherte Wahl", g.evaluate("MODE") == "leicht")

    # Der Leicht-Modus laedt MapLibre gar nicht, der 3D-Modus schon
    urls = []
    g = raw_page(1280, 800, urls=urls); g.goto(URL + "?modus=leicht"); g.wait_for_timeout(600)
    check("Leicht: MapLibre wird nicht geladen, keine Karte", not any("maplibre" in u for u in urls) and g.evaluate("!!lmap") is False and g.locator("canvas").count() == 0)
    check("Leicht: Skizze mit Szenen ist da (5 Baustellen + Werkhof)", g.locator("#sites .site .scene").count() == 6, str(g.locator("#sites .site .scene").count()))
    urls3 = []
    g3 = raw_page(1280, 800, urls=urls3); g3.goto(URL + "?modus=3d"); g3.wait_for_timeout(600)
    check("3D: MapLibre wird erst im 3D-Modus angefordert", any("maplibre" in u for u in urls3))
    # Module: die Seite besteht aus normalen Skripten in public/js, Karte und 3D-Ansicht werden nur im Modus 3D nachgeladen
    mods = lambda us: sorted(set(u.rsplit("/", 1)[-1] for u in us if "/js/" in u))
    check("Module: Leicht laedt nur Basis, Datenbank, Zeichnungen, Oberflaeche und Start (keine Karte, kein 3D)",
          mods(urls) == ["basis.js", "datenbank.js", "oberflaeche.js", "start.js", "zeichnen.js"], str(mods(urls)))
    check("Module: 3D laedt Karte und Zeichnen auf der Karte, die 3D-Ansicht noch nicht",
          "karte.js" in mods(urls3) and "karte-zeichnen.js" in mods(urls3) and "drei.js" not in mods(urls3), str(mods(urls3)))
    check("Module: Leicht kennt keine Kartenfunktionen (nicht geladen)", g.evaluate("typeof initRealMap") == "undefined" and g.evaluate("typeof open3D") == "undefined")

    # Umschalten zur Laufzeit (mit Ersatz-Karte)
    m = raw_page(1280, 800, stubs=True); m.goto(URL + "?modus=3d"); m.wait_for_timeout(700)
    check("Wechsel: 3D zeigt die Karte mit 6 Baustellen", len(m.evaluate("__mapSites()")) == 6 and m.locator("#map.real").count() == 1)
    # Baustellen sind Teil der Karte: keine Kaertchen, Flaechen und Schrift als Kartenebenen, 3D-Haeuser
    ly = m.evaluate("Object.keys(__mapLayers)")
    check("Karte: Ebenen fuer 3D-Haeuser und Baustellen", all(k in ly for k in ["bauten", "site-fill", "site-line", "site-dot", "site-label"]), str(ly))
    check("Karte: 3D-Haeuser erst ab Strassen-Zoom", m.evaluate("__mapLayers.bauten.minzoom") >= 14 and m.evaluate("__mapLayers.bauten.type") == "fill-extrusion")
    check("Karte: keine Bild-Kaertchen mehr auf der Karte", m.locator("#lmap .site").count() == 0 and m.locator("#lmap .scene").count() == 0)
    check("Karte: Schrift waechst nicht mit dem Zoom (feste Groesse)", m.evaluate("__mapLayers['site-label'].layout['text-size']") == 12)
    check("Karte: kein Farbfilter mehr, Statusfarben der Baustellen genau wie sonst", m.evaluate("[...document.styleSheets].every(ss=>[...ss.cssRules].every(r=>!/maplibregl-canvas/.test(r.selectorText||'')||!/filter/.test(r.cssText)))") and set(x["color"] for x in m.evaluate("__mapSites()")) <= set(m.evaluate("['--ok','--wait','--bad','--off'].map(cssVar)")))
    ms = m.evaluate("__mapSites()")
    col = {}
    for x in ms: col.setdefault(x["status"], set()).add(x["color"])
    check("Karte: gleiche Statusfarbe fuer gleichen Status, unabhaengig von der Sparte", all(len(v) == 1 for v in col.values()), str(col))
    check("Karte: Sparte nur als Buchstabe in der Schrift", all(x["depot"] or re.match(r"^[GST]( [GST])* · ", x["label"]) for x in ms), str([x["label"] for x in ms]))
    check("Karte: keine Prozentzahl an den Baustellen", not any("%" in x["sub"] for x in ms))
    birk = next(x["id"] for x in ms if x["label"].endswith("Birkenweg"))
    m.evaluate("id => __mapClickSite(id)", birk); m.wait_for_timeout(200)
    check("Karte: Antippen einer Baustelle oeffnet die Details", m.locator("#detail strong").inner_text() == "Birkenweg" and next(x for x in m.evaluate("__mapSites()") if x["id"] == birk)["sel"] is True)
    m.evaluate("()=>{ const s=sites.find(x=>x.name==='Kanal Bahnhofstr.'); const mm=machines.find(x=>loc(x)===s.id); setMachine(mm,{status:'broken',reason:''}); }"); m.wait_for_timeout(1600)
    kb = next(x for x in m.evaluate("__mapSites()") if x["label"].endswith("Kanal Bahnhofstr."))
    blink = m.evaluate("JSON.stringify(__mapLayers['site-line'].paint['line-opacity'])")
    check("Karte: Stoerung -> Baustelle rot und Rand blinkt", kb["status"] == "broken" and kb["color"] == m.evaluate("cssVar('--bad')") and "broken" in blink, blink)
    kanal_sel = m.evaluate("()=>{ const s=sites.find(x=>x.name==='Kanal Bahnhofstr.'); selectSite(s.id); return s.id; }")
    m.wait_for_timeout(200)
    m.click("#modeBtn"); m.wait_for_timeout(300)
    check("Wechsel: auf Leicht -> Karte abgebaut, Skizze mit 6 Markern", m.evaluate("!!lmap") is False and m.locator("#lmap .lm").count() == 0 and m.locator("#sites .site").count() == 6 and m.locator("#map.real").count() == 0)
    check("Wechsel: Knopf zeigt Leicht, Wahl wird gemerkt", m.locator("#modeBtn").inner_text() == "Modus: Leicht" and m.evaluate("localStorage.getItem('modus')") == "leicht")
    check("Wechsel: Auswahl der Baustelle bleibt", m.locator("#detail strong").inner_text() == "Kanal Bahnhofstr.")
    m.click("#modeBtn"); m.wait_for_timeout(500)
    check("Wechsel: zurueck auf 3D -> Karte wieder da", m.evaluate("!!lmap") is True and len(m.evaluate("__mapSites()")) == 6)
    m.click("#modeBtn"); m.goto(URL); m.wait_for_timeout(500)
    check("Wechsel: nach Neuladen bleibt Leicht (gemerkt)", m.evaluate("MODE") == "leicht")

    # Leicht-Modus: bei vielen Baustellen werden Szenen erst beim Hinscrollen gezeichnet
    l = raw_page(390, 700, stubs=True); l.goto(URL + "?modus=leicht"); l.wait_for_timeout(500)
    l.evaluate("""(()=>{ for(let i=0;i<14;i++) sites.push({id:'z'+i,name:'Zusatz '+i,sparte:'tief',lat:47.2+i/100,lng:8.8}); render(); })()""")
    l.wait_for_timeout(300)
    ph = l.locator("#sites .site .scene-ph").count()
    check("Leicht: viele Baustellen -> Szenen ausserhalb des Bildschirms sind noch Platzhalter", ph > 0 and l.locator("#sites .site .scene:not(.scene-ph)").count() > 0, str(ph))
    for i in range(14):                                    # wie ein Mensch: schrittweise nach unten scrollen
        l.evaluate("window.scrollBy(0, 300)"); l.wait_for_timeout(150)
    l.wait_for_timeout(300)
    check("Leicht: nach dem Hinscrollen sind alle Szenen gezeichnet", l.locator("#sites .site .scene-ph").count() == 0, str(l.locator("#sites .site .scene-ph").count()))
    check("Leicht: Handy ohne seitliches Scrollen", not l.evaluate("document.documentElement.scrollWidth > window.innerWidth"))

    # ============================================================ 3D-Ansicht der Baustelle
    # Achtung: three.js ist hier ein Ersatz (stubs.js). Das prueft Aufbau, Zaehlung und Aufraeumen, nicht das echte Bild.
    print("=== MASCHINEN UND ZEICHNUNGEN AUF DER KARTE ===")
    z = raw_page(1280, 800, stubs=True); z.goto(URL + "?modus=3d"); z.wait_for_timeout(900)
    mf = z.evaluate("__mapData.machines.features.map(f => f.properties)")
    check("Karte: jede Maschine steht auf der Karte", len(mf) == z.evaluate("machines.length"), str(len(mf)))
    check("Karte: Maschinenbild nach Art und Status (z. B. Bagger laeuft)", any(x["img"] == "mi-bagger-running" for x in mf) and all(x["img"].startswith("mi-") for x in mf))
    imgs = z.evaluate("Object.keys(__mapImages)")
    check("Karte: Bilder fuer alle Arten und Status und der Baum sind geladen", "baum" in imgs and "mi-bagger-broken" in imgs and len([i for i in imgs if i.startswith("mi-")]) == 44, str(len(imgs)))
    check("Karte: Maschinenbild ist ein echtes Bild (64 px)", z.evaluate("__mapImages['mi-walze-running'].naturalWidth") == 64)
    z.evaluate("(()=>{ const m = machines.find(x => x.name === 'Radlader 1'); setMachine(m, { status:'broken', reason:'' }); const w = machines.find(x => x.name === 'Walze 1'); setMachine(w, { status:'waiting', reason:'Diesel fehlt' }); })()")
    z.wait_for_timeout(200)
    mf = {x["label"].split("\n")[0]: x for x in z.evaluate("__mapData.machines.features.map(f => f.properties)")}
    check("Karte: defekte Maschine mit Wort 'Defekt' und rotem Bild", mf["Radlader 1"]["label"] == "Radlader 1\nDefekt" and mf["Radlader 1"]["img"] == "mi-lader-broken")
    check("Karte: wartende Maschine nennt den Grund", mf["Walze 1"]["label"] == "Walze 1\nDiesel fehlt" and mf["Walze 1"]["img"] == "mi-walze-waiting")
    check("Karte: Werkhof-Maschinen stehen beim Werkhof", mf["Bagger 2"]["site"] == "depot")
    z.wait_for_timeout(800)
    check("Karte: defekte Maschine blinkt (Deckkraft wechselt)", "broken" in z.evaluate("JSON.stringify(__mapLayers['mach-icon'].paint['icon-opacity'])"))
    z.evaluate("__mapClickFeature({ id:'4', site:'s2' })"); z.wait_for_timeout(100)
    check("Karte: Antippen einer Maschine oeffnet ihre Baustelle", z.locator("#detail strong").first.inner_text() == "Umfahrung Nord")
    # Zeichnungen aus der Demo
    df = z.evaluate("__mapData.drawings.features.map(f => f.properties)")
    check("Zeichnen: Demo-Zeichnungen auf der Karte (ohne Baustellenbereich)", len(df) == 5 and not any(x["kind"] == "bereich" for x in df), str([x["kind"] for x in df]))
    kreisel = [f for f in z.evaluate("__mapData['site-areas'].features") if f["properties"]["site"] == "s5"]
    check("Zeichnen: gezeichneter Baustellenbereich ersetzt den Kreis", len(kreisel) == 1 and len(kreisel[0]["geometry"]["coordinates"][0]) == 5)
    check("Zeichnen: Linienfarben sind keine Statusfarben", not (set(x["color"] for x in df) & set(z.evaluate("['--ok','--wait','--bad','--off'].map(cssVar)"))))
    check("Zeichnen: Laenge aus der Zeichnung (0,001 Grad Breite = ca. 110 m)", z.evaluate("drawingMeasure({ geom:{ type:'LineString', coordinates:[[8.8,47.2],[8.8,47.201]] } })") == "ca. 110 m")
    check("Zeichnen: Flaeche aus der Zeichnung (20 m x 10 m = ca. 200 m²)", z.evaluate("(()=>{ const kx = 111320*Math.cos(47.2*Math.PI/180), ky = 110574; const a=[8.8,47.2], b=[8.8+20/kx,47.2], c=[8.8+20/kx,47.2+10/ky], d=[8.8,47.2+10/ky]; return drawingMeasure({ geom:{ type:'Polygon', coordinates:[[a,b,c,d,a]] } }); })()") == "ca. 200 m²")
    z.evaluate("selectSite('s3')"); z.wait_for_timeout(100)
    check("Zeichnen: Liste in der Baustelle mit Laenge, Zeichner und Warnhinweis zu Leitungen", "Abwasser · DN 300" in z.inner_text("#detail") and "ca. " in z.inner_text("#detail") and "gezeichnet von Demo" in z.inner_text("#detail") and "ersetzen keinen Werkleitungsplan" in z.inner_text("#detail"))
    z.click("#drawBtn"); z.fill("#drawLabel", "DN 100"); z.click("#dk-gas"); z.wait_for_timeout(100)
    check("Zeichnen: Leiste sichtbar, Fertig erst ab 2 Punkten", z.locator("#drawBar").is_visible() and z.locator("#modal").count() == 0 and z.locator("#drawDone").is_disabled())
    z.evaluate("__mapClick(47.2258, 8.8205)"); z.wait_for_timeout(50)
    check("Zeichnen: Tippen auf die Karte setzt einen Punkt (Vorschau), waehlt keine Baustelle", z.evaluate("__mapData['draw-preview'].features.length") == 1 and z.locator("#drawDone").is_disabled() and z.evaluate("selected") == "s3")
    z.click("#drawUndo"); z.wait_for_timeout(50)
    check("Zeichnen: letzten Punkt zuruecknehmen", z.evaluate("__mapData['draw-preview'].features.length") == 0 and z.locator("#drawUndo").is_disabled())
    for la, ln in [(47.2258, 8.8205), (47.2260, 8.8212), (47.2263, 8.8220)]: z.evaluate("([a, b]) => __mapClick(a, b)", [la, ln])
    z.click("#drawDone"); z.wait_for_timeout(100)
    gas = z.evaluate("drawings.filter(d => d.kind === 'gas')")
    check("Zeichnen: Gasleitung mit 3 Punkten und Bezeichnung gespeichert", len(gas) == 1 and len(gas[0]["geom"]["coordinates"]) == 3 and gas[0]["label"] == "DN 100" and gas[0]["site"] == "s3" and not z.locator("#drawBar").is_visible())
    check("Zeichnen: erscheint in Liste, Karte und Protokoll", "Gasleitung · DN 100" in z.inner_text("#detail") and any(x["kind"] == "gas" for x in z.evaluate("__mapData.drawings.features.map(f => f.properties)")) and "Gezeichnet: Gasleitung DN 100" in z.inner_text("#log"))
    # Strasse mit Zustand, Notiz und Fahrtrichtung, danach bearbeiten
    z.click("#drawBtn"); z.select_option("#drawZustandSel", "neu"); z.fill("#drawNote", "Belag 2027"); z.click("#dk-strasse"); z.wait_for_timeout(100)
    for la, ln in [(47.2250, 8.8200), (47.2250, 8.8210), (47.2250, 8.8220)]: z.evaluate("([a, b]) => __mapClick(a, b)", [la, ln])
    check("Strasse: nach dem Zeichnen ist die Fahrtrichtung waehlbar", z.inner_text("#dir-hin") == "Einbahn Richtung Osten" and z.inner_text("#dir-her") == "Einbahn Richtung Westen" and z.inner_text("#dir-beide") == "Beide Richtungen")
    z.click("#dir-hin"); z.click("#drawDone"); z.wait_for_timeout(100)
    st = z.evaluate("drawings.filter(d => d.kind === 'strasse' && d.site === 's3')")
    check("Strasse: neu, mit Fahrtrichtung und Notiz gespeichert", len(st) == 1 and st[0]["zustand"] == "neu" and st[0]["richtung"] == "hin" and st[0]["notiz"] == "Belag 2027", str(st))
    check("Strasse: Liste nennt Zustand, Richtung und Notiz", "Strasse / Weg · neu · Einbahn Richtung Osten" in z.inner_text("#detail") and "Notiz: Belag 2027" in z.inner_text("#detail"))
    sp = [x for x in z.evaluate("__mapData.drawings.features.map(f => f.properties)") if x["kind"] == "strasse" and x["site"] == "s3"]
    check("Strasse: Karte zeigt Pfeile in Fahrtrichtung und nennt 'neu'", len(sp) == 1 and sp[0]["dir"] == 1 and "neu" in sp[0]["text"] and z.evaluate("__mapLayers['dr-dir'].layout['symbol-placement']") == "line")
    sid = st[0]["id"]
    z.click("#ed-" + sid); z.wait_for_timeout(50)
    check("Bearbeiten: Fenster zeigt die Angaben der Zeichnung", z.input_value("#edZustand") == "neu" and z.input_value("#edRichtung") == "hin" and z.input_value("#edNotiz") == "Belag 2027" and z.input_value("#edKind") == "strasse")
    z.fill("#edLabel", "Zufahrt <b>Nord</b>"); z.select_option("#edZustand", "bestand"); z.select_option("#edRichtung", "her"); z.click("#edSave"); z.wait_for_timeout(100)
    check("Bearbeiten: Bezeichnung, Zustand und Richtung geaendert (nur als Text)", "Strasse / Weg · bestehend · Einbahn Richtung Westen · Zufahrt <b>Nord</b>" in z.inner_text("#detail") and z.locator("#detail b").count() == 0 and "Zeichnung geändert" in z.inner_text("#log"))
    z.click("#ed-" + sid); z.select_option("#edKind", "wasser"); z.wait_for_timeout(50)
    check("Bearbeiten: Fahrtrichtung gibt es nur bei Strassen", not z.locator("#edRichtung").is_visible())
    z.click("#edSave"); z.wait_for_timeout(100)
    w2 = z.evaluate("id => drawings.find(d => d.id === id)", sid)
    check("Bearbeiten: Art wechseln (Strasse -> Wasserleitung), Richtung faellt weg", w2["kind"] == "wasser" and w2["richtung"] == "beide" and len(w2["geom"]["coordinates"]) == 3, str(w2))
    # Verlauf aendern: Punkt antippen, neue Stelle antippen
    z.click("#ed-" + sid); z.click("#edGeom"); z.wait_for_timeout(100)
    check("Verlauf aendern: Leiste offen, alte Linie auf der Karte ausgeblendet", z.locator("#drawBar").is_visible() and "Bearbeiten" in z.inner_text("#drawText") and z.inner_text("#drawDone") == "Speichern"
          and not any(f["properties"]["id"] == sid for f in z.evaluate("__mapData.drawings.features")) and z.evaluate("__mapData['draw-preview'].features.filter(f => f.geometry.type === 'Point').length") == 3)
    z.evaluate("__mapClick(47.2250, 8.8210)"); z.wait_for_timeout(50)
    check("Verlauf aendern: angetippter Punkt ist markiert, 'Punkt loeschen' moeglich", z.evaluate("drawState.sel") == 1 and z.locator("#drawDel").is_visible() and any(f["properties"].get("sel") for f in z.evaluate("__mapData['draw-preview'].features")))
    z.evaluate("__mapClick(47.2256, 8.8210)"); z.wait_for_timeout(50)
    check("Verlauf aendern: zweiter Tipp verschiebt den Punkt", z.evaluate("drawState.pts[1][1]") == 47.2256 and z.evaluate("drawState.pts.length") == 3 and z.evaluate("drawState.sel") == -1)
    z.click("#drawUndo"); z.wait_for_timeout(50)
    check("Verlauf aendern: Schritt zurueck", z.evaluate("drawState.pts[1][1]") == 47.2250 and z.locator("#drawUndo").is_disabled())
    z.evaluate("__mapClick(47.2250, 8.8210)"); z.evaluate("__mapClick(47.2258, 8.8211)"); z.evaluate("__mapClick(47.2250, 8.8230)"); z.wait_for_timeout(50)
    check("Verlauf aendern: Tipp daneben haengt einen Punkt an", z.evaluate("drawState.pts.length") == 4)
    z.evaluate("__mapClick(47.2250, 8.8200)"); z.click("#drawDel"); z.wait_for_timeout(50)
    check("Verlauf aendern: markierten Punkt loeschen", z.evaluate("drawState.pts.length") == 3 and z.evaluate("drawState.pts[0][1]") == 47.2258)
    z.click("#drawDone"); z.wait_for_timeout(100)
    w3 = z.evaluate("id => drawings.find(d => d.id === id)", sid)
    check("Verlauf aendern: gespeichert, Angaben bleiben, Linie wieder auf der Karte", w3["geom"]["coordinates"] == [[8.8211, 47.2258], [8.8220, 47.2250], [8.8230, 47.2250]] and w3["kind"] == "wasser" and w3["zustand"] == "bestand"
          and any(f["properties"]["id"] == sid for f in z.evaluate("__mapData.drawings.features")) and not z.locator("#drawBar").is_visible(), str(w3["geom"]))
    z.click("#ed-" + sid); z.click("#edGeom"); z.evaluate("__mapClick(47.2258, 8.8211)"); z.evaluate("__mapClick(47.2300, 8.8300)"); z.click("#drawCancel"); z.wait_for_timeout(50)
    check("Verlauf aendern: Abbrechen laesst die Zeichnung, wie sie war", z.evaluate("id => drawings.find(d => d.id === id).geom.coordinates[0][1]", sid) == 47.2258 and any(f["properties"]["id"] == sid for f in z.evaluate("__mapData.drawings.features")))
    z.evaluate("id => deleteDrawing(drawings.find(d => d.id === id))", sid); z.wait_for_timeout(50)
    z.click("#drawBtn"); z.click("#dk-baum")
    for la, ln in [(47.2257, 8.8210), (47.2259, 8.8214)]: z.evaluate("([a, b]) => __mapClick(a, b)", [la, ln])
    check("Zeichnen: Baum braucht nur einen Tipp, jeder Tipp ein Baum", not z.locator("#drawDone").is_disabled() and "2 × Baum" in z.inner_text("#drawText"))
    z.click("#drawDone"); z.wait_for_timeout(100)
    check("Zeichnen: zwei Baeume gespeichert", z.evaluate("drawings.filter(d => d.kind === 'baum' && d.site === 's3').length") == 2)
    z.click("#drawBtn"); z.click("#dk-bereich")
    for la, ln in [(47.2254, 8.8200), (47.2254, 8.8225), (47.2264, 8.8225)]: z.evaluate("([a, b]) => __mapClick(a, b)", [la, ln])
    check("Zeichnen: Flaeche zeigt Vorschau als Flaeche ab 3 Punkten", any(f["geometry"]["type"] == "Polygon" for f in z.evaluate("__mapData['draw-preview'].features")))
    z.click("#drawDone"); z.wait_for_timeout(100)
    kanal = [f for f in z.evaluate("__mapData['site-areas'].features") if f["properties"]["site"] == "s3"]
    check("Zeichnen: Baustellenbereich ersetzt den Kreis der Baustelle", len(kanal) == 1 and len(kanal[0]["geometry"]["coordinates"][0]) == 4)
    z.click("#drawBtn"); z.click("#dk-strom"); z.evaluate("__mapClick(47.2258, 8.8205)"); z.click("#drawCancel"); z.wait_for_timeout(50)
    check("Zeichnen: Abbrechen speichert nichts", z.evaluate("drawings.filter(d => d.kind === 'strom').length") == 0 and not z.locator("#drawBar").is_visible() and z.evaluate("__mapData['draw-preview'].features.length") == 0)
    z.click("#drawBtn"); z.click("#dk-kabel"); z.keyboard.press("Escape"); z.wait_for_timeout(50)
    check("Zeichnen: Escape bricht ab", not z.locator("#drawBar").is_visible())
    z.evaluate("filter.clear(); filter.add('garten'); render();"); z.wait_for_timeout(50)
    check("Zeichnen: Sparten-Filter blendet Zeichnungen anderer Baustellen ab", all(x["dim"] for x in z.evaluate("__mapData.drawings.features.map(f => f.properties)") if x["site"] == "s3"))
    z.evaluate("filter.clear(); render();")
    row = z.locator("#detail .drow", has_text="Gasleitung · DN 100")
    row.locator("button.danger").click(); row.locator("button.danger").click(); z.wait_for_timeout(100)
    check("Zeichnen: Loeschen mit zwei Tipps", z.evaluate("drawings.filter(d => d.kind === 'gas').length") == 0 and "Zeichnung gelöscht: Gasleitung · DN 100" in z.inner_text("#log"))
    z.evaluate("drawings.push({ id:'x1', site:'s3', kind:'hecke', geom:{ type:'LineString', coordinates:[[8.82,47.22],[8.821,47.221]] }, label:'<img src=x onerror=window.__xss3=1>', by:'<b>Hack</b>', createdBy:'x', at:'2026-01-01' }); render();"); z.wait_for_timeout(100)
    check("Zeichnen: Bezeichnung und Name nur als Text", z.evaluate("window.__xss3") is None and "<img src=x" in z.inner_text("#detail") and "<b>Hack</b>" in z.inner_text("#detail"))
    # ---- Karte hell / dunkel
    check("Karte: startet hell wie Google Maps (Strassen weiss, Grund hell)", ["background", "background-color", "#eceef1"] in z.evaluate("__paints") and ["highway_minor", "line-color", "#ffffff"] in z.evaluate("__paints") and z.input_value("#themeSel") == "hell")
    fits = z.evaluate("window.__fits || 0")
    z.select_option("#themeSel", "dunkel"); z.wait_for_timeout(500)
    check("Karte: Schalter auf dunkel, Strassen deutlich heller als der Grund, Wahl gemerkt", ["background", "background-color", "#121a22"] in z.evaluate("__paints") and ["highway_minor", "line-color", "#5d6b7c"] in z.evaluate("__paints") and z.evaluate("localStorage.getItem('karte')") == "dunkel" and z.input_value("#themeSel") == "dunkel")
    check("Karte: nach dem Wechsel sind Baustellen, Maschinen und Zeichnungen wieder da, Ausschnitt bleibt", all(k in z.evaluate("Object.keys(__mapLayers)") for k in ["site-fill", "mach-3d", "dr-ern-full"]) and z.evaluate("window.__fits || 0") == fits and z.evaluate("mapReady") is True)
    z.select_option("#themeSel", "luftbild"); z.wait_for_timeout(500)
    lb = z.evaluate("__mapLayers")
    check("Karte: Luftbild von swisstopo mit Quellenangabe, unter den Namen, ohne Relief und 3D-Haeuser", "luftbild" in lb and lb["luftbild"]["type"] == "raster" and "swissimage" in z.evaluate("__mapSrc.luftbild.tiles[0]") and "swisstopo" in z.evaluate("__mapSrc.luftbild.attribution") and "relief" not in lb and "bauten" not in lb and z.evaluate("localStorage.getItem('karte')") == "luftbild")
    check("Karte: auf dem Luftbild sind Baustellen, Maschinen und Zeichnungen da", all(k in lb for k in ["site-fill", "mach-3d", "mach-icon", "dr-ern-full", "dr-leitung"]))
    z.select_option("#themeSel", "hell"); z.wait_for_timeout(500)
    check("Karte: zurueck auf hell", z.evaluate("localStorage.getItem('karte')") == "hell" and z.input_value("#themeSel") == "hell" and "luftbild" not in z.evaluate("Object.keys(__mapLayers)") and "relief" in z.evaluate("Object.keys(__mapLayers)"))

    # ---- Maschinen als 3D-Modelle
    m3 = z.evaluate("__mapData.machines3d.features.map(f => Object.assign({ type:f.geometry.type, n:(f.geometry.coordinates[0] || []).length }, f.properties))")
    parts = [x for x in m3 if x.get("part")]; rings = [x for x in m3 if x.get("ring")]
    bag = [x for x in parts if x["mid"] == "1"]
    check("3D-Karte: jede Maschine hat ein Modell aus Bloecken und einen Ring am Boden", len(rings) == z.evaluate("machines.length") and len(bag) == z.evaluate("MACH3D.bagger.length") and len(bag) >= 10 and all(x["type"] == "Polygon" and x["n"] == 5 for x in parts))
    check("3D-Karte: echte Groessen (Bagger etwa 3 m hoch, nichts ueber 3.5 m)", 3.0 <= max(x["top"] for x in bag) <= 3.3 and all(0 <= x["base"] < x["top"] <= 3.5 for x in parts))
    statusc = set(z.evaluate("['--ok','--wait','--bad','--off'].map(cssVar)"))
    check("3D-Karte: Modelle neutral, Status nur im Ring (Statusfarbe)", not (set(x["color"] for x in parts) & statusc) and all(x["color"] == z.evaluate("s => cssVar(STATUS_VAR[s])", x["status"]) for x in rings))
    ly = z.evaluate("__mapLayers")
    check("3D-Karte: nah Modelle und Schrift, weiter weg Bilder", ly["mach-3d"]["type"] == "fill-extrusion" and ly["mach-3d"]["minzoom"] >= 16 and ly["mach-icon"]["maxzoom"] == 17.5 and ly["mach-label"]["minzoom"] == 17.5)
    lab = ly["mach-label"]["layout"]
    check("3D-Karte: Schrift steht ueber dem Modell (Abstand waechst mit dem Zoom, je Maschinenart)", lab["text-anchor"] == "bottom" and "lift" in json.dumps(lab["text-radial-offset"]) and "zoom" in json.dumps(lab["text-radial-offset"])
          and z.evaluate("machLift('bagger') > machLift('mini') && machLift('mini') > machLift('platte') && machLift('platte') > 0"))
    check("3D-Karte: defekte Maschinen liegen obenauf und ihre Schrift hat Vorrang", ly["mach-icon"]["layout"]["symbol-sort-key"] == ["get", "rank"] and "rank" in json.dumps(lab["symbol-sort-key"])
          and z.evaluate("STATUS_RANK.broken > STATUS_RANK.waiting && STATUS_RANK.waiting > STATUS_RANK.running"))
    # Gelaende: steht die Kamera nach dem Laden falsch (Hoehendaten kamen zu spaet), wird die Hoehe einmal nachgefuehrt
    z.evaluate("window.__eases = []; window.__terrainDiff = 420; set3D(true, true); (__mapHandlers.idle || []).forEach(f => f());")
    e1 = z.evaluate("window.__eases")
    z.evaluate("window.__eases = []; window.__terrainDiff = 0; (__mapHandlers.idle || []).forEach(f => f());")
    check("3D-Karte: Gelaende-Hoehe wird nachgefuehrt, wenn sie nicht stimmt (sonst bleibt die Karte nah leer)", len(e1) == 1 and e1[0].get("duration") == 0 and "center" in e1[0] and z.evaluate("window.__eases.length") == 0, str(e1))
    z.evaluate("window.__eases = []; set3D(true, true)")
    check("3D-Karte: nach Kartenart-Wechsel bleibt der Blickwinkel (keine Kamerafahrt)", z.evaluate("window.__eases.length") == 0)
    z.evaluate("(()=>{ const m = machines.find(x => x.name === 'Bagger 1'); setMachine(m, { status:'broken', reason:'' }); })()"); z.wait_for_timeout(900)
    check("3D-Karte: Ring der defekten Maschine blinkt", "broken" in z.evaluate("JSON.stringify(__mapLayers['mach-ring'].paint['line-opacity'])") and any(x["status"] == "broken" and x["mid"] == "1" for x in z.evaluate("__mapData.machines3d.features.map(f => f.properties)") if x.get("ring")))
    z.evaluate("__mapClickFeature({ mid:'1', site:'s3' })"); z.wait_for_timeout(150)
    pop = z.inner_text("#stubPopup") if z.locator("#stubPopup").count() else ""
    check("3D-Karte: Antippen zeigt Fenster mit Name, Art, Status und Baustelle", "Bagger 1" in pop and "Bagger" in pop and "Defekt" in pop and "Baustelle: Kanal Bahnhofstr." in pop and "nicht der echte Standort" in pop, pop.replace("\n", " | "))
    check("3D-Karte: Antippen oeffnet die Baustelle und markiert die Maschine", z.evaluate("selected") == "s3" and "Bagger 1" in z.locator("#detail .mrow.hl").inner_text())
    z.evaluate("(()=>{ const m = machines.find(x => x.name === 'Bagger 1'); setMachine(m, { status:'running', reason:'' }); })()"); z.wait_for_timeout(200)
    check("3D-Karte: Fenster zeigt den neuen Status live", "Läuft" in z.inner_text("#stubPopup") and "Defekt" not in z.inner_text("#stubPopup"))
    z.evaluate("selectSite('s1')"); z.click("#popGo"); z.wait_for_timeout(100)
    check("3D-Karte: Knopf im Fenster geht zur Baustelle", z.evaluate("selected") == "s3")
    z.evaluate("(()=>{ const m = machines.find(x => x.name === 'Dumper 1'); m.name = '<img src=x onerror=window.__xss4=1>'; render(); showMachinePopup(m); })()"); z.wait_for_timeout(100)
    check("3D-Karte: Name im Fenster nur als Text", z.evaluate("window.__xss4") is None and "<img src=x" in z.inner_text("#stubPopup"))
    z.evaluate("(()=>{ const m = machines.find(x => x.name.indexOf('<img') === 0); m.name = 'Dumper 1'; render(); })()")
    z.evaluate("filter.clear(); filter.add('garten'); render();"); z.wait_for_timeout(50)
    check("3D-Karte: Sparten-Filter graut fremde Maschinen aus", all(x["color"] == "#4b525b" for x in z.evaluate("__mapData.machines3d.features.map(f => f.properties)") if x.get("part") and x["mid"] == "1"))
    z.evaluate("filter.clear(); render();")
    # Tabelle -> Karte fliegt zur Maschine
    z.click("#tablesBtn"); z.click("#tabMachines"); z.wait_for_timeout(100)
    z.locator('#tblMachines tbody tr:has(td:nth-child(2) strong:text-is("Walze 1"))').click(); z.wait_for_timeout(200)
    wpos = z.evaluate("machinePositions().get(String(machines.find(x => x.name === 'Walze 1').id)).pos.join(',')")
    check("Tabelle: Maschine antippen fliegt auf der Karte zu ihr und zeigt das Fenster", z.evaluate("window.__fly") == wpos and "Walze 1" in z.inner_text("#stubPopup") and z.locator("#modal").count() == 0 and z.evaluate("selected") == "s2")

    # ---- Strasse erneuern: Linie folgt dem Strassennetz der Kartendaten
    z.evaluate("""window.__mapRoads = [
      { properties:{ class:'minor' }, geometry:{ type:'LineString', coordinates:[[8.8400,47.2300],[8.8420,47.2300],[8.8440,47.2300],[8.8460,47.2300]] } },
      { properties:{ class:'minor' }, geometry:{ type:'LineString', coordinates:[[8.8440,47.2280],[8.8440,47.2300],[8.8440,47.2320]] } },
      { properties:{ class:'rail' }, geometry:{ type:'LineString', coordinates:[[8.8405,47.2290],[8.8405,47.2315],[8.8440,47.2315]] } },
      { properties:{ class:'minor' }, geometry:{ type:'MultiLineString', coordinates:[[[8.8400,47.2400],[8.8460,47.2400]]] } }
    ];""")
    z.evaluate("selectSite('s3')"); z.click("#drawBtn"); z.click("#dk-erneuern"); z.wait_for_timeout(50)
    z.evaluate("__mapClick(47.23001, 8.8405)"); z.wait_for_timeout(50)
    check("Erneuern: erster Tipp, Ende fehlt noch", "Jetzt das Ende antippen" in z.inner_text("#drawText") and z.locator("#drawDone").is_disabled())
    z.evaluate("__mapClick(47.2315, 8.84402)"); z.wait_for_timeout(50)
    path = z.evaluate("drawState.pts")
    check("Erneuern: Linie folgt der Strasse um die Ecke (auf die Strasse gezogen, ueber die Kreuzung)", path[0] == [8.8405, 47.23] and [8.844, 47.23] in path and abs(path[-1][0] - 8.844) < 1e-9 and abs(path[-1][1] - 47.2315) < 1e-9, str(path))
    check("Erneuern: Bahn wird nicht als Strasse benutzt", not any(abs(p[0] - 8.8405) < 1e-9 and p[1] > 47.2301 for p in path))
    exp_len = z.evaluate("drawingMeasure({ geom:{ type:'LineString', coordinates:drawState.pts } })")
    check("Erneuern: Laenge angezeigt, Fertig moeglich", exp_len in z.inner_text("#drawText") and exp_len == "ca. 430 m" and not z.locator("#drawDone").is_disabled(), exp_len)
    check("Erneuern: Seiten nach Fahrtrichtung waehlbar (Rechtsverkehr: links = Gegenrichtung)", z.inner_text("#side-links") == "Nur Fahrtrichtung Westen" and z.inner_text("#side-rechts") == "Nur Fahrtrichtung Osten" and "on" in z.get_attribute("#side-beide", "class"))
    z.click("#side-links"); z.wait_for_timeout(50)
    band = [f["properties"] for f in z.evaluate("__mapData['draw-preview'].features") if f["geometry"]["type"] == "LineString"]
    check("Erneuern: Vorschau zeigt nur die gewaehlte Seite (halbe Breite, versetzt)", band and band[0]["band"] is True and band[0]["w"] == 0.5 and band[0]["off"] == -1)
    z.evaluate("__mapClick(47.2319, 8.84401)"); z.wait_for_timeout(50)
    check("Erneuern: weiterer Tipp verlaengert der Strasse entlang", abs(z.evaluate("drawState.pts")[-1][1] - 47.2319) < 1e-9)
    z.click("#drawUndo"); z.wait_for_timeout(50)
    check("Erneuern: zuruecknehmen entfernt den letzten Tipp", abs(z.evaluate("drawState.pts")[-1][1] - 47.2315) < 1e-9 and z.evaluate("drawState.taps.length") == 2)
    z.click("#drawDone"); z.wait_for_timeout(100)
    ern = z.evaluate("drawings.filter(d => d.kind === 'erneuern')")
    check("Erneuern: gespeichert mit Seite und der Linie entlang der Strasse", len(ern) == 1 and ern[0]["seite"] == "links" and ern[0]["geom"]["coordinates"] == path)
    check("Erneuern: Liste und Karte nennen 'nur Fahrtrichtung Westen'", "Strasse erneuern · nur Fahrtrichtung Westen" in z.inner_text("#detail") and any(x["kind"] == "erneuern" and x["w"] == 0.5 and x["off"] == -1 and "nur Fahrtrichtung Westen" in x["text"] for x in z.evaluate("__mapData.drawings.features.map(f => f.properties)")))
    rd = z.evaluate("JSON.stringify(['road-dir-one', 'road-dir-hin', 'road-dir-her', 'dr-ern-dir'].map(k => __mapLayers[k] || null))")
    rd = json.loads(rd)
    check("Karte: Pfeile in Fahrtrichtung auf den Strassen (Einbahn in der Mitte, sonst je Richtung rechts)", all(rd[:3]) and all(x["type"] == "symbol" and x["source-layer"] == "transportation" and x["layout"]["symbol-placement"] == "line" for x in rd[:3])
          and "oneway" in json.dumps(rd[0]["filter"]) and rd[2]["layout"]["icon-rotate"] == 180 and "icon-rotate" not in rd[1]["layout"] and z.evaluate("__mapImages.indexOf ? __mapImages.indexOf('pfeil') >= 0 : !!__mapImages.pfeil"))
    check("Erneuern: Pfeile auf dem Band zeigen die betroffene Fahrtrichtung", rd[3] and rd[3]["layout"]["icon-image"] == "pfeil-ern" and "off" in json.dumps(rd[3]["layout"]["icon-rotate"]) and "erneuern" in json.dumps(rd[3]["filter"]))
    # Ebenen: Tabelle mit Schaltern, Zeichen aus OpenStreetMap (Overpass wird im Test ersetzt)
    osm_calls = []
    OSM = {"elements": [
        {"type": "node", "id": 1, "lat": 47.2260, "lon": 8.8210, "tags": {"highway": "crossing", "crossing": "zebra"}},
        {"type": "node", "id": 2, "lat": 47.2261, "lon": 8.8212, "tags": {"highway": "traffic_signals"}},
        {"type": "node", "id": 3, "lat": 47.2262, "lon": 8.8214, "tags": {"highway": "bus_stop", "name": "<b>Bahnhof</b>"}},
        {"type": "way", "id": 4, "center": {"lat": 47.2263, "lon": 8.8216}, "tags": {"highway": "residential", "maxspeed": "30"}},
        {"type": "way", "id": 5, "center": {"lat": 47.2264, "lon": 8.8218}, "tags": {"highway": "residential", "maxspeed": "signals"}},
        {"type": "node", "id": 6, "lat": 47.2265, "lon": 8.8220, "tags": {"man_made": "manhole"}},
        {"type": "node", "id": 7, "lat": 47.2266, "lon": 8.8222, "tags": {"natural": "tree"}},
        {"type": "node", "id": 1, "lat": 47.2260, "lon": 8.8210, "tags": {"highway": "crossing"}},
        {"type": "node", "id": 8, "tags": {"highway": "stop"}}]}
    z.route("**/overpass-api.de/**", lambda r: (osm_calls.append(r.request.post_data or ""), r.fulfill(body=json.dumps(OSM), content_type="application/json", headers={"access-control-allow-origin": "*"}))[1])
    z.evaluate("osmLoad()"); z.wait_for_timeout(300)
    check("Ebenen: weit weg wird nichts von OpenStreetMap geholt", len(osm_calls) == 0)
    z.evaluate("window.__mapZoom = 17; osmLoad()"); z.wait_for_timeout(1800)
    ks = z.evaluate("__mapData.osm.features.map(f => f.properties.k).sort().join(',')")
    check("Ebenen: nah werden Zebrastreifen, Ampeln, Haltestellen, Tempo, Schaechte, Baeume geholt (ohne Doppelte, ohne Unbrauchbares)", ks == "ampel,baum,bus,schacht,tempo,zebra", ks)
    check("Ebenen: jedes Feld nur einmal anfragen, gesendet wird nur der Ausschnitt", len(osm_calls) == 1 and "crossing" in osm_calls[0] and "47.2" in osm_calls[0], str(len(osm_calls)))
    ol = json.loads(z.evaluate("JSON.stringify(['zebra','ampel','schacht','baum','parzellen'].map(k => __mapLayers[k === 'parzellen' ? k : 'osm-' + k].layout.visibility))"))
    check("Ebenen: Standard zeigt Zebrastreifen und Ampeln, Schaechte, Baeume und Grundstuecke sind aus", ol == ["visible", "visible", "none", "none", "none"], str(ol))
    z.click("#btnInfos"); z.wait_for_timeout(100)
    check("Ebenen: Tabelle mit Schalter je Information und Gruppen", z.locator(".infotbl input[type=checkbox]").count() == z.evaluate("INFOS.length") and z.locator(".infotbl tr.grp").count() >= 5 and "Punkte" in z.inner_text("#infoState"))
    z.click("#info-schacht"); z.click("#info-zebra"); z.click("#info-richtung"); z.click("#info-parzellen"); z.wait_for_timeout(100)
    ol = json.loads(z.evaluate("JSON.stringify(['osm-schacht','osm-zebra','road-dir-hin','parzellen'].map(k => __mapLayers[k].layout.visibility))"))
    check("Ebenen: Schalter schalten die Ebenen der Karte", ol == ["visible", "none", "none", "visible"], str(ol))
    check("Ebenen: Auswahl bleibt im Geraet gespeichert", z.evaluate("JSON.parse(localStorage.getItem('karteInfos')).schacht === true && JSON.parse(localStorage.getItem('karteInfos')).zebra === false"))
    z.click("#infoNone"); z.wait_for_timeout(50)
    check("Ebenen: 'Alle aus' blendet auch Maschinen und Zeichnungen aus", z.evaluate("__mapLayers['mach-3d'].layout.visibility") == "none" and z.evaluate("__mapLayers['dr-leitung'].layout.visibility") == "none")
    z.evaluate("INFOS.forEach(i => setInfo(i.id, i.on))")
    check("Ebenen: Name einer Haltestelle bleibt Text (kein HTML)", z.evaluate("__mapData.osm.features.find(f => f.properties.k === 'bus').properties.t") == "<b>Bahnhof</b>" and z.locator(".infotbl b").count() == 0)
    z.click("#modal .cardhead button"); z.evaluate("window.__mapZoom = 0")
    ly = z.evaluate("__mapLayers")
    check("Erneuern: rot-weiss gestreift (rote Linie mit weissen Streifen), nicht blinkend", ly["dr-ern-full"]["paint"]["line-color"] == "#d93a3a" and ly["dr-ern-full-w"]["paint"]["line-dasharray"] == [1, 1] and ly["dr-ern-half-w"]["paint"]["line-color"] == "#ffffff" and "broken" not in str(ly["dr-ern-full"]["paint"]))
    # Vereinfachte Kartendaten: gemeinsamer Punkt an der Kreuzung fehlt (Einmündung, Kreuzung), Brücke darf nicht verbinden
    z.evaluate("""window.__mapRoads = [
      { properties:{ class:'minor' }, geometry:{ type:'LineString', coordinates:[[8.8400,47.2300],[8.8460,47.2300]] } },
      { properties:{ class:'minor' }, geometry:{ type:'LineString', coordinates:[[8.8440,47.2300],[8.8440,47.2320]] } },
      { properties:{ class:'minor' }, geometry:{ type:'LineString', coordinates:[[8.8420,47.2280],[8.8420,47.2320]] } },
      { properties:{ class:'primary', brunnel:'bridge', layer:1 }, geometry:{ type:'LineString', coordinates:[[8.8450,47.2280],[8.8450,47.2320]] } }
    ];""")
    z.click("#drawBtn"); z.click("#dk-erneuern")
    z.evaluate("__mapClick(47.23001, 8.8405)"); z.evaluate("__mapClick(47.2315, 8.84402)"); z.wait_for_timeout(50)
    pt = z.evaluate("drawState.pts")
    check("Erneuern: Einmuendung ohne gemeinsamen Punkt wird trotzdem verbunden", not z.evaluate("drawState.err") and any(abs(p[0] - 8.844) < 1e-7 and abs(p[1] - 47.23) < 1e-7 for p in pt), str(pt))
    z.click("#drawUndo"); z.evaluate("__mapClick(47.2310, 8.84201)"); z.wait_for_timeout(50)
    pt = z.evaluate("drawState.pts")
    check("Erneuern: Kreuzung ohne gemeinsamen Punkt wird verbunden", not z.evaluate("drawState.err") and any(abs(p[0] - 8.842) < 1e-7 and abs(p[1] - 47.23) < 1e-7 for p in pt), str(pt))
    z.click("#drawUndo"); z.evaluate("__mapClick(47.2310, 8.84501)"); z.wait_for_timeout(50)
    check("Erneuern: Bruecke ist nicht mit der Strasse darunter verbunden", "keine zusammenhängende Strasse" in z.inner_text("#drawText"))
    z.click("#drawCancel")
    z.evaluate("""window.__mapRoads = [
      { properties:{ class:'minor' }, geometry:{ type:'LineString', coordinates:[[8.8400,47.2300],[8.8420,47.2300],[8.8440,47.2300],[8.8460,47.2300]] } },
      { properties:{ class:'minor' }, geometry:{ type:'MultiLineString', coordinates:[[[8.8400,47.2400],[8.8460,47.2400]]] } }
    ];""")
    z.click("#drawBtn"); z.click("#dk-erneuern"); z.evaluate("__mapClick(47.25, 8.80)"); z.wait_for_timeout(50)
    check("Erneuern: Tipp neben jede Strasse gibt einen klaren Hinweis", "liegt nicht auf einer Strasse" in z.inner_text("#drawText") and z.locator("#drawManual").is_visible())
    z.click("#drawUndo"); z.evaluate("__mapClick(47.23001, 8.8410)"); z.evaluate("__mapClick(47.24001, 8.8410)"); z.wait_for_timeout(50)
    check("Erneuern: keine zusammenhaengende Strasse -> Hinweis, Fertig gesperrt", "keine zusammenhängende Strasse" in z.inner_text("#drawText") and z.locator("#drawDone").is_disabled())
    z.click("#drawManual"); z.wait_for_timeout(50)
    check("Erneuern: von Hand zeichnen uebernimmt die Tipps", z.evaluate("drawState.manual") is True and len(z.evaluate("drawState.pts")) == 2 and not z.locator("#drawDone").is_disabled() and not z.locator("#drawManual").is_visible())
    z.click("#drawCancel")
    z.evaluate("window.__mapRoads = [];")

    # ---- Strasse / Weg: einrasten, glaetten, Breite, Querschnitt, 3D-Band, Punkt einfuegen, antippen
    print("=== STRASSEN ===")
    z.evaluate("""window.__mapRoads = [
      { properties:{ class:'minor' }, geometry:{ type:'LineString', coordinates:[[8.8400,47.2300],[8.8420,47.2300],[8.8440,47.2300],[8.8460,47.2300]] } },
      { properties:{ class:'minor' }, geometry:{ type:'LineString', coordinates:[[8.8440,47.2280],[8.8440,47.2300],[8.8440,47.2320]] } }
    ];""")
    z.evaluate("selectSite('s3')"); z.click("#drawBtn"); z.fill("#drawBreite", "8"); z.click("#dk-strasse"); z.wait_for_timeout(50)
    z.evaluate("__mapClick(47.23005, 8.8405)"); z.evaluate("__mapClick(47.2315, 8.84405)"); z.wait_for_timeout(50)
    pts = z.evaluate("drawState.pts")
    check("Strasse / Weg: Punkte nahe der Strasse rasten ein, die Linie folgt der Strasse um die Ecke", pts[0] == [8.8405, 47.23] and [8.844, 47.23] in pts and abs(pts[-1][0] - 8.844) < 1e-9 and "2 von 2 Punkten eingerastet" in z.inner_text("#drawText"), str(pts))
    z.evaluate("__mapClick(47.2330, 8.8480)"); z.wait_for_timeout(50)
    pts = z.evaluate("drawState.pts")
    check("Strasse / Weg: Punkt neben jeder Strasse bleibt, wo er ist (neuer Weg), kein Fehler", pts[-1] == [8.848, 47.233] and not z.locator("#drawDone").is_disabled() and "2 von 3" in z.inner_text("#drawText"), z.inner_text("#drawText"))
    check("Strasse / Weg: 'Von Hand zeichnen' und 'Kurven glätten' stehen zur Wahl", z.locator("#drawManual").is_visible() and z.locator("#drawSmooth").is_visible())
    z.click("#drawSmooth"); z.wait_for_timeout(50)
    sm = z.evaluate("drawPts(drawState)")
    pv_line = max(len(f["geometry"]["coordinates"]) for f in z.evaluate("__mapData['draw-preview'].features") if f["geometry"]["type"] == "LineString")
    check("Kurven glaetten: mehr Punkte, Anfang und Ende bleiben, Vorschau geglaettet", len(sm) > len(pts) and sm[0] == pts[0] and sm[-1] == pts[-1] and "on" in z.get_attribute("#drawSmooth", "class") and pv_line == len(sm), str(len(sm)))
    z.click("#drawDone"); z.wait_for_timeout(100)
    st8 = z.evaluate("drawings.filter(d => d.kind === 'strasse' && d.breite === 8)")
    check("Strasse / Weg: mit Breite 8 m und geglaettet gespeichert", len(st8) == 1 and len(st8[0]["geom"]["coordinates"]) == len(sm), str(len(st8)))
    rid = st8[0]["id"]
    fp = [f["properties"] for f in z.evaluate("__mapData.drawings.features") if f["properties"]["id"] == rid]
    check("Strasse / Weg: Linie auf der Karte so breit wie gezeichnet (bis Zoom 16)", fp and fp[0]["bw"] == 8 and z.evaluate("__mapLayers['dr-strasse'].maxzoom") == 16 and "bw" in json.dumps(z.evaluate("__mapLayers['dr-strasse'].paint['line-width']")))
    band = [f for f in z.evaluate("__mapData['road-band'].features") if f["properties"]["id"] == rid]
    bt = sorted(set(f["properties"]["t"] for f in band))
    check("3D-Band: ab Zoom 16 Fahrbahn, Randstein und gestrichelte Mittellinie", bt == ["fahrbahn", "mark", "rand"] and z.evaluate("__mapLayers['dr-band'].type") == "fill-extrusion" and z.evaluate("__mapLayers['dr-band'].minzoom") == 16
          and len([f for f in band if f["properties"]["t"] == "rand"]) == 2 and len([f for f in band if f["properties"]["t"] == "mark"]) > 10, str(bt))
    fb = [f for f in band if f["properties"]["t"] == "fahrbahn"][0]
    r0, p0 = fb["geometry"]["coordinates"][0][0], st8[0]["geom"]["coordinates"][0]
    dm = math.hypot((r0[0] - p0[0]) * 111320 * math.cos(math.radians(p0[1])), (r0[1] - p0[1]) * 110574)
    check("3D-Band: Fahrbahn 8 m breit (Rand 4 m neben der Linie), Randstein hoeher als die Fahrbahn", abs(dm - 4) < 0.05 and max(f["properties"]["top"] for f in band if f["properties"]["t"] == "rand") > fb["properties"]["top"], str(dm))
    statusc = set(z.evaluate("['--ok','--wait','--bad','--off'].map(cssVar)"))
    # Querschnitt im Fenster "Bearbeiten"
    z.click("#ed-" + rid); z.wait_for_timeout(50)
    check("Querschnitt: Fenster zeigt Breite, Zeichnung und Text", z.input_value("#edBreite") == "8" and z.locator("#qsBox svg.qssvg").count() == 1 and "Fahrbahn 8 m" in z.inner_text("#qsBox"))
    z.click("#qs-rechts-add"); z.select_option("#qs-rechts-t-0", "velo"); z.fill("#qs-rechts-b-0", "1.5"); z.dispatch_event("#qs-rechts-b-0", "change")
    z.click("#qs-rechts-add"); z.click("#qs-links-add"); z.select_option("#qs-links-t-0", "gruen"); z.fill("#qs-links-b-0", "1.5"); z.dispatch_event("#qs-links-b-0", "change")
    z.click("#qs-links-add"); z.click("#qs-links-del-1"); z.wait_for_timeout(50)
    check("Querschnitt: Vorschau rechnet mit (gesamt 13 m)", "gesamt 13 m" in z.inner_text("#qsBox") and z.locator("#qs-links-t-1").count() == 0, z.inner_text("#qsBox"))
    z.click("#edSave"); z.wait_for_timeout(100)
    q = z.evaluate("id => drawings.find(d => d.id === id).querschnitt", rid)
    check("Querschnitt: gespeichert (links Gruenstreifen, rechts Velostreifen und Trottoir)", q == {"links": [{"t": "gruen", "b": 1.5}], "rechts": [{"t": "velo", "b": 1.5}, {"t": "trottoir", "b": 2}]}, str(q))
    check("Querschnitt: Liste nennt alle Teile von links nach rechts", "Querschnitt: Grünstreifen 1,5 m | Fahrbahn 8 m | Velostreifen 1,5 m | Trottoir 2 m · gesamt 13 m" in z.inner_text("#detail"))
    band = [f for f in z.evaluate("__mapData['road-band'].features") if f["properties"]["id"] == rid]
    bt = sorted(set(f["properties"]["t"] for f in band))
    check("3D-Band: Teile aus dem Querschnitt (Velostreifen mit Linie, Trottoir und Gruenstreifen hinter dem Randstein)", bt == ["fahrbahn", "gruen", "mark", "rand", "trottoir", "velo"] and len([f for f in band if f["properties"]["t"] == "rand"]) == 2, str(bt))
    check("3D-Band: Farben neutral (keine Statusfarben), Gruenstreifen schraffiert", not (set(f["properties"]["color"] for f in band) & statusc) and z.evaluate("__mapLayers['dr-band-gruen'].paint['fill-extrusion-pattern']") == "hatch-rasen")
    z.click("#ed-" + rid); z.select_option("#edRichtung", "hin"); z.click("#edSave"); z.wait_for_timeout(100)
    band = [f for f in z.evaluate("__mapData['road-band'].features") if f["properties"]["id"] == rid]
    check("3D-Band: Einbahn ohne Mittellinie", not any(f["properties"]["t"] == "mark" and len(f["geometry"]["coordinates"][0]) <= 6 and f["properties"]["top"] == 0.05 and abs(f["geometry"]["coordinates"][0][0][1] - 47.23) < 3e-6 for f in band) and len([f for f in band if f["properties"]["t"] == "mark"]) == 1)
    z.click("#ed-" + rid); z.fill("#edBreite", "0.5"); z.click("#edSave"); z.wait_for_timeout(50)
    check("Querschnitt: Breite unter 1 m wird nicht gespeichert", z.locator("#modal").count() == 1 and z.evaluate("id => drawings.find(d => d.id === id).breite", rid) == 8)
    z.click("#modal .cardhead button")
    # Punkt mitten in eine Linie einfuegen, Zeichnung antippen
    z.click("#drawBtn"); z.click("#dk-hecke")
    z.evaluate("__mapClick(47.2250, 8.8200)"); z.evaluate("__mapClick(47.2250, 8.8240)"); z.click("#drawDone"); z.wait_for_timeout(100)
    hid = z.evaluate("drawings.filter(d => d.kind === 'hecke').slice(-1)[0].id")
    z.click("#ed-" + hid); z.click("#edGeom"); z.wait_for_timeout(50)
    z.evaluate("__mapClick(47.2250, 8.8220)"); z.wait_for_timeout(50)
    check("Verlauf aendern: Tipp auf die Linie fuegt dort einen Punkt ein (markiert)", z.evaluate("drawState.pts.length") == 3 and z.evaluate("drawState.pts[1]") == [8.822, 47.225] and z.evaluate("drawState.sel") == 1)
    z.evaluate("__mapClick(47.2254, 8.8221)"); z.click("#drawSmooth"); z.wait_for_timeout(50)
    check("Verlauf aendern: eingefuegten Punkt verschieben, dann glaetten (zuruecknehmbar)", z.evaluate("drawState.pts.length") > 3 and z.evaluate("drawState.hist.length") == 3)
    z.click("#drawUndo"); z.click("#drawDone"); z.wait_for_timeout(100)
    check("Verlauf aendern: gespeichert mit dem eingefuegten Punkt", z.evaluate("id => drawings.find(d => d.id === id).geom.coordinates", hid) == [[8.82, 47.225], [8.8221, 47.2254], [8.824, 47.225]])
    z.evaluate("([id]) => __mapClickFeature({ id, drw:true, site:'s3' })", [hid]); z.wait_for_timeout(100)
    check("Karte: Zeichnung antippen oeffnet 'Bearbeiten'", z.locator("#modal").count() == 1 and "Bearbeiten: Hecke" in z.inner_text("#modal") and z.evaluate("selected") == "s3")
    z.click("#modal .cardhead button")
    z.evaluate("window.__mapRoads = [];")
    # Fahrspuren aus OpenStreetMap
    check("Spuren: Overpass-Anfrage holt Strassen mit lanes/turn:lanes/Busspur/Velostreifen (mit Verlauf)", "turn%3Alanes" in osm_calls[0] and "out%20geom" in osm_calls[0])
    z.evaluate("""osmAdd({ elements:[{ type:'way', id:91, tags:{ highway:'primary', lanes:'3', 'lanes:forward':'2', 'lanes:backward':'1', 'turn:lanes:forward':'left|through;right', 'cycleway:right':'lane', 'busway:left':'lane' },
      geometry:[{ lat:47.2300, lon:8.8400 }, { lat:47.2300, lon:8.8420 }] }, { type:'way', id:92, tags:{ highway:'secondary', oneway:'yes', 'turn:lanes':'left;through|slight_right|none' },
      geometry:[{ lat:47.2310, lon:8.8400 }, { lat:47.2330, lon:8.8400 }] }] })""")
    lf = z.evaluate("__mapData['osm-spuren'].features")
    ar = [f for f in lf if f["properties"]["k"] == "pfeil"]
    ar91 = sorted([f for f in ar if abs(f["geometry"]["coordinates"][1] - 47.23) < 1e-4], key=lambda f: -f["geometry"]["coordinates"][1])
    check("Spuren: Abbiegepfeil je Spur (links, geradeaus+rechts), in Fahrtrichtung kurz vor dem Ende", [f["properties"]["a"] for f in ar91] == ["l", "tr"] and all(abs(f["properties"]["rot"] - 90) < 0.5 for f in ar91)
          and all(8.8415 < f["geometry"]["coordinates"][0] < 8.8418 for f in ar91), str([(f["properties"], f["geometry"]["coordinates"]) for f in ar91]))
    lat_off = [round((47.23 - f["geometry"]["coordinates"][1]) * 110574, 1) for f in ar91]
    check("Spuren: Rechtsverkehr, Spuren 3 m breit rechts der Mitte (1.5 m und 4.5 m)", lat_off == [1.5, 4.5], str(lat_off))
    ar92 = [f["properties"] for f in ar if f["geometry"]["coordinates"][1] > 47.2305]
    check("Spuren: Einbahn mit drei Spuren, 'none' ohne Pfeil, Richtung Norden", sorted(x["a"] for x in ar92) == ["lt", "r"] and all(abs(x["rot"]) < 0.5 or abs(x["rot"] - 360) < 0.5 for x in ar92), str(ar92))
    ks = [f["properties"]["k"] for f in lf]
    check("Spuren: Trennlinien, Busspur und Velostreifen mit Text", ks.count("teil") == 3 and ks.count("bus") == 1 and ks.count("velo") == 1 and set(f["properties"].get("txt") for f in lf if f["properties"]["k"] in ("bus", "velo")) == {"BUS", "Velo"})
    ly = z.evaluate("__mapLayers")
    check("Spuren: Pfeile erst ab Zoom 17, Bilder fuer alle Pfeilarten, dunkel/weiss statt Statusfarben", ly["osm-spur-pfeil"]["minzoom"] == 17 and ly["osm-spur-pfeil"]["layout"]["icon-rotation-alignment"] == "map"
          and all(("spur-" + k) in z.evaluate("Object.keys(__mapImages)") for k in ["l", "t", "r", "tr", "lt", "ltr", "u", "ml", "mr"]) and ly["osm-spur-bus"]["paint"]["line-color"] not in statusc)
    z.click("#btnInfos"); z.wait_for_timeout(50); z.click("#info-spuren"); z.wait_for_timeout(50)
    check("Spuren: Schalter in 'Ebenen' blendet Spuren und Pfeile aus", z.evaluate("__mapLayers['osm-spur-pfeil'].layout.visibility") == "none" and z.evaluate("__mapLayers['osm-spur-bus'].layout.visibility") == "none")
    z.click("#info-spuren"); z.click("#modal .cardhead button")

    # ---- Strassenausstattung in 3D: Modelle aus OpenStreetMap, neue Zeichen-Arten
    print("=== AUSSTATTUNG ===")
    z.evaluate("window.__mapZoom = 16; osm3dRefresh()")
    check("Ausstattung: weiter weg als Zoom 16.5 keine 3D-Modelle aus OpenStreetMap", z.evaluate("__mapData['osm-3d'].features.length") == 0)
    z.evaluate("window.__mapZoom = 17; osm3dRefresh()")
    om = z.evaluate("__mapData['osm-3d'].features.map(f => f.properties)")
    check("Ausstattung: nah Modelle fuer eingeschaltete Zeichen (Ampel, Haltestelle), ausgeschaltete fehlen (Schacht, Baum)", sorted(set(x["k"] for x in om)) == ["ampel", "bus"], str(sorted(set(x["k"] for x in om))))
    z.evaluate("setInfo('schacht', true); setInfo('baum', true)")
    om = z.evaluate("__mapData['osm-3d'].features.map(f => f.properties)")
    check("Ausstattung: Schalter in 'Ebenen' zeigt auch Schacht und Baum als Modell", sorted(set(x["k"] for x in om)) == ["ampel", "baum", "bus", "schacht"], str(sorted(set(x["k"] for x in om))))
    check("Ausstattung: Ampel 3.4 m hoch, Baum mit Stamm und Krone, Schachtdeckel flach", max(x["top"] for x in om if x["k"] == "ampel") == 3.4
          and len([x for x in om if x["k"] == "baum"]) == 3 and max(x["top"] for x in om if x["k"] == "schacht") < 0.1)
    check("Ausstattung: Modelle in neutralen Farben, nie Statusfarben", not (set(x["color"] for x in om) & statusc))
    ly = z.evaluate("__mapLayers")
    check("Ausstattung: Ebene osm-3d ab Zoom 17 als 3D, Zeichen mit Modell nur bis Zoom 17, Haltestelle behaelt Bild",
          ly["osm-3d"]["type"] == "fill-extrusion" and ly["osm-3d"]["minzoom"] == 17 and ly["osm-ampel"]["maxzoom"] == 17 and ly["osm-baum"]["maxzoom"] == 17 and "maxzoom" not in ly["osm-bus"], str([ly["osm-ampel"].get("maxzoom"), ly["osm-bus"].get("maxzoom")]))
    z.evaluate("setInfo('schacht', false); setInfo('baum', false); window.__mapZoom = 0")
    def draw_kind(kind, clicks):
        z.click("#drawBtn"); z.click("#dk-" + kind); z.wait_for_timeout(30)
        for la, ln in clicks: z.evaluate("([a, b]) => __mapClick(a, b)", [la, ln])
        txt = z.inner_text("#drawText")
        z.click("#drawDone"); z.wait_for_timeout(100)
        return z.evaluate("k => drawings.filter(d => d.kind === k).slice(-1)[0]", kind), txt
    lp, _ = draw_kind("leitplanke", [(47.2250, 8.8200), (47.2250, 8.8203)])
    fg, fgtxt = draw_kind("fussgaenger", [(47.2252, 8.8210), (47.22529, 8.8210)])
    rs, _ = draw_kind("randstein", [(47.2254, 8.8200), (47.2254, 8.8205)])
    pf, _ = draw_kind("pfosten", [(47.2256, 8.8201)])
    t30, _ = draw_kind("tempo30", [(47.2257, 8.8200), (47.2257, 8.8210), (47.2262, 8.8205)])
    check("Ausstattung: Leitplanke, Fussgaengerstreifen, Randstein, Pfosten und Tempo-30-Zone gespeichert", all([lp, fg, rs, pf, t30])
          and lp["geom"]["type"] == "LineString" and pf["geom"]["type"] == "Point" and t30["geom"]["type"] == "Polygon")
    check("Ausstattung: Hinweis beim Fussgaengerstreifen (quer ueber die Fahrbahn)", "Quer über die Fahrbahn" in fgtxt, fgtxt)
    d3 = z.evaluate("__mapData['draw-3d'].features")
    by = lambda d: [f["properties"] for f in d3 if f["properties"]["id"] == d["id"]]
    L = 0.0003 * 111320 * math.cos(math.radians(47.225))
    check("Ausstattung 3D: Leitplanke mit Holm (0.45-0.75 m) und Pfosten alle 2 m", any(x["base"] == 0.45 and x["top"] == 0.75 for x in by(lp)) and len([x for x in by(lp) if x["base"] == 0]) == int(L // 2) + 1, str(len(by(lp))))
    fgp = by(fg)
    check("Ausstattung 3D: Fussgaengerstreifen als weisse Streifen alle 1 m, flach auf der Fahrbahn", len(fgp) == 10 and all(x["color"] == "#f4f4f2" and x["top"] <= 0.06 for x in fgp), str(len(fgp)))
    check("Ausstattung 3D: Randstein 15 cm, Pfosten 1 m mit Band, Tafel der Tempo-30-Zone", max(x["top"] for x in by(rs)) == 0.15 and len(by(pf)) == 3 and max(x["top"] for x in by(pf)) == 1.0 and max(x["top"] for x in by(t30)) == 2.75)
    check("Ausstattung 3D: alle Teile mit Zeichnung und Baustelle (antippen), neutrale Farben", all(f["properties"]["drw"] and f["properties"]["site"] == "s3" for f in d3) and not (set(f["properties"]["color"] for f in d3) & statusc))
    ly = z.evaluate("__mapLayers")
    check("Ausstattung: Ebenen dr-3d ab Zoom 16, Zebra bis 16, Linien fuer Randstein/Leitplanke, Bild fuer Pfosten, Zone als Flaeche",
          ly["dr-3d"]["type"] == "fill-extrusion" and ly["dr-3d"]["minzoom"] == 16 and ly["dr-zebra"]["maxzoom"] == 16 and ly["dr-zebra-w"]["paint"]["line-color"] == "#f4f4f2"
          and "leitplanke" in json.dumps(ly["dr-line"]["filter"]) and "randstein" in json.dumps(ly["dr-line"]["filter"]) and "pfosten" in json.dumps(ly["dr-point"]["filter"])
          and "dk-pfosten" in z.evaluate("Object.keys(__mapImages)") and "tempo30" in json.dumps(ly["dr-zone"]["filter"]) and "dr-3d" in z.evaluate("SITE_LAYERS"))
    check("Ausstattung: Zeichenfarben sind keine Statusfarben", not (set(z.evaluate("Object.values(DRAW_KINDS).map(k => k.color).filter(Boolean)")) & statusc))
    z.evaluate("([id]) => __mapClickFeature({ id, drw:true, site:'s3' })", [lp["id"]]); z.wait_for_timeout(100)
    check("Ausstattung: 3D-Leitplanke antippen oeffnet 'Bearbeiten'", z.locator("#modal").count() == 1 and "Bearbeiten: Leitplanke" in z.inner_text("#modal"))
    z.click("#modal .cardhead button")
    n3 = len(d3)
    z.evaluate("([id]) => deleteDrawing(drawings.find(d => d.id === id))", [pf["id"]]); z.wait_for_timeout(100)
    check("Ausstattung 3D: geloeschter Pfosten verschwindet aus dem 3D-Bild", len(z.evaluate("__mapData['draw-3d'].features")) == n3 - 3)

    # ---- Leitungen: Tiefe, Durchmesser, Material, Werk, neue Arten, Import
    print("=== LEITUNGEN ===")
    z.click("#drawBtn"); z.wait_for_timeout(50)
    check("Leitungen: neue Arten zur Auswahl (Fernwaerme, Drainage, Meteorwasser, Schutzrohr, Schacht)", all(z.locator("#dk-" + k).count() == 1 for k in ["fernwaerme", "drainage", "meteor", "schutzrohr", "schacht"]))
    z.click("#drawLeitBox summary"); z.fill("#drawTiefe", "50"); z.click("#dk-fernwaerme"); z.wait_for_timeout(50)
    check("Leitungen: Tiefe ueber 30 m -> Hinweis, Zeichnen startet nicht", "Tiefe" in z.inner_text("#toast") and z.evaluate("drawState") is None and z.locator("#modal").count() == 1)
    z.fill("#drawTiefe", "1.1"); z.fill("#drawDurchmesser", "200"); z.fill("#drawMaterial", "Stahl"); z.fill("#drawWerk", "Fernwärme <b>AG</b>"); z.click("#dk-fernwaerme"); z.wait_for_timeout(50)
    z.evaluate("__mapClick(47.2259, 8.8205)"); z.evaluate("__mapClick(47.2259, 8.8220)"); z.click("#drawDone"); z.wait_for_timeout(100)
    fw = z.evaluate("drawings.filter(d => d.kind === 'fernwaerme').slice(-1)[0]")
    check("Leitungen: Fernwaerme mit Tiefe, Durchmesser, Material und Werk gespeichert", fw and fw["tiefe"] == 1.1 and fw["durchmesser"] == 200 and fw["material"] == "Stahl" and fw["werk"] == "Fernwärme <b>AG</b>", str(fw))
    check("Leitungen: Liste nennt Durchmesser, Tiefe, Material und Werk (nur als Text) und den Hinweis", "Fernwärme · Ø 200 mm · 1,1 m tief" in z.inner_text("#detail") and "Material: Stahl · Werk: Fernwärme <b>AG</b>" in z.inner_text("#detail")
          and z.locator("#detail b").count() == 0 and "ersetzen keinen Werkleitungsplan" in z.inner_text("#detail"))
    check("Leitungen: Karte beschriftet mit Durchmesser und Tiefe, neue Arten als Leitung gezeichnet", any(x["id"] == fw["id"] and "Ø 200 mm · 1,1 m tief" in x["text"] for x in z.evaluate("__mapData.drawings.features.map(f => f.properties)"))
          and all(k in json.dumps(z.evaluate("__mapLayers['dr-leitung'].filter")) for k in ["fernwaerme", "drainage", "meteor", "schutzrohr"]))
    z.click("#drawBtn"); z.click("#drawLeitBox summary"); z.fill("#drawTiefe", "2.8"); z.fill("#drawDurchmesser", "1000"); z.click("#dk-schacht"); z.evaluate("__mapClick(47.2258, 8.8212)"); z.click("#drawDone"); z.wait_for_timeout(100)
    sch = z.evaluate("drawings.filter(d => d.kind === 'schacht').slice(-1)[0]")
    check("Leitungen: Schacht als Punkt mit Tiefe und Durchmesser, Bild auf der Karte", sch and sch["geom"]["type"] == "Point" and sch["tiefe"] == 2.8 and sch["durchmesser"] == 1000
          and "schacht" in json.dumps(z.evaluate("__mapLayers['dr-point'].filter")) and "dk-schacht" in z.evaluate("Object.keys(__mapImages)"))
    z.click("#ed-" + fw["id"]); z.wait_for_timeout(50)
    check("Leitungen: Bearbeiten zeigt die Angaben", z.input_value("#edTiefe") == "1.1" and z.input_value("#edDurchmesser") == "200" and z.input_value("#edMaterial") == "Stahl" and z.locator("#edTiefe").is_visible())
    z.fill("#edTiefe", "1.35"); z.fill("#edWerk", ""); z.click("#edSave"); z.wait_for_timeout(100)
    fw = z.evaluate("id => drawings.find(d => d.id === id)", fw["id"])
    check("Leitungen: Tiefe geaendert, Werk geleert", fw["tiefe"] == 1.35 and fw["werk"] == "" and fw["material"] == "Stahl")
    z.click("#ed-" + fw["id"]); z.select_option("#edKind", "hecke"); z.wait_for_timeout(50)
    check("Leitungen: Angaben nur bei Leitungen sichtbar", not z.locator("#edTiefe").is_visible())
    z.click("#edSave"); z.wait_for_timeout(100)
    fw = z.evaluate("id => drawings.find(d => d.id === id)", fw["id"])
    check("Leitungen: Art auf Hecke gewechselt -> Tiefe, Durchmesser, Material fallen weg", fw["kind"] == "hecke" and fw["tiefe"] is None and fw["durchmesser"] is None and fw["material"] == "", str(fw))
    # Import aus GeoJSON und DXF (Modul erst beim Tipp geladen)
    check("Import: Modul ist vor dem ersten Tipp nicht geladen", z.evaluate("typeof modalImport") == "undefined")
    z.click("#importBtn"); z.wait_for_timeout(300)
    check("Import: Fenster mit Dateiwahl und Hinweis zum Werkleitungsplan", z.locator("#impFile").count() == 1 and "ersetzen keinen Werkleitungsplan" in z.inner_text("#modal") and z.locator("#impSave").is_disabled())
    gj = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"name": "<i>Hauptleitung</i>", "kind": "wasser", "tiefe": 1.4, "dn": 200, "material": "Guss"}, "geometry": {"type": "LineString", "coordinates": [[8.8203, 47.2252], [8.8211, 47.2253], [8.8219, 47.2254]]}},
        {"type": "Feature", "properties": {"art": "Schacht"}, "geometry": {"type": "Point", "coordinates": [8.8211, 47.2253]}},
        {"type": "Feature", "properties": {"layer": "Rasenflaeche"}, "geometry": {"type": "Polygon", "coordinates": [[[8.8200, 47.2250], [8.8204, 47.2250], [8.8204, 47.2252], [8.8200, 47.2250]]]}},
        {"type": "Feature", "properties": {"layer": "Kabel Swisscom"}, "geometry": {"type": "MultiLineString", "coordinates": [[[8.8203, 47.2251], [8.8210, 47.2251]], [[8.8210, 47.2251], [8.8215, 47.2249]]]}},
        {"type": "Feature", "properties": {"layer": "Unbekannt"}, "geometry": {"type": "LineString", "coordinates": [[8.8203, 47.2248], [8.8210, 47.2248]]}}]}
    n0 = z.evaluate("drawings.length")
    z.set_input_files("#impFile", files=[{"name": "leitungen.geojson", "mimeType": "application/json", "buffer": json.dumps(gj).encode()}]); z.wait_for_timeout(300)
    check("Import GeoJSON: 6 Elemente in 5 Gruppen, Koordinaten WGS84 erkannt", "6 Elemente in 5 Gruppe(n)" in z.inner_text("#impState") and "WGS84" in z.inner_text("#impState"), z.inner_text("#impState"))
    kinds = [z.input_value("#impKind-%d" % i) for i in range(5)]
    check("Import GeoJSON: Art aus Eigenschaft oder Ebene vorgeschlagen, Unbekanntes nicht angekreuzt", kinds == ["wasser", "schacht", "rasen", "kabel", ""] and not z.is_checked("#impOn-4"), str(kinds))
    z.click("#impLeitBox summary"); z.fill("#impTiefe", "0.8"); z.fill("#impWerk", "Swisscom")
    z.click("#impSave"); z.wait_for_timeout(300)
    new = z.evaluate("n => drawings.slice(n)", n0)
    w_imp = [d for d in new if d["kind"] == "wasser"]
    k_imp = [d for d in new if d["kind"] == "kabel"]
    check("Import GeoJSON: Wasser, Schacht, Rasen und zwei Kabel gespeichert, Unbekanntes nicht", sorted(d["kind"] for d in new) == ["kabel", "kabel", "rasen", "schacht", "wasser"] and z.locator("#modal").count() == 0, str([d["kind"] for d in new]))
    check("Import GeoJSON: Angaben aus der Datei gewinnen, sonst die Angaben fuer alle", w_imp[0]["tiefe"] == 1.4 and w_imp[0]["durchmesser"] == 200 and w_imp[0]["material"] == "Guss" and w_imp[0]["werk"] == "Swisscom"
          and all(d["tiefe"] == 0.8 and d["werk"] == "Swisscom" for d in k_imp) and not any("tiefe" in d and d["tiefe"] is not None for d in new if d["kind"] == "rasen"), str(w_imp))
    check("Import GeoJSON: Name als Text, Flaeche geschlossen, Protokoll 'Importiert'", w_imp[0]["label"] == "<i>Hauptleitung</i>" and z.locator("#detail i").count() == 0
          and [d for d in new if d["kind"] == "rasen"][0]["geom"]["coordinates"][0][0] == [d for d in new if d["kind"] == "rasen"][0]["geom"]["coordinates"][0][-1] and "Importiert: " in z.inner_text("#log"))
    def to_lv95(lng, lat):
        p = (lat * 3600 - 169028.66) / 10000; l = (lng * 3600 - 26782.5) / 10000
        return (2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l ** 3,
                1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p ** 3)
    def dxf(ents):
        L = ["  0", "SECTION", "  2", "HEADER", "  0", "ENDSEC", "  0", "SECTION", "  2", "ENTITIES"]
        for typ, layer, pts, flags in ents:
            q = [to_lv95(*p) for p in pts]
            if typ == "LINE": L += ["  0", "LINE", "  8", layer, " 10", "%.3f" % q[0][0], " 20", "%.3f" % q[0][1], " 30", "0.0", " 11", "%.3f" % q[1][0], " 21", "%.3f" % q[1][1], " 31", "0.0"]
            elif typ == "LWPOLYLINE":
                L += ["  0", "LWPOLYLINE", "  8", layer, " 90", str(len(q)), " 70", str(flags)]
                for x, y in q: L += [" 10", "%.3f" % x, " 20", "%.3f" % y]
            elif typ == "CIRCLE": L += ["  0", "CIRCLE", "  8", layer, " 10", "%.3f" % q[0][0], " 20", "%.3f" % q[0][1], " 30", "0.0", " 40", "0.5"]
            elif typ == "TEXT": L += ["  0", "TEXT", "  8", layer, " 10", "%.3f" % q[0][0], " 20", "%.3f" % q[0][1], " 40", "1.0", "  1", "<b>Hallo</b>"]
        L += ["  0", "ENDSEC", "  0", "EOF"]
        return "\r\n".join(L)
    abw = [(8.8204, 47.2247), (8.8212, 47.2248), (8.8220, 47.2246)]
    data = dxf([("LWPOLYLINE", "ABW_Kanal", abw, 0), ("LINE", "Gas_HD", [(8.8204, 47.2245), (8.8220, 47.2245)], 0), ("CIRCLE", "Schacht", [(8.8212, 47.2248)], 0),
                ("TEXT", "Beschriftung", [(8.8212, 47.2248)], 0), ("LWPOLYLINE", "Belag neu", [(8.8204, 47.2243), (8.8210, 47.2243), (8.8210, 47.2241), (8.8204, 47.2241)], 1)])
    z.click("#importBtn"); z.wait_for_timeout(200)
    n0 = z.evaluate("drawings.length")
    z.set_input_files("#impFile", files=[{"name": "werkplan.dxf", "mimeType": "application/dxf", "buffer": data.encode()}]); z.wait_for_timeout(300)
    st_txt = z.inner_text("#impState")
    check("Import DXF: LV95 erkannt, Ebenen als Gruppen, Text wird nicht uebernommen", "LV95" in st_txt and "4 Elemente in 4 Gruppe(n)" in st_txt and "1 andere Elemente" in st_txt and z.locator("#modal b").count() == 0, st_txt)
    kinds = [z.input_value("#impKind-%d" % i) for i in range(4)]
    check("Import DXF: Vorschlag Abwasser, Gas, Schacht, Belag", kinds == ["abwasser", "gas", "schacht", "belag"], str(kinds))
    z.click("#impOn-1"); z.click("#impLeitBox summary"); z.fill("#impTiefe", "2"); z.click("#impSave"); z.wait_for_timeout(300)
    new = z.evaluate("n => drawings.slice(n)", n0)
    check("Import DXF: abgewaehlte Gruppe (Gas) nicht gespeichert", sorted(d["kind"] for d in new) == ["abwasser", "belag", "schacht"], str([d["kind"] for d in new]))
    ab = [d for d in new if d["kind"] == "abwasser"][0]
    err = max(math.hypot((c[0] - o[0]) * 75700, (c[1] - o[1]) * 111200) for c, o in zip(ab["geom"]["coordinates"], abw))
    check("Import DXF: LV95 in Laengen-/Breitengrad umgerechnet (auf etwa 1 m genau), Tiefe fuer alle", err < 2 and ab["tiefe"] == 2 and len(ab["geom"]["coordinates"]) == 3, str(err))
    bl = [d for d in new if d["kind"] == "belag"][0]
    check("Import DXF: geschlossene Polylinie wird zur Flaeche (geschlossener Ring)", bl["geom"]["type"] == "Polygon" and len(bl["geom"]["coordinates"][0]) == 5)
    z.click("#importBtn"); z.wait_for_timeout(200)
    z.set_input_files("#impFile", files=[{"name": "x.geojson", "mimeType": "application/json", "buffer": json.dumps({"type": "LineString", "coordinates": [[123456789, 5], [123456790, 6]]}).encode()}]); z.wait_for_timeout(300)
    check("Import: unbekannte Koordinaten -> klarer Hinweis, nichts zu speichern", "Koordinaten nicht erkannt" in z.inner_text("#impState") and z.locator("#impSave").is_disabled())
    z.set_input_files("#impFile", files=[{"name": "bern.geojson", "mimeType": "application/json", "buffer": json.dumps({"type": "Point", "coordinates": [7.4386, 46.9511]}).encode()}]); z.wait_for_timeout(300)
    check("Import: Daten weit weg von der Baustelle -> Warnung", "km von der Baustelle entfernt" in z.inner_text("#impState"), z.inner_text("#impState"))
    z.set_input_files("#impFile", files=[{"name": "kaputt.geojson", "mimeType": "application/json", "buffer": b"{nicht json"}]); z.wait_for_timeout(300)
    check("Import: kaputte Datei -> Hinweis", "nicht lesbar" in z.inner_text("#impState"))
    z.click("#modal .cardhead button")

    z.click("#modeBtn"); z.wait_for_timeout(200)
    check("Zeichnen: im Modus Leicht steht die Liste mit Hinweis, ohne Karte", "Abwasser · DN 300" in z.inner_text("#detail") and "Zeichnen geht im Modus 3D" in z.inner_text("#detail") and z.locator("#drawBtn").count() == 0)
    check("Leitungen: im Modus Leicht kein Import-Knopf, Angaben in der Liste", z.locator("#importBtn").count() == 0 and "Wasserleitung · Ø 150 mm · 1,2 m tief" in z.inner_text("#detail") and "Material: PE · Werk: Wasserversorgung" in z.inner_text("#detail"))
    z.click("#modeBtn"); z.wait_for_timeout(600)
    z.click("#drawBtn"); z.click("#dk-wasser"); z.click("#modeBtn"); z.wait_for_timeout(200)
    check("Zeichnen: Wechsel auf Leicht beendet das Zeichnen", not z.locator("#drawBar").is_visible() and z.evaluate("drawState") is None)

    print("=== 3D-ANSICHT ===")
    check("Leicht: kein Knopf 3D-Ansicht und three.js wird nie angefordert", l.locator("#open3dBtn").count() == 0 and not any("three" in u for u in urls))
    t = raw_page(1280, 800, stubs=True); t.goto(URL + "?modus=3d"); t.wait_for_timeout(800)
    check("3D: Knopf 3D-Ansicht ist da, noch kein Renderer erzeugt", t.locator("#open3dBtn").count() == 1 and t.evaluate("__three.renderers.length") == 0)
    check("Module: 3D-Ansicht wird erst beim ersten Tipp nachgeladen", t.evaluate("typeof open3D") == "undefined")
    t.click("#open3dBtn"); t.wait_for_timeout(300)
    check("3D-Ansicht: Fenster offen, Titel mit Sparte", t.locator("#v3d").is_visible() and t.locator("#v3Title").inner_text() == "Kanal Bahnhofstr. · Tiefbau", t.locator("#v3Title").inner_text())
    check("3D-Ansicht: ein Renderer, ein Modell je Maschine (3)", t.evaluate("__three.renderers.length") == 1 and sorted(t.evaluate("__three.machines()")) == [1, 2, 3], str(t.evaluate("__three.machines()")))
    check("3D-Ansicht: Namensschilder und Bedarfstafel mit den offenen Texten", all(x in t.evaluate("__three.texts") for x in ["Bagger 1", "Minibagger 1", "Dumper 1", "Bedarf", "• 20 m³ Kies bis Mittwoch", "• 10 Absperrgitter"]), str(t.evaluate("__three.texts")))
    check("3D-Ansicht: Infozeile nennt Maschinen und offenen Bedarf", "3 Maschinen" in t.locator("#v3Info").inner_text() and "2 Bedarf offen" in t.locator("#v3Info").inner_text(), t.locator("#v3Info").inner_text())
    check("3D-Ansicht: Zeichenflaeche im Fenster, kein Ton", t.locator("#v3Box canvas").count() == 1 and t.evaluate("__audio") == 0)
    check("3D-Ansicht: kein seitliches Scrollen", not t.evaluate("document.documentElement.scrollWidth > window.innerWidth"))
    check("3D-Ansicht: ohne Stoerung kein Alarmbalken", not t.locator("#v3Alarm").is_visible())

    d0 = t.evaluate("__three.disposed")
    t.evaluate("machines.find(m => m.id === 1).status = 'broken'; render();"); t.wait_for_timeout(200)
    check("3D-Ansicht: Stoerung von aussen -> Alarmbalken im Fenster mit Name", t.locator("#v3Alarm").is_visible() and "Bagger 1" in t.locator("#v3Alarm").inner_text(), t.locator("#v3Alarm").inner_text())
    check("3D-Ansicht: Neuaufbau gibt alte Texturen frei, Modelle bleiben 3", t.evaluate("__three.disposed") > d0 and len(t.evaluate("__three.machines()")) == 3)
    check("3D-Ansicht: Status steht als Text am Schild (Defekt)", "Defekt" in t.evaluate("__three.texts"))
    t.evaluate("machines.find(m => m.id === 13).site = 's3'; machines.find(m => m.id === 13).status = 'running'; render();"); t.wait_for_timeout(200)
    check("3D-Ansicht: Maschine kommt dazu -> 4 Modelle", len(t.evaluate("__three.machines()")) == 4, str(t.evaluate("__three.machines()")))
    t.evaluate("machines.find(m => m.id === 13).site = null; machines.find(m => m.id === 13).status = 'off'; machines.find(m => m.id === 1).status = 'running'; render();"); t.wait_for_timeout(200)
    check("3D-Ansicht: Maschine geht -> wieder 3 Modelle, Alarm weg", len(t.evaluate("__three.machines()")) == 3 and not t.locator("#v3Alarm").is_visible())
    t.evaluate("needs.push({id:'x1', site:'s3', text:'<img src=x onerror=alert(1)> Zement', author:'t', createdBy:'t', createdAt:new Date().toISOString(), done:false, doneBy:''}); render();"); t.wait_for_timeout(200)
    check("3D-Ansicht: Benutzertext nur auf der Zeichenflaeche, nie als HTML", any("<img src=x onerror=alert(1)>" in x for x in t.evaluate("__three.texts")) and t.locator("#v3d img").count() == 0)

    t.click("#v3Close"); t.wait_for_timeout(200)
    check("3D-Ansicht schliessen: Fenster zu, Renderer freigegeben, Kontext beendet, Zeichenflaeche entfernt",
          not t.locator("#v3d").is_visible() and t.evaluate("__three.rendererDisposed") == 1 and t.evaluate("__three.contextLost") == 1 and t.locator("#v3Box canvas").count() == 0)
    t.click("#open3dBtn"); t.wait_for_timeout(300)
    check("3D-Ansicht: erneut oeffnen -> zweiter Renderer, 3 Modelle", t.evaluate("__three.renderers.length") == 2 and len(t.evaluate("__three.machines()")) == 3)
    t.keyboard.press("Escape")
    focus_id = t.evaluate("document.activeElement && document.activeElement.id")        # sofort lesen: das Neuzeichnen der Demo kann den Fokus spaeter wieder nehmen (gilt fuer alle Knoepfe)
    t.wait_for_timeout(200)
    check("3D-Ansicht: Escape schliesst und gibt frei", not t.locator("#v3d").is_visible() and t.evaluate("__three.rendererDisposed") == 2)
    check("3D-Ansicht: Fokus geht beim Schliessen zurueck auf den Knopf 3D-Ansicht", focus_id == "open3dBtn", str(focus_id))

    # Werkhof, viele Maschinen, Moduswechsel, geloeschte Baustelle
    t.evaluate("selectSite('depot')"); t.wait_for_timeout(200)
    t.click("#open3dBtn"); t.wait_for_timeout(300)
    check("3D-Ansicht: Werkhof zeigt seine Maschinen (13, 14, 15)", sorted(t.evaluate("__three.machines()")) == [13, 14, 15] and "Werkhof" in t.locator("#v3Title").inner_text(), str(t.evaluate("__three.machines()")))
    t.evaluate("sites.push({id:'q', name:'Gross', sparte:'strasse', lat:47.2, lng:8.8}); for(let i=0;i<30;i++) machines.push({id:'g'+i, name:'M'+i, typ:'LKW', sparte:'strasse', site:'q', status:'running', reason:''}); selectSite('q')"); t.wait_for_timeout(200)
    t.keyboard.press("Escape"); t.click("#open3dBtn"); t.wait_for_timeout(300)
    check("3D-Ansicht: ab 25 Maschinen werden 24 gezeigt und das steht ehrlich dabei", len(t.evaluate("__three.machines()")) == 24 and "24 davon gezeigt" in t.locator("#v3Info").inner_text() and "30 Maschinen" in t.locator("#v3Info").inner_text(), t.locator("#v3Info").inner_text())
    t.evaluate("sites = sites.filter(s => s.id !== 'q'); machines = machines.filter(m => m.site !== 'q'); selected = 's3'; render();"); t.wait_for_timeout(200)
    check("3D-Ansicht: Baustelle verschwindet -> Fenster schliesst von selbst", not t.locator("#v3d").is_visible() and t.evaluate("__three.rendererDisposed") == 4, str(t.evaluate("__three.rendererDisposed")))
    t.click("#open3dBtn"); t.wait_for_timeout(300)
    t.evaluate("setMode('leicht', true)"); t.wait_for_timeout(300)
    check("3D-Ansicht: Wechsel auf Leicht schliesst das Fenster", not t.locator("#v3d").is_visible() and t.evaluate("__three.rendererDisposed") == 5 and t.locator("#open3dBtn").count() == 0)

    # Untergrund und Querschnitt im 3D-Fenster (Demo: Abwasser ohne Tiefe, Wasser 1.2 m, Ø 150, PE)
    u = raw_page(1280, 900, stubs=True); u.goto(URL + "?modus=3d"); u.wait_for_timeout(800)
    u.click("#open3dBtn"); u.wait_for_timeout(300)
    check("Untergrund: Knoepfe erst mit dem 3D-Modul (Leicht bleibt schlank)", u.locator("#v3Under").count() == 1 and l.locator("#v3Under").count() == 0)
    check("Untergrund: Knoepfe 'Untergrund' und 'Querschnitt' im 3D-Fenster, zu Beginn aus", u.locator("#v3Under").is_visible() and u.get_attribute("#v3Under", "aria-pressed") == "false" and not u.locator("#v3Section").is_visible() and not u.locator("#v3Hint").is_visible())
    u.click("#v3Under"); u.wait_for_timeout(200)
    und = u.evaluate("(()=>{ const out = []; __three.lastScene.traverse(o => { if(o.userData && o.userData.under) out.push(o.userData.under); }); return out; })()")
    check("Untergrund: Rohre der Leitungen in eingetragener Tiefe (Wasser 1.2 m), ohne Tiefe 1 m", set(x["id"] for x in und) == {"z1", "z2"} and all(x["depth"] == 1.2 for x in und if x["id"] == "z2") and all(x["depth"] == 1 for x in und if x["id"] == "z1"), str(und[:3]))
    check("Untergrund: Boden halb durchsichtig, Schilder mit Durchmesser und Tiefe, ohne Tiefe 'Tiefe ?'", u.evaluate("Object.keys(v3.mats).some(k => k[0] === 'u')") and "Ø 150 mm · 1,2 m tief · PE" in u.evaluate("__three.texts") and "Tiefe ?" in u.evaluate("__three.texts"))
    check("Untergrund: Infozeile ehrlich (ohne Tiefe angenommen, Mindestdicke) und Hinweis Werkleitungsplan", "1 ohne Tiefe: 1 m angenommen" in u.inner_text("#v3Info") and "mindestens 25 cm" in u.inner_text("#v3Info") and u.locator("#v3Hint").is_visible() and "Werkleitungsplan" in u.inner_text("#v3Hint"), u.inner_text("#v3Info"))
    check("Untergrund: Kamera darf unter den Boden", u.evaluate("v3.controls.maxPolarAngle") > 1.6 and u.get_attribute("#v3Under", "aria-pressed") == "true")
    u.click("#v3Cut"); u.wait_for_timeout(200)
    check("Querschnitt: ohne gezeichnete Strasse Schnitt West-Ost durch die Mitte, Abwasser geschnitten", u.locator("#v3Section").is_visible() and "Schnitt West–Ost" in u.text_content("#v3Section") and [h["d"]["id"] for h in u.evaluate("v3.section.hits")] == ["z1"])
    u.evaluate("""drawings.push({ id:'r1', site:'s3', kind:'strasse', geom:{ type:'LineString', coordinates:[[8.8200, 47.2255], [8.8226, 47.2263]] }, label:'<b>Bahnhofstr.</b>', breite:7,
      querschnitt:{ links:[{ t:'trottoir', b:2 }], rechts:[{ t:'trottoir', b:2 }] }, seite:'beide', richtung:'beide', zustand:'', notiz:'', by:'Demo', createdBy:'demo', at:'' }); render();"""); u.wait_for_timeout(300)
    hits = u.evaluate("v3.section.hits.map(h => [h.d.id, h.s])")
    check("Querschnitt: quer durch die gezeichnete Strasse, beide Leitungen geschnitten (Wasser links, Abwasser rechts)", sorted(h[0] for h in hits) == ["z1", "z2"] and [h for h in hits if h[0] == "z2"][0][1] < 0 < [h for h in hits if h[0] == "z1"][0][1], str(hits))
    sec = u.text_content("#v3Section")
    check("Querschnitt: Zeichnung mit Fahrbahn, Trottoir, Rohren, Tiefe und Himmelsrichtung, Name nur als Text", u.locator("#v3Section svg.secsvg").count() == 1 and u.locator("#v3Section ellipse").count() == 2
          and "Querschnitt durch Strasse <b>Bahnhofstr.</b>" in sec and u.locator("#v3Section b").count() == 0 and "Wasser Ø150 · 1,2 m" in sec and "Abwasser · Tiefe ?" in sec and "Fahrbahn" in sec and "Trottoir" in sec
          and "Norden" in sec and "Süden" in sec and "keine Messung" in sec and "ersetzen keinen Werkleitungsplan" in sec, sec)
    check("Querschnitt: Schnittlinie als helle Wand in der 3D-Ansicht", u.evaluate("(()=>{ let n = 0; __three.lastScene.traverse(o => { if(o.userData && o.userData.cut) n++; }); return n; })()") == 1)
    u.click("#v3Cut"); u.click("#v3Under"); u.wait_for_timeout(200)
    check("Untergrund aus: keine Rohre, Querschnitt zu, Hinweis weg", u.evaluate("(()=>{ let n = 0; __three.lastScene.traverse(o => { if(o.userData && (o.userData.under || o.userData.cut)) n++; }); return n; })()") == 0 and not u.locator("#v3Section").is_visible() and not u.locator("#v3Hint").is_visible())
    u.click("#v3Under"); u.click("#v3Close"); u.wait_for_timeout(200)
    check("Untergrund: beim Schliessen alles frei, beim naechsten Oeffnen wieder aus", u.evaluate("__three.rendererDisposed") == 1 and u.get_attribute("#v3Under", "aria-pressed") == "false")

    # Fehlerfaelle: kein WebGL, three.js nicht ladbar
    w = raw_page(1280, 800, stubs=True); w.goto(URL + "?modus=3d"); w.wait_for_timeout(700)
    w.evaluate("window.__noWebGL = true"); w.click("#open3dBtn"); w.wait_for_timeout(300)
    check("Kein WebGL: Hinweis auf den Modus Leicht, Fenster zu, nichts haengt", not w.locator("#v3d").is_visible() and "Modus Leicht" in w.locator("#toast").inner_text() and w.evaluate("__three.renderers.length") == 0, w.locator("#toast").inner_text())
    nl = raw_page(1280, 800); nl.goto(URL + "?modus=3d"); nl.wait_for_timeout(700)
    nl.click("#open3dBtn"); nl.wait_for_timeout(600)
    check("three.js nicht ladbar: Hinweis, Fenster zu, Seite lebt weiter", not nl.locator("#v3d").is_visible() and "3D konnte nicht geladen werden" in nl.locator("#toast").inner_text() and nl.locator("#detail strong").count() >= 1, nl.locator("#toast").inner_text())
    b.close()

print()
print("Fehler im Browser:", errors)
bad = [n for n, ok in checks if not ok]
print("Ergebnis: %d von %d Pruefungen bestanden" % (len(checks) - len(bad), len(checks)))
if bad: print("Nicht bestanden:", bad)
