# Übergabe – Stand 4.12.2026

Alle Chats sind abgeschlossen. Ein neuer Chat startet von hier aus, ohne einen alten Chat zu öffnen.

## Stand

- `main` = **v1.19.0**, für die WG veröffentlicht (Tests grün, WG-Server + GitHub Pages). Nichts wartet auf eine Freigabe.
- Lokal: nur der Hauptordner auf `main`, keine Arbeitsordner (`.claude/worktrees/` leer), keine lokalen Zweige ausser `main`.
- Offene Issues: keine.

## Zuletzt erledigt (3.–4.12.)

- Architektur-Übersicht `docs/design/obsonare-architektur.html` auf Stand (17 Screens, Test `tests/architektur.test.mjs`, neu bauen mit `node tools/build_architektur.mjs`).
- Schritt 0 «Einfach & saisonal» abgeschlossen (plan.md): Karten zeigen die Zahl der Zutaten.
- Gäste: eigener Kreis «G»/«G2» im Plan, an allen 7 Tagen eintragbar, zählen immer mit (Portionen + Einkauf), jede Woche beginnt ohne Gäste (Issue #42).

## In Arbeit (16.12.)

- **PR 62** (Zweig `claude/project-thread-34ss3b`, Entwurf, CI grün, noch nicht mergen – Joshua schaut das Design an): Plan oben ohne Karte «Nächster Schritt» und ohne Bring!-Chip; Wochenwahl-Knopf = kleiner Kalender «KW» unten links (nur Plan, roter Punkt = fällig); Wochenwahl mit den 14 Saison-Gerichten in 2 Spalten, darunter Ranking + Übernehmen, dann direkt «Rezepte» wie der Reiter (3 pro Zeile, Kopf «↑ Wochenwahl» bleibt oben, «Wählen» = kommt in die Wahl). Vorschau zum Durchklicken: `docs/design/wochenwahl-rezepte-vorschau.html` (echte App in einer Datei).
- Offen: Platz des WG-Rankings (nach den 14 / ganz unten / schwebender Knopf) – Joshua entscheidet.
- Ganzer UI-Test hat 4 Fehler (Donnerstag/Montag-Ablauf C, C2, D), dieselben auch auf `main` – eigenes Thema.

## Als Nächstes

- **plan.md, Abschnitt «UX: einfach von Anfang an», Schritt 2** – «Nächster Schritt»-Karte oben im Plan. Zuerst HTML-Entwurf, Joshua entscheidet.
- Offene Rückmeldungen 27.11. in plan.md (Bring!/KI öffnen, eigene Rezepte anpassen, Instagram-Link, Wochenwahl-Knopf) gehören zu den Schritten 2, 3 und 5.

## Zweige auf GitHub, die nicht in `main` sind

Alle gesichert (gepusht); nichts davon geht verloren, nichts davon ist in Arbeit.

| Zweig | Was | Wie weiter |
|---|---|---|
| `ccr-315f8b43-5aq49r` | Speicher-Umzug `bringfrisch_*` → `obsonare_*` (Obsonare 2.0.0) | Erst mit «Obsonare 2.0.0 Umbau starten», siehe `docs/uebergabe-obsonare-2.md` |
| `rezepte-import-ch` | WIP gezielter Rezept-Import (gemuese.ch, schweizerfleisch.ch) | Rezept-Import pendent; bei Bedarf von dort weitermachen |
| `ccr-c75d431f-nkpfcv` | Hofläden-Daten (OpenStreetMap), letzter Stand 1.12. | Daten kommen sonst über den Workflow `hoflaeden.yml`; Zweig nur noch Archiv |
| `ccr-55880068-nwi06w`, `docs/ux-plan` | ältere plan.md-Fassungen | Inhalt steht in `main` (plan.md); löschbar |

## Neuen Chat starten

1. Hauptordner auf `main` (`git checkout main && git pull`).
2. CLAUDE.md gilt; vor Code-Änderungen eigener Worktree, abgeben per PR mit Auto-Merge.
3. Für die nächste Aufgabe: plan.md → «Als Nächstes» / Schritt 2.

---

## Verwandt

- [Obsonare – Übersicht](uebersicht.md)
- [Obsonare – Plan](../plan.md)
- [Übergabe: Obsonare 2.0.0 – Umbau](uebergabe-obsonare-2.md)
- [Teststrategie (Pareto / Lean Six Sigma, Joshua 19.11.2026)](teststrategie.md)
- [Obsonare – Kontext für Claude](../CLAUDE.md)
- [Übergabe: Umbau (Review-Chat) → nächster Chat](uebergabe-umbau.md)
- [Obsonare v2.0.0 – Neuigkeiten und Release (Stand 15.11.2026, letzter Commit 9a56156)](uebergabe-v2.md)
- [Übergabe: Salat-Rezepte + «Extra / Side Dish» pro Tag](uebergabe-extras-rezepte.md)
