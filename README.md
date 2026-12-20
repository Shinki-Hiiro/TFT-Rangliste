# Convergence — Private TFT Rangliste

Statische GitHub-Pages-Oberfläche mit Riot TFT-Rangabfrage über eine Supabase Edge Function. Die Oberfläche bleibt schwarz gehalten; Riot-Namen und Spielerfarben verwaltet man über „Spieler verwalten“.

## Einmalige Einrichtung

1. Erstelle ein Supabase-Projekt und führe [`supabase/schema.sql`](supabase/schema.sql) im SQL Editor aus.
2. Setze die Function-Secrets mit der Supabase CLI:

   ```sh
   supabase secrets set RIOT_API_KEY=dein_Riot_API_Key RIOT_PLATFORM=EUW1
   ```

   `RIOT_PLATFORM` ist ein Riot Plattformcode wie `EUW1`, `NA1` oder `KR`. Die passende Account-Region wird automatisch gewählt.
3. Deploye die Function:

   ```sh
   supabase functions deploy tft-rankings --no-verify-jwt
   ```

4. Kopiere `config.js.example` nach `config.js` und trage Supabase Function URL und anon key ein. `config.js` ist ignoriert und gehört nicht ins Repository.
5. Aktiviere GitHub Pages für den `main` Branch (Ordner `/ (root)`). Danach können die statischen Dateien ausgeliefert werden.

## Datenfluss und Zugriff

Beim Aktualisieren löst die Function die Riot ID (`Name#TAG`) zu einer PUUID auf, liest den TFT-Rang und speichert Rang-Snapshots in Supabase. Der Riot API Key und der Supabase service role key liegen ausschließlich als Function-Secrets. Die Rangliste und Verlaufsdaten werden über den Browser nicht direkt aus den Tabellen gelesen.

GitHub Pages selbst ist öffentlich. Für eine tatsächlich zugriffsbeschränkte private Liga muss vor der Function eine Anmeldung oder ein eigener Zugriffsschutz ergänzt werden; die statische Seite und die öffentliche anon key sind keine Zugangssperre. Für ein kleines Freundeskreis-Dashboard dient „privat“ hier als Inhalt/League-Kontext.

## Verhalten ohne Backend

Ohne `config.js` bleibt die Oberfläche mit Demo-Rangdaten bedienbar. Echte Riot-Daten und persistenter Verlauf erscheinen erst nach der Supabase-Einrichtung. Verlaufspunkte entstehen bei jedem erfolgreichen Abruf, daher sollte die Seite nicht unnötig oft automatisch aktualisieren.
