# app.js

*WG-Menüplaner mit Schweizer Saisongemüse und Bring!-Übergabe.*

`static/app.js` · 450 Zeilen · Platz 7 von 24 in der Ladereihenfolge

## Benutzt

- [app_sync.js](app_sync.md) (5): `connected`, `pushVorratNow`, `scheduleNextPush`, `schedulePlanPush`, `setSyncStatus`
- [app_plan.js](app_plan.md) (2): `renderCta`, `renderDays`
- [app_start.js](app_start.md) (1): `started`
- [app_einkauf.js](app_einkauf.md) (1): `renderShop`
- [app_einstellungen.js](app_einstellungen.md) (1): `renderAttendance`
- [core.js](core.md) (28): `DEFAULT_SERVINGS`, `boughtOf`, `bringItemId`, `bringPayload`, `cleanIngredient`, `dietGroup`, `effectiveDiet`, `expandBases`, `fitsDiet`, `formatAmount`, `formatCookAmount`, `goalsOf`, `hasWord`, `inSeason`, `isoWeek`, `legacyBaseId`, `nutritionFor`, `nutritionTag`, `pickRecipe`, `plusWeek`, `popularity`, `portionsFor`, `recipeSearch`, `sameLink`, `shoppingList`, `uniqueRecipes`, `weekKey`, `withSeason`
- [store.js](store.md): `COUNTS_KEY`, `DINNER_KEY`, `LAST_PLAN_KEY`, `MEMBERS_KEY`, `ME_KEY`, `MODE_KEY`, `NEXT_KEY`, `OS_KEY`, `PLAN_KEY`, `PLAN_UPDATED_KEY`, `PLAN_WEEK_KEY`, `POPULAR_KEY`, `SETTINGS_UPDATED_KEY`, `SHARED_RECIPES_KEY`, `SITES_KEY`, `STAPLES_KEY`, `SYNC_KEY`, `TERMS_KEY`, `THEME_KEY`, `VORRAT_UPDATED_KEY`, `VOTE_KEY`, `WELCOME_KEY`

## Wird benutzt von

- [app_plan.js](app_plan.md) (45): `CORE`, `COUNTS_KEY`, `DATA`, `DAYS`, `DEFAULT_SERVINGS`, `DINNER_KEY`, `ME_KEY`, `MONTHS`, `STORE`, `allRecipes`, `canViewNext`, `cleanIngredient`, `copyText`, `currentMonth`, `esc`, `formatAmount`, `formatCookAmount`, `generateWeek`, `importer`, `inSeason`, `initialsMap`, `isOpenWeek`, `isoWeek`, `load`, `makeDay`, `meMember`, `nextPlan`, `normalizeWeek`, `nutritionHTML`, `nutritionOf`, `onBack`, `plusWeek`, `popularCounts`, `portionsFor`, `recipeHref`, `recipeLinkLabel`, `refresh`, `save`, `savePlan`, `shownWeek`, `state`, `subscribe`, `toast`, `todayIndex`, `zoomed`
- [app_sync.js](app_sync.md) (34): `DEFAULT_MEMBERS`, `DEFAULT_SYNC_URL`, `DINNER_KEY`, `KEYS`, `NEXT_KEY`, `PLAN_UPDATED_KEY`, `SETTINGS_UPDATED_KEY`, `SITES_KEY`, `STORE`, `SYNC_KEY`, `VORRAT_UPDATED_KEY`, `baseKey`, `bringPayload`, `canPlanNext`, `canViewNext`, `currentPlan`, `esc`, `importer`, `isOpenWeek`, `load`, `nextWeekKey`, `normalizeWeek`, `openWeekFrom`, `otherPlan`, `refresh`, `remove`, `save`, `saveStaples`, `setCurrentPlan`, `shownWeek`, `state`, `toast`, `weekKey`, `zoomed`
- [app_wahl.js](app_wahl.md) (30): `CORE`, `DAYS`, `DIET_LABEL`, `ME_KEY`, `STORE`, `VOTE_KEY`, `allRecipes`, `canPlanNext`, `currentMonth`, `dietGroup`, `esc`, `inSeason`, `initialsMap`, `isoWeek`, `load`, `makeDay`, `meMember`, `nextWeekKey`, `nutritionOf`, `plusWeek`, `recipeById`, `recipeHref`, `recipeLinkLabel`, `refresh`, `save`, `savePlan`, `shownWeek`, `state`, `toast`, `weekKey`
- [app_einstellungen.js](app_einstellungen.md) (29): `APP_VERSION`, `CORE`, `DAYS`, `DEFAULT_SYNC_URL`, `DIET_LABEL`, `DINNER_KEY`, `DONATE_URL`, `KEYS`, `LIVE_URL`, `ME_KEY`, `PLAN_UPDATED_KEY`, `SETTINGS_UPDATED_KEY`, `STORE`, `SYNC_KEY`, `TERMS_KEY`, `TEST_URL`, `WELCOME_KEY`, `copyText`, `esc`, `initialsMap`, `load`, `otherPlan`, `portionsFor`, `refresh`, `save`, `saveMembers`, `savePlan`, `state`, `toast`
- [app_alle.js](app_alle.md) (27): `CORE`, `DATA`, `DAYS`, `DIET_LABEL`, `MONTHS`, `STORE`, `allRecipes`, `canPlanNext`, `canViewNext`, `currentMonth`, `emptyDay`, `esc`, `inSeason`, `isoWeek`, `load`, `makeDay`, `meMember`, `plusWeek`, `recipeHref`, `recipeLinkLabel`, `refresh`, `save`, `savePlan`, `shownWeek`, `state`, `subscribe`, `toast`
- [app_start.js](app_start.md) (21): `APP_VERSION`, `CORE`, `KEYS`, `NEXT_KEY`, `PLAN_WEEK_KEY`, `REPO_URL`, `STORE`, `VOTE_KEY`, `WELCOME_KEY`, `isOpenWeek`, `load`, `normalizePlan`, `openWeekFrom`, `refresh`, `remove`, `save`, `saveMembers`, `savePlan`, `state`, `toast`, `weekKey`
- [app_einkauf.js](app_einkauf.md) (19): `CORE`, `DAYS`, `STORE`, `bringPayload`, `copyText`, `esc`, `foldOpen`, `isOpenWeek`, `isoWeek`, `listLine`, `load`, `plusWeek`, `refresh`, `save`, `shownWeek`, `state`, `toBuyItems`, `toast`, `zoomed`
- [app_rezepte.js](app_rezepte.md) (16): `CORE`, `DAYS`, `DEFAULT_SERVINGS`, `SITES_KEY`, `esc`, `guessMeat`, `importer`, `load`, `makeDay`, `otherPlan`, `recipeByLink`, `refresh`, `save`, `savePlan`, `state`, `toast`
- [app_vorrat.js](app_vorrat.md) (12): `CORE`, `bringItemId`, `bringPayload`, `cleanIngredient`, `copyText`, `esc`, `refresh`, `saveStaples`, `shownWeek`, `state`, `subscribe`, `toast`
- [app_einlesen.js](app_einlesen.md) (11): `CORE`, `DEFAULT_SERVINGS`, `STORE`, `allRecipes`, `copyText`, `esc`, `importer`, `load`, `save`, `state`, `toast`
- [app_hof.js](app_hof.md) (10): `CORE`, `DATA`, `STORE`, `esc`, `foldOpen`, `load`, `save`, `state`, `subscribe`, `toast`
- [app_push.js](app_push.md) (10): `CORE`, `ME_KEY`, `STORE`, `copyText`, `esc`, `load`, `save`, `state`, `subscribe`, `toast`
- [app_theme.js](app_theme.md) (9): `MODE_KEY`, `OS_KEY`, `STORE`, `THEME_KEY`, `esc`, `load`, `remove`, `save`, `toast`
- [app_einladen.js](app_einladen.md) (8): `CORE`, `DEFAULT_SYNC_URL`, `ME_KEY`, `copyText`, `esc`, `load`, `state`, `toast`
- [app_schritt.js](app_schritt.md) (5): `canPlanNext`, `nextWeekKey`, `state`, `subscribe`, `weekKey`

