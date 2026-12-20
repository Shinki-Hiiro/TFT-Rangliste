# Private TFT Rangliste

Eine dunkle, für GitHub Pages gebaute Rangliste für deine TFT-Runde. Riot IDs werden in der Seite zeilenweise eingetragen. Jede Person erhält eine eigene Farbe. Die Rangstände und LP-Verläufe werden in Supabase gespeichert.

## Einrichten

1. Erstelle ein Supabase-Projekt und führe `supabase/schema.sql` im SQL Editor aus.
2. Installiere die Supabase CLI und verknüpfe dieses Projekt. Setze den Riot API Key, das gemeinsame Liga-Passwort und einen zufälligen Sitzungsschlüssel als Function Secrets:

   ```sh
   supabase secrets set RIOT_API_KEY=DEIN_RIOT_API_KEY
   supabase secrets set LEAGUE_PASSWORD=DEIN_GEMEINSAMES_PASSWORT
   supabase secrets set LEAGUE_SESSION_SECRET=LANGER_ZUFAELLIGER_GEHEIMSCHLUESSEL
   supabase functions deploy tft-rankings --no-verify-jwt
   ```

   Die Function verwendet standardmäßig EUW1. Ändere in `config.js` `riotPlatform` auf den Riot-Plattformcode deiner Region, zum Beispiel `NA1` oder `KR`.
3. Trage Projekt-URL und den **Publishable Key** aus dem Supabase Dashboard in `config.js` ein. Dieser Schlüssel darf im Browser verwendet werden. **Den Riot API Key und den Supabase Secret Key niemals in `config.js` eintragen.**
4. Push das Projekt nach GitHub. Öffne im Repository **Settings → Pages**, wähle **Deploy from a branch**, `main` und `/ (root)`.
5. In der Seite unter **Namen verwalten** je eine Riot ID im Format `Name#TAG` eintragen, Farben auswählen und **Aktualisieren** anklicken.

## Daten und Zugriff

Die statische GitHub Page enthält keine privaten Schlüssel. Nutzer schalten sie mit einem gemeinsamen Liga-Passwort frei. Die Function stellt ein signiertes Sitzungstoken mit 14 Tagen Laufzeit aus; der Browser speichert es als Secure/SameSite-Cookie und sendet es bei Rangabfragen mit. Weil GitHub Pages statisch ist, kann dieses Cookie nicht `HttpOnly` sein. `LEAGUE_PASSWORD`, `LEAGUE_SESSION_SECRET` und `RIOT_API_KEY` bleiben Supabase Function Secrets. Der Publishable Key ist der einzige Supabase-Key im Website-Code.

Die gemeinsame Roster-Liste und ihre Farben werden in `public.league_roster` gespeichert und nach dem Softlogin auf jedem Gerät geladen. Der Browser hält zusätzlich einen lokalen Cache. Pro erfolgreichem Update wird für jeden Spieler ein Rang-Snapshot mit LP, Tier und Division gespeichert. Alle Spieler erhalten denselben Zeitstempel für diesen Aktualisierungslauf; der Graph zeigt wahlweise eine Woche, einen Monat oder drei Monate.
