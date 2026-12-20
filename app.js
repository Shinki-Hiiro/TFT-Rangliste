const config = window.TFT_CONFIG || {};
const supabaseReady = config.supabaseUrl?.startsWith("https://") && !config.supabaseUrl.includes("DEIN-PROJEKT") && config.supabaseAnonKey && !config.supabaseAnonKey.includes("DEIN_") && window.supabase;
const db = supabaseReady ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey) : null;
const palette = ["#b9f36b", "#77c8ff", "#ff8b79", "#c2a0ff", "#ffc86b", "#61dec2", "#ff78ae", "#e4e9ef"];
const $ = (selector) => document.querySelector(selector);
const safe = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
let roster = loadRoster();
let ranks = [];
let session = null;
let toastTimer;

function loadRoster() {
  try { const saved = JSON.parse(localStorage.getItem("tft-roster") || "[]"); return Array.isArray(saved) ? saved : []; }
  catch { return []; }
}
function toast(message) { const el = $("#toast"); el.textContent = message; el.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 3000); }
function splitRiotId(value) { const i = value.lastIndexOf("#"); return i > 0 ? { gameName: value.slice(0, i), tagLine: value.slice(i + 1) } : null; }
function rankLabel(player) { return player.tier === "UNRANKED" ? "Unranked" : `${title(player.tier)} ${player.division || ""}`.trim(); }
function title(text) { return String(text || "").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function render() {
  const rows = roster.map((player, index) => ({ ...player, ...(ranks.find((rank) => rank.name === player.name) || {}), index })).sort((a, b) => (b.lp || 0) - (a.lp || 0));
  $("#statPlayers").textContent = String(roster.length).padStart(2, "0");
  const top = rows[0];
  $("#statRank").textContent = top?.tier ? rankLabel(top) : "—";
  $("#topPlayer").textContent = top?.name || "Noch keine Daten";
  $("#statLp").textContent = top?.tier ? `${top.lp || 0} LP` : "—";
  $("#players").innerHTML = rows.length ? rows.map((p, index) => {
    const riotId = splitRiotId(p.name);
    const tierProgress = p.tier === "CHALLENGER" || p.tier === "GRANDMASTER" || p.tier === "MASTER" ? Math.min((p.lp || 0) / 1000 * 100, 100) : Math.min((p.lp || 0), 100);
    return `<tr style="--player:${safe(p.color)}"><td class="place">${String(index + 1).padStart(2, "0")}</td><td><span class="player"><i class="avatar">${safe(p.name.slice(0, 1).toUpperCase())}</i><span>${safe(riotId?.gameName || p.name)}<small>#${safe(riotId?.tagLine || "")}</small></span></span></td><td class="rank-cell">${p.tier ? safe(rankLabel(p)) : "—"}</td><td class="lp-cell">${p.tier ? `${p.lp || 0} <small>LP</small>` : "—"}</td><td><div class="progress"><i style="width:${tierProgress}%"></i></div></td></tr>`;
  }).join("") : '<tr><td class="empty" colspan="5">Trage Riot IDs über „Namen verwalten“ ein.</td></tr>';
  drawChart();
}
function drawChart() {
  const series = roster.map((player) => ({
    ...player,
    history: (ranks.find((rank) => rank.name === player.name)?.history || []).map((point) => ({ ...point, lp: Number(point.lp) })).sort((a, b) => new Date(a.recorded_at) - new Date(b.recorded_at)),
  }));
  const allValues = series.flatMap((player) => player.history.map((point) => point.lp));
  const group = $("#chartSeries"); group.replaceChildren();
  $("#chartLegend").innerHTML = series.map((player) => `<span class="legend-item"><i style="--player:${safe(player.color)}"></i>${safe(player.name)}</span>`).join("");
  if (!allValues.length) {
    $("#chartY").innerHTML = "<span>—</span><span>—</span><span>—</span><span>—</span>";
    $("#chartNote").textContent = "Der Verlauf füllt sich mit jedem erfolgreichen Update für alle Spieler.";
    return;
  }
  const min = Math.max(0, Math.floor(Math.min(...allValues) / 50) * 50 - 50);
  const max = Math.max(min + 100, Math.ceil(Math.max(...allValues) / 50) * 50 + 50);
  const ns = "http://www.w3.org/2000/svg";
  for (const player of series) {
    if (!player.history.length) continue;
    const coords = player.history.map((point, i) => [i * 900 / Math.max(1, player.history.length - 1), 220 - ((point.lp - min) / (max - min)) * 210]);
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", `M${coords.map(([x, y]) => `${x},${y}`).join(" L")}`);
    path.setAttribute("fill", "none"); path.setAttribute("stroke", player.color); path.setAttribute("stroke-width", "3");
    path.setAttribute("stroke-linecap", "round"); path.setAttribute("stroke-linejoin", "round"); path.setAttribute("vector-effect", "non-scaling-stroke");
    group.append(path);
    const [x, y] = coords.at(-1); const dot = document.createElementNS(ns, "circle");
    dot.setAttribute("cx", x); dot.setAttribute("cy", y); dot.setAttribute("r", "5"); dot.setAttribute("fill", player.color); dot.setAttribute("stroke", "#101216"); dot.setAttribute("stroke-width", "3");
    group.append(dot);
  }
  $("#chartY").innerHTML = [max, Math.round((max + min) / 2), min].map((n) => `<span>${n} LP</span>`).join("");
  $("#chartNote").textContent = `${series.filter((player) => player.history.length).length} von ${series.length} Spielern mit gespeicherten Rangständen.`;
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
  if (!session) return toast("Bitte melde dich zuerst an.");
  if (!roster.length) return toast("Trage zuerst Riot IDs ein.");
  const button = $("#refresh"); button.disabled = true; button.innerHTML = "<span>↻</span> Lädt …";
  try {
    const { data, error } = await db.functions.invoke("tft-rankings", { body: { players: roster, platform: config.riotPlatform || "EUW1" } });
    if (error) throw error;
    ranks = data.players || [];
    const now = new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    $("#updated").textContent = now; $("#footUpdated").textContent = now;
    render(); toast("Rangdaten aktualisiert");
  } catch (error) {
    console.error(error); toast("Abruf fehlgeschlagen. Supabase- und Riot-Konfiguration prüfen.");
  } finally { button.disabled = false; button.innerHTML = "<span>↻</span> Aktualisieren"; }
}
async function updateSession() {
  if (!db) { $("#sessionLabel").textContent = "Supabase nicht eingerichtet"; $("#authButton").disabled = true; return; }
  const { data } = await db.auth.getSession(); session = data.session;
  $("#sessionLabel").textContent = session?.user?.email || "Nicht angemeldet";
  $("#authButton").textContent = session ? "Abmelden" : "Anmelden";
  if (session) await syncRanks();
}

$("#manage").addEventListener("click", () => { $("#namesInput").value = roster.map((p) => p.name).join("\n"); renderColors(); $("#rosterDialog").showModal(); });
$("#namesInput").addEventListener("input", renderColors);
$("#saveRoster").addEventListener("click", () => {
  const colors = new Map([...document.querySelectorAll("[data-color-name]")].map((input) => [input.dataset.colorName.toLowerCase(), input.value]));
  const names = $("#namesInput").value.split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
  const invalid = names.find((name) => !splitRiotId(name));
  if (invalid) return toast(`Riot ID prüfen: ${invalid} (Format Name#TAG)`);
  roster = names.map((name, i) => ({ name, color: colors.get(name.toLowerCase()) || roster.find((p) => p.name.toLowerCase() === name.toLowerCase())?.color || palette[i % palette.length] }));
  localStorage.setItem("tft-roster", JSON.stringify(roster)); ranks = []; $("#rosterDialog").close(); render();
  if (session) syncRanks(); else toast("Namen gespeichert. Melde dich zum Abruf an.");
});
$("#refresh").addEventListener("click", syncRanks);
$("#authButton").addEventListener("click", async () => {
  if (session) { await db.auth.signOut(); session = null; ranks = []; render(); updateSession(); }
  else { $("#loginError").textContent = ""; $("#loginDialog").showModal(); }
});
$("#closeLogin").addEventListener("click", () => $("#loginDialog").close());
$("#loginForm").addEventListener("submit", async (event) => {
  event.preventDefault(); $("#loginError").textContent = "";
  const { data, error } = await db.auth.signInWithPassword({ email: $("#email").value, password: $("#password").value });
  if (error) { $("#loginError").textContent = "Anmeldung fehlgeschlagen. Prüfe E-Mail und Passwort."; return; }
  session = data.session; $("#loginDialog").close(); updateSession();
});
render(); updateSession();
