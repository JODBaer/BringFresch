# app_sync.js

*Abgleich mit dem WG-Server (Cloudflare Worker): Verbindung, Plan / nächste Woche / Vorrat / Einstellungen*

`static/app_sync.js` · 585 Zeilen · Platz 18 von 24 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (34): `DEFAULT_MEMBERS`, `DEFAULT_SYNC_URL`, `DINNER_KEY`, `KEYS`, `NEXT_KEY`, `PLAN_UPDATED_KEY`, `SETTINGS_UPDATED_KEY`, `SITES_KEY`, `STORE`, `SYNC_KEY`, `VORRAT_UPDATED_KEY`, `baseKey`, `bringPayload`, `canPlanNext`, `canViewNext`, `currentPlan`, `esc`, `importer`, `isOpenWeek`, `load`, `nextWeekKey`, `normalizeWeek`, `openWeekFrom`, `otherPlan`, `refresh`, `remove`, `save`, `saveStaples`, `setCurrentPlan`, `shownWeek`, `state`, `toast`, `weekKey`, `zoomed`
- [app_plan.js](app_plan.md) (8): `dragging`, `justDragged`, `renderCta`, `renderHeader`, `scroller`, `setChip`, `swiping`, `tapStart`
- [app_wahl.js](app_wahl.md) (2): `markWahl`, `pullVote`
- [app_vorrat.js](app_vorrat.md) (2): `onBringNow`, `stapleTarget`
- [app_rezepte.js](app_rezepte.md) (1): `renderSites`
- [app_hof.js](app_hof.md) (1): `renderHof`
- [app_alle.js](app_alle.md) (1): `renderRecipes`
- [app_einstellungen.js](app_einstellungen.md) (1): `renderMembers`
- [app_einkauf.js](app_einkauf.md) (1): `openHandoff`
- [core.js](core.md) (2): `bringPayload`, `weekKey`
- [store.js](store.md): `DINNER_KEY`, `FAV_KEY`, `MAPS_URL_KEY`, `NEXT_KEY`, `PLAN_UPDATED_KEY`, `POPULAR_KEY`, `SETTINGS_UPDATED_KEY`, `SHARED_RECIPES_KEY`, `SITES_KEY`, `SYNC_KEY`, `VORRAT_UPDATED_KEY`
- WG-Server: `/bring/list` → [worker/index.js](worker-index.md) · `/bring/remove` → [worker/index.js](worker-index.md) · `/bring/sync` → [worker/index.js](worker-index.md) · `/plan` → [worker/index.js](worker-index.md) · `/popular` → [worker/index.js](worker-index.md) · `/recipes/shared` → [worker/index.js](worker-index.md) · `/settings` → [worker/index.js](worker-index.md) · `/vorrat` → [worker/index.js](worker-index.md)

## Wird benutzt von

- [app_einstellungen.js](app_einstellungen.md) (14): `api`, `applySettings`, `connected`, `forgetWgStand`, `pullShared`, `pushSettingsNow`, `runPullSync`, `schedulePlanPush`, `setBase`, `setBringList`, `setSyncStatus`, `settingsChanged`, `syncNow`, `wgSettings`
- [app_einkauf.js](app_einkauf.md) (6): `api`, `connected`, `reloadBring`, `sentBefore`, `setBringList`, `syncToBring`
- [app.js](app.md) (5): `connected`, `pushVorratNow`, `scheduleNextPush`, `schedulePlanPush`, `setSyncStatus`
- [app_vorrat.js](app_vorrat.md) (5): `api`, `connected`, `sentBefore`, `setBringList`, `undoBring`
- [app_start.js](app_start.md) (4): `connected`, `pullShared`, `rebasePlan`, `reloadBring`
- [app_rezepte.js](app_rezepte.md) (3): `api`, `connected`, `settingsChanged`
- [app_wahl.js](app_wahl.md) (3): `api`, `connected`, `setSyncStatus`
- [app_plan.js](app_plan.md) (2): `bringDiff`, `settingsChanged`
- [app_einladen.js](app_einladen.md) (2): `api`, `connected`
- [app_push.js](app_push.md) (2): `api`, `connected`
- [app_hof.js](app_hof.md) (1): `settingsChanged`
- [app_alle.js](app_alle.md) (1): `connected`

## Bietet an (BF_APP)

`connected`, `api`, `rebasePlan`, `setSyncStatus`, `setBase`, `pushPlanNow`, `pushNextNow`, `pushVorratNow`, `scheduleNextPush`, `schedulePlanPush`, `syncNow`, `runPullSync`, `wgSettings`, `settingsChanged`, `pushSettingsNow`, `applySettings`, `pullShared`, `setBringList`, `sentBefore`, `reloadBring`, `bringDiff`, `syncToBring`, `undoBring`, `forgetWgStand`

Von keiner anderen Datei benutzt: `pushPlanNow`, `pushNextNow`

---
Zurück: [App-Karte](../app-karte.md)