## Bietet an (BF_APP)

`onBack`, `zoomed`, `foldOpen`, `meMember`, `nutritionOf`, `nutritionHTML`, `emptyDay`, `DATA`, `CORE`, `isoWeek`, `weekKey`, `plusWeek`, `portionsFor`, `formatAmount`, `formatCookAmount`, `cleanIngredient`, `hasWord`, `bringItemId`, `bringPayload`, `importer`, `DAYS`, `MONTHS`, `DEFAULT_SERVINGS`, `DEFAULT_MEMBERS`, `APP_VERSION`, `DONATE_URL`, `REPO_URL`, `TEST_URL`, `LIVE_URL`, `DEFAULT_SYNC_URL`, `STORE`, `load`, `save`, `remove`, `baseKey`, `SYNC_KEY`, `PLAN_UPDATED_KEY`, `VORRAT_UPDATED_KEY`, `SETTINGS_UPDATED_KEY`, `PLAN_WEEK_KEY`, `DINNER_KEY`, `NEXT_KEY`, `SITES_KEY`, `VOTE_KEY`, `ME_KEY`, `WELCOME_KEY`, `TERMS_KEY`, `COUNTS_KEY`, `OS_KEY`, `THEME_KEY`, `MODE_KEY`, `KEYS`, `state`, `currentPlan`, `otherPlan`, `savePlan`, `saveMembers`, `saveStaples`, `recipeLinkLabel`, `recipeHref`, `hasSteps`, `guessMeat`, `esc`, `currentMonth`, `todayIndex`, `initialsMap`, `toast`, `copyText`, `allRecipes`, `allRecipesFull`, `recipeByLink`, `popularCounts`, `effectiveDiet`, `fitsDiet`, `inSeason`, `makeDay`, `generateWeek`, `normalizePlan`, `normalizeWeek`, `subscribe`, `notify`, `toBuyItems`, `listLine`, `DIET_LABEL`, `refresh`, `recipeById`, `dietGroup`, `nextWeekKey`, `canPlanNext`, `canViewNext`, `shownWeek`, `isOpenWeek`, `openWeekFrom`, `nextPlan`, `setCurrentPlan`

Von keiner anderen Datei benutzt: `hasWord`, `hasSteps`, `allRecipesFull`, `effectiveDiet`, `fitsDiet`, `notify`

---
Zurück: [App-Karte](../app-karte.md)
