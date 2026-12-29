# Übergabe – Stand 24.12.2026

Ein neuer Chat startet von hier aus, ohne einen alten Chat zu öffnen.

## Stand

- **Bei der WG:** v1.20.0.
- **In `main` und in der Test-App, wartet auf «Freigeben»** (PR 66 bis 98, Freigeben schickt alles zusammen):
  - Name «BringFresh» mit «FerObsonia hebdomadis» klein daneben, Ausprobieren ohne unsere Namen (PR 86)
  - «Foto mit KI», Text einfügen (PR 78)
  - Gericht durchstreichen = gekocht (PR 83)
  - Reiter «Auf Bring!» mit der ganzen Liste (PR 79), «Vorschlag»/«Wählen» im Plan (PR 77), Wochenwahl-Kacheln (PR 66)
  - Zurück auf Android (PR 81), am echten Handy noch nicht geprüft
  - Beim nächsten Release zusätzlich unter `https://obsonare.pages.dev` (PR 87); bis dahin gibt es die Adresse nicht
- **Vor dem Freigeben beheben:** #93 und #94, sonst kauft die WG doppelt oder zu wenig.
- **Offene PRs:** 92 (Wischen wie beim Mail-Archivieren, #89) und 101 (Lücke unter dem Titelbalken). Aktuelles immer auf GitHub nachsehen.

## Offene Issues

| Issue | Was | Stand |
|---|---|---|
| #93, #94, #95 | Wochentest, Einkauf: Abgehaktes steht wieder unter «Kaufen» · höhere Menge wird nicht gemeldet · Zutaten gewechselter Gerichte bleiben auf Bring! | in Arbeit, in dieser Reihenfolge |
| #96, #97 | Wochentest, neue Woche: alter Plan steht als «Wochenplan» da · «von letzter Woche» fehlt am Montag | zuerst Vorschlag an Joshua, dann bauen |
| #82, #84, #91, #100 | Titel der Wochenwahl soll beim Scrollen stehen bleiben, «alte Wochenwahl bitte» | widerspricht #65 (PR 66 lässt ihn verschwinden). Joshua fragen, welche Fassung gemeint ist |
| #82 (zweiter Teil) | Titel «BringFresh» beim Scrollen verkleinern, Filter der Rezepte oben anheften | offen |
| #85, #99 | Grundvorrat im Einkauf: «rückgängig machen» · Darstellungsfehler bei der nächsten Woche | offen, bei #85 zuerst nachfragen, was gemeint ist |
| #90 | Woche wechseln durch Wischen geht nur auf den Menüs | offen |

## Entschieden, nicht mehr fragen

- Name in der App: «BringFresh». «Obsonare» bleibt in Code, Doku und Adresse (24.12.).
- WG-Ranking steht nach den 14 Gerichten (17.12.).
- Karte «Nächster Schritt» und Bring!-Chip oben im Plan sind weg (16.12.).
- Geplant wird in der App, eingekauft und abgehakt in der Bring!-App (24.12.).
- Gekocht = Gericht nach rechts wischen, ausdrücklich kein Knopf (24.12.).
- Keine Rangliste, wer plant oder kocht (24.12.).
- Weg und nicht zurückholen (29.12.): Seite «Kochen», eigene Fotos und Kamera, alte Rezeptliste mit «Rezept suchen» und Saisonliste, Mengen und Inventur im Vorrat, Plan-Link, Kalender-Datei. Gespeicherte Fotos bleiben auf dem Server.

## Als Nächstes

1. Issues oben, zuerst #93 und #94. Joshua testet in der Test-App und gibt frei.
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
