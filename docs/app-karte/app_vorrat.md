# app_vorrat.js

*Grundvorrat (Variante C, docs/design/grundvorrat-varianten.html): Mengen pro Artikel, Knappes und*

`static/app_vorrat.js` · 629 Zeilen · Platz 10 von 26 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (19): `CORE`, `DAYS`, `MONTHS`, `STORE`, `bringItemId`, `bringPayload`, `cleanIngredient`, `copyText`, `esc`, `foldOpen`, `hasWord`, `load`, `refresh`, `saveStaples`, `shownWeek`, `state`, `subscribe`, `toast`, `weekKey`
- [app_sync.js](app_sync.md) (5): `api`, `connected`, `sentBefore`, `setBringList`, `undoBring`
- [app_einkauf.js](app_einkauf.md) (3): `markedBring`, `renderShop`, `shopMarked`
- [core.js](core.md) (25): `bookWeek`, `bringItemId`, `bringPayload`, `bringSuggest`, `cleanIngredient`, `emptyWeeks`, `hasWord`, `isBooked`, `isKnapp`, `isOld`, `knappAb`, `monthsSince`, `normName`, `oftLeer`, `packText`, `partPayload`, `qtyLevels`, `qtyText`, `setQty`, `stapleUse`, `unbookWeek`, `vPack`, `vQty`, `vUnit`, `weekKey`
- [store.js](store.md): `SHOP_SORT_KEY`
- WG-Server: `/bring/list` → [worker/index.js](worker-index.md) · `/bring/remove` → [worker/index.js](worker-index.md) · `/bring/sync` → [worker/index.js](worker-index.md)

## Wird benutzt von

- [app_einkauf.js](app_einkauf.md) (7): `cookSwHtml`, `knappShopHtml`, `onBringVorratHtml`, `renderTray`, `stapleTarget`, `toggleOnBring`, `vorratShopHtml`
- [app_sync.js](app_sync.md) (3): `nowYm`, `onBringNow`, `stapleTarget`

## Bietet an (BF_APP)

`stapleTarget`, `onBringNow`, `toggleOnBring`, `stapleFor`, `vorratShopHtml`, `knappShopHtml`, `onBringVorratHtml`, `renderTray`, `cookSwHtml`, `toggleLeer`, `renderStaples`, `openItem`, `openCompare`, `nowYm`

Von keiner anderen Datei benutzt: `stapleFor`, `toggleLeer`, `renderStaples`, `openItem`, `openCompare`

---
Zurück: [App-Karte](../app-karte.md)
