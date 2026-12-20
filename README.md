# Private TFT Rangliste

Eine dunkle, für GitHub Pages gebaute Rangliste für deine TFT-Runde. Riot IDs werden in der Seite zeilenweise eingetragen. Jede Person erhält eine eigene Farbe. Die Rangstände und LP-Verläufe werden in Supabase gespeichert.

## Einrichten

1. Erstelle ein Supabase-Projekt und führe `supabase/schema.sql` im SQL Editor aus.
2. Installiere die Supabase CLI und verknüpfe dieses Projekt. Setze den **Riot API Key** als Function Secret und deploye die Funktion:

   ```sh
   supabase secrets set RIOT_API_KEY=DEIN_RIOT_API_KEY
   supabase functions deploy tft-rankings --no-verify-jwt
   ```

   Die Function verwendet standardmäßig EUW1. Ändere in `config.js` `riotPlatform` auf den Riot-Plattformcode deiner Region, zum Beispiel `NA1` oder `KR`.
3. Trage Projekt-URL und den **Publishable Key** aus dem Supabase Dashboard in `config.js` ein. Dieser Schlüssel darf im Browser verwendet werden. **Den Riot API Key und den Supabase Secret Key niemals in `config.js` eintragen.**
4. Push das Projekt nach GitHub. Öffne im Repository **Settings → Pages**, wähle **Deploy from a branch**, `main` und `/ (root)`.
5. In der Seite unter **Namen verwalten** je eine Riot ID im Format `Name#TAG` eintragen, Farben auswählen und **Aktualisieren** anklicken.

## Daten und Zugriff

Die statische GitHub Page enthält keinen Riot API Key und benötigt keine Anmeldung. Sie ruft die Edge Function mit dem öffentlichen Publishable Key auf. Die Function liest den Riot API Key aus `RIOT_API_KEY`, fragt die Riot Account API und TFT League API ab und speichert Rang-Snapshots über `ctx.supabaseAdmin`. Der Supabase Secret Key wird dafür nicht in den Website-Code kopiert.

Die Roster-Liste und ihre Farben werden im Browser gespeichert. Beim Update werden sie an die Function gesendet. Pro erfolgreichem Update wird für jeden Spieler ein Rang-Snapshot mit LP, Tier und Division gespeichert. Alle Spieler erhalten denselben Zeitstempel für diesen Aktualisierungslauf; der Graph zeigt die letzten 14 Tage.
