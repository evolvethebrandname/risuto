/* Risuto: filter popular Tamil film songs and play them. Plain JS, no build step. */
(() => {
const CFG = window.RISUTO_CONFIG || {};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const UNKNOWN = 'Unknown';
const FACETS = [
  {key:'mood', label:'Mood', type:'chips', get:s => [s.mood || UNKNOWN]},
  {key:'year', label:'Year', type:'years', get:s => [String(s.year)]},
  {key:'film', label:'Film', type:'list', get:s => [`${s.movie} (${s.year})`]},
  {key:'composer', label:'Composer', type:'list', get:s => [s.composer || UNKNOWN]},
  {key:'hero', label:'Hero', type:'list', get:s => [s.hero || UNKNOWN]},
  {key:'heroine', label:'Heroine', type:'list', get:s => [s.heroine || UNKNOWN]},
  {key:'singer', label:'Singer', type:'list', get:s => s.singers && s.singers.length ? s.singers : [UNKNOWN]},
];
const state = {songs:[], sel:{}, q:'', sort:'pop', src:'youtube', shown:100, list:[], likedOnly:false, user:null};
FACETS.forEach(f => state.sel[f.key] = new Set());
const listQuery = {};
/* songs the user removed ("Not for me"), kept only in this browser */
const hidden = new Set(JSON.parse(localStorage.getItem('risuto.hidden') || '[]'));
const liked = new Set(JSON.parse(localStorage.getItem('risuto.liked') || '[]'));
const sync = data => window.RisutoAccount && RisutoAccount.save(data);
const saveHidden = () => { localStorage.setItem('risuto.hidden', JSON.stringify([...hidden])); sync({hidden: [...hidden]}); };
const saveLiked = () => { localStorage.setItem('risuto.liked', JSON.stringify([...liked])); sync({liked: [...liked]}); };

/* ---------- theme ---------- */
const themeSel = $('#theme');
const savedTheme = localStorage.getItem('risuto.theme') || 'midnight';
document.documentElement.dataset.theme = savedTheme; themeSel.value = savedTheme;
function applyTheme(t) { if (![...themeSel.options].some(o => o.value === t)) return; document.documentElement.dataset.theme = t; themeSel.value = t; localStorage.setItem('risuto.theme', t); }
themeSel.onchange = () => { applyTheme(themeSel.value); sync({theme: themeSel.value}); };

/* ---------- data ---------- */
async function load() {
  const years = CFG.years || [];
  const parts = await Promise.all(years.map(y => fetch(`data/songs-${y}.json`).then(r => r.ok ? r.json() : []).catch(() => [])));
  state.songs = parts.flat();
  state.songs.forEach(s => s._q = [s.title, s.movie, s.composer, s.hero, s.heroine, ...(s.singers||[])].join(' ').toLowerCase());
  readHash();
  render();
}

/* ---------- filtering ---------- */
function matches(s, skip) {
  if (hidden.has(s.id)) return false;
  if (state.likedOnly && !liked.has(s.id)) return false;
  for (const f of FACETS) {
    if (f.key === skip) continue;
    const sel = state.sel[f.key];
    if (sel.size && !f.get(s).some(v => sel.has(v))) return false;
  }
  if (state.q) { for (const w of state.q.split(/\s+/)) if (!s._q.includes(w)) return false; }
  return true;
}
function filtered() {
  const out = state.songs.filter(s => matches(s));
  const by = {
    pop:(a,b) => (b.views||0) - (a.views||0),
    new:(a,b) => b.year - a.year || (b.month||0) - (a.month||0),
    old:(a,b) => a.year - b.year || (a.month||0) - (b.month||0),
    az:(a,b) => a.title.localeCompare(b.title)
  }[state.sort];
  return out.sort(by);
}
function counts(f) {
  const m = new Map();
  for (const s of state.songs) if (matches(s, f.key)) for (const v of f.get(s)) m.set(v, (m.get(v)||0) + 1);
  return m;
}

/* ---------- render ---------- */
const initials = n => n === UNKNOWN ? '?' : n.replace(/[^A-Za-z ]/g,' ').trim().split(/\s+/).filter(w => w.length > 1 || true).slice(-2).map(w => w[0]).join('').toUpperCase();
function renderFacets() {
  const box = $('#facets'); const keepFocus = document.activeElement && document.activeElement.dataset.list;
  const mine = `<section class="facet"><h3>Your music</h3><div class="chips"><button class="chip like-chip" id="likedOnly" aria-pressed="${state.likedOnly}"><svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>Liked songs<span class="n">${[...liked].filter(id => !hidden.has(id)).length}</span></button></div>${state.user ? '' : '<p class="hint">Sign in to keep your likes on every device.</p>'}</section>`;
  box.innerHTML = mine + FACETS.map(f => {
    const c = counts(f), sel = state.sel[f.key];
    let items = [...c.entries()];
    sel.forEach(v => { if (!c.has(v)) items.push([v, 0]); });
    const head = `<h3>${f.label}${sel.size ? `<button class="link" data-clear="${f.key}">Clear</button>` : ''}</h3>`;
    if (f.type === 'years') {
      const ys = (CFG.years || []).map(String);
      return `<section class="facet">${head}<div class="years">${ys.map(y => `<button class="chip" data-f="year" data-v="${y}" aria-pressed="${sel.has(y)}" ${!c.get(y) && !sel.has(y) ? 'disabled style="opacity:.4"' : ''}>${y}</button>`).join('')}</div></section>`;
    }
    items.sort((a,b) => (a[0]===UNKNOWN) - (b[0]===UNKNOWN) || b[1] - a[1] || a[0].localeCompare(b[0]));
    if (f.type === 'chips') {
      return `<section class="facet">${head}<div class="chips">${items.map(([v,n]) => `<button class="chip ${v===UNKNOWN?'unknown':''}" data-f="${f.key}" data-v="${esc(v)}" aria-pressed="${sel.has(v)}">${esc(v===UNKNOWN?'Untagged':v)}<span class="n">${n}</span></button>`).join('')}</div></section>`;
    }
    const q = (listQuery[f.key] || '').toLowerCase();
    const vis = items.filter(([v]) => sel.has(v) || !q || v.toLowerCase().includes(q));
    vis.sort((a,b) => sel.has(b[0]) - sel.has(a[0]));
    return `<section class="facet">${head}<input class="list-search" data-list="${f.key}" placeholder="Find a ${f.label.toLowerCase()}" value="${esc(listQuery[f.key]||'')}">
      <div class="opts">${vis.slice(0, 60).map(([v,n]) => `<button class="opt ${v===UNKNOWN?'unknown':''}" data-f="${f.key}" data-v="${esc(v)}" aria-pressed="${sel.has(v)}"><span class="av">${esc(initials(v))}</span><span>${esc(v===UNKNOWN ? UNKNOWN + ' ' + f.label.toLowerCase() : v)}</span><span class="n">${n}</span></button>`).join('') || '<span class="s" style="padding:6px 8px">No matches</span>'}</div></section>`;
  }).join('');
  if (keepFocus) { const el = box.querySelector(`[data-list="${keepFocus}"]`); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }
}
const fmtViews = v => !v ? '' : v >= 1e9 ? (v/1e9).toFixed(1)+'B' : v >= 1e6 ? (v/1e6).toFixed(v >= 1e7 ? 0 : 1)+'M' : Math.round(v/1e3)+'K';
function title() {
  const parts = [];
  const take = k => [...state.sel[k]];
  const film = take('film'), comp = take('composer'), hero = take('hero'), her = take('heroine'), sing = take('singer'), mood = take('mood'), yr = take('year').map(Number).sort();
  if (film.length) parts.push(film.map(f => f.replace(/ \(\d{4}\)$/, '')).join(' & '));
  if (mood.length) parts.push(mood.join(' & '));
  if (comp.length) parts.push(comp.join(' & '));
  if (hero.length) parts.push(hero.join(' & '));
  if (her.length) parts.push(her.join(' & '));
  if (sing.length) parts.push('sung by ' + sing.join(' & '));
  let t = parts.length ? parts.join(' · ') : (state.q ? `Results for "${state.q}"` : (state.likedOnly ? '' : 'All popular songs'));
  if (state.likedOnly) t = t ? 'Liked · ' + t : 'Liked songs';
  if (yr.length) t += ', ' + (yr.length > 1 && yr[yr.length-1] - yr[0] === yr.length - 1 ? `${yr[0]}–${yr[yr.length-1]}` : yr.join(', '));
  return t;
}
function renderActive() {
  const chips = [];
  FACETS.forEach(f => state.sel[f.key].forEach(v => chips.push(`<button class="chip" data-f="${f.key}" data-v="${esc(v)}" aria-label="Remove ${esc(v)}">${esc(v === UNKNOWN ? UNKNOWN + ' ' + f.label.toLowerCase() : v)}<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`)));
  $('#active').innerHTML = chips.join('');
}
function renderRows() {
  const L = state.list, rows = $('#rows');
  if (!state.songs.length) { rows.innerHTML = '<div class="empty"><b>Loading songs…</b></div>'; return; }
  if (!L.length) { rows.innerHTML = state.likedOnly && !liked.size ? '<div class="empty"><b>No liked songs yet</b>Tap the heart on any song to add it here.</div>' : '<div class="empty"><b>No songs match all of these</b>Remove a filter above, or try Surprise me.</div>'; $('#more').hidden = true; return; }
  const cur = player.current && player.current.id;
  rows.innerHTML = L.slice(0, state.shown).map((s,i) => `<div class="row song ${s.id===cur?'playing':''}" role="row" data-id="${s.id}">
    <button class="idx" aria-label="Play ${esc(s.title)}"><span>${i+1}</span><svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z" fill="currentColor"/></svg></button>
    <div style="min-width:0"><span class="t">${esc(s.title)}${s.mood ? `<span class="mood">${esc(s.mood)}</span>` : ''}</span><span class="s">${esc((s.singers||[]).join(', ') || 'Unknown singers')}<span class="d-only"> · ${esc(s.composer || 'Unknown composer')}</span><span class="m-only"> · ${esc(s.movie)} ${s.year}</span></span></div>
    <span class="c-movie"><b>${esc(s.movie)}</b></span>
    <span class="c-cast">${esc(s.hero || 'Unknown hero')}, ${esc(s.heroine || 'Unknown heroine')}</span>
    <span class="c-year">${s.year}</span>
    <span class="c-views">${fmtViews(s.views)}</span>
    <button class="like" data-like="${s.id}" aria-pressed="${liked.has(s.id)}" aria-label="${liked.has(s.id) ? 'Unlike' : 'Like'} ${esc(s.title)}" title="${liked.has(s.id) ? 'Liked' : 'Like'}"><svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg></button>
    <button class="rm" data-rm="${s.id}" aria-label="Remove ${esc(s.title)}" title="Not for me: remove this song"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`).join('');
  $('#more').hidden = L.length <= state.shown;
}
function render() {
  state.list = filtered();
  renderFacets(); renderActive();
  const t = title(); $('#plTitle').textContent = t; document.title = (t === 'All popular songs' ? '' : t + ' · ') + 'Risuto';
  const films = new Set(state.list.map(s => s.movie)).size;
  $('#plMeta').innerHTML = `${state.list.length.toLocaleString()} ${state.list.length === 1 ? "song" : "songs"} from ${films.toLocaleString()} ${films === 1 ? "film" : "films"}` + (hidden.size ? ` · <button class="link" id="removedBtn">Removed (${hidden.size})</button>` : '');
  $('#count').textContent = state.list.length > state.shown ? `Showing ${state.shown} of ${state.list.length.toLocaleString()}` : '';
  const main = ['film','composer','hero','heroine','singer','mood'].map(k => [...state.sel[k]].filter(v => v !== UNKNOWN)[0]).find(Boolean);
  const yrs = [...new Set([...state.sel.year, ...[...state.sel.film].map(f => (f.match(/\((\d{4})\)$/) || [])[1]).filter(Boolean)])].sort();
  $('#cover').innerHTML = esc(main || (state.likedOnly ? 'Liked songs' : 'Risuto mix')) + `<small>${esc(yrs.length ? (yrs.length > 1 ? yrs[0] + '–' + yrs[yrs.length-1] : yrs[0]) : '2003–2013')}</small>`;
  renderRows(); writeHash();
}

/* ---------- URL state (shareable links) ---------- */
function writeHash() {
  const p = new URLSearchParams();
  FACETS.forEach(f => { if (state.sel[f.key].size) p.set(f.key, [...state.sel[f.key]].join('|')); });
  if (state.q) p.set('q', state.q);
  if (state.sort !== 'pop') p.set('sort', state.sort);
  if (state.likedOnly) p.set('liked', '1');
  const h = p.toString(); history.replaceState(null, '', h ? '#' + h : location.pathname + location.search);
}
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  FACETS.forEach(f => { state.sel[f.key] = new Set((p.get(f.key) || '').split('|').filter(Boolean)); });
  state.q = (p.get('q') || '').toLowerCase(); $('#q').value = state.q;
  state.sort = p.get('sort') || 'pop'; $('#sort').value = state.sort;
  state.likedOnly = p.get('liked') === '1';
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-f]');
  if (b) { const set = state.sel[b.dataset.f], v = b.dataset.v; set.has(v) ? set.delete(v) : set.add(v); state.shown = 100; render(); return; }
  const c = e.target.closest('[data-clear]'); if (c) { state.sel[c.dataset.clear].clear(); render(); return; }
  const rm = e.target.closest('[data-rm]'); if (rm) { removeSong(rm.dataset.rm); return; }
  const lk = e.target.closest('[data-like]'); if (lk) { toggleLike(lk.dataset.like); return; }
  if (e.target.closest('#likedOnly')) { state.likedOnly = !state.likedOnly; state.shown = 100; render(); return; }
  if (e.target.closest('#removedBtn')) { showRemoved(); return; }
  const r = e.target.closest('.row.song');
  if (r) { const i = state.list.findIndex(s => s.id === r.dataset.id); player.playList(state.list, i); }
});
document.addEventListener('input', e => {
  if (e.target.dataset.list) { listQuery[e.target.dataset.list] = e.target.value; renderFacets(); }
});
let qt; $('#q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { state.q = e.target.value.trim().toLowerCase(); state.shown = 100; render(); }, 150); });
$('#sort').onchange = e => { state.sort = e.target.value; render(); };
$('#clearAll').onclick = () => { state.likedOnly = false; FACETS.forEach(f => state.sel[f.key].clear()); state.q = ''; $('#q').value = ''; render(); };
$('#more').onclick = () => { state.shown += 200; renderRows(); render(); };
$('#playAll').onclick = () => player.playList(state.list, 0);
$('#shuffle').onclick = () => { const L = [...state.list]; for (let i = L.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [L[i], L[j]] = [L[j], L[i]]; } player.playList(L, 0); };
$('#surprise').onclick = () => {
  const pool = state.songs.filter(s => s.views); if (!pool.length) return;
  const s = pool[Math.random() * pool.length | 0];
  const picks = [['composer', s.composer], ['hero', s.hero], ['heroine', s.heroine], ['mood', s.mood], ['year', String(s.year)]].filter(x => x[1]);
  FACETS.forEach(f => state.sel[f.key].clear());
  picks.sort(() => Math.random() - .5).slice(0, 2).forEach(([k, v]) => state.sel[k].add(v));
  state.q = ''; $('#q').value = ''; render(); toast('New mix: ' + title());
};
const filtersEl = $('#filters'), scrim = $('#scrim');
$('#openFilters').onclick = () => { filtersEl.classList.add('open'); scrim.hidden = false; };
const closeF = () => { filtersEl.classList.remove('open'); scrim.hidden = true; };
$('#closeFilters').onclick = closeF; scrim.onclick = closeF;
document.addEventListener('keydown', e => {
  if (e.target.matches('input,select,textarea')) return;
  if (e.key === '/') { e.preventDefault(); $('#q').focus(); }
  else if (e.key === ' ' && player.current) { e.preventDefault(); player.toggle(); }
  else if (e.key === 'n') player.next(); else if (e.key === 'p') player.prev();
});
function toast(msg, action) {
  const t = $('#toast'); t.textContent = msg;
  if (action) { const b = document.createElement('button'); b.textContent = action.label; b.onclick = () => { t.classList.remove('show'); action.run(); }; t.append(b); }
  t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), action ? 6000 : 2600);
}

