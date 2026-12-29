# core.js

*reine Regeln (Woche, Portionen, Zutaten, Einkaufsliste). Kein Bildschirm, kein Speicher, kein Netz.*

`static/core.js` · 1598 Zeilen · Platz 4 von 24 in der Ladereihenfolge

Reine Regeln (`BF_CORE`), ohne Bildschirm/Speicher/Netz. Auch vom Worker importiert.

## Benutzt von

- [app.js](app.md) (28)
- [app_plan.js](app_plan.md) (18)
- [app_einkauf.js](app_einkauf.md) (7)
- [app_vorrat.js](app_vorrat.md) (7)
- [app_hof.js](app_hof.md) (8)
- [app_rezepte.js](app_rezepte.md) (6)
- [app_einlesen.js](app_einlesen.md) (6)
- [app_wahl.js](app_wahl.md) (23)
- [app_alle.js](app_alle.md) (14)
- [app_sync.js](app_sync.md) (2)
- [app_einstellungen.js](app_einstellungen.md) (4)
- [app_einladen.js](app_einladen.md) (1)
- [app_push.js](app_push.md) (3)
- [app_schritt.js](app_schritt.md) (1)
- [app_start.js](app_start.md) (2)
- [worker/geteilt.js](worker-geteilt.md)
- [worker/kalender.js](worker-kalender.md)
- [worker/push.js](worker-push.md)
- [worker/rezept.js](worker-rezept.md)

## Angeboten: 112 Namen

`partPayload`, `partOnBring`, `photoPrompt`, `parseRecipeText`, `isSocialLink`, `aiUrl`, `inviteLink`, `parseJoin`, `wallClock`, `isQuiet`, `QUIET_FROM`, `QUIET_TO`, `voteMessage`, `openDays`, `marketDue`, `bringReminder`, `searchFarms`, `parseHours`, `openState`, `hoursText`, `distKm`, `farmKey`, `farmPlaces`, `farmGroups`, `nearestFarm`, `favFarm`, `routeUrl`, `seasonVeg`, `kmlLayers`, `specialWhen`, `nthWeekday`, `specialDays`, `specialUpcoming`, `swapDishes`, `groupByDish`, `groupByCategory`, `popularity`, `recipeSource`, `groupBySource`, `normName`, `bringSuggest`, `stapleUse`, `effectiveDiet`, `fitsDiet`, `inSeason`, `dietGroup`, `pickRecipe`, `backupRecipe`, `pickCandidates`, `cleanCandidates`, `dishKey`, `sameDish`, `canonicalUrl`, `sameLink`, `uniqueRecipes`, `recipeSearch`, `webSearchLinks`, `recipeMatches`, `foldText`, `votersOf`, `ranking`, `assignDays`, `expandBases`, `baseMonths`, `seasonChoices`, `withSeason`, `toggleSeasonKey`, `legacyBaseId`, `RECIPE_SORTS`, `recipeGroups`, `RECIPE_FILTERS`, `recipeFilter`, `mainVeg`, `isSimple`, `activeMin`, `totalMin`, `timeBadge`, `timeText`, `ingredientCount`, `rankDays`, `moveDay`, `dayReason`, `carryOver`, `DEFAULT_SERVINGS`, `isoWeek`, `weekKey`, `plusWeek`, `mondayOf`, `weekAfter`, `portionsFor`, `guestsOf`, `resetGuests`, `formatAmount`, `formatCookAmount`, `cleanIngredient`, `hasWord`, `inStaples`, `bringLookup`, `bringItemId`, `bringPayload`, `shoppingList`, `boughtOf`, `noLongerNeeded`, `otherOnBring`, `dayExtras`, `nutrientOf`, `nutritionFor`, `cleanNutrition`, `nutritionTag`, `GOAL_WORD`, `goalsOf`, `toggleGoal`

Ausserhalb von core.js nirgends erwähnt (nur intern oder in Tests): `partOnBring`, `QUIET_FROM`, `QUIET_TO`, `parseHours`, `openState`, `distKm`, `farmKey`, `farmPlaces`, `specialWhen`, `nthWeekday`, `specialDays`, `recipeSource`, `groupBySource`, `dishKey`, `canonicalUrl`, `foldText`, `baseMonths`, `inStaples`, `bringLookup`, `dayExtras`, `nutrientOf`

---
Zurück: [App-Karte](../app-karte.md)
