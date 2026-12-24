# app_einkauf.js

*Einkauf: Liste (zu kaufen / auf Bring! / Grundvorrat), kopieren, Bring! füllen per Teilen/Kopieren.*

`static/app_einkauf.js` · 212 Zeilen · Platz 9 von 26 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (19): `CORE`, `DAYS`, `STORE`, `bringPayload`, `copyText`, `esc`, `foldOpen`, `isOpenWeek`, `isoWeek`, `listLine`, `load`, `plusWeek`, `refresh`, `save`, `shownWeek`, `state`, `toBuyItems`, `toast`, `zoomed`
- [app_vorrat.js](app_vorrat.md) (7): `cookSwHtml`, `knappShopHtml`, `onBringVorratHtml`, `renderTray`, `stapleTarget`, `toggleOnBring`, `vorratShopHtml`
- [app_sync.js](app_sync.md) (6): `api`, `connected`, `reloadBring`, `sentBefore`, `setBringList`, `syncToBring`
- [core.js](core.md) (7): `bringPayload`, `groupByCategory`, `groupByDish`, `isoWeek`, `noLongerNeeded`, `otherOnBring`, `plusWeek`
- [store.js](store.md): `SHOP_SORT_KEY`
- WG-Server: `/bring/list` → [worker/index.js](worker-index.md) · `/bring/remove` → [worker/index.js](worker-index.md) · `/bring/sync` → [worker/index.js](worker-index.md) · `/bring/unbuy` → [worker/index.js](worker-index.md)

## Wird benutzt von

- [app_vorrat.js](app_vorrat.md) (3): `markedBring`, `renderShop`, `shopMarked`
- [app.js](app.md) (1): `renderShop`
- [app_sync.js](app_sync.md) (1): `openHandoff`

## Bietet an (BF_APP)

`shopMarked`, `markedBring`, `renderShop`, `openHandoff`

---
Zurück: [App-Karte](../app-karte.md)
