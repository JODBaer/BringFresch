# app_foto.js

*eigene Fotos zu Gerichten (Joshua 24.12.): aufnehmen oder aus der Galerie, im Rezept-Formular und nach «gekocht».*

`static/app_foto.js` · 273 Zeilen · Platz 17 von 26 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (6): `STORE`, `load`, `refresh`, `save`, `state`, `toast`
- [app_sync.js](app_sync.md) (1): `connected`
- [store.js](store.md): `FOTOS_KEY`
- WG-Server: `/foto` → [worker/index.js](worker-index.md) · `/fotos` → [worker/index.js](worker-index.md)

## Wird benutzt von

- [app_rezepte.js](app_rezepte.md) (3): `dropFoto`, `openFormFoto`, `saveFormFoto`
- [app_wahl.js](app_wahl.md) (3): `fotoKey`, `isFotoKey`, `loadFoto`
- [app_plan.js](app_plan.md) (2): `fotoKey`, `openFoto`
- [app_sync.js](app_sync.md) (1): `pullFotos`
- [app_kochen.js](app_kochen.md) (1): `openFoto`

## Bietet an (BF_APP)

`fotoKey`, `isFotoKey`, `loadFoto`, `pullFotos`, `setFoto`, `dropFoto`, `openFormFoto`, `saveFormFoto`, `openFoto`, `shrinkFoto`

Von keiner anderen Datei benutzt: `setFoto`, `shrinkFoto`

---
Zurück: [App-Karte](../app-karte.md)
