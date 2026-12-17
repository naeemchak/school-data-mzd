/* DISTRICT CALENDAR (v4P): which days are school days, kept by the District Education Officer's own login.
   Weekly off days (with dates), vacations (Scheme of Studies dates unless changed for that year) and closures (district,
   Halqa, level or named schools; staff and students or students only). Comes with the sign-in list (S.boot.meta.calendar);
   the same rules as the server's dayOff_ (Calendar.gs). A school's own closure counts only once its officer approves it. */
'use strict';
const CAL = (() => {
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const KIND = { weekly: 'Weekly off days', vacation: 'Vacation', closure: 'Closure' };
  const data = () => (S.boot && S.boot.meta && S.boot.meta.calendar) || null;
  /** entries from the server's list, plus the DEO's entries made on this phone that are still waiting to be sent */
  const rows = () => { const srv = (data() || { entries: [] }).entries || [];
    const ob = typeof outbox === 'function' ? outbox() : [], loc = LS.get('cal_local', []).filter(e => ob.some(x => x.action === 'saveCalendar' && x.payload && x.payload.from === e.from && x.payload.reason === e.reason));
    if (loc.length !== LS.get('cal_local', []).length) LS.set('cal_local', loc);
    return srv.concat(loc.filter(e => !srv.some(s => s.from === e.from && s.reason === e.reason && s.kind === e.kind && s.status === 'Active'))); };
  const isDeo = () => !!(S.boot && S.boot.meta && S.boot.meta.isDeo);
  const instOf = e => ((S.boot && S.boot.institutions) || []).find(x => x.emis === e) || (D() && D().inst && D().inst.emis === e ? D().inst : null);
  const inR = (md, r) => r.from <= r.to ? md >= r.from && md <= r.to : md >= r.from || md <= r.to;
  function covers(r, emis) {
    if (!r.scope || r.scope === 'district') return true;
    if (!emis) return false;
    if (r.scope === 'schools') return String(r.scope_value || '').split(/[\s,]+/).indexOf(String(emis)) >= 0;
    const i = instOf(emis); if (!i) return false;
    return r.scope === 'halqa' ? i.halqa === r.scope_value : r.scope === 'level' ? i.level === r.scope_value : false;
  }
  function builtIn(date, students) {
    const b = (data() && data().builtIn) || {}, md = date.slice(5), y = Number(date.slice(0, 4));
    const list = (b.vacations || []).concat(students ? (b.studentVacations || []) : []);
    for (const v of list) if (inR(md, v)) return { name: v.name, year: String(v.from <= v.to || md >= v.from ? y : y - 1) };
    return null;
  }
  /** {reason, entry} when date is not a school day for the institution, else null; undefined when the phone has no calendar yet */
  function info(date, emis, students) {
    if (!data()) return undefined;
    const R = rows(), act = R.filter(r => r.status === 'Active' && r.from <= date && date <= (r.to || '9999-12-31') && covers(r, emis) && (r.who !== 'students' || students));
    const c = act.find(r => r.kind === 'closure'); if (c) return { reason: c.reason, entry: c };
    const v = act.find(r => r.kind === 'vacation'); if (v) return { reason: v.reason, entry: v };
    const b = builtIn(date, students);
    if (b && !R.some(r => r.status === 'Active' && r.kind === 'vacation' && r.reason === b.name && String(r.from).slice(0, 4) === b.year && r.scope === 'district')) return { reason: b.name, entry: null };
    const dow = new Date(date + 'T12:00:00Z').getUTCDay(), w = act.filter(r => r.kind === 'weekly').sort((a, b2) => a.from < b2.from ? 1 : -1)[0];
    if (w) return String(w.weekdays || '').split(/[\s,]+/).indexOf(DAYS[dow]) >= 0 ? { reason: DAYS[dow] + ' (weekly off day' + (w.reason ? ': ' + w.reason : '') + ')', entry: w } : null;
    return dow === 0 ? { reason: 'Sunday', entry: null } : null;
  }
  const off = (date, emis, students) => { const x = info(date, emis, students); return x === undefined ? undefined : x ? x.reason : ''; };
  const order = e => e && e.order_no ? 'Order No. ' + e.order_no + (e.order_date ? ' dated ' + dmy(e.order_date) : '') : '';
  /** a school's own closure request waiting for the officer (from the server's list or made on this phone) */
  function waiting(emis, date) {
    const r = rows().find(x => x.status === 'Waiting' && x.emis === emis && x.from === date); if (r) return r;
    return LS.get('cal_req_' + emis + '_' + date, null);
  }
  function scopeText(r) {
    if (!r.scope || r.scope === 'district') return 'Whole district';
    if (r.scope === 'schools') { const l = String(r.scope_value || '').split(/\s+/).filter(Boolean); return l.map(e => nameCase((instOf(e) || {}).name || e)).slice(0, 3).join(', ') + (l.length > 3 ? ' and ' + (l.length - 3) + ' more' : ''); }
    return r.scope === 'halqa' ? r.scope_value : r.scope_value + ' schools';
  }
  function when(r) {
    if (r.kind === 'weekly') return r.weekdays.split(' ').join(' and ') + ' · from ' + dmy(r.from) + (r.to ? ' to ' + dmy(r.to) : ' until further orders');
    return r.from === r.to ? dmy(r.from) + ' (' + DAYS[new Date(r.from + 'T12:00:00Z').getUTCDay()] + ')' : dmy(r.from) + ' to ' + dmy(r.to);
  }
  /** the next days off for an institution, for the notice on the home and calendar screens */
  function upcoming(emis, n) {
    const out = []; const d = new Date(today() + 'T12:00:00Z');
    for (let k = 0; k < (n || 14); k++) { const iso = d.toISOString().slice(0, 10), x = info(iso, emis, false); if (x) out.push({ date: iso, reason: x.reason, entry: x.entry }); d.setUTCDate(d.getUTCDate() + 1); }
    return out;
  }
  /** the DEO's entry shown on this phone at once; the server's list replaces it at the next sign-in list */
  function addLocal(e) { LS.set('cal_local', LS.get('cal_local', []).concat([e])); }
  function afterSend() { LS.set('boot_at', 0); setTimeout(async () => { try { await sync(); await refreshBoot(true); if (S.view === 'calendar') render(); } catch (e) { } }, 300); }
  return { info, off, order, waiting, scopeText, when, upcoming, addLocal, afterSend, isDeo, rows, KIND, DAYS };
})();

