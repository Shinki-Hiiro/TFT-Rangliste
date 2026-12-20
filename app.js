const config = window.TFT_CONFIG || {};
const publishableKey = config.supabasePublishableKey || config.supabaseAnonKey;
const supabaseReady = config.supabaseUrl?.startsWith("https://") && !config.supabaseUrl.includes("DEIN-PROJEKT") && publishableKey && !publishableKey.includes("DEIN_") && window.supabase;
const db = supabaseReady ? window.supabase.createClient(config.supabaseUrl, publishableKey) : null;
const palette = ["#b9f36b", "#77c8ff", "#ff8b79", "#c2a0ff", "#ffc86b", "#61dec2", "#ff78ae", "#e4e9ef"];
const $ = (selector) => document.querySelector(selector);
const safe = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const tierOrder = ["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"];
let roster = loadRoster();
let ranks = [];
let sessionToken = readSessionCookie();
let toastTimer;

function readSessionCookie() {
  const entry = document.cookie.split("; ").find((item) => item.startsWith("tft_league_session="));
  return entry ? decodeURIComponent(entry.slice("tft_league_session=".length)) : "";
}
function writeSessionCookie(token) {
  document.cookie = `tft_league_session=${encodeURIComponent(token)}; Max-Age=${14 * 86400}; Path=/; SameSite=Lax; Secure`;
  sessionToken = token;
  updateSessionLabel();
}
function clearSessionCookie() {
  document.cookie = "tft_league_session=; Max-Age=0; Path=/; SameSite=Lax; Secure";
  sessionToken = "";
  ranks = [];
  updateSessionLabel();
}
function updateSessionLabel() {
  $("#sessionLabel").textContent = sessionToken ? "Freigeschaltet" : "Gesperrt";
  $("#authButton").textContent = sessionToken ? "Abmelden" : "Freischalten";
}
async function loadSharedRoster() {
  const { data, error } = await db.functions.invoke("tft-rankings", {
    body: { action: "roster_load", sessionToken },
  });
  if (error) throw error;
  if (!Array.isArray(data?.roster)) throw new Error("Die Edge Function ist veraltet und unterstützt das gemeinsame Roster noch nicht.");
  let sharedRoster = data.roster || [];
  const hasLoadedSharedRoster = localStorage.getItem("tft-roster-synced") === "true";
  if (!sharedRoster.length && roster.length && !hasLoadedSharedRoster) {
    const saved = await db.functions.invoke("tft-rankings", {
      body: { action: "roster_save", sessionToken, players: roster },
    });
    if (saved.error) throw saved.error;
    if (!Array.isArray(saved.data?.roster)) throw new Error("Die Edge Function ist veraltet und unterstützt das gemeinsame Roster noch nicht.");
    sharedRoster = saved.data.roster || [];
  }
  roster = sharedRoster;
  localStorage.setItem("tft-roster", JSON.stringify(roster));
  localStorage.setItem("tft-roster-synced", "true");
}
async function saveSharedRoster(players) {
  const { data, error } = await db.functions.invoke("tft-rankings", {
    body: { action: "roster_save", sessionToken, players },
  });
  if (error) throw error;
  if (!Array.isArray(data?.roster)) throw new Error("Die Edge Function ist veraltet und unterstützt das gemeinsame Roster noch nicht.");
  roster = data.roster || [];
  localStorage.setItem("tft-roster", JSON.stringify(roster));
  localStorage.setItem("tft-roster-synced", "true");
}