/* ---------- remove songs you don't like ---------- */
const byId = id => state.songs.find(s => s.id === id);
function removeSong(id) {
  const s = byId(id); if (!s) return;
  hidden.add(id); saveHidden();
  const wasPlaying = player.current && player.current.id === id;
  const qi = player.queue.findIndex(x => x.id === id);
  if (qi >= 0) { player.queue.splice(qi, 1); if (qi < player.i || wasPlaying) player.i--; }
  render();
  if (wasPlaying) { if (player.i + 1 < player.queue.length) player.next(); else player.stop(); }
  toast(`Removed "${s.title}"`, {label:'Undo', run:() => restoreSong(id)});
}
function restoreSong(id) { hidden.delete(id); saveHidden(); render(); }
function showRemoved() {
  const list = [...hidden].map(byId).filter(Boolean);
  if (!list.length) { $('#dlg').close(); return; }
  dialog(`<h2>Removed songs</h2><p>These stay hidden on this device. Restore any you want back.</p>
    <div class="removed">${list.map(s => `<div class="rrow"><div><b>${esc(s.title)}</b><span class="s">${esc(s.movie)} · ${s.year}</span></div><button class="btn ghost sm" type="button" data-restore="${s.id}">Restore</button></div>`).join('')}</div>
    ${list.length > 1 ? '<p><button class="link" type="button" data-restore="*">Restore all</button></p>' : ''}`);
}
$('#dlg').addEventListener('click', e => {
  const b = e.target.closest('[data-restore]'); if (!b) return;
  if (b.dataset.restore === '*') hidden.clear(); else hidden.delete(b.dataset.restore);
  saveHidden(); render(); showRemoved();
});
function dialog(html) { $('#dlgBody').innerHTML = html; if (!$('#dlg').open) $('#dlg').showModal(); }