/* ---------- screen: Calendar (everyone sees it; only the DEO's own login changes it) ---------- */
V.calendar = () => {
  const deo = CAL.isDeo(), t = today(), R = CAL.rows().filter(r => r.status === 'Active' && r.scope !== 'schools' || (r.status === 'Active' && r.scope === 'schools' && (deo || role() !== 'SCHOOL' || r.emis === S.emis)));
  const now = R.filter(r => r.from <= t && t <= (r.to || '9999')), next = R.filter(r => r.from > t).sort((a, b) => a.from < b.from ? -1 : 1), past = R.filter(r => (r.to || '9999') < t).sort((a, b) => a.from < b.from ? 1 : -1);
  const card = r => `<div class="it calit"><div class="grow"><b>${esc(CAL.KIND[r.kind])}${r.kind === 'closure' && r.category ? ' · ' + esc(r.category) : ''}: ${esc(r.reason)}</b>
      <div class="sub">${esc(CAL.when(r))} · ${esc(CAL.scopeText(r))}${r.who === 'students' ? ' · students only (staff attend)' : ''}</div>
      <div class="sub">${r.order_no ? esc(CAL.order(r)) : '<span class="warn">Notification No. not yet entered</span>'}${r.remark ? ' · ' + esc(r.remark) : ''}</div></div>
      ${deo && !String(r.id).startsWith('L') ? `<div class="calact">${!r.order_no ? `<button class="chip" onclick="CALF.order('${esc(r.id)}')">Add No.</button>` : ''}${r.kind === 'weekly' && !r.to ? `<button class="chip" onclick="CALF.end('${esc(r.id)}')">End on…</button>` : ''}${r.kind !== 'weekly' ? `<button class="chip" onclick="CALF.edit('${esc(r.id)}')">Change dates</button>` : ''}<button class="chip" onclick="CALF.withdraw('${esc(r.id)}')">Withdraw</button></div>` : ''}</div>`;
  const list = (h, a, empty) => `<h3>${h}</h3>${a.length ? `<div class="list">${a.map(card).join('')}</div>` : `<p class="muted">${empty}</p>`}`;
  const mine = role() === 'SCHOOL' || (S.emis && S.emis !== S.user.scope) ? S.emis : '';
  const up = CAL.upcoming(mine, 14);
  return `<div class="card"><h2>${role() === 'SCHOOL' ? 'School calendar' : 'District calendar'}</h2><div class="ur">تعطیلات اور اوقاتِ کار</div>
    <p class="muted">Weekly off days, vacations and closures declared by the District Education Officer. On these days no attendance is due, and attendance already marked does not count. ${deo ? 'Only this login (the DEO’s own) can declare or change them.' : ''}</p>
    ${CAL.info(t) === undefined ? '<div class="msg w">The calendar comes with the next update of the sign-in list (needs internet).</div>' : ''}
    <h3>Next 14 days${mine ? ' at ' + esc(nameCase(inst().name || '')) : ''}</h3>
    ${up.length ? `<div class="list">${up.map(u => `<div class="it"><div class="grow"><b>${esc(dmy(u.date))}, ${esc(CAL.DAYS[new Date(u.date + 'T12:00:00Z').getUTCDay()])}</b><div class="sub">${esc(u.reason)}${u.entry && u.entry.order_no ? ' · ' + esc(CAL.order(u.entry)) : ''}</div></div></div>`).join('')}</div>` : '<p class="muted">No day off in the next 14 days.</p>'}</div>
  ${deo ? CALF.form() : ''}
  <div class="card">${list('In force now', now, 'Nothing beyond the usual Sunday and the Scheme of Studies vacations.')}${list('Coming', next, 'Nothing declared ahead.')}
    ${past.length ? `<details><summary>Earlier (${past.length})</summary><div class="list">${past.map(card).join('')}</div></details>` : ''}</div>
  ${deo ? CALF.builtInCard() : ''}`;
};
BIND.calendar = () => { if (CAL.isDeo()) CALF.bind(); };

