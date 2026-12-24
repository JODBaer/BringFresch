# Übergabe – Stand 24.12.2026

Ein neuer Chat startet von hier aus, ohne einen alten Chat zu öffnen.

## Stand

- **Bei der WG:** v1.20.0 (Wochenwahl in zwei Spalten, Kalender-Knopf unten links).
- **In `main` und damit für die Test-App, wartet auf «Freigeben»:** PR 66 (Kacheln etwas kürzer, Rezepte 3 pro Zeile, Titelbalken fährt weg) und PR 77 («Vorschlag» und «Wählen» im Plan, Einkauf vergisst keine Sorten mehr, Issues #67–#70).
- **Offene Pull Requests, noch nicht in `main`** (Stand 24.12., kurz nach Mitternacht; auf GitHub nachsehen):
  - PR 78: Gerichte per «Foto mit KI» und Text einfügen (plan.md Schritt 5)
  - Eigene Fotos zu Gerichten (Rezept-Formular, nach «gekocht») und Link zum Original beim Einlesen (24.12.)
  - PR 79: Reiter «Auf Bring!» zeigt die ganze Bring!-Liste
  - PR 81: Zurück-Geste auf Android (Issue #76), noch am echten Handy prüfen
- **In Arbeit, noch ohne PR:** Seite «Kochen» mit Durchstreichen im Plan = gekocht (Schritt 6).
- **Weitere offene Issues** aus dem App-Test vom 24.12.: #71 zwei Namen (gehört zu Obsonare 2.0.0), #72 «Ohne WG ausprobieren» zeigt unsere Namen, #73 unklare Zeichen, #74 Tippfehler «Mmuskatnuss», #75 Namen in der unteren Leiste auf Android.

## Entschieden, nicht mehr fragen

- WG-Ranking steht nach den 14 Gerichten (17.12.).
- Karte «Nächster Schritt» und Bring!-Chip oben im Plan sind weg (16.12.).
- Geplant wird in Obsonare, eingekauft und abgehakt in der Bring!-App (24.12.).
- Keine Rangliste, wer plant oder kocht (24.12.).

## Als Nächstes

1. Offene PRs und Issues oben abschliessen, Joshua testet in der Test-App.
2. **Praxistest**: eine echte Woche mit der WG. Neues erst danach.
3. Danach `plan.md`, «UX: einfach von Anfang an»: Rest von Schritt 3 (eigene Rezepte überall anpassen, gemeinsame Rezept-Seite), dann 4 (Senden) und 7 (Einstellungen). Zuerst HTML-Entwurf, Joshua entscheidet.
4. «Obsonare 2.0.0» nur auf Joshuas Startsatz, siehe `docs/uebergabe-obsonare-2.md`.

## Zweige auf GitHub, die nicht in `main` sind

Die Zweige `claude/project-thread-…` gehören zu laufenden Arbeiten. Dazu kommen ältere:

| Zweig | Was | Wie weiter |
|---|---|---|
| `ccr-315f8b43-5aq49r` | Speicher-Umzug `bringfrisch_*` → `obsonare_*` (Obsonare 2.0.0) | Vorlage, nicht mergen, siehe `docs/uebergabe-obsonare-2.md` |
| `rezepte-import-ch` | angefangener Rezept-Import (gemuese.ch, schweizerfleisch.ch) | Import ist seit v1.13.0 in `main`; vor dem Löschen kurz vergleichen |
| `ccr-c75d431f-nkpfcv` | Hofläden-Daten (OpenStreetMap) | Der Workflow `hoflaeden.yml` schreibt dorthin, nicht löschen |
| `ccr-55880068-nwi06w`, `docs/ux-plan` | ältere plan.md-Fassungen | Inhalt steht in `main`; löschbar |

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
