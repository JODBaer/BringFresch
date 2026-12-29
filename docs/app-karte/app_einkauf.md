# app_einkauf.js

*Einkauf: Liste (zu kaufen / auf Bring! / Grundvorrat).*

`static/app_einkauf.js` · 185 Zeilen · Platz 9 von 24 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (17): `CORE`, `DAYS`, `STORE`, `bringPayload`, `esc`, `foldOpen`, `isOpenWeek`, `isoWeek`, `load`, `plusWeek`, `refresh`, `save`, `shownWeek`, `state`, `toBuyItems`, `toast`, `zoomed`
- [app_vorrat.js](app_vorrat.md) (7): `leerShopHtml`, `onBringNow`, `onBringVorratHtml`, `renderTray`, `stapleTarget`, `toggleOnBring`, `vorratShopHtml`
- [app_sync.js](app_sync.md) (5): `api`, `connected`, `reloadBring`, `sentBefore`, `setBringList`
- [core.js](core.md) (7): `bringPayload`, `groupByCategory`, `groupByDish`, `isoWeek`, `noLongerNeeded`, `otherOnBring`, `plusWeek`
- [store.js](store.md): `SHOP_SORT_KEY`
- WG-Server: `/bring/list` → [worker/index.js](worker-index.md) · `/bring/remove` → [worker/index.js](worker-index.md) · `/bring/sync` → [worker/index.js](worker-index.md) · `/bring/unbuy` → [worker/index.js](worker-index.md)

## Wird benutzt von

- [app_vorrat.js](app_vorrat.md) (3): `markedBring`, `renderShop`, `shopMarked`
- [app.js](app.md) (1): `renderShop`

## Bietet an (BF_APP)

`shopMarked`, `markedBring`, `renderShop`

---
Zurück: [App-Karte](../app-karte.md)