/* ---------- source switch + sign in ---------- */
document.querySelectorAll('.seg button').forEach(b => b.onclick = () => {
  const src = b.dataset.src;
  if (src === 'apple') { dialog('<h2>Apple Music is coming soon</h2><p>Playing Apple Music inside a website needs a paid Apple developer account on our side. Until then, songs play from YouTube or Spotify.</p>'); return; }
  if (src === 'spotify' && !RisutoSpotify.ready()) { RisutoSpotify.connectDialog(dialog); return; }
  setSource(src);
});
function setSource(src) {
  if (state.src !== src) sync({src});
  state.src = src; localStorage.setItem('risuto.src', src);
  document.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-checked', String(x.dataset.src === src)));
  $('#pSrc').textContent = src === 'spotify' ? 'Spotify' : 'YouTube';
  updateAccount();
  if (player.current) player.play(player.i);
}
function updateAccount() {
  const a = $('#account'), u = state.user;
  if (u) {
    const ini = u.name.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
    a.innerHTML = u.photo ? `<img class="avatar" src="${esc(u.photo)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar">${esc(ini)}</span>`;
    a.classList.add('signed-in'); a.setAttribute('aria-label', `Account: ${u.name}`);
  } else {
    a.textContent = 'Sign in'; a.classList.remove('signed-in'); a.removeAttribute('aria-label');
  }
}
const spotifyBlock = () => {
  const sp = RisutoSpotify.ready();
  return `<div class="dlg-sec"><h3>Spotify</h3><p>Plays songs inside Risuto with Spotify Premium.${sp ? ` Connected as ${esc(RisutoSpotify.name() || 'Spotify user')}.` : ''}</p>
  ${sp ? '<button class="btn ghost" type="button" id="spOut">Disconnect Spotify</button>' : '<button class="btn ghost" type="button" id="spIn">Connect Spotify Premium</button>'}</div>`;
};
function wireSpotify() {
  const i = $('#spIn'), o = $('#spOut');
  if (i) i.onclick = () => RisutoSpotify.login();
  if (o) o.onclick = () => { RisutoSpotify.logout(); setSource('youtube'); $('#dlg').close(); };
}
$('#account').onclick = () => state.user ? accountDialog() : signInDialog();
function signInDialog() {
  const can = window.RisutoAccount && RisutoAccount.available();
  dialog(`<h2>Sign in to Risuto</h2>
  <p>Keep your liked songs, removed songs and settings on every device. Risuto works without an account too.</p>
  ${can ? `<button class="btn solid wide" type="button" id="gIn">Continue with Google</button>
  <div class="or"><span>or</span></div>
  <div class="email-row"><input type="email" id="emIn" placeholder="you@example.com" autocomplete="email" aria-label="Email address"><button class="btn ghost" type="button" id="emGo">Email me a link</button></div>
  <p class="s" id="emMsg">We'll email you a link that signs you in. No password needed.</p>` : '<p><b>Sign-in is not available right now.</b> Please try again later.</p>'}
  <p class="s">By signing in you agree to our <a href="privacy.html">privacy policy</a>.</p>
  ${spotifyBlock()}`);
  wireSpotify();
  if (!can) return;
  $('#gIn').onclick = async () => {
    try { await RisutoAccount.signInGoogle(); $('#dlg').close(); }
    catch (e) { const m = RisutoAccount.friendly(e); if (m) toast(m); }
  };
  const go = async () => {
    const em = $('#emIn').value.trim();
    if (!/^\S+@\S+\.\S+$/.test(em)) { $('#emMsg').textContent = "That email address doesn't look right."; return; }
    $('#emGo').disabled = true;
    try { await RisutoAccount.sendLink(em); $('#emMsg').innerHTML = `<b>Check your email.</b> We sent a sign-in link to ${esc(em)}. Open it on this device.`; }
    catch (e) { $('#emMsg').textContent = RisutoAccount.friendly(e); }
    $('#emGo').disabled = false;
  };
  $('#emGo').onclick = go; $('#emIn').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
}
function accountDialog() {
  const u = state.user;
  dialog(`<h2>${esc(u.name)}</h2><p class="s">${esc(u.email)}</p>
  <div class="stats"><div><b>${liked.size}</b><span>liked</span></div><div><b>${hidden.size}</b><span>removed</span></div></div>
  <p>Your likes, removed songs and settings are saved to your account and sync across devices.</p>
  <p><button class="btn ghost" type="button" id="outBtn">Sign out</button></p>
  ${spotifyBlock()}
  <div class="dlg-sec"><h3>Delete account</h3><p>Removes your account and everything saved in it. This can't be undone.</p><button class="btn danger" type="button" id="delBtn">Delete my account</button></div>
  <p class="s"><a href="privacy.html">Privacy policy</a></p>`);
  wireSpotify();
  $('#outBtn').onclick = async () => { await RisutoAccount.signOut(); $('#dlg').close(); };
  $('#delBtn').onclick = () => {
    const b = $('#delBtn');
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Yes, delete everything'; return; }
    b.disabled = true;
    RisutoAccount.deleteAccount().then(() => { $('#dlg').close(); toast('Your account was deleted'); })
      .catch(e => { b.disabled = false; toast(RisutoAccount.friendly(e)); });
  };
}
function askEmail() {
  return new Promise(res => {
    dialog(`<h2>Confirm your email</h2><p>You opened the sign-in link on a different device or browser. Type the email address you used.</p>
    <div class="email-row"><input type="email" id="emAsk" autocomplete="email" aria-label="Email address"><button class="btn solid" type="button" id="emOk">Sign in</button></div>`);
    const done = () => { const v = $('#emAsk').value.trim(); $('#dlg').close(); res(v); };
    $('#emOk').onclick = done; $('#emAsk').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); done(); } };
    $('#dlg').addEventListener('close', () => res(''), {once: true});
  });
}

/* ---------- likes ---------- */
function toggleLike(id) {
  const s = byId(id); if (!s) return;
  liked.has(id) ? liked.delete(id) : liked.add(id); saveLiked();
  render(); updatePlayerLike();
  toast(liked.has(id) ? `Added "${s.title}" to Liked songs` : `Removed "${s.title}" from Liked songs`);
}
function updatePlayerLike() {
  const b = $('#pLike'), c = player.current; if (!b) return;
  const on = !!(c && liked.has(c.id)); b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', on ? 'Unlike this song' : 'Like this song');
}

/* ---------- account data in and out ---------- */
function applyData(d) {
  hidden.clear(); (d.hidden || []).forEach(x => hidden.add(x)); localStorage.setItem('risuto.hidden', JSON.stringify([...hidden]));
  liked.clear(); (d.liked || []).forEach(x => liked.add(x)); localStorage.setItem('risuto.liked', JSON.stringify([...liked]));
  if (d.theme) applyTheme(d.theme);
  if (d.src && d.src !== state.src && (d.src === 'youtube' || RisutoSpotify.ready())) { state.src = d.src; localStorage.setItem('risuto.src', d.src); document.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-checked', String(x.dataset.src === d.src))); }
  if (state.songs.length) render();
  updatePlayerLike();
}
const accountHooks = {
  toast,
  askEmail,
  localData: () => ({theme: themeSel.value, src: state.src, hidden: [...hidden], liked: [...liked]}),
  onUser: (u, data) => {
    const wasIn = !!state.user;
    state.user = u; updateAccount();
    if (u && data) { applyData(data); if (u.fresh) toast(`Signed in as ${u.name}`); }
    if (!u && wasIn) {
      // Signed out: clear this device so the next person starts fresh. Everything stays in the account.
      applyData({hidden: [], liked: []}); toast('Signed out. Your songs are saved in your account.');
    }
    if (state.songs.length) renderFacets();
  },
  onRemote: d => applyData(d)
};

/* ---------- player ---------- */
const player = {
  queue: [], i: -1, current: null, yt: null, ytReady: false, pending: null, timer: null,
  playList(list, i) { if (!list.length) return; this.queue = list.slice(); this.play(i); },
  play(i) {
    if (i < 0 || i >= this.queue.length) return;
    this.i = i; const s = this.current = this.queue[i];
    $('#player').hidden = false; document.body.style.setProperty('--player-h', '84px');
    $('#pTitle').textContent = s.title; $('#pSub').textContent = `${s.movie} · ${(s.singers||[]).join(', ')}`;
    document.querySelectorAll('.row.song').forEach(r => r.classList.toggle('playing', r.dataset.id === s.id));
    updatePlayerLike();
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({title: s.title, artist: (s.singers||[]).join(', '), album: s.movie, artwork: s.yt ? [{src:`https://i.ytimg.com/vi/${s.yt}/hqdefault.jpg`, sizes:'480x360'}] : []});
    if (state.src === 'spotify' && RisutoSpotify.ready()) {
      $('.p-video').style.background = `center/cover url(https://i.ytimg.com/vi/${s.yt}/mqdefault.jpg)`;
      if (this.yt && this.ytReady) this.yt.pauseVideo();
      RisutoSpotify.play(s).then(ok => { if (!ok) { toast('Not on Spotify, skipping'); this.next(); } });
      this.setIcon(true); return;
    }
    if (!s.yt) { toast('No video yet, skipping'); return this.next(); }
    this.ensureYT(() => { this.yt.loadVideoById(s.yt); });
  },
  ensureYT(cb) {
    if (this.ytReady) return cb();
    this.pending = cb;
    if (window.YT && YT.Player) return;
    window.onYouTubeIframeAPIReady = () => {
      this.yt = new YT.Player('yt', {width:'100%', height:'100%', playerVars:{autoplay:1, playsinline:1, rel:0, modestbranding:1},
        events:{
          onReady: () => { this.ytReady = true; const p = this.pending; this.pending = null; p && p(); },
          onStateChange: e => { if (e.data === 0) this.next(); this.setIcon(e.data === 1 || e.data === 3); },
          onError: () => { toast("This video can't play here, skipping"); setTimeout(() => this.next(), 600); }
        }});
    };
    const t = document.createElement('script'); t.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(t);
    clearInterval(this.timer); this.timer = setInterval(() => this.tick(), 500);
  },
  tick() {
    let cur = 0, dur = 0;
    if (state.src === 'spotify' && RisutoSpotify.ready()) { const st = RisutoSpotify.state(); cur = st.pos; dur = st.dur; }
    else if (this.ytReady && this.yt.getDuration) { cur = this.yt.getCurrentTime() || 0; dur = this.yt.getDuration() || 0; }
    const f = t => `${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;
    $('#tCur').textContent = f(cur); $('#tDur').textContent = f(dur);
    if (!this.seeking) $('#seek').value = dur ? (cur / dur * 100) : 0;
  },
  toggle() {
    if (state.src === 'spotify' && RisutoSpotify.ready()) { RisutoSpotify.toggle().then(p => this.setIcon(p)); return; }
    if (!this.ytReady) return; const st = this.yt.getPlayerState(); st === 1 ? this.yt.pauseVideo() : this.yt.playVideo();
  },
  next() { if (this.i < this.queue.length - 1) this.play(this.i + 1); },
  prev() { if (this.i > 0) this.play(this.i - 1); },
  stop() {
    if (state.src === 'spotify' && RisutoSpotify.ready()) { if (!RisutoSpotify.state().paused) RisutoSpotify.toggle(); }
    else if (this.ytReady) this.yt.stopVideo();
    this.current = null; this.i = -1; $('#player').hidden = true; document.body.style.setProperty('--player-h', '0px');
  },
  setIcon(playing) { $('#toggleIcon').innerHTML = playing ? '<path d="M8 5v14M16 5v14" stroke-width="3"/>' : '<path d="M8 5l11 7-11 7z" fill="currentColor"/>'; $('#toggle').setAttribute('aria-label', playing ? 'Pause' : 'Play'); }
};
$('#toggle').onclick = () => player.toggle();
$('#next').onclick = () => player.next();
$('#pHide').onclick = () => player.current && removeSong(player.current.id);
$('#pLike').onclick = () => player.current && toggleLike(player.current.id); $('#prev').onclick = () => player.prev();
$('#expand').onclick = () => $('#player').classList.toggle('big');
const seek = $('#seek');
seek.oninput = () => player.seeking = true;
seek.onchange = () => {
  player.seeking = false;
  if (state.src === 'spotify' && RisutoSpotify.ready()) RisutoSpotify.seek(seek.value / 100);
  else if (player.ytReady) player.yt.seekTo(player.yt.getDuration() * seek.value / 100, true);
};
if ('mediaSession' in navigator) { navigator.mediaSession.setActionHandler('nexttrack', () => player.next()); navigator.mediaSession.setActionHandler('previoustrack', () => player.prev()); }
setInterval(() => player.tick(), 500);

/* ---------- boot ---------- */
RisutoSpotify.init(CFG.spotifyClientId, { onReady: () => { updateAccount(); if (localStorage.getItem('risuto.src') === 'spotify') setSource('spotify'); }, toast });
updateAccount();
if (window.RisutoAccount) RisutoAccount.init(CFG.firebase, accountHooks);
load();
})();
