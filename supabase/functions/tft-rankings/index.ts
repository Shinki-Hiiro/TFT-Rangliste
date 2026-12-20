import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});
const routing: Record<string, string> = {
  EUW1: "europe", EUN1: "europe", TR1: "europe", RU: "europe",
  NA1: "americas", BR1: "americas", LA1: "americas", LA2: "americas",
  KR: "asia", JP1: "asia", OC1: "sea", PH2: "sea", SG2: "sea",
  TH2: "sea", TW2: "sea", VN2: "sea",
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "POST required" }, 405);

  const riotKey = Deno.env.get("RIOT_API_KEY");
  if (!riotKey) return json({ error: "Riot API key is not configured" }, 500);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return json({ error: "Supabase function secrets are missing" }, 500);

  let body: { players?: { name?: string; color?: string }[]; platform?: string };
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const platform = String(body.platform || "EUW1").toUpperCase();
  const region = routing[platform];
  if (!region) return json({ error: "Unsupported Riot platform" }, 400);
  const players = (body.players || []).filter((player) => typeof player.name === "string" && player.name.includes("#")).slice(0, 100);
  const admin = createClient(supabaseUrl, serviceRoleKey);

  const result = await Promise.all(players.map(async (player) => {
    const name = player.name!.trim();
    const separator = name.lastIndexOf("#");
    const gameName = name.slice(0, separator);
    const tagLine = name.slice(separator + 1);
    try {
      const accountResponse = await fetch(`https://${region}.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`, { headers: { "X-Riot-Token": riotKey } });
      if (!accountResponse.ok) throw new Error(`Account API returned ${accountResponse.status}`);
      const account = await accountResponse.json();
      const leagueResponse = await fetch(`https://${platform.toLowerCase()}.api.riotgames.com/tft/league/v1/by-puuid/${encodeURIComponent(account.puuid)}`, { headers: { "X-Riot-Token": riotKey } });
      if (!leagueResponse.ok) throw new Error(`TFT API returned ${leagueResponse.status}`);
      const entries = await leagueResponse.json();
      const ranked = entries.find((entry: { queueType: string }) => entry.queueType === "RANKED_TFT") || {};
      const rank = {
        name,
        color: /^#[0-9a-f]{6}$/i.test(player.color || "") ? player.color : "#b9f36b",
        tier: ranked.tier || "UNRANKED",
        division: ranked.rank || "",
        lp: ranked.leaguePoints || 0,
      };
      const { data: saved, error: saveError } = await admin.from("players")
        .upsert({ riot_puuid: account.puuid, riot_id: name, color: rank.color }, { onConflict: "riot_puuid" })
        .select("id").single();
      if (saveError) throw saveError;
      const { error: historyError } = await admin.from("rank_history").insert({ player_id: saved.id, tier: rank.tier, division: rank.division, lp: rank.lp });
      if (historyError) throw historyError;
      const { data: history, error: historyReadError } = await admin.from("rank_history")
        .select("lp, recorded_at").eq("player_id", saved.id)
        .gte("recorded_at", new Date(Date.now() - 14 * 86400000).toISOString())
        .order("recorded_at", { ascending: true }).limit(200);
      if (historyReadError) throw historyReadError;
      return { ...rank, history: history || [] };
    } catch (error) {
      console.error(`TFT lookup failed for ${name}`, error);
      return { name, color: player.color || "#b9f36b", tier: "UNAVAILABLE", division: "", lp: 0, history: [] };
    }
  }));
  return json({ players: result, updatedAt: new Date().toISOString() });
});
