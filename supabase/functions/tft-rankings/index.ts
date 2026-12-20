import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "jsr:@supabase/server@^1";

interface PlayerInput {
  name: string;
  color?: string;
}

interface RequestPayload {
  action?: "login" | "rankings" | "match_history" | "roster_load" | "roster_save";
  password?: string;
  sessionToken?: string;
  players?: PlayerInput[];
  platform?: string;
  playerName?: string;
}

const accountRegions: Record<string, string> = {
  EUW1: "europe", EUN1: "europe", TR1: "europe", RU: "europe",
  NA1: "americas", BR1: "americas", LA1: "americas", LA2: "americas",
  KR: "asia", JP1: "asia", OC1: "sea", PH2: "sea", SG2: "sea",
  TH2: "sea", TW2: "sea", VN2: "sea",
};

console.info("TFT rankings function started");

const encoder = new TextEncoder();
function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function decodeBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function signSession(secret: string): Promise<string> {
  const payload = encodeBase64Url(encoder.encode(JSON.stringify({ expiresAt: Date.now() + 14 * 86400000 })));
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return `${payload}.${encodeBase64Url(new Uint8Array(signature))}`;
}
async function validSession(token: string, secret: string): Promise<boolean> {
  try {
    const [payload, signature] = token.split(".");
    if (!payload || !signature) return false;
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify("HMAC", key, decodeBase64Url(signature), encoder.encode(payload));
    if (!valid) return false;
    const claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload)));
    return typeof claims.expiresAt === "number" && claims.expiresAt > Date.now();
  } catch {
    return false;
  }
}

