/* ---------- "Log in with Twitch" (badge preview with your own name) ----------
   Implicit OAuth without scopes: the token can only read public profile info. Everything stays in this browser. */
const TW_CID = (document.querySelector('meta[name="twitch-client-id"]') || {}).content || "";
let TW_USER = null;
try{ TW_USER = JSON.parse(localStorage.getItem("badgedb_tw_user") || "null"); }catch(_){}
(function twitchReturn(){
  if(!/access_token=/.test(location.hash)) return;
  const q = new URLSearchParams(location.hash.slice(1));
  const [back, nonce] = (q.get("state") || "/|").split("|");
  if(/^charity-/.test(nonce || "")){                 // /admin/ -> Charity tracker: a token for the bot, not a site login
    let ok = false; try{ ok = nonce === sessionStorage.getItem("badgedb_ch_nonce"); }catch(_){}
    history.replaceState(null, "", "/admin/");
    if(ok && q.get("access_token")){ try{ sessionStorage.setItem("badgedb_ch_tok", q.get("access_token")); }catch(_){} }
    return;
  }
  let ok = false; try{ ok = nonce && nonce === sessionStorage.getItem("badgedb_tw_nonce"); }catch(_){}
  history.replaceState(null, "", back && back.startsWith("/") ? back : "/");
  if(ok && q.get("access_token")){ try{ localStorage.setItem("badgedb_tw_token", q.get("access_token")); }catch(_){} twFetchUser(); }
})();
function twLogin(){
  const nonce = Math.random().toString(36).slice(2);
  try{ sessionStorage.setItem("badgedb_tw_nonce", nonce); }catch(_){}
  location.href = "https://id.twitch.tv/oauth2/authorize?" + new URLSearchParams({ client_id: TW_CID, redirect_uri: location.origin + "/",
    response_type: "token", scope: "", state: location.pathname + "|" + nonce, force_verify: "false" });
}
async function twFetchUser(){
  let token; try{ token = localStorage.getItem("badgedb_tw_token"); }catch(_){}
  if(!token || !TW_CID) return;
  const h = { "Client-Id": TW_CID, "Authorization": "Bearer " + token };
  try{
    const u = await fetch("https://api.twitch.tv/helix/users", {headers: h});
    if(u.status === 401){ twLogout(); return; }
    const me = ((await u.json()).data || [])[0]; if(!me) return;
    let color = "";
    try{ color = (((await (await fetch("https://api.twitch.tv/helix/chat/color?user_id=" + me.id, {headers: h})).json()).data || [])[0] || {}).color || ""; }catch(_){}
    const before = JSON.stringify(TW_USER);
    TW_USER = { id: me.id, login: me.login, name: me.display_name || me.login, color, avatar: me.profile_image_url };
    try{ localStorage.setItem("badgedb_tw_user", JSON.stringify(TW_USER)); }catch(_){}
    if(JSON.stringify(TW_USER) !== before){ renderSideUser(); if(typeof route === "function") route(); }
  }catch(_){}
}
function twLogout(){
  let token; try{ token = localStorage.getItem("badgedb_tw_token"); localStorage.removeItem("badgedb_tw_token"); localStorage.removeItem("badgedb_tw_user"); }catch(_){}
  if(token && TW_CID) fetch("https://id.twitch.tv/oauth2/revoke", {method: "POST", body: new URLSearchParams({client_id: TW_CID, token})}).catch(()=>{});
  TW_USER = null; renderSideUser(); if(typeof route === "function") route();
}
function renderBottomNav(){                        // phones: green dot on "Live" while our channel streams
  const d = document.querySelector('.bnav [data-bnplay]'); if(d) d.classList.toggle('is-live', !!(LIVE && LIVE.our_live));
}
function renderSideUser(){                         // "Log in with Twitch": top right (desktop) and in the header bar (mobile)
  const tw = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 2 2 6v14h5v3h3l3-3h4l5-5V2H4zm16 12-3 3h-5l-3 3v-3H6V4h14v10zm-4-7h-2v5h2V7zm-5 0H9v5h2V7z"/></svg>';
  const av = TW_USER && (TW_USER.avatar ? `<img src="${esc(TW_USER.avatar)}" alt="">` : `<span class="tu-av">${esc((TW_USER.name || "?")[0])}</span>`);
  const html = !TW_CID ? "" : TW_USER
    ? `<button class="tu-btn" data-tumenu aria-haspopup="true" aria-expanded="false" title="${esc(TW_USER.name)}">${av}<b style="color:${esc(TW_USER.color || "inherit")}">${esc(TW_USER.name)}</b><svg class="tu-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button>
       <div class="tu-menu" role="menu"><div class="tu-who">${av}<span><b>${esc(TW_USER.name)}</b><small>Badge previews use your name and chat color</small></span></div>
         <button class="tu-out" data-twlogout role="menuitem">Log out</button></div>`
    : `<button class="tu-login" data-twlogin title="Log in with Twitch">${tw}<span>Log in with Twitch</span></button>`;
  ["topUser", "topUserM"].forEach(id => { const el = document.getElementById(id); if(el){ el.innerHTML = html; el.classList.remove("open"); } });
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-tumenu]');
  document.querySelectorAll('.tu.open').forEach(t => { if(!b || !t.contains(b)){ t.classList.remove('open'); const x = t.querySelector('[data-tumenu]'); if(x) x.setAttribute('aria-expanded', 'false'); } });
  if(b){ const t = b.closest('.tu'), open = !t.classList.contains('open'); t.classList.toggle('open', open); b.setAttribute('aria-expanded', String(open)); }
});
document.addEventListener('keydown', e => { if(e.key === 'Escape') document.querySelectorAll('.tu.open').forEach(t => t.classList.remove('open')); });
/* ---------- theme: light / dark / system (the <head> script applies it before the first paint) ---------- */
const THEME_KEY = "badgedb_theme", THEME_MQ = window.matchMedia("(prefers-color-scheme: light)");
const THEME_ICONS = {
  light: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  dark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>',
  system: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
};
function themePref(){ try{ return localStorage.getItem(THEME_KEY) || "dark"; }catch(_){ return "dark"; } }
function applyTheme(pref){
  const light = pref === "light" || (pref === "system" && THEME_MQ.matches);
  document.documentElement.setAttribute("data-theme", light ? "light" : "dark");
  const m = document.querySelector('meta[name="theme-color"]'); if(m) m.setAttribute("content", light ? "#F5F4F9" : "#0C0B11");
  const html = ["light", "dark", "system"].map(k => { const t = k[0].toUpperCase() + k.slice(1);
    return `<button type="button" data-theme-set="${k}" class="${pref === k ? "on" : ""}" aria-pressed="${pref === k}" title="${t} theme">${THEME_ICONS[k]}<span>${t}</span></button>`; }).join("");
  ["themeTop", "themeMenu"].forEach(id => { const el = document.getElementById(id); if(el) el.innerHTML = html; });
}
function setTheme(pref){ try{ localStorage.setItem(THEME_KEY, pref); }catch(_){} applyTheme(pref); }
THEME_MQ.addEventListener("change", () => { if(themePref() === "system") applyTheme("system"); });
document.addEventListener("click", e => { const b = e.target.closest("[data-theme-set]"); if(b) setTheme(b.dataset.themeSet); });
applyTheme(themePref());

function chatPreview(imgHtml, text){
  const name = TW_USER ? TW_USER.name : "YourName", color = (TW_USER && TW_USER.color) || "#9146FF";
  const line = `<span class="pv-line">${imgHtml}<b style="color:${esc(color)}">${esc(name)}</b><span>${text}</span></span>`;
  return `<div class="pv-chats"><div class="pv dark">${line}</div><div class="pv light">${line}</div></div>`;
}
function previewCard(img){
  const name = TW_USER ? TW_USER.name : "YourName", color = (TW_USER && TW_USER.color) || "#9146FF";
  const line = `<span class="pv-line"><img src="${esc(img.replace(/\/3$/, "/1"))}" srcset="${esc(img.replace(/\/3$/, "/2"))} 2x" width="18" height="18" alt="">`
             + `<b style="color:${esc(color)}">${esc(name)}</b><span>: gg, just got this badge!</span></span>`;
  const tw = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 2 2 6v14h5v3h3l3-3h4l5-5V2H4zm16 12-3 3h-5l-3 3v-3H6V4h14v10zm-4-7h-2v5h2V7zm-5 0H9v5h2V7z"/></svg>';
  return `<div class="card2 pv-card"><div class="pv-head"><h3>See it next to your name</h3>
      ${TW_USER ? `<span class="pv-who">${TW_USER.avatar ? `<img src="${esc(TW_USER.avatar)}" alt="">` : ""}Logged in as <b>${esc(TW_USER.name)}</b> · <button class="linkish" data-twlogout>Log out</button></span>`
                : (TW_CID ? `<button class="btn tw" data-twlogin>${tw}Log in with Twitch</button>` : "")}</div>
    <div class="pv-chats"><div class="pv dark">${line}</div><div class="pv light">${line}</div></div>
    ${TW_USER ? "" : (TW_CID ? `<p class="pv-note">Log in to see the badge with your own name and chat color. Only your public display name and color are read — nothing is posted, and it stays in this browser.</p>` : "")}
  </div>`;
}

/* =====================================================================
   CONFIG — links shown on the home page. Leave a URL empty to hide it.
   Twitch Client ID is only needed for "Connect Twitch" (see setup panel).
   ===================================================================== */
const CONFIG = {
  channel: "badge_db",
  socials: {
    twitch:  "https://twitch.tv/badge_db",
    x:       "https://x.com/BadgeDatabase",
    discord: "https://discord.gg/badgedatabase",
    reddit:  "",
  },
  pushApi: "https://api.badgedatabase.com",
  goatcounter: "badgedatabase",   // visitor statistics at https://badgedatabase.goatcounter.com (no cookies). "" = off.   // "Remind me" push server (push-server/ on the VM). "" = no Remind me buttons.
  streamOffUntil: "2026-12-05T21:10:00Z",   // notice "Our 24/7 stream is offline until ...". Shows only until this time, then disappears on its own.
  discordDown: false,    // true = notice "Discord is temporarily unavailable" + Discord links paused. Set to false when it works again.
  clientId: "",
  repo: "davidpzsny/badgedb",        // used by the #admin page to save events.json
};

/* =====================================================================
   EVENTS — edit when a new drop is announced.
   img = Twitch CDN id (between /badges/v1/ and /3). start/end UTC ISO.
   cost: "free" | "paid" | "na"
   ===================================================================== */
const cdn = id => id ? `https://static-cdn.jtvnw.net/badges/v1/${id}/3` : "";
const SUB = "Subscribe (Tier 1) or gift a Tier 1 sub in the category.";
let EVENTS = [];

/* =====================================================================
   BADGES — snapshot of every Twitch global badge set.
   Format per row: [title, image id, added (YYYY-MM-DD or ""), free (1/0), users]
   ===================================================================== */
let BADGES = [];

/* ---------- helpers ---------- */
if(location.protocol==="http:" && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) location.replace("https://"+location.host+location.pathname+location.hash);
const PARENTS = () => [location.hostname, location.hostname.replace(/^www\./,''), 'www.'+location.hostname.replace(/^www\./,'')].filter((v,i,a)=>a.indexOf(v)===i).map(x=>'parent='+x).join('&');
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const initials = n => n.split(/\s+/).slice(0,2).map(w=>w[0]||"").join("").toUpperCase();
const tile = b => `<span class="tile">${b.img ? `<img src="${esc(b.img)}" alt="${esc(b.name)}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ph',textContent:'${esc(initials(b.name))}'}))">` : `<span class="ph">${esc(initials(b.name))}</span>`}</span>`;
const fmt = iso => iso ? new Date(/^\d{4}-\d\d-\d\d$/.test(iso) ? iso + "T12:00:00Z" : iso).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}) : "";   // plain dates stay on their day in every time zone
const fmtFull = iso => iso ? new Date(iso).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}) : "Not announced";
const fmtUtc = (iso, withDay) => new Date(iso).toLocaleString(undefined, {...(withDay ? {month:'short', day:'numeric'} : {}), hour:'2-digit', minute:'2-digit', hourCycle:'h23', timeZone:'UTC'}) + " UTC";
function fmtWhen(iso, tba){             // local time + the same moment in UTC (as Twitch writes it): "Oct 15, 06:00 (04:00 UTC)"
  const d = new Date(iso || ""); if(!iso || isNaN(d)) return fmtFull(iso);
  if(tba) return `${d.toLocaleDateString(undefined, {month:'short', day:'numeric', timeZone:'UTC'})} <span class="utc">(speculated, exact time not confirmed)</span>`;   // only the day is known
  if(d.getTimezoneOffset() === 0) return fmtUtc(iso, true);
  const sameDay = d.getUTCDate() === d.getDate() && d.getUTCMonth() === d.getMonth();
  return `${fmtFull(iso)} <span class="utc">(${fmtUtc(iso, !sameDay)})</span>`;
}
const num = n => n.toLocaleString();
let toastT = 0;
const toast = (m, ms = 2200) => { const t=$('#toast'); t.textContent=m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(()=>t.classList.remove('show'), ms); };
// only the days are announced and the badge itself isn't out yet (a placeholder without an image):
// it stays Upcoming, "Starts December 1", until the badge appears, even after the start day began
function awaiting(ev){ return !!(ev && ev.time_tba && ev.badges && ev.badges.length && ev.badges.every(b => !b.img)); }
const startsDay = ev => new Date(ev.start).toLocaleDateString('en-US', {month:'long', day:'numeric', timeZone:'UTC'});
const status = ev => { if(!ev.start) return "tba"; const n=Date.now(); if(n>Date.parse(ev.end)) return "ended"; if(n<Date.parse(ev.start) || awaiting(ev)) return "soon"; return "live"; };
function countdown(iso){ let d=Math.max(0,Date.parse(iso)-Date.now()); const days=Math.floor(d/864e5); d-=days*864e5; const h=Math.floor(d/36e5); d-=h*36e5; const m=Math.floor(d/6e4), s=Math.floor((d%6e4)/1e3); return days?`${days}d ${h}h ${m}m`:`${h}h ${String(m).padStart(2,'0')}m ${String(s).padStart(2,'0')}s`; }
const evCost = ev => ev.badges.some(b=>b.cost==="free")?"free":ev.badges.some(b=>b.cost==="paid")?"paid":"na";
// events with only the days known (time_tba): the times are a guess, so they are marked "Speculated" and countdowns get a "~"
const SPEC_TIP = "Speculated time: only the days are known so far, the exact time is not confirmed yet.";
// end_tba: the start is confirmed, only the day of the end is known (only the end is speculated)
const TIME_TBA_TIP = "Twitch has announced the days, but not the exact start and end times yet.";
const SPEC_END_TIP = "Speculated end: the start time is confirmed, only the day it ends is known.";
const specTag = ev => ev && (ev.time_tba || ev.end_tba) ? `<span class="spec-tag" title="${ev.time_tba ? SPEC_TIP : SPEC_END_TIP}">Speculated</span>` : "";
const cdp = ev => ev && (ev.time_tba || (ev.end_tba && status(ev) === "live")) ? "~" : "";

// event lookup by image id → objective + status for the archive drawer
let EV_BY_IMG = {}, EVS_BY_IMG = {};
// A badge can come back in a later event (e.g. a second voting window). EVS_BY_IMG keeps every window; EV_BY_IMG is the main
// one: the running window first, then the next upcoming one, then the newest.
function indexEvents(){
  EV_BY_IMG = {}; EVS_BY_IMG = {};
  EVENTS.forEach(ev => ev.badges.forEach(b => { if(b.img) (EVS_BY_IMG[b.img] = EVS_BY_IMG[b.img] || []).push({ev, b}); }));
  const rank = x => ({live:0, soon:1, tba:2})[status(x.ev)] ?? 3, t = x => Date.parse(x.ev.start || x.ev.end || 0) || 0;
  for(const k in EVS_BY_IMG){ const L = EVS_BY_IMG[k].sort((x, y) => rank(x) - rank(y) || t(y) - t(x)); EV_BY_IMG[k] = L[0]; }
}
indexEvents();

// normalized archive rows
// rows: [title, img, added, free, users, set?] — several rows can belong to one set (versions); group them
const JUNK = /beta_title|_beta$|^beta$|placeholder|default-creator-campaign/i;
function normalize(rows){
  const groups = new Map();
  rows = rows.filter(r => !JUNK.test(r[0]) && !JUNK.test(r[5]||""));
  rows.forEach(r => { const key = r[5] || r[1]; if(!groups.has(key)) groups.set(key, []); groups.get(key).push(r); });
  return [...groups.entries()].map(([key, rs]) => {
    const p = rs[rs.length-1];                       // the bot prepends new rows, so the original set row is last
    const vs = [...rs].sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true}));  // natural order (cheer 1, 100, 1000…)
    const dated = rs.map(x=>x[2]).filter(Boolean);
    return { set:key, name:p[0], img:cdn(p[1]), imgId:p[1], added:p[2] || (dated.length && dated.length===rs.length ? dated.sort()[0] : ""),
             free:rs.some(x=>x[3]===1), users:Math.max(...rs.map(x=>x[4]||0)), how:p[6]||"",
             versions: vs.map((x,i)=>({ id:String(i+1), title:x[0], img:cdn(x[1]) })) };
  });
}
let globalBadges = normalize(BADGES);
let READY = false, CH_READY = false;   // true once badges.json + events.json are loaded
let channelBadges = [], lookupBadges = [], token = null;
/* channel-badges.json is big (~440 KB), so it is loaded only on the Channel Badges pages and for quick search */
let chLoad = null;
function loadChannelBadges(){
  if(!chLoad) chLoad = fetch('/channel-badges.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).then(rows => {
    if(!Array.isArray(rows)) return;
    channelBadges = normChannel(rows); CH_READY = true; renderChannel();
    if(/^\/channel\//.test(pathKey())) route();
  }).catch(() => { chLoad = null; });
  return chLoad;
}
const CTYPE = {sub:"Sub badge", watch:"Watch badge", ranking:"Top supporter", other:"Campaign"};
// channel-badges.json rows: [title, img, first_seen, login, display, set_id, type]
const normChannel = rows => rows.map(r => ({ set:r[1], name:r[0], img:cdn(r[1]), imgId:r[1], added:r[2], login:r[3], display:r[4], setId:r[5], type:r[6], versions:[{id:"1",title:r[0],img:cdn(r[1])}] }));
try{ CONFIG.clientId = CONFIG.clientId || localStorage.getItem("badgedb_client_id") || ""; }catch(_){}
const isFile = location.protocol === "file:";
const redirectUri = () => location.origin + location.pathname;