/* ---------- the DEO's form ---------- */
const CALF = (() => {
  let kind = 'closure', replaces = '';
  const lv = ['Higher Secondary', 'High', 'Middle', 'Primary'], hq = ['Halqa 1', 'Halqa 2', 'Halqa 3', 'Halqa 4', 'Halqa 5'];
  function form(pre) {
    const p = pre || {};
    return `<div class="card" id="calform"><h2>${replaces ? 'Change dates' : 'Declare days off'}</h2>
      <div class="seg" id="calk">${['weekly', 'vacation', 'closure'].map(k => `<button class="chip ${k === kind ? 'on' : ''}" data-k="${k}">${CAL.KIND[k]}</button>`).join('')}</div>
      <div id="calf"></div></div>`;
  }
  function fields(p) {
    p = p || {};
    const days = (p.weekdays || 'Saturday Sunday').split(' ');
    return `${kind === 'weekly' ? `<label>Off days every week</label><div class="calday">${CAL.DAYS.map(d => `<label class="ck"><input type="checkbox" name="wd" value="${d}" ${days.includes(d) ? 'checked' : ''}> ${d}</label>`).join('')}</div>
        <div class="row"><div><label>From</label><input type="date" id="cfrom" value="${esc(p.from || '')}"></div><div><label>To (leave empty: until further orders)</label><input type="date" id="cto" value="${esc(p.to || '')}"></div></div>
        <p class="muted">Replaces “Sunday only” for these dates in the whole district. A rule still open ends the day before a new one starts.</p>`
      : `<div class="row"><div><label>From</label><input type="date" id="cfrom" value="${esc(p.from || '')}"></div><div><label>To (same date for one day)</label><input type="date" id="cto" value="${esc(p.to || '')}"></div></div>`}
      ${kind === 'closure' ? `<label>Kind of closure</label><select id="ccat">${['Gazetted holiday', 'Emergency / weather', 'Government announcement', 'Other'].map(c => `<option ${p.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select>` : ''}
      <label>Reason (shown to schools)</label><input id="creason" maxlength="120" value="${esc(p.reason || (kind === 'weekly' ? 'Austerity measures' : ''))}" placeholder="${kind === 'vacation' ? 'Winter vacation' : kind === 'closure' ? 'e.g. Heavy snowfall; Kashmir Solidarity Day' : ''}">
      ${kind !== 'weekly' ? `<label>Who is off</label><select id="cwho"><option value="all">Staff and students</option><option value="students" ${p.who === 'students' ? 'selected' : ''}>Students only (staff attend)</option></select>
        <label>Which institutions</label><select id="cscope"><option value="district">Whole district</option><option value="halqa" ${p.scope === 'halqa' ? 'selected' : ''}>One Halqa</option><option value="level" ${p.scope === 'level' ? 'selected' : ''}>One level</option><option value="schools" ${p.scope === 'schools' ? 'selected' : ''}>Named schools (EMIS)</option></select>
        <div id="csv"></div>` : ''}
      <div class="row"><div><label>Notification / order No.</label><input id="corder" maxlength="80" value="${esc(p.order_no || '')}" placeholder="Can be added later"></div><div><label>Dated</label><input type="date" id="codate" value="${esc(p.order_date || '')}"></div></div>
      <label>Remarks</label><input id="cremark" maxlength="300" value="${esc(p.remark || '')}">
      <button class="btn" id="csave">${replaces ? 'Save the new dates' : 'Declare'}</button>${replaces ? `<button class="btn alt" id="ccancel">Cancel</button>` : ''}`;
  }
  function scopeBox(p) {
    const el = $('#csv'); if (!el) return; const s = $('#cscope').value; p = p || {};
    el.innerHTML = s === 'halqa' ? `<select id="cval">${hq.map(h => `<option ${p.scope_value === h ? 'selected' : ''}>${h}</option>`).join('')}</select>`
      : s === 'level' ? `<select id="cval">${lv.map(h => `<option ${p.scope_value === h ? 'selected' : ''}>${h}</option>`).join('')}</select>`
      : s === 'schools' ? `<input id="cval" placeholder="EMIS codes, separated by spaces" value="${esc(p.scope_value || '')}">` : '';
  }
  function bind(pre) {
    const draw = p => { $('#calf').innerHTML = fields(p); const sc = $('#cscope'); if (sc) { sc.onchange = () => scopeBox(); scopeBox(p); }
      $('#csave').onclick = save; const cc = $('#ccancel'); if (cc) cc.onclick = () => { replaces = ''; render(); }; };
    document.querySelectorAll('#calk .chip').forEach(b => b.onclick = () => { kind = b.dataset.k; document.querySelectorAll('#calk .chip').forEach(x => x.classList.toggle('on', x === b)); draw(); });
    draw(pre);
  }
  function save() {
    const v = id => (($('#' + id) || {}).value || '').trim();
    const p = { kind, from: v('cfrom'), to: v('cto'), reason: v('creason'), order_no: v('corder'), order_date: v('codate'), remark: v('cremark') };
    if (kind === 'weekly') p.weekdays = [...document.querySelectorAll('input[name=wd]:checked')].map(x => x.value);
    else { p.who = v('cwho') || 'all'; p.scope = v('cscope') || 'district'; p.scope_value = v('cval'); }
    if (kind === 'closure') p.category = v('ccat');
    if (!p.from) return toast('Give the date it starts');
    if (kind !== 'weekly' && !p.to) p.to = p.from;
    if (p.to && p.to < p.from) return toast('The last date is before the first');
    if (kind === 'weekly' && !p.weekdays.length) return toast('Choose the off day(s)');
    if (!p.reason) return toast('Write the reason');
    if (p.scope && p.scope !== 'district' && !p.scope_value) return toast('Choose the Halqa, level or schools');
    if (replaces) p.replaces = replaces;
    queue('saveCalendar', p, 'Calendar: ' + p.reason);
    if (replaces) { const o = CAL.rows().find(r => r.id === replaces); if (o) o.status = 'Withdrawn'; }
    CAL.addLocal(Object.assign({ id: 'L' + Date.now(), status: 'Active', weekdays: (p.weekdays || []).join(' '), scope: p.scope || 'district', who: p.who || 'all' }, p, { weekdays: (p.weekdays || []).join(' ') }));
    replaces = ''; toast('Declared. Schools see it with their next update.'); CAL.afterSend(); render();
  }
  function edit(id) { const r = CAL.rows().find(x => x.id === id); if (!r) return; replaces = id; kind = r.kind; render(); setTimeout(() => { bind(r); const f = $('#calform'); if (f) f.scrollIntoView({ behavior: 'smooth' }); }, 30); }
  function end(id) { const d = prompt('Last day of this rule (dd-mm-yyyy). From the next day the week is as before.'); if (!d) return; const m = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(d.trim()); if (!m) return toast('Write the date as dd-mm-yyyy');
    const iso = m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); const remark = prompt('Order or reason (optional):') || '';
    queue('withdrawCalendar', { id, to: iso, remark }, 'Calendar: rule ended ' + dmy(iso)); const r = CAL.rows().find(x => x.id === id); if (r) r.to = iso; LS.set('boot', S.boot); CAL.afterSend(); render(); }
  function withdraw(id) { const remark = prompt('Why is this entry withdrawn? (e.g. order withdrawn, entered by mistake). The days count as school days again.'); if (!remark) return;
    queue('withdrawCalendar', { id, remark }, 'Calendar: withdrawn'); const r = CAL.rows().find(x => x.id === id); if (r) r.status = 'Withdrawn'; LS.set('boot', S.boot); CAL.afterSend(); render(); }
  function order(id) { const no = prompt('Notification / order No.:'); if (!no) return; const d = prompt('Dated (dd-mm-yyyy, optional):') || ''; const m = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(d.trim());
    const iso = m ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : '';
    queue('setCalendarOrder', { id, order_no: no.trim(), order_date: iso }, 'Calendar: order No. added'); const r = CAL.rows().find(x => x.id === id); if (r) { r.order_no = no.trim(); r.order_date = iso; } LS.set('boot', S.boot); CAL.afterSend(); render(); }
  /** the Scheme of Studies vacations of this school year and the next, to change their dates */
  function builtInCard() {
    const b = (S.boot.meta.calendar || {}).builtIn || {}, y = Number(today().slice(0, 4)), out = [];
    [y, y + 1].forEach(yr => (b.vacations || []).map(v => Object.assign({ who: 'all' }, v)).concat((b.studentVacations || []).map(v => Object.assign({ who: 'students' }, v))).forEach(v => {
      const from = yr + '-' + v.from, to = (v.from <= v.to ? yr : yr + 1) + '-' + v.to;
      if (to < today()) return;
      const made = CAL.rows().some(r => r.status === 'Active' && r.kind === 'vacation' && r.reason === v.name && String(r.from).slice(0, 4) === String(yr));
      out.push({ v, from, to, made });
    }));
    return `<div class="card"><h3>Scheme of Studies vacations</h3><p class="muted">These apply every year by themselves. To extend or change one for a year, open it here and save the new dates with the notification.</p>
      <div class="list">${out.map(o => `<div class="it"><div class="grow"><b>${esc(o.v.name)}</b><div class="sub">${esc(dmy(o.from))} to ${esc(dmy(o.to))}${o.v.who === 'students' ? ' · students only' : ''}${o.made ? ' · <b>changed for this year (see above)</b>' : ''}</div></div>${o.made ? '' : `<button class="chip" onclick='CALF.fromBuiltIn(${JSON.stringify({ from: o.from, to: o.to, reason: o.v.name, who: o.v.who })})'>Change dates</button>`}</div>`).join('')}</div></div>`;
  }
  function fromBuiltIn(p) { replaces = ''; kind = 'vacation'; render(); setTimeout(() => { bind(Object.assign({ scope: 'district' }, p)); const f = $('#calform'); if (f) f.scrollIntoView({ behavior: 'smooth' }); }, 30); }
  return { form, bind, edit, end, withdraw, order, builtInCard, fromBuiltIn };
})();
