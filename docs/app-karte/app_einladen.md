# app_einladen.js

*Erster Start in 3 Schritten (plan.md Schritt 1, Entwurf docs/design/erster-start-entwurf.html, Joshua 25.11.):*

`static/app_einladen.js` · 172 Zeilen · Platz 19 von 22 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (8): `CORE`, `DEFAULT_SYNC_URL`, `ME_KEY`, `copyText`, `esc`, `load`, `state`, `toast`
- [app_einstellungen.js](app_einstellungen.md) (3): `closeWelcome`, `connectWelcome`, `openWelcome`
- [app_sync.js](app_sync.md) (2): `api`, `connected`
- [app_wahl.js](app_wahl.md) (1): `openVoteFor`
- [core.js](core.md) (1): `inviteLink`
- [store.js](store.md): `ME_KEY`
- WG-Server: `/bring/lists` → [worker/index.js](worker-index.md) · `/bring/target` → [worker/index.js](worker-index.md) · `/invite` → [worker/index.js](worker-index.md) · `/join` → [worker/index.js](worker-index.md)

## Wird benutzt von

- [app_einstellungen.js](app_einstellungen.md) (2): `afterWho`, `showWelcomeStep`
- [app_start.js](app_start.md) (1): `joinFromLink`

## Bietet an (BF_APP)

`joinFromLink`, `afterWho`, `showWelcomeStep`, `openInvite`

Von keiner anderen Datei benutzt: `openInvite`

---
Zurück: [App-Karte](../app-karte.md)
