# core.js

*reine Regeln (Woche, Portionen, Zutaten, Einkaufsliste). Kein Bildschirm, kein Speicher, kein Netz.*

`static/core.js` · 1758 Zeilen · Platz 4 von 26 in der Ladereihenfolge

Reine Regeln (`BF_CORE`), ohne Bildschirm/Speicher/Netz. Auch vom Worker importiert.

## Benutzt von

- [app.js](app.md) (30)
- [app_plan.js](app_plan.md) (18)
- [app_einkauf.js](app_einkauf.md) (7)
- [app_vorrat.js](app_vorrat.md) (25)
- [app_hof.js](app_hof.md) (8)
- [app_rezepte.js](app_rezepte.md) (19)
- [app_einlesen.js](app_einlesen.md) (6)
- [app_wahl.js](app_wahl.md) (23)
- [app_alle.js](app_alle.md) (14)
- [app_sync.js](app_sync.md) (4)
- [app_einstellungen.js](app_einstellungen.md) (4)
- [app_einladen.js](app_einladen.md) (1)
- [app_push.js](app_push.md) (3)
- [app_schritt.js](app_schritt.md) (1)
- [app_kochen.js](app_kochen.md) (8)
- [app_start.js](app_start.md) (2)
- [worker/geteilt.js](worker-geteilt.md)
- [worker/kalender.js](worker-kalender.md)
- [worker/push.js](worker-push.md)
- [worker/rezept.js](worker-rezept.md)

## Angeboten: 137 Namen

`partPayload`, `partOnBring`, `nextStep`, `leftoverPrompt`, `photoPrompt`, `parseRecipeText`, `isSocialLink`, `aiUrl`, `dayKey`, `inviteLink`, `parseJoin`, `wallClock`, `isQuiet`, `QUIET_FROM`, `QUIET_TO`, `voteMessage`, `openDays`, `marketDue`, `bringReminder`, `searchFarms`, `parseHours`, `openState`, `hoursText`, `distKm`, `farmKey`, `farmPlaces`, `farmGroups`, `nearestFarm`, `favFarm`, `routeUrl`, `seasonVeg`, `kmlLayers`, `specialWhen`, `nthWeekday`, `specialDays`, `specialUpcoming`, `swapDishes`, `groupByDish`, `groupByCategory`, `popularity`, `byPopularity`, `recipeSource`, `groupBySource`, `normName`, `bringSuggest`, `vUnit`, `vPack`, `vQty`, `knappAb`, `isKnapp`, `setQty`, `boughtStaple`, `stapleUse`, `isBooked`, `bookWeek`, `unbookWeek`, `weeksBetween`, `emptyWeeks`, `oftLeer`, `monthsSince`, `isOld`, `qtyText`, `packText`, `qtyLevels`, `effectiveDiet`, `fitsDiet`, `inSeason`, `dietGroup`, `pickRecipe`, `backupRecipe`, `pickCandidates`, `cleanCandidates`, `dishKey`, `sameDish`, `canonicalUrl`, `sameLink`, `uniqueRecipes`, `SEARCH_SITES`, `searchSite`, `searchHref`, `webSearchLinks`, `recipeMatches`, `foldText`, `votersOf`, `ranking`, `assignDays`, `expandBases`, `baseMonths`, `seasonChoices`, `withSeason`, `toggleSeasonKey`, `legacyBaseId`, `RECIPE_SORTS`, `recipeGroups`, `RECIPE_FILTERS`, `recipeFilter`, `mainVeg`, `isSimple`, `activeMin`, `totalMin`, `timeBadge`, `timeText`, `ingredientCount`, `rankDays`, `moveDay`, `dayReason`, `carryOver`, `DEFAULT_SERVINGS`, `isoWeek`, `weekKey`, `plusWeek`, `mondayOf`, `weekAfter`, `portionsFor`, `guestsOf`, `resetGuests`, `formatAmount`, `formatCookAmount`, `cleanIngredient`, `hasWord`, `inStaples`, `bringLookup`, `bringItemId`, `bringPayload`, `shoppingList`, `boughtOf`, `noLongerNeeded`, `otherOnBring`, `dayExtras`, `cookSteps`, `nutrientOf`, `nutritionFor`, `cleanNutrition`, `nutritionTag`, `GOAL_WORD`, `goalsOf`, `toggleGoal`

Ausserhalb von core.js nirgends erwähnt (nur intern oder in Tests): `partOnBring`, `nextStep`, `leftoverPrompt`, `QUIET_FROM`, `QUIET_TO`, `parseHours`, `openState`, `distKm`, `farmKey`, `farmPlaces`, `specialWhen`, `nthWeekday`, `specialDays`, `recipeSource`, `groupBySource`, `weeksBetween`, `dishKey`, `canonicalUrl`, `foldText`, `baseMonths`, `inStaples`, `bringLookup`, `nutrientOf`

---
Zurück: [App-Karte](../app-karte.md)
