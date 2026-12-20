import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const regions: Record<string, string> = { EUW1: "europe", EUN1: "europe", NA1: "americas", BR1: "americas", LA1: "americas", LA2: "americas", KR: "asia", JP1: "asia", OC1: "sea", PH2: "sea", SG2: "sea", TH2: "sea", TW2: "sea", VN2: "sea" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  const riotKey = Deno.env.get("RIOT_API_KEY");
  const platform = (Deno.env.get("RIOT_PLATFORM") || "EUW1").toUpperCase();
  const region = Deno.env.get("RIOT_REGION") || regions[platform];
  if (!riotKey || !region) return json({ error: "Riot function is not configured" }, 500);
  let input: { players?: { name?: string; color?: string }[] };
  try { input = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const players = (input.players || []).filter(p => p.name?.includes("#")).slice(0, 100);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const result = await Promise.all(players.map(async (player) => {
    const [gameName, tagLine] = player.name!.split(/#(.*)/s);
    try {
      const accountRes = await fetch(`https://${region}.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`, { headers: { "X-Riot-Token": riotKey } });
      if (!accountRes.ok) throw new Error(`Account lookup ${accountRes.status}`);
      const account = await accountRes.json();
      const leagueRes = await fetch(`https://${platform.toLowerCase()}.api.riotgames.com/tft/league/v1/by-puuid/${encodeURIComponent(account.puuid)}`, { headers: { "X-Riot-Token": riotKey } });
      if (!leagueRes.ok) throw new Error(`Rank lookup ${leagueRes.status}`);
      const entries = await leagueRes.json();
      const ranked = entries.find((entry: { queueType: string }) => entry.queueType === "RANKED_TFT") || {};
      const rank = { name: player.name, color: player.color || "#b9ff65", tier: ranked.tier || "UNRANKED", division: ranked.rank || "", lp: ranked.leaguePoints || 0, demo: false };
      const { data: saved } = await supabase.from("players").upsert({ riot_id: account.puuid, name: player.name, color: rank.color }, { onConflict: "riot_id" }).select("id").single();
      if (saved) await supabase.from("rank_history").insert({ player_id: saved.id, tier: rank.tier, division: rank.division, lp: rank.lp });
      const { data: history } = saved ? await supabase.from("rank_history").select("lp, recorded_at").eq("player_id", saved.id).gte("recorded_at", new Date(Date.now() - 14 * 86400000).toISOString()).order("recorded_at", { ascending: true }) : { data: [] };
      return { ...rank, history: history || [] };
    } catch (error) {
      console.error(`Unable to fetch ${player.name}`, error);
      return { name: player.name, color: player.color, tier: "UNAVAILABLE", division: "", lp: 0, history: [], demo: true };
    }
  }));
  return json({ players: result, updatedAt: new Date().toISOString() });
});
