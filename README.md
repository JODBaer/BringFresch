# 🥬 BringFresh

WG-Menüplaner mit Schweizer Saisongemüse. Die WG wählt gemeinsam 7 Znacht für die Woche, die App rechnet die Mengen für alle Anwesenden (plus Reste fürs Zmittag) und schreibt die Einkaufsliste direkt in **Bring!**. Geplant wird in BringFresh, eingekauft und abgehakt in der Bring!-App.

Ein privates Projekt für die eigene WG, kein Produkt. «Obsonare» ist der frühere Name und bleibt nur in Code, Doku und Adresse.

**App:** <https://obsonare.pages.dev/> (auf dem Handy öffnen → «Zum Home-Bildschirm»). Die alte Adresse `jodbaer.github.io/BringFresch` zeigt nur noch, wie man umzieht.

**Doku-Übersicht mit Graphen:** [docs/uebersicht.md](docs/uebersicht.md) (auch als Obsidian-Vault nutzbar)

## Erster Start

Neues Handy: **Einladungslink** öffnen (Einstellungen → Mehr → «Mitbewohner einladen», gilt 7 Tage) oder **WG-Name + PIN** eingeben → **«Wer bist du?»** antippen (leere WG: sich selbst eintragen). Fertig.
Mit «Verbinden» gelten die [Nutzungsbedingungen, Datenschutz und Cookies](https://obsonare.pages.dev/rechtliches.html) (auch klein unten in den Einstellungen). «Ohne WG ausprobieren» = nur auf diesem Handy.
Unsere WG: Name **`Allmen`** + bisheriger PIN (`wg1` geht auch; schon verbundene Handys merken nichts).

## Bedienung

Unten vier Seiten: **Plan · Einkauf · Rezepte · Einstellungen**. iPhone bekommt den Glas-Stil, Android Material 3, automatisch.

**Plan**
- **Tag oder Gericht** antippen = auf-/zuklappen: Zutaten mit Mengen, Link zum Rezept, «Wechseln» (Karten mit Suche, «Beliebt bei euch» zuerst).
- **Gericht nach rechts wischen** = gekocht (durchgestrichen), nach links = doch nicht.
- **Gericht lange drücken und ziehen** = mit einem anderen Tag tauschen.
- **Kreise** = wer mitisst, antippen = an/ab. **+G** im offenen Tag = ein Gast mehr (bis vier).
- **Zahl** rechts = Portionen (Personen + Gäste + Reste), **▾** daneben = Reste +0 bis +6.
- **Kalender-Knopf** unten links = Wochenwahl («Wählen» mit Punkt = du bist noch dran).
- **Nächste Woche** ab Dienstag: oben rechts «KW … →» antippen oder seitlich wischen. Die Wochenwahl gilt Mo–Mi für diese, ab Donnerstag für die nächste Woche. Am Montag wird die geplante Woche zur laufenden; ist nichts geplant, beginnt sie leer, mit «Wochenwahl» und «Letzte Woche übernehmen».

**Einkauf**
- **Kaufen**: Zeile antippen = vormerken. Gesendet wird erst mit dem Knopf unten rechts.
- **Auf Bring!**: die ganze Bring!-Liste, auch was jemand direkt in Bring! eingetragen hat.
- **Vorrat**: Zeile antippen = leer / wieder da.
- **🧺 Markt**: Hofläden und Märkte in der Nähe.

**Rezepte**
- Karten durchsuchen, ordnen und filtern (einfach, ≤ 30 Min., proteinreich, leicht, vegi, Hauptgemüse). Karte antippen = umdrehen, dort «Tag wählen ▾» = einplanen.
- **«+ Einfügen»**: Foto mit KI (Foto oder Screenshot in der eigenen KI-App lesen lassen, Antwort einfügen), Text, von Hand oder Link einer Rezeptseite.
- **Bleistift** = eigenes Rezept bearbeiten oder löschen, andere als eigene Kopie anpassen.

**Einstellungen**
- Oben die Verbindung zu Bring! und «Du bist», alles andere unter **«Mehr»**: Mitbewohner, Kalender, Benachrichtigungen, Stil und Farben.
- Mitbewohner, Znacht-Zeit, Rezeptseiten und eigene Rezepte gelten für die ganze WG, Änderungen gehen von selbst an alle.

## So funktioniert's

1. **🃏 Wochenwahl**: 14 Gerichte – 12 saisonale (halb vegi, halb Fleisch) + 2 schnelle/Reste (⚡ Pizza, Nuggets, Gnocchi … · ♻️ Resteessen). Alle tippen auf dem eigenen Handy ihre Favoriten an, optional mit Wunschtag. «Neu mischeln» tauscht Gerichte ohne Stimme aus.
2. **📅 Plan**: Die Top 7 landen an Tagen, an denen ihre Fans zuhause sind. Haben alle gewählt, zeigt das Ranking pro Gericht den vorgeschlagenen Tag, antippen = ändern.
3. **🛒 Bring! füllen**: Gemeinsame Basis + Protein pro Person (Fleisch / Vegi, z.B. Vegi-Nuggets für Jo) + Salat.
   - Fehlendes kommt direkt auf Bring!, mit Bring!-Bild (z.B. «Kürbis · 1 kg, Butternuss-Kürbis»).
   - Was schon drauf steht, bleibt; braucht der Plan mehr, ist die neue Menge vorausgewählt. Danach «Rückgängig».
   - In Bring! gekauft = steht in der App für alle unter «Gekauft».
4. **Grundvorrat**: Jeder Artikel ist da oder leer, ohne Mengen. Leeres erscheint beim Einkauf als Vorschlag, nichts geht ungefragt auf Bring!. In Bring! abgehakt = wieder da. Gilt für die ganze WG.
5. **Abgleich** zwischen den Handys geht von selbst; Herunterziehen = sofort.
6. **📅 Kalender**: Alle Znacht als Abo im iPhone-, Google- oder Outlook-Kalender (nur die Abende, an denen du mitisst).
7. **🔔 Benachrichtigungen** (pro Handy, freiwillig): jemand hat gewählt, Anstupser, Markt oder Hof einmal pro Woche.

**Wer hat recht?** Bring! für «was steht auf der Liste» (BringFresh fragt immer neu nach). BringFresh (WG-Server) für Plan, Stimmen und Grundvorrat. Der Bot nimmt nur weg, was er selbst gesetzt hat.

Rezepte (Stand 31.12.2026): 9 Grundrezepte mit Saisongemüse + 45 Klassiker, Schnelle und Reste + 183 importierte von Schweizer Rezeptseiten (verlinkt aufs Original, monatlich abgeglichen) + eigene Rezepte (mit allen WGs geteilt, im Formular abschaltbar).

## Aufbau

| Ordner | Inhalt |
|---|---|
| `static/` | Die App (HTML/JS, läuft offline) – veröffentlicht auf Cloudflare Pages |
| `umzug/` | Umzugsseite unter der alten Adresse (GitHub Pages) |
| `worker/` | Cloudflare Worker: Bring!-Sync über Bot-Konto, gemeinsamer Plan/Vorrat/Wochenwahl, Kalender-Abo, Benachrichtigungen. Einrichtung: [worker/README.md](worker/README.md) |
| `tools/` | Rezept-Import (monatlicher Abgleich), Bring!-Katalog (`update_bring_catalog.mjs`), App-Icons (`make_icons.py`), Live-Check (`check_live.ps1`) |
| `tests/` | Automatische Tests, siehe [Tests](#tests) |
| `docs/design/` | Design-Vorgabe der Plan-Ansicht (Spezifikation + lauffähiger Prototyp) |

Ohne Worker funktioniert alles auf einem Handy; Bring! dann über Teilen/Kopieren.

## Mehrere WGs

Ein WG-Server für alle WGs, jede WG sieht nur ihre eigenen Daten (Plan, Stimmen, Vorrat, Mitbewohner, Rezepte, Kalender).

| | Erste WG (unsere) | Weitere WGs |
|---|---|---|
| Name in der App | `Allmen` (oder `wg1`; `MAIN_WG` in `worker/wrangler.toml`) | z.B. `sonnenhof` (gross/klein, Umlaute egal) |
| PIN | Secret `WG_PIN` (wie bisher) | nur als Hash in KV (`wgs:<name>`) |
| Daten in KV | ohne Präfix (wie bisher) | `w:<name>:…` |
| Bring! | gleicher Bot, eigene Liste | gleicher Bot, eigene Liste – **muss selbst gewählt werden** |

Schutz vor der falschen Liste: Eine weitere WG schreibt nirgends hin, bis sie ihre Liste gewählt hat. Listen, die eine andere WG benutzt (auch unsere), sind gar nicht wählbar.
10 falsche PINs = 15 Minuten gesperrt (pro WG und Absender).

### Neue WG einrichten (Anleitung)

1. **WG anlegen** auf der Seite <https://obsonare.pages.dev/neue-wg.html> (eigener Link, in der App nicht verlinkt): Name, PIN der neuen WG und zur Freigabe der PIN der ersten WG. Gibt gleich den Einladungslink, dann fällt Schritt 3 auf den Handys weg.
   Oder von Hand am PC (mit `npx wrangler login`):
   ```bash
   node tools/new_wg.mjs "Sonnenhof"          # WG-Server
   node tools/new_wg.mjs "Sonnenhof" --stage  # zum Ausprobieren auf der Test-Version
   ```
   Fragt den PIN verdeckt (mind. 4 Zeichen, zweimal). Gibt WG-Name und Kalender-Link aus.
2. **Bring!-Liste teilen**: Die neue WG lädt in ihrer Bring!-App **allmenbot@gmail.com** in ihre Einkaufsliste ein. Im Bot-Konto (Bring!-App/Web mit dem Bot anmelden) die Einladung annehmen.
3. **Handys verbinden**: Jede Person öffnet <https://obsonare.pages.dev/>, «Zum Home-Bildschirm», gibt WG-Name + PIN ein und tippt sich unter «Wer bist du?» an. Die erste Person trägt sich selbst ein, die anderen Mitbewohner kommen beim Verbinden dazu (oder unter Einstellungen → Mehr).
4. **Liste wählen**: beim ersten Start unter «Bring! verbinden» oder später unter Einstellungen → Mehr → «Bring!-Liste wählen». Erst danach geht «Bring! füllen».
5. Optional: Einstellungen → Mehr → Kalender «Abonnieren».

**WG löschen**: im Cloudflare-Dashboard → KV → Namespace `WG` alle Schlüssel `w:<name>:…`, `wgs:<name>`, `cal:<token>` und `listowner:<uuid>` der WG löschen (Backups laufen nach 30 Tagen ab).
**PIN ändern**: WG löschen (nur `wgs:<name>` und `cal:<token>`) und mit `new_wg.mjs` gleich neu anlegen – die Daten unter `w:<name>:` bleiben.
Später eigener Bot pro WG: noch nicht eingebaut (heute ein Bot für alle; wird er gesperrt, trifft es alle WGs).

## Tests

Ein Befehl, ohne Internet, jedes Mal gleich (feste Uhr Di 10.11.2026, fester Zufall, Bring! und WG-Server nachgebaut). Braucht Node 22 und Edge oder Chrome:

```bash
cd tests && npm ci && npm run ci        # Syntax, App, 2 Handys + Worker, Worker, Layout + UI im Browser
npm run ci -- --shots                    # dazu Bildschirmfotos in tests/shots/ (UI: tests/shots/ui/)
npm run ci -- --no-layout --no-ui        # ohne Browser
npm run ui                               # nur der UI-Test
```

Am Schluss steht `PASS: alles grün` oder `FAIL: …` (dann Exit-Code 1). Läuft gleich unter Windows, Linux und in GitHub Actions.
Browser: Edge oder Chrome wird automatisch gefunden, sonst `BROWSER=/pfad/zu/chrome`. Kein Browser installiert (z.B. Linux-Server)? Einmal `npm run chrome` – lädt Chrome nach `tests/.chrome/`, der Test findet ihn dort.

**UI-Test** (`tests/ui_e2e.mjs`): bedient die App wie ein Mensch in einem echten Chrome (Handy 390×844 mit Touch): tippt, schreibt, wählt aus, wischt, zieht herunter – durch Plan, Wochenwahl, Bring! füllen, Einkauf, Vorrat, Rezepte, Einstellungen und als iPhone und Android, hell und dunkel, an einem Dienstag, Donnerstag (nächste Woche) und Montag (Wochenwechsel). Der WG-Server ist der echte Worker-Code, im Test-Prozess mit nachgebautem Bring! (Listen «WG», «Ferien» und die reservierte «Home-test») – kein Internet, keine Zugangsdaten. Jeder Schritt meldet `PASS`/`FAIL`, bei Fehlern liegt ein Foto `FEHLER-….png` in `tests/shots/ui/`. Nicht headless bedienbar und darum nachgestellt: Teilen-Blatt (die App kopiert stattdessen), Zwischenablage (wird mitgeschrieben), Farb-/Zeitwähler (Wert wird gesetzt), Öffnen von `bring://`/`webcal://` (geprüft werden Hinweis und Link).

### Neuen Test hinzufügen

Neue Abläufe gehören in `tests/ui_e2e.mjs` in einen der Abläufe A (iPhone, ohne/mit WG-Server), B (Android, verbunden, Bring!) oder C (Donnerstag/Montag). Ein Schritt:

```js
await step(A, "Gäste am Montag: +1", async () => {
  await goTab(A, "plan");                                 // plan | shop | season | wg
  await tap(A, '.prow[data-i="0"] .pday');                 // antippen wie mit dem Finger (muss sichtbar sein)
  await tap(A, '.prow[data-i="0"] [data-guests]');
  await until(A, () => document.querySelector('.prow[data-i="0"] [data-guests]').textContent === "G", "Gäste zählen nicht");
});
```

Hilfsfunktionen: `tap` (antippen), `typeInto` (Feld antippen + tippen), `choose` (Auswahlliste), `pickNative` (Farb-/Zeitwähler), `swipe`/`pullDown` (wischen/herunterziehen), `until` (warten, bis etwas im Browser stimmt), `toastIs` (Hinweis abwarten), `expect` (prüfen), `text`/`count`/`titles`/`dayTitle`/`ctaCount` (lesen), `shot` (Foto bei `--shots`), `noHScroll` (kein seitliches Scrollen). Auf Seite des WG-Servers: `kvJson("plan")` (Speicher), `wg()` (Artikel in Bring! «WG»), `workerCall("/plan", …)` (ein anderes Handy spielen). Danach `cd tests && npm run ui`.

| Wo | Was |
|---|---|
| lokal (Windows, Linux) | `npm run ci` (einzeln: `npm test`, `npm run layout`, `npm run ui`) |
| GitHub Actions, Pull Request | schnelle Tests, Browser nur nach geänderten Dateien – `ci.yml` |
| GitHub Actions, Push auf `main` | **Test-Version** aktualisieren → Live-Test gegen echtes Bring! (Liste «Home-test» des Bots, räumt auf) – `stage.yml` |
| GitHub Actions, Release | alle Tests → WG-Server und App auf `obsonare.pages.dev`, nur wenn alles grün ist – `deploy-pages.yml` |
| nur von Hand | Live-Test «Home-test»: `tests\stage_live.ps1` (fragt den Test-PIN) · WG-Server: `tests\e2e_live.ps1`, `tools\check_live.ps1` |

**Test-Version** (zum Ausprobieren, ohne die WG zu stören): <https://bringfrisch-test.bringfrisch-worker.workers.dev>
– orange «TEST»-Band, eigener Test-Server mit eigenem Speicher und eigenem Test-PIN, schreibt **nur** in die Bring!-Liste «Home-test» des Bots (kann technisch nicht auf die WG-Liste).
Seite und Server sind **ein** Worker (`bringfrisch-test`). Von Hand aktualisieren: `node tools/build_stage.mjs`, dann `cd worker && npx wrangler deploy --env stage`.
Einmalig einrichten (alle Zugangsdaten, Schritt für Schritt, nichts wird angezeigt): `powershell -ExecutionPolicy Bypass -File tools\setup-secrets.ps1` – GitHub-Anmeldung, Cloudflare Account-ID (automatisch) und API-Token, Test-Server mit Bot-Zugang und Test-PIN.

**Release**: Kleine Fixes gehen nach einem Merge auf `main` von selbst zur WG, sobald alle Tests grün sind. Neue Funktionen (`feat`) erst nach **«Freigeben»** in der Test-Version (oranges «TEST»-Band antippen). Von Hand geht es mit einem Tag:

```bash
git tag vX.Y.Z && git push origin vX.Y.Z   # nächste freie Nummer
```

Fortschritt unter GitHub → Actions. Rote Tests = keine neue Version; die Bildschirmfotos (Layout + UI) liegen dann als Artefakt «test-shots» beim Lauf.

## Kosten

Nichts. Cloudflare Free Plan (App und WG-Server) + GitHub. Eine WG mit 4 Leuten braucht weit unter 1 % der Gratis-Limits (zwei WGs ebenso; Engpass zuerst: 1 000 KV-«list»/Tag, v.a. offene Wochenwahl) (100 000 Aufrufe/Tag, 1 000 Speicher-Schreibvorgänge/Tag). Zahlen: Cloudflare-Dashboard → Workers & Pages → bringfrisch → Metrics.
