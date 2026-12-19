/* DISTRICT SCHOOL DATA — DEO (Male) Muzaffarabad. Offline-first client.
   Everything entered is saved on the phone first (outbox) and sent when internet is available. */
'use strict';

/* ---------------- storage (v4K) ----------------
   Small items (login, settings, entries waiting to be sent) stay in localStorage, whose 5 MB per website cannot be raised.
   Heavy offline copies (institutions, registers, timetables, marks, reports, dashboards) live in IndexedDB, whose allowance
   is set by the browser from the phone's disk (iOS 17+: up to about 60% of the disk). They are mirrored in memory as JSON text,
   so reading them stays instant and every read returns a fresh copy, as before. */
const BIG = k => /^(inst_|mk_|mkx_|rep_|dash_|impl_|reports_list)/.test(k) && !/^mk_ctx_/.test(k);
const STORE = {
  mem: {}, db: null, ok: false, MAXI: 40,
  open() { return new Promise(res => { try { const r = indexedDB.open('sds', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); r.onblocked = () => res(null); } catch (e) { res(null); } }); },
  tx(mode, fn) { return new Promise(res => { try { const t = STORE.db.transaction('kv', mode), st = t.objectStore('kv'); const out = fn(st); t.oncomplete = () => res(out && out.result); t.onerror = t.onabort = () => res(null); } catch (e) { res(null); } }); },
  async init() {
    // v4M.5: a slow phone may take more than a few seconds to open the large storage; wait longer, and try again in the background
    STORE.db = typeof indexedDB !== 'undefined' ? await Promise.race([STORE.open(), new Promise(r => setTimeout(() => r(null), 10000))]) : null;
    STORE.ok = !!STORE.db;
    if (!STORE.ok) { if (typeof indexedDB !== 'undefined') setTimeout(() => STORE.retry(), 5000); return; }
    await STORE.load();
  },
  async retry() { if (STORE.ok) return; const db = await Promise.race([STORE.open(), new Promise(r => setTimeout(() => r(null), 20000))]); if (!db) return;
    const kept = Object.assign({}, STORE.mem); STORE.db = db; STORE.ok = true; await STORE.load();
    for (const k of Object.keys(kept)) if (!(k in STORE.mem) || /^_s_/.test(k)) { STORE.mem[k] = kept[k]; await STORE.tx('readwrite', st => st.put(kept[k], k)); }
    STORE.session(); },
  async load() {
    await new Promise(res => { try { const t = STORE.db.transaction('kv', 'readonly'), cur = t.objectStore('kv').openCursor();
      cur.onsuccess = () => { const c = cur.result; if (c) { STORE.mem[c.key] = c.value; c.continue(); } else res(); }; cur.onerror = () => res(); } catch (e) { res(); } });
    // one-time move of heavy items from localStorage (older versions kept everything there)
    const moved = [];
    try { for (let i = 0; i < localStorage.length; i++) { const lk = localStorage.key(i); if (lk && lk.startsWith('sds_') && BIG(lk.slice(4))) moved.push(lk); } } catch (e) { }
    for (const lk of moved) { const v = localStorage.getItem(lk), k = lk.slice(4); if (v != null && !(k in STORE.mem)) { STORE.mem[k] = v; await STORE.tx('readwrite', st => st.put(v, k)); } }
    moved.forEach(lk => { try { localStorage.removeItem(lk); } catch (e) { } });
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persisted().then(p => p || navigator.storage.persist()); } catch (e) { }
  },
  /** v4M.5: the sign-in is also kept in the large storage, so a full small storage never signs the user out */
  SESS: ['token', 'user', 'emis', 'last_code', 'operator', 'boot'],
  keepSess(k, txt) { if (STORE.SESS.indexOf(k) < 0) return; STORE.mem['_s_' + k] = txt; if (STORE.ok) STORE.tx('readwrite', st => st.put(txt, '_s_' + k)); },
  dropSess(k) { delete STORE.mem['_s_' + k]; if (STORE.ok) STORE.tx('readwrite', st => st.delete('_s_' + k)); },
  session() { STORE.SESS.forEach(k => { const v = STORE.mem['_s_' + k]; if (v != null && (S[k] == null || S[k] === '')) { try { S[k] = JSON.parse(v); } catch (e) { } } }); },
  /** room in the small storage, freed in order: copies that can be downloaded again, then old error notes, then screen settings. Waiting entries and the sign-in are never touched. */
  relieve() { let n = STORE.freeLocal(); const drop = lk => { try { localStorage.removeItem(lk); n++; } catch (e) { } };
    try { const e = JSON.parse(localStorage.getItem('sds_errors') || '[]'); if (e.length > 50) localStorage.setItem('sds_errors', JSON.stringify(e.slice(-50))); } catch (e) { }
    const ks = []; try { for (let i = 0; i < localStorage.length; i++) ks.push(localStorage.key(i)); } catch (e) { }
    ks.filter(lk => (STORE.ok && lk === 'sds_boot') || /^sds_(reports_list|lru)$/.test(lk) || /^sds_(tt_|s_cls_|mk_ctx_|iband|inst_group|a_kind|il$)/.test(lk)).forEach(drop);
    return n; },
  /** sizes in the small storage, largest first (characters) */
  small() { const out = []; let total = 0; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i), n = (localStorage.getItem(k) || '').length + k.length; total += n; out.push([k.replace(/^sds_/, ''), n]); } } catch (e) { }
    return { total, top: out.sort((a, b) => b[1] - a[1]).slice(0, 5) }; },
  touch(k) { if (!/^inst_/.test(k)) return; const u = LS.get('lru', {}); u[k] = Date.now(); const keys = Object.keys(u).sort((a, b) => u[b] - u[a]);
    keys.slice(STORE.MAXI).forEach(x => { if (x !== 'inst_' + S.emis && x !== 'inst_' + (S.user && S.user.scope)) { delete u[x]; LS.del(x); } }); LS.set('lru', u); },
  /** heavy copies to clear first when space runs short (never the entries waiting to be sent) */
  freeLocal() { const ks = []; try { for (let i = 0; i < localStorage.length; i++) { const lk = localStorage.key(i); if (lk && lk.startsWith('sds_') && BIG(lk.slice(4))) ks.push(lk); } } catch (e) { }
    ks.forEach(lk => { try { localStorage.removeItem(lk); } catch (e) { } }); return ks.length; },
  async usage() { try { const e = await navigator.storage.estimate(); return e; } catch (e) { return null; } },
  /** every copy of data on this device (v4M): on sign-out, and when a different login signs in on the same device. Settings and the device tag stay. */
  async wipe() {
    try { await DIST.wipe(); } catch (e) { }   // v4N.4
    for (const k of Object.keys(STORE.mem)) LS.del(k);
    const ks = []; try { for (let i = 0; i < localStorage.length; i++) { const lk = localStorage.key(i); if (lk && lk.startsWith('sds_') && !/^sds_(operator|devtag|errors)$/.test(lk)) ks.push(lk); } } catch (e) { }
    ks.forEach(lk => { try { localStorage.removeItem(lk); } catch (e) { } });
    try { if (STORE.ok) await STORE.tx('readwrite', st => st.clear()); } catch (e) { } STORE.mem = {};
  },
  async clearCopies() { const keep = ['inst_' + S.emis, 'inst_' + (S.user && S.user.scope)];
    for (const k of Object.keys(STORE.mem)) if (keep.indexOf(k) < 0 && !/^_s_/.test(k)) LS.del(k); STORE.relieve(); LS.set('lru', {}); }
};
const LS = {
  get(k, d) {
    if (BIG(k) && (STORE.ok || k in STORE.mem)) { const v = STORE.mem[k]; try { return v != null ? JSON.parse(v) : d; } catch (e) { return d; } }
    try { const v = localStorage.getItem('sds_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  /** returns true when stored */
  set(k, v) {
    const txt = JSON.stringify(v);
    if (BIG(k) && STORE.ok) { STORE.mem[k] = txt; STORE.tx('readwrite', st => st.put(txt, k)); STORE.touch(k); return true; }
    // v4M.5: without the large storage, large copies stay in memory for this session and never fill the small storage
    if (BIG(k)) { STORE.mem[k] = txt; try { localStorage.removeItem('sds_' + k); } catch (e) { } return true; }
    STORE.keepSess(k, txt);
    try { localStorage.setItem('sds_' + k, txt); return true; } catch (e) {
      // space short: free what can be downloaded again (never the entries waiting to be sent, never the sign-in) and try once more
      STORE.relieve(); { try { localStorage.setItem('sds_' + k, txt); return true; } catch (e2) { } }
      if (STORE.SESS.indexOf(k) >= 0 && STORE.ok) return true;   // kept in the large storage
      toast('The app\'s offline space is full (not the phone\'s storage). Settings → Offline copies shows what fills it.');
      return false; } },
  del(k) { if (BIG(k)) { delete STORE.mem[k]; if (STORE.ok) STORE.tx('readwrite', st => st.delete(k)); } if (STORE.SESS.indexOf(k) >= 0) STORE.dropSess(k); try { localStorage.removeItem('sds_' + k); } catch (e) { } }
};
const S = { operator: LS.get('operator', ''), token: LS.get('token'), user: LS.get('user'), boot: LS.get('boot'), emis: LS.get('emis'), view: 'home', arg: null, stack: [] };

/* ---------------- helpers ---------------- */
const $ = s => document.querySelector(s);
/** son of / daughter of, from the gender recorded */
const rel = g => /^f/i.test(String(g || '')) ? 'd/o' : 's/o';
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };   // local date, not UTC
/* ---------- dates: typed dd-mm-yyyy (AJK convention), stored as yyyy-mm-dd ---------- */
const MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** show any value that starts with yyyy-mm-dd as dd-mm-yyyy (keeps a time part if present) */
const dmy = v => { v = v == null ? '' : String(v); const m = /^(\d{4})-(\d{2})-(\d{2})(.*)$/.exec(v); return m ? `${m[3]}-${m[2]}-${m[1]}${m[4]}` : v; };
const DT = {
  toIso(t) { const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(t); if (!m) return ''; const d = +m[1], mo = +m[2], y = +m[3];
    const x = new Date(Date.UTC(y, mo - 1, d)); return x.getUTCMonth() === mo - 1 && x.getUTCDate() === d && y >= 1900 && y <= 2100 ? `${m[3]}-${m[2]}-${m[1]}` : ''; },
  words(iso) { return iso ? `${Number(iso.slice(8, 10))} ${MONTHS_FULL[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : ''; },
  /** replace a native date picker with a typed box: 8 digits, dashes appear by themselves, the date is read back in words */
  enhance(el) {
    if (el.dataset.dt) return; el.dataset.dt = '1';
    const vis = document.createElement('input');
    vis.className = 'dtin'; vis.inputMode = 'numeric'; vis.placeholder = 'dd-mm-yyyy'; vis.autocomplete = 'off'; vis.maxLength = 10;
    vis.disabled = el.disabled; vis.readOnly = el.readOnly; vis.value = dmy(el.value);
    const w = document.createElement('small'); w.className = 'dtw';
    el.type = 'hidden'; el.after(vis, w);
    const show = () => { const t = vis.value, iso = DT.toIso(t);
      w.textContent = iso ? DT.words(iso) : t.length === 10 ? 'Not a valid date' : ''; w.classList.toggle('bad', t.length === 10 && !iso); };
    vis.addEventListener('input', () => {
      const g = vis.value.replace(/\D/g, '').slice(0, 8);
      vis.value = g.length > 4 ? `${g.slice(0, 2)}-${g.slice(2, 4)}-${g.slice(4)}` : g.length > 2 ? `${g.slice(0, 2)}-${g.slice(2)}` : g;
      const iso = DT.toIso(vis.value); if (el.value !== iso) { el.value = iso; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
      show();
    });
    show();
  },
  scan(root) { (root || document).querySelectorAll('input[type="date"]').forEach(DT.enhance); }
};
new MutationObserver(() => DT.scan(document.getElementById('app'))).observe(document.getElementById('app'), { childList: true, subtree: true });
const thisMonth = () => new Date().toISOString().slice(0, 7);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = m => m ? MONTHS[Number(m.slice(5)) - 1] + ' ' + m.slice(0, 4) : '';
function recentMonths(n) { const o = []; const d = new Date(); d.setDate(1); for (let k = 0; k < n; k++) { o.push(d.toISOString().slice(0, 7)); d.setMonth(d.getMonth() - 1); } return o; }
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2600); }
function opts(list, sel, blank) {
  return (blank !== undefined ? `<option value="">${esc(blank)}</option>` : '') +
    list.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${String(v) === String(sel) ? ' selected' : ''}>${esc(t)}</option>`; }).join('');
}
function formData(root) {
  const o = {}; root.querySelectorAll('[name]').forEach(el => { o[el.name] = el.value.trim(); }); return o;
}
const CLASSES = ['ECE', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
function classesFor(level) {
  const top = { Primary: 'V', Middle: 'VIII', High: 'X', 'Higher Secondary': 'XII' }[level];
  return top ? CLASSES.slice(0, CLASSES.indexOf(top) + 1) : [];
}

/* ---------------- network ---------------- */
/** fetch with a time limit (v4K.2): on a weak signal the phone thinks it is online and a request can hang for minutes */
async function fetchT(url, opt, ms) {
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null, t = ac ? setTimeout(() => ac.abort(), ms) : 0;
  try { return await fetch(url, Object.assign({}, opt, ac ? { signal: ac.signal } : {})); }
  catch (e) { if (e && e.name === 'AbortError') { NET.add('to'); const x = new Error('No answer from the server yet (busy, or a weak signal). Showing the copy saved on this phone.'); x.weak = true; throw x; }
    if (navigator.onLine) NET.add('net'); throw e; }
  finally { if (t) clearTimeout(t); }
}
/* v4N.3: requests that got no usable answer are counted on the phone and reported with the next successful send, so the Log
   shows them ("PHONE NO ANSWER"): Google's page "too many scripts running" (html), failed connections (net), time-outs (to) */
const NET = {
  get() { return LS.get('netfail', null) || {}; },
  add(k) { const n = NET.get(); n[k] = (n[k] || 0) + 1; if (!n.since) { const d = new Date(), p2 = x => String(x).padStart(2, '0'); n.since = `${p2(d.getDate())}-${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`; } LS.set('netfail', n); },
  clear() { LS.del('netfail'); }
};
/** the answer as data; Google's own error page (not data) means its limit of requests at one time was reached */
async function readJson(r) {
  const t = await r.text();
  try { return JSON.parse(t); }
  catch (e) { NET.add('html'); const x = new Error('The server is at its limit of requests at one time. Entries are safe on this phone and will be sent automatically.'); x.limit = true; x.weak = true; throw x; }
}
/** v4N.8: a random code kept on this phone, sent with each request so the Log shows how many phones use a login (nothing else about the phone) */
const DEVICE = () => { let d = LS.get('device', ''); if (!d) { d = uid().slice(-10); LS.set('device', d); } return d; };
/* v4N.8b: while the server is busy, the phone stops asking for figures it already has a copy of.
   After a request gets no answer (time-out, Google's "too many at one time" page, or a failed connection) the downloads below
   wait about 30 s, then 90 s, then 4 min (at a random moment, so phones do not all come back together); the copy on the phone
   is shown meanwhile. Sending entries, signing in and a first download are never held. The first answer clears the wait. */
const BG = { watch: 1, dashboard: 1, bootstrap: 1, getAttendance: 1, getRegister: 1, implementation: 1, cardGate: 1, getInstitution: 1, reportList: 1, getTimetable: 1 };
/* v4O.2: the wait and the "asked lately" marks are kept in this phone's storage, so reopening the app, reloading it or opening a
   second tab does not start them afresh (17 Dec Log: one phone sent 20–55 downloads in two minutes, each reopening a new one). */
const HOLD = {
  get() { return LS.get('net_hold', { until: 0, back: 0 }); },
  on() { return Date.now() < (HOLD.get().until || 0); },
  fail() { const back = Math.min((HOLD.get().back || 0) + 1, 3); LS.set('net_hold', { back, until: Date.now() + [30, 90, 240][back - 1] * 1000 * (0.6 + Math.random() * 0.8) }); },
  ok() { const h = HOLD.get(); if (h.until || h.back) LS.set('net_hold', { until: 0, back: 0 }); }
};
/** a background download tried less than 2 minutes ago and not yet answered (still out, or failed) is not sent again, from any tab */
const ASKED = {
  key: (a, p) => 'net_try_' + a + '_' + ((p && p.emis) || '') + (p && p.month ? '_' + p.month : ''),
  recent(a, p) { return Date.now() - LS.get(ASKED.key(a, p), 0) < 120e3; },
  mark(a, p) { LS.set(ASKED.key(a, p), Date.now()); },
  clear(a, p) { try { localStorage.removeItem('sds_' + ASKED.key(a, p)); } catch (e) { } },
  clearAll() { try { Object.keys(localStorage).filter(k => k.indexOf('sds_net_try_') === 0).forEach(k => localStorage.removeItem(k)); } catch (e) { } }
};
/** v4N.8b: one request of each kind at a time; a second ask while the first is still out waits for the same answer */
const INFLIGHT = {};
function once(key, fn) { if (INFLIGHT[key]) return INFLIGHT[key]; const p = Promise.resolve().then(fn).finally(() => { delete INFLIGHT[key]; }); INFLIGHT[key] = p; return p; }
async function api(action, payload, ms, opt) {
  const bg = BG[action] && !(opt && opt.now);
  if (bg && (HOLD.on() || Date.now() < (S.warmUntil || 0) || ASKED.recent(action, payload))) { const x = new Error('The server is busy. Showing the copy saved on this phone.'); x.weak = true; x.held = true; throw x; }   // no request sent (v4O.2: also while the morning update waits, and when asked less than 2 min ago)
  if (BG[action]) ASKED.mark(action, payload);
  let r; try { r = await fetchT(API_URL, { method: 'POST', body: JSON.stringify({ action, payload, token: S.token, operator: S.operator, device: DEVICE() }) }, ms || 45000); }   // v4N.8: 45 s (was 20 s): a phone that gave up early made the server do the same work twice
  catch (e) { if (e.weak || navigator.onLine) HOLD.fail(); if (e.weak && !bg) toast(e.message); throw e; }   // v4N.8b: background downloads fail quietly (the phone copy stays on screen)
  let j; try { j = await readJson(r); } catch (e) { HOLD.fail(); throw e; }
  if (!j.ok && /too many simultaneous|server busy|lock timeout/i.test(j.error || '')) HOLD.fail(); else { HOLD.ok(); if (BG[action] && j.ok) ASKED.clear(action, payload); }
  if (j.auth) { signOut(true); throw new Error(j.error); }
  return j;
}
const outbox = () => LS.get('outbox', []).concat((S.unsaved || []).filter(u => !LS.get('outbox', []).some(o => o.client_id === u.client_id)));
/* v4Q: a data entry is shown on a review sheet (entry.js, REVIEW) before it is kept for sending; the caller waits:
   "if (!(await queue(...))) return;". Other actions (decisions, follow-ups, calendar) are kept at once, as before. */
function queue(action, payload, label, opt) {
  if (role() === 'VIEWER' && action !== 'changePin') { toast('View-only access: nothing can be changed from this login'); return false; }
  if (role() === 'VERIFIER' && !['changePin', 'verifySubstantive'].includes(action)) { toast('A verifier login can only verify staff records against the service book'); return false; }
  if (typeof REVIEW !== 'undefined' && REVIEW.wants(action) && !(opt && opt.reviewed)) return REVIEW.ask(action, payload, label).then(ok => ok ? keepEntry(action, payload, label) : false);
  return keepEntry(action, payload, label);
}
function keepEntry(action, payload, label) {
  const item = { client_id: uid(), action, payload, label, ts: new Date().toISOString() };
  const ob = outbox(); ob.push(item);
  if (!LS.set('outbox', ob)) {   // could not be kept on the phone: send it now if online, and say so plainly
    if (navigator.onLine) { S.unsaved = (S.unsaved || []).concat(item); toast('Sending now (could not be kept on the phone). Keep the app open until it shows "Up to date".'); sync(); return true; }
    else alert('NOT SAVED: the app\'s offline space is full and there is no internet. Go to Settings → Clear offline copies, then enter it again.');
    return false; }
  toast(navigator.onLine ? 'Saved. Sending…' : 'Saved on phone. Will be sent when internet is available.');
  showSync(); soonSync();
  return true;
}
let syncing = false;
const SYNC_FIRST = { saveTeacherAttendance: 1, saveStudentAttendance: 1, markClosed: 1 };
const QUIET_SENT = { saveFollowUp: 1 };   // v4Q: no 'Sent' toast for these small notes (still listed under Sent entries)
/* v4N.3: entries that change only the school's own register, attendance or marks do not need the institution's data downloaded again */
const QUIET = { saveTeacherAttendance: 1, saveStudentAttendance: 1, markClosed: 1, saveMarks: 1, saveResultDecisions: 1, saveStudent: 1, importStudents: 1, withdrawStudent: 1, promoteStudents: 1, changeAdmNo: 1, removeStudent: 1, saveTimetable: 1, issueSlc: 1, saveRegisters: 1 };
const REG_ACTIONS = { saveStudent: 1, importStudents: 1, withdrawStudent: 1, promoteStudents: 1, changeAdmNo: 1, removeStudent: 1, issueSlc: 1, saveRegisters: 1 };
/** v4N.3: an entry is sent 5–10 s after it is saved, so several entries made one after another go in one request */
function soonSync(ms) { if (S.soon) return; S.soon = setTimeout(() => { S.soon = 0; sync(); }, ms == null ? 5000 + Math.floor(Math.random() * 5000) : ms); }
async function sync() {
  const ob = outbox();
  if (syncing || !ob.length || !navigator.onLine || !S.token) { showSync(); return; }
  if (Date.now() < (S.holdUntil || 0)) { showSync(); return; }   // v4N.3: waiting after the server could not answer
  syncing = true; showSync();
  try {
    // v4N: attendance goes first (it has a deadline), then everything else in the order it was entered
    const first = o => SYNC_FIRST[o.action] ? 0 : 1, send = ob.map((o, i) => [o, i]).sort((a, b) => first(a[0]) - first(b[0]) || a[1] - b[1]).map(x => x[0]).slice(0, 25);
    const ph = NET.get(), r = await fetchT(API_URL, { method: 'POST', body: JSON.stringify({ action: 'batch', token: S.token, operator: S.operator, device: DEVICE(), sent_ms: Date.now(), items: send, phone: (ph.html || ph.net || ph.to) ? ph : undefined }) }, 120000);   // not answered: entries stay and go again (the server ignores repeats)
    const j = await readJson(r);
    if (j.auth) { signOut(true); return; }
    if (!j.ok) throw new Error(j.error);
    if (ph.html || ph.net || ph.to) { const now = NET.get(); if ((now.html || 0) === (ph.html || 0) && (now.net || 0) === (ph.net || 0) && (now.to || 0) === (ph.to || 0)) NET.clear(); }   // reported
    S.back = 0; S.holdUntil = 0;
    const done = {}, errs = LS.get('errors', []); let busy = 0;
    j.results.forEach(x => {
      // server busy (queue full): the entry stays on the phone and goes again next minute; never shown as rejected (v4J.2)
      if (!x.ok && (x.busy || /lock timeout|server busy|too many simultaneous/i.test(x.error || ''))) { busy++; return; }
      done[x.client_id] = 1;
      const it = ob.find(o => o.client_id === x.client_id);
      if (!x.ok) errs.push({ label: it ? it.label : '', error: x.error, ts: new Date().toISOString() });
      if (x.ok && it && typeof SENT !== 'undefined') SENT.record(it, x);   // v4Q: sent confirmation
      if (it && it.action === 'saveTimetable' && it.payload && it.payload.emis === S.emis) { const d = D();   // v4M.1: a refused timetable stays on the phone, marked not saved, with the reason
        if (d && d.tt) { if (x.ok) d.tt._err = ''; else { d.tt._err = x.error; d.tt._dirty = true; } d.tt._edit = (d.tt._edit || 0) + 1; saveD(d); if (S.view === 'timetable' && BIND.timetable) render(); } }
    });
    S.busy = busy ? Date.now() : 0;
    { const rest = outbox().filter(o => !done[o.client_id]); S.unsaved = LS.set('outbox', rest) ? [] : (S.unsaved || []).filter(o => !done[o.client_id]); }
    const sentReg = send.some(o => done[o.client_id] && REG_ACTIONS[o.action]), sentInst = send.some(o => done[o.client_id] && !QUIET[o.action]);
    if (Object.keys(done).length) { S.dashStale = true; if (sentReg && typeof REG !== 'undefined' && S.emis) REG.refresh(true).then(() => { if (S.view === 'students' && BIND.students) BIND.students(); }); if (S.view === 'home' && $('#dash')) DASH.load($('#dash'), role() !== 'SCHOOL' ? S.emis : ''); S.watchStale = true; if (S.view === 'home' && typeof HOME !== 'undefined') HOME.bind(); }   // figures change after a save
    LS.set('errors', errs.slice(-50));
    if (j.results.some(x => !x.ok && !(x.busy || /lock timeout|server busy|too many simultaneous/i.test(x.error || '')))) toast('Some entries were not accepted. See Home.');
    else if (busy) toast('Server busy: ' + busy + ' entr' + (busy > 1 ? 'ies are' : 'y is') + ' safe on this phone and will be sent automatically. Do not enter again.');
    else { const okd = send.filter(o => done[o.client_id] && !QUIET_SENT[o.action]); if (okd.length) toast('Sent ✓ ' + (okd.length === 1 ? (okd[0].label || 'Entry') : okd.length + ' entries') + ': received by the server at ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })); }   // v4Q
    syncing = false;
    if (outbox().length && !busy) return sync();
    if (busy) setTimeout(sync, 20000 + Math.floor(Math.random() * 40000));   // v4N: busy: try again in 20–60 s (phones spread out, not all at once)
    if (sentInst || Date.now() - LS.get('inst_at_' + S.emis, 0) > 10 * 60e3) await refreshInst(true);   // v4N.3: not after attendance or marks alone
  } catch (e) {
    // network trouble: keep everything. v4N.3: when the server could not answer, wait longer each time (about 20 s, 1 min, 3 min, at a random moment)
    if (navigator.onLine) { S.back = Math.min((S.back || 0) + 1, 3); const wait = [20, 60, 180][S.back - 1] * 1000 * (0.6 + Math.random() * 0.8);
      S.holdUntil = Date.now() + wait; if (e && e.limit) S.busy = Date.now(); setTimeout(() => { syncing = false; sync(); }, wait + 50); }
  }
  finally { syncing = false; showSync(); }
}
function showSync() {
  const n = outbox().length, el = $('#sync');
  el.textContent = !S.token ? '' : n ? (navigator.onLine ? (syncing ? 'Sending ' + n + '…' : S.busy ? 'Server busy · ' + n + ' safe on phone' : n + ' waiting to send') : n + ' safe on phone · offline') : navigator.onLine ? '✓ Up to date' : 'Offline';
  const ls = typeof SENT !== 'undefined' ? SENT.last() : null;
  el.title = n ? n + ' entries are kept on this phone and will be sent automatically. Do not enter them again.' : ls ? 'Last entry received by the server at ' + SENT.hm(ls.sent) + '. Tap to see sent entries.' : '';
  if (!el.onclick) { el.onclick = () => { if (S.token) go('sent'); }; el.setAttribute('role', 'button'); el.tabIndex = 0; }   // v4Q: tap the label to see what was sent
}
window.addEventListener('online', () => SCOPE.refresh(false));
window.addEventListener('online', () => { showSync(); S.holdUntil = 0; soonSync(Math.floor(Math.random() * 20000)); });   // v4N.3: phones coming back online do not all send at the same second
document.addEventListener('visibilitychange', () => { if (document.hidden && outbox().length && navigator.onLine) { if (S.soon) { clearTimeout(S.soon); S.soon = 0; } sync(); } });   // leaving the app: send now
window.addEventListener('offline', showSync);
setInterval(sync, 60000);

/* ---------------- data ---------------- */
const instKey = e => 'inst_' + e;
const D = () => LS.get(instKey(S.emis), null);
const saveD = d => { const old = (!d.register || !d.att || !d.tt) ? D() : null; if (old && !d.register && old.register) d.register = old.register; if (old && !d.att && old.att) d.att = old.att; if (old && !d.tt && old.tt) d.tt = old.tt;   // the student register lives beside the institution record
  LS.set(instKey(S.emis), d); };
/* v4N.1: the first download of an institution waits up to 60 s (a refresh, 45 s since v4N.8), tries once more by itself, and shows the real reason if it fails */
async function refreshInst(silent, again, force) {
  if (!S.emis || !navigator.onLine) return;
  const first = !D(), emis = S.emis;
  if (!first) { if (S.instBusy === emis) return; S.instBusy = emis; setTimeout(() => { if (S.instBusy === emis) S.instBusy = ''; }, 50000); }   // v4N.5.2; v4N.8: held while the request can still be answered (45 s), so a second one is never sent beside it
  if (first) { if (S.instFetch === emis) return; S.instFetch = emis; S.instErr = ''; S.instLoading = true; if (S.view === 'home' && $('#instmsg')) $('#instmsg').outerHTML = instMsg(); }   // one first download at a time
  let why = '';
  try {
    const j = await api('getInstitution', { emis }, first ? 60000 : 45000, first || force ? { now: 1 } : null);   // v4N.8b: a first download is never held
    if (j.ok) {
      // keep local entries that are still in the outbox on top of server data
      if (S.emis === emis) { saveD(j); LS.set('inst_at_' + emis, Date.now()); S.instErr = ''; S.instLoading = false; if (first || !silent || ['staff', 'enrol', 'fees', 'posts', 'home'].includes(S.view)) render(); }
      return;
    }
    why = j.error || 'The server did not send the data.';
  } catch (e) { why = e.weak ? 'The server did not answer within a minute (busy, or a weak signal).' : 'No connection to the server (' + (e.message || 'network error') + ').'; }
  finally { if (first && S.instFetch === emis) S.instFetch = ''; if (S.instBusy === emis) S.instBusy = ''; }
  if (!first || S.emis !== emis) return;
  if (!again && !S.instRetry) S.instRetry = setTimeout(() => { S.instRetry = 0; if (!D() && S.emis === emis) refreshInst(true, true); }, 15000);   // one more try by itself
  S.instErr = why; S.instLoading = !!S.instRetry; if (S.view === 'home') render();
}
/** the notice on the home screen while an institution's data is not on the phone yet */
function instMsg() {
  if (S.instLoading && !S.instErr) return '<div class="msg" id="instmsg">Downloading this institution\'s data… This can take up to a minute when the server is busy. Please keep the app open.</div>';
  return `<div class="msg w" id="instmsg">Data for this institution has not been downloaded yet.${S.instErr ? `<br><b>Reason:</b> ${esc(S.instErr)}` : navigator.onLine ? '' : ' Connect to the internet once.'}
    ${S.instLoading ? '<br><span class="muted">Trying again in a few seconds…</span>' : navigator.onLine ? '<br><button class="btn" onclick="refreshInst()">Try again</button>' : ''}</div>`;
}
/* v4N.8b: the sign-in list (schools, posts, settings) is asked for when the app opens only if the copy on the phone is more
   than 30 minutes old; "Refresh now" and signing in always ask. One request at a time. */
async function refreshBoot(force) {
  if (!navigator.onLine) return;
  if (!force && S.boot && Date.now() - LS.get('boot_at', 0) < 30 * 60e3) return;
  return once('boot', async () => {
    try { const j = await api('bootstrap', {}, 45000, force ? { now: 1 } : null); if (j.ok) { S.boot = j; LS.set('boot', j); LS.set('boot_at', Date.now()); if (S.view === 'home') render(); } } catch (e) { }
  });
}
// the institution's full record (downloaded with its data) wins over the short sign-in list, so fields such as the focal person always show
const inst = () => { const b = (S.boot && S.boot.institutions || []).find(i => i.emis === S.emis), d = (D() || {}).inst;
  return d && d.emis === S.emis ? Object.assign({}, b || {}, d) : b || d || {}; };
const role = () => S.user && S.user.role;
const VIEWONLY = () => ['VIEWER', 'VERIFIER'].includes(role());   // v4N.8: a verifier sees staff records like a view-only login and can only verify them
/** during the roll-out every verification is tentative (against the record entered); substantive verification against the service book follows through hubs (v4J.4) */
const verLabel = e => e.verified === 'Verified' ? (e.verify_basis === 'Substantive' ? 'Substantively verified' : 'Tentatively verified') : 'Not yet verified';

/* ---------------- navigation ---------------- */
function go(view, arg) { S.stack.push([S.view, S.arg]); S.view = view; S.arg = arg; try { history.pushState({ v: view }, ''); } catch (e) { } render(); window.scrollTo(0, 0); }
function back() { const p = S.stack.pop(); if (p) { S.view = p[0]; S.arg = p[1]; } else S.view = 'home'; render(); }
$('#back').onclick = () => history.length > 1 && S.stack.length ? history.back() : back();
window.addEventListener('popstate', back);   // Android back button

function signOut(expired) {
  if (!expired && outbox().length && !confirm(outbox().length + ' entries have not been sent yet. Sign out anyway? They will be lost.')) return;
  ['token', 'user', 'boot', 'emis'].forEach(LS.del);
  if (!expired) { LS.set('outbox', []); STORE.wipe(); }   // v4M: nothing of this login stays on the device after signing out
  Object.assign(S, { token: null, user: null, boot: null, emis: null, view: 'home', stack: [] });
  if (expired) toast('Please sign in again. Unsent entries are kept.');
  render();
}

/* ---------------- views ---------------- */
const V = {};

/* ---------- v4L display helpers ---------- */
/** institution names typed in capitals are shown in mixed case; abbreviations stay as they are; the stored name never changes */
const NC_KEEP = /^(GBHS|GBMS|GBPS|GGHS|GGMS|GGPS|GHSS|GBHSS|GGHSS|GPS|GMS|GHS|HSS|HS|MS|PS|EMIS|DEO|DDEO|AEO|AJK|SMC|MZD|PET|BPS|ECE|IT|II|III|IV|VI|VII|VIII|IX|X|XI|XII|E&SE|SST|EST|DPI|PSC|UAJK|AKU|CT)$/;
function nameCase(s) {
  s = String(s == null ? '' : s); if (!/[A-Z]{3}/.test(s) || /[a-z]/.test(s)) return s;
  return s.replace(/[A-Za-z][A-Za-z&.']*/g, w => NC_KEEP.test(w.replace(/[.']/g, '')) ? w : w.charAt(0) + w.slice(1).toLowerCase());
}
/** home tiles carry the same line icon as the side menu */
const TILE_ICON = { staff: 'staff', posts: 'posts', enrol: 'enrol', fees: 'fees', results: 'results', impl: 'impl', timetable: 'timetable', attendance: 'attendance', students: 'students', building: 'building', approvals: 'check', settings: 'settings' };
function tileIcons(root) {
  (root || document).querySelectorAll('.tile').forEach(t => { if (t.querySelector('.tic')) return; const m = (t.getAttribute('onclick') || '').match(/go\('(\w+)'/);
    const ic = m && ICON[TILE_ICON[m[1]] || m[1]]; if (ic) t.insertAdjacentHTML('afterbegin', `<span class="tic" aria-hidden="true">${ic}</span>`); });
}

function render() {
  const app = $('#app');
  NAV.close();
  if (!S.token) { document.body.classList.remove('wide', 'nav'); $('#side').hidden = true; $('#menu').hidden = true; $('#title').textContent = 'School Data · DEO Muzaffarabad'; $('#back').hidden = true; app.innerHTML = V.login(); bindLogin(); showSync(); return; }
  document.body.classList.add('nav'); $('#side').hidden = false; $('#menu').hidden = false;
  document.body.classList.toggle('viewer', VIEWONLY()); document.body.classList.toggle('verifier', role() === 'VERIFIER');
  document.body.classList.toggle('wide', ['home', 'figures', 'reports', 'report', 'institutions', 'search', 'review', 'approvals', 'attmonth', 'timetable', 'ttprint', 'impl', 'cert', 'mkgrid', 'mresult'].includes(S.view));
  $('#back').hidden = !S.stack.length;
  const i = inst();
  const TOP = { verify: 'Verification', verifiers: 'Verifier logins', building: '', institutions: 'Institutions', search: 'Staff search', approvals: 'Approvals', review: 'Review', reports: 'Reports', report: 'Reports', settings: 'Settings', about: 'About' };
  $('#title').textContent = role() === 'VERIFIER' && S.view !== 'emp' ? 'Verification' : TOP[S.view] && role() !== 'SCHOOL' ? TOP[S.view] : S.emis ? nameCase(i.name || S.emis) : nameCase(S.user.name);
  NAV.render();
  if (role() === 'VERIFIER' && !['verify', 'emp', 'settings', 'about'].includes(S.view)) S.view = 'verify';   // v4N.8
  if (S.view === 'home' && role() !== 'SCHOOL' && !S.emis) { app.innerHTML = V.picker(); bindPicker(); showSync(); return; }
  if (!S.emis && role() !== 'SCHOOL' && S.view === 'impl') { app.innerHTML = V.impl(); BIND.impl(); showSync(); return; }
  app.innerHTML = (V[S.view] || V.home)(S.arg);
  { const dd = S.emis && D(); if (dd && dd.district && !['settings', 'about', 'institutions', 'search', 'reports', 'report', 'approvals'].includes(S.view))   // v4N.4: say plainly when a screen comes from the district copy
    app.insertAdjacentHTML('afterbegin', `<div class="msg n" id="distnote">From the district copy of ${esc(dmy(String(dd.generated || '').slice(0, 10)))} ${esc(String(dd.generated || '').slice(11, 16))}${navigator.onLine ? ', while the latest record loads' : ' (no internet)'}. "Details missing" lists are not shown in this copy.</div>`); }
  tileIcons(app);
  (BIND[S.view] || (() => { }))(S.arg);
  LOCK.apply();
  showSync();
}
const BIND = {};

/* ---------- v4M.7 edit lock: screens open for viewing; Edit unlocks the screen until it is left ----------
   Officers: every institution screen except lists, approvals, reports and printing.
   Schools: records only (staff record, student record, building profile, SMC member and meeting records); daily work stays open. */
const LOCK = {
  OFFICER_FREE: ['slcp', 'home', 'calendar', 'sent', 'figures', 'look', 'late', 'cover', 'institutions', 'search', 'approvals', 'review', 'reports', 'report', 'settings', 'about', 'logins', 'impl', 'cert', 'sreg', 'sprint', 'ttprint', 'attmonth', 'missing', 'storage', 'agforms', 'ecards', 'scards', 'ephotos'],
  SCHOOL_RECORDS: ['emp', 'student', 'building', 'smcm', 'smcmeet'],
  VIEW_IDS: ['stq', 'sq', 'rq', 'if', 'pf', 'fm', 'nm', 'rx', 'rc', 'rg', 'mx', 'mc', 'ms', 'mg', 'pps', 'amm', 'asc', 'tcs', 'tre', 'chq', 'ihq', 'ilv', 'srf', 'srt', 'ad'],
  VIEW_WORDS: /^(\s*(print|pdf|make pdf|download|csv|refresh|open|view|show|back|today|yesterday|close|cancel|result cards?|award list|exam papers|service statement|ag forms?|monthly register|see|more|less|next|previous|details)\b)/i,
  openKey: null, obs: null,
  key() { return S.view + '|' + (S.emis || '') + '|' + JSON.stringify(S.arg || null); },
  /** a first entry, or a record opened for an approval decision, is never locked */
  fresh() {
    const a = S.arg || {};
    if (a.mode === 'new' || a.review) return true;
    if (S.view === 'emp') return !a.cnic;
    if (S.view === 'smcm' || S.view === 'smcmeet') return !a.id;
    if (S.view === 'building') { const d = D(); return !(d && d.facilities); }
    return false;
  },
  applies() {
    if (!S.token || VIEWONLY() || LOCK.fresh()) return false;
    if (role() === 'SCHOOL') return LOCK.SCHOOL_RECORDS.includes(S.view);
    return !!S.emis && !LOCK.OFFICER_FREE.includes(S.view);
  },
  on() { return LOCK.applies() && LOCK.openKey !== LOCK.key(); },
  isView(el) {
    if (el.closest('.lockbar') || el.closest('[data-view]')) return true;
    if (LOCK.VIEW_IDS.includes(el.id) || el.type === 'search' || el.classList.contains('search')) return true;
    if (el.classList.contains('dtin') && el.previousElementSibling && LOCK.VIEW_IDS.includes(el.previousElementSibling.id)) return true;
    if (el.tagName === 'BUTTON') return !!el.closest('.adq, #tts, #ttt, #scls, #fsec, #iseg, #ak, #csig') || LOCK.VIEW_WORDS.test(el.textContent || '');
    return false;
  },
  /** fields read-only and choices fixed; new fields drawn later are caught by the observer */
  freeze(root) {
    root.querySelectorAll('button').forEach(el => { if (!el.dataset.lk && !LOCK.isView(el)) el.dataset.lk = '1'; });   // shown faded; a tap gives the note
    root.querySelectorAll('input, select, textarea').forEach(el => { if (el.dataset.lk || LOCK.isView(el)) return; el.dataset.lk = '1';
      if (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'radio' || el.type === 'file') el.disabled = true; else el.readOnly = true; });
  },
  apply() {
    const app = $('#app'); if (LOCK.obs) { LOCK.obs.disconnect(); LOCK.obs = null; }
    const k = LOCK.key(); if (LOCK.cur !== k) { if (LOCK.openKey !== k) LOCK.openKey = null; LOCK.cur = k; }   // leaving a screen locks it again
    const on = LOCK.on(); document.body.classList.toggle('locked', on);
    const old = app.querySelector('.lockbar'); if (old) old.remove();
    if (!LOCK.applies()) return;
    const bar = document.createElement('div'); bar.className = 'lockbar' + (on ? '' : ' open');
    bar.innerHTML = on ? '<span><b>View only.</b> Nothing can be changed by mistake. To make a change, tap Edit.</span><button type="button" class="btn" id="lkedit">Edit</button>'
      : '<span><b>Editing.</b> Changes can be made on this screen. It locks again when another screen is opened.</span><button type="button" class="btn alt" id="lkdone">Done</button>';
    app.prepend(bar);
    if (on) { $('#lkedit').onclick = () => { LOCK.openKey = LOCK.key(); render(); }; LOCK.freeze(app);
      LOCK.obs = new MutationObserver(() => LOCK.freeze(app)); LOCK.obs.observe(app, { childList: true, subtree: true }); }
    else $('#lkdone').onclick = () => { LOCK.openKey = null; render(); };
  },
  nudge() { const b = $('#app .lockbar'); if (b) { b.classList.remove('pulse'); void b.offsetWidth; b.classList.add('pulse'); } toast('View only: tap Edit to make a change.'); }
};
/** taps that would change data are stopped while the screen is locked; navigation, search, printing pass */
document.addEventListener('click', e => {
  if (!document.body.classList.contains('locked')) return;
  const app = $('#app'), t = e.target; if (!app.contains(t) || t.closest('.lockbar')) return;
  for (let n = t; n && n !== app; n = n.parentElement) {
    if (/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(n.tagName)) { if (LOCK.isView(n) || n.readOnly) return; break; }
    const attr = n.getAttribute && n.getAttribute('onclick');
    if (attr) { if (/\b(go|jump|back|print|PDF|window\.print)\s*\(/.test(attr)) return; break; }
    if (n.onclick) { if (n.classList.contains('it') || n.tagName === 'A' || n.closest('[data-view]')) return; break; }
    if (n.tagName === 'A') return;
    if (n.parentElement === app) return;   // plain text or card
  }
  e.preventDefault(); e.stopPropagation(); LOCK.nudge();
}, true);
/* BIND.home: home.js (v4O) */
/* v4N.5: an officer inside a school sees what of that school waits for his decision, and decides from there */
const SCHPEND = {
  async show() {   // v4N.5.2: the server is asked for this school only (quick), waiting up to a minute; the result is kept for 2 minutes
    const el = $('#schpend'), E = S.emis; if (!el) return;
    S.schPend = S.schPend || {}; const c = S.schPend[E];
    if (c && Date.now() - c.at < 120e3) return SCHPEND.paint(E, c.items);
    if (!navigator.onLine) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="card"><p class="muted">Checking what waits for your approval in this institution…</p></div>';
    try { const j = await api('listPending', { emis: E }, 60000); if (!j.ok) throw new Error(j.error || 'no answer');
      S.schPend[E] = { at: Date.now(), items: (j.items || []).map((x, k) => Object.assign(x, { _k: k })) }; }
    catch (e) { if (S.emis === E && $('#schpend')) $('#schpend').innerHTML = `<div class="card"><p class="muted">Could not check the approvals of this institution (${esc(e.message || 'no answer')}). <a href="#" onclick="SCHPEND.show();return false">Try again</a></p></div>`; return; }
    if (S.emis === E) SCHPEND.paint(E, S.schPend[E].items);
  },
  paint(E, items) {
    const el = $('#schpend'); if (!el) return;
    const mine = items.filter(x => x.emis === E || x.sheet === 'Transfers').sort((a, b) => String(a.submitted_on).localeCompare(String(b.submitted_on)));
    const age = x => { const d = String(x.submitted_on || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? Math.floor((Date.parse(today()) - Date.parse(d)) / 864e5) : 0; };
    el.innerHTML = mine.length ? `<div class="card task"><h2>Waiting for your approval: ${mine.length}</h2><div class="list">${mine.map(x => { const a = age(x);
      return `<div class="it tap" onclick="SCHPEND.open(${x._k})"><div class="grow"><span class="pill">${KIND[x.sheet] || x.sheet}</span><div class="sub">${esc(x.what)}</div></div><span class="age ${a > 3 ? 'late' : ''}">${a < 1 ? 'today' : a + (a === 1 ? ' day' : ' days')}</span><span class="chev">›</span></div>`; }).join('')}</div></div>`
      : '<div class="card"><p class="muted">Nothing from this institution is waiting for your approval.</p></div>';
  },
  open(k) { const c = (S.schPend || {})[S.emis]; const x = c && c.items.find(i => i._k === k); if (!x) return; x._school = S.emis; go('review', x); }
};

V.login = () => `
  <div class="card"><h2>Sign in</h2><div class="ur">لاگ ان: ادارے کا EMIS کوڈ اور PIN</div>
  <label>Login code (EMIS code of the institution, or officer code)</label><input id="lc" inputmode="text" autocomplete="username">
  <label>PIN (6 digits)</label><input id="lp" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password">
  <label>Your name and designation (person entering the data)</label><input id="lo" value="${esc(S.operator)}" placeholder="e.g. Asif Khan, Computer Instructor">
  <button class="btn full" id="lb">Sign in</button><div id="lm"></div>
  <p class="muted">PINs are issued by the District Education Office (Male) Muzaffarabad. The first sign-in needs internet; after that, data can be entered offline.</p></div>
  ${DASH.credit().replace(`<br><a href="#" onclick="go('about');return false">About this app</a>`, '')}`;
function bindLogin() {
  $('#lb').onclick = async () => {
    if (!navigator.onLine) { $('#lm').innerHTML = '<div class="msg w">Internet is needed for the first sign-in.</div>'; return; }
    if ($('#lo').value.trim().length < 3) { $('#lm').innerHTML = '<div class="msg w">Please write your name and designation. Every entry is recorded against it.</div>'; return; }
    S.operator = $('#lo').value.trim(); LS.set('operator', S.operator);
    $('#lb').disabled = true;
    try {
      const r = await fetchT(API_URL, { method: 'POST', body: JSON.stringify({ action: 'login', payload: { code: $('#lc').value.trim(), pin: $('#lp').value.trim() } }) }, 30000);
      const j = await readJson(r);
      if (!j.ok) throw new Error(j.error);
      // a different login on this device: copies left by the earlier one are cleared first (v4M); unsent entries of the earlier login cannot be sent by this one
      { const last = LS.get('last_code', ''); if (last && last !== j.user.code) { const ob = outbox(); await STORE.wipe(); if (ob.length) toast(ob.length + ' unsent entries of the previous login were cleared.'); } }
      S.token = j.token; S.user = j.user; LS.set('token', j.token); LS.set('user', j.user); LS.set('last_code', j.user.code);
      if (j.user.role === 'SCHOOL') { S.emis = j.user.code; LS.set('emis', S.emis); }
      await refreshBoot(true); await refreshInst(); sync(); render(); setTimeout(() => SCOPE.refresh(true), 1500);
    } catch (e) { $('#lm').innerHTML = `<div class="msg w">${esc(e.message)}</div>`; $('#lb').disabled = false; }
  };
}

/* officer: choose institution */
V.picker = () => {
  const list = (S.boot && S.boot.institutions) || [];
  const p = S.boot && S.boot.pending;
  return `${errorsCard()}
  <div id="dash"></div>
  <div class="card db-picker"><h2>Open an institution</h2><input id="pf" placeholder="Search by name or EMIS code">
  <div class="list" id="pl">${pickerRows(list, '')}</div></div>
  <button class="btn alt" onclick="go('settings')">Settings / sign out</button>
  ${DASH.credit()}`;
};
function pickerRows(list, q) {
  q = q.toLowerCase();
  return list.filter(i => !q || (i.name + i.emis).toLowerCase().includes(q)).slice(0, 80).map(i =>
    `<div class="it" onclick="pick('${esc(i.emis)}')"><div class="grow"><b>${esc(nameCase(i.name))}</b><div class="sub">${esc(i.level)} · ${esc(i.emis)} ${i.aeo_circle ? '· ' + esc(i.aeo_circle) : i.halqa ? '· ' + esc(i.halqa) : ''}</div></div>›</div>`).join('')
    || '<p class="muted">No match.</p>';
}
function bindPicker() { DASH.load($('#dash')); $('#pf').oninput = e => { $('#pl').innerHTML = pickerRows(S.boot.institutions, e.target.value); }; }
window.pick = emis => { S.emis = emis; LS.set('emis', emis); S.stack = []; S.view = 'home'; render(); refreshInst(); };

function errorsCard() {
  const e = LS.get('errors', []).map(x => /lock timeout/i.test(x.error || '') ? Object.assign({}, x, { error: 'The server was busy and this entry was not saved (older app version). Please enter it again.' }) : x);
  if (!e.length) return '';
  return `<div class="card"><h2>Entries not accepted</h2>${e.slice(-8).map(x => `<div class="msg w"><b>${esc(x.label)}</b><br>${esc(x.error)}</div>`).join('')}
  <p class="muted">Correct and save these again.</p><button class="btn alt" onclick="LS.set('errors',[]);render()">Dismiss</button></div>`;
}

/* V.home: the school home page is in home.js (v4O) */

/* ---------- posts ---------- */
V.posts = () => {
  const d = D(); if (!d) return noData();
  const filled = {};
  if (d.ddoFilled) Object.assign(filled, d.ddoFilled);
  else d.employees.forEach(e => { if (e.post_id && e.placement !== 'Current charge basis') filled[e.post_id] = (filled[e.post_id] || 0) + 1; });
  const other = {}, charge = {};
  d.employees.forEach(e => {
    if (outOfTitle(e)) other[e.post_id] = (other[e.post_id] || 0) + 1;
    if (e.charge_type && e.charge_post_id) charge[e.charge_post_id] = (charge[e.charge_post_id] || 0) + 1;
  });
  const rows = d.posts.slice().sort((a, b) => b.bps - a.bps).map(p => {
    const f = filled[p.post_id] || 0, v = p.sanctioned - f;
    const note = [other[p.post_id] ? `${other[p.post_id]} held by other job title` : '', charge[p.post_id] ? `${charge[p.post_id]} under charge` : ''].filter(Boolean).join(' · ');
    return `<tr><td>${esc(p.designation)}${note ? `<div class="muted">${note}</div>` : ''}</td><td>${p.bps}</td><td class="num">${p.sanctioned}</td><td class="num">${f}</td><td class="num">${v > 0 ? `<span class="badge w">${v}</span>` : v < 0 ? `<span class="badge w">+${-v}</span>` : '0'}</td></tr>`;
  }).join('');
  return `<div class="card"><h2>Sanctioned and filled posts</h2>
  <p class="muted">Sanctioned posts: budget 2026-27 (DDO ${esc(d.inst.ddo)}). Filled posts are counted from the staff register, so this replaces the monthly vacancy return.
  ${d.inst.level === 'Primary' ? 'Primary-school posts are sanctioned at AEO-circle level; figures are for the whole circle.' : ''} Posts held on current charge are counted as vacant.</p>
  ${postsSummary(d, filled)}
  <div class="scroll"><table><tr><th>Designation</th><th>BPS</th><th class="num">Sanct.</th><th class="num">Filled</th><th class="num">Vacant</th></tr>${rows}</table></div></div>`;
};
/** totals for the posts screen: posts by teaching / non-teaching, staff by employment status, posts held by another title */
const STATUS_ORDER = ['Regular', 'Temporary', 'Ad hoc', 'Contract', 'Stopgap', 'Daily wages'];
const TEACH_RE = /teacher|specialist|instructor|headmaster|principal|qari|mualim|moalim|lecturer/i;
function postsSummary(d, filled) {
  const g = { t: { s: 0, f: 0 }, n: { s: 0, f: 0 } };
  d.posts.forEach(p => { const k = TEACH_RE.test(p.designation) ? 't' : 'n'; g[k].s += Number(p.sanctioned || 0); g[k].f += Math.min(Number(p.sanctioned || 0), filled[p.post_id] || 0); });
  const ex = d.posts.reduce((a, p) => a + Math.max(0, (filled[p.post_id] || 0) - Number(p.sanctioned || 0)), 0);
  const S2 = d.ddoStaff || (() => { const o = { teaching: {}, nonTeaching: {}, basis: { officiating: 0, currentCharge: 0, sameScale: 0, unstated: 0 }, additionalCharge: 0 };
    d.employees.forEach(e => { const x = TEACH_RE.test(e.own_designation || e.designation) ? o.teaching : o.nonTeaching; x[e.service_status || 'Regular'] = (x[e.service_status || 'Regular'] || 0) + 1; if (e.charge_type) o.additionalCharge++;
      if (outOfTitle(e)) { if (e.placement === 'Officiating basis') o.basis.officiating++; else if (e.placement === 'Current charge basis') o.basis.currentCharge++; else if (BASES.includes(e.placement)) o.basis.sameScale++; else o.basis.unstated++; } }); return o; })();
  const sts = STATUS_ORDER.concat(Object.keys(Object.assign({}, S2.teaching, S2.nonTeaching)).filter(k => !STATUS_ORDER.includes(k))).filter(k => (S2.teaching[k] || 0) + (S2.nonTeaching[k] || 0));
  const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
  const B = S2.basis, row = (l, a, b, strong) => `<tr${strong ? ' class="tot"' : ''}><td>${l}</td><td class="num">${a}</td><td class="num">${b}</td><td class="num">${a + b}</td></tr>`;
  return `<div class="psum">
    <table class="ptab"><tr><th>Posts</th><th class="num">Teaching</th><th class="num">Non-teaching</th><th class="num">Total</th></tr>
      ${row('Sanctioned', g.t.s, g.n.s)}${row('Filled', g.t.f, g.n.f)}${row('Vacant', g.t.s - g.t.f, g.n.s - g.n.f, true)}</table>
    ${sts.length ? `<table class="ptab"><tr><th>Staff by status</th><th class="num">Teaching</th><th class="num">Non-teaching</th><th class="num">Total</th></tr>
      ${sts.map(k => row(k, S2.teaching[k] || 0, S2.nonTeaching[k] || 0)).join('')}${row('All staff', sum(S2.teaching), sum(S2.nonTeaching), true)}</table>` : ''}
    ${B.officiating + B.currentCharge + B.sameScale + B.unstated + S2.additionalCharge + ex ? `<div class="pchips">
      ${B.officiating ? `<span class="pill">${B.officiating} officiating</span>` : ''}${B.currentCharge ? `<span class="pill">${B.currentCharge} on current charge (post shown vacant)</span>` : ''}
      ${B.sameScale ? `<span class="pill">${B.sameScale} against another post of the same scale</span>` : ''}${B.unstated ? `<span class="pill bad">${B.unstated} basis not stated</span>` : ''}
      ${S2.additionalCharge ? `<span class="pill">${S2.additionalCharge} holding additional charge</span>` : ''}${ex ? `<span class="pill bad">${ex} in excess of sanctioned posts: check</span>` : ''}</div>` : ''}
  </div>`;
}
const noData = () => '<div class="card"><div class="msg w">Not downloaded yet. Connect to the internet and open again.</div></div>';

/* ---------- staff ---------- */
V.staff = () => {
  const d = D(); if (!d) return noData();
  const pend = outbox().filter(o => o.payload && (o.payload.employee || o.payload.cnic) && (o.payload.to_emis === S.emis || (o.payload.employee && o.payload.employee.emis === S.emis)));
  const list = d.employees.slice().sort((a, b) => Number(b.post_bps || 0) - Number(a.post_bps || 0)).map(e =>
    `<div class="it" onclick="go('emp',{cnic:'${esc(e.cnic)}'})"><div class="grow"><b>${esc(e.name)}</b>
    <div class="sub">${outOfTitle(e) ? esc(e.own_designation) + ' <span class="badge w">' + (e.placement === 'Current charge basis' ? 'current charge' : e.placement === 'Officiating basis' ? 'officiating' : BASES.includes(e.placement) ? 'against' : 'basis not stated') + ': ' + esc(e.designation) + ' post</span>' : esc(e.designation)} · BPS ${esc(e.post_bps)}${e.personal_bps && e.personal_bps !== e.post_bps ? ' (personal ' + esc(e.personal_bps) + ')' : ''} · ${esc(e.service_status)}
    ${e.charge_type ? '<br><span class="badge">' + esc(e.charge_type) + ': ' + esc(e.charge_designation) + '</span>' : ''}
    ${e.attached_here ? '<br><span class="badge w">Surplus · attached here from ' + esc(e.emis) + '</span>' : e.attached_to ? '<br><span class="badge w">Surplus · attached to ' + esc(e.attached_to) + '</span>' : e.surplus ? '<br><span class="badge w">' + esc(e.surplus) + (e.salary_source ? ' · salary: ' + esc(e.salary_source) : '') + '</span>' : ''}</div></div>
    ${e.dep_pending ? `<span class="badge w">${esc(e.dep_pending)}: awaiting DEO</span>` : ''}${e.age_check === 'Pending DEO' ? '<span class="badge n">Age at appointment: awaiting DEO</span>' : /^Returned/.test(e.age_check || '') ? '<span class="badge b">Age at appointment: returned</span>' : ''}${(e.missing || []).length ? `<span class="badge w" title="${esc(e.missing.join('; '))}">${e.missing.length} missing</span>` : ''}<span class="badge ${e.verified === 'Verified' ? 'o' : 'n'}">${verLabel(e)}</span></div>`).join('');
  // reaching 60 within 3 months: retirement on the 60th birthday is applied by the app (v4K.1)
  const d60 = e => { if (!/^\d{4}-\d{2}-\d{2}$/.test(e.dob || '')) return ''; return (Number(e.dob.slice(0, 4)) + 60) + e.dob.slice(4); };
  const lim = (() => { const x = new Date(); x.setMonth(x.getMonth() + 3); return x.toISOString().slice(0, 10); })();
  const soon = d.employees.filter(e => e.beyond60 !== 'Yes' && d60(e) && d60(e) >= today() && d60(e) <= lim).sort((a, b) => d60(a) < d60(b) ? -1 : 1);
  // requests from other institutions for this institution's staff: confirm relieving or reject
  const out = (d.transfersOut || []).filter(t => t.status === 'Awaiting outgoing institution').map(t =>
    `<div class="it"><div class="grow"><b>${esc(t.name)}</b> · ${esc(t.designation)}<div class="sub">Requested by ${esc(t.to_name)} · order ${esc(t.order_no)}${t.order_date ? ' dt ' + esc(dmy(t.order_date)) : ''} · joined there ${esc(dmy(t.joined_on))}</div>
     <button class="btn" onclick="tresp('${esc(t.id)}','confirm')">Confirm relieving</button><button class="btn warn" onclick="tresp('${esc(t.id)}','reject')">Reject</button></div></div>`).join('');
  // v4N.5: transfers started by the outgoing institution: accept the joining here
  const acc = (d.transfersIn || []).filter(t => t.status === 'Awaiting receiving institution' && t.id).map(t =>
    `<div class="it" id="ta_${esc(t.id)}"><div class="grow"><b>${esc(t.name)}</b> · ${esc(t.designation)}<div class="sub">From ${esc(t.from_name)} · order ${esc(t.order_no)}${t.order_date ? ' dt ' + esc(dmy(t.order_date)) : ''} · relieved ${esc(dmy(t.relieved_on))}</div>
     <label>Post joined against *</label><select name="post"><option value="">— choose —</option>${(d.posts || []).map(p => `<option value="${esc(p.post_id)}">${esc(p.designation)} (BPS-${esc(p.bps)})</option>`).join('')}</select>
     <label>Basis, if the post is of another job title</label><select name="pl"><option value="">Own job title / not applicable</option>${BASES.map(b => `<option>${b}</option>`).join('')}</select>
     <label>Joined on *</label><input type="date" name="joined" value="${today()}">
     <button class="btn" onclick="tacc('${esc(t.id)}','accept')">Accept joining</button><button class="btn warn" onclick="tacc('${esc(t.id)}','reject')">Has not joined</button></div></div>`).join('');
  const sentOut = (d.transfersOut || []).filter(t => t.status === 'Awaiting receiving institution');
  // this institution's own requests
  const inc = (d.transfersIn || []).filter(t => t.status !== 'Completed' && t.status !== 'Awaiting receiving institution').slice(-10).reverse().map(t =>
    `<div class="it"><div class="grow"><b>${esc(t.name)}</b> from ${esc(t.from_name)}<div class="sub">${esc(t.status)}${t.remark ? ' · ' + esc(t.remark) : ''}</div>
     ${t.id ? `<div class="sub">${t.outgoing_by ? '✓' : '…'} Outgoing institution · ${t.out_approved_by ? '✓' : '…'} Its officer · ${t.approved_by ? '✓' : '…'} Our officer</div>` : ''}</div>
     <span class="badge ${/Rejected/.test(t.status) ? 'w' : ''}">${/Rejected/.test(t.status) ? 'Rejected' : 'In process'}</span></div>`).join('');
  // v4M.9: tasks first, then actions, then the list; staff not on posts and incoming transfers as one-line openers
  const ctn = (d.community || []).length, ctl = ctn ? `<div class="list">${d.community.map(c => `<div class="it tap" onclick="go('ct',{id:'${esc(c.id)}'})"><div class="grow"><b>${esc(c.name)}</b> <span class="muted">${rel(c.gender)} ${esc(c.father_name)}</span><div class="sub">${(c.kind || 'Community Teacher') === 'Community Teacher' ? 'Community Teacher' + (c.subject ? ' · ' + esc(c.subject) : '') : esc(c.job || c.kind) + ' · ' + esc(c.kind)}${c.paid_by ? ' · paid from ' + esc(c.paid_by) : ''}${c.honorarium ? ' · Rs ' + esc(c.honorarium) : ''}</div></div><span class="badge ${c.status === 'Approved' || c.status === 'Accepted' ? 'o' : c.status === 'Returned' ? 'w' : 'n'}">${c.status === 'Approved' || c.status === 'Accepted' ? 'Verified' : c.status === 'Returned' ? 'Returned' : 'Not yet verified'}</span><span class="chev">›</span></div>`).join('')}</div>` : '';
  const nIn = (d.transfersIn || []).filter(t => t.status !== 'Completed').length;
  return `${acc ? `<div class="card task" id="tracc"><h2>Transferred to your institution: accept the joining</h2><p class="muted">The outgoing institution has relieved these employees under a transfer order. Choose the post each one joins against and the joining date. The record comes here when the officers approve.</p><div class="list">${acc}</div></div>` : ''}
  ${sentOut.length ? `<div class="msg n">Transfer sent, waiting for the receiving institution to accept the joining: ${sentOut.map(t => `<b>${esc(t.name)}</b> → ${esc(t.to_name)}`).join(', ')}.</div>` : ''}
  ${out ? `<div class="card task" id="trout"><h2>Transfer of your staff: please confirm</h2><p class="muted">Another institution has asked for the record of these employees. Confirm the date of relieving, or reject if the employee has not been relieved or is the wrong person.</p><div class="list">${out}</div></div>` : ''}
  <div class="card"><h2>Staff (${d.employees.length})</h2>
  ${role() === 'SCHOOL' ? `<button class="it tap postsln" onclick="go('posts')"><div class="grow"><b>Sanctioned and filled posts</b><div class="sub">${d.inst.level === 'Primary' ? 'Posts of primary schools are sanctioned at AEO circle level' : (d.posts || []).reduce((s, p) => s + Number(p.sanctioned || 0), 0) + ' sanctioned posts; vacant posts are worked out from the staff register'}</div></div><span class="chev">›</span></button>` : ''}
  <div class="actrow"><button class="btn" onclick="go('emp',{mode:'new'})">+ First-time entry</button><button class="btn alt" onclick="go('receive')">Receive transferred employee</button>${DEO_ROLE() ? `<button class="btn alt" onclick="go('ecards')">Print staff cards</button>` : !VIEWONLY() ? `<button class="btn alt" onclick="go('ephotos')">Photos for staff cards</button>` : ''}</div>
  ${pend.length ? `<div class="msg w">${pend.length} staff entr${pend.length > 1 ? 'ies' : 'y'} waiting to be sent.</div>` : ''}
  ${soon.length ? `<div class="msg">Retiring on reaching 60 in the next 3 months: ${soon.map(e => `<b>${esc(e.name)}</b> (${esc(dmy(d60(e)))})`).join(', ')}. The post becomes vacant on that date by itself; prepare the pension and LPR papers in time.</div>` : ''}
  ${d.employees.some(e => (e.missing || []).length) ? `<div class="msg w">${d.employees.filter(e => (e.missing || []).length).length} staff record${d.employees.filter(e => (e.missing || []).length).length > 1 ? 's have' : ' has'} details missing. Officers can verify a record only when it is complete. <a href="#" onclick="go('missing');return false">See what is missing</a></div>` : ''}
  ${inc ? `<details class="opener" id="trin" ${S.trinOpen ? 'open' : ''} ontoggle="S.trinOpen=this.open"><summary><b>Incoming transfers</b> <span class="badge n">${nIn} in process</span></summary><p class="muted">The record comes here after the outgoing institution confirms relieving and the AEO / DDEO / DEO office of both institutions approve.</p><div class="list">${inc}</div></details>` : ''}
  <details class="opener" id="ctbox" ${S.ctOpen ? 'open' : ''} ontoggle="S.ctOpen=this.open"><summary><b>Staff not on posts</b> <span class="badge">${ctn}</span> <span class="muted">Community Teachers, contingent paid and others</span></summary>
    <p class="muted">Community Teachers, contingent paid staff (Naib Qasid, Chowkidar…) and others working here without a sanctioned post. Not counted against posts; marked in attendance. Government employees go in the staff list below.</p>
    <div class="actrow"><button class="btn alt" onclick="go('ct',{})">+ Add staff not on a post</button></div>${ctl}</details>
  ${d.employees.length > 15 ? `<input id="stq" type="search" placeholder="Search staff: name, title or CNIC">` : ''}
  <div class="list" id="stl">${list || '<p class="muted">No employee on the register yet. Use “First-time entry” for each employee who is not yet in the database.</p>'}</div></div>`;
};
BIND.staff = () => {
  const q = $('#stq'); if (!q) return;
  q.oninput = () => { const v = q.value.trim().toLowerCase(); $('#stl').querySelectorAll(':scope > .it').forEach(el => { el.hidden = !!v && !el.textContent.toLowerCase().includes(v.replace(/-/g, '')) && !el.getAttribute('onclick').replace(/-/g, '').includes(v.replace(/-/g, '')); }); };
};
/* ---------- records with details missing (v4J): students and staff of this institution ---------- */
V.missing = () => {
  const d = D(); if (!d) return noData();
  const st = typeof REG !== 'undefined' ? REG.students().map(x => ({ x, m: STU.missing(x) })).filter(o => o.m.length).sort((a, b) => CLASSES.indexOf(a.x.class) - CLASSES.indexOf(b.x.class) || String(a.x.adm_no).localeCompare(b.x.adm_no, undefined, { numeric: true })) : [];
  const em = d.employees.filter(e => (e.missing || []).length && !e.attached_here);
  const all = typeof REG !== 'undefined' ? REG.students().length : 0;
  return `<div class="card"><h2>Details missing</h2>
    <p class="muted">A record is complete when every key detail is filled in, or the reason it is not available is chosen (for example "B-Form: Applied"). Students' records: complete by <b>31-01-2027</b>. Staff records: officers verify a record only when it is complete; earlier postings and promotions come from the service book and the employee's copies of orders.</p></div>
    <div class="card"><div class="db-sh rhead"><h3>Staff (${em.length} of ${d.employees.length})</h3></div>
    ${em.length ? `<div class="list">${em.map(e => `<div class="it tap" onclick="go('emp',{cnic:'${esc(e.cnic)}'})"><div class="grow"><b>${esc(e.name)}</b> <span class="muted">· ${esc(e.designation)}</span><div class="sub">${e.missing.map(esc).join(' · ')}</div></div><span class="badge w">${e.missing.length}</span></div>`).join('')}</div>` : '<p class="muted">All staff records are complete.</p>'}</div>
    <div class="card"><div class="db-sh rhead"><h3>Students (${st.length} of ${all})</h3></div>
    ${st.length ? `<div class="list">${st.slice(0, 300).map(o => `<div class="it tap" onclick="go('student',{adm_no:'${esc(o.x.adm_no)}'})"><div class="grow"><b>${esc(o.x.name)}</b> <span class="muted">${rel(o.x.gender)} ${esc(o.x.father_name)} · Class ${esc(o.x.class)}${o.x.section ? '-' + esc(o.x.section) : ''} · Adm. ${esc(REG.show(o.x.adm_no))}</span><div class="sub">${o.m.map(esc).join(' · ')}</div></div></div>`).join('')}</div>${st.length > 300 ? `<p class="muted">First 300 shown; complete these and the rest will appear.</p>` : ''}` : all ? '<p class="muted">All student records are complete.</p>' : '<p class="muted">No students in the register on this phone yet.</p>'}</div>`;
};
BIND.missing = () => { if (typeof REG !== 'undefined' && !BIND.missing._done) { BIND.missing._done = 1; REG.refresh(false).then(() => { if (S.view === 'missing') render(); setTimeout(() => { BIND.missing._done = 0; }, 3000); }); } };

window.tresp = (id, decision) => {
  const d = D(), t = (d.transfersOut || []).find(x => x.id === id);
  let p = { id, decision };
  if (decision === 'confirm') { const t0 = prompt('Date of relieving (dd-mm-yyyy):', dmy(today())); if (!t0) return; const t1 = t0.trim().replace(/[./]/g, '-'), dt = /^\d{4}-\d{2}-\d{2}$/.test(t1) ? t1 : DT.toIso(t1); if (!dt) return toast('Write the date as dd-mm-yyyy'); p.relieved_on = dt; }
  else { const r = prompt('Reason for rejecting (the requesting institution will see it):'); if (!r) return; p.remark = r; }
  queue('respondTransfer', p, (decision === 'confirm' ? 'Relieving: ' : 'Reject transfer: ') + (t ? t.name : ''));
  if (t) t.status = decision === 'confirm' ? 'Awaiting officer approval' : 'Rejected by outgoing institution'; saveD(d); render();
};

const DOMICILE = ['Muzaffarabad', 'Jhelum Valley (Hattian Bala)', 'Neelum', 'Bagh', 'Haveli', 'Poonch', 'Sudhnoti', 'Mirpur', 'Kotli', 'Bhimber', 'Refugee 1947 / 1989', 'Other'];
const QUAL = ['Below Matric', 'Matric', 'Intermediate', 'BA / BSc (14 years)', 'BS (16 years)', 'MA / MSc', 'MPhil / MS', 'PhD'];
const PROF = ['None', 'PTC / CT', 'ADE', 'BEd', 'BEd (Hons)', 'MEd', 'Other'];
const STATUS = ['Regular', 'Temporary', 'Ad hoc', 'Contract', 'Stopgap', 'Daily wages'];
const DUTY = ['On duty', 'Attached out to another institution / office', 'Attached in from another institution / office', 'On deputation',
  'On sanctioned leave', 'On study leave', 'Leave preparatory to retirement (LPR)', 'Under suspension', 'Absent without leave'];
const MODE = ['Initial recruitment (PSC)', 'Initial recruitment (testing agency)', 'Initial recruitment (departmental committee)', 'Promotion from BPS-1 (quota)', "Deceased employee's family quota", 'Other'];
const BPS = Array.from({ length: 22 }, (_, k) => String(k + 1));
const PLACEMENTS = ['Against own post', 'Posted against another post', 'Appointed against another post'];
const OUT_OFFICE = 'Transferred to an institution or office not under DEO (Male) Muzaffarabad';   // v4N.5
const OUT_OFFICES = ['DEO (Female) Muzaffarabad', 'Divisional Director Schools office', 'Directorate / DPI office', 'Secretariat E&SE', 'DCRD / Elementary college', 'Another district', 'Other'];
const CHARGES = ['Additional charge', 'Current charge'];
const BASES = ['Current charge basis', 'Officiating basis', 'Against another post of the same scale'];
const BASIS_HELP = { 'Current charge basis': 'Posted by order against a vacant higher post; draws own scale. The post is shown as vacant.', 'Officiating basis': 'Holds the higher post pending the selection board; draws the scale of the post. The post counts as filled.', 'Against another post of the same scale': 'Another job title of the same BPS (e.g. Subject Specialist working as Headmaster).' };
const normT = t => String(t || '').toLowerCase().replace(/[^a-z]/g, '');
const outOfTitle = e => !!e.own_designation && !!e.designation && normT(e.own_designation) !== normT(e.designation);
/** all departmental job titles in AJK (budget books 2026-27, Male and Female); server sends the same list */
const ALL_TITLES = [
  ["Chief Computer Instructror", 20],
  ["Director General CRD", 20],
  ["Director Public Instructions", 20],
  ["Secretary", 20],
  ["Senior Additional Secretary", 20],
  ["Senior Principal", 20],
  ["Additional Secretary", 19],
  ["Director", 19],
  ["Divisional Director", 19],
  ["Head Computer Instructor", 19],
  ["Principal", 19],
  ["Deputy Director", 18],
  ["Deputy Secretary", 18],
  ["District Education Officer", 18],
  ["Principal", 18],
  ["Project Coordinator", 18],
  ["Senior Computer Instructor", 18],
  ["Senior Headmaster", 18],
  ["Senior Headmistress", 18],
  ["Senior Legal Officer", 18],
  ["Senior Sub.Specialist Quality Assurance", 18],
  ["Senior Subject Specialist", 18],
  ["System Analyst", 18],
  ["Assistant Director", 17],
  ["Computer Instructor", 17],
  ["Computer Programmer", 17],
  ["Database Administrator", 17],
  ["Deputy District Education Officer", 17],
  ["Headmaster", 17],
  ["Headmistress", 17],
  ["Lecturer", 17],
  ["Legal Officer", 17],
  ["Network Administrator", 17],
  ["Private Secretary", 17],
  ["Program Officer", 17],
  ["Section Officer", 17],
  ["Subject Specialist", 17],
  ["Subject Specialist Physical Education", 17],
  ["Superintendent", 17],
  ["System Engineer", 17],
  ["Admin. Officer", 16],
  ["Assistant", 16],
  ["Assistant Education Officer", 16],
  ["Assistant Parokar", 16],
  ["Budget Officer", 16],
  ["Computer Operator", 16],
  ["Computer Teacher", 16],
  ["DPE", 16],
  ["Hardware Technician", 16],
  ["Head Clerk", 16],
  ["Librarian", 16],
  ["Personal Assistant", 16],
  ["Registrar", 16],
  ["Senior Scale Stenographer", 16],
  ["Senior Science Teacher", 16],
  ["Senior Teacher", 16],
  ["Senior Teacher Technical", 16],
  ["Elementary Teacher", 14],
  ["Elementary Teacher (Arabic)", 14],
  ["Elementary Teacher (Drawing)", 14],
  ["Elementary Teacher (Drawing/Handicraft)", 14],
  ["Elementary Teacher (Girls Guide)", 14],
  ["Elementary Teacher (Handicraft)", 14],
  ["Elementary Teacher (PET)", 14],
  ["Elementary Teacher (Qari)", 14],
  ["Elementary Teacher (Qaria)", 14],
  ["Elementary Teacher (Science)", 14],
  ["Elementary Teacher (Technical)", 14],
  ["Junior Computer Teacher", 14],
  ["Section Clerk", 14],
  ["Senior Clerk", 14],
  ["Stenographer", 14],
  ["Data Entry Operator", 12],
  ["Girls Guide Trainer", 12],
  ["Junior Clerk", 11],
  ["Computer Assistant", 7],
  ["Laboratory Assistant", 7],
  ["Shop Assistant", 6],
  ["Driver", 5],
  ["Library Assistant", 5],
  ["Machine Operator", 5],
  ["Band Master", 4],
  ["Driver", 4],
  ["Qasid", 2],
  ["Chowkidar", 1],
  ["Cleaner", 1],
  ["Cook", 1],
  ["Cook/Waiter", 1],
  ["Kalra", 1],
  ["Laboratory Attendant", 1],
  ["Laboratory Attendant (Contract)", 1],
  ["Mali", 1],
  ["Mualim-ul-Quran", 1],
  ["Naib Qasid", 1],
  ["Naib Qasid/Kalra", 1],
  ["Shop Attendant", 1],
  ["Sweeper", 1],
  ["Water Carrier", 1],
  ["Water Carrier/Sweeper", 1]
];
/** own-title options as "Title|BPS"; only titles from the list can be chosen */
function titleOpts(sel, selBps) {
  const list = (S.boot && S.boot.meta && S.boot.meta.designations && S.boot.meta.designations.length > 60) ? S.boot.meta.designations : ALL_TITLES;
  const v = sel ? sel + '|' + (selBps || '') : '';
  // grouped by BPS so the long list is easy to scan on a phone
  const groups = {};
  list.forEach(([t, b]) => (groups[b] = groups[b] || []).push([t + '|' + b, `${t} (BPS-${b})`]));
  return '<option value="">— choose —</option>' + Object.keys(groups).sort((a, b) => b - a)
    .map(b => `<optgroup label="BPS-${b}">${opts(groups[b], v)}</optgroup>`).join('');
}
function placementBlock(e, posts) {
  return `<h3>Own job title and post occupied</h3>
  <label>Own job title (substantive designation of the employee) *</label><select name="own_title">${titleOpts(e.own_designation, e.own_bps)}</select>
  <div id="plw" ${outOfTitle(e) ? '' : 'hidden'}><div class="msg w">The post occupied has a different job title. On what basis does the employee hold it?</div>
  <label>Basis of holding the post *</label><select name="placement">${opts(BASES, BASES.includes(e.placement) ? e.placement : '', e.placement && !BASES.includes(e.placement) ? '— basis not stated yet: choose —' : '— choose —')}</select>
  <p class="muted" id="bhelp">${esc(BASIS_HELP[e.placement] || '')}</p>
  <label>Order No. and date of this posting / promotion</label><input name="placement_order" value="${esc(e.placement_order)}"></div>
  <h3>Additional charge of another post (if any)</h3>
  <p class="muted">Duties of another post (vacant, or its holder on long leave) given in addition to the employee's own post — e.g. a Headmaster holding additional charge of a vacant Principal post.</p>
  <label>Holds additional charge of another post?</label><select name="charge_type">${opts(CHARGES, e.charge_type, 'No')}</select>
  <div id="chw" ${e.charge_type ? '' : 'hidden'}>
  <label>Post held under charge</label><select name="charge_post_id">${opts(posts, e.charge_post_id, '— choose —')}</select>
  <div class="row"><div><label>Charge order No. and date</label><input name="charge_order" value="${esc(e.charge_order)}"></div>
  <div><label>Charge held since</label><input type="date" name="charge_from" value="${esc(e.charge_from)}"></div></div></div>`;
}
/** show/hide placement and charge fields as the form changes */
function bindPlacement(root) {
  const q = n => root.querySelector(`[name="${n}"]`), d = D();
  const upd = () => {
    const post = d.posts.find(x => x.post_id === (q('post_id') || {}).value);
    const own = (q('own_title').value || '').split('|')[0];
    root.querySelector('#plw').hidden = !(post && own && normT(own) !== normT(post.designation));
    root.querySelector('#chw').hidden = !q('charge_type').value;
  };
  // a new entry: default own title to the post chosen
  if (q('post_id')) q('post_id').addEventListener('change', () => {
    const post = d.posts.find(x => x.post_id === q('post_id').value);
    if (post && !q('own_title').value) { const v = post.designation + '|' + post.bps; if ([...q('own_title').options].some(o => o.value === v)) q('own_title').value = v; }
    upd();
  });
  ['own_title', 'charge_type'].forEach(n => q(n).addEventListener('change', upd));
  q('placement').addEventListener('change', () => { root.querySelector('#bhelp').textContent = BASIS_HELP[q('placement').value] || ''; });
  upd();
}
function readPlacement(f, post) {
  const [own, ownBps] = (f.own_title || '').split('|'); delete f.own_title;
  f.own_designation = own; f.own_bps = ownBps;
  if (normT(f.own_designation) === normT(post.designation)) { f.placement = PLACEMENTS[0]; f.placement_order = ''; }
  if (!f.charge_type) { f.charge_post_id = ''; f.charge_order = ''; f.charge_from = ''; }
  return f;
}

V.emp = arg => {
  const d = D(); if (!d) return noData();
  const isNew = arg.mode === 'new';
  const e = isNew ? { emis: S.emis, joined_on: '', service_status: 'Regular', duty_status: 'On duty' } : (d.employees.find(x => x.cnic === arg.cnic) || {});
  const posts = d.posts.slice().sort((a, b) => b.bps - a.bps).map(p => [p.post_id, `${p.designation} (BPS-${p.bps})`]);
  return `<div class="card" id="ef"><h2>${isNew ? 'First-time entry' : esc(e.name)}</h2>
  ${isNew ? '<p class="muted">Made once in an employee’s career. After this, on transfer the record moves with the employee; nothing is typed again.</p>' : ''}
  ${!isNew && (e.missing || []).length ? `<div class="msg w"><b>Still missing (${e.missing.length}):</b><ul class="miss">${e.missing.map(x => `<li>${esc(x)}</li>`).join('')}</ul>${arg.review ? 'This record cannot be approved until it is complete. Return it with remarks, or complete it here and save.' : 'The record will be verified by the officer once these are filled. Copies of service orders (posting, promotion, transfer) are kept in the service book, held by the AEO, the DDEO or the institution, or by the employee for gazetted staff.'}</div>` : ''}
  ${!isNew ? SV.box(e) : ''}
  ${!isNew ? `<button class="btn alt" type="button" id="esst">Service statement (PDF)</button>${typeof AGF !== 'undefined' && AGF.can() && e.cnic ? ` <button class="btn alt" type="button" onclick="go('agforms',{cnic:'${esc(e.cnic)}'})">AG forms (FO-1, FO-2, FO-3)</button>` : ''}` : ''}
  <h3>Identity</h3>
  <label>CNIC *</label><input name="cnic" value="${esc(e.cnic)}" ${isNew ? '' : 'readonly'} inputmode="numeric" placeholder="12345-1234567-1">
  <div class="row"><div><label>Personnel No. *</label><input name="personnel_no" id="pno" value="${esc(e.personnel_no === 'Not allotted' ? '' : e.personnel_no)}" ${e.personnel_no === 'Not allotted' ? 'disabled' : ''}>
    <label class="chk"><input type="checkbox" id="pnona" ${e.personnel_no === 'Not allotted' ? 'checked' : ''}> Not allotted yet</label></div>
  <div><label>Mobile *</label><input name="mobile" value="${esc(e.mobile)}" inputmode="tel" placeholder="03XX-XXXXXXX"></div></div>
  <label>Full name (as in service record) *</label><input name="name" value="${esc(e.name)}">
  <label>Father's / husband's name *</label><input name="father_name" value="${esc(e.father_name)}">
  <label>Gender *</label><select name="gender">${opts(['Male', 'Female'], e.gender || 'Male')}</select>
  <div class="row"><div><label>Date of birth (as on SSC certificate) *</label><input type="date" name="dob" value="${esc(e.dob)}"></div>
  <div><label>WhatsApp, if different</label><input name="whatsapp" value="${esc(e.whatsapp)}" inputmode="tel"></div></div>
  <div class="row"><div><label>Domicile</label><select name="domicile">${opts(DOMICILE, e.domicile, '—')}</select></div>
  <div><label>Academic qualification</label><select name="qualification">${opts(QUAL, e.qualification, '—')}</select></div></div>
  <div class="row"><div><label>Professional qualification</label><select name="prof_qualification">${opts(PROF, e.prof_qualification, '—')}</select></div>
  <div><label>Subject of specialisation</label><input name="subject" value="${esc(e.subject)}"></div></div>
  <h3>First appointment in the department</h3>
  <div class="row"><div><label>Date *</label><input type="date" name="first_appt_date" value="${esc(e.first_appt_date)}"></div>
  <div><label>BPS *</label><select name="first_bps">${opts(BPS, e.first_bps, '—')}</select></div></div>
  <label>Designation at first appointment *</label><input name="first_designation" value="${esc(e.first_designation)}" placeholder="choose, e.g. Primary Teacher" list="alltitles">${titleList()}
  <label>Mode of first appointment</label><select name="appt_mode">${opts(MODE, e.appt_mode, '—')}</select>
  <h3>Present post</h3>
  ${isNew ? `<label>How does this person serve here? *</label><select name="serve" id="serve">${opts([['post', 'On a sanctioned post of this institution'], ['attached', 'Attached here from another institution (salary drawn there)'], ['surplus', 'Surplus with no post (salary by special arrangement)']], 'post')}</select>
  <div id="srvA" hidden><div class="msg w">The record will be kept at the parent institution, on its post, and shown here as attached. The DEO office approves.</div>${ATTF.fields()}</div>
  <div id="srvS" hidden><div class="msg w">The DEO office approves a surplus employee without a post.</div><label>Salary paid through *</label><select name="att_salary">${opts(S.boot.meta.salarySources || [], '', '— choose —')}</select>
  <div class="row"><div><label>Order No.</label><input name="att_order"></div><div><label>Order date</label><input type="date" name="att_date"></div></div></div>` : ''}
  <div id="srvP"><label>Post occupied (sanctioned post in the institution's budget) *</label><select name="post_id">${opts(posts, e.post_id, '— choose —')}</select></div>
  <div class="row"><div><label>Personal BPS, if different (upgradation / move-over)</label><select name="personal_bps">${opts(BPS, e.personal_bps, 'Same as post')}</select></div>
  <div><label>Current basic pay (Rs) *</label><input name="basic_pay" value="${esc(e.basic_pay)}" inputmode="numeric"></div></div>
  <div class="row"><div><label>Employment status</label><select name="service_status">${opts(STATUS, e.service_status)}</select></div>
  <div><label>Joined this institution on *</label><input type="date" name="joined_on" value="${esc(e.joined_on)}"></div></div>
  <label>Order No. and date of posting to this institution</label><input name="join_order" id="jord" placeholder="e.g. DEO 11954-55 dt 15-11-2019" value="">
  <label>Present duty status</label><select name="duty_status">${opts(DUTY, e.duty_status)}</select>
  ${placementBlock(e, posts)}
  <div id="histbox">${isNew ? histEditor([], []) : `<p class="muted">${navigator.onLine ? 'Loading service history…' : 'Service history can be viewed and edited when online.'}</p>`}</div>
  ${arg.review ? `<div class="decide"><button class="btn" id="es">Save changes</button><button class="btn" style="background:var(--ok)" onclick="decide('approve')">Approve record</button><button class="btn warn" onclick="decide('return')">Return with remarks</button></div>`
    : `<button class="btn full" id="es">${isNew ? 'Save employee' : 'Save changes'}</button>
  ${isNew ? '' : e.dep_pending ? `<div class="msg w">Leaving service reported (${esc(e.dep_pending)}): waiting for the DEO office. The employee stays on the post until then.</div>`
    : VIEWONLY() ? '' : `<button class="btn warn" onclick="go('depart',{cnic:'${esc(e.cnic)}',name:'${esc(e.name)}'})">${DEO_ROLE() ? 'Record retirement / death / leaving service' : 'Report death / resignation / leaving the district'}</button>`}`}
  ${!isNew && e.cnic && !e.dep_pending && !e.attached_here && !VIEWONLY() && e.emis === S.emis ? (() => { const open = ((D() && D().transfersOut) || []).find(t => t.cnic === e.cnic && /^Awaiting/.test(t.status));
    return open ? `<div class="msg n">Transfer to <b>${esc(open.to_name)}</b> in process (${esc(open.status.toLowerCase())}).</div>` : `<button class="btn alt" id="trgo" onclick="go('trstart',{cnic:'${esc(e.cnic)}',name:'${esc(e.name)}'})">Transfer to another school or office of this district</button>`; })() : ''}
  ${!isNew && e.cnic && !VIEWONLY() && e.emis === S.emis ? FAM.box(e) : ''}
  ${!isNew && e.cnic && !VIEWONLY() && e.emis === S.emis ? (() => { const asked = ((D() && D().corrections) || []).find(c => c.kind === 'cnic' && c.ref === e.cnic && c.status === 'Pending');
    if (asked) return `<div class="msg n">CNIC correction asked (${esc(asked.what)}): waiting for the DEO office.</div>`;
    const direct = e.verified !== 'Verified' || DEO_ROLE();
    return `<details class="fixbox" id="cnfix"><summary><b>${direct ? 'Correct CNIC' : 'Ask to correct the CNIC'}</b></summary>
    <p class="muted">${direct ? 'The CNIC is changed in the staff record, postings, promotions, transfers, leaving reports and the daily attendance at once. The old number is noted on the record.' : 'This record is verified, so the DEO office allows the correction. Once allowed, the CNIC is changed everywhere at once.'}</p>
    <label>Correct CNIC *</label><input id="cnnew" inputmode="numeric" placeholder="12345-1234567-1"><label>Reason *</label><input id="cnwhy" placeholder="e.g. typing mistake; as on the CNIC card">
    <button type="button" class="btn alt" onclick="CNFIX.send('${esc(e.cnic)}','${esc(e.name)}',${direct})">${direct ? 'Correct CNIC' : 'Send to the DEO office'}</button></details>`; })() : ''}
  ${!isNew && e.cnic && e.post_id && !e.attached_to && !e.attached_here && !VIEWONLY() && e.emis === S.emis ? `<details class="fixbox" id="atfix"><summary><b>Attached here, not on our post?</b></summary>
    <p class="muted">If this person holds a post at another institution and draws his salary there, but works here under an attachment order, the record is moved to that post and shown here as attached. This post becomes vacant again. The DEO office approves.</p>
    ${ATTF.fields()}<label>Remarks</label><input name="att_remark"><button type="button" class="btn alt" onclick="ATTF.send('${esc(e.cnic)}','${esc(e.name)}')">Send to the DEO</button></details>` : ''}
  ${!isNew && e.cnic && e.verified !== 'Verified' ? `<div class="fixbox"><h3>Entered at the wrong institution?</h3>
    <p class="muted">This record is not yet verified, so it can still be corrected.</p>
    <button class="btn alt" onclick="EMPFIX.withdraw('${esc(e.cnic)}','${esc(e.name)}')">This person does not serve here</button>
    ${role() !== 'SCHOOL' ? `<div class="row"><div><label>Move to institution</label><input id="mvq" class="search" placeholder="Type name or EMIS"><select id="mvs"></select></div></div>
    <button class="btn alt" onclick="EMPFIX.move('${esc(e.cnic)}','${esc(e.name)}')">Move record there</button>` : ''}</div>` : ''}
  </div>`;
};
/* attached here from a parent institution (v4J.4): parent, its post (or left for the parent), attachment order */
const ATTF = {
  fields: () => `<label>Parent institution (where the salary is drawn) *</label><input class="search att-q" placeholder="Type name or EMIS"><select name="att_parent" class="att-p"><option value="">— choose —</option></select>
    <label>Post there</label><select name="att_post" class="att-post"><option value="">Not known: to be chosen by the parent institution</option></select>
    <div class="row"><div><label>Attachment order No.</label><input name="att_order"></div><div><label>Order date</label><input type="date" name="att_date"></div></div>`,
  bind(root) {
    root.querySelectorAll('.att-q').forEach(q => { const sel = q.parentElement.querySelector('.att-p'), post = q.parentElement.querySelector('.att-post');
      const fill = () => { const t = (q.value || '').toLowerCase(), list = ((S.boot && S.boot.directory) || []).filter(i => i.emis !== S.emis && (!t || (i.name + ' ' + i.emis).toLowerCase().includes(t))).slice(0, 80);
        sel.innerHTML = '<option value="">— choose —</option>' + list.map(i => `<option value="${esc(i.emis)}">${esc(i.name)} (${esc(i.emis)})</option>`).join(''); };
      q.oninput = fill; fill();
      sel.onchange = async () => { post.innerHTML = '<option value="">Not known: to be chosen by the parent institution</option>'; if (!sel.value || !navigator.onLine) return;
        try { const j = await api('parentPosts', { parent_emis: sel.value }); if (j.ok) post.innerHTML += j.posts.map(p => `<option value="${esc(p.post_id)}">${esc(p.designation)} (BPS-${esc(p.bps)}) · ${p.filled >= p.sanctioned ? 'filled ' + p.filled + '/' + p.sanctioned : (p.sanctioned - p.filled) + ' vacant'}</option>`).join(''); } catch (e) { } }; });
  },
  read(root) { const v = n => (root.querySelector(`[name="${n}"]`) || {}).value || ''; return { parent_emis: v('att_parent'), post_id: v('att_post'), order_no: v('att_order').trim(), order_date: v('att_date'), remark: v('att_remark').trim() }; },
  send(cnic, name) { const a = ATTF.read($('#atfix')); if (!a.parent_emis) return toast('Choose the parent institution');
    if (!confirm(name + ' will be shown as attached here from the parent institution, and this post becomes vacant, once the DEO office approves. Send?')) return;
    queue('correctToAttached', Object.assign({ cnic }, a), 'Attached, not on our post: ' + name); toast('Sent to the DEO office'); back(); }
};
/* v4N.7: family members entitled to free treatment, printed on the back of the staff card (voluntary; verified by the officer) */
const FAM_REL = ['Spouse', 'Son', 'Daughter', 'Father', 'Mother'];
const FAM = {
  box(e) {
    const list = ((D() && D().family) || []).filter(m => m.cnic === e.cnic), st = list.length ? list[0].status : '';
    const row = (m, k) => `<div class="row famr"><div><select name="rel${k}">${opts(FAM_REL, m.relation || '', true)}</select></div><div><input name="nm${k}" placeholder="Name" value="${esc(m.name || '')}"></div>
      <div><input name="id${k}" placeholder="CNIC / B-form No." inputmode="numeric" value="${esc(m.id_no || '')}"></div><div><input type="date" name="db${k}" value="${esc(m.dob || '')}"></div></div>`;
    return `<details class="fixbox" id="famx"><summary><b>Family members for the staff card</b> <span class="muted">(voluntary)${st ? ' · ' + esc(st) : ''}</span></summary>
      <p class="muted">Only if the employee wishes: spouse, children, father and mother, for free treatment at government hospitals. Printed on the back of the staff card after the officer verifies them; children up to the age of 18 (date of birth needed). Never shown when the card's QR is checked. After a change, the DEO office prints a new card when the employee asks for it.</p>
      ${st === 'Returned' && list[0].remark ? `<div class="msg w">Returned: ${esc(list[0].remark)}</div>` : ''}
      <div id="famrows">${(list.length ? list : [{}]).map(row).join('')}</div>
      ${(() => { const em = String(e.emergency_contact || '').split('|'); return `<label>Emergency contact (printed on the card)</label><div class="row famr famem"><div><input id="emnm" placeholder="Name" value="${esc(em[0] || '')}"></div><div><input id="emrel" placeholder="Relation (e.g. Brother)" value="${esc(em[1] || '')}"></div><div><input id="emmob" placeholder="Mobile 03xx-xxxxxxx" inputmode="tel" value="${esc(em[2] || '')}"></div><div></div></div>`; })()}
      <button type="button" class="btn alt" onclick="FAM.add()">+ Add a member</button> <button type="button" class="btn" onclick="FAM.save('${esc(e.cnic)}')">Save family details</button></details>${FAM.card(e)}`;
  },
  /** the employee's staff card: number, validity, and reporting it lost */
  card(e) {
    const cs = ((D() && D().staffCards) || []).filter(c => c.cnic === e.cnic); if (!cs.length) return '';
    const c = cs.filter(x => x.status === 'Active').pop(), last = cs[cs.length - 1];
    return `<div class="fixbox"><b>Staff card</b> <span class="muted">${c ? esc(c.card_no) + ', valid until ' + esc(dmy(c.valid_until)) : esc(last.card_no) + ': ' + esc((last.void_reason || last.status || '').toLowerCase())}</span>
      ${c ? `<button type="button" class="btn alt" onclick="FAM.lost('${esc(e.cnic)}','${esc(c.card_no)}')">Report card lost</button>` : ''}</div>`;
  },
  lost(cnic, no) {
    if (!confirm('Report staff card ' + no + ' as lost? It stops being valid at once; the DEO office issues a replacement.')) return;
    queue('reportLostCard', { emis: S.emis, cnic }, 'Staff card ' + no + ' reported lost');
    const d = D(); if (d) { (d.staffCards || []).forEach(c => { if (c.card_no === no) { c.status = 'Void'; c.void_reason = 'Reported lost'; } }); saveD(d); }
    toast('Reported lost. Ask the DEO office for a replacement card.'); render();
  },
  add() { const n = document.querySelectorAll('.famr:not(.famem)').length; if (n >= 15) return; $('#famrows').insertAdjacentHTML('beforeend', `<div class="row famr"><div><select name="rel${n}">${opts(FAM_REL, '', true)}</select></div><div><input name="nm${n}" placeholder="Name"></div><div><input name="id${n}" placeholder="CNIC / B-form No." inputmode="numeric"></div><div><input type="date" name="db${n}"></div></div>`); },
  async save(cnic) {
    const members = Array.from(document.querySelectorAll('.famr:not(.famem)')).map(r => ({ relation: r.querySelector('select').value, name: r.querySelectorAll('input')[0].value.trim(), id_no: r.querySelectorAll('input')[1].value.trim(), dob: r.querySelectorAll('input')[2].value }))
      .filter(m => m.name || m.relation);
    if (members.some(m => !m.relation || !m.name)) return toast('Give the relation and name of each member');
    if (members.some(m => /^(Son|Daughter)$/.test(m.relation) && !m.dob)) return toast('Give the date of birth of each child: children are covered up to the age of 18');
    const emergency = { name: ($('#emnm') || {}).value || '', relation: ($('#emrel') || {}).value || '', mobile: (($('#emmob') || {}).value || '').replace(/\D/g, '') };
    if (emergency.mobile && !/^0\d{10}$/.test(emergency.mobile)) return toast('Emergency contact mobile: 11 digits starting with 0');
    if (emergency.mobile && !emergency.name.trim()) return toast('Give the name of the emergency contact');
    if (!(await queue('saveFamily', { emis: S.emis, cnic, members, emergency }, 'Family details: ' + members.length + ' member(s)'))) return;
    const d = D(); if (d) { const emp = (d.employees || []).find(x => x.cnic === cnic); if (emp) emp.emergency_contact = emergency.mobile ? [emergency.name.trim(), emergency.relation.trim(), emergency.mobile].join('|') : '';
      const st = role() === 'SCHOOL' ? 'Pending' : 'Verified'; d.family = (d.family || []).filter(m => m.cnic !== cnic).concat(members.map(m => Object.assign({ cnic, status: st }, m))); saveD(d); }
    toast('Family details saved' + (role() === 'SCHOOL' ? ': the officer verifies them' : '')); render();
  }
};
/* v4N.5: correcting a CNIC (directly before verification or by the DEO office; otherwise asked) */
const CNFIX = {
  send(cnic, name, direct) {
    const d = String($('#cnnew').value || '').replace(/\D/g, ''), why = String($('#cnwhy').value || '').trim();
    if (d.length !== 13) return toast('The CNIC must have 13 digits'); if (!why) return toast('Give the reason');
    const to = d.slice(0, 5) + '-' + d.slice(5, 12) + '-' + d.slice(12); if (to === cnic) return toast('That is the same CNIC');
    if (direct) {
      if (!confirm('Change the CNIC of ' + name + ' from ' + cnic + ' to ' + to + ' in every record?')) return;
      queue('changeCnic', { cnic, new_cnic: to, reason: why, emis: S.emis }, 'CNIC corrected: ' + name);
      const dd = D(); if (dd) { const x = dd.employees.find(y => y.cnic === cnic); if (x) x.cnic = to; saveD(dd); }
      toast('CNIC corrected'); S.stack.pop(); back(); return;
    }
    queue('requestCorrection', { emis: S.emis, kind: 'cnic', ref: cnic, new_value: to, reason: why }, 'CNIC correction asked: ' + name);
    const dd = D(); if (dd) { dd.corrections = (dd.corrections || []).concat([{ kind: 'cnic', ref: cnic, status: 'Pending', what: 'CNIC ' + cnic + ' → ' + to, label: name, requested_on: today() }]); saveD(dd); }
    toast('Sent to the DEO office'); render();
  }
};
/* v4N.5: the outgoing school starts a transfer to another school or office of this district */
V.trstart = arg => {
  const list = ((S.boot && S.boot.directory) || []).concat((S.boot && S.boot.offices) || []).filter(i => i.emis !== S.emis);
  return `<div class="card" id="tsf"><h2>Transfer: ${esc(arg.name)}</h2>
  <p class="muted">For a transfer order to another school or office <b>under DEO (Male) Muzaffarabad</b>. The receiving institution then accepts the joining and the post; the AEO / DDEO / DEO office approve; then the record moves. For a transfer outside this office (another district, DEO (Female), DDS office, Directorate…) use “Report … leaving” on the record instead.</p>
  <label>Receiving school or office *</label><input id="tsq" class="search" placeholder="Type name or EMIS" autocomplete="off"><select name="to_emis" id="tss"></select>
  <div class="row"><div><label>Transfer order No. *</label><input name="order_no"></div><div><label>Order date</label><input type="date" name="order_date"></div></div>
  <label>Relieved on *</label><input type="date" name="relieved_on" value="${today()}">
  <label>Remarks</label><input name="remark">
  <div class="decide"><button class="btn" id="tsgo">Send the transfer</button></div></div>`;
};
BIND.trstart = arg => {
  const list = ((S.boot && S.boot.directory) || []).concat((S.boot && S.boot.offices) || []).filter(i => i.emis !== S.emis);
  const fill = () => { const q = ($('#tsq').value || '').toLowerCase(); $('#tss').innerHTML = '<option value="">— choose —</option>' + list.filter(i => !q || (i.name + ' ' + i.emis).toLowerCase().includes(q)).slice(0, 80)
    .map(i => `<option value="${esc(i.emis)}">${esc(nameCase(i.name))} (${esc(i.emis)})${i.level === 'Office' ? ' · office' : ''}</option>`).join(''); };
  $('#tsq').oninput = fill; fill();
  $('#tsgo').onclick = () => { const f = formData($('#tsf')); f.to_emis = $('#tss').value; f.cnic = arg.cnic;
    if (!f.to_emis) return toast('Choose the receiving school or office'); if (!f.order_no.trim()) return toast('Give the transfer order No.'); if (!f.relieved_on) return toast('Give the relieving date');
    const to = list.find(i => i.emis === f.to_emis) || {};
    queue('relieveTransfer', f, 'Transfer sent: ' + arg.name + ' → ' + (to.name || f.to_emis));
    const d = D(); if (d) { d.transfersOut = (d.transfersOut || []).concat([{ cnic: arg.cnic, name: arg.name, to_name: to.name || f.to_emis, status: 'Awaiting receiving institution' }]); saveD(d); }
    toast('Sent. The receiving institution accepts the joining next.'); S.stack.pop(); back(); };
};
window.tacc = (id, decision) => {   // v4N.5: the receiving institution accepts the joining (or refuses)
  const d = D(), t = ((d && d.transfersIn) || []).find(x => x.id === id); if (!t) return;
  if (decision === 'reject') { const why = prompt('Reason (e.g. the employee has not joined):'); if (!why) return;
    queue('acceptTransfer', { id, decision: 'reject', remark: why, emis: S.emis }, 'Transfer refused: ' + t.name); t.status = 'Refused by receiving institution'; saveD(d); render(); return; }
  const box = $('#ta_' + id), post = box.querySelector('[name=post]').value, j = box.querySelector('[name=joined]').value, pl = box.querySelector('[name=pl]').value;
  if (!post) return toast('Choose the post'); if (!j) return toast('Give the joining date');
  queue('acceptTransfer', { id, post_id: post, joined_on: j, placement: pl, emis: S.emis }, 'Joining accepted: ' + t.name);
  t.status = 'Awaiting officer approval'; t.joined_on = j; saveD(d); toast('Joining accepted. The record comes here when the officers approve.'); render();
};
const EMPFIX = {
  done(cnic, msg) { const d = D(); if (d) { d.employees = d.employees.filter(x => x.cnic !== cnic); saveD(d); } toast(msg); if (S.view === 'emp' && S.arg && S.arg.review) { if (S.arg.review._school) { if (S.schPend) delete S.schPend[S.arg.review._school]; S.emis = S.arg.review._school; jump('home'); return; } go('approvals'); return; } S.stack.pop(); back(); },
  withdraw(cnic, name) {
    if (!confirm(name + ' will be removed from this institution as entered by mistake. The right institution can then enter the record. Continue?')) return;
    queue('correctStation', { cnic, mode: 'withdraw' }, 'Withdrawn (entered by mistake): ' + name); this.done(cnic, 'Removed from this institution');
  },
  fill() { const q = ($('#mvq').value || '').toLowerCase(), list = ((S.boot && S.boot.institutions) || []).filter(i => i.level !== 'Office' && i.emis !== S.emis && (!q || (i.name + ' ' + i.emis).toLowerCase().includes(q))).slice(0, 80);
    $('#mvs').innerHTML = '<option value="">— choose —</option>' + list.map(i => `<option value="${i.emis}">${esc(i.name)} (${i.emis})</option>`).join(''); },
  move(cnic, name) { const to = $('#mvs').value; if (!to) return toast('Choose the institution');
    const t = ((S.boot && S.boot.institutions) || []).find(i => i.emis === to) || {};
    if (!confirm('Move ' + name + ' to ' + t.name + '? That institution will choose the post, and the record will be verified again.')) return;
    queue('correctStation', { cnic, mode: 'move', to_emis: to }, 'Moved ' + name + ' to ' + t.name); this.done(cnic, 'Moved to ' + t.name); }
};
/* service statement of an employee (v4J): particulars, first appointment, promotions, postings, verification; A4 portrait */
const EMPPDF = {
  async statement(f) {
    try {
      const e = f.employee, doc = await PDFK.doc(false), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), dm = x => x ? dmy(x) : '–';
      let y = 14;
      doc.setFontSize(8); doc.setTextColor(110); doc.text('Azad Government of the State of Jammu & Kashmir · Elementary & Secondary Education Department · District Muzaffarabad', W / 2, y, { align: 'center' }); doc.setTextColor(0); y += 7;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text('SERVICE STATEMENT', W / 2, y, { align: 'center' }); doc.setFont('helvetica', 'normal'); y += 5;
      doc.setFontSize(9); doc.text(PDFK.t(`As recorded in the School Data system · ${f.station_name || ''}`), W / 2, y, { align: 'center' }); y += 6;
      const miss = f.missing || [], ver = e.verified === 'Verified';
      if (miss.length || !ver) { doc.setFillColor(253, 236, 234); doc.rect(14, y - 4, W - 28, 7, 'F'); doc.setTextColor(160, 40, 30); doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
        doc.text(miss.length ? `INCOMPLETE RECORD: ${miss.length} detail${miss.length > 1 ? 's' : ''} missing (listed at the end) · not for official use until verified` : 'NOT YET VERIFIED by the supervising officer', W / 2, y, { align: 'center' }); doc.setTextColor(0); doc.setFont('helvetica', 'normal'); y += 7; }
      const kv = rows => { y = PDFK.table(doc, { x: 14, y, cols: [{ h: '', w: 45 }, { h: '', w: (W - 28) / 2 - 45 }, { h: '', w: 45 }, { h: '', w: (W - 28) / 2 - 45 }], rows, fs: 8.8, pad: 1.3, nohead: 1, color: (r, i, j) => j % 2 === 0 ? [110, 110, 110] : null, shade: (r, i) => i % 2 ? null : [246, 248, 247] }) + 4; };
      const h = t => { doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.text(t, 14, y); doc.setFont('helvetica', 'normal'); y += 2; };
      h('Particulars');
      kv([['Name', e.name, 'CNIC', e.cnic], ["Father's / husband's name", e.father_name, 'Personnel No.', e.personnel_no || '–'], ['Date of birth', dm(e.dob), 'Domicile', e.domicile || '–'],
        ['Academic qualification', e.qualification || '–', 'Professional qualification', e.prof_qualification || '–'], ['Own job title', (e.own_designation || e.designation) + (e.own_bps ? ' (BPS-' + e.own_bps + ')' : ''), 'Employment status', e.service_status || '–']]);
      h('First appointment');
      kv([['Date', dm(e.first_appt_date), 'Designation', e.first_designation + (e.first_bps ? ' (BPS-' + e.first_bps + ')' : '')], ['Mode of appointment', e.appt_mode || '–', '', '']]);
      h('Changes in post and scale');
      const kindS = k => ({ 'Appointment by selection (PSC / testing agency)': 'Appointment by selection', 'Upgradation / re-designation': 'Upgradation (Govt)', 'Personal / Time Scale': 'Personal / Time Scale' })[k] || k;
      const pr = (f.path || (f.promotions || []).map(x => ({ date: x.date, kind: x.kind || 'Promotion', from: x.from_designation, to: (x.to_designation || '') + (x.to_bps ? ' (BPS-' + x.to_bps + ')' : ''), basis: x.order_no })))
        .filter(x => !x.na).map(x => [dm(x.date), kindS(x.kind), x.from || '', x.to || '', x.basis || '–']);
      y = PDFK.table(doc, { x: 14, y, cols: [{ h: 'Date', w: 22 }, { h: 'Type', w: 34 }, { h: 'From', w: 40 }, { h: 'To', w: 40 }, { h: 'Order / notification', w: W - 28 - 136 }], rows: pr.length ? pr : [['–', 'None recorded', '', '', '']], fs: 8.2, pad: 1.2 }) + 4;
      h('Postings (oldest first)');
      const po = (f.postings || []).map(x => [x.station_name || x.station, x.designation || '', dm(x.from_date), x.to_date ? dm(x.to_date) : 'to date', x.order_no || '–']);
      y = PDFK.table(doc, { x: 14, y, cols: [{ h: 'Station', w: 58 }, { h: 'Designation', w: 42 }, { h: 'From', w: 22 }, { h: 'To', w: 22 }, { h: 'Order No. and date', w: W - 28 - 144 }], rows: po.length ? po : [['None recorded', '', '', '', '']], fs: 8.6, pad: 1.3 }) + 4;
      h('Present posting');
      kv([['Institution', f.station_name || e.emis, 'Post occupied', e.designation + ' (BPS-' + e.post_bps + ')'], ['Joined on', dm(e.joined_on), 'Basis', e.placement || 'Own post']]);
      doc.setFontSize(9); doc.text(doc.splitTextToSize(PDFK.t(ver ? `${e.verify_basis === 'Substantive' ? 'Substantively verified (service book seen)' : 'Tentatively verified'} by ${e.verified_by || ''} on ${e.verified_on ? dmy(String(e.verified_on).slice(0, 10)) : ''}, against the record entered; to be confirmed against the service book.` : 'Verification: pending with the supervising officer. To be checked against the service book and the orders.'), W - 28), 14, y); y += 4; y += 6;
      if (miss.length) { doc.setTextColor(160, 40, 30); doc.text(doc.splitTextToSize(PDFK.t('Missing: ' + miss.join('; ')), W - 28), 14, y); doc.setTextColor(0); y += 5 * Math.ceil(miss.join('; ').length / 110) + 3; }
      const sy = Math.max(y + 18, H - 32); doc.setDrawColor(90);
      [['Employee', 14], ['Head of institution / office', 80], ['Verifying officer', 146]].forEach(([l, x]) => { doc.line(x, sy, x + 50, sy); doc.setFontSize(8.5); doc.text(l, x + 25, sy + 4, { align: 'center' }); });
      PDFK.footer(doc, `Service statement · ${e.cnic} · School Data app, DEO (Male) Muzaffarabad · printed ${dmy(today())}`);
      await PDFK.save(doc, 'Service statement ' + e.name);
    } catch (err) { toast(err.message || String(err)); }
  }
};
/* changes in post and scale (v4J.3): each with its type; government upgradations are applied by the app and listed, not entered */
const CHANGE_KINDS = () => (S.boot && S.boot.meta.changeKinds) || ['Promotion', 'Appointment by selection (PSC / testing agency)', 'Personal / Time Scale', 'Upgradation / re-designation', 'Other'];
function histEditor(promos, posts, auto) {
  const pr = (x = {}) => `<div class="hist" data-h="p"><label>Type of change</label><select data-f="kind">${opts(CHANGE_KINDS(), x.kind || 'Promotion')}</select>
    <div class="row"><div><label>Date</label><input type="date" data-f="date" value="${esc(x.date)}"></div>
    <div><label>New BPS</label><select data-f="to_bps">${opts(BPS, x.to_bps, '—')}</select></div></div>
    <label>From designation</label><input data-f="from_designation" value="${esc(x.from_designation)}" list="alltitles">
    <label>New designation <small class="muted">(leave empty for a personal / time scale)</small></label><input data-f="to_designation" value="${esc(x.to_designation)}" list="alltitles">
    <label>Order No. and date <small class="muted">(appointment order for a selection; not needed for a time scale)</small></label><input data-f="order_no" value="${esc(x.order_no)}"></div>`;
  const au = (auto || []).map(a => `<div class="it"><div class="grow"><b>${esc(dmy(a.date))}</b> · ${esc(a.from)} → ${esc(a.to)}<div class="sub">${esc(a.basis)}</div></div>
    <label class="chk"><input type="checkbox" class="upgna" data-id="${esc(a.auto)}" ${a.na ? 'checked' : ''}> Not applicable</label></div>`).join('');
  const po = (x = {}) => `<div class="hist" data-h="t"><label>Station (school / office)</label><input data-f="station_name" value="${esc(x.station_name)}"><input type="hidden" data-f="station" value="${esc(x.station)}">
    <label>Designation there</label><input data-f="designation" value="${esc(x.designation)}">
    <div class="row"><div><label>From</label><input type="date" data-f="from_date" value="${esc(x.from_date)}"></div>
    <div><label>To</label><input type="date" data-f="to_date" value="${esc(x.to_date)}"></div></div>
    <label>Order No. and date</label><input data-f="order_no" value="${esc(x.order_no)}"></div>`;
  window._pr = pr; window._po = po;
  return `${titleList()}${au ? `<h3>Applied by government notification</h3><p class="muted">No individual orders were issued for these; the app applies them to every record. Tick only if one did not apply to this employee.</p><div class="list">${au}</div>` : ''}
  <h3>Changes in post and scale (one block for each)</h3><p class="muted">Promotion, appointment by selection through PSC / testing agency (while already in service), or personal / time scale.</p><div id="hp">${promos.map(pr).join('')}</div>
  <button class="btn alt" type="button" onclick="document.getElementById('hp').insertAdjacentHTML('beforeend',_pr())">+ Add change</button>
  <h3>Previous postings (transfer history, oldest first)</h3><div id="ht">${posts.map(po).join('')}</div>
  <button class="btn alt" type="button" onclick="document.getElementById('ht').insertAdjacentHTML('beforeend',_po())">+ Add posting</button>
  <p class="muted">The posting at this institution is added automatically from the joining date.</p>`;
}
function titleList() {
  if (document.getElementById('alltitles')) return '';
  const t = [...new Set([].concat((S.boot.meta.designations || []).map(x => x[0]), (S.boot.meta.oldTitles || []).map(x => x[0])))].sort();
  return `<datalist id="alltitles">${t.map(x => `<option value="${esc(x)}">`).join('')}</datalist>`;
}
function readHist(kind) {
  return Array.from(document.querySelectorAll(`[data-h="${kind}"]`)).map(b => {
    const o = {}; b.querySelectorAll('[data-f]').forEach(el => { o[el.dataset.f] = el.value.trim(); }); return o;
  }).filter(o => Object.values(o).some(v => v));
}
BIND.emp = async arg => {
  if ($('#mvq')) { $('#mvq').oninput = () => EMPFIX.fill(); EMPFIX.fill(); }
  ATTF.bind(document);
  if ($('#serve')) $('#serve').onchange = () => { const v = $('#serve').value; $('#srvA').hidden = v !== 'attached'; $('#srvS').hidden = v !== 'surplus'; $('#srvP').hidden = v !== 'post'; };
  const isNew = arg.mode === 'new';
  let histLoaded = isNew;
  bindPlacement($('#ef'));
  if ($('#pnona')) $('#pnona').onchange = e => { $('#pno').disabled = e.target.checked; if (e.target.checked) $('#pno').value = ''; };
  let full = null;
  if ($('#esst')) $('#esst').onclick = () => full ? EMPPDF.statement(full) : toast(navigator.onLine ? 'Loading the service history; try again in a moment' : 'The service statement needs internet once, to read the full service history');
  if (!isNew && navigator.onLine) {
    try {
      const j = await api('searchEmployee', { q: arg.cnic });
      const f = j.found && j.found[0]; full = f || null;
      if (f && $('#histbox')) {
        // the posting at this institution is entered in the box under the joining date, not in the history
        const here = f.postings.filter(x => x.station === S.emis && !x.to_date).pop();
        if (here && $('#jord') && !$('#jord').value) $('#jord').value = here.order_no || '';
        $('#histbox').innerHTML = histEditor(f.promotions, f.postings.filter(x => x !== here), (f.path || []).filter(x => x.auto));
        histLoaded = true;
      }
    } catch (e) { }
  }
  $('#es').onclick = async () => {
    const d = D(), f = formData($('#ef'));
    f.cnic = f.cnic.replace(/\D/g, '');
    if (f.cnic.length !== 13) return toast('CNIC must have 13 digits');
    f.cnic = f.cnic.slice(0, 5) + '-' + f.cnic.slice(5, 12) + '-' + f.cnic.slice(12);
    if ($('#pnona') && $('#pnona').checked) f.personnel_no = 'Not allotted';
    else if (!f.personnel_no) return toast('Write the Personnel No., or tick "Not allotted yet"');
    const serve = f.serve || 'post'; delete f.serve; const attach = serve === 'attached' ? ATTF.read($('#srvA')) : serve === 'surplus' ? { salary_source: f.att_salary, order_no: f.att_order, order_date: f.att_date } : null;
    ['att_parent', 'att_post', 'att_order', 'att_date', 'att_salary', 'att_remark'].forEach(k => delete f[k]);
    if (serve === 'attached' && !attach.parent_emis) return toast('Choose the parent institution (where the salary is drawn)');
    if (serve === 'surplus' && !attach.salary_source) return toast('Say how the salary is paid');
    for (const k of ['name', 'father_name', 'dob', 'first_appt_date', 'first_bps', 'first_designation'].concat(serve === 'post' ? ['post_id'] : [], ['basic_pay', 'joined_on', 'mobile']))
      if (!f[k]) return toast('Please fill: ' + ($(`[name="${k}"]`).previousElementSibling || {}).textContent);
    if (isNew && d.employees.some(x => x.cnic === f.cnic)) return toast('This CNIC is already on your register');
    const mob = v => !v || /^03\d{2}-?\d{7}$/.test(v.replace(/\s/g, ''));
    if (!mob(f.mobile) || !mob(f.whatsapp)) return toast('Mobile number must be like 03XX-XXXXXXX');
    const yrs = (a, b) => (new Date(b) - new Date(a)) / 31557600000;
    if (yrs(f.dob, today()) < 17 || yrs(f.dob, today()) > 66) return toast('Please check the date of birth');
    const ageAt = yrs(f.dob, f.first_appt_date);
    if (ageAt < 14) return toast('Date of birth and first appointment date give an age of ' + Math.floor(ageAt) + ' at appointment. Check both dates.');
    if (ageAt < 18 && !$('#ef').dataset.u18) { $('#ef').dataset.u18 = '1'; return toast('Age ' + Math.floor(ageAt) + ' at first appointment (under 18). The record will go to the DEO for approval after the appointment order and matric certificate are seen. Press Save again to continue.'); }
    if (f.joined_on < f.first_appt_date) return toast('Joining this institution cannot be before the first appointment');
    if (f.joined_on > today() || f.first_appt_date > today()) return toast('Dates cannot be in the future');
    if (!/^\d+$/.test(f.basic_pay) || Number(f.basic_pay) < 10000) return toast('Basic pay should be the monthly amount in rupees');
    if (serve !== 'post') f.post_id = '';
    const [ot, ob] = (f.own_title || '').split('|');
    const p = serve === 'post' ? d.posts.find(x => x.post_id === f.post_id) : { designation: ot || '', bps: ob || '' };
    Object.assign(f, { emis: S.emis, designation: p.designation, post_bps: String(p.bps) });
    if (!f.own_title) return toast('Choose the employee\'s own job title from the list');
    readPlacement(f, p);
    if (outOfTitle(f) && !BASES.includes(f.placement)) return toast('Say on what basis the employee holds this post (current charge, officiating, or same scale)');
    if (f.charge_type && !f.charge_post_id) return toast('Choose the post held under charge');
    if (f.charge_type && f.charge_post_id === f.post_id) return toast('Charge post cannot be the post occupied');
    if (f.charge_post_id) f.charge_designation = (d.posts.find(x => x.post_id === f.charge_post_id) || {}).designation || '';
    if (!f.personal_bps) f.personal_bps = '';
    const joinOrder = (f.join_order || '').trim(); delete f.join_order;
    if (!histLoaded && joinOrder) return toast('Open this record with internet once, so the posting order can be saved with the service history');
    const payload = { mode: isNew ? 'new' : 'update', employee: f };
    if (isNew && serve !== 'post') { payload.serve = serve; payload.attach = attach; }
    if (histLoaded) {
      payload.promotions = readHist('p');
      f.upg_na = [...document.querySelectorAll('.upgna:checked')].map(x => x.dataset.id).join(' ');
      const posts = readHist('t').filter(x => !(x.station === S.emis && !x.to_date));   // earlier postings, including any earlier spell at this institution
      posts.push({ station: S.emis, station_name: inst().name, designation: f.designation, from_date: f.joined_on, to_date: '', order_no: joinOrder });   // keeps the order No. of the present posting
      payload.postings = posts;
    }
    if (!(await queue('saveEmployee', payload, 'Employee: ' + f.name))) return;
    // show at once in the list
    const ex = d.employees.findIndex(x => x.cnic === f.cnic);
    if (ex >= 0) d.employees[ex] = Object.assign(d.employees[ex], f); else d.employees.push(Object.assign({ verified: 'Pending' }, f));
    saveD(d); if (arg.review) toast('Saved'); else back();
  };
};

/* leaving service (v4K.1): retirement only by the DEO office; reaching 60 is applied by the app; other departures are reports approved by the DEO office */
/** v4M.4: a section written as None, Nil, N/A, "-", "0" or "00" means no section; shown and printed as none */
const SEC_NONE = /^(none|nil|null|n\/?a|no section|-+|0+)$/i;
function secShow(x) { x = String(x == null ? '' : x).trim(); return SEC_NONE.test(x) ? '' : x; }
function secPart(x, e) { const v = secShow(x); return v ? '-' + (e ? esc(v) : v) : ''; }
const DEO_ROLE = () => ['DEO_OFFICE', 'ADMIN'].includes(role());
V.depart = arg => {
  const deo = DEO_ROLE(), reasons = (deo ? ['Voluntary retirement', 'Retired on superannuation'] : []).concat(['Died', 'Resigned', OUT_OFFICE, 'Transferred outside District Muzaffarabad', 'Transferred to another department', 'Removed / terminated / term expired']);
  return `<div class="card" id="df"><h2>${esc(arg.name)}: ${deo ? 'leaving service' : 'report leaving service'}</h2>
  ${deo ? '' : '<div class="msg w">This goes to the District Education Office. The employee stays on the post until the DEO office approves. Retirement is recorded only by the DEO office; retirement on reaching 60 is applied by the app itself from the date of birth.</div>'}
  <label>Reason *</label><select name="reason">${opts(reasons)}</select>
  <label>Effective date *</label><input type="date" name="date" value="${today()}">
  <div id="dto" hidden><label>Transferred to *</label><select name="to_office">${opts(OUT_OFFICES, '', true)}</select><label>Name of the receiving school or office</label><input name="to_office_name" placeholder="e.g. GGHS Chattar"></div>
  <label>Order No. and date <small class="muted">(required, except for death)</small></label><input name="order_no"><label>Remarks</label><input name="remark">
  <p class="muted" id="dsin">For a transfer within the district, nothing is needed here: the receiving head brings the record across.</p>
  <button class="btn warn full" id="ds">${deo ? 'Confirm' : 'Send to the DEO office'}</button></div>`;
};
BIND.depart = arg => {
  const rs = $('#df [name=reason]'), hint = () => { const out = /outside District/.test(rs.value); $('#dsin').className = out ? 'msg w' : 'muted';
    $('#dsin').innerHTML = out ? '<b>Only for a posting outside District Muzaffarabad.</b> A transfer to another school or office of this district is not leaving service: the receiving head enters it under Transfers, and the record moves when it is approved.' : 'For a transfer within the district, nothing is needed here: the receiving head brings the record across.'; };
  const hint2 = () => { $('#dto').hidden = rs.value !== OUT_OFFICE; };
  rs.onchange = () => { hint(); hint2(); }; hint(); hint2();
  $('#ds').onclick = () => {
    const f = formData($('#df')); f.cnic = arg.cnic;
    if (!f.date) return toast('Give the effective date');
    if (f.reason === OUT_OFFICE && !f.to_office) return toast('Choose where the employee is transferred to');
    if (f.reason === OUT_OFFICE && /Other|Another district/.test(f.to_office) && !f.to_office_name.trim()) return toast('Write the name of the receiving office');
    if (!f.order_no.trim() && !/Died|superannuation/.test(f.reason)) return toast('Give the order No. and date');
    queue('recordDeparture', f, (DEO_ROLE() ? 'Departure: ' : 'Departure reported: ') + arg.name);
    const d = D();
    if (DEO_ROLE()) d.employees = d.employees.filter(x => x.cnic !== arg.cnic); else { const x = d.employees.find(y => y.cnic === arg.cnic); if (x) x.dep_pending = f.reason; }
    saveD(d); S.stack.pop(); back();
  };
};

V.receive = () => `<div class="card"><h2>Receive transferred employee</h2>
  <p class="muted">Search by the employee's CNIC or personnel number. If found, the service record comes with the employee and only the transfer order and joining date are needed.</p>
  <label>CNIC or Personnel No.</label><input id="rq" inputmode="numeric"><button class="btn full" id="rs">Search</button><div id="rr"></div></div>`;
BIND.receive = () => {
  $('#rs').onclick = async () => {
    if (!navigator.onLine) { $('#rr').innerHTML = '<div class="msg w">Searching needs internet.</div>'; return; }
    $('#rr').innerHTML = '<p class="muted">Searching…</p>';
    try {
      const j = await api('searchEmployee', { q: $('#rq').value.trim() });
      if (!j.ok) throw new Error(j.error);
      if (!j.found.length) { $('#rr').innerHTML = `<div class="msg w">No record found. If the employee comes from outside the district or has never been entered, make a first-time entry.</div><button class="btn" onclick="S.stack.pop();go('emp',{mode:'new'})">First-time entry</button>`; return; }
      const f = j.found[0], e = f.employee, d = D();
      const posts = d.posts.slice().sort((a, b) => b.bps - a.bps).map(p => [p.post_id, `${p.designation} (BPS-${p.bps})`]);
      $('#rr').innerHTML = `<div class="hist"><b>${esc(e.name)}</b> ${rel(e.gender)} ${esc(e.father_name)}<div class="sub">${esc(e.own_designation || e.designation)} (own title) · BPS ${esc(e.own_bps || e.post_bps)} · now at ${esc(f.station_name)}</div>
        <div class="sub">Born ${esc(dmy(e.dob))} · first appointed ${esc(dmy(e.first_appt_date))} as ${esc(e.first_designation)}</div>
        <div class="sub">Changes in post and scale: ${(f.path || []).filter(p => !p.na).map(p => esc(p.to) + ' (' + esc(dmy(p.date)) + ')').join('; ') || 'none'}</div>
        <div class="sub">Postings: ${f.postings.map(p => esc(p.station_name) + ' ' + esc(dmy(p.from_date)) + '–' + esc(dmy(p.to_date) || 'now')).join('; ')}</div></div>
        ${e.emis === S.emis ? '<div class="msg o">Already at this institution.</div>' : `<div id="cf">
        <label>Post occupied at this institution *</label><select name="post_id">${opts(posts, '', '— choose —')}</select>
        <div id="cpl" hidden><div class="msg w">This post has a different job title from the employee's own (${esc(e.own_designation || e.designation)}).</div>
        <label>Basis of holding the post *</label><select name="placement">${opts(BASES, '', '— choose —')}</select></div>
        <div class="row"><div><label>Transfer order No. *</label><input name="order_no"></div><div><label>Order date</label><input type="date" name="order_date"></div></div>
        <label>Joined here on *</label><input type="date" name="joined_on" value="${today()}">
        <button class="btn full" id="cs">Send transfer request</button>
        <p class="muted">The outgoing institution must confirm relieving, and the AEO / DDEO / DEO office of both institutions must approve; the record then moves here.</p></div>`}`;
      if ($('#cf')) $('#cf').querySelector('[name="post_id"]').onchange = ev => {
        const p = d.posts.find(x => x.post_id === ev.target.value);
        $('#cpl').hidden = !(p && normT(p.designation) !== normT(e.own_designation || e.designation));
      };
      if ($('#cs')) $('#cs').onclick = () => {
        const c = formData($('#cf'));
        if (!c.post_id || !c.order_no || !c.joined_on) return toast('Post, order No. and joining date are required');
        const p = d.posts.find(x => x.post_id === c.post_id);
        if (normT(p.designation) === normT(e.own_designation || e.designation)) c.placement = 'Against own post';
        else if (!BASES.includes(c.placement)) return toast('Say on what basis the employee will hold this post (current charge, officiating, or same scale)');
        queue('claimEmployee', Object.assign(c, { cnic: e.cnic, to_emis: S.emis, designation: p.designation }), 'Transfer request: ' + e.name);
        d.transfersIn = (d.transfersIn || []).concat([{ name: e.name, from_name: f.station_name, status: 'Request sent to outgoing institution and officer' }]);
        toast('Request sent. The record moves here after the outgoing institution and both officers approve.');
        saveD(d); back();
      };
    } catch (err) { $('#rr').innerHTML = `<div class="msg w">${esc(err.message)}</div>`; }
  };
};

/* ---------- enrolment ---------- */
V.enrol = () => {
  const d = D(); if (!d) return noData();
  const cls = classesFor(d.inst.level);
  const months = recentMonths(3);
  return `<div class="card" id="nf"><h2>Monthly enrolment</h2><div class="ur">ماہانہ داخلہ</div>
  <label>Month</label><select id="nm">${opts(months.map(m => [m, monthLabel(m)]), months[0])}</select>
  <p class="muted">Figures are filled in from the last month entered. If nothing changed, just press Save. “New admissions” are students admitted during the month; they are used to work out admission fee.</p>
  <div class="scroll"><table id="nt"></table></div><button class="btn full" id="ns">Save enrolment</button></div>`;
};
BIND.enrol = () => {
  const d = D(), cls = classesFor(d.inst.level);
  const draw = () => {
    const m = $('#nm').value;
    let src = d.enrolment.filter(r => r.month === m);
    const prefilled = !src.length;
    const fromReg = typeof REG !== 'undefined' && REG.students().length > 0;
    if (!src.length && fromReg) src = REG.counts(m);
    else if (!src.length) { const prev = d.enrolment.map(r => r.month).filter(x => x < m).sort().pop(); src = d.enrolment.filter(r => r.month === prev).map(r => Object.assign({}, r, { new_admissions: 0 })); }
    const note = $('#nf p.muted'); if (note && fromReg) note.innerHTML = 'Figures are counted from the <b>student register</b> for the month chosen. If a figure is wrong, correct the register (admit or record leaving) and come back; then press Save.';
    const g = c => src.find(r => r.class === c) || {};
    const st = (d.enrolment.find(r => r.month === m) || {}).status;
    $('#nt').innerHTML = `<tr><th>Class</th><th>Boys</th><th>Girls</th><th>New adm.</th><th title="1989 refugees, exempt from fees">Refugees<br><small>of all</small></th><th>Refugees<br><small>of new</small></th></tr>` + cls.map(c =>
      `<tr><td>${c}</td><td><input data-c="${c}" data-k="boys" value="${esc(g(c).boys || 0)}" inputmode="numeric"></td>
      <td><input data-c="${c}" data-k="girls" value="${esc(g(c).girls || 0)}" inputmode="numeric"></td>
      <td><input data-c="${c}" data-k="new_admissions" value="${esc(g(c).new_admissions || 0)}" inputmode="numeric"></td>
      <td><input data-c="${c}" data-k="refugees" value="${esc(g(c).refugees || 0)}" inputmode="numeric"></td>
      <td><input data-c="${c}" data-k="refugee_adm" value="${esc(g(c).refugee_adm || 0)}" inputmode="numeric"></td></tr>`).join('') +
      `<tr><td colspan="6" class="muted">1989 refugees are exempt from tuition, admission fee and annual fund. ` + `</td></tr><tr><td colspan="6" class="muted">${st ? 'Status: ' + esc(st) : prefilled ? 'Not yet entered for this month' : ''}</td></tr>`;
  };
  $('#nm').onchange = draw; draw();
  $('#ns').onclick = async () => {
    const m = $('#nm').value, rows = cls.map(c => {
      const o = { class: c }; document.querySelectorAll(`[data-c="${c}"]`).forEach(el => { o[el.dataset.k] = Number(el.value) || 0; }); return o;
    });
    const bad = rows.find(r => r.refugees > r.boys + r.girls || r.refugee_adm > r.new_admissions || r.refugee_adm > r.refugees);
    if (bad) return toast('Class ' + bad.class + ': refugees cannot be more than the students (or new admissions)');
    if (!(await queue('saveEnrolment', { emis: S.emis, month: m, rows }, 'Enrolment ' + monthLabel(m)))) return;
    d.enrolment = d.enrolment.filter(r => r.month !== m).concat(rows.map(r => Object.assign({ month: m, status: 'Not sent yet' }, r)));
    saveD(d); back();
  };
};

/* ---------- fees ---------- */
const HEADS = [['tuition', 'Tuition fee'], ['admission', 'Admission fee'], ['annual_fund', 'School annual fund'], ['scout_fund', 'Scout fund']];
/** first month (YYYY-MM) of the school year that month m belongs to; the year begins in March (Scheme of Studies) */
function feeSession(m) { const st = Number(S.boot.meta.sessionStart || 3), y = Number(m.slice(0, 4)); return `${Number(m.slice(5, 7)) >= st ? y : y - 1}-${String(st).padStart(2, '0')}`; }
/** same rule as the server (expectedFees_): tuition from all enrolled monthly; admission fee from new admissions;
    annual fund from the whole school in the year's first month, and from children admitted later with their admission */
function expected(d, m) {
  const meta = S.boot.meta, rows = d.enrolment.filter(r => r.month === m);
  const ex = { tuition: 0, admission: 0, annual_fund: 0, scout_fund: 0 };
  rows.forEach(r => {
    if (r.class === 'ECE') return;   // no fee in principle (same rule as the server)
    const i = CLASSES.indexOf(r.class), lv = i <= 5 ? 'Primary' : i <= 8 ? 'Middle' : i <= 10 ? 'High' : 'Inter', f = meta.fees[lv];
    const all = Number(r.boys || 0) + Number(r.girls || 0), n = Math.max(0, all - Number(r.refugees || 0)), a = Math.max(0, Number(r.new_admissions || 0) - Number(r.refugee_adm || 0));   // 1989 refugees exempt (not from scout fund)
    ex.tuition += n * f.tuition; ex.admission += a * f.admission;
    ex.annual_fund += (m === feeSession(m) ? n : a) * f.annual_fund;
    if (i >= 3) ex.scout_fund += all * (i >= 11 ? meta.scout.inter : meta.scout.low);
  });
  return { ex, has: rows.length > 0 };
}
/** the notified rates, shown to every institution so heads can check what is due */
function feeRatesCard() {
  const m = S.boot.meta, f = m.fees, n = m.feeNotes || {}, sc = m.scout || {};
  const band = [['ECE / Kachi', null], ['Primary<br><small>Classes I–V</small>', 'Primary'], ['Middle<br><small>Classes VI–VIII</small>', 'Middle'], ['High<br><small>Classes IX–X</small>', 'High'], ['Higher Secondary<br><small>Classes XI–XII</small>', 'Inter']];
  return `<div class="card feerates"><h2>Notified fee rates</h2><div class="ur">منظور شدہ فیس کی شرح</div>
    <table class="ftab"><thead><tr><th>Classes</th><th class="num">Tuition<br><small>a month</small></th><th class="num">Admission<br><small>once</small></th><th class="num">Annual fund<br><small>a year</small></th><th class="num">Scout fund<br><small>a month</small></th></tr></thead><tbody>
    ${band.map(([l, k]) => `<tr><td>${l}</td>${k ? `<td class="num">${f[k].tuition}</td><td class="num">${f[k].admission}</td><td class="num">${f[k].annual_fund}</td><td class="num">${k === 'Primary' ? '<small>III–V</small> ' + sc.low : k === 'Inter' ? sc.inter : sc.low}</td>` : '<td class="num">–</td><td class="num">–</td><td class="num">–</td><td class="num">–</td>'}</tr>`).join('')}</tbody></table>
    <ul class="fnotes"><li>Rates go by <b>class</b>, in every institution: primary classes of a high school pay primary rates, and so on.</li>
    <li><b>Tuition</b> every month from every enrolled student. <b>Admission fee</b> only from newly admitted students.</li>
    <li><b>Annual fund</b> from every enrolled student at the start of the school year (March), and from children admitted later, with their admission fee.</li>
    <li><b>Scout fund</b> shared 40% school, 10% DEO / District Scouts Commissioner, 50% provincial.</li>
    <li>${esc(n.refugees || '1989 refugees are exempt from tuition, admission fee and annual fund.')}</li>
    <li>${esc(n.ece || 'ECE: no fee in principle.')}</li></ul>
    <p class="muted">${esc(n.rates || '')}. Scout fund: ${esc(n.scout || '')}. All amounts in rupees.</p></div>`;
}
V.fees = () => {
  const d = D(); if (!d) return noData();
  if (d.inst.level === 'Primary' && role() === 'SCHOOL') return '<div class="card"><h2>Fees</h2><p>Primary-school fees are collected, deposited and entered by the AEO.</p></div>' + feeRatesCard();
  const months = recentMonths(3);
  const deps = d.deposits.slice().reverse().map(x => `<div class="it"><div class="grow"><b>Rs ${esc(x.amount)}</b> · ${esc(x.account)}${x.advance === 'Yes' ? ' <span class="badge w">Advance</span>' : ''}<div class="sub">Challan ${esc(x.challan_no)}, ${esc(dmy(x.challan_date))} · for ${monthLabel(x.month)} · ${esc(x.status)}${x.corrected_on ? ' · corrected' : ''}</div></div>
    ${DEPFIX.can(x) ? `<button class="btn alt" onclick="go('depfix',{id:'${esc(x.id)}'})">Correct</button>` : ''}</div>`).join('');
  return `<div class="card" id="ff"><h2>Fee collection</h2><div class="ur">فیس کی وصولی</div>
  <label>Month</label><select id="fm">${opts(months.map(m => [m, monthLabel(m)]), months[0])}</select>
  <div id="fx"></div><button class="btn full" id="fs">Save collection</button></div>
  <div class="card" id="fo"></div>
  ${challanCard(d)}
  ${feeRatesCard()}
  <div class="card"><h2>Deposits (challans)</h2><div id="fd"></div><button class="btn" onclick="go('deposit')">+ Add challan</button><div class="list">${deps || '<p class="muted">No deposit recorded.</p>'}</div></div>`;
};
BIND.fees = () => {
  const d = D(); if (!$('#fm')) return;
  const draw = () => {
    const m = $('#fm').value, { ex, has } = expected(d, m), saved = d.fees.filter(r => r.month === m);
    const col = h => { const r = saved.find(x => x.fee_head === h); return r ? r.collected : ''; };   // start empty: the head types what was actually collected
    const sc = Number(col('scout_fund'));
    $('#fx').innerHTML = (has ? '' : `<div class="msg w">Enrolment for ${monthLabel(m)} is not entered yet; expected amounts need it. <a href="#" onclick="go('enrol');return false">Enter enrolment</a></div>`) +
      `<table><tr><th>Fee head</th><th class="num">Expected</th><th>Collected (Rs)</th></tr>${HEADS.map(([h, t]) =>
        `<tr><td>${t}</td><td class="num">${ex[h]}</td><td><input data-h="${h}" value="${esc(col(h))}" inputmode="numeric" placeholder="0"></td></tr>`).join('')}</table>
      ${m === feeSession(m) ? `<p class="muted">${monthLabel(m)} is the first month of the school year: annual fund is due from every enrolled student.</p>` : `<p class="muted">Annual fund this month: only from children newly admitted (the whole school pays it in ${monthLabel(feeSession(m))}).</p>`}
      <label>Reason if collection differs from expected</label><input id="frm" value="${esc((saved[0] || {}).remark || '')}">
      <p class="muted">Expected = enrolment × notified rates (no exemptions; ECE not counted). Deposit due: A/C 101 Rs ${Number(col('tuition')) + Number(col('admission')) + Number(col('annual_fund'))};
      scout fund: school Rs ${Math.round(sc * .4)}, DEO / District Scouts Commissioner Rs ${Math.round(sc * .1)}, provincial Rs ${Math.round(sc * .5)}.</p>`;
  };
  const opening = () => {   // one-time: annual fund collected this school year before the app
    const cur = feeSession(today().slice(0, 7)), o = d.feeOpening, done = o && o.session === cur;
    const rec = (d.feesSession || []).reduce((s, r) => s + Number(r.collected || 0), 0);
    $('#fo').innerHTML = `<h3>Annual fund collected before the app</h3>
      <p class="muted">For ${monthLabel(cur)}–${monthLabel(today().slice(0, 7))}: enter once the school annual fund already collected this school year before fees were entered in the app, so the yearly check is correct.${rec ? ` Recorded in the app so far this year: Rs ${rec}.` : ''}</p>
      <div class="row"><div><label>Amount (Rs)</label><input id="foa" inputmode="numeric" value="${done ? esc(o.annual_fund) : ''}" placeholder="0"></div><div><label>Remarks</label><input id="for" value="${done ? esc(o.remark) : ''}"></div></div>
      <button class="btn alt" id="fob">${done ? 'Update opening amount' : 'Save opening amount'}</button>${done ? ` <span class="muted">Recorded by ${esc(o.entered_by)}</span>` : ''}`;
    $('#fob').onclick = async () => {
      const v = $('#foa').value.trim(); if (v === '' || !/^\d+$/.test(v)) return toast('Enter the amount in rupees (0 if none)');
      if (!(await queue('saveFeeOpening', { emis: S.emis, session: cur, annual_fund: Number(v), remark: $('#for').value.trim() }, 'Annual fund opening ' + monthLabel(cur)))) return;
      d.feeOpening = { session: cur, annual_fund: Number(v), remark: $('#for').value.trim(), entered_by: S.operator }; saveD(d); toast('Saved'); opening();
    };
  };
  $('#fm').onchange = draw; draw(); opening();
  $('#fs').onclick = async () => {
    const m = $('#fm').value;
    if (HEADS.some(([h]) => $(`[data-h="${h}"]`).value.trim() === '')) return toast('Enter the amount collected under every head (0 if nothing was collected)');
    if (HEADS.some(([h]) => !/^\d+$/.test($(`[data-h="${h}"]`).value.trim()))) return toast('Amounts must be whole rupees');
    const rows = HEADS.map(([h]) => ({ fee_head: h, collected: Number($(`[data-h="${h}"]`).value) }));
    const { ex } = expected(d, m);
    const off = rows.some(r => r.collected !== ex[r.fee_head]);
    if (off && !$('#frm').value.trim()) return toast('Collection differs from expected: please give the reason');
    if (!(await queue('saveFees', { emis: S.emis, month: m, rows, remark: $('#frm').value.trim() }, 'Fees ' + monthLabel(m)))) return;
    d.fees = d.fees.filter(r => r.month !== m).concat(rows.map(r => Object.assign({ month: m, remark: $('#frm').value.trim() }, r)));
    saveD(d); toast('Saved');
  };
};
/* correcting a deposit (v4J.3): once, within 7 days of recording it (deposits already recorded: until 07-12-2026); DDEO and DEO office at any time */
const DEPFIX = {
  officer: () => ['DDEO', 'DEO_OFFICE', 'ADMIN'].includes(role()),
  can(x) { if (VIEWONLY() || x.status === 'Cancelled' || x.advance === 'Yes' || !x.id || x.status === 'Not sent yet') return false;
    if (/^Challan /.test(x.remark || '') && (D().challans || []).some(c => c.no === x.challan_no)) return false;
    if (DEPFIX.officer()) return true; if (x.corrected_on) return false;
    const m = S.boot.meta, t = today(); if (t <= (m.depositFixUntil || '')) return true;
    const rec = String(x.submitted_on || '').slice(0, 10); return !!rec && (new Date(t) - new Date(rec)) / 864e5 <= (m.depositFixDays || 7); },
  canCh(c) { if (VIEWONLY() || c.status !== 'Deposited' || c._pending) return false; if (DEPFIX.officer()) return true; if (c.corrected_on) return false;
    const m = S.boot.meta, t = today(); if (t <= (m.depositFixUntil || '')) return true;
    const rec = String(c.deposited_on || '').slice(0, 10); return !!rec && (new Date(t) - new Date(rec)) / 864e5 <= (m.depositFixDays || 7); },
  rule: () => DEPFIX.officer() ? 'Officers can correct at any time; the old values are kept on the record.' : `A deposit can be corrected <b>once</b>, within ${S.boot.meta.depositFixDays || 7} days of recording it${today() <= (S.boot.meta.depositFixUntil || '') ? ' (deposits already recorded: until ' + dmy(S.boot.meta.depositFixUntil) + ')' : ''}. The old values are kept on the record and seen by the officers.`
};
V.depfix = arg => {
  const d = D(), x = d.deposits.find(y => y.id === arg.id); if (!x) return '<div class="card"><p>Deposit not found.</p></div>';
  const later = []; { let m = x.month; for (let k = 0; k < 12; k++) { const dt = new Date(m + '-01'); dt.setMonth(dt.getMonth() + 1); m = dt.toISOString().slice(0, 7); later.push(m); } }
  return `<div class="card"><h2>Correct this deposit</h2><p class="muted">Rs ${esc(x.amount)} · ${esc(x.account)} · challan ${esc(x.challan_no)}, ${esc(dmy(x.challan_date))} · for ${monthLabel(x.month)}</p><p class="muted">${DEPFIX.rule()}</p></div>
  <form class="card" id="dfx"><h3>Details wrong</h3><p class="muted">Copy them from the bank's stamped copy.</p>
    <label>Fees of month</label><select name="month">${opts(recentMonths(6).map(m => [m, monthLabel(m)]), x.month)}</select>
    <div class="row"><div><label>Challan No.</label><input name="challan_no" value="${esc(x.challan_no)}"></div><div><label>Challan date</label><input type="date" name="challan_date" value="${esc(x.challan_date)}"></div></div>
    <div class="row"><div><label>Amount (Rs)</label><input name="amount" inputmode="numeric" value="${esc(x.amount)}"></div><div><label>Bank and branch</label><input name="bank_branch" value="${esc(x.bank_branch || '')}"></div></div>
    <label>What was wrong *</label><input name="remark"><button class="btn">Save correction</button></form>
  ${x.account === S.boot.meta.accounts[0] ? `<form class="card" id="dsp"><h3>Part of it was fees of later months (advance)</h3><p class="muted">Collecting fees in advance is not allowed. If it happened, record which months the money was for: the part for later months is shown to officers as <b>advance</b> and counted in those months.</p>
    <label>For ${monthLabel(x.month)} (Rs)</label><input data-m="${esc(x.month)}" inputmode="numeric">
    ${later.slice(0, 6).map(m => `<label>For ${monthLabel(m)} (Rs)</label><input data-m="${m}" inputmode="numeric">`).join('')}
    <p class="muted" id="dspt">Total must be Rs ${esc(x.amount)}.</p><button class="btn">Record as advance</button></form>` : ''}
  <form class="card" id="dcx"><h3>Entered by mistake</h3><label>Reason *</label><input name="remark"><button class="btn warn">Cancel this deposit</button></form>`;
};
BIND.depfix = arg => {
  if (!$('#dfx')) return;
  const local = upd => { const d = D(), x = d.deposits.find(y => y.id === arg.id); Object.assign(x, upd, { corrected_on: now_() }); saveD(d); back(); };
  $('#dfx').onsubmit = e => { e.preventDefault(); const f = formData($('#dfx')); if (!f.remark.trim()) return toast('Say what was wrong');
    if (!/^\d+$/.test(f.amount) || !Number(f.amount)) return toast('Amount must be whole rupees'); if (f.challan_date > today()) return toast('The date cannot be in the future');
    queue('correctDeposit', { id: arg.id, action: 'fix', fix: f }, 'Correct deposit ' + f.challan_no); local({ month: f.month, challan_no: f.challan_no, challan_date: f.challan_date, amount: f.amount, bank_branch: f.bank_branch }); };
  if ($('#dsp')) { const tot = () => [...$('#dsp').querySelectorAll('[data-m]')].reduce((s, i) => s + Number(i.value || 0), 0); const x = D().deposits.find(y => y.id === arg.id);
    $('#dsp').oninput = () => { $('#dspt').textContent = `Total Rs ${tot()} of Rs ${x.amount}.`; };
    $('#dsp').onsubmit = e => { e.preventDefault(); const parts = [...$('#dsp').querySelectorAll('[data-m]')].map(i => ({ month: i.dataset.m, amount: Number(i.value || 0) }));
      if (tot() !== Number(x.amount)) return toast('The parts must add up to Rs ' + x.amount); if (!parts[0].amount || parts.filter(p => p.amount).length < 2) return toast('Give this month\'s part and at least one later month');
      queue('correctDeposit', { id: arg.id, action: 'split', parts: parts.filter((p, k) => k === 0 || p.amount) }, 'Advance split ' + x.challan_no);
      const d = D(); parts.slice(1).filter(p => p.amount).forEach(p => d.deposits.push(Object.assign({}, x, { id: '', month: p.month, amount: p.amount, advance: 'Yes', status: 'Not sent yet' }))); saveD(d); local({ amount: parts[0].amount }); }; }
  $('#dcx').onsubmit = e => { e.preventDefault(); const r = formData($('#dcx')).remark.trim(); if (!r) return toast('Give the reason');
    if (!confirm('Cancel this deposit record? Use only if it was entered by mistake.')) return;
    queue('correctDeposit', { id: arg.id, action: 'cancel', remark: r }, 'Cancel deposit'); local({ status: 'Cancelled' }); };
};
V.deposit = () => {
  const months = recentMonths(3);
  return `<div class="card" id="pf2"><h2>Add deposit challan</h2>
  <label>Fees of month</label><select name="month">${opts(months.map(m => [m, monthLabel(m)]), months[0])}</select>
  <label>Deposited into</label><select name="account">${opts(S.boot.meta.accounts)}</select>
  <div class="row"><div><label>Challan No. *</label><input name="challan_no"></div><div><label>Challan date *</label><input type="date" name="challan_date" value="${today()}"></div></div>
  <div class="row"><div><label>Amount (Rs) *</label><input name="amount" inputmode="numeric"></div><div><label>Bank and branch</label><input name="bank_branch"></div></div>
  <label>Remarks</label><input name="remark"><button class="btn full" id="ps">Save challan</button></div>`;
};
BIND.deposit = () => {
  $('#ps').onclick = async () => {
    const f = formData($('#pf2'));
    if (!f.challan_no || !f.challan_date || !Number(f.amount)) return toast('Challan No., date and amount are required');
    { const d0 = D(), { ex } = expected(d0, f.month), due = ex.tuition + ex.admission + ex.annual_fund, A0 = S.boot.meta.accounts[0];
      const already = d0.deposits.filter(x => x.month === f.month && x.account === A0 && x.status !== 'Cancelled').reduce((s, x) => s + Number(x.amount || 0), 0);
      if (f.account === A0 && due && already + Number(f.amount) > due && !f.remark.trim()) return toast(`Rs ${f.amount} is more than the fee due for ${monthLabel(f.month)} (Rs ${Math.max(0, due - already)} left). Write the reason in Remarks. Advance fee is not allowed.`); }
    f.emis = S.emis; f.id = uid();
    if (!(await queue('saveDeposit', { deposit: f }, 'Challan ' + f.challan_no))) return;
    const d = D(); d.deposits.push(Object.assign({ status: 'Not sent yet' }, f)); saveD(d); back();
  };
};

/* ---------- results ---------- */
function sessionOf(date) { const y = date.getFullYear(), m = date.getMonth() + 1; return m >= 3 ? `${y}-${String(y + 1).slice(2)}` : `${y - 1}-${String(y).slice(2)}`; }
function examList() {
  const now = new Date(), cur = sessionOf(now), prevD = new Date(now); prevD.setFullYear(now.getFullYear() - 1);
  const out = [];
  [cur, sessionOf(prevD)].forEach(s => {
    out.push([`${s} Term-1`, `${s} · Term-1 examination`], [`${s} Term-2 (Annual)`, `${s} · Term-2 (annual) examination`]);
  });
  recentMonths(6).forEach(m => out.push([`Monthly test ${m}`, `Monthly test · ${monthLabel(m)}`]));
  return out;
}
V.results = () => {
  const d = D(); if (!d) return noData();
  const cls = classesFor(d.inst.level).filter(c => c !== 'ECE');
  const done = d.results.map(r => `<span class="badge ${r.status === 'Submitted' ? 'w' : 'o'}">${esc(r.exam)} · ${esc(r.class)}${r.group ? ' ' + esc(r.group) : ''}</span>`).join(' ');
  return `<div class="card"><h2>Marks of each student</h2><div class="ur">طلبہ کے نمبر اور رزلٹ کارڈ</div><p class="muted">Enter each student's marks subject by subject; the app works out the class result, positions and result cards, and the class summary for the district. This replaces the summary below for classes whose students are on the register.</p><button class="btn" onclick="go('marks')">Enter marks / result cards</button></div>
  <div class="card" id="rf"><h2>Class summary (only if the student register is not complete)</h2><div class="ur">نتائج</div>
  <label>Examination</label><select id="rx">${opts(examList())}</select><label>Class</label><select id="rc">${opts(cls)}</select>
  <div id="rgw"></div>
  <p class="muted">For each subject, enter how many students fell in each band of marks: A+ 80% and above, A 70–79, B 60–69, C 50–59, D 40–49, E 33–39, F below 33.
  “Appeared” and “passed” are worked out automatically. In the OVERALL row, put passed students by aggregate percentage, and in F the number declared failed.</p>
  <div id="rt"></div>
  <label>Add an elective / optional subject taught in this class</label><select id="re"></select>
  <button class="btn full" id="rs">Save results</button>
  <h3>Already entered</h3><div>${done || '<span class="muted">None yet</span>'}</div></div>`;
};
BIND.results = () => {
  if (!$('#rx')) return;
  let extra = [];
  const B = ['aplus', 'a', 'b', 'c', 'd', 'e', 'f'], BL = ['A+', 'A', 'B', 'C', 'D', 'E', 'F'];
  const scheme = () => SCHEME.forClass($('#rc').value);
  const group = () => ($('#rg') && $('#rg').value) || '';
  const drawGroup = () => {
    const s = scheme(); extra = [];
    $('#rgw').innerHTML = s && s.groups.length > 1 ? `<label>Group</label><select id="rg">${opts(s.groups)}</select>` : '';
    if ($('#rg')) $('#rg').onchange = () => { extra = []; draw(); };
    draw();
  };
  const draw = async () => {
    const s = scheme(); if (!s) { $('#rt').innerHTML = ''; return; }
    const g = s.get(group());
    // v4M.7: a class whose result is made from the marks of each student has no class summary to type
    const ex = $('#rx').value, cl = $('#rc').value, fm = ((D() || {}).results || []).some(r => r.exam === ex && r.class === cl && (r.group || '') === group() && r.status === 'From marks');
    const show = on => { ['#re', '#rs'].forEach(q => { const el = $(q); if (el) el.style.display = on ? '' : 'none'; }); const lb = $('#re') && $('#re').previousElementSibling; if (lb && lb.tagName === 'LABEL') lb.style.display = on ? '' : 'none'; };
    if (fm) { show(false);
      $('#rt').innerHTML = `<div class="msg n" id="rfm"><b>Class ${esc(cl)}${group() ? ' (' + esc(group()) + ')' : ''}, ${esc(ex)}: the result is already made from the marks of each student.</b> Nothing to enter here. To change it, correct the marks. <button type="button" class="btn alt" id="rfmgo">Open the marks of Class ${esc(cl)}</button></div>`;
      $('#rfmgo').onclick = () => { MK.setCtx({ exam: ex, class: cl, section: '', group: group() }); go('marks'); }; return; }
    show(true);
    let saved = [];
    if (navigator.onLine) { try { const j = await api('getResults', { emis: S.emis, exam: $('#rx').value, class: $('#rc').value, group: group() }); saved = j.rows || []; } catch (e) { } }
    saved.forEach(r => { if (!g.fixed.some(f => f[0] === r.subject) && !g.grades.includes(r.subject) && r.subject !== 'OVERALL' && !extra.some(x => x[0] === r.subject)) extra.push([r.subject, r.max_marks]); });
    const val = (sub, b) => { const r = saved.find(x => x.subject === sub); return r ? r[b] : ''; };
    const markRow = ([sub, max]) => `<div class="sb" data-s="${esc(sub)}" data-m="${max || ''}" data-mode="marks"><b>${esc(sub === 'OVERALL' ? 'OVERALL (whole class)' : sub)}</b>${max ? ` <span class="muted">/ ${max}</span>` : ''}
      <div class="bands">${B.map((b, k) => `<div><span>${BL[k]}</span><input data-b="${b}" value="${esc(val(sub, b))}" inputmode="numeric"></div>`).join('')}</div></div>`;
    const gradeRow = sub => `<div class="sb" data-s="${esc(sub)}" data-mode="grade"><b>${esc(sub)}</b> <span class="muted">(graded A–D)</span>
      <div class="bands">${['a', 'b', 'c', 'd'].map((b, k) => `<div><span>${'ABCD'[k]}</span><input data-b="${b}" value="${esc(val(sub, b))}" inputmode="numeric"></div>`).join('')}</div></div>`;
    $('#rt').innerHTML = markRow(['OVERALL', '']) + g.fixed.map(markRow).join('') + extra.map(markRow).join('') + g.grades.map(gradeRow).join('');
    $('#re').innerHTML = opts(g.electives.filter(x => !extra.some(e => e[0] === x)), '', g.electives.length ? '— choose to add —' : 'None for this class');
    $('#re').onchange = () => { if ($('#re').value) { extra.push([$('#re').value, g.electiveMax]); draw(); } };
  };
  $('#rc').onchange = drawGroup; $('#rx').onchange = draw; drawGroup();
  $('#rs').onclick = async () => {
    const rows = Array.from(document.querySelectorAll('#rt [data-s]')).map(tr => {
      const o = { subject: tr.dataset.s, mode: tr.dataset.mode, max_marks: tr.dataset.m || '' };
      tr.querySelectorAll('[data-b]').forEach(el => { o[el.dataset.b] = Number(el.value) || 0; }); return o;
    }).filter(o => B.some(b => o[b]));
    if (!rows.length) return toast('Nothing entered');
    const ov = rows.find(r => r.subject === 'OVERALL');
    if (!ov) return toast('Please fill the OVERALL row');
    const total = B.reduce((s, b) => s + ov[b], 0);
    const bad = rows.filter(r => r.mode === 'marks' && r.subject !== 'OVERALL' && B.reduce((s, b) => s + r[b], 0) > total);
    if (bad.length && !confirm(`In ${bad.map(b => b.subject).join(', ')} more students are entered than in OVERALL (${total}). Save anyway?`)) return;
    const p = { emis: S.emis, exam: $('#rx').value, class: $('#rc').value, group: group(), rows };
    if (((D() || {}).results || []).some(r => r.exam === p.exam && r.class === p.class && (r.group || '') === p.group && r.status === 'From marks')) return toast('This class result is made from the marks of each student. Correct the marks instead.');
    if (!(await queue('saveResults', p, `Results ${p.exam} Class ${p.class}`))) return;
    const d = D(); d.results = d.results.filter(r => !(r.exam === p.exam && r.class === p.class && r.group === p.group)).concat([{ exam: p.exam, class: p.class, group: p.group, status: 'Not sent yet' }]);
    saveD(d); back();
  };
};

/* ---------- approvals ---------- */
V.approvals = () => `<div class="card"><h2>Waiting for approval</h2>
  <input type="search" id="aq" class="search" placeholder="Search institution, EMIS, type, month or person" autocomplete="off">
  <div class="seg" id="ak"></div><p class="muted" id="an"></p><div class="list" id="al"><p class="muted">${navigator.onLine ? 'Loading…' : 'Approvals need internet.'}</p></div></div>`;
const KIND = { Family: 'Family details', Corrections: 'Correction', Enrolment: 'Enrolment', FeeCollection: 'Fees', FeeDeposits: 'Deposit', Results: 'Results', Employees: 'Staff record', Transfers: 'Transfer', Facilities: 'Building', CommunityTeachers: 'Not on post', Attachments: 'Surplus attachment' };
BIND.approvals = async () => {
  if (!navigator.onLine) return;
  const j = await api('listPending', {});
  const items = (j.items || []).map((x, k) => Object.assign(x, { _k: k }));
  S.boot.pending = items.length; LS.set('boot', S.boot);
  S.pendingItems = items;
  if (!items.length) { $('#al').innerHTML = '<p class="muted">Nothing is waiting.</p>'; $('#aq').hidden = true; return; }
  const ageDays = x => { const d = String(x.submitted_on || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? Math.floor((Date.parse(today()) - Date.parse(d)) / 864e5) : 0; };
  items.sort((a, b) => String(a.submitted_on).localeCompare(String(b.submitted_on)));     // oldest first
  let kind = LS.get('a_kind', ''); if (kind && !items.some(x => x.sheet === kind)) kind = '';
  const counts = {}; items.forEach(x => { counts[x.sheet] = (counts[x.sheet] || 0) + 1; });
  const hay = x => [x.inst, x.emis, KIND[x.sheet] || x.sheet, x.what, x.submitted_by, dmy(x.submitted_on)].join(' ').toLowerCase();
  const draw = () => {
    $('#ak').innerHTML = `<button class="${kind ? '' : 'on'}" data-k="">All ${items.length}</button>` + Object.keys(counts).sort((a, b) => counts[b] - counts[a])
      .map(k => `<button class="${kind === k ? 'on' : ''}" data-k="${k}">${KIND[k] || k} ${counts[k]}</button>`).join('');
    $('#ak').querySelectorAll('button').forEach(b => b.onclick = () => { kind = b.dataset.k; LS.set('a_kind', kind); draw(); });
    const words = $('#aq').value.toLowerCase().split(/\s+/).filter(Boolean);
    const f = items.filter(x => (!kind || x.sheet === kind) && words.every(w => hay(x).includes(w)));
    const late = f.filter(x => ageDays(x) > 3).length;
    $('#an').textContent = `${f.length} shown, oldest first${late ? ` · ${late} waiting more than 3 days` : ''}. Tap an item to see the full record and decide.`;
    $('#al').innerHTML = f.slice(0, 1000).map(x => { const a = ageDays(x);
      return `<div class="it tap" onclick="openReview(${x._k})"><div class="grow"><b>${esc(nameCase(x.inst))}</b> <span class="pill">${KIND[x.sheet] || x.sheet}</span><div class="sub">${esc(x.what)}</div><div class="sub">${esc(dmy(x.submitted_on))} · ${esc(x.submitted_by)}</div></div>`
        + `<span class="age ${a > 3 ? 'late' : ''}">${a < 1 ? 'today' : a + (a === 1 ? ' day' : ' days')}</span><span class="chev">›</span></div>`; }).join('')
      + (f.length > 1000 ? `<p class="muted">First 1,000 shown. Search or choose a type to narrow the list.</p>` : '') || '<p class="muted">No item matches.</p>';
  };
  $('#aq').oninput = draw; draw();
};
window.openReview = k => { const x = S.pendingItems.find(i => i._k === k); go('review', x); };

/* ---------- about ---------- */
V.about = () => `<div class="card about">
  <h2>District School Data System</h2>
  <p>District Education Office (Male) Muzaffarabad, Elementary &amp; Secondary Education Department, Azad Jammu &amp; Kashmir.</p>
  <h3>Purpose</h3>
  <p>One place where schools, Assistant Education Officers, the Deputy District Education Officer and the District Education Office keep staff, posts, enrolment, fees and examination results up to date. Each fact is entered once, by the institution closest to it; vacancy positions, staff statements and performance reports are produced from it, so the same data is not asked for again.</p>
  <h3>Developer</h3>
  <p>Conceived and developed by <b>Dr. Muhammad Naeem Khwaja</b>, District Education Officer (Male), Muzaffarabad, as a personal initiative for the district. Trial launched in November 2026.</p>
  <h3>Ownership of data</h3>
  <p>The system and all data entered in it belong to the District Education Office (Male) Muzaffarabad. Data is visible only to the institution that entered it and the officers who supervise it.</p>
  <h3>Help</h3>
  <p>For PINs, corrections or problems, contact the District Education Office (Male), L Block, District Complex Muzaffarabad, phone 05822-960010.</p>
  <p class="muted">Version: November 2026</p></div>`;

/* ---------- settings ---------- */
V.settings = () => {
  const i = inst(), isInst = i.level && i.level !== 'Office' && role() !== 'VERIFIER';
  return `${isInst ? `<div class="card" id="hf"><h2>Head of institution</h2>
  <label>Name of head / in-charge</label><input name="head_name" value="${esc(i.head_name)}">
  <label>Mobile</label><input name="head_mobile" value="${esc(i.head_mobile)}" inputmode="tel">
  <h3>App focal person</h3><p class="muted">The member of staff nominated by the head to keep the app up to date.</p>
  <div class="row"><div><label>Name</label><input name="focal_name" value="${esc(i.focal_name)}"></div><div><label>Designation</label><input name="focal_designation" value="${esc(i.focal_designation)}"></div></div>
  <label>Mobile (WhatsApp)</label><input name="focal_mobile" value="${esc(i.focal_mobile)}" inputmode="tel"><button class="btn" id="hs">Save</button></div>` : ''}
  ${DEO_ROLE() ? `<div class="card" id="distcard"><h2>District copy for working offline</h2>
  <p class="muted">Every institution's staff, posts, service history, enrolment, fees, results, attendance summaries, building profiles and SMCs, kept on this device. After the first download only the changes come, when the app opens and every 30 minutes. Student names stay in the school registers and are not part of it.</p>
  <p id="distst">${distStatus()}</p>
  <button class="btn" onclick="DIST.sync(true)">${DIST.has() ? 'Update now' : 'Download district copy'}</button>
  <p class="muted">${DIST.has() ? 'Signing out removes it from this device.' : 'The first download is a few megabytes: Wi-Fi is best. It goes on in parts; keep the app open.'}</p></div>` : ''}
  ${DEO_ROLE() ? `<div class="card"><h2>Logins and what each can see</h2><p class="muted">Every login with its role and reach, and the latest lookups of other institutions' records (leaving certificates, transfers).</p><button class="btn alt" onclick="go('logins')">Open</button></div>` : ''}
  <div class="card"><h2>Change PIN</h2><label>Current PIN</label><input id="p0" type="password" inputmode="numeric">
  <label>New 6-digit PIN</label><input id="p1" type="password" inputmode="numeric" maxlength="6"><button class="btn" id="pc">Change PIN</button>
  <p class="muted">Keep the PIN with the head. On handing over charge, the new head should change it.</p></div>
  <div class="card"><h2>This phone</h2><p class="muted">Signed in as ${esc(S.user.code)} (${esc(S.user.role)}). Waiting to send: ${outbox().length}.</p>
  <label>Person entering data on this phone</label><input id="op" value="${esc(S.operator)}"><button class="btn alt" onclick="if($('#op').value.trim().length>2){S.operator=$('#op').value.trim();LS.set('operator',S.operator);toast('Saved')}">Save name</button>
  <button class="btn alt" onclick="WARM.now()">Refresh now</button> <button class="btn alt" onclick="go('sent')">Sent entries</button>
  <button class="btn warn" onclick="signOut()">Sign out</button><p class="muted">Signing out removes this login's data from this device.</p>
  <button class="btn alt" onclick="go('about')">About this app</button></div>
  <div class="card"><h2>Offline copies</h2><p class="muted" id="stu">Checking space…</p>
  <p class="muted">Copies of schools, registers, marks and reports kept for working without internet. Clearing them deletes nothing on the server; they come back when opened again.</p>
  <button class="btn alt" id="stc">Clear offline copies</button></div>`;
};
BIND.settings = () => {
  (async () => { const u = await STORE.usage(), el = $('#stu'); if (!el) return; const mb = x => (x / 1048576).toFixed(1) + ' MB';
    const sm = STORE.small(), kb = n => Math.round(n / 1024) + ' KB';
    el.innerHTML = esc((STORE.ok ? 'Large storage in use' : 'Large storage not available on this phone at the moment: copies are kept only while the app is open') + (u ? `: ${mb(u.usage || 0)} used of ${u.quota > 1e10 ? 'more than 10 GB' : mb(u.quota || 0)} available to the app.` : '.'))
      + `<br>Small storage (limit about 5 MB): ${kb(sm.total)} used. Largest: ${sm.top.map(([k, n]) => esc(k) + ' ' + kb(n)).join(', ') || 'none'}.`; })();
  $('#stc').onclick = async () => { if (outbox().length) return toast('First let the waiting entries be sent (' + outbox().length + ').');
    if (!confirm('Clear the offline copies on this phone? Nothing is deleted on the server.')) return; await STORE.clearCopies(); toast('Offline copies cleared'); refreshInst(true); render(); };
  if ($('#hs')) $('#hs').onclick = async () => {
    const f = formData($('#hf')); Object.keys(f).forEach(k => { if (!String(f[k]).trim()) delete f[k]; }); f.emis = S.emis;
    for (const k of ['head_mobile', 'focal_mobile']) if (f[k] && !/^0\d{10}$/.test(f[k].replace(/\D/g, ''))) return toast('Mobile numbers should be 11 digits starting with 0');
    if (!(await queue('updateHead', f, 'Head and focal person'))) return;
    const b = S.boot.institutions.find(x => x.emis === S.emis); if (b) Object.assign(b, f); LS.set('boot', S.boot);
    const d = D(); if (d) { Object.assign(d.inst, f); saveD(d); } toast('Saved');
  };
  $('#pc').onclick = async () => {
    if (!navigator.onLine) return toast('Changing the PIN needs internet');
    const j = await api('changePin', { old: $('#p0').value, pin: $('#p1').value });
    if (!j.ok) return toast(j.error);
    toast('PIN changed. Please sign in with the new PIN.'); signOut(true);
  };
};



/* =====================================================================
   NAVIGATION SHELL — side menu, one-tap home, offline scope
   ===================================================================== */
const ICON = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  office: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2M10 21v-3h4v3"/></svg>',
  inst: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 10l9-5 9 5-9 5z"/><path d="M7 12v5c0 1.5 2.5 3 5 3s5-1.5 5-3v-5M21 10v6"/></svg>',
  staff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4.5-6.2"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/></svg>',
  report: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/></svg>',
  posts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M8 15h4"/></svg>',
  enrol: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v14M8 9h8M8 13h8M8 17h5"/></svg>',
  fees: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8.5"/><path d="M9 9.5h5.5a1.75 1.75 0 0 1 0 3.5H9.5M9 13h5.5a1.75 1.75 0 0 1 0 3.5H9M12 7v2.5M12 16.5V19"/></svg>',
  results: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 18l5-6 4 3 7-9"/><path d="M20 6v4h-4"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  building: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 21h18M5 21V8l7-4 7 4v13M9 21v-5h6v5M9 11h2M13 11h2"/></svg>',
  attendance: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M8.5 15l2.2 2.2 4.8-4.7"/></svg>',
  impl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5A8.5 8.5 0 0 1 20.5 12H12z" fill="currentColor" stroke="none" opacity=".35"/><path d="M8.5 12.5l2.3 2.3 4.7-5"/></svg>',
  timetable: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11M15 9v11M3 14.5h18"/></svg>',
  smc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="7" r="3"/><circle cx="5" cy="10" r="2.3"/><circle cx="19" cy="10" r="2.3"/><path d="M7 20a5 5 0 0 1 10 0M1.5 19a3.6 3.6 0 0 1 5.5-3M22.5 19a3.6 3.6 0 0 0-5.5-3"/></svg>',
  students: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="7" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0M3 11h3M18 11h3"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8 14h2M14 14h2M8 17h2"/></svg>'
};

const NAV = (() => {
  const isOfficer = () => role() && role() !== 'SCHOOL';
  const items = () => {
    const i = inst(), isOffice = i.level === 'Office', primary = i.level === 'Primary' && role() === 'SCHOOL';
    const p = (S.boot && S.boot.pending) || 0;
    if (role() === 'VERIFIER') return [
      { id: 'verify', label: 'Records to verify', icon: 'check', on: S.view === 'verify' || S.view === 'emp', go: () => { S.stack = []; jump('verify'); } },
      { sec: '' },
      { id: 'settings', label: 'Settings', icon: 'settings', on: S.view === 'settings', go: () => jump('settings') },
      { id: 'about', label: 'About', icon: 'info', on: S.view === 'about', go: () => jump('about') }];
    if (isOfficer()) return [
      { id: 'dash', label: 'Dashboard', icon: 'home', on: S.view === 'home' && !S.emis, go: () => { S.emis = null; LS.del('emis'); S.stack = []; S.view = 'home'; render(); } },
      { id: 'impl', label: 'Implementation', icon: 'impl', on: (S.view === 'impl' && (!S.emis || S.emis === S.user.scope)) || S.view === 'cert', go: () => { S.emis = null; LS.del('emis'); jump('impl'); } },
      { id: 'office', label: 'My office', icon: 'office', on: S.view === 'home' && S.emis === S.user.scope, go: () => pick(S.user.scope) },
      { id: 'institutions', label: 'Institutions', icon: 'inst', on: S.view === 'institutions', go: () => jump('institutions') },
      { id: 'search', label: 'Staff search', icon: 'search', on: S.view === 'search', go: () => jump('search') },
      { id: 'approvals', label: 'Approvals', icon: 'check', count: p, on: S.view === 'approvals' || S.view === 'review', go: () => jump('approvals') },
      { id: 'reports', label: 'Reports', icon: 'report', on: S.view === 'reports' || S.view === 'report', go: () => jump('reports') },
      { id: 'calendar', label: 'Calendar', icon: 'calendar', on: S.view === 'calendar', go: () => jump('calendar') },
      ...(String(S.user.code).toUpperCase() === 'DEO' && role() === 'DEO_OFFICE' ? [{ id: 'verifiers', label: 'Verifier logins', icon: 'staff', on: S.view === 'verifiers', go: () => jump('verifiers') }] : []),
      { sec: S.emis && S.emis !== S.user.scope ? (i.name || S.emis) : '' },
      ...(S.emis && S.emis !== S.user.scope ? [
        { id: 'ihome', label: 'Overview', icon: 'home', on: S.view === 'home' && !!S.emis, go: () => jump('home') },
        { id: 'iimpl', label: 'Implementation', icon: 'impl', on: S.view === 'impl', go: () => jump('impl') },
        { id: 'istaff', label: 'Staff', icon: 'staff', on: S.view === 'staff', go: () => jump('staff') },
        { id: 'iposts', label: 'Posts', icon: 'posts', on: S.view === 'posts', go: () => jump('posts') },
        ...(isOffice ? [] : [
          { id: 'itimetable', label: 'Timetable', icon: 'timetable', on: ['timetable', 'ttprint'].includes(S.view), go: () => jump('timetable') },
          { id: 'iattendance', label: 'Attendance', icon: 'attendance', on: ['attendance', 'tatt', 'satt', 'attmonth'].includes(S.view), go: () => jump('attendance') },
          { id: 'istudents', label: 'Students', icon: 'students', on: ['students', 'student', 'sleft', 'sprint', 'sregs', 'sreg'].includes(S.view), go: () => jump('students') },
          { id: 'ienrol', label: 'Enrolment', icon: 'enrol', on: S.view === 'enrol', go: () => jump('enrol') },
          { id: 'ifees', label: 'Fees', icon: 'fees', on: S.view === 'fees', go: () => jump('fees') },
          { id: 'iresults', label: 'Results', icon: 'results', on: ['results', 'marks', 'mksub', 'mkgrid', 'mresult'].includes(S.view), go: () => jump('results') },
          { id: 'ibuilding', label: 'Building', icon: 'building', on: S.view === 'building', go: () => jump('building') },
          { id: 'ismc', label: 'School committee (SMC)', icon: 'smc', on: ['smc', 'smcm', 'smcmeet'].includes(S.view), go: () => jump('smc') }])
      ] : []),
      { sec: '' },
      { id: 'settings', label: 'Settings', icon: 'settings', on: S.view === 'settings', go: () => jump('settings') },
      { id: 'about', label: 'About', icon: 'info', on: S.view === 'about', go: () => jump('about') }
    ];
    return [
      { id: 'home', label: 'My school', icon: 'home', on: S.view === 'home', go: () => jump('home') },
      { id: 'impl', label: 'Implementation', icon: 'impl', on: S.view === 'impl', go: () => jump('impl') },
      { id: 'staff', label: 'Staff and posts', icon: 'staff', on: S.view === 'staff' || S.view === 'emp' || S.view === 'receive' || S.view === 'posts', go: () => jump('staff') },
      { id: 'timetable', label: 'Timetable', icon: 'timetable', on: ['timetable', 'ttprint'].includes(S.view), go: () => jump('timetable') },
      { id: 'attendance', label: 'Attendance', icon: 'attendance', on: ['attendance', 'tatt', 'satt', 'attmonth'].includes(S.view), go: () => jump('attendance') },
      { id: 'students', label: 'Students', icon: 'students', on: ['students', 'student', 'withdraw', 'slc', 'simport', 'sleft', 'sprint', 'sregs', 'sreg', 'sfix', 'slcp'].includes(S.view), go: () => jump('students') },
      { id: 'enrol', label: 'Enrolment', icon: 'enrol', on: S.view === 'enrol', go: () => jump('enrol') },
      { id: 'fees', label: primary ? 'Fees (by AEO)' : 'Fees', icon: 'fees', on: S.view === 'fees' || S.view === 'deposit', go: () => jump('fees') },
      { id: 'results', label: 'Results', icon: 'results', on: ['results', 'marks', 'mksub', 'mkgrid', 'mresult'].includes(S.view), go: () => jump('results') },
      { id: 'building', label: 'Building', icon: 'building', on: S.view === 'building', go: () => jump('building') },
      { id: 'smc', label: 'School committee (SMC)', icon: 'smc', on: ['smc', 'smcm', 'smcmeet'].includes(S.view), go: () => jump('smc') },
      { id: 'reports', label: 'Reports', icon: 'report', on: S.view === 'reports' || S.view === 'report', go: () => jump('reports') },
      { id: 'calendar', label: 'School calendar', icon: 'calendar', on: S.view === 'calendar', go: () => jump('calendar') },
      { sec: '' },
      { id: 'settings', label: 'Settings', icon: 'settings', on: S.view === 'settings', go: () => jump('settings') },
      { id: 'about', label: 'About', icon: 'info', on: S.view === 'about', go: () => jump('about') }
    ];
  };
  let list = [];
  function render() {
    list = items();
    $('#nav').innerHTML = list.map((it, k) => it.sec !== undefined ? (it.sec ? `<li class="sec">${esc(it.sec)}</li>` : '<li class="sec"></li>')
      : `<li><a class="${it.on ? 'on' : ''}" onclick="NAV.pick(${k})">${ICON[it.icon] || ''}<span>${esc(it.label)}</span>${it.count ? `<span class="ct">${it.count}</span>` : ''}</a></li>`).join('');
    $('#sidefoot').innerHTML = `${esc(nameCase(S.user.name))}<br>${esc(S.user.code)}${S.operator ? ' · ' + esc(S.operator) : ''}`;
  }
  return {
    render, pick: k => { const it = list[k]; close(); if (it && it.go) it.go(); },
    open() { $('#side').classList.add('open'); $('#scrim').hidden = false; },
    close, toggle() { $('#side').classList.contains('open') ? close() : NAV.open(); }
  };
  function close() { $('#side').classList.remove('open'); $('#scrim').hidden = true; }
})();
/** go to a top-level screen: resets the back stack so Back returns to home */
function jump(view, arg) { S.stack = []; S.view = view; S.arg = arg; try { history.pushState({ v: view }, ''); } catch (e) { } render(); window.scrollTo(0, 0); }
$('#menu').onclick = () => NAV.toggle();
$('#scrim').onclick = () => NAV.close();
$('#title').onclick = () => { if (!S.token) return; if (role() === 'SCHOOL') jump('home'); else { S.emis = null; LS.del('emis'); jump('home'); } };

/* ---------- offline scope store (IndexedDB; falls back to memory) ---------- */
const SCOPE = (() => {
  let db = null, mem = null;
  const open = () => new Promise(res => {
    if (db) return res(db);
    try {
      const r = indexedDB.open('sds', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { db = r.result; res(db); };
      r.onerror = () => res(null);
    } catch (e) { res(null); }
  });
  const key = () => 'scope_' + (S.user ? S.user.code : '');
  async function get() {
    await DIST.load(); const dc = DIST.scope(); if (dc) return dc;   // v4N.4: the district copy, when downloaded
    if (mem) return mem;
    const d = await open(); if (!d) return null;
    return new Promise(res => { try { const t = d.transaction('kv').objectStore('kv').get(key()); t.onsuccess = () => { mem = t.result || null; res(mem); }; t.onerror = () => res(null); } catch (e) { res(null); } });
  }
  async function set(v) {
    mem = v; const d = await open(); if (!d) return;
    try { d.transaction('kv', 'readwrite').objectStore('kv').put(v, key()); } catch (e) { }
  }
  async function refresh(force) {
    if (!S.token || role() === 'SCHOOL' || !navigator.onLine) return;
    await DIST.load(); if (DIST.has()) return DIST.sync(false);   // v4N.4: changes only, instead of the whole copy every six hours
    const cur = await get();
    if (!force && cur && Date.now() - (cur.at || 0) < 6 * 3600e3) return;
    try { const j = await api('downloadScope', {}); if (j.ok) { j.at = Date.now(); await set(j); toast('Offline copy updated'); } } catch (e) { }
  }
  /** build a getInstitution-like record from the offline copy */
  async function institution(emis) {
    await DIST.load(); if (DIST.has()) return DIST.institution(emis);   // v4N.4
    const sc = await get(); if (!sc) return null;
    const i = sc.institutions.find(x => x.emis === emis); if (!i) return null;
    return { inst: i, posts: sc.posts.filter(p => p.ddo === i.ddo), employees: sc.employees.filter(e => e.emis === emis),
      ddoFilled: null, enrolment: [], fees: [], deposits: [], results: [], transfersOut: [], transfersIn: [], departures: [], returned: [], offline: true, generated: sc.generated };
  }
  return { get, set, refresh, institution, clear: () => { mem = null; } };
})();

/* ============ v4N.4: district copy for the DEO office (every row of the main tables, kept up to date by changes only) ============ */
const DIST = (() => {
  let db = null, mem = {}, meta = null, busy = false, cache = {};
  const ok = () => !!S.token && DEO_ROLE();
  const open = () => new Promise(res => {
    if (db) return res(db);
    try { const r = indexedDB.open('sds-dist', 1); r.onupgradeneeded = () => r.result.createObjectStore('t'); r.onsuccess = () => { db = r.result; res(db); }; r.onerror = () => res(null); } catch (e) { res(null); }
  });
  const put = async (k, v) => { const d = await open(); if (!d) return; await new Promise(res => { try { const t = d.transaction('t', 'readwrite'); t.objectStore('t').put(v, k); t.oncomplete = res; t.onerror = res; } catch (e) { res(); } }); };
  const dev = () => { let v = LS.get('dist_dev', ''); if (!v) { v = Array.from(crypto.getRandomValues(new Uint8Array(12))).map(b => b.toString(16).padStart(2, '0')).join(''); LS.set('dist_dev', v); } return v; };
  /** read the copy from the phone into memory (once) */
  async function load() {
    if (meta || !ok()) return;
    const d = await open(); if (!d) return;
    await new Promise(res => { try { const st = d.transaction('t').objectStore('t'), rq = st.openCursor();
      rq.onsuccess = () => { const c = rq.result; if (!c) return res(); if (c.key === '_meta') meta = c.value; else mem[c.key] = c.value; c.continue(); }; rq.onerror = () => res(); } catch (e) { res(); } });
    if (meta && meta.user !== S.user.code) { mem = {}; meta = null; }
  }
  const has = () => !!(meta && meta.at && (meta.all || []).every(T => mem[T]));
  function apply(T, x) {
    let t = mem[T]; if (x.full || !t) t = { head: x.head, rows: {} };
    x.del.forEach(h => { delete t.rows[h]; }); x.add.forEach(a => { t.rows[a[0]] = a.slice(1); });
    t.head = x.head; t.gen = x.gen;
    if (Object.keys(t.rows).length !== x.rows) t.gen = '';   // does not add up: the next update sends this table whole
    mem[T] = t; delete cache[T];
  }
  /** download: the first time table by table (with progress), afterwards only the changes of all tables in one request */
  async function sync(first) {
    await load();
    if (!ok() || busy || !navigator.onLine) return;
    if (!has() && !first) return;
    busy = true; S.distMsg = ''; const all = (meta && meta.all) || null;
    try {
      const missing = all ? all.filter(T => !mem[T] || !mem[T].gen) : null;
      if (!all || missing.length) {
        let list = missing || ['Institutions'];
        for (let k = 0; k < list.length; k++) {
          S.distMsg = 'Downloading the district copy… ' + (k + 1) + ' of ' + list.length; showDist();
          const j = await api('offlineSync', { device: dev(), tables: [list[k]], base: {} }, 120000);
          if (!j.ok) throw new Error(j.error || 'not sent'); if (!j.tables || !j.all) throw new Error('the server did not send the copy (is Code.gs of v4N.4 or later deployed?)');
          Object.keys(j.tables).forEach(T => { apply(T, j.tables[T]); });
          for (const T of Object.keys(j.tables)) await put(T, mem[T]);
          if (!all && k === 0) { list = j.all.filter(T => !mem[T] || !mem[T].gen); k = -1; meta = { all: j.all, user: S.user.code }; }
        }
      } else {
        S.distMsg = 'Checking for changes…'; showDist();
        const base = {}; all.forEach(T => { base[T] = (mem[T] || {}).gen || ''; });
        const j = await api('offlineSync', { device: dev(), base }, 120000);
        if (!j.ok) throw new Error(j.error || 'not sent'); if (!j.tables) throw new Error('the server did not send the changes (is Code.gs of v4N.4 or later deployed?)');
        let n = 0; for (const T of Object.keys(j.tables)) { const x = j.tables[T]; n += x.add.length + x.del.length; if (x.full || x.add.length || x.del.length || x.gen !== (mem[T] || {}).gen) { apply(T, x); await put(T, mem[T]); } }
        meta.lastChanges = n; meta.all = j.all || all;
      }
      meta.at = Date.now(); meta.user = S.user.code; await put('_meta', meta); S.distMsg = '';
      if (first) toast('District copy downloaded');
    } catch (e) { S.distMsg = 'Not updated: ' + (e.message || 'no connection') + '. It will try again.'; }
    finally { busy = false; showDist(); }
  }
  function objs(T) {
    const t = mem[T]; if (!t) return [];
    if (cache[T] && cache[T].gen === t.gen) return cache[T].v;
    const h = t.head, v = Object.values(t.rows).map(r => { const o = {}; h.forEach((k, i) => { o[k] = r[i] == null ? '' : r[i]; }); return o; });
    cache[T] = { gen: t.gen, v }; return v;
  }
  const stamp = () => meta && meta.at ? new Date(meta.at) : null;
  const gen = () => { const d = stamp(); if (!d) return ''; const p2 = x => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
  /** the same shape as the officers' offline copy (institution lists, staff search) */
  function scope() {
    if (!has()) return null;
    const off = { emis: S.user.scope, name: (((S.boot && S.boot.institutions) || []).find(x => x.emis === S.user.scope) || {}).name || 'District Education Office', level: 'Office', ddo: S.user.scope, halqa: '', aeo_circle: '' };
    const insts = [off].concat(objs('Institutions'));
    const lastEnr = {}, enr = {}; objs('Enrolment').forEach(r => { if (!lastEnr[r.emis] || r.month > lastEnr[r.emis]) lastEnr[r.emis] = r.month; });
    objs('Enrolment').forEach(r => { if (r.month === lastEnr[r.emis]) enr[r.emis] = (enr[r.emis] || 0) + Number(r.boys || 0) + Number(r.girls || 0); });
    const lastFee = {}; objs('FeeCollection').forEach(r => { if (!lastFee[r.emis] || r.month > lastFee[r.emis]) lastFee[r.emis] = r.month; });
    const figures = {}; insts.forEach(i => { figures[i.emis] = { enrolMonth: lastEnr[i.emis] || '', enrol: enr[i.emis] || 0, feeMonth: lastFee[i.emis] || '' }; });
    return { generated: gen(), at: meta.at, district: true, institutions: insts, employees: objs('Employees').filter(e => e.record_state !== 'Left'), posts: objs('Posts'), figures, facilities: objs('Facilities') };
  }
  const TEACH = /teacher|specialist|instructor|headmaster|principal|qari|mualim|moalim|lecturer/i, LEGACY = ['Posted against another post', 'Appointed against another post'];
  /** one institution's record built on the phone, as the server's getInstitution builds it (without the "details missing" lists) */
  function institution(E) {
    if (!has()) return null;
    const i = objs('Institutions').find(x => x.emis === E) || (E === S.user.scope ? { emis: E, name: E, level: 'Office', ddo: E } : null); if (!i) return null;
    const ddo = i.ddo || E, live = r => r.record_state !== 'Left', all = objs('Employees');
    const emps = all.filter(e => e.emis === E && live(e)), attached = all.filter(e => e.attached_to === E && live(e));
    const posts = objs('Posts').filter(r => r.ddo === ddo), ps = {}; posts.forEach(r => { ps[r.post_id] = r; });
    const ddoEmps = all.filter(e => live(e) && ps[e.post_id]);
    const filled = {}; ddoEmps.forEach(e => { if (e.placement !== 'Current charge basis') filled[e.post_id] = (filled[e.post_id] || 0) + 1; });
    const st = { teaching: {}, nonTeaching: {}, basis: { officiating: 0, currentCharge: 0, sameScale: 0, unstated: 0 }, additionalCharge: 0, total: 0, surplus: 0 };
    ddoEmps.forEach(e => { const g = TEACH.test(e.own_designation || e.designation) ? st.teaching : st.nonTeaching, s2 = e.service_status || 'Regular'; g[s2] = (g[s2] || 0) + 1; st.total++;
      if (e.charge_type) st.additionalCharge++; if (e.surplus) st.surplus++;
      if (outOfTitle(e)) { const b = LEGACY.indexOf(e.placement) >= 0 || !e.placement ? 'Basis not stated' : e.placement;
        if (b === 'Officiating basis') st.basis.officiating++; else if (b === 'Current charge basis') st.basis.currentCharge++; else if (b === 'Basis not stated') st.basis.unstated++; else st.basis.sameScale++; } });
    const now = new Date(), months = []; for (let k = 0; k < 4; k++) { const d = new Date(now.getFullYear(), now.getMonth() - k, 1); months.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')); }
    const sess = (now.getMonth() + 1 >= 3 ? now.getFullYear() : now.getFullYear() - 1) + '-03';
    const mine = T => objs(T).filter(r => r.emis === E);
    const res = []; mine('Results').forEach(r => { if (!res.some(x => x.exam === r.exam && x.class === r.class && x.group === r.group)) res.push({ exam: r.exam, class: r.class, group: r.group, status: r.status }); });
    const returned = [];
    [['Enrolment', 'Enrolment'], ['FeeCollection', 'Fees'], ['FeeDeposits', 'Deposit'], ['Results', 'Results'], ['Facilities', 'Building profile'], ['CommunityTeachers', 'Staff not on posts']].forEach(([T, w]) =>
      mine(T).filter(r => r.status === 'Returned').forEach(r => returned.push({ what: w + ' ' + (r.month || r.exam || r.name || ''), remark: r.remark || '', by: r.reviewed_by || '', on: r.reviewed_on || '' })));
    emps.filter(e => /^Returned/.test(e.verified || '')).forEach(e => returned.push({ what: 'Employee record: ' + e.name, remark: String(e.verified).replace(/^Returned:\s*/, ''), by: e.verified_by, on: e.verified_on }));
    return {
      inst: i, posts, employees: emps.concat(attached.map(r => Object.assign({}, r, { attached_here: 1 }))),
      community: mine('CommunityTeachers').filter(r => r.state !== 'Left'),
      smc: { members: mine('SMCMembers'), meetings: mine('SMCMeetings').sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 30) },
      attachments: objs('Attachments').filter(r => (r.to_emis === E || r.from_emis === E) && r.status === 'Pending DEO'),
      ddoFilled: filled, ddoStaff: st,
      enrolment: mine('Enrolment').filter(r => months.indexOf(r.month) >= 0 || r.month >= sess),
      challans: mine('Challans').slice(-60), fees: mine('FeeCollection').filter(r => months.indexOf(r.month) >= 0),
      deposits: mine('FeeDeposits').slice(-30), feeOpening: mine('FeeOpening').filter(r => r.session === sess)[0] || null,
      feesSession: mine('FeeCollection').filter(r => r.fee_head === 'annual_fund' && r.month >= sess), results: res,
      transfersOut: objs('Transfers').filter(r => r.from_emis === E).slice(-30), transfersIn: objs('Transfers').filter(r => r.to_emis === E).slice(-30),
      departures: mine('Departures').slice(-30), facilities: mine('Facilities')[0] || null, returned,
      corrections: mine('Corrections').slice(-20), family: mine('Family'), staffCards: mine('StaffCards'),   // v4O.3
      offline: true, district: true, generated: gen()
    };
  }
  function info() {
    if (!has()) return null;
    const n = T => mem[T] ? Object.keys(mem[T].rows).length : 0;
    return { at: meta.at, when: gen(), institutions: n('Institutions'), staff: objs('Employees').filter(e => e.record_state !== 'Left').length, rows: (meta.all || []).reduce((a, T) => a + n(T), 0), lastChanges: meta.lastChanges };
  }
  async function wipe() { mem = {}; meta = null; cache = {}; try { if (db) { db.close(); db = null; } indexedDB.deleteDatabase('sds-dist'); } catch (e) { } }
  return { load, sync, has, scope, institution, info, wipe, at: () => (meta && meta.at) || 0, busy: () => busy, institutionStamp: () => gen() };
})();
/** the district-copy line in Settings, kept current while a download runs */
function showDist() { const el = $('#distst'); if (el) el.innerHTML = distStatus(); }
function distStatus() {
  const f = DIST.info();
  return (f ? `Last updated <b>${esc(dmy(f.when.slice(0, 10)))} ${esc(f.when.slice(11))}</b>: ${f.institutions} institutions, ${f.staff} staff in service, ${f.rows.toLocaleString()} rows in all.${f.lastChanges != null ? ' Changes at the last update: ' + f.lastChanges + '.' : ''}` : 'Not downloaded on this device yet.')
    + (S.distMsg ? `<br><b>${esc(S.distMsg)}</b>` : '');
}
// officers: keep the offline copy fresh; when offline and an institution is not cached, use it
/* v4O.3: the DEO office's district copy is used ONLINE too. Opening a school never opened on this device used to show
   "Downloading this institution's data…" and wait for the server (up to two minutes at busy hours), although the district copy
   on the device already held that school's staff, posts, enrolment, fees, results, transfers and building profile. Now the
   school opens at once from the district copy, and the server's fuller record (with the "details missing" lists) replaces it
   quietly in the background, like any other update. Offline, as before, the district copy is used when it is newer. */
(function () {
  const origRefresh = refreshInst;
  window.refreshInst = async function (silent, again, force) {
    if (S.emis && role() !== 'SCHOOL' && role() !== 'VERIFIER') {
      await DIST.load();
      if (DIST.has()) {
        const own = D(), newer = DIST.at() > LS.get('inst_at_' + S.emis, 0);
        if (!own || (own.district && own.generated !== DIST.institutionStamp()) || (!navigator.onLine && newer && !own.district)) {
          const d = DIST.institution(S.emis); if (d) { saveD(d); render(); }
        }
      } else if (!navigator.onLine && !D()) { const d = await SCOPE.institution(S.emis); if (d) { saveD(d); render(); } }
      if (!navigator.onLine) return;
    }
    return origRefresh(silent, again, force);
  };
})();
if (S.token) setTimeout(() => SCOPE.refresh(false), 4000);
setInterval(() => { if (S.token && DEO_ROLE() && !document.hidden) DIST.sync(false); }, 30 * 60e3);   // v4N.4: district copy, changes only

/* ---------- institutions (officers) ---------- */
V.institutions = () => `<div class="card"><h2>Institutions</h2>
  <input id="if" placeholder="Search by name or EMIS code"><div class="seg" id="iseg"></div><div id="il"></div></div>`;
BIND.institutions = async () => {
  const all = (S.boot && S.boot.institutions || []).filter(i => i.level !== 'Office');
  const sc = await SCOPE.get(); const fig = (sc && sc.figures) || {};
  const groups = [['Higher Secondary', i => i.level === 'Higher Secondary'], ['High', i => i.level === 'High'], ['Middle', i => i.level === 'Middle']];
  const circles = [...new Set(all.filter(i => i.level === 'Primary').map(i => i.aeo_circle))].sort();
  circles.forEach(c => groups.push([c ? 'Primary · ' + c : 'Primary', i => i.level === 'Primary' && i.aeo_circle === c]));
  const others = all.filter(i => !['Higher Secondary', 'High', 'Middle', 'Primary'].includes(i.level));
  if (others.length) groups.push(['Other', i => others.includes(i)]);
  let sel = LS.get('inst_group', '');
  const open = {};
  const draw = () => {
    const q = $('#if').value.trim().toLowerCase();
    const vis = groups.filter(([n, f]) => all.some(f));
    $('#iseg').innerHTML = `<button class="${sel === '' ? 'on' : ''}" data-g="">All</button>` + vis.map(([n]) => `<button class="${sel === n ? 'on' : ''}" data-g="${esc(n)}">${esc(n.replace('Primary · ', ''))}</button>`).join('');
    $('#iseg').querySelectorAll('button').forEach(b => b.onclick = () => { sel = b.dataset.g; LS.set('inst_group', sel); draw(); });
    const row = i => { const f = fig[i.emis] || {}; return `<div class="it tap" onclick="pick('${esc(i.emis)}')"><div class="grow"><b>${esc(nameCase(i.name))}</b><div class="sub">${esc(i.emis)}${i.halqa ? ' · ' + esc(i.halqa) : ''}${f.enrol ? ` · ${f.enrol} students (${monthLabel(f.enrolMonth)})` : f.enrolMonth === '' && sc ? ' · <span class="db-no">no enrolment entered</span>' : ''}</div></div><span class="chev">›</span></div>`; };
    $('#il').innerHTML = vis.filter(([n]) => !sel || n === sel).map(([n, f]) => {
      const list = all.filter(i => f(i) && (!q || (i.name + i.emis).toLowerCase().includes(q)));
      if (!list.length) return '';
      const collapsed = !q && !sel && vis.length > 1 && list.length > 12 && !open[n];
      return `<div class="grp tap${collapsed ? '' : ' open'}" onclick="const l=this.nextElementSibling;l.hidden=!l.hidden;this.classList.toggle('open',!l.hidden)"><h3>${esc(n)}</h3><span>${list.length} <i class="chev">›</i></span></div><div class="list" ${collapsed ? 'hidden' : ''}>${list.map(row).join('')}</div>`;
    }).join('') || '<p class="muted">No match.</p>';
  };
  $('#if').oninput = draw; draw();
};

/* ---------- staff search ---------- */
V.search = () => `<div class="card"><h2>Staff search</h2>
  <input id="sq" placeholder="${role() === 'SCHOOL' ? 'Name, CNIC or personnel number' : 'Name, CNIC, personnel number or school'}" autofocus>
  <label class="chk"><input type="checkbox" id="sleft"> Include those who have left (retired, transferred out, died…)</label>
  <p class="muted" id="sn">${role() === 'SCHOOL' ? 'Searches the staff of this institution.' : 'Searches all institutions you supervise. Type at least 3 letters.'}</p>
  <div class="list" id="sr"></div></div>`;
BIND.search = () => {
  let t;
  const run = async () => {
    const q = $('#sq').value.trim();
    if (q.length < 3) { $('#sr').innerHTML = ''; return; }
    $('#sn').textContent = 'Searching…';
    let found = [], offline = false;
    if (navigator.onLine) {
      const lf = $('#sleft').checked ? { left: true } : {};
      try { const j = await api('searchStaff', Object.assign(role() === 'SCHOOL' ? { q, emis: S.emis } : { q }, lf)); if (j.ok) found = j.found; } catch (e) { offline = true; }
    } else offline = true;
    if (offline) {   // offline copy
      const ql = q.toLowerCase(), dg = q.replace(/\D/g, '');
      const sc = await SCOPE.get(); const pool = sc ? sc.employees : ((D() || {}).employees || []);
      const im = {}; (sc ? sc.institutions : [inst()]).forEach(i => { im[i.emis] = i; });
      found = pool.filter(e => e.name.toLowerCase().includes(ql) || (dg.length >= 5 && e.cnic.replace(/\D/g, '').includes(dg)) || (e.personnel_no || '').toLowerCase() === ql || ((im[e.emis] || {}).name || '').toLowerCase().includes(ql))
        .slice(0, 60).map(e => Object.assign({ station: (im[e.emis] || {}).name || e.emis, halqa: (im[e.emis] || {}).halqa || '' }, e));
    }
    $('#sn').textContent = found.length ? `${found.length} found${offline ? ' (offline copy)' : ''}` : 'No match.';
    $('#sr').innerHTML = found.map((e, k) => `<div class="it tap" onclick="openStaff(${k})"><div class="grow"><b>${esc(e.name)}</b> <span class="muted">${rel(e.gender)} ${esc(e.father_name || '')}</span>
      <div class="sub">${esc(e.own_designation || e.designation)}${e.own_designation && e.own_designation !== e.designation ? ' · against ' + esc(e.designation) + ' post' : ''} · BPS ${esc(e.post_bps)}</div>
      <div class="sub">${esc(e.station)}${e.halqa ? ' · ' + esc(e.halqa) : ''} · ${esc(e.cnic)}${e.personnel_no ? ' · P.No ' + esc(e.personnel_no) : ''}</div></div>
      ${e.record_state === 'Left' ? `<span class="badge">${esc(e.duty_status || 'Left')}</span>` : `<span class="badge ${e.verified === 'Verified' ? 'o' : 'n'}">${verLabel(e)}</span>`}<span class="chev">›</span></div>`).join('');
    S.searchFound = found;
  };
  $('#sq').oninput = () => { clearTimeout(t); t = setTimeout(run, 350); };
  $('#sleft').onchange = run;
  $('#sq').focus();
};
/** switch to another institution and make sure its record is loaded (server, or offline copy) */
async function ensureInst(emis) {
  if (emis === S.emis && D()) return true;
  S.emis = emis; LS.set('emis', emis);
  if (D()) { refreshInst(true); return true; }
  await DIST.load(); if (DIST.has()) { const d = DIST.institution(emis); if (d) { saveD(d); if (navigator.onLine) refreshInst(true); return true; } }   // v4N.4
  toast('Opening…');
  if (navigator.onLine) { try { const j = await api('getInstitution', { emis }, 60000, { now: 1 }); if (j.ok) { saveD(j); LS.set('inst_at_' + emis, Date.now()); return true; } } catch (e) { } }   // v4O.2: a first download is never held
  const d = await SCOPE.institution(emis); if (d) { saveD(d); return true; }
  toast('This institution is not available offline yet'); return false;
}
window.openStaff = async k => { const e = S.searchFound[k]; if (e.record_state === 'Left') return go('empleft', { k }); if (await ensureInst(e.emis)) go('emp', { cnic: e.cnic }); };
/** a record marked as left: shown, not edited; only the DEO office can reopen it */
V.empleft = arg => { const e = (S.searchFound || [])[arg.k]; if (!e) return '<div class="card"><p class="muted">Search again.</p></div>';
  return `<div class="card"><h2>${esc(e.name)}</h2><div class="msg w">This record is marked as <b>${esc(e.duty_status || 'left')}</b>. It is kept for the record and cannot be entered again. If the person still serves, ask the DEO office to correct the record.</div>
    <div class="kv2"><b>Father's name</b><span>${esc(e.father_name || '–')}</span><b>CNIC</b><span>${esc(e.cnic)}</span><b>Personnel No.</b><span>${esc(e.personnel_no || '–')}</span>
    <b>Title</b><span>${esc(e.own_designation || e.designation || '–')}</span><b>Last station</b><span>${esc(e.station || e.emis)}</span></div></div>
    ${DEO_ROLE() ? `<form class="card" id="rinf"><h3>Reinstate (removed by mistake)</h3><p class="muted">The record returns to its institution and post; the departure is kept, marked "Reversed".</p>
      <label>Correct date of birth (if the date of birth was wrong)</label><input type="date" name="dob">
      <label class="chk"><input type="checkbox" name="beyond60" value="Yes"> Serves beyond 60 by order (re-employment / court order)</label>
      <label>Reason and order, if any *</label><input name="remark"><button class="btn">Reinstate</button></form>` : ''}`; };
BIND.empleft = arg => { const e = (S.searchFound || [])[arg.k]; if (!e || !$('#rinf')) return;
  $('#rinf').onsubmit = ev => { ev.preventDefault(); const f = formData($('#rinf')); if (!f.remark.trim()) return toast('Give the reason');
    queue('reinstateEmployee', { cnic: e.cnic, remark: f.remark, dob: f.dob, beyond60: $('#rinf [name=beyond60]').checked ? 'Yes' : '' }, 'Reinstate: ' + e.name); back(); }; };

/* ---------- reports (v4G.1: catalogue, key figures, search, sort) ---------- */
const HALQAS = ['Halqa 1', 'Halqa 2', 'Halqa 3', 'Halqa 4', 'Halqa 5'], LEVELS = ['Higher Secondary', 'High', 'Middle', 'Primary'];
const RGROUPS = ['Staff and posts', 'Students and attendance', 'Money', 'Learning', 'Buildings and committees', 'Implementation'];
// k: key figures [label, how, column (exact name or /regex/ over several columns), test]; how = sum | avg | count | countif | distinct | pct (sum a ÷ sum b)
const RMETA = {
  vacancy: { g: 0, d: 'Sanctioned, filled and vacant posts, post by post, with current and additional charges.', k: [['Sanctioned', 'sum', 'Sanctioned'], ['Filled', 'sum', 'Filled'], ['Vacant', 'sum', 'Vacant'], ['Vacant, held on current charge', 'sum', 'Vacant but held on current charge (No.)']] },
  outoftitle: { g: 0, d: 'Staff working against a post of another title, and additional charges.', k: [['Staff listed', 'count'], ['Basis not stated', 'countif', 'Basis of holding the post', v => v === 'Basis not stated'], ['Additional charges', 'countif', 'Additional charge', v => !!v]] },
  exceptions: { g: 0, d: 'Staff below their substantive scale, and surplus staff attached elsewhere.', k: [['Staff listed', 'count'], ['Institutions', 'distinct', 'EMIS']] },
  directory: { g: 0, d: 'Every employee with post, scale, mobile and verification.', k: [['Employees', 'count'], ['Institutions', 'distinct', 'EMIS'], ['Not yet verified', 'countif', 'Verification', v => v !== 'Verified']] },
  retirements: { g: 0, d: 'Employees reaching the age of 60 in the next 12 months.', k: [['Employees', 'count'], ['Institutions', 'distinct', 'EMIS']] },
  departures: { g: 0, d: 'Retirements, deaths, transfers out and other departures: who entered them and the DEO office\'s decision.', k: [['Departures', 'count'], ['To be checked', 'countif', 'Status', v => /to be checked|Pending/.test(v)]] },
  community: { g: 0, d: 'Community Teachers, contingent paid and other staff without posts: job, who pays, monthly wage.', k: [['People', 'count'], ['Community Teachers', 'countif', 'Type', v => v === 'Community Teacher'], ['Contingent paid', 'countif', 'Type', v => v === 'Contingent paid'], ['Wages a month (Rs)', 'sum', 'Monthly wage (Rs)']] },
  students: { g: 1, d: 'Student registers: enrolment by class, admissions, leaving and dropouts. No names.', k: [['Enrolled', 'sum', 'Enrolled (register)'], ['Boys', 'sum', 'Boys'], ['Girls', 'sum', 'Girls'], ['Registers not started', 'countif', 'Register', v => v !== 'Yes']] },
  attendance: { g: 1, d: 'Staff and student attendance by institution, this month and last.', k: [['Staff present', 'avg%', 'Staff present %'], ['Students present', 'avg%', 'Student attendance %'], ['Late arrivals', 'sum', 'Late arrivals'], ['Absent without leave (staff-days)', 'sum', 'Absent without leave (staff-days)']] },
  attendance_staff: { g: 1, d: 'This month, employee by employee: days present, late, absent and on leave.', k: [['Employees', 'count'], ['Late arrivals', 'sum', 'Late arrivals'], ['Days absent without leave', 'sum', 'Days absent without leave']] },
  fees: { g: 2, d: 'Fees expected from enrolment, collected and deposited, month by month.', k: [['Expected (Rs)', 'sum', /^Expected/], ['Collected (Rs)', 'sum', /^Collected/], ['Short (Rs)', 'sum', 'SHORT COLLECTION (sum of heads)'], ['Not deposited, A/C 101 (Rs)', 'sum', 'NOT DEPOSITED A/C 101']] },
  refugees: { g: 2, d: '1989 refugees exempted from tuition, admission fee and annual fund, by institution.', k: [['Institutions', 'count'], ['Refugees exempt', 'sum', '1989 refugees (exempt)']] },
  feerates: { g: 2, noTotal: true, d: 'Tuition, admission, annual fund and scout fund rates by class, with the notification.', k: [] },
  annualfund: { g: 2, d: 'Annual fund for the whole school year against what is due.', k: [['Due (Rs)', 'sum', 'Annual fund due'], ['Collected (Rs)', 'sum', /Collected before the app|Recorded in the app/], ['Difference (Rs)', 'sum', 'Difference (+ excess / - short)']] },
  results: { g: 3, d: 'Results by school, class and subject, in grade bands.', k: [['Appeared', 'sum', 'Appeared'], ['Passed', 'sum', 'Passed'], ['Pass rate', 'pct', ['Passed', 'Appeared']], ['Institutions', 'distinct', 'EMIS']] },
  results_summary: { g: 3, d: 'Pass rates by exam, class and subject across the area.', k: [['Appeared', 'sum', 'Appeared'], ['Passed', 'sum', 'Passed'], ['Pass rate', 'pct', ['Passed', 'Appeared']]] },
  missing: { g: 5, d: 'Staff and student records with key details missing, by institution; worst first. Counts only.', k: [['Institutions', 'distinct', 'EMIS'], ['Staff records incomplete', 'sum', 'Staff records incomplete'], ['Student records incomplete', 'sum', 'Student records incomplete'], ['B-Form left blank', 'sum', 'B-Form left blank']] },
  marksentry: { g: 5, d: 'Term-1 and Term-2 marks entered against subjects due, by institution; lowest first.', k: [['Institutions', 'distinct', 'EMIS'], ['Subjects due', 'sum', 'Subjects due'], ['Term-1 entered', 'pct', ['Term-1 entered', 'Subjects due']], ['Term-2 entered', 'pct', ['Term-2 entered', 'Subjects due']]] },
  teacher_results: { g: 3, d: 'Latest results linked to the teacher who taught the subject. Choose a Halqa and level first.', k: [['Teachers', 'distinct', 'Teacher'], ['Appeared', 'sum', 'Appeared'], ['Pass rate', 'pct', ['Passed', 'Appeared']]] },
  infrastructure: { g: 4, d: 'Buildings, rooms, water, electricity, toilets, furniture and location.', k: [['Profiles entered', 'countif', 'Profile status', v => v && v !== 'Not entered'], ['Dangerous buildings', 'countif', 'Condition', v => /^Dangerous/.test(v)], ['No electricity', 'countif', 'Electricity', v => v === 'No'], ['No drinking water', 'countif', 'Drinking water', v => v === 'No']] },
  smc: { g: 4, d: 'School Management Committees: members, chairperson and meetings.', k: [['Committees entered', 'countif', 'Committee entered', v => /^y/i.test(v)], ['Meetings in 12 months', 'sum', 'Meetings in last 12 months']] },
  implementation: { g: 5, d: 'The implementation index of every institution, with what is still to do.', k: [['Average index', 'avg', 'Index (of 100)'], ['Fully implemented', 'countif', 'Status', v => /fully/i.test(v)], ['In progress', 'countif', 'Status', v => /progress/i.test(v)], ['Getting started', 'countif', 'Status', v => /behind|getting started/i.test(v)]] },
  compliance: { g: 5, d: 'Who has updated what: staff, enrolment, fees and results per institution.', k: [['Institutions', 'count'], ['No enrolment sent', 'countif', 'Last enrolment month', v => /^NONE/.test(v)], ['Staff not yet verified', 'sum', 'Not yet verified']] },
  focal: { g: 5, d: 'Heads and app focal persons with mobile numbers.', k: [['Institutions', 'count'], ['Focal person named', 'countif', 'App focal person', v => !!v]] },
  multigrade: { g: 1, d: 'Schools where one teacher takes several classes together because teachers are short (from the timetables).', k: [['Institutions', 'count'], ['Classes in multigrade groups', 'sum', 'Taught in multigrade groups']] }
};
const fmtN = v => typeof v === 'number' ? (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : String(Math.round(v * 10) / 10)) : v;
function repKeys(r, rows, meta) {
  const ci = c => c instanceof RegExp ? r.head.map((h, j) => c.test(h) ? j : -1).filter(j => j >= 0) : [r.head.indexOf(c)].filter(j => j >= 0);
  const sum = c => rows.reduce((a, x) => a + ci(c).reduce((b, j) => b + (typeof x[j] === 'number' ? x[j] : Number(x[j]) || 0), 0), 0);
  return (meta.k || [['Rows', 'count']]).map(([label, how, c, test]) => {
    let v = '';
    if (how === 'count') v = rows.length;
    else if (how === 'sum') v = ci(c).length ? sum(c) : '';
    else if (how === 'countif') { const j = ci(c)[0]; v = j == null ? '' : rows.filter(x => test(String(x[j] == null ? '' : x[j]))).length; }
    else if (how === 'distinct') { const j = ci(c)[0]; v = j == null ? '' : new Set(rows.map(x => x[j])).size; }
    else if (how === 'avg' || how === 'avg%') { const j = ci(c)[0]; const n = rows.filter(x => typeof x[j] === 'number'); v = n.length ? Math.round(n.reduce((a, x) => a + x[j], 0) / n.length * 10) / 10 : ''; if (how === 'avg%' && v !== '') v = v + '%'; }
    else if (how === 'pct') { const b = sum(c[1]); v = b ? Math.round(sum(c[0]) * 1000 / b) / 10 + '%' : ''; }
    return [label, v];
  }).filter(x => x[1] !== '');
}
function cueOf(h, v) {
  if (typeof v !== 'number') return /^(Basis not stated|NONE)/.test(String(v)) ? 'cb' : /^Getting started$/.test(String(v)) ? 'ci' : '';
  if (/^Vacant$|not stated|current charge \(No\.\)/i.test(h)) return v > 0 ? 'cw' : '';
  if (/SHORT|NOT DEPOSITED|Not deposited|absent without|Dangerous/i.test(h)) return v > 0 ? 'cb' : '';
  if (/Difference/i.test(h)) return v < 0 ? 'cb' : '';
  return '';
}

V.reports = () => `<div class="card"><h2>Reports</h2><p class="muted">Built from the data institutions enter. ${role() === 'SCHOOL' ? 'Each report shows your institution.' : 'Each report covers your area; choose Halqa and level inside a report.'}</p>
  <input type="search" id="rq" class="search" placeholder="Find a report" autocomplete="off"></div><div id="rcat"><p class="muted">${navigator.onLine ? 'Loading…' : ''}</p></div>`;
BIND.reports = async () => {
  let list = LS.get('reports_list', null);
  if (navigator.onLine) { try { const j = await api('reportList', {}); if (j.ok) { list = j.reports; LS.set('reports_list', list); } } catch (e) { } }
  if (!list) { $('#rcat').innerHTML = '<div class="card"><p class="muted">Reports need one connection to the internet first.</p></div>'; return; }
  const draw = () => {
    const w = $('#rq').value.toLowerCase().trim();
    const f = list.filter(r => !w || (r.title + ' ' + ((RMETA[r.id] || {}).d || '')).toLowerCase().includes(w));
    $('#rcat').innerHTML = RGROUPS.map((g, gi) => { const items = f.filter(r => ((RMETA[r.id] || { g: 5 }).g) === gi); return items.length ? `<section class="rgroup"><h3>${g}</h3><div class="rcards">${items.map(r =>
      `<button class="rcard" data-id="${r.id}"><b>${esc(r.title)}</b><span>${esc((RMETA[r.id] || {}).d || '')}</span></button>`).join('')}</div></section>` : ''; }).join('') || '<div class="card"><p class="muted">No report matches.</p></div>';
    $('#rcat').querySelectorAll('.rcard').forEach(b => b.onclick = () => go('report', { id: b.dataset.id }));
  };
  $('#rq').oninput = draw; draw();
};

const REP = { cur: null, rows: [],
  csv() { if (!REP.cur) return; const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const txt = [REP.cur.head].concat(REP.rows.map(r => r.map(dmy))).map(r => r.map(q).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + txt], { type: 'text/csv' })); a.download = (REP.cur.title + ' ' + today()).replace(/[^\w\- ]+/g, '') + '.csv'; a.click(); } };
V.report = arg => { const m = RMETA[arg.id] || {}, t = ((LS.get('reports_list', []) || []).find(r => r.id === arg.id) || {}).title || 'Report';
  const chips = (id, list, cur) => `<div class="seg fchips" id="${id}"><button class="${cur ? '' : 'on'}" data-v="">All</button>${list.map(x => `<button class="${cur === x ? 'on' : ''}" data-v="${x}">${x.replace('Higher Secondary', 'HSS')}</button>`).join('')}</div>`;
  return `<div class="card noprint rtop"><h2 id="rtitle">${esc(t)}</h2><p class="muted">${esc(m.d || '')}</p>
  ${role() !== 'SCHOOL' ? chips('rh', HALQAS, LS.get('r_halqa', '')) + chips('rl', LEVELS, LS.get('r_level', '')) : ''}
  <div class="kfig" id="rk"></div>
  <div class="rsearch"><input type="search" id="rs" class="search" placeholder="Search this report" autocomplete="off"><span class="rbtn"><button class="btn alt" onclick="REP.csv()">CSV</button><button class="btn alt" onclick="REP.pdf()">PDF</button><button class="btn alt" onclick="REP.print()">Print</button></span></div></div>
  <div class="card rprint"><h3 class="ponly" id="rtitle2">${esc(t)}</h3><div class="rwrap"><table class="rtable" id="rt"><tbody><tr><td class="muted">${navigator.onLine ? 'Loading…' : ''}</td></tr></tbody></table></div>
  <p class="muted" id="rcount"></p><p class="muted rnote" id="rnote"></p></div>`; };
BIND.report = async arg => {
  const meta = RMETA[arg.id] || {};
  let sortJ = -1, sortDir = 1, r = null;
  const load = async () => {
    const f = { id: arg.id, halqa: role() !== 'SCHOOL' ? LS.get('r_halqa', '') : '', level: role() !== 'SCHOOL' ? LS.get('r_level', '') : '' };
    const ck = 'rep_' + S.user.code + '_' + f.id + '_' + f.halqa + '_' + f.level;
    r = LS.get(ck, null);
    if (navigator.onLine) { $('#rcount').textContent = 'Loading…'; try { const j = await api('report', f); if (j.ok) { r = j; r.at = now_(); try { LS.set(ck, r); } catch (e) { } } else { r = null; $('#rt').innerHTML = `<tbody><tr><td><div class="msg w">${esc(j.error)}</div></td></tr></tbody>`; $('#rk').innerHTML = ''; $('#rcount').textContent = ''; return; } } catch (e) { } }
    if (!r) { $('#rt').innerHTML = '<tbody><tr><td class="muted">Not available offline yet.</td></tr></tbody>'; $('#rcount').textContent = ''; return; }
    r.rows = r.rows.map(x => x.map(v => v === 'Behind' ? 'Getting started' : v));   // encouraging word for schools starting out (v4L)
    REP.cur = r; $('#rtitle').textContent = $('#rtitle2').textContent = r.title; $('#rnote').textContent = r.note + (r.at ? ` · updated ${dmy(r.at.slice(0, 10))} ${r.at.slice(11)}` : '') + (navigator.onLine ? '' : ' · offline copy');
    paint();
  };
  const paint = () => {
    const words = ($('#rs').value || '').toLowerCase().split(/\s+/).filter(Boolean);
    let rows = r.rows.filter(x => !words.length || words.every(w => x.some(v => String(dmy(v)).toLowerCase().includes(w))));
    if (sortJ >= 0) rows = rows.slice().sort((a, b) => { const x = a[sortJ], y = b[sortJ]; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * sortDir; });
    REP.rows = rows;
    REP.keys = repKeys(r, rows, meta);
    $('#rk').innerHTML = REP.keys.map(([l, v]) => `<div><b>${esc(fmtN(v))}</b><span>${esc(l)}</span></div>`).join('');
    const SUMMABLE = /sanctioned|filled|vacant|excess|of filled|held on current|expected|collected|deposited|short|not deposited|students|enrolled|boys|girls|admitted|left last|dropouts|orphans|disability|with b-form|annual fund|recorded|difference|opening|^ece$|^[ivx]+$|days|present|absent|late|leave|early|marked|appeared|passed|honorarium|meetings/i;
    const tot = r.head.map((h, j) => SUMMABLE.test(h) && !/bps|%|rate|reason|halqa|level|designation|month|updated/i.test(h) && rows.some(x => typeof x[j] === 'number') ? rows.reduce((a, x) => a + (typeof x[j] === 'number' ? x[j] : 0), 0) : null);
    REP.tot = !meta.noTotal && rows.length > 1 && tot.some(v => v !== null) ? tot : null;
    const totRow = !meta.noTotal && rows.length > 1 && tot.some(v => v !== null) ? `<tfoot><tr>${tot.map((v, j) => `<td class="num">${j === 0 ? 'Total' : v === null ? '' : fmtN(v)}</td>`).join('')}</tr></tfoot>` : '';
    $('#rt').innerHTML = `<thead><tr>${r.head.map((h, j) => `<th data-j="${j}" class="${j === sortJ ? (sortDir > 0 ? 'asc' : 'desc') : ''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 1500).map(row =>
      `<tr>${row.map((v, j) => `<td class="${typeof v === 'number' ? 'num ' : ''}${cueOf(r.head[j], v)}">${esc(typeof v === 'number' ? fmtN(v) : dmy(v))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${r.head.length}" class="muted">No row matches.</td></tr>`}</tbody>${totRow}`;
    $('#rt').querySelectorAll('th').forEach(th => th.onclick = () => { const j = Number(th.dataset.j); sortDir = sortJ === j ? -sortDir : (r.rows.some(x => typeof x[j] === 'number') ? -1 : 1); sortJ = j; paint(); });
    $('#rcount').textContent = `${rows.length === r.rows.length ? rows.length + ' rows' : rows.length + ' of ' + r.rows.length + ' rows'}${rows.length > 1500 ? ' (first 1,500 shown; CSV has all)' : ''}${r.truncated ? ' · narrow the filters for the complete list' : ''}. Tap a column heading to sort.`;
  };
  ['rh', 'rl'].forEach(id => { const el = $('#' + id); if (!el) return; el.querySelectorAll('button').forEach(b => b.onclick = () => {
    el.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); LS.set(id === 'rh' ? 'r_halqa' : 'r_level', b.dataset.v); load(); }); });
  $('#rs').oninput = () => r && paint();
  load();
};
function now_() { return new Date().toISOString().slice(0, 16).replace('T', ' '); }

/* ---------- review one approval item ---------- */
V.review = x => !x ? '<div class="card"><p class="muted">This item has already been dealt with.</p></div>' : `<div class="card"><h2>${esc(nameCase(x.inst))}</h2><p class="muted">${esc(x.what)}<br>Submitted ${esc(dmy(x.submitted_on))} by ${esc(x.submitted_by)}</p><div id="rv"><p class="muted">${navigator.onLine ? 'Loading the record…' : 'Reviewing needs internet.'}</p></div></div>`;
BIND.review = async x => {
  if (!x || !navigator.onLine) return;
  if (x.sheet === 'Employees') {        // open the full employee form with decision buttons
    if (!(await ensureInst(x.emis))) return;
    S.view = 'emp'; S.arg = { cnic: x.key, review: x }; render(); return;
  }
  let j; try { j = await api('getReviewItem', { sheet: x.sheet, key: x.key }); } catch (e) { }
  if (!j || !j.ok) { $('#rv').innerHTML = `<div class="msg w">${esc(j ? j.error : 'Could not load')}</div>`; return; }
  const it = j.item; let html = '';
  const tbl = (head, rows) => `<div class="scroll"><table>${head.map(h => `<th>${esc(h)}</th>`).join('')}${rows.map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</table></div>`;
  if (x.sheet === 'Enrolment') {
    const prev = {}; (it.previous || []).forEach(r => { prev[r.class] = Number(r.boys || 0) + Number(r.girls || 0); });
    const rows = it.rows.sort((a, b) => CLASSES.indexOf(a.class) - CLASSES.indexOf(b.class));
    let tb = 0, tg = 0, tp = 0;
    html = tbl(['Class', 'Boys', 'Girls', 'Total', 'New adm.', it.previousMonth ? monthLabel(it.previousMonth) : 'Previous'], rows.map(r => { const t = Number(r.boys || 0) + Number(r.girls || 0); tb += Number(r.boys || 0); tg += Number(r.girls || 0); tp += prev[r.class] || 0; return [r.class, r.boys, r.girls, t, r.new_admissions, prev[r.class] == null ? '–' : prev[r.class]]; })
      .concat([['Total', tb, tg, tb + tg, '', tp || '–']]));
    html = `<h3>Enrolment, ${monthLabel(rows[0].month)}</h3>` + html;
  } else if (x.sheet === 'FeeCollection') {
    html = `<h3>Collection, ${monthLabel(it.rows[0].month)}</h3>` + tbl(['Fee head', 'Expected', 'Collected', 'Short'], it.rows.map(r => [r.fee_head.replace('_', ' '), r.expected, r.collected, Number(r.expected || 0) - Number(r.collected || 0)]))
      + (it.rows[0].remark ? `<p class="muted">Reason given: ${esc(it.rows[0].remark)}</p>` : '')
      + `<h3>Deposits that month</h3>` + (it.deposits.length ? tbl(['Account', 'Challan', 'Date', 'Amount'], it.deposits.map(d => [d.account, d.challan_no, d.challan_date, d.amount])) : '<p class="muted">None recorded.</p>');
  } else if (x.sheet === 'FeeDeposits') {
    const d = it.rows[0];
    html = `<div class="kv2"><b>Account</b><span>${esc(d.account)}</span><b>Challan No.</b><span>${esc(d.challan_no)}</span><b>Date</b><span>${esc(dmy(d.challan_date))}</span><b>Amount</b><span>Rs ${esc(d.amount)}</span><b>Bank</b><span>${esc(d.bank_branch)}</span><b>For month</b><span>${monthLabel(d.month)}</span><b>Remarks</b><span>${esc(d.remark)}</span></div>`;
  } else if (x.sheet === 'Results') {
    const r0 = it.rows[0]; const en = it.enrolment && it.enrolment[0];
    html = `<h3>${esc(r0.exam)}, Class ${esc(r0.class)}${r0.group ? ' ' + esc(r0.group) : ''}</h3>${en ? `<p class="muted">Enrolment in this class (${monthLabel(en.month)}): ${Number(en.boys || 0) + Number(en.girls || 0)}</p>` : ''}`
      + tbl(['Subject', 'A+', 'A', 'B', 'C', 'D', 'E', 'F', 'Appeared', 'Passed', 'Pass %'], it.rows.map(r => [r.subject, r.aplus, r.a, r.b, r.c, r.d, r.e, r.f, r.appeared, r.passed, r.appeared ? Math.round(r.passed * 1000 / r.appeared) / 10 + '%' : '']));
  } else if (x.sheet === 'Transfers') {
    const t = it.transfer, e = it.employee;
    html = `<div class="kv2"><b>Employee</b><span>${esc(t.name)}, ${esc(t.designation)}</span><b>From</b><span>${esc(t.from_name)}</span><b>To</b><span>${esc(t.to_name)} · against ${esc(t.new_designation)} post${t.placement ? ' (' + esc(t.placement) + ')' : ''}</span>
      <b>Order</b><span>${esc(t.order_no)}${t.order_date ? ' dt ' + esc(dmy(t.order_date)) : ''}</span><b>Joined</b><span>${esc(dmy(t.joined_on))}</span><b>Relieved</b><span>${t.relieved_on ? esc(dmy(t.relieved_on)) + ' (confirmed by ' + esc(t.outgoing_by) + ')' : '<span class="db-no">not yet confirmed by the outgoing institution</span>'}</span>
      <b>Officer approvals</b><span>${t.out_approved_by ? '✓ outgoing side (' + esc(t.out_approved_by) + ')' : '… outgoing side'}<br>${t.approved_by ? '✓ receiving side (' + esc(t.approved_by) + ')' : '… receiving side'}</span></div>`
      + (e ? `<h3>Service record</h3><div class="kv2"><b>CNIC</b><span>${esc(e.employee.cnic)}</span><b>Own title</b><span>${esc(e.employee.own_designation || e.employee.designation)} (BPS-${esc(e.employee.own_bps || e.employee.post_bps)})</span><b>First appointed</b><span>${esc(e.employee.first_appt_date)} as ${esc(e.employee.first_designation)}</span><b>Postings</b><span>${e.postings.map(p => esc(p.station_name) + ' ' + esc(dmy(p.from_date)) + '–' + esc(dmy(p.to_date) || 'now')).join('<br>') || '–'}</span></div>` : '');
  }
  if (x.sheet === 'CommunityTeachers') {
    const c = it.rows[0];
    html = `<div class="kv2"><b>Type</b><span>${esc(c.kind || 'Community Teacher')}${c.job && c.job !== 'Teacher' ? ' · ' + esc(c.job) : ''}</span><b>Name</b><span>${esc(c.name)} ${rel(c.gender)} ${esc(c.father_name)}</span><b>CNIC</b><span>${esc(c.cnic || '–')}</span><b>Qualification</b><span>${esc(c.qualification || '–')}</span><b>Subject</b><span>${esc(c.subject || '–')}</span>
      <b>Paid by</b><span>${esc(c.paid_by || '–')}${c.paid_by_name ? ' (' + esc(c.paid_by_name) + ')' : ''}${c.honorarium ? ' · Rs ' + esc(c.honorarium) + ' a month' : ''}</span><b>Serving since</b><span>${esc(dmy(c.from_date))}</span>${c.order_no ? `<b>Order</b><span>${esc(c.order_no)}${c.order_date ? ' dated ' + esc(dmy(c.order_date)) : ''}</span>` : ''}<b>Mobile</b><span>${esc(c.mobile || '–')}</span></div>
      <p class="muted">Staff not on posts are not civil servants and are not counted against any post.</p>`;
  }
  if (x.sheet === 'Departures') {
    const dp = it.departure, e = it.employee;
    html = `<div class="kv2"><b>Employee</b><span>${esc(dp.name)}${e ? ', ' + esc(e.employee.own_designation || e.employee.designation) : ''}</span><b>Institution</b><span>${esc(x.inst)}</span>
      <b>Reason</b><span>${esc(dp.reason)}</span><b>With effect from</b><span>${esc(dmy(dp.date))}</span><b>Order</b><span>${esc(dp.order_no || '–')}</span><b>Remarks</b><span>${esc(dp.remark || '–')}</span>
      <b>Entered by</b><span>${esc(dp.entered_by)} on ${esc(dmy(String(dp.entered_on).slice(0, 10)))}</span>${e && e.employee.dob ? `<b>Date of birth</b><span>${esc(dmy(e.employee.dob))} (reaches 60 on ${esc(dmy((Number(e.employee.dob.slice(0, 4)) + 60) + e.employee.dob.slice(4)))})</span>` : ''}</div>
      ${it.transfer ? `<div class="msg w"><b>Transfer within the district on record:</b> ${esc(it.transfer.text)}${it.transfer.done ? ' (completed)' : ' (in progress)'}. This is not leaving service. <b>Return</b> this report.</div>` : ''}
      <p class="muted">${dp.status ? 'Approve: the employee leaves the post from that date. Return: the report is not accepted and the employee stays.' : 'Entered before the DEO-only rule and already in effect. Approve: confirm it. Return: reinstate the employee on the post.'}</p>`;
  }
  if (x.sheet === 'Attachments') {
    const a = it.attachment, e = it.employee;
    html = `<div class="kv2"><b>Employee</b><span>${esc(a.name)}, ${esc(a.designation)}</span><b>Present posting</b><span>${esc(a.from_name)}</span><b>Attach to</b><span>${esc(a.to_name)}</span>
      <b>Situation</b><span>${a.kind === 'no_parent' ? 'No parent institution; the record moves to ' + esc(a.to_name) + ' with no post' : 'Keeps parent institution; attendance marked at ' + esc(a.to_name)}</span>
      ${a.salary_source ? `<b>Salary</b><span>${esc(a.salary_source)}</span>` : ''}<b>Order</b><span>${esc(a.order_no || '–')}${a.order_date ? ' dt ' + esc(dmy(a.order_date)) : ''}</span><b>Joins on</b><span>${esc(dmy(a.joined_on))}</span>${a.remark ? `<b>Remarks</b><span>${esc(a.remark)}</span>` : ''}</div>
      ${e ? `<h3>Service record</h3><div class="kv2"><b>Own title</b><span>${esc(e.employee.own_designation || e.employee.designation)} (substantive BPS-${esc(e.employee.own_bps || e.employee.post_bps)})</span><b>Post occupied</b><span>${esc(e.employee.designation)}</span><b>Postings</b><span>${e.postings.map(p => esc(p.station_name) + ' ' + esc(dmy(p.from_date)) + '–' + esc(dmy(p.to_date) || 'now')).join('<br>') || '–'}</span></div>` : ''}`;
  }
  if (x.sheet === 'Family') {   // v4N.7
    const e = it.employee, ms = it.members || [];
    html = `<div class="kv2"><b>Employee</b><span>${esc(e.name)} ${rel(e)} ${esc(e.father_name || '')}</span><b>Designation</b><span>${esc(e.designation)}</span><b>CNIC</b><span>${esc(e.cnic)}</span><b>Institution</b><span>${esc(nameCase(e.station))}</span></div>
      <table class="ptab"><tr><th>Relation</th><th>Name</th><th>CNIC / B-form</th><th>Date of birth</th><th>Status</th></tr>${ms.map(m => `<tr><td>${esc(m.relation)}</td><td>${esc(m.name)}</td><td>${esc(m.id_no || '–')}</td><td>${esc(m.dob ? dmy(m.dob) : '–')}</td><td>${esc(m.status)}</td></tr>`).join('')}</table>
      <p class="muted"><b>Approve</b> verifies these members for the back of the staff card. Check them against the employee's documents (CNICs, B-forms, nikah nama). <b>Return</b> sends them back with your reason.</p>`;
  }
  if (x.sheet === 'Corrections') {   // v4N.5: a school asks to correct a record
    const r = it.request, rec = it.record || {};
    html = `<div class="kv2"><b>Institution</b><span>${esc(nameCase(it.station))}</span><b>Record</b><span>${esc(r.label)}</span>
      ${r.kind === 'cnic' ? `<b>Present CNIC</b><span>${esc(r.ref)}</span><b>Correct CNIC</b><span><b>${esc(r.new_value)}</b></span><b>Verified</b><span>${esc(rec.verified || '–')}${rec.verified_by ? ' by ' + esc(rec.verified_by) : ''}</span>`
        : `<b>Admission No.</b><span>${esc(r.ref)}</span><b>Entered</b><span>${esc(dmy(String(rec.created_on || '').slice(0, 10)) || '–')}</span><b>To correct</b><span><b>${esc(r.what)}</b></span>`}
      <b>Reason given</b><span>${esc(r.reason)}</span><b>Asked by</b><span>${esc(r.requested_by)} on ${esc(dmy(String(r.requested_on).slice(0, 10)))}</span></div>
      <p class="muted">${r.kind === 'cnic' ? '<b>Approve</b> changes the CNIC at once in the staff record, postings, promotions, transfers, leaving reports and daily attendance. Check it against the CNIC copy.' : '<b>Approve</b> lets the school change the admission number or remove the entry for 7 days. The change itself is made by the school and noted on the record.'} <b>Return</b> refuses, with your reason shown to the school.</p>`;
  }
  if (x.sheet === 'AgeCheck') {   // v4M: appointed under 18, DEO approval after the documents are seen
    const e = it.employee.employee;
    html = `<div class="kv2"><b>Employee</b><span>${esc(e.name)} ${rel(e.gender)} ${esc(e.father_name)}, CNIC ${esc(e.cnic)}</span><b>Institution</b><span>${esc(nameCase(it.station))}</span>
      <b>Date of birth</b><span>${esc(dmy(e.dob))}</span><b>First appointment</b><span>${esc(dmy(e.first_appt_date))} as ${esc(e.first_designation)}${e.first_bps ? ' (BPS-' + esc(e.first_bps) + ')' : ''}${e.appt_mode ? ' · ' + esc(e.appt_mode) : ''}</span>
      <b>Age at appointment</b><span class="warn">${esc(it.age)}</span><b>Present post</b><span>${esc(e.own_designation || e.designation)}</span></div>
      <div class="msg w">Under-18 appointments were allowed for a time long ago. Approve only after seeing the <b>appointment order</b> and the <b>matriculation certificate</b> (proof of age). If the dates were typed wrongly, return the record for correction.</div>
      <label>Documents seen (order No. and date, certificate) *</label><input id="agedoc" placeholder="e.g. Order No. 1234 dt 01-06-1986; matric certificate seen">`;
  }
  if (x.sheet === 'Calendar') {   // v4P: a school reports its own closure
    const r = it.request, mk = it.marked;
    html = `<div class="kv2"><b>Institution</b><span>${esc(nameCase(it.station))}</span><b>Closed on</b><span>${esc(dmy(r.from))}</span><b>Reason given</b><span>${esc(r.reason)}${r.who === 'students' ? ' (students only)' : ''}</span>
      <b>Reported by</b><span>${esc(r.entered_by)} on ${esc(dmy(String(r.entered_on).slice(0, 10)))}</span>${mk ? `<b>Attendance that day</b><span>${esc(mk.staff || 0)} staff marked, ${esc(mk.classes || 0)} classes marked</span>` : ''}</div>
      ${it.already ? `<div class="msg">That day is already off in the district calendar (${esc(it.already)}).</div>` : ''}
      ${(it.recent || []).length ? `<p class="muted">Other closures reported by this school in the last 90 days: ${it.recent.map(x => esc(dmy(x.date)) + ' ' + esc(x.reason) + ' (' + esc(x.status.toLowerCase()) + ')').join('; ')}</p>` : ''}
      <p class="muted"><b>Approve</b>: the day is not a working day for this school (no absences; attendance marked that day does not count). <b>Return</b>: it stays a working day.</p>`;
  }
  if (x.sheet === 'Facilities') {
    const f = it.rows[0];
    html = `<p class="muted">Entered ${esc(dmy(f.submitted_on))} by ${esc(f.submitted_by)}. Verify on inspection; open the institution to correct any figure before approving.</p>` + facilitiesSummary(f);
  }
  const verb = x.sheet === 'Transfers' ? 'Reject' : 'Return';
  $('#rv').innerHTML = html + `<div class="decide"><button class="btn" style="background:var(--ok)" onclick="decide('approve')">Approve</button><button class="btn warn" onclick="decide('return')">${verb} with remarks</button><button class="btn alt" onclick="pick('${esc(x.emis)}')">Open institution</button></div>`;
};
window.decide = decision => {
  const x = S.view === 'emp' ? (S.arg && S.arg.review) : S.arg;
  if (!x) return;
  let remark = '';
  if (decision === 'return') { remark = prompt('Remarks (the school will see them):') || ''; if (!remark) return; }
  else if (x.sheet === 'AgeCheck') { remark = ($('#agedoc') && $('#agedoc').value.trim()) || ''; if (!remark) { toast('Write which documents were seen'); return; } }
  queue('review', { sheet: x.sheet, key: x.key, decision, remark }, `${decision === 'return' ? 'Returned' : 'Approved'}: ${x.inst}`);
  if (S.pendingItems) { S.pendingItems = S.pendingItems.filter(p => p.key !== x.key); S.boot.pending = S.pendingItems.length; LS.set('boot', S.boot); }
  if (x._school) { if (S.schPend) delete S.schPend[x._school]; S.emis = x._school; LS.set('emis', S.emis); jump('home'); return; }   // v4N.5: decided from inside the school
  jump('approvals');
};

/* ---------------- logins and their reach (v4M, DEO office) ---------------- */
V.logins = () => `<div class="card"><h2>Logins and what each can see</h2><p class="muted" id="lgm">Loading…</p><div id="lgu"></div></div><div class="card"><h3>Latest lookups of other institutions' records</h3><div id="lgl"></div></div>`;
BIND.logins = async () => {
  try { const j = await api('logins', {}); if (!j.ok) { $('#lgm').textContent = j.error; return; }
    $('#lgm').innerHTML = `${j.institutions.count} institutions: ${esc(j.institutions.reach.toLowerCase())}. Officer and office logins:`;
    $('#lgu').innerHTML = `<div class="rwrap"><table><thead><tr><th>Login</th><th>Name</th><th>Role</th><th>Can see</th></tr></thead><tbody>${j.users.map(u => `<tr><td>${esc(u.code)}</td><td>${esc(u.name)}</td><td>${esc(u.role)}</td><td>${esc(u.reach)}</td></tr>`).join('')}</tbody></table></div>`;
    $('#lgl').innerHTML = j.lookups.length ? `<div class="rwrap"><table><thead><tr><th>When</th><th>By</th><th>Kind</th><th>Looked up</th><th>Result</th></tr></thead><tbody>${j.lookups.map(l => `<tr><td>${esc(dmy(String(l.on).slice(0, 10)))} ${esc(String(l.on).slice(11, 16))}</td><td>${esc(l.by)}</td><td>${esc(l.kind)}</td><td>${esc(l.what)}</td><td>${esc(l.result)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">None yet.</p>';
  } catch (e) { $('#lgm').textContent = 'Needs internet.'; }
};

/* ---------------- start ---------------- */
/* v4O.2: opening the app. 17 Dec Log: between 8:27 and 8:35, 60 of 66 phones opened the app and each sent its downloads together
   (institution, Today/This week, figures, sign-in list), so the server got some 200 heavy requests in eight minutes.
   Now a phone that already has copies shows them at once and, on the first opening of the day, waits a random 0–4 minutes
   (kept in storage, so reopening does not start a new wait). Then it asks one at a time: institution (only if older than
   10 min), Today/This week, figures, then the sign-in list (only if older than 30 min). A first download with no copy on the phone,
   sending entries, signing in and Refresh now are never delayed. */
const WARM = {
  start() {
    if (!S.token) return;
    if (!S.emis || !D()) { refreshBoot(); refreshInst(true); return; }
    const day = today(), who = (S.user && S.user.code) || '', w = LS.get('net_warm', {});
    let at = w.at;
    if (w.day !== day || w.who !== who) { at = Date.now() + Math.floor(Math.random() * 240e3); LS.set('net_warm', { day, who, at }); }
    if (at > Date.now()) { S.warmUntil = at; if (S.view === 'home') render(); setTimeout(() => WARM.run(), at - Date.now()); }
    else WARM.run();
  },
  async run(force) {
    if (S.warming) return; S.warmUntil = 0; S.warming = true; S.dashTry = {}; S.tryAt = {};
    try {
      if (S.emis && (force || Date.now() - LS.get('inst_at_' + S.emis, 0) > 10 * 60e3)) await refreshInst(true, false, force);
      if (typeof HOME !== 'undefined') await HOME.warm(force);
      await refreshBoot(force);
      // v4O.3: a DEO office device fetches the district copy by itself the first time (afterwards only changes, every 30 min)
      if (DEO_ROLE() && navigator.onLine) { await DIST.load(); if (!DIST.has() && !DIST.busy()) DIST.sync(true); }
    } catch (e) { }
    finally { S.warming = false; if (S.view === 'home') render(); }
  },
  /** Settings › Refresh now: everything asked again at once, the waits cleared */
  now() { HOLD.ok(); ASKED.clearAll(); S.warmUntil = 0; LS.set('net_warm', Object.assign(LS.get('net_warm', {}), { at: 0 })); sync(); toast('Refreshing'); WARM.run(true); }
};
STORE.init().then(() => { STORE.session(); render(); if (S.token) { WARM.start(); soonSync(2000 + Math.floor(Math.random() * 13000)); } });   // v4N.3: sending starts 2–15 s after opening
