/* Risuto: filter popular Tamil film songs and play them. Plain JS, no build step. */
(() => {
const CFG = window.RISUTO_CONFIG || {};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const UNKNOWN = 'Unknown';
const FACETS = [
  {key:'mood', label:'Mood', type:'chips', home:true, get:s => [s.mood || UNKNOWN]},
  {key:'year', label:'Year', type:'years', get:s => [String(s.year)]},
  {key:'film', label:'Film', type:'list', get:s => [`${s.movie} (${s.year})`]},
  {key:'composer', label:'Composer', type:'list', home:true, get:s => [s.composer || UNKNOWN]},
  {key:'hero', label:'Hero', type:'list', get:s => [s.hero || UNKNOWN]},
  {key:'heroine', label:'Heroine', type:'list', get:s => [s.heroine || UNKNOWN]},
  {key:'singer', label:'Singer', type:'list', get:s => s.singers && s.singers.length ? s.singers : [UNKNOWN]},
];
const state = {songs:[], sel:{}, q:'', sort:'pop', src:'youtube', shown:100, list:[], view:'', user:null};
FACETS.forEach(f => state.sel[f.key] = new Set());
const listQuery = {};
/* songs the user removed ("Not for me"), kept only in this browser */
const hidden = new Set(JSON.parse(localStorage.getItem('risuto.hidden') || '[]'));
/* signed-in users: changes are also saved to their account (assets/account.js) */
const sync = data => window.RisutoAccount && state.user && RisutoAccount.save(data);
const saveHidden = () => { localStorage.setItem('risuto.hidden', JSON.stringify([...hidden])); sync({hidden: [...hidden]}); };

/* moods: icon shapes and colours live in assets/icons.js */
const MOODS = window.RISUTO_MOODS || {};
const PLAIN = {c:'#7c828b', d:'#40444b', a:'', b:'M26 12L52 7V41A8 7 0 1 1 46 34.400V19L32 21.700V49A8 7 0 1 1 26 42.400Z', s:''};
const mood = m => MOODS[m] || PLAIN;
const glyph = m => { const i = mood(m); return `<svg class="gly" viewBox="0 0 64 64" aria-hidden="true"><path d="${i.a}" opacity=".5"/><path d="${i.b}" fill-rule="evenodd"/><path class="ln" d="${i.s}"/></svg>`; };
const tone = m => { const i = mood(m); return `--c:${i.c};--d:${i.d}`; };
const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const HEART = 'M12 20s-7-4.400-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.600-9 9-9 9z', PLUS = 'M12 5v14M5 12h14', CROSS = 'M6 6l12 12M18 6L6 18', CHECK = 'M5 13l4 4L19 7';
/* a playlist's cover: a small record in its own colours */
const disc = n => { const h = hue(n); return `<span class="disc" style="--h:${h}" aria-hidden="true"></span>`; };

/* composer photos (data/composers.json): file, photographer, licence and source page */
let photos = {};

/* the user's library.
   Liked songs and favourite albums (composer + mood) work without an account: they're kept in this browser,
   and in the account too once signed in. Playlists need an account and live only in Firestore. */
const LIB_KEY = 'risuto.library';
const lib = (() => {
  let v = {}; try { v = JSON.parse(localStorage.getItem(LIB_KEY) || '{}') || {}; } catch (e) {}
  let liked = Array.isArray(v.liked) ? v.liked : [];
  try { const old = JSON.parse(localStorage.getItem('risuto.liked') || '[]'); liked = [...new Set([...liked, ...old])]; localStorage.removeItem('risuto.liked'); } catch (e) {}
  return {liked, albums: Array.isArray(v.albums) ? v.albums : [], playlists: []};
})();
const saveLib = () => { localStorage.setItem(LIB_KEY, JSON.stringify({liked: lib.liked, albums: lib.albums})); sync({liked: lib.liked, albums: lib.albums}); };
const isLiked = id => lib.liked.includes(id);
const playlistById = id => lib.playlists.find(p => p.id === id);
const albumIndex = (c, m) => lib.albums.findIndex(a => a.composer === c && a.mood === m);
/* state.view is '' (all songs), 'liked', or 'pl:<id>' (one playlist) */
let authKnown = false, plLoaded = false;
function viewInfo() {
  if (state.view.startsWith('pl:') && !(authKnown && (!state.user || plLoaded))) return {kind:'loading', name:'Loading playlist…', ids:[]};
  if (state.view === 'liked') return {kind:'liked', name:'Liked songs', ids: lib.liked};
  if (state.view.startsWith('pl:')) { const p = playlistById(state.view.slice(3)); if (p) return {kind:'pl', name:p.name, ids:p.songs, pl:p}; }
  return null;
}

/* ---------- theme ---------- */
const themeSel = $('#theme');
const savedTheme = localStorage.getItem('risuto.theme') || 'grey';
function applyTheme(t) { if (![...themeSel.options].some(o => o.value === t)) return; document.documentElement.dataset.theme = t; themeSel.value = t; localStorage.setItem('risuto.theme', t); }
/* looks from before the glass redesign (midnight, daylight, sandal) fall back to the default, grey */
const knownTheme = [...themeSel.options].some(o => o.value === savedTheme) ? savedTheme : 'grey';
document.documentElement.dataset.theme = knownTheme; themeSel.value = knownTheme;
themeSel.onchange = () => { applyTheme(themeSel.value); sync({theme: themeSel.value}); };

/* ---------- data ---------- */
async function load() {
  const years = CFG.years || [];
  const pics = fetch('data/composers.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));
  const parts = await Promise.all(years.map(y => fetch(`data/songs-${y}.json`).then(r => r.ok ? r.json() : []).catch(() => [])));
  photos = await pics;
  state.songs = parts.flat();
  songIndex = new Map(state.songs.map(s => [s.id, s]));
  state.songs.forEach(s => s._q = [s.title, s.movie, s.composer, s.hero, s.heroine, ...(s.singers||[])].join(' ').toLowerCase());
  rankComposers();
  readHash();
  render();
}

/* ---------- filtering ---------- */
function matches(s, skip) {
  if (hidden.has(s.id)) return false;
  for (const f of FACETS) {
    if (f.key === skip) continue;
    const sel = state.sel[f.key];
    if (sel.size && !f.get(s).some(v => sel.has(v))) return false;
  }
  if (state.q) { for (const w of state.q.split(/\s+/)) if (!s._q.includes(w)) return false; }
  return true;
}
let songIndex = new Map();
const byId = id => songIndex.get(id);
function baseSongs() { const v = viewInfo(); return v ? v.ids.map(byId).filter(Boolean) : state.songs; }
function filtered() {
  const out = baseSongs().filter(s => matches(s));
  if (state.sort === 'added') return out;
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
  for (const s of baseSongs()) if (matches(s, f.key)) for (const v of f.get(s)) m.set(v, (m.get(v)||0) + 1);
  return m;
}

/* ---------- render ---------- */
const initials = n => n === UNKNOWN ? '?' : n.replace(/[^A-Za-z ]/g,' ').trim().split(/\s+/).filter(w => w.length > 1 || true).slice(-2).map(w => w[0]).join('').toUpperCase();
function renderFacets() {
  const box = $('#facets'); const keepFocus = document.activeElement && document.activeElement.dataset.list;
  box.innerHTML = FACETS.filter(f => !f.home).map(f => {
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
  const film = take('film'), comp = take('composer'), hero = take('hero'), her = take('heroine'), sing = take('singer'), moods = take('mood'), yr = take('year').map(Number).sort();
  if (film.length) parts.push(film.map(f => f.replace(/ \(\d{4}\)$/, '')).join(' & '));
  if (comp.length) parts.push(comp.join(' & '));
  if (moods.length) parts.push(moods.join(' & '));
  if (hero.length) parts.push(hero.join(' & '));
  if (her.length) parts.push(her.join(' & '));
  if (sing.length) parts.push('sung by ' + sing.join(' & '));
  const v = viewInfo();
  let t = v ? [v.name, ...parts].join(' · ') : parts.length ? parts.join(' · ') : (state.q ? `Results for "${state.q}"` : 'All popular songs');
  if (yr.length) t += ', ' + (yr.length > 1 && yr[yr.length-1] - yr[0] === yr.length - 1 ? `${yr[0]}–${yr[yr.length-1]}` : yr.join(', '));
  return t;
}
function renderActive() {
  const chips = [];
  /* composers and moods already show as picked above the list */
  FACETS.forEach(f => state.sel[f.key].forEach(v => (!f.home || v === UNKNOWN) && chips.push(`<button class="chip" data-f="${f.key}" data-v="${esc(v)}" aria-label="Remove ${esc(v)}">${esc(v === UNKNOWN ? UNKNOWN + ' ' + f.label.toLowerCase() : v)}<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`)));
  $('#active').innerHTML = chips.join('');
}
function renderRows() {
  const L = state.list, rows = $('#rows');
  if (!state.songs.length) { rows.innerHTML = '<div class="empty"><b>Loading songs…</b></div>'; return; }
  if (!L.length) {
    const v = viewInfo(), anyFilter = state.q || FACETS.some(f => state.sel[f.key].size);
    rows.innerHTML = v && v.kind === 'loading' ? '<div class="empty"><b>Loading your playlist…</b></div>'
      : v && !anyFilter
      ? (v.kind === 'liked' ? '<div class="empty"><b>No liked songs yet</b>Press the heart on any song to keep it here.</div>' : '<div class="empty"><b>This playlist is empty</b>Press the plus on any song to add it here.</div>')
      : '<div class="empty"><b>No songs match all of these</b>Remove a filter, or press the dice for a surprise mix.</div>';
    $('#more').hidden = true; return;
  }
  const inPl = state.view.startsWith('pl:');
  const cur = player.current && player.current.id;
  rows.innerHTML = L.slice(0, state.shown).map(s => `<div class="row song ${s.id===cur?'playing':''}" role="listitem" data-id="${s.id}">
    <button class="idx" style="${tone(s.mood)}" aria-label="Play ${esc(s.title)}" title="${esc(s.mood || 'Untagged')}">${glyph(s.mood)}<svg class="go" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z" fill="currentColor"/></svg></button>
    <span class="t">${esc(s.title)}</span>
    <span class="s">${esc((s.singers||[]).join(', ') || 'Unknown singers')}<span class="m-only"> · ${esc(s.movie)} ${s.year}</span></span>
    <span class="c-movie">${esc(s.movie)} · ${s.year}</span>
    <span class="c-cast">${esc(s.hero || 'Unknown hero')}, ${esc(s.heroine || 'Unknown heroine')}</span>
    <span class="c-views">${fmtViews(s.views)}</span>
    <span class="acts">
      <button class="act heart" data-like="${s.id}" aria-pressed="${isLiked(s.id)}" aria-label="${isLiked(s.id) ? 'Unlike' : 'Like'} ${esc(s.title)}" title="${isLiked(s.id) ? 'Remove from Liked songs' : 'Add to Liked songs'}"><svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.6-9 9-9 9z"/></svg></button>
      <button class="act" data-add="${s.id}" aria-label="Add ${esc(s.title)} to a playlist" title="Add to playlist"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
      ${inPl ? `<button class="act" data-plrm="${s.id}" aria-label="Remove ${esc(s.title)} from this playlist" title="Remove from this playlist"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button>`
             : `<button class="act rm" data-rm="${s.id}" aria-label="Remove ${esc(s.title)}" title="Not for me: hide this song everywhere"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`}
    </span></div>`).join('');
  $('#more').hidden = L.length <= state.shown;
}
/* composers: ordered by total YouTube views of their songs, most popular first */
let composerOrder = [], showAllComposers = false;
function rankComposers() {
  const views = new Map(), songs = new Map();
  for (const s of state.songs) {
    if (!s.composer) continue;
    views.set(s.composer, (views.get(s.composer) || 0) + (s.views || 0));
    songs.set(s.composer, (songs.get(s.composer) || 0) + 1);
  }
  composerOrder = [...views.keys()].sort((a, b) => views.get(b) - views.get(a) || songs.get(b) - songs.get(a));
}
const monogram = n => { const w = n.replace(/[^A-Za-z ]/g, ' ').trim().split(/\s+/); return (w.length > 1 ? w[0][0] + w[w.length-1][0] : n.slice(0, 2)).toUpperCase(); };
const hue = n => { let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
function renderComposers() {
  const box = $('#composers'); if (!composerOrder.length) { box.innerHTML = ''; return; }
  const c = counts(FACETS.find(f => f.key === 'composer')), sel = state.sel.composer;
  const top = showAllComposers ? composerOrder : composerOrder.slice(0, 12);
  [...sel].forEach(v => { if (!top.includes(v) && v !== UNKNOWN) top.push(v); });
  box.classList.toggle('all', showAllComposers);
  box.innerHTML = top.map(name => {
    const n = c.get(name) || 0, on = sel.has(name);
    const pic = photos[name];
    return `<button class="comp" data-comp="${esc(name)}" aria-pressed="${on}" ${!n && !on ? 'data-empty' : ''} title="${esc(name)}: ${n} ${n === 1 ? 'song' : 'songs'}">
      <span class="comp-av" style="--h:${hue(name)}">${pic ? `<img src="assets/composers/${esc(pic.file)}" alt="" width="70" height="70" loading="lazy">` : esc(monogram(name))}</span><span class="comp-name">${esc(name)}</span></button>`;
  }).join('');
  $('#compMore').textContent = showAllComposers ? 'Show fewer' : `Show all ${composerOrder.length}`;
  $('#compMore').setAttribute('aria-expanded', String(showAllComposers));
}
/* moods under the composers: one mood at a time, click again to clear */
function renderMoods() {
  const box = $('#moods'); if (!state.songs.length) { box.innerHTML = ''; return; }
  const c = counts(FACETS.find(f => f.key === 'mood')), sel = state.sel.mood;
  const all = new Map(); state.songs.forEach(s => { const m = s.mood || UNKNOWN; all.set(m, (all.get(m) || 0) + 1); });
  const order = [...all.keys()].sort((a, b) => (a === UNKNOWN) - (b === UNKNOWN) || all.get(b) - all.get(a));
  box.innerHTML = order.map(m => {
    const n = c.get(m) || 0, on = sel.has(m);
    return `<button class="mood" data-mood="${esc(m)}" aria-pressed="${on}" ${!n && !on ? 'data-empty' : ''} style="${tone(m)}" title="${esc(m)}: ${n} ${n === 1 ? 'song' : 'songs'}">
      <span class="gem">${glyph(m)}</span><span class="mood-txt"><span class="mood-name">${esc(m === UNKNOWN ? 'Untagged' : m)}</span><span class="n">${n} ${n === 1 ? 'song' : 'songs'}</span></span></button>`;
  }).join('');
}
/* "Playlists" strip: all songs, liked songs, saved albums, playlists */
function renderLibrary() {
  const v = state.view;
  $('#libSub').textContent = state.user ? 'In your account' : 'In this browser';
  const albumOn = a => !v && state.sel.composer.size === 1 && state.sel.mood.size === 1 && state.sel.composer.has(a.composer) && state.sel.mood.has(a.mood);
  const items = [
    `<button class="lib" data-view="" aria-pressed="${!v && !lib.albums.some(albumOn)}"><span class="lib-e ink">${icon('M9 18V6l10-2v12M9 18a2 2 0 1 1-4 0a2 2 0 0 1 4 0zM19 16a2 2 0 1 1-4 0a2 2 0 0 1 4 0z')}</span><span class="lib-t">All songs</span></button>`,
    `<button class="lib" data-view="liked" aria-pressed="${v === 'liked'}"><span class="lib-e love">${icon(HEART)}</span><span class="lib-t">Liked songs</span><span class="n">${lib.liked.filter(id => !hidden.has(id) && byId(id)).length}</span></button>`,
    ...lib.albums.map((a, i) => `<button class="lib album" data-album="${i}" aria-pressed="${albumOn(a)}" style="${tone(a.mood)}" title="Album: ${esc(a.composer)} · ${esc(a.mood)}"><span class="lib-e gem">${glyph(a.mood)}</span><span class="lib-t">${esc(a.composer)} · ${esc(a.mood)}</span></button>`),
    ...lib.playlists.map(p => `<button class="lib" data-view="pl:${esc(p.id)}" aria-pressed="${v === 'pl:' + p.id}">${disc(p.name)}<span class="lib-t">${esc(p.name)}</span><span class="n">${p.songs.filter(id => !hidden.has(id) && byId(id)).length}</span></button>`),
    `<button class="lib new" id="newPl" title="${state.user ? 'Make a new playlist' : 'Sign in to make playlists'}"><span class="lib-e">${icon(PLUS)}</span><span class="lib-t">New playlist</span></button>`
  ];
  $('#library').innerHTML = items.join('');
}
function renderViewActions() {
  const v = viewInfo();
  $('#viewActions').innerHTML = v && v.kind === 'pl'
    ? `<button class="btn ghost sm" id="plRename">Rename</button><button class="btn ghost sm" id="plDelete">Delete</button>` : '';
  /* an album is one composer + one mood; offer to save it when exactly that pair is picked */
  const fa = $('#favAlbum'), c = [...state.sel.composer][0], m = [...state.sel.mood][0];
  const ok = !v && state.sel.composer.size === 1 && state.sel.mood.size === 1 && c !== UNKNOWN && m !== UNKNOWN;
  fa.hidden = !ok;
  if (ok) {
    const on = albumIndex(c, m) >= 0;
    fa.setAttribute('aria-pressed', String(on));
    fa.querySelector('.lbl').textContent = on ? 'Saved album' : 'Save album';
    fa.title = on ? 'Remove this album from your library' : `Save ${c} · ${m} as a favourite album`;
  }
}
function updateFilterBadge() {
  const n = FACETS.filter(f => !f.home).reduce((a, f) => a + state.sel[f.key].size, 0);
  const b = $('#filtN'); b.hidden = !n; b.textContent = n;
}
function render() {
  if (state.view && !viewInfo()) state.view = '';
  const sortAdded = $('#sort option[value=added]'); sortAdded.hidden = !state.view;
  if (!state.view && state.sort === 'added') { state.sort = 'pop'; }
  $('#sort').value = state.sort;
  state.list = filtered();
  renderFacets(); renderActive(); renderComposers(); renderMoods(); renderLibrary(); renderViewActions(); updateFilterBadge(); updatePlayerLike();
  const vi = viewInfo();
  const t = title(); $('#plTitle').textContent = t; document.title = (t === 'All popular songs' ? '' : t + ' · ') + 'Risuto';
  const films = new Set(state.list.map(s => s.movie)).size;
  $('#plMeta').innerHTML = `${state.list.length.toLocaleString()} ${state.list.length === 1 ? "song" : "songs"} from ${films.toLocaleString()} ${films === 1 ? "film" : "films"}` + (hidden.size ? ` · <button class="link" id="removedBtn">Removed (${hidden.size})</button>` : '');
  $('#count').textContent = state.list.length > state.shown ? `Showing ${state.shown} of ${state.list.length.toLocaleString()}` : '';
  /* the picked mood colours the rings and the player */
  const picked = !vi && state.sel.mood.size === 1 ? MOODS[[...state.sel.mood][0]] : null;
  document.documentElement.style.setProperty('--pick', picked ? picked.c : 'var(--text)');
  renderRows(); writeHash();
}

/* ---------- URL state (shareable links) ---------- */
function writeHash() {
  const p = new URLSearchParams();
  FACETS.forEach(f => { if (state.sel[f.key].size) p.set(f.key, [...state.sel[f.key]].join('|')); });
  if (state.q) p.set('q', state.q);
  if (state.view) p.set('view', state.view);
  if (state.sort !== (state.view ? 'added' : 'pop')) p.set('sort', state.sort);
  const h = p.toString(); history.replaceState(null, '', h ? '#' + h : location.pathname + location.search);
}
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  FACETS.forEach(f => { state.sel[f.key] = new Set((p.get(f.key) || '').split('|').filter(Boolean)); });
  state.q = (p.get('q') || '').toLowerCase(); $('#q').value = state.q;
  state.view = p.get('view') || '';
  state.sort = p.get('sort') || (state.view ? 'added' : 'pop'); $('#sort').value = state.sort;
}

/* ---------- events ---------- */
function openView(view) {
  state.view = view; FACETS.forEach(f => state.sel[f.key].clear()); state.q = ''; $('#q').value = '';
  state.sort = view ? 'added' : 'pop'; state.shown = 100; render(); window.scrollTo({top:0, behavior:'smooth'});
}
document.addEventListener('click', e => {
  if (e.target.closest('dialog')) return;
  const lk = e.target.closest('[data-like]'); if (lk) { toggleLike(lk.dataset.like); return; }
  const ad = e.target.closest('[data-add]'); if (ad) { addToPlaylistDialog(ad.dataset.add); return; }
  const pr = e.target.closest('[data-plrm]'); if (pr) { removeFromPlaylist(pr.dataset.plrm); return; }
  const vw = e.target.closest('[data-view]'); if (vw) { openView(vw.dataset.view); return; }
  const al = e.target.closest('[data-album]');
  if (al) {
    const a = lib.albums[+al.dataset.album]; if (!a) return;
    state.view = ''; FACETS.forEach(f => state.sel[f.key].clear()); state.q = ''; $('#q').value = ''; state.sort = 'pop';
    state.sel.composer.add(a.composer); state.sel.mood.add(a.mood); state.shown = 100; render(); return;
  }
  if (e.target.closest('#newPl')) { newPlaylistDialog(); return; }
  if (e.target.closest('#plRename')) { renamePlaylistDialog(); return; }
  if (e.target.closest('#plDelete')) { deletePlaylistDialog(); return; }
  const mb = e.target.closest('[data-mood]');
  if (mb) {
    const set = state.sel.mood, v = mb.dataset.mood, only = set.size === 1 && set.has(v);
    set.clear(); if (!only) set.add(v); state.shown = 100; render(); return;
  }
  const cb = e.target.closest('[data-comp]');
  if (cb) {
    /* a composer icon shows only that composer's songs; other filters still apply on top. Click again to clear. */
    const set = state.sel.composer, v = cb.dataset.comp, only = set.size === 1 && set.has(v);
    set.clear(); if (!only) set.add(v); state.shown = 100; render(); return;
  }
  const b = e.target.closest('[data-f]');
  if (b) { const set = state.sel[b.dataset.f], v = b.dataset.v; set.has(v) ? set.delete(v) : set.add(v); state.shown = 100; render(); return; }
  const c = e.target.closest('[data-clear]'); if (c) { state.sel[c.dataset.clear].clear(); render(); return; }
  const rm = e.target.closest('[data-rm]'); if (rm) { removeSong(rm.dataset.rm); return; }
  if (e.target.closest('#removedBtn')) { showRemoved(); return; }
  const r = e.target.closest('.row.song');
  if (r) { const i = state.list.findIndex(s => s.id === r.dataset.id); player.playList(state.list, i); }
});
document.addEventListener('input', e => {
  if (e.target.dataset.list) { listQuery[e.target.dataset.list] = e.target.value; renderFacets(); }
});
let qt; $('#q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { state.q = e.target.value.trim().toLowerCase(); state.shown = 100; render(); }, 150); });
$('#compMore').onclick = () => { showAllComposers = !showAllComposers; renderComposers(); };
$('#sort').onchange = e => { state.sort = e.target.value; render(); };
$('#clearAll').onclick = () => { FACETS.filter(f => !f.home).forEach(f => state.sel[f.key].clear()); render(); };
$('#more').onclick = () => { state.shown += 200; renderRows(); render(); };
$('#playAll').onclick = () => player.playList(state.list, 0);
$('#shuffle').onclick = () => { const L = [...state.list]; for (let i = L.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [L[i], L[j]] = [L[j], L[i]]; } player.playList(L, 0); };
$('#surprise').onclick = () => {
  const pool = state.songs.filter(s => s.views); if (!pool.length) return;
  const s = pool[Math.random() * pool.length | 0];
  const picks = [['composer', s.composer], ['hero', s.hero], ['heroine', s.heroine], ['mood', s.mood], ['year', String(s.year)]].filter(x => x[1]);
  FACETS.forEach(f => state.sel[f.key].clear()); state.view = ''; state.sort = 'pop';
  picks.sort(() => Math.random() - .5).slice(0, 2).forEach(([k, v]) => state.sel[k].add(v));
  state.q = ''; $('#q').value = ''; render(); toast('New mix: ' + title());
};
/* left filter panel: a drawer on phones, a column on wider screens. Hidden until opened, then remembered */
const filtersEl = $('#filters'), scrim = $('#scrim'), layoutEl = $('.layout'), mq = matchMedia('(max-width:860px)');
const setCollapsed = c => { layoutEl.classList.toggle('collapsed', c); localStorage.setItem('risuto.filtersOpen', c ? '' : '1'); syncFiltBtn(); };
const syncFiltBtn = () => $('#openFilters').setAttribute('aria-expanded', String(mq.matches ? filtersEl.classList.contains('open') : !layoutEl.classList.contains('collapsed')));
layoutEl.classList.toggle('collapsed', !localStorage.getItem('risuto.filtersOpen'));
const closeF = () => { filtersEl.classList.remove('open'); scrim.hidden = true; syncFiltBtn(); };
$('#openFilters').onclick = () => {
  if (mq.matches) { filtersEl.classList.add('open'); scrim.hidden = false; syncFiltBtn(); }
  else setCollapsed(!layoutEl.classList.contains('collapsed'));
};
$('#closeFilters').onclick = () => mq.matches ? closeF() : setCollapsed(true);
scrim.onclick = closeF; mq.addEventListener('change', () => { closeF(); syncFiltBtn(); }); syncFiltBtn();
$('#favAlbum').onclick = () => {
  const c = [...state.sel.composer][0], m = [...state.sel.mood][0], i = albumIndex(c, m);
  if (i >= 0) { const a = lib.albums.splice(i, 1)[0]; saveLib(); render(); toast(`Removed album ${c} · ${m}`, {label:'Undo', run:() => { lib.albums.splice(i, 0, a); saveLib(); render(); }}); }
  else { lib.albums.push({composer:c, mood:m}); saveLib(); render(); toast(`Saved album ${c} · ${m}`); }
};
document.addEventListener('keydown', e => {
  if (e.target.matches('input,select,textarea')) return;
  if (e.key === '/') { e.preventDefault(); $('#q').focus(); }
  else if (e.key === ' ' && player.current) { e.preventDefault(); player.toggle(); }
  else if (e.key === 'n') player.next(); else if (e.key === 'p') player.prev();
  else if (e.key === 'l' && player.current) toggleLike(player.current.id);
});
function toast(msg, action) {
  const t = $('#toast'); t.textContent = msg;
  if (action) { const b = document.createElement('button'); b.textContent = action.label; b.onclick = () => { t.classList.remove('show'); action.run(); }; t.append(b); }
  t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), action ? 6000 : 2600);
}

/* ---------- remove songs you don't like ---------- */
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
/* ---------- liked songs and playlists ---------- */
function toggleLike(id) {
  const s = byId(id); if (!s) return;
  const i = lib.liked.indexOf(id);
  if (i >= 0) { lib.liked.splice(i, 1); saveLib(); render(); toast(`Removed "${s.title}" from Liked songs`, {label:'Undo', run:() => { lib.liked.splice(i, 0, id); saveLib(); render(); }}); }
  else { lib.liked.unshift(id); saveLib(); render(); toast(`Added "${s.title}" to Liked songs`); }
}
function updatePlayerLike() {
  const b = $('#pLike'), on = !!(player.current && isLiked(player.current.id));
  b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', on ? 'Unlike' : 'Like'); b.title = on ? 'Remove from Liked songs' : 'Add to Liked songs';
}
/* playlists are saved in the signed-in user's account; the list on screen updates right away */
const savePl = p => RisutoAccount.savePlaylist(p).catch(() => {});
function needSignIn(why) { if (state.user) return false; signInDialog(why); return true; }
function removeFromPlaylist(id) {
  const v = viewInfo(); if (!v || v.kind !== 'pl') return;
  const i = v.pl.songs.indexOf(id); if (i < 0) return;
  v.pl.songs.splice(i, 1); savePl(v.pl); render();
  const s = byId(id); toast(`Removed "${s ? s.title : 'song'}" from ${v.pl.name}`, {label:'Undo', run:() => { v.pl.songs.splice(i, 0, id); savePl(v.pl); render(); }});
}
const cleanName = n => String(n || '').trim().replace(/\s+/g, ' ').slice(0, 60);
function createPlaylist(name, songs) { const p = {id:RisutoAccount.newPlaylistId(), name, songs:songs || [], created:Date.now()}; lib.playlists.push(p); savePl(p); return p; }
function addToPlaylistDialog(id) {
  const s = byId(id); if (!s) return;
  if (needSignIn('Sign in to make playlists. They are saved to your account, so they are on every device you use.')) return;
  dialog(`<h2>Add to playlist</h2><p><b>${esc(s.title)}</b> · ${esc(s.movie)} ${s.year}</p>
    <div class="pl-pick">${lib.playlists.map(p => { const has = p.songs.includes(id); return `<button type="button" class="pl-opt" data-pltoggle="${esc(p.id)}" data-song="${id}" aria-pressed="${has}">${disc(p.name)}<span class="pl-name">${esc(p.name)}<span class="s">${p.songs.length} ${p.songs.length === 1 ? 'song' : 'songs'}</span></span><span class="pl-state">${has ? 'Added' : 'Add'}</span></button>`; }).join('') || '<p class="s">You have no playlists yet. Make one below.</p>'}</div>
    <div class="pl-new"><input id="plName" maxlength="60" placeholder="New playlist name" aria-label="New playlist name" autocomplete="off"><button type="button" class="btn solid sm" id="plCreate" data-song="${id}">Create and add</button></div>`);
  if (!lib.playlists.length) setTimeout(() => $('#plName') && $('#plName').focus(), 30);
}
function newPlaylistDialog() {
  if (needSignIn('Sign in to make playlists. They are saved to your account, so they are on every device you use.')) return;
  dialog(`<h2>New playlist</h2><p>Give it a name. Then press the plus on any song to add it.</p>
    <div class="pl-new"><input id="plName" maxlength="60" placeholder="Playlist name" aria-label="Playlist name" autocomplete="off"><button type="button" class="btn solid sm" id="plCreate">Create</button></div>`);
  setTimeout(() => $('#plName') && $('#plName').focus(), 30);
}
function renamePlaylistDialog() {
  const v = viewInfo(); if (!v || v.kind !== 'pl') return;
  dialog(`<h2>Rename playlist</h2><div class="pl-new"><input id="plName" maxlength="60" value="${esc(v.pl.name)}" aria-label="Playlist name" autocomplete="off"><button type="button" class="btn solid sm" id="plSaveName">Save</button></div>`);
  setTimeout(() => { const i = $('#plName'); if (i) { i.focus(); i.select(); } }, 30);
}
function deletePlaylistDialog() {
  const v = viewInfo(); if (!v || v.kind !== 'pl') return;
  dialog(`<h2>Delete "${esc(v.pl.name)}"?</h2><p>The playlist and its list of ${v.pl.songs.length} ${v.pl.songs.length === 1 ? 'song' : 'songs'} will be removed from your account. The songs stay in Risuto.</p><p><button type="button" class="btn solid" id="plDelYes">Delete playlist</button></p>`);
}
function dialogAction(e) {
  const t = e.target;
  const tg = t.closest('[data-pltoggle]');
  if (tg) {
    const p = playlistById(tg.dataset.pltoggle), id = tg.dataset.song; if (!p) return;
    const i = p.songs.indexOf(id); i >= 0 ? p.songs.splice(i, 1) : p.songs.push(id); savePl(p);
    tg.setAttribute('aria-pressed', String(i < 0)); tg.querySelector('.pl-state').textContent = i < 0 ? 'Added' : 'Add';
    tg.querySelector('.pl-name .s').textContent = `${p.songs.length} ${p.songs.length === 1 ? 'song' : 'songs'}`;
    render(); return true;
  }
  if (t.closest('#plCreate')) {
    const name = cleanName($('#plName').value); if (!name) { $('#plName').focus(); return true; }
    const id = t.closest('#plCreate').dataset.song, p = createPlaylist(name, id ? [id] : []);
    if (id) { const s = byId(id); toast(`Added "${s.title}" to ${name}`); $('#dlg').close(); render(); }
    else { $('#dlg').close(); openView('pl:' + p.id); toast(`Made playlist ${name}`); }
    return true;
  }
  if (t.closest('#plSaveName')) {
    const v = viewInfo(), name = cleanName($('#plName').value); if (!v || !name) return true;
    v.pl.name = name; savePl(v.pl); $('#dlg').close(); render(); return true;
  }
  if (t.closest('#plDelYes')) {
    const v = viewInfo(); if (!v) return true;
    const i = lib.playlists.indexOf(v.pl), p = v.pl; lib.playlists.splice(i, 1); RisutoAccount.deletePlaylist(p.id).catch(() => {}); $('#dlg').close(); openView('');
    toast(`Deleted ${p.name}`, {label:'Undo', run:() => { lib.playlists.splice(i, 0, p); savePl(p); openView('pl:' + p.id); }});
    return true;
  }
  return false;
}
$('#dlg').addEventListener('click', e => { if (dialogAction(e)) e.preventDefault(); });
$('#dlg').addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'plName') { e.preventDefault(); const b = $('#plCreate') || $('#plSaveName'); if (b) b.click(); }
});
$('#pLike').onclick = () => player.current && toggleLike(player.current.id);
$('#credits').onclick = () => dialog(`<h2>Photo credits</h2><p>Composer photos come from Wikimedia Commons. They are cropped, and shown in black and white until picked.</p>
  <ul class="credits">${Object.entries(photos).map(([n, p]) => `<li><b>${esc(n)}</b>: <a href="${esc(p.source)}" target="_blank" rel="noopener">photo</a> by ${esc(p.by)}, <a href="${esc(p.licenceUrl)}" target="_blank" rel="noopener">${esc(p.licence)}</a></li>`).join('')}</ul>`);
$('#pAdd').onclick = () => player.current && addToPlaylistDialog(player.current.id);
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
function signInDialog(why) {
  const can = window.RisutoAccount && RisutoAccount.available();
  dialog(`<h2>Sign in to Risuto</h2>
  <p>${esc(why || 'Make playlists, and keep your liked songs, albums and settings on every device. Risuto works without an account too.')}</p>
  ${can ? `<button class="btn solid wide" type="button" id="gIn">Continue with Google</button>
  <div class="or"><span>or</span></div>
  <div class="email-row"><input type="email" id="emIn" placeholder="you@example.com" autocomplete="email" aria-label="Email address"><button class="btn ghost" type="button" id="emGo">Email me a link</button></div>
  <p class="s" id="emMsg">We'll email you a link that signs you in. No password needed.</p>` : '<p><b>Sign-in is not available right now.</b> Please try again later.</p>'}
  <p class="s">By signing in you agree to our <a href="privacy.html">privacy policy</a>.</p>
  ${why ? '' : spotifyBlock()}`);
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
  <div class="stats"><div><b>${lib.liked.length}</b><span>liked</span></div><div><b>${lib.albums.length}</b><span>albums</span></div><div><b>${lib.playlists.length}</b><span>playlists</span></div><div><b>${hidden.size}</b><span>removed</span></div></div>
  <p>Your playlists, likes, albums, removed songs and settings are saved to your account and sync across devices.</p>
  <p><button class="btn ghost" type="button" id="outBtn">Sign out</button></p>
  ${spotifyBlock()}
  <div class="dlg-sec"><h3>Delete account</h3><p>Removes your account and everything saved in it, including your playlists. This can't be undone.</p><button class="btn danger" type="button" id="delBtn">Delete my account</button></div>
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

/* ---------- account data in and out ---------- */
function applyData(d) {
  hidden.clear(); (d.hidden || []).forEach(x => hidden.add(x)); localStorage.setItem('risuto.hidden', JSON.stringify([...hidden]));
  lib.liked = [...(d.liked || [])]; lib.albums = (d.albums || []).filter(a => a && a.composer && a.mood);
  localStorage.setItem(LIB_KEY, JSON.stringify({liked: lib.liked, albums: lib.albums}));
  if (d.theme) applyTheme(d.theme);
  if (d.src && d.src !== state.src && (d.src === 'youtube' || RisutoSpotify.ready())) { state.src = d.src; localStorage.setItem('risuto.src', d.src); document.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-checked', String(x.dataset.src === d.src))); }
  if (state.songs.length) render();
}
const accountHooks = {
  toast,
  askEmail,
  localData: () => ({theme: themeSel.value, src: state.src, hidden: [...hidden], liked: lib.liked, albums: lib.albums}),
  onUser: (u, data) => {
    const wasIn = !!state.user; authKnown = true; plLoaded = false;
    state.user = u; updateAccount();
    if (u && data) { applyData(data); if (u.fresh) toast(`Signed in as ${u.name}`); }
    if (!u && wasIn) {
      // Signed out: clear this device so the next person starts fresh. Everything stays in the account.
      lib.playlists = []; applyData({hidden: [], liked: [], albums: []}); toast('Signed out. Your songs and playlists are saved in your account.');
    }
    if (state.songs.length) render();
  },
  onRemote: d => applyData(d),
  onPlaylists: list => { if (list) lib.playlists = list; plLoaded = true; if (state.songs.length) render(); }
};

/* ---------- player ---------- */
const player = {
  queue: [], i: -1, current: null, yt: null, ytReady: false, pending: null, timer: null,
  playList(list, i) { if (!list.length) return; this.queue = list.slice(); this.play(i); },
  play(i) {
    if (i < 0 || i >= this.queue.length) return;
    this.i = i; const s = this.current = this.queue[i];
    $('#player').hidden = false; document.body.style.setProperty('--player-h', '84px');
    updatePlayerLike(); $('#pTitle').textContent = s.title; $('#pSub').textContent = `${s.movie} · ${(s.singers||[]).join(', ')}`;
    document.querySelectorAll('.row.song').forEach(r => r.classList.toggle('playing', r.dataset.id === s.id));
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
$('#pHide').onclick = () => player.current && removeSong(player.current.id); $('#prev').onclick = () => player.prev();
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
