# app_push.js

*Benachrichtigungen (Joshua 19.11.): Karte unter Einstellungen (pro Handy) und «Anstupsen» in der Wochenwahl.*

`static/app_push.js` · 269 Zeilen · Platz 20 von 22 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (10): `CORE`, `ME_KEY`, `STORE`, `copyText`, `esc`, `load`, `save`, `state`, `subscribe`, `toast`
- [app_sync.js](app_sync.md) (2): `api`, `connected`
- [app_wahl.js](app_wahl.md) (2): `myId`, `openVoteFor`
- [core.js](core.md) (3): `hoursText`, `openDays`, `searchFarms`
- [store.js](store.md): `FAV_KEY`, `ME_KEY`, `PUSH_KEY`
- WG-Server: `/erinnerung` → [worker/index.js](worker-index.md), [worker/push.js](worker-push.md) · `/push` → [worker/push.js](worker-push.md) · `/push/key` → [worker/push.js](worker-push.md) · `/push/off` → [worker/push.js](worker-push.md) · `/week` → [worker/index.js](worker-index.md), [worker/push.js](worker-push.md)

## Wird benutzt von

- [app_wahl.js](app_wahl.md) (2): `pushSendPrefs`, `renderNudge`
- [app_einstellungen.js](app_einstellungen.md) (1): `pushSendPrefs`
- [app_start.js](app_start.md) (1): `openFromUrl`

## Bietet an (BF_APP)

`renderPush`, `renderNudge`, `pushSendPrefs`, `openFromUrl`

Von keiner anderen Datei benutzt: `renderPush`

---
Zurück: [App-Karte](../app-karte.md)
