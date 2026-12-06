/* Risuto accounts: Firebase sign-in (Google or email link) + one Firestore record per user.
   Signing in is optional. The rest of the app talks to this file only through window.RisutoAccount. */
(() => {
const VER = '13.4.0';
const CDN = `https://www.gstatic.com/firebasejs/${VER}`;
const FIELDS = ['theme', 'src', 'hidden', 'liked'];
let fresh = false, fb = null, auth = null, db = null, user = null, hooks = {}, unsub = null, pending = null, timer = null, ready = false;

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
  history.replaceState(null, '', location.pathname + location.hash);
}
async function signOut() { await flush(); await fb.signOut(auth); }

async function deleteAccount() {
  if (!user) return;
  const u = user;
  if (unsub) { unsub(); unsub = null; }
  clearTimeout(timer); pending = null;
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
    liked: [...new Set([...(remote.liked || []), ...(local.liked || [])])]
  };
  hooks.onUser && hooks.onUser({...profile(u), fresh}, merged); fresh = false;
  const changed = FIELDS.some(k => JSON.stringify(merged[k]) !== JSON.stringify(remote[k]));
  if (changed) await write(merged, !remote.createdAt);
  // Live updates from the user's other devices.
  unsub = fb.onSnapshot(ref, snap => {
    if (snap.metadata.hasPendingWrites || !snap.exists()) return;
    const d = snap.data();
    hooks.onRemote && hooks.onRemote({theme: d.theme, src: d.src, hidden: d.hidden || [], liked: d.liked || []});
  }, e => console.warn('Risuto: live sync stopped', e));
}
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
  available: () => ready,
  user: () => user && profile(user)
};
})();