export default {
  fetch: withSupabase({ auth: ["publishable", "secret"] }, async (request, ctx) => {
    if (request.method !== "POST") {
      return Response.json({ error: "POST required" }, { status: 405 });
    }

    let payload: RequestPayload;
    try {
      payload = await request.json();
    } catch {
      return Response.json({ error: "Request body must be valid JSON" }, { status: 400 });
    }

    const leaguePassword = Deno.env.get("LEAGUE_PASSWORD");
    const sessionSecret = Deno.env.get("LEAGUE_SESSION_SECRET");
    if (!leaguePassword || !sessionSecret) {
      console.error("LEAGUE_PASSWORD or LEAGUE_SESSION_SECRET is missing");
      return Response.json({ error: "League login is not configured" }, { status: 500 });
    }
    if (payload.action === "login") {
      if (!payload.password || payload.password !== leaguePassword) {
        return Response.json({ error: "Falsches Liga-Passwort" }, { status: 401 });
      }
      return Response.json({ sessionToken: await signSession(sessionSecret) });
    }
    if (!payload.sessionToken || !await validSession(payload.sessionToken, sessionSecret)) {
      return Response.json({ error: "Sitzung abgelaufen. Bitte erneut freischalten." }, { status: 401 });
    }

    const database = ctx.supabaseAdmin;
    if (payload.action === "roster_load") {
      const { data, error } = await database
        .from("league_roster")
        .select("riot_id, color")
        .order("created_at", { ascending: true });
      if (error) return Response.json({ error: error.message }, { status: 500 });
      let roster = data || [];
      if (!roster.length) {
        const { data: previousPlayers, error: previousPlayersError } = await database
          .from("players")
          .select("riot_id, color, created_at")
          .order("created_at", { ascending: true });
        if (previousPlayersError) return Response.json({ error: previousPlayersError.message }, { status: 500 });
        roster = previousPlayers || [];
        if (roster.length) {
          const { error: migrateError } = await database.from("league_roster").upsert(
            roster.map((player) => ({ riot_id: player.riot_id, color: player.color })),
            { onConflict: "riot_id" },
          );
          if (migrateError) return Response.json({ error: migrateError.message }, { status: 500 });
        }
      }
      return Response.json({ roster: roster.map((player) => ({ name: player.riot_id, color: player.color })) });
    }
    if (payload.action === "roster_save") {
      const roster = (payload.players || [])
        .filter((player) => typeof player?.name === "string" && player.name.lastIndexOf("#") > 0)
        .slice(0, 100)
        .map((player) => ({
          riot_id: player.name.trim(),
          color: /^#[0-9a-f]{6}$/i.test(player.color || "") ? player.color! : "#b9f36b",
        }));
      const { error: clearError } = await database.from("league_roster").delete().neq("riot_id", "");
      if (clearError) return Response.json({ error: clearError.message }, { status: 500 });
      if (roster.length) {
        const { error: saveError } = await database.from("league_roster").insert(roster);
        if (saveError) return Response.json({ error: saveError.message }, { status: 500 });
      }
      return Response.json({ roster: roster.map((player) => ({ name: player.riot_id, color: player.color })) });
    }

    const riotKey = Deno.env.get("RIOT_API_KEY");
    if (!riotKey) {
      console.error("RIOT_API_KEY is missing from Edge Function secrets");
      return Response.json({ error: "Riot API key is not configured" }, { status: 500 });
    }

    const platform = String(payload.platform || "EUW1").toUpperCase();
    const accountRegion = accountRegions[platform];
    if (!accountRegion) {
      return Response.json({ error: `Unsupported TFT platform: ${platform}` }, { status: 400 });
    }

    if (payload.action === "match_history") {
      const riotId = String(payload.playerName || "").trim();
      const splitAt = riotId.lastIndexOf("#");
      if (splitAt < 1 || splitAt === riotId.length - 1) return Response.json({ error: "Ungültige Riot ID" }, { status: 400 });
      const gameName = riotId.slice(0, splitAt);
      const tagLine = riotId.slice(splitAt + 1);
      const accountResponse = await fetch(`https://${accountRegion}.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`, { headers: { "X-Riot-Token": riotKey } });
      if (!accountResponse.ok) return Response.json({ error: `Riot account lookup returned ${accountResponse.status}` }, { status: accountResponse.status });
      const account = await accountResponse.json();
      const matchRegion = accountRegions[platform] === "sea" ? "sea" : accountRegion;
      const idsResponse = await fetch(`https://${matchRegion}.api.riotgames.com/tft/match/v1/matches/by-puuid/${encodeURIComponent(account.puuid)}/ids?count=10`, { headers: { "X-Riot-Token": riotKey } });
      if (!idsResponse.ok) return Response.json({ error: `Match list lookup returned ${idsResponse.status}` }, { status: idsResponse.status });
      const ids = await idsResponse.json();
      const matches = await Promise.all((ids as string[]).map(async (id) => {
        const response = await fetch(`https://${matchRegion}.api.riotgames.com/tft/match/v1/matches/${encodeURIComponent(id)}`, { headers: { "X-Riot-Token": riotKey } });
        if (!response.ok) return null;
        const match = await response.json();
        const participant = match.info?.participants?.find((item: { puuid: string }) => item.puuid === account.puuid);
        if (!participant) return null;
        return { id, game_datetime: match.info.game_datetime, game_length: match.info.game_length, queue_id: match.info.queue_id, placement: participant.placement, level: participant.level, traits: participant.traits || [], units: participant.units || [], augments: participant.augments || [] };
      }));
      return Response.json({ playerName: riotId, matches: matches.filter(Boolean) });
    }

    const players = (payload.players || [])
      .filter((player) => typeof player?.name === "string" && player.name.includes("#"))
      .slice(0, 100);

    // The browser calls this function with the publishable key. Use the
    // server-only admin client for inserting rank snapshots into RLS tables.
    // Give every player's row from this refresh the same timestamp so the
    // graph treats them as one league-wide update.
    const snapshotAt = new Date().toISOString();
    const result = await Promise.all(players.map(async (player) => {
      const riotId = player.name.trim();
      const splitAt = riotId.lastIndexOf("#");
      const gameName = riotId.slice(0, splitAt);
      const tagLine = riotId.slice(splitAt + 1);
      const color = /^#[0-9a-f]{6}$/i.test(player.color || "") ? player.color! : "#b9f36b";

      try {
        const accountResponse = await fetch(
          `https://${accountRegion}.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`,
          { headers: { "X-Riot-Token": riotKey } },
        );
        if (!accountResponse.ok) {
          throw new Error(`Riot account lookup returned ${accountResponse.status}`);
        }
        const account = await accountResponse.json();

        const leagueResponse = await fetch(
          `https://${platform.toLowerCase()}.api.riotgames.com/tft/league/v1/by-puuid/${encodeURIComponent(account.puuid)}`,
          { headers: { "X-Riot-Token": riotKey } },
        );
        if (!leagueResponse.ok) {
          throw new Error(`TFT league lookup returned ${leagueResponse.status}`);
        }
        const entries = await leagueResponse.json();
        const ranked = entries.find((entry: { queueType: string }) => entry.queueType === "RANKED_TFT") || {};
        const rank = {
          name: riotId,
          color,
          tier: ranked.tier || "UNRANKED",
          division: ranked.rank || "",
          lp: ranked.leaguePoints || 0,
          wins: ranked.wins || 0,
          losses: ranked.losses || 0,
        };

        const { data: savedPlayer, error: playerError } = await database
          .from("players")
          .upsert({ riot_puuid: account.puuid, riot_id: riotId, color }, { onConflict: "riot_puuid" })
          .select("id")
          .single();
        if (playerError) throw playerError;

        const { data: changed, error: snapshotError } = await database.rpc(
          "record_rank_snapshot_if_changed",
          {
            p_player_id: savedPlayer.id,
            p_tier: rank.tier,
            p_division: rank.division,
            p_lp: rank.lp,
            p_recorded_at: snapshotAt,
          },
        );
        if (snapshotError) throw snapshotError;

        const { data: history, error: historyError } = await database
          .from("rank_history")
          .select("tier, division, lp, recorded_at")
          .eq("player_id", savedPlayer.id)
          .gte("recorded_at", new Date(Date.now() - 90 * 86400000).toISOString())
          .order("recorded_at", { ascending: true })
          .limit(1000);
        if (historyError) throw historyError;

        const chartHistory = history || [];
        if (!changed) chartHistory.push({ tier: rank.tier, division: rank.division, lp: rank.lp, recorded_at: snapshotAt });
        return { ...rank, history: chartHistory };
      } catch (error) {
        console.error(`TFT data lookup failed for ${riotId}`, error);
        const detail = error instanceof Error ? error.message : String(error);
        return {
          name: riotId,
          color,
          tier: "UNAVAILABLE",
          division: "",
          lp: 0,
          history: [],
          error: detail,
        };
      }
    }));

    return Response.json({ players: result, updatedAt: new Date().toISOString() });
  }),
};
