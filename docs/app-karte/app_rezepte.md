# app_rezepte.js

*eigenes Rezept (Formular, auch löschen), «Im Web suchen», Webseiten zum Stöbern, Rezept-Link importieren.*

`static/app_rezepte.js` · 300 Zeilen · Platz 14 von 24 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (16): `CORE`, `DAYS`, `DEFAULT_SERVINGS`, `SITES_KEY`, `esc`, `guessMeat`, `importer`, `load`, `makeDay`, `otherPlan`, `recipeByLink`, `refresh`, `save`, `savePlan`, `state`, `toast`
- [app_wahl.js](app_wahl.md) (3): `pushCandidates`, `renderVote`, `saveVote`
- [app_sync.js](app_sync.md) (3): `api`, `connected`, `settingsChanged`
- [app_plan.js](app_plan.md) (1): `countDish`
- [app_alle.js](app_alle.md) (1): `renderRecipes`
- [app_einlesen.js](app_einlesen.md) (1): `photoForLink`
- [core.js](core.md) (6): `DEFAULT_SERVINGS`, `cleanNutrition`, `isSocialLink`, `parseRecipeText`, `sameLink`, `webSearchLinks`
- [store.js](store.md): `SITES_KEY`
- WG-Server: `/recipe` → [worker/index.js](worker-index.md)

## Wird benutzt von

- [app_plan.js](app_plan.md) (3): `linkIn`, `openRecipeForm`, `renderSites`
- [app_einlesen.js](app_einlesen.md) (2): `openRecipeForm`, `renderSites`
- [app_alle.js](app_alle.md) (2): `openRecipeForm`, `renderSites`
- [app_wahl.js](app_wahl.md) (1): `renderSites`
- [app_sync.js](app_sync.md) (1): `renderSites`

## Bietet an (BF_APP)

`useRecipe`, `openRecipeForm`, `linkIn`, `renderSites`

Von keiner anderen Datei benutzt: `useRecipe`

---
Zurück: [App-Karte](../app-karte.md)
