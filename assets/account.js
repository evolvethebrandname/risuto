/* Risuto accounts: Firebase sign-in (Google or email link) + one Firestore record per user.
   Signing in is optional. The rest of the app talks to this file only through window.RisutoAccount. */
(() => {
const VER = '13.4.0';
const CDN = `https://www.gstatic.com/firebasejs/${VER}`;
const FIELDS = ['theme', 'src', 'hidden', 'liked', 'albums'];
let plUnsub = null, fresh = false, fb = null, auth = null, db = null, user = null, hooks = {}, unsub = null, pending = null, timer = null, ready = false;

async function init(config, h) {
  hooks = h || {};
  if (!config || !config.apiKey) { hooks.onUser && hooks.onUser(null); return; }
  try {
    const [app, a, f] = await Promise.all([import(`${CDN}/firebase-app.js`), import(`${CDN}/firebase-auth.js`), import(`${CDN}/firebase-firestore.js`)]);
    fb = {...app, ...a, ...f};
    const appInst = fb.initializeApp(config);
    auth = fb.getAuth(appInst); db = fb.getFirestore(appInst);
    // Local testing against the Firebase emulators: open http://localhost:8000/?emulator
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('emulator')) {
      fb.connectAuthEmulator(auth, 'http://127.0.0.1:9099', {disableWarnings: true});
      fb.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    }
    ready = true;
    await finishEmailLink();
    fb.onAuthStateChanged(auth, u => onAuth(u));
  } catch (e) {
    console.warn('Risuto: sign-in unavailable', e);
    hooks.onUser && hooks.onUser(null);
  }
}

/* ---------- signing in ---------- */
async function signInGoogle() {
  const p = new fb.GoogleAuthProvider(); p.setCustomParameters({prompt: 'select_account'});
  fresh = true;
  try { await fb.signInWithPopup(auth, p); } catch (e) { fresh = false; throw e; }
}
async function sendLink(email) {
  const url = location.origin + location.pathname;
  await fb.sendSignInLinkToEmail(auth, email, {url, handleCodeInApp: true});
  localStorage.setItem('risuto.emailForSignIn', email);
}
async function finishEmailLink() {
  if (!fb.isSignInWithEmailLink(auth, location.href)) return;
  let email = localStorage.getItem('risuto.emailForSignIn');
  if (!email && hooks.askEmail) email = await hooks.askEmail();
  if (!email) return;
  try {
    fresh = true;
    await fb.signInWithEmailLink(auth, email, location.href);
    localStorage.removeItem('risuto.emailForSignIn');
  } catch (e) { hooks.toast && hooks.toast(friendly(e)); }
  // Drop the sign-in code from the address bar (keeping ?emulator when testing locally).
  history.replaceState(null, '', location.pathname + (new URLSearchParams(location.search).has('emulator') ? '?emulator' : '') + location.hash);
}
async function signOut() { await flush(); await fb.signOut(auth); }

async function deleteAccount() {
  if (!user) return;
  const u = user;
  if (unsub) { unsub(); unsub = null; }
  if (plUnsub) { plUnsub(); plUnsub = null; }
  clearTimeout(timer); pending = null;
  const pls = await fb.getDocs(fb.collection(db, 'users', u.uid, 'playlists'));
  await Promise.all(pls.docs.map(d => fb.deleteDoc(d.ref)));
  await fb.deleteDoc(fb.doc(db, 'users', u.uid));
  try {
    await fb.deleteUser(u);
  } catch (e) {
    if (e.code !== 'auth/requires-recent-login') throw e;
    // Firebase asks for a fresh sign-in before deleting an account.
    if (u.providerData.some(p => p.providerId === 'google.com')) { await fb.reauthenticateWithPopup(u, new fb.GoogleAuthProvider()); }
    else throw new Error('For safety, sign out, sign in again with your email link, then delete.');
    await fb.deleteUser(u);
  }
}

/* ---------- the user's record: users/{uid} ---------- */
async function onAuth(u) {
  if (unsub) { unsub(); unsub = null; }
  if (plUnsub) { plUnsub(); plUnsub = null; }
  user = u;
  if (!u) { hooks.onUser && hooks.onUser(null); return; }
  const ref = fb.doc(db, 'users', u.uid);
  let remote = {};
  try { const snap = await fb.getDoc(ref); remote = snap.exists() ? snap.data() : {}; }
  catch (e) { console.warn('Risuto: could not read your data', e); }
  const local = hooks.localData ? hooks.localData() : {};
  // Merge: lists are combined, settings from the account win when it has them.
  const merged = {
    theme: remote.theme || local.theme || 'midnight',
    src: remote.src || local.src || 'youtube',
    hidden: [...new Set([...(remote.hidden || []), ...(local.hidden || [])])],
    liked: [...new Set([...(remote.liked || []), ...(local.liked || [])])],
    albums: mergeAlbums(remote.albums, local.albums)
  };
  hooks.onUser && hooks.onUser({...profile(u), fresh}, merged); fresh = false;
  const changed = FIELDS.some(k => JSON.stringify(merged[k]) !== JSON.stringify(remote[k]));
  if (changed) await write(merged, !remote.createdAt);
  // Live updates from the user's other devices.
  unsub = fb.onSnapshot(ref, snap => {
    if (snap.metadata.hasPendingWrites || !snap.exists()) return;
    const d = snap.data();
    hooks.onRemote && hooks.onRemote({theme: d.theme, src: d.src, hidden: d.hidden || [], liked: d.liked || [], albums: d.albums || []});
  }, e => console.warn('Risuto: live sync stopped', e));
  // Playlists live in users/{uid}/playlists/{id}, one record each, and need an account.
  plUnsub = fb.onSnapshot(fb.collection(db, 'users', u.uid, 'playlists'), snap => {
    const list = snap.docs.map(d => ({id: d.id, name: d.get('name') || 'Playlist', songs: d.get('songs') || [], created: d.get('created') || 0}));
    list.sort((a, b) => a.created - b.created);
    hooks.onPlaylists && hooks.onPlaylists(list);
  }, e => { console.warn('Risuto: playlists unavailable', e); hooks.onPlaylists && hooks.onPlaylists(null); hooks.toast && hooks.toast("Couldn't load your playlists. Try reloading."); });
}
function mergeAlbums(a, b) {
  const out = [], seen = new Set();
  for (const x of [...(a || []), ...(b || [])]) { const k = x && x.composer + '|' + x.mood; if (x && !seen.has(k)) { seen.add(k); out.push({composer: x.composer, mood: x.mood}); } }
  return out;
}

/* ---------- playlists ---------- */
function plRef(id) { return fb.doc(db, 'users', user.uid, 'playlists', id); }
async function plWrite(fn, what) {
  if (!user) throw new Error('Sign in to use playlists.');
  try { await fn(); }
  catch (e) { console.warn('Risuto: playlist ' + what + ' failed', e); hooks.toast && hooks.toast(`Couldn't ${what} the playlist. Please try again.`); throw e; }
}
function newPlaylistId() { return user ? fb.doc(fb.collection(db, 'users', user.uid, 'playlists')).id : ''; }
const savePlaylist = p => plWrite(() => fb.setDoc(plRef(p.id), {name: p.name, songs: p.songs, created: p.created, updatedAt: fb.serverTimestamp()}), 'save');
const deletePlaylist = id => plWrite(() => fb.deleteDoc(plRef(id)), 'delete');
function profile(u) {
  const name = u.displayName || (u.email || '').split('@')[0] || 'You';
  return {uid: u.uid, name, email: u.email || '', photo: u.photoURL || '', google: u.providerData.some(p => p.providerId === 'google.com')};
}
async function write(data, first) {
  if (!user) return;
  const body = {...data, name: profile(user).name, updatedAt: fb.serverTimestamp()};
  if (first) body.createdAt = fb.serverTimestamp();
  try { await fb.setDoc(fb.doc(db, 'users', user.uid), body, {merge: true}); }
  catch (e) { console.warn('Risuto: could not save', e); hooks.toast && hooks.toast("Couldn't save to your account. Changes are kept on this device."); }
}
// Called by the app on every change; writes are grouped so quick clicks cost one write.
function save(data) {
  if (!user) return;
  pending = {...(pending || {}), ...data};
  clearTimeout(timer); timer = setTimeout(flush, 800);
}
async function flush() {
  clearTimeout(timer);
  if (!pending || !user) return;
  const d = pending; pending = null;
  await write(d, false);
}
addEventListener('pagehide', () => { if (pending) flush(); });

function friendly(e) {
  const c = (e && e.code) || '';
  if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') return '';
  if (c === 'auth/popup-blocked') return 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.';
  if (c === 'auth/invalid-email') return "That email address doesn't look right.";
  if (c === 'auth/invalid-action-code' || c === 'auth/expired-action-code') return 'That sign-in link has expired or was already used. Ask for a new one.';
  if (c === 'auth/unauthorized-domain') return "Sign-in isn't allowed from this address yet.";
  if (c === 'auth/network-request-failed') return 'No connection. Check your internet and try again.';
  return (e && e.message) || 'Something went wrong. Please try again.';
}

window.RisutoAccount = {
  init, signInGoogle, sendLink, signOut, deleteAccount, save, flush, friendly,
  newPlaylistId, savePlaylist, deletePlaylist,
  available: () => ready,
  user: () => user && profile(user)
};
})();
