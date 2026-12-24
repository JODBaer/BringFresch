# app_rezepte.js

*Rezepte & Saison: Saisonliste, Rezeptsuche, Katalog (Gericht wählen), eigenes Rezept, Webseiten,*

`static/app_rezepte.js` · 525 Zeilen · Platz 14 von 26 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (33): `CORE`, `DATA`, `DAYS`, `DEFAULT_SERVINGS`, `DIET_LABEL`, `MONTHS`, `SEARCH_SITE_KEY`, `SITES_KEY`, `allRecipes`, `copyText`, `currentMonth`, `effectiveDiet`, `esc`, `fitsDiet`, `guessMeat`, `importer`, `inSeason`, `load`, `makeDay`, `meMember`, `nutritionHTML`, `otherPlan`, `pickRecipe`, `popularCounts`, `recipeByLink`, `recipeHref`, `refresh`, `save`, `savePlan`, `searchKey`, `searchName`, `state`, `toast`
- [app_wahl.js](app_wahl.md) (5): `imgSpan`, `pushCandidates`, `renderVote`, `saveVote`, `watchImages`
- [app_foto.js](app_foto.md) (3): `dropFoto`, `openFormFoto`, `saveFormFoto`
- [app_sync.js](app_sync.md) (3): `api`, `connected`, `settingsChanged`
- [app_plan.js](app_plan.md) (2): `countDish`, `renderDays`
- [app_einlesen.js](app_einlesen.md) (1): `photoForLink`
- [core.js](core.md) (19): `DEFAULT_SERVINGS`, `SEARCH_SITES`, `byPopularity`, `cleanNutrition`, `effectiveDiet`, `fitsDiet`, `inSeason`, `isSimple`, `isSocialLink`, `nutritionFor`, `nutritionTag`, `parseRecipeText`, `pickRecipe`, `recipeMatches`, `sameLink`, `searchHref`, `searchSite`, `timeText`, `webSearchLinks`
- [store.js](store.md): `SEARCH_SITE_KEY`, `SITES_KEY`
- WG-Server: `/recipe` → [worker/index.js](worker-index.md)

## Wird benutzt von

- [app_plan.js](app_plan.md) (5): `linkIn`, `openCatalog`, `openRecipeForm`, `renderSites`, `useRecipe`
- [app_sync.js](app_sync.md) (3): `renderCatalog`, `renderMyRecipes`, `renderSites`
- [app_einlesen.js](app_einlesen.md) (2): `openRecipeForm`, `renderSites`
- [app_alle.js](app_alle.md) (2): `openRecipeForm`, `renderSites`
- [app_hof.js](app_hof.md) (1): `vegLook`
- [app_wahl.js](app_wahl.md) (1): `openRecipeForm`
- [app_kochen.js](app_kochen.md) (1): `openRecipeForm`
- [app_start.js](app_start.md) (1): `setupSeason`

## Bietet an (BF_APP)

`useRecipe`, `vegLook`, `setupSeason`, `openCatalog`, `openRecipeForm`, `linkIn`, `renderSites`, `renderMyRecipes`, `renderCatalog`

---
Zurück: [App-Karte](../app-karte.md)