function loadRoster() {
  try { const saved = JSON.parse(localStorage.getItem("tft-roster") || "[]"); return Array.isArray(saved) ? saved : []; }
  catch { return []; }
}
function toast(message) { const el = $("#toast"); el.textContent = message; el.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 3000); }
function splitRiotId(value) { const i = value.lastIndexOf("#"); return i > 0 ? { gameName: value.slice(0, i), tagLine: value.slice(i + 1) } : null; }
function rankLabel(player) { return player.tier === "UNRANKED" ? "Unranked" : `${title(player.tier)} ${player.division || ""}`.trim(); }
function title(text) { return String(text || "").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function rankScore(point) {
  const tier = tierOrder.indexOf(point.tier);
  if (tier < 0) return Number(point.lp || 0);
  const divisionOffset = { IV: 0, III: 100, II: 200, I: 300 }[point.division] || 0;
  return tier * 400 + (tier <= tierOrder.indexOf("DIAMOND") ? divisionOffset : 0) + Number(point.lp || 0);
}
function rankPointLabel(point) {
  const division = tierOrder.indexOf(point.tier) <= tierOrder.indexOf("DIAMOND") ? ` ${point.division || ""}` : "";
  return `${title(point.tier)}${division} · ${point.lp} LP`.trim();
}
function rankScaleLabel(score) {
  const clamped = Math.max(0, Math.round(score));
  const tierIndex = Math.min(tierOrder.length - 1, Math.floor(clamped / 400));
  const tierBase = tierIndex * 400;
  const withinTier = clamped - tierBase;
  if (tierIndex <= tierOrder.indexOf("DIAMOND")) {
    const divisions = ["IV", "III", "II", "I"];
    const divisionIndex = Math.min(3, Math.floor(withinTier / 100));
    return `${title(tierOrder[tierIndex])} ${divisions[divisionIndex]} · ${withinTier % 100} LP`;
  }
  return `${title(tierOrder[tierIndex])} · ${withinTier} LP`;
}
function render() {
  const visibleRoster = sessionToken ? roster : [];
  const rows = visibleRoster.map((player, index) => ({ ...player, ...(ranks.find((rank) => rank.name === player.name) || {}), index })).sort((a, b) => rankScore(b) - rankScore(a));
  $("#statPlayers").textContent = String(visibleRoster.length).padStart(2, "0");
  const top = rows[0];
  $("#statRank").textContent = top?.tier ? rankLabel(top) : "—";
  $("#topPlayer").textContent = top?.name || "Noch keine Daten";
  $("#statLp").textContent = top?.tier ? `${top.lp || 0} LP` : "—";
  $("#players").innerHTML = rows.length ? rows.map((p, index) => {
    const riotId = splitRiotId(p.name);
    const tierProgress = p.tier === "CHALLENGER" || p.tier === "GRANDMASTER" || p.tier === "MASTER" ? Math.min((p.lp || 0) / 1000 * 100, 100) : Math.min((p.lp || 0), 100);
    return `<tr style="--player:${safe(p.color)}"><td class="place">${String(index + 1).padStart(2, "0")}</td><td><button class="player player-link" data-player="${safe(p.name)}" title="Letzte Partien anzeigen"><i class="avatar">${safe(p.name.slice(0, 1).toUpperCase())}</i><span>${safe(riotId?.gameName || p.name)}<small>#${safe(riotId?.tagLine || "")} · Partien ansehen</small></span></button></td><td class="rank-cell">${p.tier ? safe(rankLabel(p)) : "—"}</td><td class="lp-cell">${p.tier ? `${p.lp || 0} <small>LP</small>` : "—"}</td><td class="record-cell">${p.tier ? `<b>${p.wins || 0}</b> S <span>·</span> <b>${p.losses || 0}</b> N` : "—"}</td><td><div class="progress"><i style="width:${tierProgress}%"></i></div></td></tr>`;
  }).join("") : `<tr><td class="empty" colspan="6">${sessionToken ? "Trage Riot IDs über „Namen verwalten“ ein." : "Schalte die Rangliste mit dem Liga-Passwort frei."}</td></tr>`;
  $("#players").querySelectorAll("[data-player]").forEach((button) => button.addEventListener("click", () => openMatchHistory(button.dataset.player)));
  drawChart();
}
async function openMatchHistory(playerName) {
  if (!db || !sessionToken) return;
  $("#matchesTitle").textContent = playerName;
  $("#matchesBody").innerHTML = '<p class="help-text">Partien werden geladen …</p>';
  $("#matchesDialog").showModal();
  try {
    const { data, error } = await db.functions.invoke("tft-rankings", { body: { action: "match_history", sessionToken, playerName, platform: config.riotPlatform || "EUW1" } });
    if (error) throw error;
    const matches = data?.matches || [];
    $("#matchesBody").innerHTML = matches.length ? matches.map((match) => {
      const date = new Date(match.game_datetime).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
      const minutes = Math.floor((match.game_length || 0) / 60);
      const seconds = Math.floor((match.game_length || 0) % 60).toString().padStart(2, "0");
      const top = Number(match.placement) <= 4;
      const units = (match.units || []).slice().sort((a, b) => (b.tier || 0) - (a.tier || 0)).map((unit) => title(String(unit.character_id || "").split("_").at(-1))).join(", ");
      const augments = (match.augments || []).map((augment) => title(String(augment).replace(/^TFT\d+_/, "").replaceAll("_", " "))).join(" · ");
      return `<article class="match-card"><div class="match-result ${top ? "top-four" : ""}"><strong>#${safe(match.placement)}</strong><small>${top ? "TOP 4" : "PLATZ"}</small></div><div class="match-details"><div class="match-meta"><b>${safe(date)}</b><span>${minutes}:${seconds} · Level ${safe(match.level)}</span></div><p><b>Einheiten:</b> ${safe(units || "Keine Daten")}</p>${augments ? `<p><b>Augments:</b> ${safe(augments)}</p>` : ""}</div></article>`;
    }).join("") : '<p class="help-text">Keine aktuellen Partien gefunden.</p>';
  } catch (error) {
    console.error("Matchhistorie konnte nicht geladen werden:", error);
    $("#matchesBody").innerHTML = `<p class="help-text">Partien konnten nicht geladen werden: ${safe(error?.message || "Riot-API-Fehler")}. Prüfe, ob die aktuelle Edge Function deployed ist.</p>`;
  }
}
function drawChart() {
  const rangeDays = Number($("#chartRange").value || 7);
  const chartEnd = Date.now();
  const chartStart = chartEnd - rangeDays * 86400000;
  const series = (sessionToken ? roster : []).map((player) => ({
    ...player,
    history: (ranks.find((rank) => rank.name === player.name)?.history || [])
      .map((point) => ({ ...point, lp: Number(point.lp), score: rankScore(point), time: new Date(point.recorded_at).getTime() }))
      .filter((point) => typeof point.tier === "string" && point.tier && point.time >= chartStart && point.time <= chartEnd)
      .sort((a, b) => a.time - b.time),
  }));
  const allPoints = series.flatMap((player) => player.history);
  const allValues = allPoints.map((point) => point.score);
  const historyWithoutRank = ranks.some((rank) => (rank.history || []).some((point) => !point.tier));
  const group = $("#chartSeries"); group.replaceChildren();
  $("#chartLegend").innerHTML = series.map((player) => `<span class="legend-item"><i style="--player:${safe(player.color)}"></i>${safe(player.name)}</span>`).join("");
  $("#chartX").innerHTML = Array.from({ length: 5 }, (_, i) => {
    const daysAgo = Math.round(rangeDays * (4 - i) / 4);
    return `<span>${daysAgo ? `−${daysAgo}T` : "HEUTE"}</span>`;
  }).join("");
  if (!allValues.length) {
    $("#chartY").innerHTML = "<span>—</span><span>—</span><span>—</span><span>—</span>";
    $("#chartNote").textContent = historyWithoutRank
      ? "Rangfelder fehlen in den Verlaufspunkten. Die Supabase Function muss die aktuelle Version liefern."
      : "Der Verlauf füllt sich mit jedem erfolgreichen Update für alle Spieler.";
    return;
  }
  // Add one division step below and above the observed range so the line has
  // room to move in both directions. Each division step represents 100 LP.
  const min = Math.max(0, Math.floor(Math.min(...allValues) / 100) * 100 - 100);
  const max = Math.ceil(Math.max(...allValues) / 100) * 100 + 100;
  const ns = "http://www.w3.org/2000/svg";
  for (const player of series) {
    if (!player.history.length) continue;
    const coords = player.history.map((point) => [((point.time - chartStart) / (chartEnd - chartStart)) * 900, 220 - ((point.score - min) / (max - min)) * 210]);
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", `M${coords.map(([x, y]) => `${x},${y}`).join(" L")}`);
    path.setAttribute("fill", "none"); path.setAttribute("stroke", player.color); path.setAttribute("stroke-width", "3");
    path.setAttribute("stroke-linecap", "round"); path.setAttribute("stroke-linejoin", "round"); path.setAttribute("vector-effect", "non-scaling-stroke");
    group.append(path);
    player.history.forEach((point, index) => {
      const [x, y] = coords[index];
      const marker = document.createElementNS(ns, "circle");
      marker.setAttribute("class", "data-point");
      marker.setAttribute("cx", x); marker.setAttribute("cy", y);
      marker.setAttribute("r", index === player.history.length - 1 ? "4.5" : "3");
      marker.setAttribute("fill", player.color);
      marker.setAttribute("stroke", "#101216"); marker.setAttribute("stroke-width", "2");
      marker.setAttribute("tabindex", "0");
      const date = new Date(point.recorded_at).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
      const rank = point.tier === "UNRANKED" ? "Unranked" : rankPointLabel(point);
      const label = `${player.name} · ${date} · ${rank}`;
      marker.setAttribute("aria-label", label);
      const tooltip = document.createElementNS(ns, "title");
      tooltip.textContent = label;
      marker.append(tooltip);
      group.append(marker);
    });
    const [x, y] = coords.at(-1); const dot = document.createElementNS(ns, "circle");
    dot.setAttribute("class", "current-point"); dot.setAttribute("cx", x); dot.setAttribute("cy", y); dot.setAttribute("r", "5"); dot.setAttribute("fill", player.color); dot.setAttribute("stroke", "#101216"); dot.setAttribute("stroke-width", "3");
    group.append(dot);
  }
  const ticks = Array.from({ length: 5 }, (_, i) => max - (max - min) * i / 4);
  $("#chartY").innerHTML = ticks.map((score) => `<span>${safe(rankScaleLabel(score))}</span>`).join("");
  $("#chartNote").textContent = `Bereich: eine Rangstufe unter dem niedrigsten bis eine über dem höchsten Stand · ${series.filter((player) => player.history.length).length} von ${series.length} Spieler mit Verlauf.`;
}
function renderColors() {
  const names = $("#namesInput").value.split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
  $("#colorList").innerHTML = names.map((name, i) => {
    const existing = roster.find((p) => p.name.toLowerCase() === name.toLowerCase());
    return `<label class="color-row"><span>${safe(name)}</span><input type="color" data-color-name="${safe(name)}" value="${existing?.color || palette[i % palette.length]}" aria-label="Farbe für ${safe(name)}"></label>`;
  }).join("");
}
async function syncRanks() {
  if (!db) return toast("Bitte zuerst Supabase in config.js eintragen.");
  if (!sessionToken) { $("#loginDialog").showModal(); return; }
  if (!roster.length) return toast("Trage zuerst Riot IDs ein.");
  const button = $("#refresh"); button.disabled = true; button.innerHTML = "<span>↻</span> Lädt …";
  try {
    const { data, error } = await db.functions.invoke("tft-rankings", { body: { action: "rankings", sessionToken, players: roster, platform: config.riotPlatform || "EUW1" } });
    if (error) throw error;
    ranks = data.players || [];
    const now = new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    $("#updated").textContent = now; $("#footUpdated").textContent = now;
    render();
    const unavailable = ranks.find((player) => player.tier === "UNAVAILABLE");
    toast(unavailable ? `${unavailable.name}: ${unavailable.error || "Riot-Abfrage fehlgeschlagen"}` : "Rangdaten aktualisiert");
  } catch (error) {
    if (error?.context instanceof Response && error.context.status === 401) {
      clearSessionCookie();
      render();
      $("#loginError").textContent = "Sitzung abgelaufen. Bitte erneut freischalten.";
      $("#loginDialog").showModal();
    }
    let detail = error?.message || "Unbekannter Fehler";
    if (error?.context instanceof Response) {
      try {
        const responseBody = await error.context.clone().json();
        detail = responseBody.error || responseBody.message || `HTTP ${error.context.status}`;
      } catch {
        detail = `HTTP ${error.context.status}`;
      }
    }
    console.error("TFT-Ranglistenabruf fehlgeschlagen:", error);
    toast(`Supabase: ${detail}`);
  } finally { button.disabled = false; button.innerHTML = "<span>↻</span> Aktualisieren"; }
}
$("#manage").addEventListener("click", () => {
  if (!sessionToken) { $("#loginDialog").showModal(); return; }
  $("#namesInput").value = roster.map((p) => p.name).join("\n"); renderColors(); $("#rosterDialog").showModal();
});
$("#namesInput").addEventListener("input", renderColors);
$("#saveRoster").addEventListener("click", async () => {
  const colors = new Map([...document.querySelectorAll("[data-color-name]")].map((input) => [input.dataset.colorName.toLowerCase(), input.value]));
  const names = $("#namesInput").value.split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
  const invalid = names.find((name) => !splitRiotId(name));
  if (invalid) return toast(`Riot ID prüfen: ${invalid} (Format Name#TAG)`);
  const updatedRoster = names.map((name, i) => ({ name, color: colors.get(name.toLowerCase()) || roster.find((p) => p.name.toLowerCase() === name.toLowerCase())?.color || palette[i % palette.length] }));
  if (!db) return toast("Bitte zuerst Supabase in config.js eintragen.");
  try {
    await saveSharedRoster(updatedRoster);
    ranks = []; $("#rosterDialog").close(); render();
    await syncRanks();
  } catch (error) {
    console.error("Roster konnte nicht in Supabase gespeichert werden:", error);
    toast(`Roster-Speicherung: ${error?.message || "Supabase-Fehler"}`);
  }
});
$("#refresh").addEventListener("click", syncRanks);
$("#closeMatches").addEventListener("click", () => $("#matchesDialog").close());
$("#chartRange").addEventListener("change", drawChart);
$("#authButton").addEventListener("click", () => {
  if (sessionToken) { clearSessionCookie(); render(); toast("Abgemeldet"); }
  else $("#loginDialog").showModal();
});
$("#closeLogin").addEventListener("click", () => $("#loginDialog").close());
$("#loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!db) return toast("Bitte zuerst Supabase in config.js eintragen.");
  const button = event.currentTarget.querySelector("[type=submit]");
  button.disabled = true;
  $("#loginError").textContent = "";
  try {
    const { data, error } = await db.functions.invoke("tft-rankings", {
      body: { action: "login", password: $("#leaguePassword").value },
    });
    if (error) throw error;
    if (!data?.sessionToken) throw new Error(data?.error || "Anmeldung fehlgeschlagen");
    writeSessionCookie(data.sessionToken);
    $("#leaguePassword").value = "";
    $("#loginDialog").close();
    await loadSharedRoster();
    render();
    if (roster.length) await syncRanks();
  } catch (error) {
    console.error("Liga-Anmeldung fehlgeschlagen:", error);
    $("#loginError").textContent = error?.message || "Passwort oder Supabase-Verbindung prüfen.";
  } finally { button.disabled = false; }
});
updateSessionLabel();
render();
if (sessionToken && db) {
  loadSharedRoster().then(() => { render(); if (roster.length) syncRanks(); }).catch((error) => {
    console.error("Gemeinsames Roster konnte nicht geladen werden:", error);
    toast(`Roster laden: ${error?.message || "Supabase-Fehler"}`);
  });
} else if (!sessionToken) $("#loginDialog").showModal();
