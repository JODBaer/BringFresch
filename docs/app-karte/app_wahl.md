# app_wahl.js

*Wochenwahl (Memory): 14 Saison-Gerichte, Stimmen der WG, Bilder, Top 7 -> Plan, Pop-up beim Start.*

`static/app_wahl.js` · 608 Zeilen · Platz 16 von 26 in der Ladereihenfolge

## Benutzt

- [app.js](app.md) (30): `CORE`, `DAYS`, `DIET_LABEL`, `ME_KEY`, `STORE`, `VOTE_KEY`, `allRecipes`, `canPlanNext`, `currentMonth`, `dietGroup`, `esc`, `inSeason`, `initialsMap`, `isoWeek`, `load`, `makeDay`, `meMember`, `nextWeekKey`, `nutritionOf`, `plusWeek`, `recipeById`, `recipeHref`, `recipeLinkLabel`, `refresh`, `save`, `savePlan`, `shownWeek`, `state`, `toast`, `weekKey`
- [app_plan.js](app_plan.md) (4): `countDish`, `planRandomWeek`, `renderDays`, `setWeekView`
- [app_sync.js](app_sync.md) (3): `api`, `connected`, `setSyncStatus`
- [app_foto.js](app_foto.md) (3): `fotoKey`, `isFotoKey`, `loadFoto`
- [app_push.js](app_push.md) (2): `pushSendPrefs`, `renderNudge`
- [app_alle.js](app_alle.md) (1): `recipeCards`
- [app_einstellungen.js](app_einstellungen.md) (1): `renderMembers`
- [app_rezepte.js](app_rezepte.md) (1): `openRecipeForm`
- [app_schritt.js](app_schritt.md) (1): `renderStep`
- [core.js](core.md) (23): `assignDays`, `backupRecipe`, `carryOver`, `cleanCandidates`, `dayReason`, `dietGroup`, `inSeason`, `isSimple`, `isoWeek`, `mondayOf`, `moveDay`, `pickCandidates`, `plusWeek`, `rankDays`, `ranking`, `recipeFilter`, `recipeGroups`, `recipeMatches`, `sameDish`, `timeBadge`, `timeText`, `votersOf`, `weekKey`
- [store.js](store.md): `ME_KEY`, `RECIPE_SORT_KEY`, `VOTE_KEY`
- WG-Server: `/img` → [worker/index.js](worker-index.md) · `/week` → [worker/index.js](worker-index.md), [worker/push.js](worker-push.md)

## Wird benutzt von

- [app_rezepte.js](app_rezepte.md) (5): `imgSpan`, `pushCandidates`, `renderVote`, `saveVote`, `watchImages`
- [app_plan.js](app_plan.md) (4): `markWahl`, `openVoteFor`, `renderVote`, `watchImages`
- [app_alle.js](app_alle.md) (2): `imgSpan`, `watchImages`
- [app_sync.js](app_sync.md) (2): `markWahl`, `pullVote`
- [app_einstellungen.js](app_einstellungen.md) (2): `markWahl`, `myId`
- [app_push.js](app_push.md) (2): `myId`, `openVoteFor`
- [app_start.js](app_start.md) (2): `markWahl`, `openVoteFor`
- [app_einladen.js](app_einladen.md) (1): `openVoteFor`

## Bietet an (BF_APP)

`imgCache`, `imgState`, `dishEmoji`, `loadImg`, `imgSpan`, `watchImages`, `shrinkImage`, `voteKey`, `saveVote`, `pullVote`, `pushCandidates`, `myId`, `renderVote`, `openVoteFor`, `wahlDue`, `markWahl`, `wahlDone`, `applyFromCard`, `allVoted`

Von keiner anderen Datei benutzt: `imgCache`, `imgState`, `dishEmoji`, `loadImg`, `shrinkImage`, `voteKey`, `wahlDue`, `wahlDone`, `applyFromCard`, `allVoted`

---
Zurück: [App-Karte](../app-karte.md)
