# app_alle.js

*Reiter Rezepte = «Alle Rezepte» (Joshua 14.11. / 25.11., Entwurf docs/design/review-2511-entwurf.html):*

`static/app_alle.js` · 239 Zeilen · Platz 17 von 24 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (27): `CORE`, `DATA`, `DAYS`, `DIET_LABEL`, `MONTHS`, `STORE`, `allRecipes`, `canPlanNext`, `canViewNext`, `currentMonth`, `emptyDay`, `esc`, `inSeason`, `isoWeek`, `load`, `makeDay`, `meMember`, `plusWeek`, `recipeHref`, `recipeLinkLabel`, `refresh`, `save`, `savePlan`, `shownWeek`, `state`, `subscribe`, `toast`
- [app_wahl.js](app_wahl.md) (2): `imgSpan`, `watchImages`
- [app_rezepte.js](app_rezepte.md) (2): `openRecipeForm`, `renderSites`
- [app_plan.js](app_plan.md) (2): `countDish`, `setWeekView`
- [app_sync.js](app_sync.md) (1): `connected`
- [core.js](core.md) (14): `RECIPE_FILTERS`, `RECIPE_SORTS`, `activeMin`, `inSeason`, `ingredientCount`, `isoWeek`, `mainVeg`, `plusWeek`, `recipeFilter`, `recipeGroups`, `recipeMatches`, `seasonChoices`, `totalMin`, `withSeason`
- [store.js](store.md): `RECIPE_SORT_KEY`

## Wird benutzt von

- [app_plan.js](app_plan.md) (1): `recipeCards`
- [app_rezepte.js](app_rezepte.md) (1): `renderRecipes`
- [app_wahl.js](app_wahl.md) (1): `recipeCards`
- [app_sync.js](app_sync.md) (1): `renderRecipes`
- [app_start.js](app_start.md) (1): `renderRecipes`

## Bietet an (BF_APP)

`renderRecipes`, `recipeCards`, `filterChips`, `sections`, `sortMode`, `sortOptions`, `sortLabel`

Von keiner anderen Datei benutzt: `filterChips`, `sections`, `sortMode`, `sortOptions`, `sortLabel`

---
Zurück: [App-Karte](../app-karte.md)
