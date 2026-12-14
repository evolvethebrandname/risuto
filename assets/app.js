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
const state = {songs:[], sel:{}, q:'', sort:'pop', src:'youtube', shown:100, list:[]};
FACETS.forEach(f => state.sel[f.key] = new Set());
const listQuery = {};
/* songs the user removed ("Not for me"), kept only in this browser */
const hidden = new Set(JSON.parse(localStorage.getItem('risuto.hidden') || '[]'));
const saveHidden = () => localStorage.setItem('risuto.hidden', JSON.stringify([...hidden]));

/* ---------- theme ---------- */
const themeSel = $('#theme');
const savedTheme = localStorage.getItem('risuto.theme') || 'midnight';
document.documentElement.dataset.theme = savedTheme; themeSel.value = savedTheme;
themeSel.onchange = () => { document.documentElement.dataset.theme = themeSel.value; localStorage.setItem('risuto.theme', themeSel.value); };

/* ---------- data ---------- */
async function load() {
  const years = CFG.years || [];
  const parts = await Promise.all(years.map(y => fetch(`data/songs-${y}.json`).then(r => r.ok ? r.json() : []).catch(() => [])));
  state.songs = parts.flat();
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
  box.innerHTML = FACETS.map(f => {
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
  let t = parts.length ? parts.join(' · ') : (state.q ? `Results for "${state.q}"` : 'All popular songs');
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
  if (!L.length) { rows.innerHTML = '<div class="empty"><b>No songs match all of these</b>Remove a filter above, or try Surprise me.</div>'; $('#more').hidden = true; return; }
  const cur = player.current && player.current.id;
  rows.innerHTML = L.slice(0, state.shown).map((s,i) => `<div class="row song ${s.id===cur?'playing':''}" role="row" data-id="${s.id}">
    <button class="idx" aria-label="Play ${esc(s.title)}"><span>${i+1}</span><svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z" fill="currentColor"/></svg></button>
    <div style="min-width:0"><span class="t">${esc(s.title)}${s.mood ? `<span class="mood">${esc(s.mood)}</span>` : ''}</span><span class="s">${esc((s.singers||[]).join(', ') || 'Unknown singers')}<span class="d-only"> · ${esc(s.composer || 'Unknown composer')}</span><span class="m-only"> · ${esc(s.movie)} ${s.year}</span></span></div>
    <span class="c-movie"><b>${esc(s.movie)}</b></span>
    <span class="c-cast">${esc(s.hero || 'Unknown hero')}, ${esc(s.heroine || 'Unknown heroine')}</span>
    <span class="c-year">${s.year}</span>
    <span class="c-views">${fmtViews(s.views)}</span>
    <button class="rm" data-rm="${s.id}" aria-label="Remove ${esc(s.title)}" title="Not for me: remove this song"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`).join('');
  $('#more').hidden = L.length <= state.shown;
}
/* composer icons: ordered by total YouTube views of their songs, most popular first */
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
    return `<button class="comp" data-comp="${esc(name)}" aria-pressed="${on}" ${!n && !on ? 'data-empty' : ''} title="${esc(name)}: ${n} ${n === 1 ? 'song' : 'songs'}">
      <span class="comp-av" style="--h:${hue(name)}">${esc(monogram(name))}</span><span class="comp-name">${esc(name)}</span><span class="n">${n} ${n === 1 ? 'song' : 'songs'}</span></button>`;
  }).join('');
  $('#compMore').textContent = showAllComposers ? 'Show fewer' : `Show all ${composerOrder.length}`;
  $('#compMore').setAttribute('aria-expanded', String(showAllComposers));
}
function render() {
  state.list = filtered();
  renderFacets(); renderActive(); renderComposers();
  const t = title(); $('#plTitle').textContent = t; document.title = (t === 'All popular songs' ? '' : t + ' · ') + 'Risuto';
  const films = new Set(state.list.map(s => s.movie)).size;
  $('#plMeta').innerHTML = `${state.list.length.toLocaleString()} ${state.list.length === 1 ? "song" : "songs"} from ${films.toLocaleString()} ${films === 1 ? "film" : "films"}` + (hidden.size ? ` · <button class="link" id="removedBtn">Removed (${hidden.size})</button>` : '');
  $('#count').textContent = state.list.length > state.shown ? `Showing ${state.shown} of ${state.list.length.toLocaleString()}` : '';
  const main = ['film','composer','hero','heroine','singer','mood'].map(k => [...state.sel[k]].filter(v => v !== UNKNOWN)[0]).find(Boolean);
  const yrs = [...new Set([...state.sel.year, ...[...state.sel.film].map(f => (f.match(/\((\d{4})\)$/) || [])[1]).filter(Boolean)])].sort();
  $('#cover').innerHTML = esc(main || 'Risuto mix') + `<small>${esc(yrs.length ? (yrs.length > 1 ? yrs[0] + '–' + yrs[yrs.length-1] : yrs[0]) : '2003–2013')}</small>`;
  renderRows(); writeHash();
}

/* ---------- URL state (shareable links) ---------- */
function writeHash() {
  const p = new URLSearchParams();
  FACETS.forEach(f => { if (state.sel[f.key].size) p.set(f.key, [...state.sel[f.key]].join('|')); });
  if (state.q) p.set('q', state.q);
  if (state.sort !== 'pop') p.set('sort', state.sort);
  const h = p.toString(); history.replaceState(null, '', h ? '#' + h : location.pathname + location.search);
}
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  FACETS.forEach(f => { state.sel[f.key] = new Set((p.get(f.key) || '').split('|').filter(Boolean)); });
  state.q = (p.get('q') || '').toLowerCase(); $('#q').value = state.q;
  state.sort = p.get('sort') || 'pop'; $('#sort').value = state.sort;
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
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
$('#clearAll').onclick = () => { FACETS.forEach(f => state.sel[f.key].clear()); state.q = ''; $('#q').value = ''; render(); };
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
  state.src = src; localStorage.setItem('risuto.src', src);
  document.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-checked', String(x.dataset.src === src)));
  $('#pSrc').textContent = src === 'spotify' ? 'Spotify' : 'YouTube';
  updateAccount();
  if (player.current) player.play(player.i);
}
function updateAccount() {
  const a = $('#account');
  a.textContent = RisutoSpotify.ready() ? (RisutoSpotify.name() || 'Spotify connected') : 'Sign in';
}
$('#account').onclick = () => {
  const sp = RisutoSpotify.ready();
  dialog(`<h2>Sign in</h2>
  <p><b>YouTube</b> plays every song for free, no sign-in needed. Saving playlists to your YouTube account is coming later.</p>
  <p><b>Spotify</b> plays songs inside Risuto if you have Spotify Premium.</p>
  <p>${sp ? '<button class="btn ghost" type="button" id="spOut">Disconnect Spotify</button>' : '<button class="btn solid" type="button" id="spIn">Connect Spotify Premium</button>'}</p>
  <p><b>Apple Music</b> is coming soon.</p>`);
  const i = $('#spIn'), o = $('#spOut');
  if (i) i.onclick = () => RisutoSpotify.login();
  if (o) o.onclick = () => { RisutoSpotify.logout(); setSource('youtube'); $('#dlg').close(); };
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
load();
})();
