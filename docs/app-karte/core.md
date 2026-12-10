# core.js

*reine Regeln (Woche, Portionen, Zutaten, Einkaufsliste). Kein Bildschirm, kein Speicher, kein Netz.*

`static/core.js` · 1536 Zeilen · Platz 5 von 22 in der Ladereihenfolge

Reine Regeln (`BF_CORE`), ohne Bildschirm/Speicher/Netz. Auch vom Worker importiert.

## Benutzt von

- [app.js](app.md) (29)
- [app_plan.js](app_plan.md) (15)
- [app_einkauf.js](app_einkauf.md) (5)
- [app_vorrat.js](app_vorrat.md) (24)
- [app_hof.js](app_hof.md) (8)
- [app_rezepte.js](app_rezepte.md) (17)
- [app_wahl.js](app_wahl.md) (19)
- [app_alle.js](app_alle.md) (14)
- [app_sync.js](app_sync.md) (4)
- [app_einstellungen.js](app_einstellungen.md) (4)
- [app_einladen.js](app_einladen.md) (1)
- [app_push.js](app_push.md) (3)
- [app_start.js](app_start.md) (3)
- [worker/geteilt.js](worker-geteilt.md)
- [worker/kalender.js](worker-kalender.md)
- [worker/push.js](worker-push.md)
- [worker/rezept.js](worker-rezept.md)

## Angeboten: 128 Namen

`inviteLink`, `parseJoin`, `wallClock`, `isQuiet`, `QUIET_FROM`, `QUIET_TO`, `voteMessage`, `openDays`, `marketDue`, `bringReminder`, `searchFarms`, `parseHours`, `openState`, `hoursText`, `distKm`, `farmKey`, `farmPlaces`, `farmWeek`, `farmGroups`, `nearestFarm`, `favFarm`, `routeUrl`, `seasonVeg`, `kmlExport`, `kmlLayers`, `specialWhen`, `nthWeekday`, `specialDays`, `specialUpcoming`, `swapDishes`, `groupByDish`, `groupByCategory`, `popularity`, `byPopularity`, `recipeSource`, `groupBySource`, `normName`, `bringSuggest`, `vUnit`, `vPack`, `vQty`, `knappAb`, `isKnapp`, `setQty`, `boughtStaple`, `stapleUse`, `isBooked`, `bookWeek`, `unbookWeek`, `weeksBetween`, `emptyWeeks`, `oftLeer`, `monthsSince`, `isOld`, `qtyText`, `packText`, `qtyLevels`, `effectiveDiet`, `fitsDiet`, `inSeason`, `dietGroup`, `pickRecipe`, `backupRecipe`, `pickCandidates`, `cleanCandidates`, `dishKey`, `sameDish`, `canonicalUrl`, `sameLink`, `uniqueRecipes`, `SEARCH_SITES`, `searchSite`, `searchHref`, `webSearchLinks`, `recipeMatches`, `foldText`, `votersOf`, `ranking`, `assignDays`, `expandBases`, `baseMonths`, `baseVariants`, `seasonChoices`, `withSeason`, `toggleSeasonKey`, `legacyBaseId`, `RECIPE_SORTS`, `recipeGroups`, `RECIPE_FILTERS`, `recipeFilter`, `mainVeg`, `isSimple`, `activeMin`, `totalMin`, `timeBadge`, `timeText`, `ingredientCount`, `rankDays`, `moveDay`, `dayReason`, `carryOver`, `DEFAULT_SERVINGS`, `isoWeek`, `weekKey`, `plusWeek`, `mondayOf`, `weekAfter`, `portionsFor`, `guestsOf`, `resetGuests`, `formatAmount`, `formatCookAmount`, `cleanIngredient`, `hasWord`, `inStaples`, `bringLookup`, `bringItemId`, `bringPayload`, `shoppingList`, `nutrientOf`, `nutritionFor`, `cleanNutrition`, `nutritionTag`, `nutritionText`, `GOAL_LABEL`, `GOAL_WORD`, `goalsOf`, `toggleGoal`

Ausserhalb von core.js nirgends erwähnt (nur intern oder in Tests): `QUIET_FROM`, `QUIET_TO`, `parseHours`, `openState`, `distKm`, `farmKey`, `farmPlaces`, `farmWeek`, `kmlExport`, `specialWhen`, `nthWeekday`, `specialDays`, `recipeSource`, `groupBySource`, `weeksBetween`, `dishKey`, `canonicalUrl`, `foldText`, `baseMonths`, `baseVariants`, `inStaples`, `bringLookup`, `nutrientOf`, `nutritionText`, `GOAL_LABEL`

---
Zurück: [App-Karte](../app-karte.md)
