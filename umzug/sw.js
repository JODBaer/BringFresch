// Nachfolger des Service Workers unter der alten Adresse (jodbaer.github.io/BringFresch/static/): löscht den Zwischenspeicher
// der alten App und meldet sich ab, damit immer die Umzugsseite kommt. Nur eigene Caches: die Domain teilen sich alle
// GitHub-Seiten von JODBaer. Der Speicher des Handys (localStorage) bleibt, die Umzugsseite braucht die Anmeldung daraus.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => /^(bringfrisch-cache-|bf-img$|bf-meta$)/.test(k)).map((k) => caches.delete(k))))
    .then(() => self.registration.unregister()));
});
