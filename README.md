# Private TFT Rangliste

Eine dunkle, für GitHub Pages gebaute Rangliste für deine TFT-Runde. Riot IDs werden in der Seite zeilenweise eingetragen. Jede Person erhält eine eigene Farbe. Die Rangstände und LP-Verläufe werden in Supabase gespeichert.

## Einrichten

1. Erstelle ein Supabase-Projekt und führe `supabase/schema.sql` im SQL Editor aus.
2. Erstelle unter **Authentication → Users** die Konten, die Zugriff auf die private Rangliste erhalten sollen.
3. Installiere die Supabase CLI und verknüpfe dieses Projekt. Setze den Riot API Key als Supabase Secret und deploye die Funktion:

   ```sh
   supabase secrets set RIOT_API_KEY=DEIN_RIOT_API_KEY
   supabase functions deploy tft-rankings
   ```

   Die Function verwendet standardmäßig EUW1. Ändere in `config.js` `riotPlatform` auf den Riot-Plattformcode deiner Region, zum Beispiel `NA1` oder `KR`.
4. Trage Projekt-URL, anon key und Function URL aus dem Supabase Dashboard in `config.js` ein. Der anon key ist öffentlich und wird durch Supabase Auth und RLS begrenzt. **Den Riot Key und den service role key niemals in `config.js` eintragen.**
5. Push das Projekt nach GitHub. Öffne im Repository **Settings → Pages**, wähle **Deploy from a branch**, `main` und `/ (root)`. Die GitHub Page ist danach erreichbar; zum Anzeigen der Rangdaten muss sich ein angelegtes Liga-Mitglied anmelden.
6. In der Seite unter **Namen verwalten** je eine Riot ID im Format `Name#TAG` eintragen, Farben auswählen und **Aktualisieren** anklicken.

## Daten und Zugriff

Die statische GitHub Page enthält keinen Riot API Key. Eine Supabase Edge Function fragt die Riot Account API und TFT League API ab und speichert Rang-Snapshots. Supabase Auth verlangt eine Anmeldung; Row Level Security erlaubt angemeldeten Liga-Mitgliedern das Lesen der Ranglisten-Tabellen. Das Supabase service role key bleibt als Supabase Function Secret serverseitig.

Die Roster-Liste und ihre Farben werden im Browser gespeichert. Beim Update werden sie an die authentifizierte Function gesendet. Pro erfolgreichem Update wird ein neuer Verlaufspunkt gespeichert; der Graph zeigt die letzten 14 Tage.
