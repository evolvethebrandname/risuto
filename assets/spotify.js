/* Spotify Premium playback inside Risuto (Web Playback SDK + PKCE sign-in). Never links out to Spotify. */
window.RisutoSpotify = (() => {
  const SCOPES = 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state';
  const KEY = 'risuto.spotify';
  let clientId = '', hooks = {}, tok = null, device = null, sdk = null, me = null, last = {pos:0, dur:0, paused:true}, cache = {};
  try { cache = JSON.parse(localStorage.getItem('risuto.spcache') || '{}'); } catch (e) {}
  const redirect = () => location.origin + location.pathname;
  const save = () => tok ? localStorage.setItem(KEY, JSON.stringify(tok)) : localStorage.removeItem(KEY);
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');

  async function login() {
    if (!clientId) return hooks.toast && hooks.toast('Spotify is not set up on this site yet');
    const v = b64(crypto.getRandomValues(new Uint8Array(48)));
    localStorage.setItem('risuto.pkce', v);
    const ch = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
    const p = new URLSearchParams({client_id: clientId, response_type: 'code', redirect_uri: redirect(), code_challenge_method: 'S256', code_challenge: ch, scope: SCOPES, state: location.hash.slice(1)});
    location.href = 'https://accounts.spotify.com/authorize?' + p;
  }
  async function tokenCall(body) {
    const r = await fetch('https://accounts.spotify.com/api/token', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({client_id: clientId, ...body})});
    if (!r.ok) throw new Error('token');
    const j = await r.json();
    tok = {access: j.access_token, refresh: j.refresh_token || (tok && tok.refresh), exp: Date.now() + (j.expires_in - 60) * 1000}; save();
  }
  async function access() {
    if (!tok) return null;
    if (Date.now() > tok.exp) { try { await tokenCall({grant_type: 'refresh_token', refresh_token: tok.refresh}); } catch (e) { tok = null; save(); return null; } }
    return tok.access;
  }
  async function api(path, opt = {}) {
    const a = await access(); if (!a) throw new Error('signed out');
    const r = await fetch('https://api.spotify.com/v1' + path, {...opt, headers: {Authorization: 'Bearer ' + a, 'Content-Type': 'application/json'}});
    if (r.status === 204) return null;
    if (!r.ok) throw new Error('api ' + r.status);
    return r.json().catch(() => null);
  }
  function loadSDK() {
    return new Promise(res => {
      window.onSpotifyWebPlaybackSDKReady = () => {
        sdk = new Spotify.Player({name: 'Risuto', volume: 0.8, getOAuthToken: cb => access().then(cb)});
        sdk.addListener('ready', ({device_id}) => { device = device_id; res(true); });
        sdk.addListener('not_ready', () => { device = null; });
        sdk.addListener('account_error', () => { hooks.toast && hooks.toast('Spotify playback needs a Premium account'); res(false); });
        sdk.addListener('authentication_error', () => { tok = null; save(); res(false); });
        sdk.addListener('player_state_changed', s => {
          if (!s) return;
          const ended = s.paused && s.position === 0 && !last.paused && last.dur && last.pos > last.dur - 4000;
          last = {pos: s.position, dur: s.duration, paused: s.paused, t: Date.now()};
          if (ended) document.getElementById('next').click();
        });
        sdk.connect();
      };
      const s = document.createElement('script'); s.src = 'https://sdk.scdn.co/spotify-player.js'; document.head.appendChild(s);
    });
  }
  async function init(id, h) {
    clientId = id || ''; hooks = h || {};
    try { tok = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { tok = null; }
    const q = new URLSearchParams(location.search);
    if (q.get('code') && clientId) {
      try { await tokenCall({grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirect(), code_verifier: localStorage.getItem('risuto.pkce') || ''}); localStorage.setItem('risuto.src', 'spotify'); }
      catch (e) { hooks.toast && hooks.toast('Spotify sign-in failed, please try again'); }
      history.replaceState(null, '', location.pathname + (q.get('state') ? '#' + q.get('state') : ''));
    }
    if (!tok || !clientId) return;
    try {
      me = await api('/me');
      if (me.product !== 'premium') { hooks.toast && hooks.toast('Spotify Free can’t play inside other apps. Using YouTube.'); return; }
      if (await loadSDK()) hooks.onReady && hooks.onReady();
    } catch (e) { tok = null; save(); }
  }
  const norm = s => (s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  async function find(song) {
    if (song.spotifyId) return song.spotifyId;
    if (cache[song.id] !== undefined) return cache[song.id];
    const tries = [`track:${song.title} album:${song.movie}`, `${song.title} ${song.movie}`, `${song.title} ${song.composer || ''}`];
    for (const q of tries) {
      const j = await api('/search?type=track&limit=10&market=from_token&q=' + encodeURIComponent(q)).catch(() => null);
      const items = (j && j.tracks && j.tracks.items) || [];
      const t = norm(song.title), m = norm(song.movie);
      const best = items.find(x => norm(x.album.name).includes(m) && norm(x.name).includes(t.split(' ')[0])) || items.find(x => norm(x.album.name).includes(m));
      if (best) { cache[song.id] = best.uri; localStorage.setItem('risuto.spcache', JSON.stringify(cache)); return best.uri; }
    }
    cache[song.id] = null; localStorage.setItem('risuto.spcache', JSON.stringify(cache)); return null;
  }
  async function play(song) {
    try {
      const uri = await find(song); if (!uri) return false;
      await api('/me/player/play?device_id=' + device, {method: 'PUT', body: JSON.stringify({uris: [uri]})});
      return true;
    } catch (e) { return false; }
  }
  function connectDialog(show) {
    if (!clientId) {
      show(`<h2>Spotify isn't switched on yet</h2><p>The site owner needs to add a Spotify Client ID in <code>config.js</code>. Until then, every song plays from YouTube.</p>`);
      return;
    }
    show(`<h2>Play with Spotify</h2><p>Songs play right here in Risuto. This needs a <b>Spotify Premium</b> account; Spotify doesn't allow Free accounts to play inside other apps.</p><p><button class="btn solid" type="button" id="spGo">Connect Spotify</button></p>`);
    document.getElementById('spGo').onclick = login;
  }
  return {
    init, login, play, connectDialog,
    logout() { tok = null; save(); if (sdk) sdk.disconnect(); device = null; },
    ready: () => !!(tok && device),
    name: () => me && me.display_name,
    toggle: async () => { if (!sdk) return false; await sdk.togglePlay(); const s = await sdk.getCurrentState(); return s ? !s.paused : false; },
    seek: f => sdk && last.dur && sdk.seek(f * last.dur),
    state: () => { const pos = last.paused ? last.pos : last.pos + (Date.now() - (last.t || Date.now())); return {pos: pos / 1000, dur: last.dur / 1000, paused: !!last.paused}; }
  };
})();
