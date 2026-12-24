# app_einstellungen.js

*Einstellungen + Willkommen: Mitbewohner, Anwesenheit, «Du bist», Verbindung (WG + PIN),*

`static/app_einstellungen.js` · 512 Zeilen · Platz 20 von 26 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (30): `APP_VERSION`, `CORE`, `DAYS`, `DEFAULT_SYNC_URL`, `DIET_LABEL`, `DINNER_KEY`, `DONATE_URL`, `KEYS`, `LIVE_URL`, `ME_KEY`, `PLAN_UPDATED_KEY`, `SETTINGS_UPDATED_KEY`, `STORE`, `SYNC_KEY`, `TERMS_KEY`, `TEST_URL`, `WELCOME_KEY`, `copyText`, `esc`, `initialsMap`, `load`, `otherPlan`, `portionsFor`, `refresh`, `save`, `saveMembers`, `savePlan`, `shownWeek`, `state`, `toast`
- [app_sync.js](app_sync.md) (16): `api`, `applySettings`, `connected`, `forgetWgStand`, `pullShared`, `pushNextNow`, `pushPlanNow`, `pushSettingsNow`, `runPullSync`, `schedulePlanPush`, `setBase`, `setBringList`, `setSyncStatus`, `settingsChanged`, `syncNow`, `wgSettings`
- [app_plan.js](app_plan.md) (2): `renderDays`, `toggleEater`
- [app_wahl.js](app_wahl.md) (2): `markWahl`, `myId`
- [app_einladen.js](app_einladen.md) (2): `afterWho`, `showWelcomeStep`
- [app_push.js](app_push.md) (1): `pushSendPrefs`
- [core.js](core.md) (4): `GOAL_WORD`, `goalsOf`, `portionsFor`, `toggleGoal`
- [store.js](store.md): `AI_KEY`, `DINNER_KEY`, `MAPS_URL_KEY`, `ME_KEY`, `PLAN_UPDATED_KEY`, `SETTINGS_UPDATED_KEY`, `SYNC_KEY`, `TERMS_KEY`, `WELCOME_KEY`
- WG-Server: `/bring/list` → [worker/index.js](worker-index.md) · `/bring/lists` → [worker/index.js](worker-index.md) · `/bring/target` → [worker/index.js](worker-index.md) · `/cal-link` → [worker/index.js](worker-index.md) · `/settings` → [worker/index.js](worker-index.md) · `/wg` → [worker/index.js](worker-index.md)

## Wird benutzt von

- [app_einladen.js](app_einladen.md) (3): `closeWelcome`, `connectWelcome`, `openWelcome`
- [app_start.js](app_start.md) (3): `openWelcome`, `renderMembers`, `renderSyncSettings`
- [app.js](app.md) (1): `renderAttendance`
- [app_einlesen.js](app_einlesen.md) (1): `renderAi`
- [app_wahl.js](app_wahl.md) (1): `renderMembers`
- [app_sync.js](app_sync.md) (1): `renderMembers`

## Bietet an (BF_APP)

`renderMembers`, `renderAttendance`, `renderSyncSettings`, `openWelcome`, `closeWelcome`, `connectWelcome`, `renderAi`

---
Zurück: [App-Karte](../app-karte.md)
