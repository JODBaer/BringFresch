# Übergabe – Stand 29.12.2026

Ein neuer Chat startet von hier aus, ohne einen alten Chat zu öffnen.

## Stand

- **Bei der WG:** v1.23.1.
- **In `main` und in der Test-App, wartet auf «Freigeben»** (Freigeben schickt alles zusammen):
  - Umzug der WG auf `obsonare.pages.dev`, alte Adresse zeigt die Umzugsseite (PR 110)
  - 13 % weniger: Kochseite, eigene Fotos und doppelte Rezeptlisten weg, Vorrat nur da oder leer (PR 118)
  - einfacher bedienen, doppelte Wege weg (PR 119)
- Der Tag `v1.23.2` fehlt (nur Doku, PR 117): ausgeliefert, aber GitHub lehnte den Tag ab, weil inzwischen ein Workflow auf `main` geändert war. Kein Handlungsbedarf.
- **Offene Issues und PRs:** am 29.12. keine. Aktuelles immer auf GitHub nachsehen.

## Entschieden, nicht mehr fragen

- Name in der App: «BringFresh». «Obsonare» bleibt in Code, Doku und Adresse (24.12.).
- WG-Ranking steht nach den 14 Gerichten (17.12.).
- Karte «Nächster Schritt» und Bring!-Chip oben im Plan sind weg (16.12.).
- Geplant wird in der App, eingekauft und abgehakt in der Bring!-App (24.12.).
- Gekocht = Gericht nach rechts wischen, ausdrücklich kein Knopf (24.12.).
- Keine Rangliste, wer plant oder kocht (24.12.).
- Weg und nicht zurückholen (29.12.): Seite «Kochen», eigene Fotos und Kamera, alte Rezeptliste mit «Rezept suchen» und Saisonliste, Mengen und Inventur im Vorrat, Plan-Link, Kalender-Datei. Gespeicherte Fotos bleiben auf dem Server.

## Als Nächstes

1. Joshua testet in der Test-App und gibt frei.
2. **Praxistest**: eine echte Woche mit der WG. Neues erst danach.
3. Danach `plan.md`, «UX: einfach von Anfang an»: Rest von Schritt 3 (eigene Rezepte überall anpassen, gemeinsame Rezept-Seite), dann 4 (Senden) und 7 (Einstellungen). Zuerst HTML-Entwurf, Joshua entscheidet.
4. Umzug der WG auf `obsonare.pages.dev`: entschieden 25.12., Ablauf in `docs/umzug-obsonare.md`.

## Zweige auf GitHub, die nicht in `main` sind

`claude/project-thread-…` gehören zu laufenden Arbeiten, ausser `…-r2i69k`. Joshua hat am 24.12. zugestimmt, die vier Zweige mit «löschen ✓» zu entfernen. Claude darf auf GitHub keine Zweige löschen, das geht nur von Hand unter https://github.com/JODBaer/BringFresch/branches/all. Fehlen sie dort, sind sie erledigt.

| Zweig | Was | Wie weiter |
|---|---|---|
| `ccr-c75d431f-nkpfcv` | Hofläden-Daten (OpenStreetMap) | **behalten**, der Workflow `hoflaeden.yml` schreibt dorthin |
| `claude/project-thread-r2i69k` | Karte «Nächster Schritt» | löschen ✓, ist als PR 50 in `main` |
| `docs/ux-plan`, `ccr-55880068-nwi06w` | ältere Fassungen von `plan.md` | löschen ✓, Inhalt steht in `main` |
| `rezepte-import-ch` | angefangener Import, Liste mit 38 Rezept-Links | löschen ✓, der fertige Import ist seit v1.13.0 in `main` |
| `ccr-315f8b43-5aq49r` | Speicher-Umzug `bringfrisch_*` → `obsonare_*` | löschbar, sobald Joshua den Umbau 2.0.0 absagt |

## Neuen Chat starten

1. `main` holen (`git checkout main && git pull`), diese Datei und `CLAUDE.md` lesen.
2. Vor Code-Änderungen eigener Worktree, abgeben per PR mit Auto-Merge.
3. Welche Pläne es gibt und was davon gilt: [Übersicht, «Pläne für Claude»](uebersicht.md#pläne-für-claude).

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
