# app_plan.js

*Plan-Ansicht: Kopf, Tage (auf/zu, Esser, Reste, Zeit), Menü-Blatt «Gericht wechseln», Dichte d1–d3,*

`static/app_plan.js` · 892 Zeilen · Platz 8 von 24 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (45): `CORE`, `COUNTS_KEY`, `DATA`, `DAYS`, `DEFAULT_SERVINGS`, `DINNER_KEY`, `ME_KEY`, `MONTHS`, `STORE`, `allRecipes`, `canViewNext`, `cleanIngredient`, `copyText`, `currentMonth`, `esc`, `formatAmount`, `formatCookAmount`, `generateWeek`, `importer`, `inSeason`, `initialsMap`, `isOpenWeek`, `isoWeek`, `load`, `makeDay`, `meMember`, `nextPlan`, `normalizeWeek`, `nutritionHTML`, `nutritionOf`, `onBack`, `plusWeek`, `popularCounts`, `portionsFor`, `recipeHref`, `recipeLinkLabel`, `refresh`, `save`, `savePlan`, `shownWeek`, `state`, `subscribe`, `toast`, `todayIndex`, `zoomed`
- [app_wahl.js](app_wahl.md) (4): `markWahl`, `openVoteFor`, `renderVote`, `watchImages`
- [app_rezepte.js](app_rezepte.md) (4): `linkIn`, `openRecipeForm`, `renderSites`, `useRecipe`
- [app_sync.js](app_sync.md) (2): `bringDiff`, `settingsChanged`
- [app_alle.js](app_alle.md) (1): `recipeCards`
- [core.js](core.md) (18): `DEFAULT_SERVINGS`, `cleanIngredient`, `formatAmount`, `formatCookAmount`, `guestsOf`, `inSeason`, `isoWeek`, `plusWeek`, `portionsFor`, `recipeFilter`, `recipeGroups`, `recipeMatches`, `resetGuests`, `seasonChoices`, `swapDishes`, `timeText`, `toggleSeasonKey`, `withSeason`
- [store.js](store.md): `COUNTS_KEY`, `DINNER_KEY`, `LAST_PLAN_KEY`, `ME_KEY`, `RECIPE_SORT_KEY`

## Wird benutzt von

- [app_sync.js](app_sync.md) (8): `dragging`, `justDragged`, `renderCta`, `renderHeader`, `scroller`, `setChip`, `swiping`, `tapStart`
- [app_wahl.js](app_wahl.md) (4): `countDish`, `planRandomWeek`, `renderDays`, `setWeekView`
- [app_start.js](app_start.md) (3): `fitDensity`, `renderHeader`, `renderSeasonHint`
- [app.js](app.md) (2): `renderCta`, `renderDays`
- [app_alle.js](app_alle.md) (2): `countDish`, `setWeekView`
- [app_einstellungen.js](app_einstellungen.md) (2): `renderDays`, `toggleEater`
- [app_rezepte.js](app_rezepte.md) (1): `countDish`
- [app_einlesen.js](app_einlesen.md) (1): `dayIngredients`
- [app_theme.js](app_theme.md) (1): `fitDensity`

## Bietet an (BF_APP)

`dayIngredients`, `openMenuSheet`, `renderHeader`, `renderSeasonHint`, `renderCta`, `toggleEater`, `planRandomWeek`, `setWeekView`, `renderDays`, `scroller`, `fitDensity`, `countDish`, `setChip`, `tapStart`, `dragging`, `justDragged`, `swiping`

Von keiner anderen Datei benutzt: `openMenuSheet`

---
Zurück: [App-Karte](../app-karte.md)
