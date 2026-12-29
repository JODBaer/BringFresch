# app_vorrat.js

*Grundvorrat: jeder Artikel ist «da» oder «leer» (Joshua 29.12., vorher Mengen, Packungen, Inventur), und die*

`static/app_vorrat.js` · 318 Zeilen · Platz 10 von 24 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (12): `CORE`, `bringItemId`, `bringPayload`, `cleanIngredient`, `copyText`, `esc`, `refresh`, `saveStaples`, `shownWeek`, `state`, `subscribe`, `toast`
- [app_sync.js](app_sync.md) (5): `api`, `connected`, `sentBefore`, `setBringList`, `undoBring`
- [app_einkauf.js](app_einkauf.md) (3): `markedBring`, `renderShop`, `shopMarked`
- [core.js](core.md) (7): `bringItemId`, `bringPayload`, `bringSuggest`, `cleanIngredient`, `normName`, `partPayload`, `stapleUse`
- WG-Server: `/bring/list` → [worker/index.js](worker-index.md) · `/bring/remove` → [worker/index.js](worker-index.md) · `/bring/sync` → [worker/index.js](worker-index.md)

## Wird benutzt von

- [app_einkauf.js](app_einkauf.md) (6): `leerShopHtml`, `onBringVorratHtml`, `renderTray`, `stapleTarget`, `toggleOnBring`, `vorratShopHtml`
- [app_sync.js](app_sync.md) (2): `onBringNow`, `stapleTarget`

## Bietet an (BF_APP)

`stapleTarget`, `onBringNow`, `toggleOnBring`, `vorratShopHtml`, `leerShopHtml`, `onBringVorratHtml`, `renderTray`, `openCompare`

Von keiner anderen Datei benutzt: `openCompare`

---
Zurück: [App-Karte](../app-karte.md)
