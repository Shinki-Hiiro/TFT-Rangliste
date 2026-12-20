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
  const select = $("#chartPlayer"); const previous = select.value;
  select.innerHTML = roster.map((p, i) => `<option value="${i}">${safe(p.name)}</option>`).join("");
  if (Number(previous) < roster.length) select.value = previous || "0";
  drawChart(Number(select.value || 0));
}
function drawChart(index) {
  const player = roster[index];
  const snapshot = player && ranks.find((rank) => rank.name === player.name);
  const values = (snapshot?.history || []).map((item) => Number(item.lp));
  const color = player?.color || palette[0];
  const line = $("#line"); const area = $("#area");
  line.setAttribute("stroke", color); $("#lastPoint").setAttribute("fill", color);
  $("#fillTop").setAttribute("stop-color", color); $("#fillBottom").setAttribute("stop-color", color);
  if (!values.length) {
    line.setAttribute("d", ""); area.setAttribute("d", "");
    $("#lastPoint").setAttribute("cx", "0"); $("#lastPoint").setAttribute("cy", "0");
    $("#chartY").innerHTML = "<span>—</span><span>—</span><span>—</span><span>—</span>";
    $("#chartNote").textContent = "Der Verlauf füllt sich mit jedem erfolgreichen Update.";
    return;
  }
  const min = Math.max(0, Math.floor(Math.min(...values) / 50) * 50 - 50);
  const max = Math.max(min + 100, Math.ceil(Math.max(...values) / 50) * 50 + 50);
  const coords = values.map((value, i) => `${i * 900 / Math.max(1, values.length - 1)},${220 - ((value - min) / (max - min)) * 210}`);
  const path = `M${coords.join(" L")}`; line.setAttribute("d", path); area.setAttribute("d", `${path} L900,240 L0,240 Z`);
  const [x, y] = coords.at(-1).split(","); $("#lastPoint").setAttribute("cx", x); $("#lastPoint").setAttribute("cy", y);
  $("#chartY").innerHTML = [max, (max + min) / 2, min].map((n) => `<span>${Math.round(n)} LP</span>`).join("");
  $("#chartNote").textContent = `${values.length} gespeicherte Rangstände · letzter Stand ${values.at(-1)} LP`;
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
$("#chartPlayer").addEventListener("change", (event) => drawChart(Number(event.target.value)));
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
$("#navigation").addEventListener("click", (event) => { const link = event.target.closest("a"); if (!link) return; $(".nav-link.active")?.classList.remove("active"); link.classList.add("active"); });

$("#regionLabel").textContent = `${config.riotPlatform || "EUW1"} · TFT`;
render(); updateSession();
