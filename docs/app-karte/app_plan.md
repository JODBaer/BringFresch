# app_plan.js

*Plan-Ansicht: Kopf, Tage (auf/zu, Esser, Reste, Zeit), Menü-Blatt «Gericht wechseln», Dichte d1–d3,*

`static/app_plan.js` · 724 Zeilen · Platz 8 von 23 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (37): `CORE`, `COUNTS_KEY`, `DATA`, `DAYS`, `DEFAULT_SERVINGS`, `DINNER_KEY`, `ME_KEY`, `MONTHS`, `allRecipes`, `canPlanNext`, `cleanIngredient`, `copyText`, `currentMonth`, `esc`, `formatAmount`, `formatCookAmount`, `generateWeek`, `importer`, `inSeason`, `initialsMap`, `isoWeek`, `load`, `makeDay`, `nextPlan`, `nutritionHTML`, `nutritionOf`, `plusWeek`, `popularCounts`, `portionsFor`, `recipeHref`, `recipeLinkLabel`, `refresh`, `save`, `savePlan`, `state`, `toast`, `todayIndex`
- [app_wahl.js](app_wahl.md) (3): `imgSpan`, `markWahl`, `watchImages`
- [app_rezepte.js](app_rezepte.md) (3): `linkIn`, `openCatalog`, `openRecipeForm`
- [app_sync.js](app_sync.md) (2): `bringDiff`, `settingsChanged`
- [core.js](core.md) (15): `DEFAULT_SERVINGS`, `cleanIngredient`, `formatAmount`, `formatCookAmount`, `guestsOf`, `inSeason`, `isoWeek`, `plusWeek`, `portionsFor`, `recipeMatches`, `seasonChoices`, `swapDishes`, `timeText`, `toggleSeasonKey`, `withSeason`
- [store.js](store.md): `COUNTS_KEY`, `DINNER_KEY`, `ME_KEY`

## Wird benutzt von

- [app_sync.js](app_sync.md) (7): `dragging`, `justDragged`, `renderCta`, `renderHeader`, `scroller`, `setChip`, `tapStart`
- [app_wahl.js](app_wahl.md) (4): `countDish`, `planRandomWeek`, `renderDays`, `setWeekView`
- [app_start.js](app_start.md) (4): `fitDensity`, `importPlanFromHash`, `renderHeader`, `renderSeasonHint`
- [app.js](app.md) (2): `renderCta`, `renderDays`
- [app_rezepte.js](app_rezepte.md) (2): `countDish`, `renderDays`
- [app_alle.js](app_alle.md) (2): `countDish`, `setWeekView`
- [app_einstellungen.js](app_einstellungen.md) (2): `renderDays`, `toggleEater`
- [app_schritt.js](app_schritt.md) (2): `fitDensity`, `scroller`
- [app_theme.js](app_theme.md) (1): `fitDensity`

## Bietet an (BF_APP)

`renderHeader`, `renderSeasonHint`, `renderCta`, `toggleEater`, `planRandomWeek`, `setWeekView`, `importPlanFromHash`, `renderDays`, `scroller`, `fitDensity`, `countDish`, `setChip`, `tapStart`, `dragging`, `justDragged`

---
Zurück: [App-Karte](../app-karte.md)