/* ---------- routing (real URLs, no #) ---------- */
const PATHS = {"/":"home","/timeline/":"timeline","/badges/":"global","/channel/":"channel","/categories/":"categories","/stats/":"stats","/emotes/":"emotes","/7tv/":"seventv","/popularity/":"popularity","/faq/":"faq","/legal/":"legal","/contact/":"contact","/changelog/":"changelog","/leaderboard/":"leaderboard","/privacy/":"privacy","/terms/":"terms","/admin/":"admin","/charity/":"charity"};
const LEGACY = {home:"/",timeline:"/timeline/",global:"/badges/",channel:"/channel/",faq:"/faq/",privacy:"/privacy/",terms:"/terms/",admin:"/admin/"};
function pathKey(){ let p = location.pathname.replace(/index\.html$/,''); if(!p.endsWith('/')) p += '/'; return p; }
// old #links keep working: /#global -> /badges/, /#badge/x -> /badges/x/
(function legacyRedirect(){
  const h = decodeURIComponent(location.hash.slice(1)); if(!h || h === 'main') return;
  const p = LEGACY[h] || (h.startsWith('badge/') ? '/badges/'+encodeURIComponent(h.slice(6))+'/' : h.startsWith('channel-badge/') ? '/channel/'+encodeURIComponent(h.slice(14))+'/' : null);
  if(p) history.replaceState(null, '', p);
})();
function navigate(url){ if(url !== location.pathname) history.pushState(null, '', url); route(); }
// 7TV page: the rows are rendered into the page by the build, this only filters and sorts them
let S7 = null;
// the rows are rendered by the build, but an in-site click lands on an empty section: fill it from 7tv.json
async function fill7(){
  const grid = document.getElementById('grid7'), pgrid = document.getElementById('grid7p');
  if(!grid || grid.children.length) return;
  try{ S7 = S7 || await (await fetch('/7tv.json', {cache:'no-cache'})).json(); }catch(e){ return; }
  const kind = b => { const tags = (b.tags || []).join(' ').toLowerCase(), n = (b.name || '').toLowerCase();
    if(tags.includes('sub') || n.startsWith('7tv subscriber')) return 'sub';
    if(/admin|moderator|contributor|translator|owner|helper|event coordinator/.test(n)) return 'staff';
    return 'event'; };
  const day7 = d => d ? new Date(d + 'T00:00:00Z').toLocaleDateString(undefined, {year:'numeric', month:'short', day:'numeric', timeZone:'UTC'}) : '';
  grid.innerHTML = (S7.badges || []).map(b => {
    const meta = [b.desc && b.desc.toLowerCase() !== b.name.toLowerCase() ? b.desc : '', day7(b.added)].filter(Boolean).join(' · ');
    return `<a class="brow s7row go" href="/7tv/${esc(b.slug||'')}/" data-n="${esc(b.name.toLowerCase())}" data-t="${esc((b.tags||[]).join(' ').toLowerCase())}" data-a="${esc(b.added||'')}" data-k="${kind(b)}">
      <span class="tile s7tile"><img src="https://cdn.7tv.app/badge/${esc(b.id)}/2x.webp" srcset="https://cdn.7tv.app/badge/${esc(b.id)}/3x.webp 1.5x" alt="${esc(b.name)}" loading="lazy" width="36" height="36"></span>
      <span class="t"><span class="n">${esc(b.name)}</span><span class="m">${esc(meta)}</span></span></a>`; }).join('');
  if(pgrid) pgrid.innerHTML = (S7.paints || []).map((pt, i) => {
    const style = `background-image:${pt.css}` + (pt.shadow ? `;filter:${pt.shadow}` : '');
    return `<a class="p7row go${i < 60 ? '' : ' p7hid'}" href="/7tv/paint/${esc(pt.slug||'')}/" data-n="${esc((pt.name||'').toLowerCase())}" data-a="${esc(pt.added||'')}">
      <span class="p7name" style="${esc(style)}">${esc(pt.name || 'Paint')}</span><span class="p7meta">${esc(day7(pt.added))}</span></a>`; }).join('');
}
function wire7(){
  const grid = document.getElementById('grid7'); if(!grid || grid.dataset.wired) return;
  if(!grid.children.length){ fill7().then(() => wire7()); return; }
  grid.dataset.wired = "1";
  const q = document.getElementById('q7'), count = document.getElementById('s7Count');
  const pgrid = document.getElementById('grid7p'), more = document.getElementById('s7More');
  const prows = pgrid ? [...pgrid.children] : [];
  const rows = [...grid.children], state = { q: "", sort: "added", show: "all", kind: "badges" };
  const by = () => ({ added: (a, b) => (b.dataset.a || "").localeCompare(a.dataset.a || ""),
                      oldest: (a, b) => (a.dataset.a || "").localeCompare(b.dataset.a || ""),
                      name: (a, b) => a.dataset.n.localeCompare(b.dataset.n) })[state.sort];
  let pLimit = 60;
  const apply = () => {
    const needle = state.q.trim().toLowerCase(), paints = state.kind === "paints";
    const filt = document.getElementById('sFilter7');
    if(filt) filt.hidden = paints;
    grid.hidden = paints; if(pgrid) pgrid.hidden = !paints;
    let shown = 0;
    if(paints){
      const hits = prows.filter(r => !needle || r.dataset.n.includes(needle));
      prows.forEach(r => r.classList.add('p7hid'));
      hits.sort(by()).forEach((r, i) => { pgrid.appendChild(r); if(i < pLimit) r.classList.remove('p7hid'); });
      shown = Math.min(hits.length, pLimit);
      if(count) count.textContent = `${shown} of ${hits.length} paints`;
      if(more) more.innerHTML = hits.length > pLimit ? '<button class="btn ghost" data-more7>Show more paints</button>' : '';
    } else {
      rows.forEach(r => {
        const hit = !needle || r.dataset.n.includes(needle) || (r.dataset.t || "").includes(needle);
        const ok = hit && (state.show === "all" || state.show === r.dataset.k);
        r.hidden = !ok; if(ok) shown++;
      });
      [...rows].sort(by()).forEach(r => grid.appendChild(r));
      if(count) count.textContent = `${shown} of ${rows.length} badges`;
      if(more) more.innerHTML = '';
    }
  };
  if(more) more.addEventListener('click', ev => { if(ev.target.closest('[data-more7]')){ pLimit += 120; apply(); } });
  [['sSort7', 'sort'], ['sFilter7', 'show'], ['sKind7', 'kind']].forEach(([id, key]) => {
    const seg = document.getElementById(id); if(!seg) return;
    seg.addEventListener('click', ev => { const b = ev.target.closest('button'); if(!b) return;
      [...seg.querySelectorAll('button')].forEach(x => x.classList.toggle('on', x === b)); state[key] = b.dataset.v; if(key === 'kind') pLimit = 60; apply(); });
  });
  apply();
}
async function renderS7Item(slug, paint){
  const box = document.getElementById('s7Item'), crumb = document.getElementById('s7Crumb');
  if(!box) return;
  try{ S7 = S7 || await (await fetch('/7tv.json', {cache:'no-cache'})).json(); }catch(e){ return; }
  const list = (paint ? S7.paints : S7.badges) || [], i = list.findIndex(x => x.slug === slug), it = list[i];
  if(!it){ box.innerHTML = '<div class="page-head"><div><h1>Not found</h1><p class="lead">This 7TV cosmetic is not in the list. <a href="/7tv/">Back to all 7TV badges and paints</a>.</p></div></div>'; return; }
  document.title = `${it.name} – 7TV ${paint ? "Paint" : "Badge"} | Badge Database`;
  if(crumb) crumb.textContent = it.name;
  const img = n => `https://cdn.7tv.app/badge/${it.id}/${n}x.webp`;
  const style = paint ? `background-image:${it.css}` + (it.shadow ? `;filter:${it.shadow}` : "") : "";
  const kindTxt = paint ? "Name paint" : "Badge · " + ({sub:"Subscriber tier", staff:"7TV team", event:"Event or shop"}[(() => {
    const tags = (it.tags || []).join(' ').toLowerCase(), nm = it.name.toLowerCase();
    return tags.includes('sub') || nm.startsWith('7tv subscriber') ? 'sub'
      : /admin|moderator|contributor|translator|owner|helper|event coordinator/.test(nm) ? 'staff' : 'event'; })()]);
  const dayTxt = it.added ? new Date(it.added + 'T00:00:00Z').toLocaleDateString(undefined, {year:'numeric', month:'short', day:'numeric', timeZone:'UTC'}) : "Unknown";
  const desc = (it.desc || "").trim();
  const sib = list.slice(Math.max(0, i - 3), i + 4).filter(o => o !== it).slice(0, 6);
  box.innerHTML = `<div class="page-head"><div><h1>${esc(it.name)}</h1><p class="lead">${desc && desc.toLowerCase() !== it.name.toLowerCase() ? esc(desc) : `A 7TV ${paint ? "name paint" : "badge"}, shown in chat for everyone running the 7TV extension.`}</p></div></div>
    <div class="bp-grid">
      <div class="card2"><h3>${paint ? "Preview" : "Image"}</h3>
        ${paint ? `<div class="s7hero big" style="${esc(style)}">${esc(it.name)}</div>`
                : `<div class="hero-img"><span class="tile s7tile" style="width:128px;height:128px"><img src="${img(4)}" alt="${esc(it.name)}" width="96" height="96"></span></div>
                   <p class="sub" style="margin-top:12px"><a href="${img(4)}" target="_blank" rel="noopener">Open full size ↗</a></p>`}</div>
      <div class="card2"><h3>Details</h3><dl class="kv2">
        <dt>Type</dt><dd>${esc(kindTxt)}</dd><dt>Created</dt><dd>${esc(dayTxt)}</dd>
        <dt>Tags</dt><dd>${(it.tags || []).length ? esc(it.tags.join(', ')) : "—"}</dd>
        <dt>7TV ID</dt><dd><code>${esc(it.id)}</code></dd></dl></div>
    </div>
    <p class="attrib">This is a 7TV cosmetic, not a Twitch badge: it is only visible to people who use the <a href="https://7tv.app/" target="_blank" rel="noopener">7TV</a> extension. Data and artwork come from 7TV and its creators. Badge Database is an independent fan project with no affiliation to 7TV.</p>
    ${sib.length ? `<h2>More 7TV ${paint ? "paints" : "badges"}</h2><div class="blist">` + sib.map(o => `<a class="brow go" href="/7tv/${paint ? "paint/" : ""}${esc(o.slug)}/">` +
      (paint ? `<span class="tile s7tile"><span class="p7name" style="background-image:${esc(o.css)};font-size:15px">${esc((o.name||'').slice(0,3))}</span></span>`
             : `<span class="tile s7tile"><img src="https://cdn.7tv.app/badge/${esc(o.id)}/2x.webp" alt="" loading="lazy" width="36" height="36"></span>`) +
      `<span class="t"><span class="n">${esc(o.name)}</span><span class="m">${esc(o.added || '')}</span></span></a>`).join('') + '</div>' : ''}`;
}
// December: a little snow and a hat on the logo, on by date so nobody has to switch it off
(function xmas(){
  const d = new Date(), m = d.getMonth(), day = d.getDate();
  if(!(m === 11 || (m === 0 && day <= 2))) return;
  const start = () => {
    document.body.classList.add('xmas');
    if(document.getElementById('snow')) return;
    const box = document.createElement('div'); box.id = 'snow'; box.setAttribute('aria-hidden', 'true');
    for(let i = 0; i < 26; i++){
      const f = document.createElement('i');
      f.textContent = ['❄', '❅', '•'][i % 3];
      f.style.left = (Math.random() * 100).toFixed(2) + '%';
      f.style.fontSize = (8 + Math.random() * 10).toFixed(1) + 'px';
      f.style.opacity = (0.25 + Math.random() * 0.4).toFixed(2);
      f.style.animationDuration = (9 + Math.random() * 13).toFixed(1) + 's';
      f.style.animationDelay = (-Math.random() * 20).toFixed(1) + 's';
      box.appendChild(f);
    }
    document.body.appendChild(box);
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', start) : start();
})();
function route(){
  const p = pathKey(); let h = PATHS[p], m, set = null;
  if(!h && (m = p.match(/^\/badges\/([^/]+)\/$/))){ set = decodeURIComponent(m[1]);
    const known = globalBadges.find(x => x.set === set) || globalBadges.find(x => x.imgId === set);
    if(READY && !known) h = "notfound"; else { if(READY) renderBadgePage(set); h = "badge"; } }
  else if(!h && (m = p.match(/^\/7tv\/(paint\/)?([^/]+)\/$/))){ h = "s7item"; renderS7Item(decodeURIComponent(m[2]), !!m[1]); }
  else if(!h && (m = p.match(/^\/channel\/([^/]+)\/$/))){ const id = decodeURIComponent(m[1]);
    if(CH_READY && !channelBadges.find(x => x.imgId === id)) h = "notfound"; else { if(channelBadges.length) renderChannelBadgePage(id); h = "badge"; } }
  if(!h) h = p === "/" ? "home" : "notfound";
  if(h === "notfound") renderNotFound();
  if(h === "contact") contactPrefill();
  if((h === "channel" || /^\/channel\//.test(p)) && !CH_READY) loadChannelBadges();
  if(h === "changelog"){ loadChangelog(); clMarkSeen(); }
  if(h==="admin"){ renderAdmin(); if(ADM.token && !ADM.events.length) admLoad(); }
  if(h==="popularity") maybeLivePopularity();
  if(h==="seventv") wire7();
  if(h==="s7item" && !document.getElementById("s7Item").children.length) renderS7Item(pathKey().replace(/^\/7tv\/(paint\/)?/, "").replace(/\/$/, ""), /^\/7tv\/paint\//.test(pathKey()));
  $$('[data-page]').forEach(s => s.hidden = s.dataset.page !== h);
  const TITLES = {charity:"Charity stream for St. Jude | Badge Database",categories:"Top Twitch Categories Right Now | Badge Database", contact:"Contact | Badge Database", changelog:"Changelog | Badge Database", leaderboard:"Badge Leaderboard (Coming Soon) | Badge Database", notfound:"Page not found | Badge Database", legal:"Legal Notice | Badge Database", stats:"Twitch Badge Statistics | Badge Database", emotes:"Twitch Global Emotes – Full List | Badge Database", seventv:"7TV Badges & Paints – Full List | Badge Database", popularity:"Twitch Badge Popularity – Most Used Badges | Badge Database", home:"Badge Database – Every Twitch Badge & When to Get It", timeline:"Timeline – Twitch Badges Available Now | Badge Database",
    global:"All Twitch Global Badges | Badge Database", channel:"Twitch Channel Badges | Badge Database", faq:"FAQ – Twitch Badges | Badge Database",
    privacy:"Privacy Policy | Badge Database", terms:"Terms of Service | Badge Database", admin:"Admin | Badge Database"};
  if(h==="badge"){ const bb = set && globalBadges.find(x=>x.set===set); if(bb) document.title = bb.name+" – Twitch Badge | Badge Database"; }
  else if(h !== "s7item") document.title = TITLES[h] || TITLES.home;   // the 7TV item page sets its own title
  $$('.nav a, .bnav a').forEach(a => a.classList.toggle('on', a.dataset.route === h || (h === 'badge' && a.closest('.bnav') && a.dataset.route === 'global')));
  if(p !== routedPath) closeDrawer();          // a new page closes the drawer; data arriving later (live.json, …) re-renders without closing it
  routedPath = p;
  countView();
}
let routedPath = null;
/* ---------- visitor statistics: GoatCounter (EU-hosted, no cookies, nothing stored in the browser, no IP addresses kept).
   One count per page; in-site navigation counts too. Off on localhost, in automated browsers and on /admin/. */
var gcLast = "", gcFirst = true;
function countView(){
  const code = CONFIG.goatcounter, p = location.pathname;
  if(!code || !/^https?:$/.test(location.protocol) || /^(localhost|127\.|\[::1\])/.test(location.hostname) || navigator.webdriver) return;
  if(p === gcLast || /^\/admin\//.test(p)) return;
  gcLast = p;
  const q = {p, t: document.title, s: [screen.width, screen.height, window.devicePixelRatio || 1].join(","), rnd: Math.random().toString(36).slice(2)};
  if(gcFirst){ q.r = document.referrer || ""; if(location.search) q.q = location.search; }   // where the visit came from: first page only
  gcFirst = false;
  const url = `https://${code}.goatcounter.com/count?` + new URLSearchParams(q);
  try{ if(!(navigator.sendBeacon && navigator.sendBeacon(url))) new Image().src = url; }catch(e){}
}
window.addEventListener('popstate', route);
// in-site links: no full page reload
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="/"]');
  if(!a || a.target === '_blank' || a.hasAttribute('download') || e.defaultPrevented) return;
  if(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
  if(a.closest('[data-ver]') || a.hasAttribute('data-ver')) return;          // version switcher handles itself
  e.preventDefault(); if(typeof setMenu === 'function') setMenu(false);
  if(a.dataset.evf && a.dataset.evf !== evFilter){              // home stat tiles: set the timeline's Free / All filter
    evFilter = a.dataset.evf; $$('#evFilter button').forEach(b => b.classList.toggle('on', b.dataset.v === evFilter)); renderEvents(); }
  navigate(a.getAttribute('href'));
  const jump = a.dataset.jump && document.getElementById(a.dataset.jump);       // …and jump to that section
  if(jump) (jump.previousElementSibling || jump).scrollIntoView({block:'start', behavior:'instant'}); else window.scrollTo({top:0});
});

/* ---------- Discord temporarily unavailable (CONFIG.discordDown) ---------- */
const DC_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.5 5.5A16 16 0 0 0 15.6 4l-.5 1a15 15 0 0 0-6.2 0l-.5-1a16 16 0 0 0-3.9 1.5C2 9.3 1.3 13 1.6 16.6A16 16 0 0 0 6.5 19l1-1.6a10 10 0 0 1-1.6-.8l.4-.3a11.5 11.5 0 0 0 11.4 0l.4.3-1.6.8 1 1.6a16 16 0 0 0 4.9-2.4c.4-4.2-.7-7.8-2.9-11.1zM8.7 14.4c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2zm6.6 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2z"/></svg>';
const isDiscordLink = a => /discord\.(gg|com\/invite)\//i.test(a.getAttribute('href') || '');
function markDiscord(){
  if(!CONFIG.discordDown) return;
  $$('a[href*="discord"]').forEach(a => { if(!isDiscordLink(a)) return;
    a.classList.add('dc-off'); a.setAttribute('aria-disabled', 'true'); a.title = 'Discord is temporarily unavailable. It will be back soon!'; });
}
function discordNotice(){
  if(!CONFIG.discordDown || $('#dcNote')) return;
  try{ if(sessionStorage.getItem('badgedb_dc_note') === 'hidden') return; }catch(_){}
  const n = document.createElement('div'); n.id = 'dcNote'; n.className = 'dc-note'; n.setAttribute('role', 'status');
  n.innerHTML = `<span class="ic">${DC_ICON}</span><p><b>Our Discord server is temporarily unavailable.</b> <span>It will be back soon! Until then, new badges are posted on <a href="${esc(CONFIG.socials.x)}" target="_blank" rel="noopener">X @BadgeDatabase</a>.</span></p><button type="button" aria-label="Hide this notice" title="Hide">×</button>`;
  n.querySelector('button').addEventListener('click', () => { n.remove(); try{ sessionStorage.setItem('badgedb_dc_note', 'hidden'); }catch(_){} });
  $('#main').prepend(n);
}
function streamNotice(){
  const until = CONFIG.streamOffUntil && Date.parse(CONFIG.streamOffUntil);
  if(!until || until <= Date.now() || $('#stNote')) return;
  try{ if(sessionStorage.getItem('badgedb_st_note') === CONFIG.streamOffUntil) return; }catch(_){}
  const tw = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 3 2.5 6.5V19h4v2.5h2.5L11.5 19H15l5-5V3H4Zm14 10-3 3h-3.5L9 18.5V16H6V5h12v8Zm-3-6h-2v5h2V7Zm-4 0H9v5h2V7Z"/></svg>';
  const n = document.createElement('div'); n.id = 'stNote'; n.className = 'dc-note st-note'; n.setAttribute('role', 'status');
  n.innerHTML = `<span class="ic">${tw}</span><p><b>Our 24/7 Twitch stream is offline until ${fmtWhen(CONFIG.streamOffUntil)}.</b> <span>The website, new badge posts on <a href="${esc(CONFIG.socials.x)}" target="_blank" rel="noopener">X</a> and <a href="${esc(CONFIG.socials.discord)}" target="_blank" rel="noopener">Discord</a> keep working, and you can still <a href="/charity/">donate to St. Jude</a>.</span></p><button type="button" aria-label="Hide this notice" title="Hide">×</button>`;
  n.querySelector('button').addEventListener('click', () => { n.remove(); try{ sessionStorage.setItem('badgedb_st_note', CONFIG.streamOffUntil); }catch(_){} });
  $('#main').prepend(n);
  setTimeout(() => n.remove(), until - Date.now());
}
let dcToastT;
document.addEventListener('click', e => {                 // paused Discord links: show a short message instead of a dead invite
  const a = CONFIG.discordDown && e.target.closest('a[href*="discord"]');
  if(!a || !isDiscordLink(a)) return;
  e.preventDefault(); e.stopPropagation();
  let t = $('#dcToast'); if(!t){ t = document.createElement('div'); t.id = 'dcToast'; t.className = 'dc-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.innerHTML = `${DC_ICON}<span>Discord is temporarily unavailable. It will be back soon!</span>`;
  requestAnimationFrame(() => t.classList.add('show')); clearTimeout(dcToastT); dcToastT = setTimeout(() => t.classList.remove('show'), 3500);
}, true);
discordNotice(); streamNotice(); markDiscord();

/* ---------- home ---------- */
function renderHome(){
  const S = CONFIG.socials;
  const defs = [
    ["TWITCH",S.twitch,"#9146FF",'<svg viewBox="0 0 24 24"><path d="M4 2 2 6v14h5v3h3l3-3h4l5-5V2H4zm16 12-3 3h-5l-3 3v-3H6V4h14v10zm-4-7h-2v5h2V7zm-5 0H9v5h2V7z"/></svg>'],
    ["DISCORD",S.discord,"#5865F2",'<svg viewBox="0 0 24 24"><path d="M19.5 5.5A16 16 0 0 0 15.6 4l-.5 1a15 15 0 0 0-6.2 0l-.5-1a16 16 0 0 0-3.9 1.5C2 9.3 1.3 13 1.6 16.6A16 16 0 0 0 6.5 19l1-1.6a10 10 0 0 1-1.6-.8l.4-.3a11.5 11.5 0 0 0 11.4 0l.4.3-1.6.8 1 1.6a16 16 0 0 0 4.9-2.4c.4-4.2-.7-7.8-2.9-11.1zM8.7 14.4c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2zm6.6 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2z"/></svg>'],
    ["X",S.x,"#E5E7EB",'<svg viewBox="0 0 24 24"><path d="M17.5 3h3l-7 8 8 10h-6l-4.7-6.2L5.5 21h-3l7.5-8.6L2.5 3h6l4.3 5.7z"/></svg>'],
  ].filter(d=>d[1]);
  $('#socials').innerHTML = defs.map(([n,u,c,svg])=>`<a class="social" style="--c:${c}" href="${esc(u)}" target="_blank" rel="noopener"><span class="ic" ${n==='X'?'style="color:#111"':''}>${svg}</span><span><b>${n}</b><small>${n==='DISCORD' && CONFIG.discordDown ? 'Temporarily offline' : esc(u.replace(/^https?:\/\/(www\.)?/,''))}</small></span><span class="go">↗</span></a>`).join('');
  markDiscord();

  const live = EVENTS.filter(e=>status(e)==="live");
  // every number counts badges (an event can hold several) — same numbers as the Timeline sections
  const soon = allEvents().filter(e=>status(e)==="soon"), tba = allEvents().filter(e=>status(e)==="tba" && !isStale(e));
  $('#sLive').textContent = badgeCount(live);
  $('#sSoon').textContent = badgeCount(soon);
  $('#sTba').textContent = badgeCount(tba);
  $('#sFree').textContent = live.reduce((n,e)=>n+e.badges.filter(b=>b.cost==="free").length,0);
  $('#cEvents').textContent = live.length; $('#cGlobal').textContent = globalBadges.length; $('#hArchive').textContent = globalBadges.length;


  // recently added badges from the archive
  const recent = [...globalBadges].filter(b=>b.added && !['pinata-mvp','pinata-breaker'].includes(b.set)).sort((a,b)=>b.added.localeCompare(a.added)||a.name.localeCompare(b.name)).slice(0,20);
  const newCut = new Date(Date.now() - 3*864e5).toISOString().slice(0,10);
  fillSlider($('#recent'), recent.map(b => `<a class="sl-it" href="/badges/${encodeURIComponent(b.set)}/" title="${esc(b.name)}">${tile(b)}<span class="sl-t"><b>${esc(b.name)}</b>
    <small>${b.added >= newCut ? '<i class="n">New</i>' : ''}<span>Added ${addedAgo(b.added)}</span></small></span></a>`), 3.6);

  const strip = list => list.slice(0,6).map(b=>`<img src="${esc(b.img)}" alt="" loading="lazy">`).join('') + (list.length>6?`<span class="more">+${list.length-6}</span>`:'');
  const evBadges = live.flatMap(e=>e.badges.filter(b=>b.img).map(b=>({img:cdn(b.img)})));
  $('#tools').innerHTML = `
    <a class="tool" href="/badges/"><h3>Twitch Global Badges</h3><p>Badges that look the same in every channel — ${globalBadges.length} sets.</p><div class="strip">${strip(globalBadges)}</div><span class="arrow">→</span></a>
    <a class="tool" href="/timeline/"><h3>Timeline</h3><p>Current and upcoming Twitch badge events with countdowns.</p><div class="strip">${strip(evBadges)}</div><span class="arrow">→</span></a>
    <a class="tool" href="/channel/"><h3>Twitch Channel Badges</h3><p>Campaign badges from live channels — sub, watch-time and top-supporter.</p><div class="strip"><img src="${cdn('5d9f2208-5dd8-11e7-8513-2ff4adfae661')}" alt=""><img src="${cdn('73b5c3fb-24f9-4a82-a852-2f475b59411c')}" alt=""><img src="${cdn('511b78a9-ab37-472f-9569-457753bbe7d3')}" alt=""></div><span class="arrow">→</span></a>`;
}

/* ---------- timeline page ---------- */
let evQuery = "", evFilter = "all";
function progress(ev){ const s=Date.parse(ev.start), e=Date.parse(ev.end); return Math.min(100,Math.max(0,(Date.now()-s)/(e-s)*100)); }
function eventCard(ev, st){
  const target = st==="live"?ev.end:ev.start, hoursLeft = st==="live"?(Date.parse(ev.end)-Date.now())/36e5:99, urgent = hoursLeft<48, cost = evCost(ev);
  const imgs = ev.badges.length>1 ? `<span class="tile multi">${ev.badges.slice(0,3).map(b=>tile({...b,img:cdn(b.img)})).join('')}</span>` : tile({...ev.badges[0],img:cdn(ev.badges[0].img)});
  const foot = st==="live"?`<span class="st live"></span><span class="lbl">Ends in</span><span class="${urgent?'urgent':''}" data-cd="${target}" data-cdp="${cdp(ev)}">${cdp(ev)}${countdown(target)}</span>${specTag(ev)}`
    : st==="soon"&&(ev.time_tba||awaiting(ev))?`<span class="st soon"></span><span class="lbl">Starts ${esc(startsDay(ev))}</span><span class="spec-tag" title="${TIME_TBA_TIP}">Time not announced</span>`
    : st==="soon"?`<span class="st soon"></span><span class="lbl">Starts in</span><span data-cd="${target}" data-cdp="${cdp(ev)}">${cdp(ev)}${countdown(target)}</span>${specTag(ev)}`
    : st==="ended"?`<span class="st ended"></span><span class="lbl">Ended ${fmt(ev.end)}</span>`:`<span class="st tba"></span><span class="lbl">Dates not announced</span>`;
  return `<button class="ev ${st}" data-ev="${ev.id}"><span class="top">${imgs}<span><span class="title">${esc(ev.name)}</span><span class="cat">${esc(ev.category)}${ev.badges.length>1?` · ${ev.badges.length} badges`:''}</span></span></span><span class="obj">${esc(ev.badges[0].how)}${ev.badges.length>1?' …':''}</span>${st==="live"?`<span class="bar ${urgent?'urgent':''}"><i style="width:${progress(ev).toFixed(1)}%"></i></span>`:''}<span class="foot">${foot}<span class="pill ${cost}">${{free:"Free",paid:"Sub / paid",na:"TBA"}[cost]}</span></span></button>`;
}
// badges in the archive that no event covers yet — so nothing is ever missing from the timeline
const STALE_DAYS = 21;
function evAdded(ev){
  const ds = ev.badges.map(b => (globalBadges.find(g => g.imgId === b.img || g.versions.some(v => v.img.includes(b.img))) || {}).added).filter(Boolean).sort();
  return ds[0] ? Date.parse(ds[0]) : null;
}
function isStale(ev){ if(ev.start) return false; if(ev.tba_until) return Date.now() > Date.parse(ev.tba_until);   // undated, but known to belong to a period
  const a = evAdded(ev); return !!a && (Date.now() - a) > STALE_DAYS*864e5; }
// badges that only belong in the archive (e.g. a duplicate Twitch added by mistake): never shown as an event
// badges Twitch took away again: kept in the list, greyed out and marked Removed
// (the same list is in bot/build_pages.py and the stream overlay)
const REMOVED = {'runescape-sant-hat': {date: '2026-11-23', see: 'runescape-santa-hat', seeName: 'RuneScape Santa Hat', why: "A duplicate of the RuneScape Santa Hat that Twitch removed again. The real badge is the RuneScape Santa Hat."}};
const ARCHIVE_ONLY = new Set(Object.keys(REMOVED));
// badge sets that are channel counters, not timed events: they never belong on the timeline
const NOT_EVENT = new Set(['pinata-mvp','pinata-breaker','epic-gifter-2026','ultra-gifter-2026','ultimate-gifter-2026','sub-gift-leader','sub-gifter']);
function orphanEvents(){
  const seen = new Set(Object.keys(EV_BY_IMG));
  return globalBadges.filter(b => !seen.has(b.imgId) && !ARCHIVE_ONLY.has(b.set) && !NOT_EVENT.has(b.set) && b.added && (Date.now() - Date.parse(b.added)) < STALE_DAYS*864e5)
    .map(b => ({ id:"orphan-"+b.set, name:b.name, category:"Unknown", start:"", end:"",
                 badges:[{ name:b.name, img:b.imgId, how:b.how || "Objective not confirmed yet.", cost: b.free ? "free" : "na" }] }));
}
function allEvents(){ return EVENTS.concat(orphanEvents()); }
function badgeCount(evs){ return evs.reduce((n, e) => n + e.badges.length, 0); }   // counts badges, not events
function renderEvents(){
  const buckets = {live:[],soon:[],tba:[],ended:[]};
  allEvents().forEach(ev => {
    const hay = (ev.name+" "+ev.category+" "+ev.badges.map(b=>b.name+" "+b.how).join(" ")).toLowerCase();
    if(evQuery && !hay.includes(evQuery)) return;
    if(evFilter==="free" && !ev.badges.some(b=>b.cost==="free")) return;
    if(evFilter==="paid" && !ev.badges.some(b=>b.cost==="paid")) return;
    if(isStale(ev)) return;               // undated for 3+ weeks: treat as over, keep it off the timeline
    buckets[status(ev)].push(ev);
  });
  buckets.live.sort((a,b)=>evNewest(b)-evNewest(a) || Date.parse(b.start)-Date.parse(a.start)); buckets.soon.sort((a,b)=>Date.parse(a.start)-Date.parse(b.start)); buckets.ended.sort((a,b)=>Date.parse(b.end)-Date.parse(a.end));
  delete buckets.ended;                              // finished events stay in the archive, not on the timeline
  buckets.tba.sort((a,b)=>evNewest(b)-evNewest(a));  // events without dates: newest first
  for(const k of Object.keys(buckets)){ const K=k[0].toUpperCase()+k.slice(1); $('#ev'+K).innerHTML = buckets[k].length?buckets[k].map(ev=>eventCard(ev,k)).join(''):`<div class="empty">${evQuery?'No events match your search.':READY?'Nothing here right now.':'Loading…'}</div>`; $('#n'+K).textContent = badgeCount(buckets[k])||''; }
  try{ renderCalendar('calTimeline'); }catch(e){}       // the schedule follows the same filter
}
const DAY=864e5, COLW=46;
/* ---------- mobile menu ---------- */
function setMenu(open){ const s=document.querySelector('.side'); s.classList.toggle('open',open); document.body.classList.toggle('menu-open',open);
  const b=$('#menuBtn'); b.setAttribute('aria-expanded',open); b.setAttribute('aria-label',open?'Close menu':'Open menu'); }
document.addEventListener('click', e=>{
  if(e.target.closest('#menuBtn')){ setMenu(!document.querySelector('.side').classList.contains('open')); return; }
  if(e.target.closest('.side-menu a')) setMenu(false);
});
window.addEventListener('popstate', ()=>setMenu(false));
document.addEventListener('keydown', e=>{ if(e.key==='Escape') setMenu(false); });

/* ---------- badge calendar (one row per badge, BadgeBase-style) ---------- */
const CAL = { calHome:{offset:0,span:7,limit:10}, calTimeline:{offset:0,span:7,limit:0} };
const calDays = st => st.span===7 ? 8 : st.span;            // the week view: yesterday + the 7 days from today
function calRange(st){
  const d=new Date(); d.setHours(0,0,0,0);
  d.setDate(d.getDate() - 1 + st.offset*st.span);            // yesterday is the first day, then today (‹ › move a whole week / 4 weeks)
  const a0=d.getTime(), end=new Date(d); end.setDate(end.getDate() + calDays(st));   // calendar days, so a clock change (DST) doesn't shift them
  return [a0, end.getTime()];
}
function calRows(a0,a1){
  const out=[];
  EVENTS.forEach(ev=>{ if(!ev.start||!ev.end) return; const s=Date.parse(ev.start), e=Date.parse(ev.end);
    if(!(s<a1 && e>a0)) return;
    if(!ev.badges.length) return;
    // one row per event (its badges together, like a schedule). An event with both sub and watch badges gets two rows,
    // "(Subscribe)" and "(Watch)"; a row is free when any of its badges can be earned for free
    const paid = ev.badges.filter(b => b.cost==="paid"), rest = ev.badges.filter(b => b.cost!=="paid");
    const parts = paid.length && rest.length ? [["Subscribe", paid], ["Watch", rest]] : [[null, ev.badges]];
    parts.forEach(([part, bs]) => {
      const cost = bs.some(b => b.cost==="free") ? "free" : bs.some(b => b.cost==="paid") ? "paid" : "na";
      out.push({ev, b:bs[0], bs, cost, s, e, st:status(ev), part, label: part ? `${ev.name} (${part})` : null}); }); });
  // schedule order: running events first, the one that ends soonest on top; then upcoming ones by their start
  const rank = r => r.st==="live" ? 0 : r.st==="soon" ? 1 : 2;
  return out.sort((x,y)=> (rank(x)-rank(y)) || (rank(x)===0 ? x.e-y.e : x.s-y.s) || (x.s-y.s) || x.ev.id.localeCompare(y.ev.id) || ((x.part==="Watch") - (y.part==="Watch")));
}
// when Twitch added a badge (ms); placeholders without a Twitch record use the fallback
// (the event start once it has started, otherwise the bottom of the list)
function badgeAddedMs(b, fallback){
  const g = b.img && globalBadges.find(x => x.imgId === b.img || x.versions.some(v => v.img.includes(b.img)));
  const t = g && g.added ? Date.parse(g.added) : NaN;
  return isNaN(t) ? fallback : t;
}
function evNewest(ev){ const s = Date.parse(ev.start) || 0; return Math.max(...ev.badges.map(b => badgeAddedMs(b, s))); }
const fmtShort = t => new Date(t).toLocaleString(undefined,{weekday:'short',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const fmtSpecDay = t => new Date(t).toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}) + " (speculated)";   // only the day is known
function leftText(r){
  const now=Date.now(), fmtD = ms => { const d=Math.floor(ms/DAY), hh=Math.floor(ms%DAY/36e5); return d ? `${d}d ${hh}h` : `${hh}h ${Math.floor(ms%36e5/6e4)}m`; };
  const p = cdp(r.ev);
  if(r.st==="soon" && (r.ev.time_tba || awaiting(r.ev))) return "starts "+startsDay(r.ev);
  if(r.st==="soon") return "starts in "+p+fmtD(r.s-now);
  if(r.st==="live") return p+fmtD(r.e-now)+" left";
  return "ended";
}
// phones: the schedule has no date columns, so every row says in words when it runs, from when to when
function calWhen(r){
  const ev = r.ev, day = t => new Date(t).toLocaleDateString(undefined, {month:'short', day:'numeric', timeZone:'UTC'});
  const hm = t => new Date(t).toLocaleTimeString(undefined, {hour:'2-digit', minute:'2-digit', hourCycle:'h23', timeZone:'UTC'});
  const from = ev.time_tba ? day(r.s) : day(r.s) + ' ' + hm(r.s), to = ev.end_tba ? day(r.e) : day(r.e) + ' ' + hm(r.e);
  return `${from} to ${to} UTC`;
}
// width of a text in the site's bold font, for placing labels next to short calendar bars
const textW = (() => { let c; return (t, px) => { if(!c){ c = document.createElement('canvas').getContext('2d'); }
  c.font = `700 ${px}px ${getComputedStyle(document.body).fontFamily}`; return c.measureText(String(t)).width; }; })();
// the Timeline page's search box and All / Free / Sub filter apply to its schedule too (rows of the home page stay unfiltered)
function calMatch(r){
  if(evFilter==="free" && !r.bs.some(b => b.cost==="free")) return false;
  if(evFilter==="paid" && !r.bs.some(b => b.cost==="paid")) return false;
  if(evQuery){ const hay = (r.ev.name+" "+r.ev.category+" "+r.bs.map(b => b.name+" "+b.how).join(" ")).toLowerCase(); if(!hay.includes(evQuery)) return false; }
  return true;
}
function renderCalendar(id){
  const el=document.getElementById(id); if(!el) return; const st=CAL[id];
  const [a0,a1]=calRange(st), n=calDays(st), wk=st.span===7, now=Date.now(), rows=calRows(a0,a1).filter(r => r.st!=='ended' && (id!=='calTimeline' || calMatch(r)));
  const compact = window.matchMedia('(max-width:640px)').matches;
  const cols = compact && !wk ? 4 : n;                           // phones: 4 week columns instead of 28 day columns
  const days=Array.from({length:cols},(_,i)=>{ const step = cols===n ? DAY : 7*DAY, d=new Date(a0); d.setDate(d.getDate() + i * (cols===n ? 1 : 7));
    const t = cols===n ? d.toDateString()===new Date().toDateString() : (now>=d.getTime() && now<d.getTime()+step);
    if(compact) return `<div class="cal-day ${t?'today':''} ${cols===n&&[0,6].includes(d.getDay())?'wk':''}">${cols===n?d.toLocaleDateString(undefined,{weekday:'narrow'}):'Week of'}<b>${cols===n?d.getDate():d.toLocaleDateString(undefined,{month:'short',day:'numeric'})}</b></div>`;
    return `<div class="cal-day ${t?'today':''} ${[0,6].includes(d.getDay())?'wk':''}">${d.toLocaleDateString(undefined,{weekday:'short'})}<b>${d.toLocaleDateString(undefined,{month:'short',day:'numeric'})}</b></div>`; }).join('');
  const cut = st.limit && rows.length > st.limit + 2;          // hiding only one or two rows is not worth a button: show them
  const shown = cut && !st.all ? rows.slice(0, st.limit) : rows, more = rows.length - (st.limit || 0);
  const W = Math.max(el.clientWidth || 1000, wk ? 760 : 1400);   // width of the day grid in px (for labels next to short bars)
  const bars=shown.map((r,k)=>{
    const s=Math.max(r.s,a0), e=Math.min(r.e,a1);
    const left=(s-a0)/(a1-a0)*100, width=Math.max((e-s)/(a1-a0)*100, 1.2), w=Math.min(width,100-left);
    const narrow = w < (wk ? 14 : 7), minPx = 34 + (Math.min(r.bs.length, 6) - 1) * 21;   // a short bar still fits every icon
    const one = r.bs.length===1, g = one ? (globalBadges.find(x=>x.imgId===r.b.img)||{}) : {}, set=g.set||"",
          nm = r.label || (one ? (g.name||r.b.name) : r.ev.name);     // one badge: its name (and page); several: the event
    const icon = r.bs.slice(0, 6).map((b, i) => { const bset = (globalBadges.find(x=>x.imgId===b.img)||{}).set || "";   // each icon: its own badge page
                 return `<span class="cal-ico${bset ? ' go' : ''}" data-bi="${i}"${bset ? ` data-bset="${esc(bset)}"` : ''}>${b.img ? `<img src="${esc(cdn(b.img))}" alt="${esc(b.name)}" loading="lazy">` : `<span class="ph">?</span>`}</span>`; }).join('')
               + (r.bs.length > 6 ? `<span class="more">+${r.bs.length - 6}</span>` : '');
    const spec = !!(r.ev.time_tba || r.ev.end_tba), tag = specTag(r.ev);
    const label = `<span class="nm">${esc(nm)}</span>${tag}<span class="lft">${leftText(r)}</span>`;
    const inLabel = w < (wk ? 26 : 12) ? `<span class="nm">${esc(nm)}</span>${tag}` : label;
    const bar = `<button class="cal-bar ${r.cost} ${spec?'spec':''} ${r.st==='soon'?'soon':''} ${r.st==='ended'?'ended':''} ${r.s<a0?'cut-l':''} ${r.e>a1?'cut-r':''}"
      style="left:${left}%;width:${narrow?`max(${w}%,${minPx}px)`:w+'%'}" data-k="${k}" ${set?`data-set="${esc(set)}"`:`data-ev="${esc(r.ev.id)}"`}>${icon}${narrow?'':inLabel}</button>`;
    // short bars: the name (with the countdown under it) goes next to the bar, on the right when it fits there,
    // otherwise on the left, ending at the bar; on a background of its own, so grid lines don't run through the text
    let out = '';
    if(narrow){
      const lft = leftText(r), need = Math.max(textW(nm, 12.5) + (spec ? 84 : 0), textW(lft, 10.5)) + 16, barPx = Math.max(w / 100 * W, minPx);
      const roomR = W * (1 - left / 100) - barPx - 8, roomL = W * left / 100 - 8;
      const right = need <= roomR || roomR >= 110 || roomR >= roomL;          // right side (a long name is shortened with …) unless there is no room
      out = `<span class="cal-out ${right ? '' : 'l'}" style="${right ? `left:calc(${left}% + max(${w}%, ${minPx}px) + 6px)` : `right:calc(${100-left}% + 6px)`};max-width:${Math.max(Math.floor(right ? roomR : roomL), 60)}px" ${set?`data-set="${esc(set)}"`:`data-ev="${esc(r.ev.id)}"`}><span class="nm">${esc(nm)}${tag}</span><span class="lft">${lft}</span></span>`;
    }
    const pctL=(s-a0)/(a1-a0)*100, pctW=Math.max((e-s)/(a1-a0)*100,1.5), urgent=r.st==="live" && r.e-now<48*36e5;
    const nowTick = now>=a0 && now<a1 ? `<span class="nowt" style="left:${(now-a0)/(a1-a0)*100}%"></span>` : '';
    const state = r.st==='soon' ? `<span class="cal-st soon">Not started</span>`
                : r.st==='ended' ? `<span class="cal-st done">Ended</span>` : `<span class="cal-st live">Running</span>`;
    const mrow = `<button class="cal-m ${r.cost} ${spec?'spec':''} ${r.st==='soon'?'soon':''} ${r.st==='ended'?'ended':''}" data-k="${k}" ${set?`data-set="${esc(set)}"`:`data-ev="${esc(r.ev.id)}"`}>
      <span class="cal-mtop">${icon}<span class="nm">${esc(nm)}</span>${tag}${state}</span>
      <span class="cal-mwhen"><span class="dt">${calWhen(r)}</span><span class="lft ${urgent?'urgent':''}">${leftText(r)}</span></span>
      <span class="cal-mtrack"><i style="left:${pctL}%;width:${Math.min(pctW,100-pctL)}%"></i>${nowTick}</span></button>`;
    return compact ? mrow : `<div class="cal-row">${bar}${out}</div>`;
  }).join('') + (cut ? `<div class="cal-more"><button class="btn ghost" data-calall="${id}">${st.all?'Show less':`Show ${more} more event${more===1?'':'s'}`}</button></div>` : '');
  const nowX = now>=a0 && now<a1 ? `<div class="cal-now" style="left:${(now-a0)/(a1-a0)*100}%"></div>` : '';
  const label = `${new Date(a0).toLocaleDateString(undefined,{month:'short',day:'numeric'})} – ${new Date(a1-1).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}`;
  const liveCount = rows.filter(r=>r.st==="live").length;
  el.innerHTML = `
    <div class="cal-head"><h3><span class="st live"></span>${id==="calHome"?"Badges available right now":"Schedule"} <span class="pill live">${liveCount} active</span></h3>
      <span class="cal-range">${label}</span>
      <div class="seg mini" data-calview="${id}"><button data-span="7" class="${wk?'on':''}">Week</button><button data-span="28" class="${wk?'':'on'}">4 weeks</button></div>
      <div class="cal-nav" data-calnav="${id}"><button data-d="-1" aria-label="Previous">‹</button><button class="today" data-d="0">Today</button><button data-d="1" aria-label="Next">›</button></div>
    </div>
    <div class="cal-scroll"><div class="cal-inner" style="--n:${cols};--g:${cols};${!wk&&!compact?'min-width:1400px':''}">
      <div class="cal-days">${days}</div>
      <div class="cal-body">${rows.length?bars:`<div class="cal-empty">${READY?(id==='calTimeline'&&(evFilter!=='all'||evQuery)?'No badges match your filter in this range.':'No badges with known dates in this range.'):'Loading…'}</div>`}${nowX}</div>
    </div></div>
    <div class="cal-foot"><span><i style="background:rgba(52,211,153,.5)"></i>Free</span><span><i style="background:rgba(139,92,246,.6)"></i>Sub / paid</span><span><i style="border:1px dashed var(--line-2)"></i>Starts later</span>
      <span><i class="spec-sw"></i>Speculated time</span><span class="sp">* Ending soonest first; badges of one event share a row. Shown in your local time (${esc(Intl.DateTimeFormat().resolvedOptions().timeZone||'')}). Hover a badge for details, click to open it.</span></div>`;
  el._rows = rows;
  if(!wk && !compact){ const sc=el.querySelector('.cal-scroll'); if(sc && now>=a0 && now<a1) sc.scrollLeft = Math.max(0,(now-a0)/(a1-a0)*sc.scrollWidth - sc.clientWidth/3); }
}
// what "paid" means for this badge: most are a sub or gift sub, a few are a donation or a TwitchCon ticket
const paidLabel = how => /donat/i.test(how||'') ? 'Paid (donation)' : /ticket/i.test(how||'') ? 'Paid (ticket)' : 'Paid (subscription / gift sub)';
function renderCalendars(){ renderCalendar('calHome'); renderCalendar('calTimeline'); }
document.addEventListener('click', e=>{
  const nv=e.target.closest('[data-calnav] button'); if(nv){ const id=nv.parentElement.dataset.calnav, d=+nv.dataset.d; CAL[id].offset = d===0?0:CAL[id].offset+d; renderCalendar(id); return; }
  const ca=e.target.closest('[data-calall]'); if(ca){ const id=ca.dataset.calall; CAL[id].all=!CAL[id].all; renderCalendar(id); return; }
  const vw=e.target.closest('[data-calview] button'); if(vw){ const id=vw.parentElement.dataset.calview; CAL[id].span=+vw.dataset.span; CAL[id].offset=0; renderCalendar(id); return; }
  const ic=e.target.closest('.cal-ico[data-bset]'); if(ic){ e.stopImmediatePropagation(); hideTip(); navigate('/badges/'+encodeURIComponent(ic.dataset.bset)+'/'); return; }
  const cb=e.target.closest('.cal-bar[data-set], .cal-m[data-set], .cal-out[data-set]'); if(cb){ hideTip(); navigate('/badges/'+encodeURIComponent(cb.dataset.set)+'/'); }
});
const calTip = document.createElement('div'); calTip.id='calTip'; document.body.appendChild(calTip);
function hideTip(){ calTip.classList.remove('show'); }
document.addEventListener('mouseover', e=>{
  const b=e.target.closest('.cal-bar'); if(!b || window.matchMedia('(hover:none)').matches){ hideTip(); return; }
  const cal=b.closest('.cal'), r=cal && cal._rows && cal._rows[+b.dataset.k]; if(!r) return;
  const bn = b => (globalBadges.find(x=>x.imgId===b.img)||{}).name||b.name, ic = e.target.closest('.cal-ico');
  const one = !!ic || r.bs.length===1, bb = ic ? (r.bs[+ic.dataset.bi] || r.b) : r.b;
  calTip.innerHTML = `<b>${esc(one ? bn(bb) : (r.label || r.ev.name))}</b><div style="color:var(--muted)">${esc(one ? r.ev.name : r.bs.map(bn).join(', '))}${r.ev.category&&r.ev.category!=="Unknown"?` · ${esc(r.ev.category)}`:''}</div>
    <div class="r"><span>Starts</span><span>${r.ev.time_tba ? fmtSpecDay(r.s) : fmtShort(r.s)}</span></div><div class="r"><span>Ends</span><span>${r.ev.time_tba || r.ev.end_tba ? fmtSpecDay(r.e) : fmtShort(r.e)}</span></div>
    ${r.ev.time_tba || r.ev.end_tba ? `<div style="margin-top:6px;color:#fbbf24">${r.ev.time_tba ? SPEC_TIP : SPEC_END_TIP}</div>` : ''}
    ${one?`<div class="r"><span>Cost</span><span>${{free:'Free',paid:'Sub / paid',na:'Unknown'}[bb.cost||'na']}</span></div>`:''}
    <div class="r"><span>Status</span><span>${leftText(r)}</span></div>
    ${one ? (bb.how?`<div style="margin-top:6px;color:var(--text)">${esc(bb.how)}</div>`:'')
          : r.bs.slice(0, 8).map(b => `<div style="margin-top:6px;color:var(--text)"><b>${esc(bn(b))}:</b> ${esc(b.how||'')}</div>`).join('')}
    ${r.bs.length>1 ? `<div style="margin-top:7px;color:var(--muted);font-size:11px">${ic ? 'Click to open this badge' : 'Click a badge icon to open that badge, or the bar for the event'}</div>` : ''}`;
  calTip.classList.add('show');
});
document.addEventListener('mousemove', e=>{ if(!calTip.classList.contains('show')) return;
  const w=calTip.offsetWidth, hh=calTip.offsetHeight; let x=e.clientX+14, y=e.clientY+14;
  if(x+w>innerWidth-8) x=e.clientX-w-14; if(y+hh>innerHeight-8) y=e.clientY-hh-14; calTip.style.left=x+'px'; calTip.style.top=y+'px'; });
setInterval(renderCalendars, 60000);
window.matchMedia('(max-width:640px)').addEventListener('change', renderCalendars);

/* ---------- FAQ ---------- */

function renderFAQ(){}

function renderTimeline(){ renderCalendars(); }
function tick(){ $$('[data-cd]').forEach(el=>{ const t=(el.dataset.cdp||'')+countdown(el.dataset.cd), n=el.firstChild;
  if(n && n.nodeType===3 && el.children.length) n.nodeValue=t; else el.textContent=t; }); }   // keep the <small> line under big countdowns

/* ---------- global badges page ---------- */
let gQuery="", gSort="added", gDir="desc", gFilter="all", gShown=90;
function isFree(b){ const ev = EV_BY_IMG[b.imgId]; return ev && ev.b.cost && ev.b.cost !== "na" ? ev.b.cost === "free" : !!b.free; }
function badgeState(b){
  const ev = EV_BY_IMG[b.imgId] || (b.versions||[]).map(v => EV_BY_IMG[(v.img.match(/badges\/v1\/([0-9a-f-]+)\//)||[])[1]]).find(Boolean);
  if(!ev) return null;
  const st = status(ev.ev);
  if(st === "live") return (Date.parse(ev.ev.end) - Date.now() < 48*36e5) ? "ending" : "live";
  if(st === "tba") return isStale(ev.ev) ? "ended" : "tba";
  return st;                                   // "soon" | "ended"
}
const STATE_PILL = { live:'<span class="pill live">Active</span>', ending:'<span class="pill ending">Ends soon</span>',
  soon:'<span class="pill soon">Upcoming</span>', tba:'<span class="pill tba">Date not announced</span>', ended:'<span class="pill ended">Ended</span>' };
function badgeRow(b, type){
  const bs = badgeState(b);
  const meta = type==='global'
    ? [ b.added?`Added ${fmt(b.added)}`:'', b.users?`${num(b.users)} users`:'' ].filter(Boolean).join(' · ')
    : (b.versions.length>1 ? `${b.versions.length} versions` : 'Details');
  const tag = type==='global' ? `a href="/badges/${encodeURIComponent(b.set)}/"` : 'button', rm = type==='global' && REMOVED[b.set];
  return `<${tag} class="brow${rm?' removed':''}" data-badge="${esc(b.set)}" data-type="${type}">${tile(b)}<span class="t"><span class="n">${esc(b.name)}</span><span class="m">${rm?'<span class="pill removed">Removed</span>':(isFree(b)?'<span class="pill free">Free</span>':'')+(bs?STATE_PILL[bs]:'')}<span>${meta}${rm?` · Removed ${fmt(rm.date)}`:''}</span></span></span></${type==='global'?'a':'button'}>`;
}
function renderGlobal(){
  let list = globalBadges.filter(b => !gQuery || (b.name+" "+b.set).toLowerCase().includes(gQuery));
  if(gFilter==="free") list = list.filter(b=>b.free);
  if(gFilter==="paid") list = list.filter(b=>!b.free);
  if(gFilter==="active") list = list.filter(b=>["live","ending"].includes(badgeState(b)));
  if(gFilter==="ending") list = list.filter(b=>badgeState(b)==="ending");
  if(gFilter==="upcoming") list = list.filter(b=>badgeState(b)==="soon");
  if(gFilter==="tba") list = list.filter(b=>badgeState(b)==="tba");
  const cmp = {added:(a,b)=>(a.added||"").localeCompare(b.added||""), users:(a,b)=>a.users-b.users, title:(a,b)=>a.name.localeCompare(b.name)}[gSort];
  list = [...list].sort(cmp); if(gDir==="desc") list.reverse();
  if(gSort==="added"){ const dated=list.filter(b=>b.added), undated=list.filter(b=>!b.added); list=[...dated,...undated]; }
  const versions = globalBadges.reduce((n,b)=>n+b.versions.length,0);
  $('#gCount').textContent = `${list.length} of ${globalBadges.length} badge sets${versions>globalBadges.length?` (${versions} versions)`:''}`;
  $('#gridGlobal').innerHTML = list.length ? list.slice(0,gShown).map(b=>badgeRow(b,'global')).join('') : `<div class="empty">${READY?`No badges match “${esc(gQuery)}”.`:'Loading…'}</div>`;
  $('#gMore').innerHTML = list.length>gShown ? `<button class="btn ghost" id="btnMore">Show ${Math.min(90,list.length-gShown)} more</button>` : '';
}
let cQuery="", cFilter="all", cShown=90;
function channelRow(b){
  return `<button class="brow" data-cbadge="${esc(b.imgId)}">${tile(b)}<span class="t"><span class="n">${esc(b.name)}</span><span class="m"><span class="pill ${b.type}">${CTYPE[b.type]||b.type}</span><span class="ch">${esc(b.display||b.login)}</span>${b.added?`<span>· ${fmt(b.added)}</span>`:''}</span></span></button>`;
}
function renderChannel(){
  let list = channelBadges.filter(b => !cQuery || (b.name+" "+b.login+" "+(b.display||"")).toLowerCase().includes(cQuery));
  if(cFilter!=="all") list = list.filter(b=>b.type===cFilter);
  $('#gridChannel').innerHTML = list.length ? list.slice(0,cShown).map(channelRow).join('') : `<div class="empty">${channelBadges.length?'No badges match.':(CH_READY?'The bot is still collecting channel badges — check back soon.':'Loading…')}</div>`;
  $('#chCount').textContent = channelBadges.length ? `${list.length} of ${channelBadges.length} campaign badges from ${new Set(channelBadges.map(b=>b.login)).size} channels` : '';
  $('#cMore').innerHTML = list.length>cShown ? `<button class="btn ghost" id="btnCMore">Show ${Math.min(90,list.length-cShown)} more</button>` : '';
  if(channelBadges.length) $('#cChannel').textContent = channelBadges.length;   // otherwise keep the count the build wrote into the page
}
function renderAll(){ renderLastChance(); renderHome(); renderEvents(); renderTimeline(); renderGlobal(); renderChannel(); renderEmotes(); renderPopularity(); renderStats(); renderSlider(); renderTopCats(); renderTopBadges(); renderCategories(); }


/* ---------- "Add to calendar": .ics file (Apple / Outlook / most apps) and Google Calendar links ---------- */
const icsTime = iso => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = t => String(t || "").replace(/\\/g, "\\\\").replace(/[;,]/g, m => "\\" + m).replace(/\r?\n/g, "\\n");
function icsFold(line){ const out = []; while(line.length > 74){ out.push(line.slice(0, 74)); line = " " + line.slice(74); } out.push(line); return out.join("\r\n"); }
function calInfo(ev){
  const names = ev.badges.map(b => (globalBadges.find(g => g.imgId === b.img) || {}).name || b.name);
  const first = globalBadges.find(g => g.imgId === (ev.badges[0] || {}).img);
  const url = location.origin + (first ? `/badges/${encodeURIComponent(first.set)}/` : "/timeline/");
  const how = ev.badges.map((b, i) => `${names[i]}: ${b.how || "see the badge page"}`).join("\n");
  return { title: names.length > 2 ? `${ev.name} (${names.length} badges)` : names.join(" & "), how, url };
}
function downloadIcs(ev){
  const { title, how, url } = calInfo(ev), now = icsTime(new Date().toISOString()), lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Badge Database//badgedatabase.com//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  const add = (uid, start, end, summary, alarms) => {
    lines.push("BEGIN:VEVENT", `UID:${uid}@badgedatabase.com`, `DTSTAMP:${now}`, `DTSTART:${icsTime(start)}`, `DTEND:${icsTime(end)}`,
      icsFold(`SUMMARY:${icsText(summary)}`), icsFold(`DESCRIPTION:${icsText(how + "\n\nDetails: " + url)}`), icsFold(`URL:${url}`));
    alarms.forEach(t => lines.push("BEGIN:VALARM", "ACTION:DISPLAY", icsFold(`DESCRIPTION:${icsText(summary)}`), `TRIGGER:${t}`, "END:VALARM"));
    lines.push("END:VEVENT");
  };
  if(Date.parse(ev.start) > Date.now()) add(`start-${ev.id}`, ev.start, new Date(Date.parse(ev.start) + 30*6e4).toISOString(), `Twitch badge available: ${title}`, ["PT0M"]);
  add(`end-${ev.id}`, new Date(Date.parse(ev.end) - 60*6e4).toISOString(), ev.end, `Last chance: ${title} (Twitch badge ends)`, ["-P1D", "PT0M"]);
  lines.push("END:VCALENDAR");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([lines.join("\r\n") + "\r\n"], {type: "text/calendar;charset=utf-8"}));
  a.download = `${ev.id}.ics`; document.body.appendChild(a); a.click(); a.remove();
}
function calendarMenu(ev){
  if(!ev || !ev.start || !ev.end || Date.parse(ev.end) < Date.now()) return "";
  const { title, how, url } = calInfo(ev);
  const g = (text, start, end) => "https://calendar.google.com/calendar/render?" + new URLSearchParams({ action: "TEMPLATE", text,
    dates: `${icsTime(start)}/${icsTime(end)}`, details: `${how}\n\nDetails: ${url}`, location: "Twitch" });
  const startsLater = Date.parse(ev.start) > Date.now();
  return `<details class="cal-add"><summary class="btn ghost"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>Add to calendar</summary>
    <div class="cal-menu">
      <button data-ics="${esc(ev.id)}"><b>Apple / Outlook / other</b><small>${startsLater ? "Reminder when it starts + " : ""}last-chance reminder a day before it ends (.ics)</small></button>
      ${startsLater ? `<a href="${g("Twitch badge available: " + title, ev.start, new Date(Date.parse(ev.start) + 30*6e4).toISOString())}" target="_blank" rel="noopener"><b>Google Calendar — when it starts</b><small>${esc(fmtFull(ev.start))}</small></a>` : ""}
      <a href="${g("Last chance: " + title + " (Twitch badge ends)", new Date(Date.parse(ev.end) - 60*6e4).toISOString(), ev.end)}" target="_blank" rel="noopener"><b>Google Calendar — before it ends</b><small>${esc(fmtFull(ev.end))}</small></a>
    </div></details>`;
}

/* ---------- quick search (Ctrl+K / "/") ---------- */
const QS_PAGES = [["Home","/"],["Timeline","/timeline/"],["Global Badges","/badges/"],["Channel Badges","/channel/"],["Global Emotes","/emotes/"],
  ["Badge Popularity","/popularity/"],["Statistics","/stats/"],["Top Categories","/categories/"],["FAQ","/faq/"],["Contact","/contact/"],["Changelog","/changelog/"],["Leaderboard","/leaderboard/"],["Privacy Policy","/privacy/"],["Terms of Service","/terms/"],["Legal Notice","/legal/"]];
let qsItems = [], qsActive = 0;
const qsNorm = t => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function qsScore(title, extra, q){
  const t = qsNorm(title); if(!q) return 0;
  if(t === q) return 100; if(t.startsWith(q)) return 80;
  if(new RegExp("(^|[^a-z0-9])" + q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(t)) return 60;
  if(t.includes(q)) return 40;
  return qsNorm(extra).includes(q) ? 15 : -1;
}
const STATE_TXT = {live: "Active now", ending: "Ends soon", soon: "Upcoming", tba: "Date not announced", ended: "Ended"};
function qsSearch(raw){
  const res = qsSearchOne(raw);
  if(res.length || !/\s/.test(raw.trim())) return res;
  // nothing for the whole phrase (e.g. a typo): try the words one by one, longest first
  for(const w of raw.trim().split(/\s+/).filter(x => x.length >= 3).sort((a, b) => b.length - a.length)){ const r = qsSearchOne(w); if(r.length) return r; }
  return [];
}
function qsSearchOne(raw){
  const q = qsNorm(raw.trim()), groups = [];
  const push = (group, limit, arr) => { const items = arr.filter(x => x.s >= 0).sort((a, b) => b.s - a.s || a.title.localeCompare(b.title)).slice(0, limit).map(x => ({...x, group}));
    if(items.length) groups.push(items); };
  const done = () => groups.sort((a, b) => q ? b[0].s - a[0].s : 0).flat();      // best match first
  if(!q){
    const live = globalBadges.filter(b => ["ending", "live"].includes(badgeState(b))).sort((a, b) => Date.parse(EV_BY_IMG[a.imgId].ev.end) - Date.parse(EV_BY_IMG[b.imgId].ev.end));
    push("Available now", 6, live.map(b => ({s: 1, title: b.name, sub: STATE_TXT[badgeState(b)], img: b.img, go: () => navigate(`/badges/${encodeURIComponent(b.set)}/`)})));
    push("Pages", 10, QS_PAGES.map(([t, u]) => ({s: 1, title: t, sub: u, go: () => navigate(u)})));
    return done();
  }
  push("Pages", 3, QS_PAGES.map(([t, u]) => ({s: qsScore(t, "", q), title: t, sub: u, go: () => navigate(u)})));
  push("Global badges", 8, globalBadges.map(b => { const st = badgeState(b), ev = EV_BY_IMG[b.imgId];
    const base = qsScore(b.name, [b.set, b.how, ev && ev.ev.name, ev && ev.ev.category].join(" "), q);
    return {s: base < 0 ? -1 : base + (st === "live" || st === "ending" ? 5 : 0),
            title: b.name, sub: [st ? STATE_TXT[st] : "", ev && ev.ev.category && !/unknown/i.test(ev.ev.category) ? ev.ev.category : "", b.added ? "added " + fmt(b.added) : ""].filter(Boolean).join(" · "),
            img: b.img, go: () => navigate(`/badges/${encodeURIComponent(b.set)}/`)}; }));
  push("Events", 4, EVENTS.filter(e => !(e.end && Date.parse(e.end) < Date.now() - 30*864e5)).map(e => ({s: qsScore(e.name, [e.category, ...e.badges.map(b => b.name)].join(" "), q),
    title: e.name, sub: [e.category && !/unknown/i.test(e.category) ? e.category : "", e.start ? `${fmt(e.start)} – ${fmt(e.end)}` : "dates not announced"].filter(Boolean).join(" · "),
    img: e.badges[0] && e.badges[0].img ? cdn(e.badges[0].img) : "", go: () => openEvent(e.id)})));
  push("Channel badges", 5, channelBadges.map(b => ({s: qsNorm(b.display || b.login) === q || qsNorm(b.login) === q ? 90 : qsScore(b.name, [b.login, b.display].join(" "), q),
    title: b.name, sub: `${b.display || b.login || ""}${b.type ? " · " + (b.type === "sub" ? "Sub badge" : b.type === "watch" ? "Watch badge" : b.type === "ranking" ? "Top supporter" : "Campaign") : ""}`,
    img: b.img, go: () => navigate(`/channel/${encodeURIComponent(b.imgId)}/`)})));
  push("Global emotes", 5, EMOTES.filter(e => e[4] !== 0).map(e => ({s: qsScore(e[1], "", q), title: e[1], sub: e[3] === 1 ? "Animated emote" : "Global emote",
    img: emoteUrl(e[0], "1.0"), go: () => { navigate("/emotes/"); openEmote(e[0]); }})));
  return done();
}
function qsRender(){
  const box = $('#qsRes'), q = $('#qsInput').value;
  qsItems = qsSearch(q); if(qsActive >= qsItems.length) qsActive = 0;
  if(!qsItems.length){ box.innerHTML = `<div class="qs-empty">No results for “${esc(q)}”.</div>`; return; }
  let last = "";
  box.innerHTML = qsItems.map((it, i) => { const head = it.group !== last ? `<div class="qs-g">${esc(it.group)}</div>` : ""; last = it.group;
    return head + `<button class="qs-it ${i === qsActive ? "on" : ""}" data-qs="${i}" role="option" aria-selected="${i === qsActive}">
      <span class="qs-ic">${it.img ? `<img src="${esc(it.img)}" alt="" loading="lazy">` : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg>'}</span>
      <span class="qs-t"><b>${esc(it.title)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ""}</span></button>`; }).join("");
}
function qsOpen(){ const el = $('#qs'); if(!el.hidden) return; el.hidden = false; document.body.classList.add('qs-on'); if(typeof setMenu === "function") setMenu(false);
  if(!CH_READY) loadChannelBadges().then(() => { if(!$('#qs').hidden) qsRender(); });
  $('#qsInput').value = ""; qsActive = 0; qsRender(); setTimeout(() => $('#qsInput').focus(), 0); }
function qsClose(){ $('#qs').hidden = true; document.body.classList.remove('qs-on'); }
function qsGo(i){ const it = qsItems[i]; if(!it) return; qsClose(); it.go(); window.scrollTo({top: 0}); }
document.addEventListener('keydown', e => {
  const open = !$('#qs').hidden;
  if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k"){ e.preventDefault(); open ? qsClose() : qsOpen(); return; }
  if(!open && e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && !document.activeElement.isContentEditable){ e.preventDefault(); qsOpen(); return; }
  if(!open) return;
  if(e.key === "Escape"){ e.preventDefault(); qsClose(); }
  else if(e.key === "ArrowDown" || e.key === "ArrowUp"){ e.preventDefault(); const n = qsItems.length; if(!n) return; qsActive = (qsActive + (e.key === "ArrowDown" ? 1 : n - 1)) % n; qsRender();
    $('#qsRes .qs-it.on')?.scrollIntoView({block: "nearest"}); }
  else if(e.key === "Enter"){ e.preventDefault(); qsGo(qsActive); }
});
document.addEventListener('input', e => { if(e.target.id === 'qsInput'){ qsActive = 0; qsRender(); } });
document.addEventListener('click', e => {
  if(e.target.closest('#qsBtn') || e.target.closest('[data-qsopen]')){ qsOpen(); return; }
  const it = e.target.closest('[data-qs]'); if(it){ qsGo(+it.dataset.qs); return; }
  if(e.target.id === 'qs'){ qsClose(); }
});

/* ---------- contact (opens a pre-filled email; no server needed) ---------- */
const CT_MAIL = "support@badgedatabase.com";
const CT_TOPICS = {question: "Question", fix: "Badge info correction", idea: "Suggestion", removal: "Content removal request", other: "Message"};
/* "New" dot on Changelog: the build writes the newest changelog date into <meta name="changelog-latest"> */
const CL_LATEST = (document.querySelector('meta[name="changelog-latest"]') || {}).content || "";
function clSeen(){ try{ return localStorage.getItem("badgedb_cl_seen") || ""; }catch(_){ return ""; } }
function clMarkSeen(){ if(CL_LATEST){ try{ localStorage.setItem("badgedb_cl_seen", CL_LATEST); }catch(_){} } clDot(); }
function clDot(){
  if(CL_LATEST && !clSeen()){ try{ localStorage.setItem("badgedb_cl_seen", CL_LATEST); }catch(_){} }   // first visit: nothing is "new" yet
  const isNew = !!CL_LATEST && CL_LATEST > clSeen(), d = document.getElementById("clDot");
  if(d) d.hidden = !isNew; document.body.classList.toggle("cl-new", isNew);
}
clDot();

/* ---------- changelog (/changelog.json: newest first; type = new | improved | fixed) ---------- */
let CL = null, clFilter = "all", clLoading = false;
const CL_TAG = {new: "New", improved: "Improved", fixed: "Fixed"};
function loadChangelog(){
  if(CL || clLoading) return; clLoading = true;
  fetch('/changelog.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).then(rows => { if(Array.isArray(rows)){ CL = rows; renderChangelog(); } }).catch(() => {}).finally(() => { clLoading = false; });
}
function renderChangelog(){
  const el = $('#clList'); if(!el || !CL) return;
  const list = [...CL].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  let shown = 0;
  el.innerHTML = list.map(r => {
    const items = (r.items || []).filter(i => clFilter === "all" || i.type === clFilter); if(!items.length) return "";
    shown += items.length;
    return `<article class="cl-entry" id="v${esc(r.date)}"><div class="cl-date"><time datetime="${esc(r.date)}">${fmt(r.date)}</time></div>
      <div class="cl-body"><h2>${esc(r.title)}</h2><ul>${items.map(i => `<li><span class="cl-tag ${esc(i.type)}">${CL_TAG[i.type] || esc(i.type)}</span><span>${esc(i.text)}</span></li>`).join("")}</ul></div></article>`;
  }).join("") || '<div class="empty">Nothing here yet.</div>';
  const first = list.length ? list[list.length - 1].date : "";
  $('#clCount').textContent = clFilter === "all"
    ? `${list.length} updates since ${first ? fmt(first) : "launch"}`
    : `${shown} ${CL_TAG[clFilter].toLowerCase()} item${shown === 1 ? "" : "s"}`;
}

function contactPrefill(){
  const q = new URLSearchParams(location.search);
  if(q.get("topic") && CT_TOPICS[q.get("topic")]) $('#ctTopic').value = q.get("topic");
  if(q.get("link")) $('#ctLink').value = q.get("link");
  const badge = q.get("badge");
  $('#ctMsg').placeholder = badge ? `What's wrong or missing for “${badge}”? (dates, objective, channels…)` : "What should we know?";
  $('#ctMsg').dataset.badge = badge || "";
  $('#ctTip').textContent = "";
}
document.addEventListener('click', e => {
  if(e.target.closest('#ctSend')){
    const topic = $('#ctTopic').value, msg = $('#ctMsg').value.trim(), link = $('#ctLink').value.trim(), badge = $('#ctMsg').dataset.badge || "";
    if(!msg){ toast("Write a short message first"); $('#ctMsg').focus(); return; }
    const subject = `[BadgeDB] ${CT_TOPICS[topic] || "Message"}${badge ? ": " + badge : ""}`;
    const body = msg + (link ? `\n\nLink: ${link}` : "") + `\n\n— sent from badgedatabase.com/contact/`;
    location.href = `mailto:${CT_MAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    $('#ctTip').textContent = "Your email app should open now.";
    return;
  }
  if(e.target.closest('#ctCopy')){
    (navigator.clipboard ? navigator.clipboard.writeText(CT_MAIL) : Promise.reject()).then(() => { $('#ctTip').textContent = "Address copied!"; }, () => { $('#ctTip').textContent = CT_MAIL; });
  }
});

/* ---------- floating "back to top" button ---------- */
(function(){
  const btn = document.getElementById("toTop"); if(!btn) return;
  let ticking = false;
  const update = () => {
    ticking = false;
    const player = document.getElementById("player");
    const show = window.scrollY > Math.max(600, innerHeight * 1.2) && !(player && !player.hidden) && document.getElementById("qs").hidden;
    btn.classList.toggle("show", show);
  };
  const queue = () => { if(!ticking){ ticking = true; requestAnimationFrame(update); } };
  window.addEventListener("scroll", queue, {passive: true});
  window.addEventListener("resize", queue);
  window.addEventListener("popstate", () => setTimeout(queue, 50));
  document.addEventListener("click", () => setTimeout(queue, 0));          // e.g. player opened / closed
  btn.addEventListener("click", () => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({top: 0, behavior: reduce ? "auto" : "smooth"});
    btn.blur();
  });
  queue();
})();

/* ---------- 404 ---------- */
function renderNotFound(){
  const path = decodeURIComponent(location.pathname);
  $('#nfPath').textContent = path;
  const words = path.replace(/^\/|\/$/g, "").split("/").pop().replace(/[-_]+/g, " ").replace(/\b(badges?|channel|v\d+)\b/gi, "").trim();
  let sug = [];
  if(words && READY){
    const q = qsNorm(words);
    sug = globalBadges.map(b => { const t = qsNorm(b.name); const w = q.split(/\s+/).filter(x => x.length > 2);
      const hits = w.filter(x => t.includes(x) || qsNorm(b.set).includes(x)).length; return {b, s: hits / Math.max(1, w.length)}; })
      .filter(x => x.s > 0).sort((a, b) => b.s - a.s || (b.b.added || "").localeCompare(a.b.added || "")).slice(0, 4).map(x => x.b);
  }
  $('#nfSuggest').innerHTML = sug.length ? `<div class="nf-sug"><h3>Did you mean</h3><div class="blist">${sug.map(b => badgeRow(b, "global")).join("")}</div></div>` : "";
}
document.addEventListener('click', e => { if(e.target.closest('#nfSearch')){ qsOpen(); const w = decodeURIComponent(location.pathname).split("/").filter(Boolean).pop() || "";
  $('#qsInput').value = w.replace(/[-_]+/g, " "); qsActive = 0; qsRender(); } });

/* ---------- home: badge slider, top categories, most popular badges ---------- */
let TOPCATS = null;
let CATART = {};                                     // category-art.json: box art of every event category (filled by the bot)
// box art of a Twitch category at a given size, from category-art.json or the top-categories list; "" when unknown
function catArt(cat, w, h){
  if(!cat) return "";
  const k = String(cat).split(" · ")[0].trim().toLowerCase();
  const g = (CATART.games || {})[k] || ((TOPCATS && TOPCATS.games) || []).find(x => (x.name || "").toLowerCase() === k);
  return g && g.box ? g.box.replace("{width}", w).replace("{height}", h) : "";
}
/* short "added" text for the sliders: today, yesterday, 3 days ago, Oct 2 (English like the rest of the page, never wraps) */
const fmtDay = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", {month: "short", day: "numeric", year: "numeric", timeZone: "UTC"});   // "Oct 13, 2026"
function addedAgo(d){
  const days = Math.round((Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(d)) / 864e5);
  if(days <= 0) return "today"; if(days === 1) return "yesterday"; if(days < 14) return days + " days ago";
  const dt = new Date(d + "T12:00:00Z");
  return dt.toLocaleDateString("en-US", {month: "short", day: "numeric", timeZone: "UTC", ...(dt.getUTCFullYear() !== new Date().getUTCFullYear() ? {year: "numeric"} : {})});
}
function fillSlider(el, cards, secPerItem = 3.2){
  const html = cards.join("");
  const animate = cards.length >= 5 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.classList.add("slider"); el.classList.toggle("anim", animate);
  el.style.setProperty("--sl-dur", (cards.length * secPerItem) + "s");
  el.innerHTML = `<div class="sl-track">${html}${animate ? `<span class="sl-dup" aria-hidden="true">${html}</span>` : ""}</div>`;
}
/* ---------- home: "Last chance" (badges ending within 48 hours) ---------- */
function renderLastChance(){
  const el = $('#lastChance'); if(!el || !READY) return;
  const list = globalBadges.filter(b => badgeState(b) === "ending").sort((a, b) => Date.parse(EV_BY_IMG[a.imgId].ev.end) - Date.parse(EV_BY_IMG[b.imgId].ev.end) || a.name.localeCompare(b.name));
  el.hidden = !list.length; if(!list.length){ el.innerHTML = ""; return; }
  el.innerHTML = `<div class="lc-head"><span class="lc-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2h12M6 22h12M7 2v4a5 5 0 0 0 10 0V2M7 22v-4a5 5 0 0 1 10 0v4"/></svg></span>
      <b>Last chance</b><span>${list.length} badge${list.length > 1 ? "s" : ""} ${list.length > 1 ? "end" : "ends"} within 48 hours</span></div>
    <div class="lc-list">${list.map(b => { const ev = EV_BY_IMG[b.imgId].ev;
      return `<a class="lc-it" href="/badges/${encodeURIComponent(b.set)}/" title="${esc(b.name)}">${tile(b)}<span><b>${esc(b.name)}</b><small><i class="${isFree(b) ? "f" : "p"}">${isFree(b) ? "Free" : "Sub"}</i><span data-cd="${ev.end}">${countdown(ev.end)}</span> left</small></span></a>`; }).join("")}</div>`;
}
setInterval(() => { if(READY) renderLastChance(); }, 60000);

function renderSlider(){
  const el = $('#badgeSlider'); if(!el) return;
  if(!READY){ return; }
  const live = globalBadges.filter(b => ["ending", "live"].includes(badgeState(b))).sort((a, b) => Date.parse(EV_BY_IMG[a.imgId].ev.end) - Date.parse(EV_BY_IMG[b.imgId].ev.end));
  const soon = globalBadges.filter(b => badgeState(b) === "soon").sort((a, b) => Date.parse(EV_BY_IMG[a.imgId].ev.start) - Date.parse(EV_BY_IMG[b.imgId].ev.start));
  const items = [...live, ...soon].slice(0, 30);
  $('#sliderWrap').hidden = !items.length; if(!items.length) return;
  const card = b => { const ev = EV_BY_IMG[b.imgId].ev, st = badgeState(b);
    const when = st === "soon" ? `starts in ${cdp(ev)}${countdown(ev.start).split(" ").slice(0, 2).join(" ")}` : `${cdp(ev)}${countdown(ev.end).split(" ").slice(0, 2).join(" ")} left`;
    return `<a class="sl-it ${st}" href="/badges/${encodeURIComponent(b.set)}/" title="${esc(b.name)}">${tile(b)}<span class="sl-t"><b>${esc(b.name)}</b>
      <small>${isFree(b) ? '<i class="f">Free</i>' : '<i class="p">Sub</i>'}<span>${esc(when)}</span></small></span></a>`; };
  fillSlider(el, items.map(card));
}
const catKey = t => qsNorm(t).replace(/[^a-z0-9]/g, "");
function badgesForCategory(name){
  const n = catKey(name), now = Date.now();
  return EVENTS.filter(e => e.start && Date.parse(e.start) <= now && Date.parse(e.end) > now)
    .filter(e => { const c = catKey((e.category || "").split(" · ")[0]); return c && (c === n || (c.length > 5 && (c.startsWith(n) || n.startsWith(c)))); })
    .flatMap(e => e.badges.filter(b => b.img).map(b => ({b, ev: e})));
}
let tQuery = "", tFilter = "all", tShown = 60;
function renderCategories(){
  const grid = $('#catGrid'); if(!grid) return;
  if(!TOPCATS){ return; }
  const games = (TOPCATS.games || []).map((g, i) => ({...g, rank: i + 1, badges: badgesForCategory(g.name)}));
  if(!games.length){ grid.innerHTML = '<div class="empty">No data yet — the bot refreshes this every 15 minutes.</div>'; $('#catStats').innerHTML = ""; return; }
  const total = games.reduce((a, g) => a + (g.viewers || 0), 0), withB = games.filter(g => g.badges.length);
  const mins = TOPCATS.updated ? Math.max(0, Math.round((Date.now() - Date.parse(TOPCATS.updated)) / 6e4)) : null;
  $('#catStats').innerHTML = `<div><b>${esc(games[0].name)}</b><span>most watched · ${compact(games[0].viewers || 0)} viewers</span></div>
    <div><b>${compact(total)}</b><span>watching the top ${games.length} categories</span></div>
    <div><b>${withB.length}</b><span>categories with a badge to earn right now</span></div>`;
  let list = games;
  if(tFilter === "badges") list = list.filter(g => g.badges.length);
  if(tQuery) list = list.filter(g => qsNorm(g.name).includes(tQuery));
  $('#catNoteN').textContent = `Showing Twitch's ${games.length} most watched categories.`;
  $('#tMore').innerHTML = list.length > tShown ? `<button class="btn ghost" id="btnTMore">Show ${Math.min(60, list.length - tShown)} more</button>` : "";
  $('#catCount').textContent = `${list.length} of ${games.length} categories${mins == null ? "" : ` · updated ${mins < 1 ? "just now" : mins + " min ago"}`}`;
  grid.innerHTML = list.length ? list.slice(0, tShown).map(g => {
    const art = (g.box || "").replace("{width}", "285").replace("{height}", "380");
    const share = total ? (g.viewers / total * 100) : 0;
    return `<div class="catc ${g.rank <= 3 ? "top" : ""}">
      <a class="catc-art" href="${catUrl(g.name)}" target="_blank" rel="noopener" title="Open ${esc(g.name)} on Twitch"><img src="${esc(art)}" alt="${esc(g.name)}" loading="lazy"><span class="tc-rank">${g.rank}</span></a>
      <div class="catc-b">
        <a class="catc-n" href="${catUrl(g.name)}" target="_blank" rel="noopener">${esc(g.name)}</a>
        <div class="catc-v"><b>${compact(g.viewers || 0)}</b> watching<span>·</span>${g.streams >= 100 ? "100+" : g.streams} live</div>
        <div class="catc-bar"><i style="width:${Math.max(1.5, share / ((games[0].viewers || 1) / total * 100) * 100).toFixed(1)}%"></i></div>
        ${g.top && g.top.login ? `<div class="catc-top">Top stream: <a href="https://twitch.tv/${esc(g.top.login)}" target="_blank" rel="noopener">${esc(g.top.name || g.top.login)}</a> <small>${compact(g.top.viewers || 0)}</small></div>` : ""}
        ${g.badges.length ? `<div class="catc-badges">${g.badges.slice(0, 4).map(({b}) => { const gb = globalBadges.find(x => x.imgId === b.img);
            return `<a href="${gb ? `/badges/${encodeURIComponent(gb.set)}/` : "/timeline/"}" title="${esc(b.how || "")}"><img src="${esc(cdn(b.img))}" alt="">${esc(gb ? gb.name : b.name)}</a>`; }).join("")}</div>` : ""}
      </div></div>`; }).join("")
    : `<div class="empty">${tFilter === "badges" && !tQuery ? "No badge campaign runs in the top categories right now." : "No categories match."}</div>`;
}
function renderTopCats(){
  const el = $('#topCats'); if(!el) return;
  if(!TOPCATS || !TOPCATS.games || !TOPCATS.games.length){ if(TOPCATS) el.innerHTML = '<div class="empty">No data yet — the bot refreshes this every 15 minutes.</div>'; return; }
  el.innerHTML = TOPCATS.games.slice(0, 12).map((g, i) => {
    const badges = badgesForCategory(g.name).map(x => x.b).slice(0, 4);
    const art = (g.box || "").replace("{width}", "144").replace("{height}", "192");
    return `<a class="tc" href="${catUrl(g.name)}" target="_blank" rel="noopener" title="${esc(g.name)}">
      <span class="tc-art"><img src="${esc(art)}" alt="" loading="lazy"><span class="tc-rank">${i + 1}</span>
        ${badges.length ? `<span class="tc-badges" title="Badge available in this category">${badges.map(b => `<img src="${esc(cdn(b.img))}" alt="">`).join("")}</span>` : ""}</span>
      <b>${esc(g.name)}</b><small>${g.viewers ? compact(g.viewers) + " watching" : ""}</small></a>`; }).join("");
  const mins = TOPCATS.updated ? Math.max(0, Math.round((Date.now() - Date.parse(TOPCATS.updated)) / 6e4)) : null;
  $('#tcUpd').textContent = mins == null ? "Most watched games on Twitch" : `Most watched games on Twitch · updated ${mins < 1 ? "just now" : mins + " min ago"}`;
}
function renderTopBadges(){
  const el = $('#topBadges'); if(!el || !READY) return;
  const top = globalBadges.filter(b => b.users > 0).sort((a, b) => b.users - a.users).slice(0, 6);
  el.innerHTML = top.length ? top.map((b, i) => `<a class="tb" href="/badges/${encodeURIComponent(b.set)}/"><span class="tb-r">${i + 1}</span>${tile(b)}
      <span class="tb-t"><b>${esc(b.name)}</b><small>${compact(b.users)} users</small></span></a>`).join("")
    : '<div class="empty">Popularity data is coming soon.</div>';
}

/* ---------- statistics ---------- */
function badgeFacts(b){
  const ev = EV_BY_IMG[b.imgId], info = descInfo(b.how || (ev && ev.b.desc) || "");
  const cat = ev && ev.ev.category && !/unknown|any/i.test(ev.ev.category) ? ev.ev.category.split(" · ")[0] : info.category || "";
  const cost = ev && ["free", "paid"].includes(ev.b.cost) ? ev.b.cost : info.cost || (b.free ? "free" : "");
  return { cat, cost };
}
function renderStats(){
  const box = $('#stCards'); if(!box) return;
  if(!READY){ box.innerHTML = '<div class="empty">Loading…</div>'; return; }
  const all = globalBadges, now = new Date(), yr = String(now.getFullYear());
  const dated = all.filter(b => b.added), d30 = new Date(Date.now() - 30*864e5).toISOString().slice(0,10);
  const active = all.filter(b => ["live", "ending"].includes(badgeState(b))).length;
  const emotes = EMOTES.filter(e => e[4] !== 0).length;
  const lens = EVENTS.filter(e => e.start && e.end).map(e => (Date.parse(e.end) - Date.parse(e.start)) / 864e5).filter(d => d > 0 && d < 120);
  const avgLen = lens.length ? Math.round(lens.reduce((a, b) => a + b, 0) / lens.length) : 0;
  box.innerHTML = [[all.length, "global badge sets"], [all.filter(b => (b.added || "").startsWith(yr)).length, `added in ${yr}`], [all.filter(b => (b.added || "") >= d30).length, "added in the last 30 days"],
    [active, "available right now"], [avgLen ? avgLen + " days" : "—", "average event length"], [emotes || "—", "global emotes"]]
    .map(([n, l]) => `<div><b>${typeof n === "number" ? num(n) : n}</b><span>${l}</span></div>`).join("");
  // per month, last 18 months
  const months = []; const d = new Date(now.getFullYear(), now.getMonth(), 1);
  for(let i = 17; i >= 0; i--){ const m = new Date(d.getFullYear(), d.getMonth() - i, 1); months.push(m.getFullYear() + "-" + String(m.getMonth() + 1).padStart(2, "0")); }
  const per = Object.fromEntries(months.map(m => [m, 0])); dated.forEach(b => { const k = b.added.slice(0, 7); if(k in per) per[k]++; });
  const max = Math.max(1, ...Object.values(per));
  $('#stMonths').innerHTML = months.map(m => { const n = per[m], dt = new Date(m + "-01T12:00:00");
    return `<div class="st-bar" title="${n} new badge${n === 1 ? "" : "s"} in ${dt.toLocaleDateString(undefined, {month: "long", year: "numeric"})}">
      <span class="st-n">${n || ""}</span><i style="height:${(n / max * 100).toFixed(1)}%"></i><span class="st-m">${dt.toLocaleDateString(undefined, {month: "short"})}${dt.getMonth() === 0 ? `<br>${dt.getFullYear()}` : ""}</span></div>`; }).join("");
  $('#stMonthsNote').textContent = `${all.length - dated.length} older badges were added before tracking started and have no recorded date.`;
  // free vs paid (timed / event badges only)
  const facts = all.map(badgeFacts), free = facts.filter(f => f.cost === "free").length, paid = facts.filter(f => f.cost === "paid").length, tot = free + paid || 1;
  $('#stCost').innerHTML = `<div class="st-donut" style="--p:${(free / tot * 100).toFixed(1)}"><span><b>${Math.round(free / tot * 100)}%</b>free</span></div>
    <div class="st-legend"><span><i class="f"></i>Free (watch / view) — ${free}</span><span><i class="p"></i>Sub / paid — ${paid}</span><small>Event badges with a known requirement.</small></div>`;
  // top games
  const byCat = {}; facts.forEach(f => { if(f.cat && !/eligible|categories|any |various|multiple/i.test(f.cat)) byCat[f.cat] = (byCat[f.cat] || 0) + 1; });
  const top = Object.entries(byCat).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10), cmax = top.length ? top[0][1] : 1;
  $('#stCats').innerHTML = top.length ? top.map(([c, n]) => `<div class="st-row"><span class="st-c">${esc(c)}</span><span class="st-track"><i style="width:${(n / cmax * 100).toFixed(1)}%"></i></span><b>${n}</b></div>`).join("") : '<div class="empty">No data yet.</div>';
  // per year
  const years = {}; dated.forEach(b => { const y = b.added.slice(0, 4); years[y] = (years[y] || 0) + 1; });
  const ymax = Math.max(1, ...Object.values(years));
  $('#stYears').innerHTML = Object.entries(years).sort().reverse().map(([y, n]) => `<div class="st-row"><span class="st-c">${y}</span><span class="st-track"><i style="width:${(n / ymax * 100).toFixed(1)}%"></i></span><b>${n}</b></div>`).join("")
    + `<div class="st-row muted"><span class="st-c">Before tracking</span><span class="st-track"></span><b>${all.length - dated.length}</b></div>`;
}

/* ---------- global emotes ---------- */
let EMOTES = [], E_READY = false, eQuery = "", eSort = "added", eFilter = "all", eShown = 120;
const emoteUrl = (id, scale = "2.0", theme = "dark") => `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(id)}/default/${theme}/${scale}`;
function renderEmotes(){
  const grid = $('#gridEmotes'); if(!grid) return;
  const live = EMOTES.filter(e => e[4] !== 0);
  $('#cEmotes').textContent = live.length || '';
  // date filters only make sense once the bot has recorded at least one new emote
  const yr = String(new Date().getFullYear()), halfYear = new Date(Date.now() - 182*864e5).toISOString().slice(0,10);
  const hasYear = EMOTES.some(e => (e[2] || "").startsWith(yr)), hasHalf = EMOTES.some(e => (e[2] || "") >= halfYear);
  const fy = $('#eFilter [data-v="year"]'), fh = $('#eFilter [data-v="6m"]');
  if(fy) fy.hidden = !hasYear; if(fh) fh.hidden = !hasHalf;
  if((eFilter === "year" && !hasYear) || (eFilter === "6m" && !hasHalf)){
    eFilter = "all"; $$('#eFilter button').forEach(b => b.classList.toggle('on', b.dataset.v === 'all'));
  }
  let list = eFilter === "retired" ? EMOTES.filter(e => e[4] === 0) : live;
  if(eFilter === "animated") list = list.filter(e => e[3] === 1);
  if(eFilter === "year") list = list.filter(e => (e[2] || "").startsWith(yr));
  if(eFilter === "6m") list = list.filter(e => (e[2] || "") >= halfYear);
  if(eQuery) list = list.filter(e => e[1].toLowerCase().includes(eQuery));
  // Twitch doesn't publish emote dates. Emotes added since Feb 2025 have their date (a community tracker's history until our
  // own tracking started, then the bot's first-seen date); older ones keep Twitch's own list order, which is chronological
  // (emotes.json stores it oldest → newest) and show "Before Feb 2025".
  const pos = e => EMOTES.indexOf(e);
  const newest = (a, b) => (b[2] || "").localeCompare(a[2] || "") || pos(b) - pos(a);
  const oldest = (a, b) => (a[2] || "0000").localeCompare(b[2] || "0000") || pos(a) - pos(b);
  list = [...list].sort(eSort === "name" ? (a, b) => a[1].localeCompare(b[1])
                      : eSort === "oldest" ? oldest
                      : eFilter === "retired" ? (a, b) => (b[5] || "").localeCompare(a[5] || "") || newest(a, b) : newest);
  $('#eCount').textContent = E_READY ? `${list.length} of ${live.length} global emotes · checked against Twitch every 15 minutes` : '';
  grid.innerHTML = list.length ? list.slice(0, eShown).map(e => `<button class="emo ${e[4]===0?'retired':''}" data-emote="${esc(e[0])}">
      <span class="pic"><img src="${emoteUrl(e[0])}" alt="${esc(e[1])}" loading="lazy"></span><b>${esc(e[1])}</b>
      <small>${e[3]===1?'<span class="pill anim">Animated</span>':''}<span class="ad">${e[2]?`Added ${fmtDay(e[2])}`:'Before Feb 2025'}</span>${e[4]===0&&e[5]?`<span class="rm">Removed ${fmtDay(e[5])}</span>`:''}</small></button>`).join('')
    : `<div class="empty">${E_READY ? 'No emotes match.' : 'Loading…'}</div>`;
  $('#eMore').innerHTML = list.length > eShown ? `<button class="btn ghost" id="btnEMore">Show ${Math.min(120, list.length - eShown)} more</button>` : '';
}
function openEmote(id){
  const e = EMOTES.find(x => x[0] === id); if(!e) return;
  const sizes = t => [["1.0","1x"],["2.0","2x"],["3.0","4x"]].map(([sc,l]) => `<a href="${emoteUrl(e[0],sc,t)}" target="_blank" rel="noopener"><img src="${emoteUrl(e[0],sc,t)}" alt="">${l}</a>`).join('');
  open(`<h2 style="margin:0 0 4px">${esc(e[1])}</h2><p class="ctx" style="margin-bottom:16px">Twitch global emote${e[4]===0?' (no longer in the global set)':''}</p>
    <h3>In chat${TW_USER ? '' : ' <button class="linkish" data-twlogin style="margin-left:6px">Log in with Twitch to use your name</button>'}</h3>
    ${(() => { const name = TW_USER ? TW_USER.name : "YourName", color = (TW_USER && TW_USER.color) || "#9146FF";
       const line = `<span class="pv-line"><b style="color:${esc(color)}">${esc(name)}</b><span>:&nbsp;</span><img class="emo-inline" src="${emoteUrl(e[0],'1.0')}" srcset="${emoteUrl(e[0],'2.0')} 2x" alt="${esc(e[1])}"></span>`;
       return `<div class="pv-chats one"><div class="pv dark">${line}</div><div class="pv light">${line}</div></div>`; })()}
    <h3 style="margin-top:16px">Dark</h3><div class="emote-sizes">${sizes('dark')}</div><h3 style="margin-top:14px">Light</h3><div class="emote-sizes light">${sizes('light')}</div>
    <dl class="kv" style="margin-top:18px"><dt>Name</dt><dd><code>${esc(e[1])}</code></dd><dt>Emote ID</dt><dd><code>${esc(e[0])}</code></dd>
    <dt>Type</dt><dd>${e[3]===1?'Animated':'Static'}</dd><dt>Added</dt><dd>${e[2]?fmtDay(e[2]):'Before Feb 2025 (Twitch publishes no dates for older emotes)'}</dd>${e[4]===0?`<dt>Removed</dt><dd>${e[5]?fmtDay(e[5]):'Yes'}</dd>`:''}</dl>
    <div style="display:flex;gap:8px;margin-top:16px;flex-wrap:wrap"><button class="btn" data-copy="${esc(e[1])}">Copy name</button><a class="btn ghost" href="${emoteUrl(e[0],'3.0')}" target="_blank" rel="noopener">Open image</a></div>`);
}

/* ---------- badge popularity ---------- */
let POP = null, pQuery = "", pFilter = "all", pShown = 100;
const compact = n => n >= 1e6 ? (n/1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/,'') + 'M' : n >= 1e4 ? Math.round(n/1e3) + 'K' : num(n);
/* Live counts straight from potat.app in the visitor's browser (the bot's server requests are blocked by
   Cloudflare). Cached for 12 h per browser; if potat.app doesn't allow browser requests, nothing changes. */
const POTAT_URL = "https://api.potat.app/twitch/badges", POP_CACHE = "badgedb_pop_cache";
function potatList(j, depth = 0){
  if(Array.isArray(j)) return j;
  if(j && typeof j === "object" && depth < 4){
    for(const k of ["data","badges","results","items"]) if(k in j){ const r = potatList(j[k], depth+1); if(r.length) return r; }
    const vals = Object.values(j);
    if(vals.length > 1 && vals.every(v => typeof v === "number" || (v && typeof v === "object" && !Array.isArray(v))))
      return Object.entries(j).map(([k,v]) => typeof v === "number" ? {badge:k, user_count:v} : {...v, badge:k});
    for(const v of vals){ const r = potatList(v, depth+1); if(r.length && typeof r[0] === "object") return r; }
  }
  return [];
}
function parsePotat(j){
  const norm = t => String(t||"").toLowerCase().replace(/[^a-z0-9]+/g,"");
  const sets = new Set(globalBadges.map(b => b.set)), byTitle = {}, byImg = {};
  globalBadges.forEach(b => { byTitle[norm(b.name)] = b.set; b.versions.forEach(v => { const m = v.img.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/); if(m) byImg[m[0]] = b.set; }); });
  const counts = {};
  for(const it of potatList(j)){
    if(!it || typeof it !== "object") continue;
    const flat = {...it};
    for(const [k,v] of Object.entries(it)) if(v && typeof v === "object" && !Array.isArray(v)) for(const [kk,vv] of Object.entries(v)) flat[k+"_"+kk] = vv;
    const nums = Object.entries(flat).filter(([k,v]) => typeof v === "number");
    const pref = nums.filter(([k]) => /user|count|total|amount|seen/i.test(k));
    const n = pref.length ? pref[0][1] : nums.length ? Math.max(...nums.map(x => x[1])) : null;
    if(n == null) continue;
    const strs = Object.values(flat).filter(v => typeof v === "string");
    let sid = strs.find(v => sets.has(v));
    if(!sid) for(const v of strs){ const m = v.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) || []; const hit = m.find(u => byImg[u]); if(hit){ sid = byImg[hit]; break; } }
    if(!sid) sid = strs.map(v => byTitle[norm(v)]).find(Boolean);
    if(sid) counts[sid] = Math.max(counts[sid] || 0, Math.round(n));
  }
  return counts;
}
async function livePopularity(force = false){
  if(!force){ try{ const c = JSON.parse(localStorage.getItem(POP_CACHE) || "null"); if(c && Date.now() - c.t < 12*36e5 && c.counts) return c; }catch(_){} }
  try{
    const r = await fetch(POTAT_URL, {headers:{Accept:"application/json"}});
    if(!r.ok) return null;
    const counts = parsePotat(await r.json());
    if(Object.keys(counts).length < 10) return null;
    const c = {t: Date.now(), updated: new Date().toISOString().slice(0,10), source: "PotatBotat (potat.app)", counts};
    try{ localStorage.setItem(POP_CACHE, JSON.stringify(c)); }catch(_){}
    return c;
  }catch(e){ return null; }          // blocked (CORS / network): keep whatever we already show
}
let liveTried = false;
// every badge's count, refreshed by the bot every 30 minutes (popularity.json "sdb"); the older daily snapshot
// ("counts") and the browser fetch below are only a fallback for when those numbers are missing
const popSdb = () => POP && POP.sdb && Object.keys(POP.sdb).length >= 100 ? POP.sdb : null;
function maybeLivePopularity(){
  if(liveTried || !READY) return; liveTried = true;
  if(popSdb()) return;
  const today = new Date().toISOString().slice(0,10);
  if(POP && POP.updated === today) return;                         // the repo already has today's numbers
  livePopularity().then(c => { if(!c) return; POP = c; applyPopularity(); renderPopularity(); renderGlobal(); });
}
function applyPopularity(){
  const src = popSdb() || (POP && POP.counts);
  if(!src) return;
  globalBadges.forEach(b => { b.users = src[b.set] || 0; });   // one consistent source; old snapshot numbers are dropped
}
function renderPopularity(){
  const box = $('#popList'); if(!box) return;
  const ranked = globalBadges.filter(b => b.users > 0).sort((a, b) => b.users - a.users);
  ranked.forEach((b, i) => b._rank = i + 1);
  if(!ranked.length){ box.innerHTML = `<div class="empty">${READY ? 'No usage data yet — it is refreshed once a day.' : 'Loading…'}</div>`; $('#popStats').innerHTML=''; return; }
  const total = ranked.reduce((n, b) => n + b.users, 0), top = ranked[0], max = top.users;
  $('#popStats').innerHTML = `<div><b>${ranked.length}</b><span>badges ranked</span></div><div><b>${compact(total)}</b><span>badge users counted</span></div>
    <div><b>${esc(top.name)}</b><span>most used · ${compact(top.users)} users${popSdb() && POP.sdb_updated ? ` · updated ${fmtFull(POP.sdb_updated)}` : POP && POP.updated ? ` · updated ${fmt(POP.updated)}` : ' · older snapshot, refresh pending'}</span></div>`;
  let list = ranked;
  if(pFilter === "event") list = list.filter(b => EV_BY_IMG[b.imgId]);
  if(pFilter === "2026") list = list.filter(b => (b.added || "").startsWith("2026"));
  if(pQuery) list = list.filter(b => b.name.toLowerCase().includes(pQuery));
  box.innerHTML = list.length ? list.slice(0, pShown).map(b => `<a class="prow ${b._rank<=3?'top':''}" href="/badges/${encodeURIComponent(b.set)}/">
      <span class="rank">${b._rank}</span><img src="${esc(b.img)}" alt="" loading="lazy">
      <span><span class="nm">${esc(b.name)}</span><span class="bar"><i style="width:${Math.max(0.6, b.users/max*100).toFixed(2)}%"></i></span></span>
      <span class="num">${num(b.users)}<small>${(b.users/total*100).toFixed(b.users/total>=.01?1:2)}%</small></span></a>`).join('')
    : `<div class="empty">No badges match.</div>`;
  $('#pMore').innerHTML = list.length > pShown ? `<button class="btn ghost" id="btnPMore">Show ${Math.min(100, list.length - pShown)} more</button>` : '';
}

/* ---------- Twitch API helpers (used by the channel badge drawer) ---------- */
const prettify = s => s.replace(/[-_]/g,' ').replace(/\b\w/g,c=>c.toUpperCase());

/* ---------- drawer ---------- */
function open(html){ $('#drawerBody').innerHTML=html; $('#drawer').classList.add('open'); $('#scrim').classList.add('show'); $('#drawer').setAttribute('aria-hidden','false'); $('#closeDrawer').focus(); }
function closeDrawer(){ $('#drawer').classList.remove('open'); $('#scrim').classList.remove('show'); $('#drawer').setAttribute('aria-hidden','true'); }
function evChannels(ev){
  const list = Array.isArray(ev.channels) ? ev.channels : [];
  const one = ev.channel || (/channel:\s*(\S+)/i.exec(ev.category || "") || [])[1];
  return [...new Set([...(one ? [one] : []), ...list].map(x => String(x).trim().replace(/^@/, "")).filter(x => x && !/^(any|unknown)$/i.test(x)))];
}
function channelsHtml(ev, cat){
  const ch = evChannels(ev), hasCat = cat && !/any|unknown|twitch|eligible/i.test(cat);
  if(!ch.length && evCats(ev).length) return "Any channel in these categories with Drops enabled.";
  const drops = hasCat ? `${catUrl(cat)}?filter=drops` : "";
  if(ch.length){
    const chips = ch.slice(0, 150).map(c => `<a class="chan" href="https://twitch.tv/${esc(c)}" target="_blank" rel="noopener">${esc(c)}</a>`).join("")
                + (ch.length > 150 ? `<span class="chan more">+${ch.length - 150} more</span>` : "");
    const note = ev.channels_partial ? `<div class="chan-note">${esc(ev.channels_note || "These are some of the participating channels.")}${drops ? ` <a href="${drops}" target="_blank" rel="noopener">See every live participating channel on Twitch ↗</a>` : ""}</div>` : "";
    return `<div class="chans">${chips}</div>${note}`;
  }
  return hasCat ? `Any channel in the category with Drops enabled. <a href="${drops}" target="_blank" rel="noopener">See live channels ↗</a>` : "Any";
}
const catUrl = c => `https://www.twitch.tv/directory/category/${encodeURIComponent(c.toLowerCase().replace(/[:'’]/g,'').replace(/\s+/g,'-'))}`;
/* ---------- "Watch now": live streams for a running event (live.json, written by the bot every 15 min) ---------- */
let LIVE = null, liveLoading = false;
function loadLive(){
  if(LIVE || liveLoading) return; liveLoading = true;
  fetch('/live.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).then(j => { LIVE = j || {events: {}}; })
    .catch(() => { LIVE = {events: {}}; }).finally(() => { liveLoading = false; if(typeof route === "function") route(); renderBottomNav(); });
}
function watchNowHtml(ev){
  if(!ev || status(ev) !== "live") return "";
  if(!LIVE){ loadLive(); return ""; }
  const d = (LIVE.events || {})[ev.id]; if(!d || !d.streams || !d.streams.length) return "";
  const age = LIVE.updated ? Math.max(0, Math.round((Date.now() - Date.parse(LIVE.updated)) / 60000)) : null;
  const watchBadge = ev.badges.some(b => b.cost === "free"), listed = evChannels(ev).length > 0;
  const rows = d.streams.map(s => `<a class="wn-row${s.ours ? " ours" : ""}" href="https://www.twitch.tv/${esc(s.login)}" target="_blank" rel="noopener">
      <span class="wn-dot"></span><span class="wn-t"><b>${esc(s.name || s.login)}</b>${s.ours ? '<span class="pill paid">Our stream</span>' : ""}<small>${esc(s.title || "")}</small></span>
      <span class="wn-v"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>${num(s.viewers || 0)}</span></a>`).join("");
  return `<div class="card2 wn"><div class="wn-head"><h3><span class="st live"></span>Watch now</h3><span class="wn-sub">${listed ? "Live participating channels" : `Live in ${esc(d.category || ev.category)}`}${age !== null ? ` · updated ${age < 1 ? "just now" : age + " min ago"}` : ""}</span></div>
    <div class="wn-list">${rows}</div>${watchBadge && !listed ? '<p class="wn-note">Watch badges only count on streams that have Drops enabled. Look for the Drops tag on the stream.</p>' : ""}</div>`;
}
function openEvent(id){
  const ev=allEvents().find(e=>e.id===id); if(!ev) return; const st=status(ev);
  const sp = ev.time_tba || ev.end_tba ? " (speculated time)" : "", sps = ev.time_tba ? " (speculated time)" : "";   // end / start
  const cd = st==="live"?`<div class="cd" data-cd="${ev.end}" data-cdp="${cdp(ev)}">${cdp(ev)}${countdown(ev.end)}<small>until it ends${sp}</small></div>`:st==="soon"?`<div class="cd" data-cd="${ev.start}" data-cdp="${cdp(ev)}">${cdp(ev)}${countdown(ev.start)}<small>until it starts${sps}</small></div>`:"";
  const bset = b => (globalBadges.find(x=>x.imgId===b.img)||{}).set || "", go = b => bset(b) ? ` class="go" data-badge="${esc(bset(b))}" data-type="global" role="link" tabindex="0" title="Open badge"` : '';
  open(`<div class="hero-img">${ev.badges.map(b=>`<span${go(b)}>${tile({...b,img:cdn(b.img)})}</span>`).join('')}</div><h3>${esc(ev.name)}</h3><div class="sub">${esc(ev.category)}</div>${cd}
    <dl class="kv"><dt>Status</dt><dd>${{live:"Active now",soon:"Upcoming",ended:"Ended",tba:"Date not announced"}[st]}${st!=="ended"?specTag(ev):''}</dd><dt>Starts</dt><dd>${fmtWhen(ev.start, ev.time_tba)}</dd><dt>Ends</dt><dd>${fmtWhen(ev.end, ev.time_tba || ev.end_tba)}</dd></dl>
    ${ev.note?noteHtml(ev.note, 'hint'):''}
    <div class="badgelist">${ev.badges.map(b=>`<div${go(b)}>${tile({...b,img:cdn(b.img)})}<span><b>${esc(b.name)}</b><span>${esc(b.how)}</span></span><span class="pill ${b.cost}" style="margin-left:auto;flex:none">${{free:"Free",paid:"Paid",na:"TBA"}[b.cost]}</span>${bset(b)?'<span class="chev" aria-hidden="true">›</span>':''}</div>`).join('')}</div>
    ${watchNowHtml(ev)}
    <div class="actions">${remindHtml(ev)}${!/any|unknown|twitch|eligible/i.test(ev.category)?`<a class="btn" target="_blank" rel="noopener" href="${catUrl(ev.category)}">Open category on Twitch</a>`:''}<button class="btn ghost" data-copy="${esc(ev.name)} — ${esc(ev.badges.map(b=>b.name+': '+b.how).join(' | '))} (${fmt(ev.start)} – ${fmt(ev.end)})">Copy summary</button>${calendarMenu(ev)}</div>`);
}
function openBadge(set,type){
  const b=(type==='global'?globalBadges:lookupBadges).find(x=>x.set===set); if(!b) return;
  const ev = EV_BY_IMG[b.imgId]; const st = ev?status(ev.ev):null;
  const how = b.how || (ev ? ev.b.how : "") || "No public description for this badge.";
  open(`<div class="hero-img">${tile(b)}</div><h3>${esc(b.name)}</h3><div class="sub">${type==='global'?'Twitch global badge':'Channel badge'}${(type==='global'?isFree(b):b.free)?' · <span class="pill free">Free</span>':''}${st==="live"?' · <span class="pill live">Active now</span>':st==="soon"?' · <span class="pill soon">Upcoming</span>':''}</div>
    ${ev&&st==="live"?`<div class="cd" data-cd="${ev.ev.end}" data-cdp="${cdp(ev.ev)}">${cdp(ev.ev)}${countdown(ev.ev.end)}<small>until it ends${ev.ev.time_tba||ev.ev.end_tba?' (speculated time)':''}</small></div>`:''}
    <dl class="kv"><dt>How to get it</dt><dd>${esc(how)}</dd>${ev?`<dt>Event</dt><dd>${esc(ev.ev.name)}<br><span style="color:var(--muted)">${fmtWhen(ev.ev.start, ev.ev.time_tba)} – ${fmtWhen(ev.ev.end, ev.ev.time_tba || ev.ev.end_tba)}</span></dd>`:''}${b.added?`<dt>Added</dt><dd>${fmt(b.added)}</dd>`:''}${b.users?`<dt>Users</dt><dd>${num(b.users)}</dd>`:''}<dt>Versions</dt><dd>${b.versions.length}</dd>${type==='global'?`<dt>Set ID</dt><dd><code>${esc(b.set)}</code></dd>`:''}</dl>
    ${b.versions.length>1?`<div class="versions">${b.versions.map(v=>`<span class="v">${tile({name:v.title||v.id,img:v.img})}<span>${esc(v.title&&v.title!==b.name?v.title.replace(b.name,'').trim()||v.id:v.id)}</span></span>`).join('')}</div>`:''}
    <div class="actions">${ev?`<button class="btn" data-openev="${ev.ev.id}">Open event</button>${calendarMenu(ev.ev)}`:''}<a class="btn ghost" href="${esc(b.img)}" target="_blank" rel="noopener">Open image</a><button class="btn ghost" data-copy="${esc(b.img)}">Copy image URL</button></div>`);
}

/* ---------- badge detail page ---------- */
let bpVersion = 0, bpTheme = "dark";
/* Twitch's badge description ("This badge was earned by watching a ZEvent25 stream") -> objective, category, cost */
function descInfo(d){
  d = (d || "").trim(); const out = {}; if(!d) return out;
  const m = d.match(/in the (.+?) category/i); if(m) out.category = m[1].trim();
  const low = d.toLowerCase();
  if(/subscrib|gift(ed|ing)? (a )?sub/.test(low)) out.cost = "paid"; else if(/watch|view|tun(e|ing) in/.test(low)) out.cost = "free";
  let obj = d.replace(/^this (limited[- ]time )?(chat )?badge (was|is|will be|can be) (earned|awarded|given|granted|unlocked|obtained)( to (people|users|viewers|everyone|twitch users))?( who| by| for| to| when)?\s*/i, "")
             .replace(/\s*(It|This badge) was (added|created|made) to (promote|celebrate).*$/i, "").trim();
  if(obj && obj !== d){ obj = obj.charAt(0).toUpperCase() + obj.slice(1); if(!/[.!?]$/.test(obj)) obj += "."; out.objective = obj; }
  return out;
}
let bpLastSet = null;
function shareBadge(url, title){                    // phones: the system share sheet; desktop: post on X
  const text = `${title}: how to get this Twitch badge and when it is available`;
  if(navigator.share && window.matchMedia("(hover: none)").matches){ navigator.share({title: `${title} | Badge Database`, text, url}).catch(() => {}); return; }
  const a = document.createElement("a");               // (window.open is taken by the drawer's open() in this file)
  a.href = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}&via=BadgeDatabase`;
  a.target = "_blank"; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove();
}
/* ---------- Remind me: browser notifications through our push server (CONFIG.pushApi, push-server/ folder) ----------
   The browser gets a push address from its own push service; our server stores it with the event id and sends
   a notification when the event starts and before it ends. Which reminders are on is also kept in localStorage. */
const REM_KEY = "badgedb_reminders";
let PUSH_KEY = null, PUSH_STATE = "unknown", remSynced = false;      // PUSH_STATE: unknown | checking | ok | off
const BELL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';
function remList(){ try{ const l = JSON.parse(localStorage.getItem(REM_KEY) || "[]"); return Array.isArray(l) ? l : []; }catch(e){ return []; } }
function remSave(l){ try{ localStorage.setItem(REM_KEY, JSON.stringify(l)); }catch(e){} }
function pushSupported(){ return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.isSecureContext; }
function isIOS(){ return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
function remEligible(ev){
  if(!ev || !CONFIG.pushApi || /^orphan-/.test(ev.id) || !EVENTS.some(e => e.id === ev.id)) return false;
  const st = status(ev);
  if(st === "ended" || (st === "tba" && isStale(ev))) return false;
  return !(ev.end && Date.parse(ev.end) - Date.now() < 3*36e5);          // less than 3 hours left: too late for a reminder
}
function remLabel(id){
  const on = remList().includes(id), ev = EVENTS.find(e => e.id === id), live = ev && status(ev) === "live";
  return { on, text: on ? "Reminder on" : "Remind me",
           title: on ? "Reminder is on. Click to turn it off." : live ? "Get a notification before it ends" : "Get a notification when it starts and before it ends" };
}
function remindHtml(ev, cls = ""){
  if(!remEligible(ev) || !(pushSupported() || isIOS())) return "";
  if(PUSH_STATE === "unknown") setTimeout(pushCheck, 0);
  const l = remLabel(ev.id);
  return `<button class="btn ghost rm-btn ${cls} ${l.on ? "on" : ""}" data-remind="${esc(ev.id)}" title="${esc(l.title)}" aria-pressed="${l.on}" ${PUSH_STATE === "ok" ? "" : "hidden"}>${BELL}<span>${l.text}</span></button>`;
}
function remPaint(){
  $$('[data-remind]').forEach(b => { const l = remLabel(b.dataset.remind);
    b.hidden = PUSH_STATE !== "ok"; b.classList.toggle("on", l.on); b.title = l.title; b.setAttribute("aria-pressed", l.on); b.querySelector("span").textContent = l.text; });
}
function pushCheck(){                                   // one small request, only on pages with a Remind me button
  if(PUSH_STATE !== "unknown" || !CONFIG.pushApi) return;
  let cached = null; try{ cached = sessionStorage.getItem("badgedb_push_key"); }catch(e){}
  const ready = key => { PUSH_KEY = key; PUSH_STATE = "ok"; remPaint(); remSync(); };
  if(cached){ ready(cached); return; }
  PUSH_STATE = "checking";
  fetch(CONFIG.pushApi + "/push/key", {cache: "no-store"}).then(r => r.ok ? r.json() : null).then(j => {
    if(j && j.key){ try{ sessionStorage.setItem("badgedb_push_key", j.key); }catch(e){} ready(j.key); } else PUSH_STATE = "off";
  }).catch(() => { PUSH_STATE = "off"; });
}
async function remApi(path, body){
  const r = await fetch(CONFIG.pushApi + path, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
  const j = await r.json().catch(() => ({}));
  if(!r.ok){ const e = new Error(j.error || "Server error"); e.api = true; throw e; }
  return j;
}
function remSync(){                                     // once per visit: the server's list wins (finished reminders disappear)
  if(remSynced || !remList().length || !pushSupported()) return; remSynced = true;
  navigator.serviceWorker.getRegistration("/").then(reg => reg ? reg.pushManager.getSubscription() : null).then(sub => {
    if(!sub){ remSave([]); remPaint(); return; }
    return remApi("/push/list", {endpoint: sub.endpoint}).then(j => { if(Array.isArray(j.events)){ remSave(j.events); remPaint(); } });
  }).catch(() => {});
}
const b64u8 = s => { s = s.replace(/-/g, "+").replace(/_/g, "/"); s += "=".repeat((4 - s.length % 4) % 4); return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
const sameKey = (a, b) => { const x = new Uint8Array(a); return x.length === b.length && x.every((v, i) => v === b[i]); };
async function remToggle(btn){
  const id = btn.dataset.remind, on = remList().includes(id);
  if(!pushSupported()){ toast("On iPhone and iPad: tap Share, then Add to Home Screen. Open Badge Database from your Home Screen and tap Remind me there.", 7000); return; }
  if(!on && Notification.permission === "denied"){ toast("Notifications are blocked for this site. Allow them in your browser's site settings, then try again.", 5000); return; }
  const perm = on || Notification.permission === "granted" ? null : Notification.requestPermission();   // asked right away (Safari wants it inside the click)
  btn.disabled = true;
  try{
    if(on){
      const reg = await navigator.serviceWorker.getRegistration("/"), sub = reg && await reg.pushManager.getSubscription();
      const j = sub ? await remApi("/push/remind", {sub: sub.toJSON(), event: id, on: false}) : {};
      remSave(Array.isArray(j.events) ? j.events : remList().filter(x => x !== id)); toast("Reminder turned off");
    } else {
      if(perm && await perm !== "granted"){ toast("Notifications were not allowed, so no reminder was set.", 4000); return; }
      const reg = await navigator.serviceWorker.register("/sw.js"); await navigator.serviceWorker.ready;
      const key = b64u8(PUSH_KEY); let sub = await reg.pushManager.getSubscription();
      if(sub && sub.options && sub.options.applicationServerKey && !sameKey(sub.options.applicationServerKey, key)){ await sub.unsubscribe(); sub = null; }
      if(!sub) sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key});
      const j = await remApi("/push/remind", {sub: sub.toJSON(), event: id, on: true});
      remSave(Array.isArray(j.events) ? j.events : remList().concat(id));
      const ev = EVENTS.find(e => e.id === id);
      toast(ev && status(ev) === "live" ? "Reminder on: you get a notification before it ends." : "Reminder on: you get a notification when it starts and before it ends.", 4500);
    }
  }catch(e){ toast(e && e.api && e.message.length < 100 ? e.message : "Could not set the reminder. Please try again later.", 4500); }
  finally{ btn.disabled = false; remPaint(); }
}
document.addEventListener('click', e => { const rm = e.target.closest('[data-remind]'); if(rm){ e.preventDefault(); remToggle(rm); } });

// the picture at the top of the Context card: the category's box art with its name, or the badge on a soft glow
const evCats = ev => Array.isArray(ev && ev.categories) ? ev.categories.filter(Boolean) : [];
function catChip(c){                               // a Twitch category as a link with its box art
  const art = catArt(c, 52, 70);
  return `<a class="cat-link" href="${catUrl(c)}?filter=drops" target="_blank" rel="noopener">${art ? `<img class="cat-ic" src="${esc(art)}" alt="" loading="lazy">` : ''}${esc(c)}</a>`;
}
function catCell(cat, ev){
  const list = evCats(ev);
  if(list.length) return `<div class="cat-list">${list.map(catChip).join('')}</div>`;
  return cat && !/any|unknown|twitch|eligible/i.test(cat) ? catChip(cat) : esc(cat || "—");
}
function ctxArt(cat, img, title){
  const real = cat && !/any|unknown|twitch|special events|questline|eligible/i.test(cat), box = real ? catArt(cat, 288, 384) : "";
  if(box) return `<a class="ctx-art" href="${catUrl(cat)}" target="_blank" rel="noopener"><span class="ctx-bg" style="background-image:url('${esc(box)}')"></span>
      <img class="cover" src="${esc(box)}" alt="${esc(cat)} box art" loading="lazy"><span class="ctx-t"><small>Twitch category</small><b>${esc(cat)}</b><em>Browse live channels ↗</em></span></a>`;
  return `<div class="ctx-art badge"><span class="ctx-bg" style="background-image:url('${esc(img)}')"></span><img class="big" src="${esc(img)}" alt="" loading="lazy">
      <span class="ctx-t"><small>${real ? "Twitch category" : "Event"}</small><b>${esc(real ? cat : title)}</b></span></div>`;
}
function renderBadgePage(set){
  if(set !== bpLastSet){ bpVersion = 0; bpLastSet = set; }
  const box=$('#badgePage'); $('.back').setAttribute('href','/badges/'); $('.back').textContent='← All Twitch Global Badges';
  const b = globalBadges.find(x=>x.set===set) || globalBadges.find(x=>x.imgId===set) || globalBadges.find(x=>x.versions.some(v=>v.img.includes(set)));
  if(!b){ box.innerHTML = `<div class="page-head"><div><h1>Badge not found</h1><p class="lead">This badge is not in the archive (yet).</p></div></div>`; return; }
  if(bpVersion >= b.versions.length) bpVersion = 0;
  const v = b.versions[bpVersion]; const vid = v.img.match(/badges\/v1\/([0-9a-f-]+)\//)?.[1] || b.imgId;
  const ev = EV_BY_IMG[vid] || EV_BY_IMG[b.imgId]; const st = ev ? status(ev.ev) : null;
  const info = descInfo(b.how || (ev && ev.b.desc) || "");
  const cat = ev ? ev.ev.category.split(" · ")[0] : (info.category || "");
  const chan = ev && /channel:\s*(\S+)/i.exec(ev.ev.category)?.[1];
  const twitchDesc = (b.how && b.how.toLowerCase()!==b.name.toLowerCase() ? b.how : "") || (ev && ev.b.desc) || "";
  const desc = twitchDesc || (ev ? `This badge is earned during the ${ev.ev.name} event: ${ev.b.how}` : "Twitch does not provide a description for this badge.");
  const rm = REMOVED[b.set];
  const context = rm ? rm.why : ev ? (ev.ev.about || ev.ev.note || `This badge was added to promote ${ev.ev.name}${evCats(ev.ev).length ? ` in ${evCats(ev.ev).length} eligible categories` : cat && !/any|unknown|twitch|eligible/i.test(cat) ? ` in the ${cat} category` : ""} on Twitch.`) : "";
  const sp = ev && (ev.ev.time_tba || ev.ev.end_tba) ? " (speculated time)" : "", sps = ev && ev.ev.time_tba ? " (speculated time)" : "", p = ev ? cdp(ev.ev) : "";
  const cd = st==="live" ? `<div class="bp-cd" data-cd="${ev.ev.end}" data-cdp="${p}">${p}${countdown(ev.ev.end)}<small>until it ends${sp}</small></div>` : st==="soon" ? `<div class="bp-cd" data-cd="${ev.ev.start}" data-cdp="${p}">${p}${countdown(ev.ev.start)}<small>until it starts${sps}</small></div>` : "";
  const bg = bpTheme==="dark" ? "#18181b" : "#f7f7f8";
  const others = ev ? (EVS_BY_IMG[ev.b.img] || []).filter(o => o.ev !== ev.ev) : [];   // the badge's other windows
  const isNew = others.length && (st === "live" || st === "soon") && others.every(o => status(o.ev) === "ended");
  const winDay = t => new Date(t).toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'});
  const winPill = o => { const s = status(o.ev); return s === "ended" ? `<span class="pill ended">Ended ${esc(winDay(o.ev.end))}</span>`
                         : `<span class="pill ${s === "live" ? "new" : "tba"}">${{live:"Active", soon:"Upcoming", tba:"Date not announced"}[s]}</span>`; };
  const othersCard = others.length ? `<div class="card2 bp-wins"><h3>${others.every(o => status(o.ev) === "ended") ? "Earlier availability" : "Other availability"}</h3>
        ${others.map(o => `<div class="bp-win"><div class="bp-win-top">${winPill(o)}<b>${esc(o.ev.name)}</b></div>
          <dl class="kv2"><dt>Objective</dt><dd>${esc(o.b.how || "—")}</dd><dt>Channels</dt><dd>${channelsHtml(o.ev, (o.ev.category||"").split(" · ")[0])}</dd>
            <dt>Started</dt><dd>${o.ev.start ? fmtWhen(o.ev.start, o.ev.time_tba) : "—"}</dd><dt>${status(o.ev) === "ended" ? "Ended" : "Ends"}</dt><dd>${o.ev.end ? fmtWhen(o.ev.end, o.ev.time_tba || o.ev.end_tba) : "—"}</dd></dl>
          <button class="btn ghost" data-ev="${esc(o.ev.id)}">Open event</button></div>`).join('')}
      </div>` : "";
  box.innerHTML = `
    <div class="page-head"><div><h1>${esc(v.title||b.name)}${rm?' <span class="pill removed">Removed</span>':''}</h1><p class="lead">Everything you need to know about this Twitch global badge.</p></div>
      <div class="bp-side">${ev ? remindHtml(ev.ev, "bp-share") : ""}${ev ? calendarMenu(ev.ev) : ""}<button class="btn ghost bp-share" data-share="${esc(location.origin+'/badges/'+encodeURIComponent(b.set)+'/')}" data-share-title="${esc(v.title||b.name)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>Share</button>${isFree(b)?'<span class="pill free">Free</span> ':''}${st==="live"?'<span class="pill live">Active</span>':st==="soon"?'<span class="pill soon">Upcoming</span>':st==="ended"?'<span class="pill na">Ended</span>':''}</div></div>
    ${ev ? watchNowHtml(ev.ev) : ""}
    ${previewCard(v.img)}
    <div class="bp-grid">
      <div class="card2"><h3>Images <span class="seg mini" id="bpTheme"><button data-t="dark" class="${bpTheme==='dark'?'on':''}">Dark</button><button data-t="light" class="${bpTheme==='light'?'on':''}">Light</button></span></h3>
        <div class="sizes" style="--bp-bg:${bg}">
          ${[1,2,3].map((s,i)=>`<a href="${esc(v.img.replace(/\/3$/,'/'+s))}" target="_blank" rel="noopener"><span class="box"><img src="${esc(v.img.replace(/\/3$/,'/'+s))}" width="${18*(i===2?4:i+1)}" height="${18*(i===2?4:i+1)}" alt=""></span>${['1x','2x','4x'][i]}</a>`).join('')}
        </div>
        ${b.versions.length>1?`<h3 style="margin-top:18px">Versions</h3><div class="vers">${b.versions.map((x,i)=>`<a href="/badges/${encodeURIComponent(b.set)}/" data-ver="${i}" class="${i===bpVersion?'on':''}"><img src="${esc(x.img)}" alt="">${esc(x.title||('Version '+(i+1)))}</a>`).join('')}</div>`:''}
      </div>
      <div class="card2"><h3>Details</h3>
        <dl class="kv2">
          <dt>Title</dt><dd>${esc(v.title||b.name)}</dd>
          <dt>Description</dt><dd>${esc(desc)}</dd>
          <dt>Set ID</dt><dd><code>${esc(b.set)}</code></dd>
          <dt>Version ID</dt><dd><code>${esc(String(bpVersion+1))}</code>${b.versions.length>1?` of ${b.versions.length}`:''}</dd>
          ${b.added?`<dt>Added</dt><dd>${fmt(b.added)}</dd>`:''}
          ${b.users?`<dt>Users</dt><dd>${num(b.users)}</dd>`:''}
          ${rm?`<dt>Removed</dt><dd>${fmt(rm.date)}</dd>`:''}
          <dt>Cost</dt><dd>${rm?'N/A':ev&&ev.b.cost==='paid'?paidLabel(ev.b.how):ev&&ev.b.cost==='free'?'Free':b.free||(!ev&&info.cost==='free')?'Free':(!ev&&info.cost==='paid')?'Paid (subscription / gift sub)':'—'}</dd>
        </dl>
      </div>
      <div class="card2"><h3>Availability${isNew ? ` <span class="pill new" title="This badge is available again in a new event">New</span>` : ""}</h3>
        ${cd}
        <dl class="kv2">
          <dt>Status</dt><dd>${rm?"Removed from Twitch":st?(st==="tba"&&isStale(ev.ev)?"Ended (dates were never announced)":{live:"Active",soon:"Upcoming",ended:"Ended",tba:"Date not announced"}[st])
                                  :(info.objective||info.category)?"Ended — exact dates weren't recorded":"Not a timed event"}</dd>
          <dt>Objective</dt><dd>${ev&&ev.b.how&&!/^objective not/i.test(ev.b.how)?esc(ev.b.how):esc(info.objective||"—")}</dd>
          <dt>Category</dt><dd>${catCell(cat, ev && ev.ev)}</dd>
          <dt>Channels</dt><dd>${ev?channelsHtml(ev.ev, cat):"Any"}</dd>
          <dt>Started</dt><dd>${ev&&ev.ev.start?fmtWhen(ev.ev.start, ev.ev.time_tba):(info.objective||info.category)&&!ev?"Not recorded":"—"}</dd>
          <dt>Ends</dt><dd>${ev&&ev.ev.end?fmtWhen(ev.ev.end, ev.ev.time_tba || ev.ev.end_tba):(info.objective||info.category)&&!ev?"Not recorded":"—"}</dd>
        </dl>
        ${ev?`<div class="actions" style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-ev="${ev.ev.id}">Open event</button>${calendarMenu(ev.ev)}</div>`:''}
      </div>
      ${othersCard}
      <div class="card2"><h3>Context</h3>${ctxArt(cat, v.img, ev ? ev.ev.name : b.name)}${rm||!context?`<p class="ctx">${context?esc(context):"No additional context yet. Follow twitch.tv/badge_db for updates."}${rm?` <a href="/badges/${esc(rm.see)}/">See the ${esc(rm.seeName)}</a>`:''}</p>`:noteHtml(context, 'ctx')}${ev&&ev.ev.note_img?`<a class="ctx-fig" href="${esc(ev.ev.note_img)}" target="_blank" rel="noopener"><img src="${esc(ev.ev.note_img)}" alt="${esc(ev.ev.name)} rewards" loading="lazy"></a>`:''}
        <h3 style="margin-top:18px">History</h3><dl class="kv2"><dt>Added</dt><dd>${b.added?fmt(b.added):"Before tracking started"}</dd>${rm?`<dt>Removed</dt><dd>${fmt(rm.date)}</dd>`:''}</dl>
        <div class="actions" style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap"><a class="btn ghost" href="${esc(v.img)}" target="_blank" rel="noopener">Open image</a><button class="btn ghost" data-copy="${esc(v.img)}">Copy image URL</button><button class="btn ghost" data-copy="${esc(location.origin+'/badges/'+encodeURIComponent(b.set)+'/')}">Copy page link</button><a class="report-link" href="/contact/?topic=fix&badge=${encodeURIComponent(b.name)}&link=${encodeURIComponent(location.origin+'/badges/'+encodeURIComponent(b.set)+'/')}" style="align-self:center;margin-left:auto">Report a mistake</a></div>
      </div>
    </div>`;
}
document.addEventListener('click', e => {
  const t=e.target.closest('#bpTheme button'); if(t){ bpTheme=t.dataset.t; route(); e.preventDefault(); return; }
  const sh=e.target.closest('[data-share]'); if(sh){ shareBadge(sh.dataset.share, sh.dataset.shareTitle); return; }
  const icsB = e.target.closest('[data-ics]'); if(icsB){ const ev = EVENTS.find(x => x.id === icsB.dataset.ics); if(ev) downloadIcs(ev); icsB.closest('details')?.removeAttribute('open'); return; }
  if(e.target.closest('[data-twlogin]')){ twLogin(); return; }
  if(e.target.closest('[data-twlogout]')){ twLogout(); return; }
  const vv=e.target.closest('[data-ver]'); if(vv){ e.preventDefault(); bpVersion=+vv.dataset.ver; route(); }
});

function renderChannelBadgePage(imgId){
  const box=$('#badgePage'); const b = channelBadges.find(x=>x.imgId===imgId);
  $('.back').setAttribute('href','/channel/'); $('.back').textContent='← All Twitch Channel Badges';
  if(!b){ box.innerHTML = `<div class="page-head"><div><h1>Badge not found</h1><p class="lead">This channel badge is not in the archive.</p></div></div>`; return; }
  const bg = bpTheme==="dark" ? "#18181b" : "#f7f7f8";
  const siblings = channelBadges.filter(x=>x.setId.replace(/-(sub|mw|ranking)$/,'')===b.setId.replace(/-(sub|mw|ranking)$/,'') && x.imgId!==b.imgId);
  const how = {sub:"Subscribe (or gift a sub) to the channel while the campaign is running.", watch:"Watch the channel for the required time while the campaign is running.", ranking:"Be one of the top supporters of the campaign.", other:"See the channel for details."}[b.type];
  box.innerHTML = `
    <div class="page-head"><div><h1>${esc(b.name)}</h1><p class="lead">Channel badge from <a href="https://twitch.tv/${esc(b.login)}" target="_blank" rel="noopener" style="color:var(--purple-2);font-weight:700">${esc(b.display||b.login)}</a></p></div><div><span class="pill ${b.type}">${CTYPE[b.type]||b.type}</span></div></div>
    ${previewCard(b.img)}
    <div class="bp-grid">
      <div class="card2"><h3>Images <span class="seg mini" id="bpTheme"><button data-t="dark" class="${bpTheme==='dark'?'on':''}">Dark</button><button data-t="light" class="${bpTheme==='light'?'on':''}">Light</button></span></h3>
        <div class="sizes" style="--bp-bg:${bg}">${[1,2,3].map((s,i)=>`<a href="${esc(b.img.replace(/\/3$/,'/'+s))}" target="_blank" rel="noopener"><span class="box"><img src="${esc(b.img.replace(/\/3$/,'/'+s))}" width="${18*(i===2?4:i+1)}" height="${18*(i===2?4:i+1)}" alt=""></span>${['1x','2x','4x'][i]}</a>`).join('')}</div>
        ${siblings.length?`<h3 style="margin-top:18px">Same campaign</h3><div class="vers">${siblings.map(x=>`<a href="/channel/${esc(x.imgId)}/"><img src="${esc(x.img)}" alt="">${esc(x.name)}</a>`).join('')}</div>`:''}
      </div>
      <div class="card2"><h3>Details</h3>
        <dl class="kv2">
          <dt>Title</dt><dd>${esc(b.name)}</dd>
          <dt>Channel</dt><dd><a href="https://twitch.tv/${esc(b.login)}" target="_blank" rel="noopener">${esc(b.display||b.login)}</a></dd>
          <dt>Type</dt><dd>${CTYPE[b.type]||b.type}</dd>
          <dt>How to get it</dt><dd>${how}</dd>
          <dt>Set ID</dt><dd><code>${esc(b.setId)}</code></dd>
          <dt>First seen</dt><dd>${fmt(b.added)}</dd>
        </dl>
        <div class="actions" style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="https://twitch.tv/${esc(b.login)}" target="_blank" rel="noopener">Open channel</a><a class="btn ghost" href="${esc(b.img)}" target="_blank" rel="noopener">Open image</a><button class="btn ghost" data-copy="${esc(b.img)}">Copy image URL</button></div>
      </div>
    </div>`;
}

/* ---------- admin: edit events.json through the GitHub API ---------- */
const ADM = { token:"", sha:"", events:[], dirty:false, filter:"needs", status:"" };
try{ ADM.token = localStorage.getItem("badgedb_gh_token") || ""; }catch(_){}
const b64encode = str => { const bytes = new TextEncoder().encode(str); let bin=""; for(let i=0;i<bytes.length;i+=0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i,i+0x8000)); return btoa(bin); };
const b64decode = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g,"")), c=>c.charCodeAt(0)));
async function gh(path, opts={}){
  const r = await fetch(`https://api.github.com/repos/${CONFIG.repo}/${path}`, { ...opts, headers:{ "Accept":"application/vnd.github+json", "Authorization":`Bearer ${ADM.token}`, ...(opts.headers||{}) } });
  if(!r.ok){ const t = await r.text(); const e = new Error(`GitHub ${r.status}`); e.status=r.status; e.body=t; throw e; }
  return r.json();
}
const toLocalInput = iso => { if(!iso) return ""; const d=new Date(iso); if(isNaN(d)) return ""; return new Date(d - d.getTimezoneOffset()*60000).toISOString().slice(0,16); };
const fromLocalInput = v => v ? new Date(v).toISOString().replace(/\.\d{3}Z$/,"Z") : "";
function admSetStatus(msg, cls=""){ ADM.status = msg; const el=$('#admStatus'); if(el){ el.textContent=msg; el.className='adm-status '+cls; } }
function admMarkDirty(){ ADM.dirty=true; admSetStatus("Unsaved changes","dirty"); }

async function admLoad(){
  admSetStatus("Loading…");
  try{
    const f = await gh("contents/events.json?ref=main");
    ADM.sha = f.sha; ADM.events = JSON.parse(b64decode(f.content)); ADM.dirty=false;
    admSetStatus(`Loaded ${ADM.events.length} events`, "ok"); renderAdmin();
  }catch(e){
    if(e.status===401||e.status===403||e.status===404){ admSetStatus("Token rejected — check it has Contents: Read and write on this repo.","err"); }
    else admSetStatus("Could not load: "+e.message,"err");
  }
}
async function admSave(){
  admSetStatus("Saving…");
  try{
    const body = { message:"Update events via admin", content:b64encode(JSON.stringify(ADM.events,null,1)), sha:ADM.sha, branch:"main" };
    const r = await gh("contents/events.json", { method:"PUT", body:JSON.stringify(body) });
    ADM.sha = r.content.sha; ADM.dirty=false;
    EVENTS = JSON.parse(JSON.stringify(ADM.events)); indexEvents(); renderEvents(); renderTimeline(); renderHome();
    admSetStatus("Saved — the public site updates in about a minute","ok");
  }catch(e){
    if(e.status===409) admSetStatus("The bot changed events.json meanwhile. Click Reload, then redo your edit.","err");
    else admSetStatus("Save failed: "+e.message,"err");
  }
}
async function admSavePopularity(){
  admSetStatus("Fetching badge popularity from potat.app…");
  const c = await livePopularity(true);
  if(!c){ admShowPopPaste(); return; }
  await admStorePopularity(c);
}
function admShowPopPaste(){
  admSetStatus("potat.app doesn't allow other sites to load its data automatically — paste it instead (see below).","err");
  const body = $('#admBody'); let box = $('#admPopBox');
  if(!box){ box = document.createElement('div'); box.id = 'admPopBox'; box.className = 'card2'; box.style.marginBottom = '16px'; body.prepend(box); }
  box.innerHTML = `<h3>Update badge popularity by hand</h3>
    <ol class="ctx" style="padding-left:20px;margin:8px 0 12px;display:flex;flex-direction:column;gap:4px">
      <li>Open <a href="${POTAT_URL}" target="_blank" rel="noopener" style="color:var(--purple-2);font-weight:700">${POTAT_URL}</a> in a new tab.</li>
      <li>Press <b>Ctrl+A</b>, then <b>Ctrl+C</b> on that page.</li>
      <li>Come back, click into the box below, press <b>Ctrl+V</b>, then <b>Save popularity</b>.</li></ol>
    <textarea id="admPopText" rows="6" style="width:100%;background:var(--bg);border:1px solid var(--line-2);border-radius:9px;color:var(--text);font:12px ui-monospace,monospace;padding:10px" placeholder="Paste the potat.app page here…"></textarea>
    <div style="display:flex;gap:8px;margin-top:10px"><button class="btn" id="admPopSave">Save popularity</button><button class="btn ghost" id="admPopClose">Cancel</button></div>`;
}
async function admStorePopularity(c){
  try{
    let sha, keep = {};
    try{ const f = await gh("contents/popularity.json?ref=main", {cache:"no-store"}); sha = f.sha;
      const old = JSON.parse(b64decode(f.content)); if(old.sdb) keep = {sdb: old.sdb, sdb_updated: old.sdb_updated}; }catch(_){}   // keep the overlay's user counts
    const body = {message:"Update badge popularity via admin", branch:"main",
      content: b64encode(JSON.stringify({updated:c.updated, source:c.source, counts:c.counts, ...keep})), ...(sha?{sha}:{})};
    await gh("contents/popularity.json", {method:"PUT", body:JSON.stringify(body)});
    POP = c; applyPopularity(); renderPopularity(); renderGlobal();
    try{ localStorage.setItem(POP_CACHE, JSON.stringify({...c, t: Date.now()})); }catch(_){}
    $('#admPopBox')?.remove();
    admSetStatus(`Saved popularity for ${Object.keys(c.counts).length} badges — the site updates in a few minutes`,"ok");
  }catch(e){ admSetStatus("Could not save popularity: "+e.message,"err"); }
}
/* "Overlay user counts": asks the bot (sdb-request.json) to load the badge list once and save the user
   counts of the badges added in the last 14 days for the stream overlay, then waits for the bot's answer. */
async function admSdbUsers(){
  const at = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  admSetStatus("Asking the bot to read the overlay user counts…");
  try{
    let sha; try{ sha = (await gh("contents/sdb-request.json?ref=main", {cache:"no-store"})).sha; }catch(_){}
    await gh("contents/sdb-request.json", {method:"PUT", body:JSON.stringify({message:"Overlay user counts via admin", branch:"main",
      content:b64encode(JSON.stringify({at}) + "\n"), ...(sha?{sha}:{})})});
  }catch(e){ admSetStatus("Could not send the request: " + e.message, "err"); return; }
  try{ await gh("actions/workflows/badges.yml/dispatches", {method:"POST", body:JSON.stringify({ref:"main"})}); }catch(_){}   // needs Actions access; otherwise the bot's next run (within 5 min) picks it up
  admSetStatus("Requested. The bot reads the user counts within about 5 minutes, waiting for the result…");
  const t0 = Date.now();
  const poll = async () => {
    try{ const st = JSON.parse(b64decode((await gh("contents/status.json?ref=main", {cache:"no-store"})).content)).sdb_users;
      if(st && st.req === at){ const bad = /crash|could not|HTTP \d/i.test(st.msg);
        admSetStatus(bad ? "User counts: " + st.msg : `Done: ${st.msg}. The stream overlay shows them within 5 minutes.`, bad ? "err" : "ok"); return; } }catch(_){}
    if(Date.now() - t0 < 15 * 60000) setTimeout(poll, 20000);
    else admSetStatus("No answer from the bot yet. Look again later under Actions, Check Twitch badges.", "err");
  };
  setTimeout(poll, 20000);
}
function admNeeds(ev){ if(isStale(ev)) return false; return !ev.start || ev.badges.some(b=>b.cost==="na" || is_ph(b.how)) || !ev.category || ev.category==="Unknown"; }
const is_ph = h => { h=(h||"").trim().toLowerCase(); return !h || h==="objective not announced yet." || h==="objective not confirmed yet." || h.startsWith("watch in the category (exact time"); };

function renderAdmin(){
  const top=$('#admTop'), body=$('#admBody');
  if(!ADM.token){
    top.innerHTML="";
    body.innerHTML = `<div class="card2 adm-login"><h3>Sign in with a GitHub token</h3>
      <p class="ctx">The editor saves straight into your repository, so it needs a key that can write only this one repo. It is stored in this browser only.</p>
      <ol>
        <li>Open <b>github.com/settings/personal-access-tokens/new</b> (Fine-grained token).</li>
        <li>Token name: <b>BadgeDB admin</b>, Expiration: as long as you like.</li>
        <li>Repository access: <b>Only select repositories</b> → <b>${esc(CONFIG.repo)}</b>.</li>
        <li>Permissions → Repository permissions → <b>Contents: Read and write</b>.</li>
        <li><b>Generate token</b>, copy it and paste it below.</li>
      </ol>
      <div class="adm-row"><label class="search" style="flex:1;min-width:260px"><input id="admTok" type="password" placeholder="github_pat_…" autocomplete="off"></label><button class="btn" id="admLogin">Sign in</button></div>
      <p class="adm-status" id="admStatus">${esc(ADM.status)}</p></div>`;
    return;
  }
  top.innerHTML = `<span class="adm-status" id="admStatus">${esc(ADM.status)}</span>
    <button class="btn ghost" id="admReload">Reload</button><button class="btn ghost" id="admNew">+ New event</button><button class="btn ghost" id="admPop" title="Fetch badge user counts from potat.app in this browser and save them to the site">Update popularity</button><button class="btn ghost" id="admSdb" title="Read the user counts of the badges added in the last 14 days, for the stream overlay">Overlay user counts</button><button class="btn" id="admSave">Save changes</button>
    <button class="btn ghost" id="admLogout" title="Forget token on this device">Sign out</button>`;
  if(!ADM.events.length){ body.innerHTML = `<div class="empty">Loading events…</div>`; return; }
  const list = ADM.events.map((ev,i)=>({ev,i})).filter(({ev})=> ADM.filter==="all" ? true : ADM.filter==="needs" ? admNeeds(ev) : ["live","soon"].includes(status(ev)));
  const covered = new Set(ADM.events.flatMap(e=>e.badges.map(b=>b.img)));
  const spare = globalBadges.filter(b=>!covered.has(b.imgId)).sort((a,b)=>(b.added||'').localeCompare(a.added||'') || a.name.localeCompare(b.name));
  const counts = { needs: ADM.events.filter(admNeeds).length, active: ADM.events.filter(e=>["live","soon"].includes(status(e))).length, all: ADM.events.length };
  body.innerHTML = `
    <div class="seg adm-tabs" id="admFilter">
      <button data-f="needs" class="${ADM.filter==='needs'?'on':''}">Needs info (${counts.needs})</button>
      <button data-f="active" class="${ADM.filter==='active'?'on':''}">Active &amp; upcoming (${counts.active})</button>
      <button data-f="all" class="${ADM.filter==='all'?'on':''}">All (${counts.all})</button>
    </div>
    ${list.length ? list.map(({ev,i})=>admEventCard(ev,i,spare)).join('') : `<div class="empty">Nothing here — every event has its info filled in.</div>`}`;
}
function admEventCard(ev,i,spare){
  const st = status(ev), needs = admNeeds(ev);
  const pill = st==="live"?'<span class="pill live">Active</span>':st==="soon"?'<span class="pill soon">Upcoming</span>':st==="ended"?'<span class="pill na">Ended</span>':'<span class="pill na">No dates</span>';
  const utc = iso => iso ? new Date(iso).toUTCString().replace(" GMT"," UTC").slice(5,22)+" UTC" : "";
  return `<details class="adm-ev ${needs?'needs':''}" data-i="${i}" ${needs && ADM.filter==='needs'?'open':''}>
    <summary><span class="imgs">${ev.badges.slice(0,4).map(b=>`<img src="${esc(cdn(b.img))}" alt="">`).join('')}</span>
      <span><b>${esc(ev.name)}</b><small>${esc(ev.category||'Unknown category')} · ${ev.badges.length} badge${ev.badges.length>1?'s':''}${ev.start?` · ${fmt(ev.start)} – ${fmt(ev.end)}`:''}</small></span>${pill}</summary>
    <div class="adm-form">
      <label>Event name<input data-k="name" value="${esc(ev.name)}"></label>
      <label>Twitch category<input data-k="category" value="${esc(ev.category||'')}" placeholder="e.g. Minecraft"></label>
      <label>Starts <span class="hint">your local time${ev.start?` · ${utc(ev.start)}`:''}${ev.dates_src==='twitch'?' · auto from Twitch':ev.dates_src==='manual'?' · set by you':''}</span><input type="datetime-local" data-k="start" value="${toLocalInput(ev.start)}"></label>
      <label>Ends <span class="hint">your local time${ev.end?` · ${utc(ev.end)}`:''}</span><input type="datetime-local" data-k="end" value="${toLocalInput(ev.end)}"></label>
      <label>Channels <span class="hint">optional — comma separated; leave empty if any channel in the category counts</span><input data-k="channels" value="${esc(evChannels(ev).join(', '))}" placeholder="e.g. ironmouse, caedrel"></label>
      <label class="chk"><input type="checkbox" data-k="channels_partial" ${ev.channels_partial?'checked':''}> The list is only part of the participating channels</label>
      <label>Note <span class="hint">optional, shown as a highlighted hint</span><input data-k="note" value="${esc(ev.note||'')}"></label>
      <div class="adm-badges">${ev.badges.map((b,j)=>`
        <div class="adm-b" data-j="${j}"><img src="${esc(cdn(b.img))}" alt="">
          <span class="nm">${esc(b.name)}</span>
          <input data-bk="how" value="${esc(b.how||'')}" placeholder="How to get it, e.g. Watch 60 minutes in the category.">
          <select data-bk="cost"><option value="free" ${b.cost==='free'?'selected':''}>Free</option><option value="paid" ${b.cost==='paid'?'selected':''}>Sub / paid</option><option value="na" ${(!b.cost||b.cost==='na')?'selected':''}>Unknown</option></select>
          <button data-rmb="${j}" title="Remove badge from this event">×</button>
          ${b.desc?`<span class="ds">Twitch: ${esc(b.desc)}</span>`:''}
        </div>`).join('')}</div>
      <div class="adm-row">
        ${spare.length?`<select data-addb><option value="">+ Add a badge to this event (newest first)…</option>${spare.map(s=>`<option value="${esc(s.imgId)}">${esc(s.name)}${s.added?` (${fmt(s.added)})`:''}</option>`).join('')}</select>`:''}
        <span style="flex:1"></span><button class="btn ghost" data-del="${i}">Delete event</button>
      </div>
    </div></details>`;
}
function admFromBadge(img){ const g = globalBadges.find(b=>b.imgId===img); return g ? { name:g.name, img:g.imgId, how:g.how||"Objective not announced yet.", cost:g.free?"free":"na" } : null; }

document.addEventListener('input', e=>{
  const card = e.target.closest('.adm-ev'); if(!card) return;
  const ev = ADM.events[+card.dataset.i];
  if(e.target.dataset.k){ const k=e.target.dataset.k, v=e.target.value.trim();
    if(k==="channels"){ const l=e.target.value.split(/[\s,;]+/).map(x=>x.replace(/^@/,'')).filter(Boolean); delete ev.channel; if(l.length) ev.channels=l; else delete ev.channels; admMarkDirty(); return; }
    if(k==="channels_partial") return;
    if(k==="start"||k==="end"){ ev[k]=fromLocalInput(e.target.value); ev.dates_src="manual"; }
    else if(v || k==="name" || k==="category") ev[k]=e.target.value; else delete ev[k];
    if(k==="name") ev.name_src="manual";
    admMarkDirty(); }
  if(e.target.dataset.bk){ const j=+e.target.closest('.adm-b').dataset.j; ev.badges[j][e.target.dataset.bk]=e.target.value; if(e.target.dataset.bk==="how") ev.badges[j].how_src="manual"; admMarkDirty(); }
});
document.addEventListener('change', e=>{
  if(e.target.matches('[data-k="channels_partial"]')){ const card=e.target.closest('.adm-ev'); const ev=ADM.events[+card.dataset.i]; if(e.target.checked) ev.channels_partial=true; else delete ev.channels_partial; admMarkDirty(); return; }
  if(e.target.matches('[data-bk="cost"]')){ const card=e.target.closest('.adm-ev'); ADM.events[+card.dataset.i].badges[+e.target.closest('.adm-b').dataset.j].cost=e.target.value; admMarkDirty(); }
  if(e.target.matches('[data-addb]') && e.target.value){ const card=e.target.closest('.adm-ev'); const nb=admFromBadge(e.target.value);
    if(nb){ ADM.events[+card.dataset.i].badges.push(nb); admMarkDirty(); renderAdmin(); document.querySelector(`.adm-ev[data-i="${card.dataset.i}"]`)?.setAttribute('open',''); } }
});
document.addEventListener('click', e=>{
  if(e.target.id==='admLogin'){ const t=$('#admTok').value.trim(); if(!t) return; ADM.token=t; try{localStorage.setItem("badgedb_gh_token",t);}catch(_){} renderAdmin(); admLoad(); return; }
  if(e.target.id==='admLogout'){ ADM.token=""; ADM.events=[]; try{localStorage.removeItem("badgedb_gh_token");}catch(_){} admSetStatus(""); renderAdmin(); return; }
  if(e.target.id==='admReload'){ if(!ADM.dirty || confirm("Discard unsaved changes?")) admLoad(); return; }
  if(e.target.id==='admSave'){ admSave(); return; }
  if(e.target.id==='admPop'){ admSavePopularity(); return; }
  if(e.target.id==='admSdb'){ admSdbUsers(); return; }
  if(e.target.id==='admPopClose'){ $('#admPopBox')?.remove(); return; }
  if(e.target.id==='admPopSave'){
    const raw = $('#admPopText').value, a = raw.search(/[\[{]/), z = Math.max(raw.lastIndexOf('}'), raw.lastIndexOf(']'));
    let j; try{ j = JSON.parse(raw.slice(a, z + 1)); }catch(_){ admSetStatus("That isn't the potat.app data — copy the whole page (Ctrl+A, Ctrl+C) and paste again.","err"); return; }
    const counts = parsePotat(j);
    if(Object.keys(counts).length < 10){ admSetStatus(`Only ${Object.keys(counts).length} badges recognised — is this the right page?`,"err"); return; }
    admStorePopularity({updated:new Date().toISOString().slice(0,10), source:"PotatBotat (potat.app)", counts}); return;
  }
  if(e.target.id==='admNew'){ ADM.events.unshift({id:"event-"+Date.now().toString(36),name:"New event",category:"",start:"",end:"",badges:[]}); ADM.filter="all"; admMarkDirty(); renderAdmin(); document.querySelector('.adm-ev[data-i="0"]')?.setAttribute('open',''); return; }
  const f=e.target.closest('#admFilter button'); if(f){ ADM.filter=f.dataset.f; renderAdmin(); return; }
  const rm=e.target.closest('[data-rmb]'); if(rm){ e.preventDefault(); const card=rm.closest('.adm-ev'); ADM.events[+card.dataset.i].badges.splice(+rm.dataset.rmb,1); admMarkDirty(); renderAdmin(); document.querySelector(`.adm-ev[data-i="${card.dataset.i}"]`)?.setAttribute('open',''); return; }
  const del=e.target.closest('[data-del]'); if(del){ if(confirm("Delete this event from the timeline? (The badges stay in the archive.)")){ ADM.events.splice(+del.dataset.del,1); admMarkDirty(); renderAdmin(); } return; }
});
window.addEventListener('beforeunload', e=>{ if(ADM.dirty){ e.preventDefault(); e.returnValue=""; } });

/* ---------- "data updated" line in the footer ---------- */
fetch(`https://api.github.com/repos/${CONFIG.repo}/commits?per_page=1`).then(r=>r.ok?r.json():null).then(c=>{
  if(!c||!c[0]) return; const t=Date.parse(c[0].commit.committer.date); const m=Math.round((Date.now()-t)/60000);
  $('#dataAge').textContent = `Data last updated ${m<1?'just now':m<60?m+' min ago':Math.round(m/60)+' h ago'}.`;
}).catch(()=>{});


/* ---------- wiring ---------- */
document.addEventListener('click', e => {
  const seg=e.target.closest('.seg button'); if(seg){ const id=seg.parentElement.id; seg.parentElement.querySelectorAll('button').forEach(b=>b.classList.toggle('on',b===seg)); const v=seg.dataset.v;
    if(id==='clFilter'){ clFilter=v; renderChangelog(); return; } if(id==='evFilter') evFilter=v; if(id==='gSort') gSort=v; if(id==='gDir') gDir=v; if(id==='gFilter') gFilter=v; if(id==='cFilter') cFilter=v; if(id==='eSort') eSort=v; if(id==='eFilter') eFilter=v; if(id==='pFilter') pFilter=v; if(id==='tFilter'){ tFilter=v; tShown=60; renderCategories(); } eShown=120; pShown=100; renderEmotes(); renderPopularity(); gShown=90; renderEvents(); renderGlobal(); renderChannel(); return; }
  if(e.target.id==='btnMore'){ gShown+=90; renderGlobal(); return; }
  if(e.target.id==='btnCMore'){ cShown+=90; renderChannel(); return; }
  if(e.target.id==='btnEMore'){ eShown+=120; renderEmotes(); return; }
  if(e.target.id==='btnPMore'){ pShown+=100; renderPopularity(); return; }
  if(e.target.id==='btnTMore'){ tShown+=60; renderCategories(); return; }
  const em=e.target.closest('[data-emote]'); if(em){ openEmote(em.dataset.emote); return; }
  const cb=e.target.closest('[data-cbadge]'); if(cb){ navigate('/channel/'+cb.dataset.cbadge+'/'); return; }
  const ev=e.target.closest('[data-ev]'); if(ev){ openEvent(ev.dataset.ev); return; }
  const oe=e.target.closest('[data-openev]'); if(oe){ openEvent(oe.dataset.openev); return; }
  const bd=e.target.closest('[data-badge]'); if(bd && bd.tagName!=='A'){ if(bd.dataset.type==='global') navigate('/badges/'+encodeURIComponent(bd.dataset.badge)+'/'); else openBadge(bd.dataset.badge,bd.dataset.type); return; }
  const cp=e.target.closest('[data-copy]'); if(cp){ navigator.clipboard?.writeText(cp.dataset.copy).then(()=>toast('Copied')); return; }
});
$('#qEv').addEventListener('input',e=>{evQuery=e.target.value.trim().toLowerCase();renderEvents();});
$('#qG').addEventListener('input',e=>{gQuery=e.target.value.trim().toLowerCase();gShown=90;renderGlobal();});
$('#qC').addEventListener('input',e=>{cQuery=e.target.value.trim().toLowerCase();cShown=90;renderChannel();});
$('#qE').addEventListener('input',e=>{eQuery=e.target.value.trim().toLowerCase();eShown=120;renderEmotes();});
$('#qP').addEventListener('input',e=>{pQuery=e.target.value.trim().toLowerCase();pShown=100;renderPopularity();});
$('#qT').addEventListener('input',e=>{tQuery=qsNorm(e.target.value.trim());tShown=60;renderCategories();});
$('#scrim').addEventListener('click',closeDrawer); $('#closeDrawer').addEventListener('click',closeDrawer);
document.addEventListener('keydown',e=>{ if(e.key==='Escape') closeDrawer(); });
document.addEventListener('keydown',e=>{ const g=e.target.closest && e.target.closest('.drawer .go[data-badge]'); if(g && (e.key==='Enter'||e.key===' ')){ e.preventDefault(); g.click(); } });

// Pages built by the bot arrive pre-filled (data-ssr): keep that content until live data is loaded.
if(!document.body.dataset.ssr) renderAll();
route(); setInterval(tick,1000);
renderSideUser(); if(TW_USER) twFetchUser();
const getJSON = u => fetch(u, {cache:'no-cache'}).then(r => r.ok ? r.json() : null);   // no-cache = ask the server, reuse the copy when unchanged (304)
Promise.allSettled([getJSON('/badges.json'), getJSON('/events.json'), getJSON('/popularity.json')]).then(([b, e, pp]) => {
  if(pp.status === 'fulfilled' && pp.value && (pp.value.counts || pp.value.sdb)) POP = pp.value;
  if(b.status === 'fulfilled' && Array.isArray(b.value) && b.value.length) globalBadges = normalize(b.value);
  if(e.status === 'fulfilled' && Array.isArray(e.value) && e.value.length){ EVENTS = e.value; indexEvents(); }
  applyPopularity();
  READY = true; renderAll(); route(); renderCharityPage();
  const evq = new URLSearchParams(location.search).get("event");          // /timeline/?event=<id> opens that event (links in notifications)
  if(evq && allEvents().some(e => e.id === evq)){ history.replaceState(null, "", location.pathname); openEvent(evq); }
  if(remList().length) pushCheck();
  if(pathKey() === "/popularity/") maybeLivePopularity();
});
getJSON('/category-art.json').then(j => { CATART = j || {}; if($('#badgePage') && bpLastSet) renderBadgePage(bpLastSet); }).catch(() => {});
getJSON('/top-categories.json').then(j => { TOPCATS = j || {games: []}; renderTopCats(); renderCategories(); if($('#badgePage') && bpLastSet) renderBadgePage(bpLastSet); }).catch(() => { TOPCATS = {games: []}; renderTopCats(); renderCategories(); });
loadLive();
loadCharity(); setInterval(loadCharity, 60000);
document.addEventListener('visibilitychange', () => { if(!document.hidden) loadCharity(); });
renderCharityAdmin();
getJSON('/emotes.json').then(rows => { if(Array.isArray(rows)) EMOTES = rows; E_READY = true; renderEmotes(); renderStats(); }).catch(() => { E_READY = true; renderEmotes(); });
if(/^\/channel\//.test(pathKey())) loadChannelBadges();

/* ---------- charity fundraiser on the home page: charity.json (the bot reads Twitch every 5 minutes) ---------- */
let CHARITY = null, CH_SHOWN = null;
const chMoney = (m, dec) => m ? new Intl.NumberFormat("en-US", {style: "currency", currency: m.currency || "USD", minimumFractionDigits: dec, maximumFractionDigits: dec}).format(m.value) : "";
function loadCharity(){
  fetch('/charity.json?t=' + Math.floor(Date.now() / 30000), {cache: 'no-store'}).then(r => r.ok ? r.json() : null)
    .then(j => { if(j){ CHARITY = j; renderCharity(); } }).catch(() => {});
}
function chAgo(iso){
  const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  return !iso || isNaN(m) ? "" : m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " days ago";
}
const CH_HEART = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7.5-4.6-10-9.3C.4 8.4 2.3 4.5 6 4.5c2.1 0 3.6 1.2 4.5 2.6l1.5 2 1.5-2c.9-1.4 2.4-2.6 4.5-2.6 3.7 0 5.6 3.9 4 7.2C19.5 16.4 12 21 12 21z"/></svg>';
const CH_TIERS = [["$5", "Giving", "giving", "9c93e189-9078-42a4-8b76-a36fb964faa2"], ["$50", "Giving-er", "givinger", "c7be81e7-dea7-4bb1-ab75-1a12e3fd2c7e"], ["$100", "Giving-est", "givingest", "2707c6a5-51a4-4a9d-a726-8f53c964e76a"]];
function renderCharity(){                          // every .charity[data-ch] box (home page + /charity/)
  const c = CHARITY, ended = !!(c && c.ends && Date.parse(c.ends) <= Date.now()), on = !!(c && c.active && c.current && !ended);
  const done = !!(ended && c && c.current);
  // after a fundraiser ends the result stays on the home page for one day; the /charity/ page keeps it for good
  const fresh = done && Date.now() < Date.parse(c.ends) + 864e5;
  const nav = document.getElementById('navCharity'); if(nav) nav.hidden = !on && !fresh;
  const els = [...document.querySelectorAll('.charity[data-ch]')];
  if(!on){
    const show = els.filter(el => done && (fresh || el.dataset.ch === "page"));
    els.filter(el => !show.includes(el)).forEach(el => el.hidden = true);
    if(show.length) charityDone(show, c);
    renderCharityPage(); return;
  }
  const cur = c.current.value, goal = c.target && c.target.value, pct = goal ? Math.min(100, cur / goal * 100) : 0;
  const name = c.charity_name || "St. Jude Children's Research Hospital";
  const url = "https://www.twitch.tv/charity/" + (c.channel || "badge_db");
  const gb = ([amt, n, set, img]) => `<a class="ch-tier" href="/badges/${set}/" title="Open the ${n} badge"><img src="${cdn(img)}" alt=""><span><b>${amt}</b><small>${n}</small></span></a>`;
  const badges = c.badges_until && Date.now() < new Date(c.badges_until) ? `<div class="ch-tiers"><span class="ch-tl">Donate &amp; earn a badge</span>${CH_TIERS.map(gb).join('')}</div>` : "";
  const site = c.charity_website ? (/^https?:\/\//.test(c.charity_website) ? c.charity_website : "https://www." + c.charity_website.replace(/^www\./, "") + "/") : "https://www.stjude.org/";
  const nm = `<a class="ch-org" href="${esc(site)}" target="_blank" rel="noopener">${esc(name)}</a>`;
  const bumped = CH_SHOWN != null && cur > CH_SHOWN, from = CH_SHOWN == null ? cur : CH_SHOWN;
  els.forEach(el => {
    if(!el.firstChild || el.hidden){
      const page = el.dataset.ch === "page";
      el.innerHTML = `<div class="ch-top"><div class="ch-logo">${c.charity_logo ? `<img src="${esc(c.charity_logo)}" alt="">` : CH_HEART}</div>
        <div class="ch-t"><div class="ch-eb"><i></i>${CONFIG.streamOffUntil && Date.parse(CONFIG.streamOffUntil) > Date.now() ? "Charity fundraiser" : "Live charity stream"}</div><h2>We're raising money for ${nm} on our Twitch stream</h2></div>
        <div class="ch-acts">${page ? "" : `<a class="btn ghost ch-more" href="/charity/">Learn more</a>`}<a class="btn ch-btn" href="${esc(url)}" target="_blank" rel="noopener">${CH_HEART.replace('<svg', '<svg width="16" height="16" style="margin-right:6px;vertical-align:-3px"')}Donate on Twitch ↗</a></div></div>
        <div class="ch-amt"><b class="ch-cur"></b><span class="ch-goal"></span><i class="ch-plus"></i><em class="ch-pct"></em></div>
        <div class="ch-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><div style="width:0"></div></div>
        ${c.ends ? `<div class="ch-end"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>Fundraiser runs until <b>${fmtWhen(c.ends)}</b><span class="ch-left"></span></div>` : ""}
        <div class="ch-foot"><p class="ch-note">Every donation goes straight to ${nm}. Twitch doesn't take a cut.</p>${badges}</div>`;
      el.hidden = false;
    }
    if(bumped){
      const p = el.querySelector('.ch-plus'); p.textContent = "+" + chMoney({value: cur - CH_SHOWN, currency: c.current.currency}, 2);
      p.classList.remove('go'); void p.offsetWidth; p.classList.add('go');
      el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
    }
    const b = el.querySelector('.ch-cur'), t0 = performance.now(), dur = from === cur ? 0 : 1200;
    (function step(t){ const k = dur ? Math.min(1, (t - t0) / dur) : 1, e = 1 - Math.pow(1 - k, 3);
      b.textContent = chMoney({value: from + (cur - from) * e, currency: c.current.currency}, 2); if(k < 1) requestAnimationFrame(step); })(t0);
    el.querySelector('.ch-goal').textContent = goal ? "raised of " + chMoney(c.target, 0) + " goal" : "raised";
    el.querySelector('.ch-pct').textContent = goal ? (pct < 10 ? pct.toFixed(1) : Math.floor(pct)) + "%" : "";
    el.querySelector('.ch-bar div').style.width = pct + "%";
    el.querySelector('.ch-bar').setAttribute('aria-valuenow', Math.round(pct));
    const left = el.querySelector('.ch-left'); if(left && c.ends){ const ms = Date.parse(c.ends) - Date.now(), d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5); left.textContent = ms > 0 ? ` · ${d ? d + (d === 1 ? ' day ' : ' days ') : ''}${h}h left` : ''; }
  });
  CH_SHOWN = cur;
  renderCharityPage();
}
// the fundraiser is over: the box keeps the final total instead of disappearing
function charityDone(els, c){
  const name = c.charity_name || "St. Jude Children's Research Hospital";
  const site = c.charity_website ? (/^https?:\/\//.test(c.charity_website) ? c.charity_website : "https://www." + c.charity_website.replace(/^www\./, "") + "/") : "https://www.stjude.org/";
  const nm = `<a class="ch-org" href="${esc(site)}" target="_blank" rel="noopener">${esc(name)}</a>`;
  els.forEach(el => {
    const page = el.dataset.ch === "page";
    el.innerHTML = `<div class="ch-top"><div class="ch-logo">${c.charity_logo ? `<img src="${esc(c.charity_logo)}" alt="">` : CH_HEART}</div>
      <div class="ch-t"><div class="ch-eb done"><i></i>Fundraiser finished</div><h2>Together we raised money for ${nm}</h2></div>
      ${page ? "" : `<div class="ch-acts"><a class="btn ghost ch-more" href="/charity/">Learn more</a></div>`}</div>
      <div class="ch-amt"><b>${chMoney(c.current, 2)}</b><span>raised in total</span></div>
      ${c.ends ? `<div class="ch-end"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>The fundraiser ended on <b>${fmtWhen(c.ends)}</b></div>` : ""}
      <div class="ch-foot"><p class="ch-note">Thank you to everyone who donated. Every donation went straight to ${nm}, with no cut taken by Twitch.</p></div>`;
    el.hidden = false;
  });
}
// a note may be several lines; lines starting with "- " become a list so long notes stay readable
function noteHtml(text, cls){
  const lines = String(text || "").split("\n").map(l => l.trim()).filter(Boolean);
  let out = "", bullets = [];
  const flush = () => { if(bullets.length){ out += `<ul class="ctx-list">${bullets.join("")}</ul>`; bullets = []; } };
  lines.forEach(l => { if(l.startsWith("- ")) bullets.push(`<li>${esc(l.slice(2))}</li>`); else { flush(); out += `<p class="${cls}">${esc(l)}</p>`; } });
  flush(); return out;
}
function renderCharityPage(){                      // /charity/: the Together For Good badges, straight from events.json
  const box = document.getElementById('chBadges'); if(!box) return;
  const ev = (typeof EVENTS !== "undefined" ? EVENTS : []).find(e => /^together-for-good/.test(e.id));
  if(!ev){ box.innerHTML = `<p class="ctx">The badge details load in a moment.</p>`; return; }
  const over = !!(ev.end && Date.parse(ev.end) <= Date.now());
  const fin = CHARITY && CHARITY.ends && Date.parse(CHARITY.ends) <= Date.now();
  const how = document.getElementById('chpHow'), lead = document.getElementById('chpLead');
  if(how) how.hidden = !!fin;
  if(lead && fin && CHARITY.current) lead.innerHTML = `Our 24/7 stream on <a class="ch-org" href="https://www.twitch.tv/badge_db" target="_blank" rel="noopener">Twitch</a> raised <b>${chMoney(CHARITY.current, 2)}</b> for <a class="ch-org" href="https://www.stjude.org/" target="_blank" rel="noopener">St. Jude Children's Research Hospital</a> during Together For Good 2026. Every dollar went to the hospital through Twitch's own charity tool. Thank you to everyone who gave.`;
  const live = ev.start && Date.parse(ev.start) <= Date.now() && !over;
  const dates = ev.start ? `${fmtWhen(ev.start)}${ev.end ? ` → ${fmtWhen(ev.end, ev.end_tba)}` : ""}` : "Dates not announced";
  box.innerHTML = `<div class="chp-evhead"><span class="pill ${over ? "ended" : live ? "live" : "soon"}">${over ? "Ended" : live ? "Active now" : "Upcoming"}</span><b>${esc(ev.name)}</b><small>${dates}</small></div>
    <div class="chp-badges">${ev.badges.map((b, i) => { const t = CH_TIERS[i] || []; const set = (globalBadges.find(x => x.imgId === b.img) || {}).set || t[2] || "";
      return `<a class="chp-badge" href="${set ? `/badges/${set}/` : "#"}"><img src="${cdn(b.img)}" alt=""><div><b>${esc(b.name)}</b>${t[0] ? `<span class="chp-amt">Donate ${t[0]}+</span>` : ""}<p>${esc(b.how || "")}</p></div></a>`; }).join("")}</div>`;
}
/* ---------- /admin/ -> Charity tracker: makes the token the bot needs (Helix GET /charity/campaigns) ---------- */
function chConnect(){
  const nonce = "charity-" + Math.random().toString(36).slice(2);
  try{ sessionStorage.setItem("badgedb_ch_nonce", nonce); }catch(_){}
  location.href = "https://id.twitch.tv/oauth2/authorize?" + new URLSearchParams({ client_id: TW_CID, redirect_uri: location.origin + "/",
    response_type: "token", scope: "channel:read:charity", state: "/admin/|" + nonce, force_verify: "true" });
}
async function renderCharityAdmin(){
  const box = document.getElementById('admCharity'); if(!box) return;
  let tok = ""; try{ tok = sessionStorage.getItem("badgedb_ch_tok") || ""; }catch(_){}
  let check = "";
  if(tok && TW_CID){
    try{
      const v = await (await fetch("https://id.twitch.tv/oauth2/validate", {headers: {Authorization: "OAuth " + tok}})).json();
      const r = await (await fetch("https://api.twitch.tv/helix/charity/campaigns?broadcaster_id=" + v.user_id, {headers: {"Client-Id": TW_CID, Authorization: "Bearer " + tok}})).json();
      const d = (r.data || [])[0];
      check = v.login !== "badge_db" ? `<p class="adm-status err">This token belongs to <b>${esc(v.login)}</b>. Log in as <b>badge_db</b> and try again.</p>`
        : d ? `<p class="adm-status ok">Works: ${esc(d.charity_name)}, ${chMoney({value: d.current_amount.value / 10 ** d.current_amount.decimal_places, currency: d.current_amount.currency}, 2)} raised. Valid for about ${Math.round((v.expires_in || 0) / 86400)} days.</p>`
        : `<p class="adm-status">Token works, but there is no active charity campaign on badge_db right now.</p>`;
    }catch(_){ check = `<p class="adm-status err">Could not check the token.</p>`; }
  }
  box.innerHTML = `<div class="card2 adm-login" style="margin-top:22px"><h3>Charity tracker</h3>
    <p class="ctx">The home page shows the live total of the charity campaign on twitch.tv/badge_db. The bot reads it every 5 minutes with a token of the <b>badge_db</b> account (read-only, it can only see the charity campaign).</p>
    ${tok ? `<ol><li>Copy the token below.</li><li>GitHub → <b>${esc(CONFIG.repo)}</b> → <b>Settings</b> → <b>Secrets and variables</b> → <b>Actions</b> → <b>New repository secret</b>.</li>
      <li>Name: <b>TWITCH_CHARITY_TOKEN</b>, Secret: paste the token, <b>Add secret</b>.</li></ol>
      <div class="adm-row"><label class="search" style="flex:1;min-width:260px"><input id="chTok" type="password" value="${esc(tok)}" readonly></label><button class="btn" id="chCopy">Copy token</button><button class="btn ghost" id="chForget">Forget</button></div>${check}`
    : `<div class="adm-row"><button class="btn" id="chConnect">Connect badge_db charity</button></div>`}</div>`;
}
document.addEventListener('click', e => {
  if(e.target.id === 'chConnect') chConnect();
  if(e.target.id === 'chCopy'){ const i = document.getElementById('chTok'); navigator.clipboard.writeText(i.value).then(() => { e.target.textContent = "Copied"; }); }
  if(e.target.id === 'chForget'){ try{ sessionStorage.removeItem("badgedb_ch_tok"); }catch(_){} renderCharityAdmin(); }
});
