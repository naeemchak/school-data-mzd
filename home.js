/* SCHOOL HOME (v4O): the school's own page. Who the school is, what today needs, what this week needs,
   and the records with their state. Figures come from three copies kept on the phone, so the page opens offline:
     D()            the institution record (staff, posts, enrolment, fees, building, returned entries)
     dashboard      the figures of the dashboard (attendance today, results, register, retirements)
     watch          Today and This week, worked out on the server from attendance, marks, register and timetable
                    (Watch.gs); names of children and teachers come only to the school's own login.
   Children to look after, teachers often late and periods to cover have their own screens below. */
'use strict';

const PICTO = {
  bell: '<path d="M24 7c-6.5 0-11 5-11 11.5V27l-4 6h30l-4-6v-8.5C35 12 30.5 7 24 7z" class="pf"/><path d="M19.5 37a4.5 4.5 0 0 0 9 0" class="pl"/><circle cx="24" cy="5.5" r="2" class="pa"/>',
  enrol: '<rect x="8" y="9" width="32" height="31" rx="3" class="pf"/><path d="M8 17h32M16 5v8M32 5v8M15 25h4M15 32h4M23 25h4M23 32h4" class="pl"/><circle cx="32" cy="29" r="3.2" class="pa"/>',
  rupee: '<path d="M12 6h24v36l-4-3-4 3-4-3-4 3-4-3-4 3z" class="pf"/><path d="M19 15h11M19 20h11M24 20c3 0 5-1.5 5-4M24 20l-5 10" class="pl"/><path d="M19 34h10" class="pa2"/>',
  report: '<rect x="9" y="6" width="30" height="36" rx="3" class="pf"/><path d="M15 14h18M15 20h12" class="pl"/><path d="M15 34l5-6 5 3 8-9" class="pa2"/>',
  staff: '<circle cx="18" cy="15" r="6" class="pf"/><path d="M7 38c0-7 5-12 11-12s11 5 11 12" class="pf"/><rect x="29" y="18" width="12" height="16" rx="1.5" class="pc"/><path d="M32 23h6M32 27h6" class="pa2"/>',
  children: '<circle cx="16" cy="14" r="5" class="pf"/><circle cx="32" cy="16" r="4.5" class="pf"/><path d="M7 38c0-6 4-11 9-11s9 5 9 11M24 38c0-5 3.5-9 8-9s8 4 8 9" class="pl"/><path d="M11 21l5 3 5-3" class="pa2"/>',
  board: '<rect x="6" y="9" width="36" height="24" rx="2.5" class="pf"/><path d="M14 17h9M14 23h14M30 17h5M16 33l-4 7M32 33l4 7" class="pl"/><path d="M33 26h5" class="pa2"/>',
  school: '<path d="M6 20L24 9l18 11" class="pl"/><rect x="10" y="19" width="28" height="21" class="pf"/><rect x="21" y="29" width="6" height="11" class="pc"/><path d="M14 25h4M30 25h4" class="pl"/><path d="M24 3v6M24 3h6l-2 2 2 2h-6" class="pa2"/>'
};
const picto = k => `<svg class="pi" viewBox="0 0 48 48" aria-hidden="true">${PICTO[k]}</svg>`;

const HOME = (() => {
  const nf = n => (n == null || isNaN(n)) ? '–' : Number(n).toLocaleString('en-US');
  const wkey = () => 'watch_' + (S.user ? S.user.code : '') + '_' + (S.emis || '');
  const dkey = () => 'dash_' + (S.user ? S.user.code : '') + '_' + (role() !== 'SCHOOL' ? S.emis || '' : '');
  const W = () => LS.get(wkey(), null), DS = () => LS.get(dkey(), null);
  const own = () => role() === 'SCHOOL';
  const plural = (n, w, ws) => nf(n) + ' ' + (n === 1 ? w : ws || w + 's');
  const longDate = s => { const d = new Date(s + 'T12:00:00'); return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }); };
  const days = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5);
  const hhmm = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

  /* ---------- the parts ---------- */
  function ring(v) {
    const r = 31, c = 2 * Math.PI * r, has = typeof v === 'number', col = !has ? 'rgba(255,255,255,.3)' : v >= 90 ? '#7fd1a9' : v >= 60 ? '#e2b04f' : '#f08a80';
    return `<button class="hring" onclick="go('impl')" aria-label="Implementation index ${has ? v + ' of 100' : 'not yet worked out'}"><svg width="74" height="74" viewBox="0 0 74 74"><circle cx="37" cy="37" r="${r}" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="7"/>${has ? `<circle cx="37" cy="37" r="${r}" fill="none" stroke="${col}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${c * v / 100} ${c}" transform="rotate(-90 37 37)"/>` : ''}</svg><b>${has ? v : '–'}<small>of 100</small></b></button>`;
  }
  /** the next result due (marks.js MK.DUE), for the header line */
  function nextDue() {
    const t = today(), due = (typeof MK !== 'undefined' && MK.DUE) || {};
    const k = Object.keys(due).filter(x => due[x] >= t).sort((a, b) => due[a] < due[b] ? -1 : 1)[0];
    return k ? { exam: k, date: due[k], n: days(t, due[k]) } : null;
  }
  function header(i, w) {
    const t = today(), closed = (w && w.today && w.today.date === t && w.today.closed) || (typeof ATTC !== 'undefined' ? ATTC.closed(t, true) : '');
    const due = nextDue();
    const meta = [i.level === 'Office' ? 'Office' : (i.level || '') + ' school', i.halqa, 'EMIS ' + (i.emis || S.emis)].filter(Boolean).map(esc).join(' · ');
    return `<header class="hh"><div class="hh-id"><h2>${esc(nameCase(i.name || S.emis))}</h2><div class="hh-m">${meta}</div>
      <div class="hh-head">${i.head_name ? 'Head: ' + esc(i.head_name) : own() ? `<a href="#" onclick="go('settings');return false">Enter the head's name</a>` : 'Head: not entered'}</div></div>
      ${i.level === 'Office' ? '' : ring(w && typeof w.impl === 'number' ? w.impl : null)}
      <div class="hh-day">${esc(longDate(t))} · ${closed ? esc(closed) : 'School day'}${(() => { if (typeof CAL === 'undefined' || closed || i.level === 'Office') return ''; const u = CAL.upcoming(i.emis || S.emis, 8).filter(x => x.date > t)[0];   // v4P: the next day off
        return u ? ' · next day off ' + esc(new Date(u.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })) : ''; })()}${due && i.level !== 'Office' ? ` · <b>${esc(due.exam.replace(/^\d{4}-\d{2} /, ''))} result due ${due.n === 0 ? 'today' : due.n === 1 ? 'tomorrow' : 'in ' + due.n + ' days'}</b>` : ''}</div></header>`;
  }

  /** v4Q: officers opening a school can call or message its head and app focal person straight from its home page */
  function contact(i) {
    if (role() === 'SCHOOL' || i.level === 'Office') return '';
    const wa = m => { const d = String(m || '').replace(/\D/g, ''); return /^0\d{10}$/.test(d) ? '92' + d.slice(1) : /^92\d{10}$/.test(d) ? d : ''; };
    const row = (who, name, des, mob) => { const d = String(mob || '').replace(/\D/g, ''), w = wa(mob);
      return `<div class="hct"><div class="grow"><b>${esc(name ? nameCase(name) : 'Name not entered')}</b><div class="sub">${esc(who)}${des ? ' · ' + esc(des) : ''}${d ? ' · ' + esc(mob) : ' · no mobile recorded'}</div></div>
        ${d ? `<a class="btn" href="tel:${esc(d)}" aria-label="Call ${esc(name || who)}">Call</a>${w ? `<a class="btn alt" href="https://wa.me/${w}" target="_blank" rel="noopener" aria-label="WhatsApp ${esc(name || who)}">WhatsApp</a>` : ''}` : ''}</div>`; };
    const same = i.focal_mobile && String(i.focal_mobile).replace(/\D/g, '') === String(i.head_mobile || '').replace(/\D/g, '');
    return `<div class="hcontact" aria-label="Contact the school">${row('Head', i.head_name, '', i.head_mobile)}${i.focal_name || i.focal_mobile ? (same ? '' : row('App focal person', i.focal_name, i.focal_designation, i.focal_mobile)) : ''}</div>`;
  }
  /** today's figures: the server's, or the phone's own marking when it is ahead (marked offline, not yet sent) */
  function todayFig(w) {
    const t = today(), d = D(), T = Object.assign({ date: t, staff: 0, marked: 0, present: 0, absent: 0, leave: 0, late: 0, classes: 0, classesMarked: 0, studentsPct: null, cover: [] },
      w && w.today && w.today.date === t ? w.today : {});
    if (typeof ATTC !== 'undefined' && d) {
      const m = ATTC.month(t.slice(0, 7)), tr = (m.teachers || []).filter(r => r.date === t && r.status), sr = (m.students || []).filter(r => r.date === t);
      if (tr.length > T.marked) { const c = s => tr.filter(r => r.status === s).length;
        Object.assign(T, { marked: tr.length, present: c('Present') + c('Half leave') / 2, absent: c('Absent'), leave: c('Leave'), late: tr.filter(r => r.status === 'Present' && Number(r.late_min) > 0).length }); }
      if (sr.length > T.classesMarked) { const en = sr.reduce((a, r) => a + Number(r.enrolled || 0), 0), pr = sr.reduce((a, r) => a + Number(r.present || 0), 0); T.classesMarked = sr.length; T.studentsPct = en ? Math.round(pr * 100 / en) : null; }
      if (!T.staff) T.staff = (d.employees || []).filter(e => e.record_state !== 'Left' && !e.attached_to).length;
    }
    return T;
  }
  function todayBand(i, w) {
    if (i.level === 'Office') return '';
    const T = todayFig(w), cover = typeof T.cover === 'number' ? T.cover : (T.cover || []).length;
    const sec = `<div class="hsec"><h3>Today</h3><span class="ur">آج</span></div>`;
    const closed = T.closed || (typeof ATTC !== 'undefined' ? ATTC.closed(T.date, true) : '');
    if (closed) return `${sec}<div class="htoday closed">${picto('bell')}<div><h4>Attendance <span class="ur">حاضری</span></h4><p>${esc(closed)}: no attendance today.</p></div></div>`;
    const bar = (a, b) => `<div class="hbar"><i style="width:${b ? Math.min(100, a * 100 / b) : 0}%"></i></div>`;
    const late = hhmm() > (T.cutoff || '11:00');
    const chips = [
      T.absent ? `<span class="hc w">${plural(T.absent, 'teacher')} absent</span>` : '',
      T.leave ? `<span class="hc">${nf(T.leave)} on leave</span>` : '',
      T.late ? `<span class="hc w">${nf(T.late)} late</span>` : '',
      cover ? `<span class="hc bad">${plural(cover, 'period')} without a teacher</span>` : '',
      T.marked < T.staff || T.classesMarked < T.classes ? `<span class="hc ${late ? 'bad' : 'w'}">${late ? 'Not all marked by ' + (T.cutoff || '11:00') : 'Mark by ' + (T.cutoff || '11:00')}</span>` : `<span class="hc ok">All marked</span>`
    ].join('');
    return `${sec}<div class="htoday">${picto('bell')}<div class="ht-b"><h4>Attendance <span class="ur">حاضری</span></h4>
      <div class="hfig"><div><b>${nf(T.present)}<small>/${nf(T.staff)}</small></b><span>teachers present</span>${bar(T.marked, T.staff)}<em>${T.marked < T.staff ? nf(T.staff - T.marked) + ' not marked' : 'all marked'}</em></div>
        <div><b>${nf(T.classesMarked)}<small>/${nf(T.classes || '–')}</small></b><span>classes marked</span>${bar(T.classesMarked, T.classes)}</div>
        <div><b>${T.studentsPct == null ? '–' : T.studentsPct + '%'}</b><span>children present</span></div></div></div>
      <div class="hchips">${chips}</div>
      <div class="hgo"><button class="btn" onclick="go('attendance')">${own() ? 'Mark attendance' : 'Open attendance'}</button>${cover && own() ? `<button class="btn alt" onclick="go('cover')">Periods to cover (${cover})</button>` : ''}</div></div>`;
  }

  /** this week: what needs the head's action, most urgent first; every line opens where it is dealt with */
  function week(i, w, ds) {
    const d = D() || {}, items = [];
    const ret = d.returned || [];
    if (ret.length) items.push({ n: ret.length, cls: 'bad', t: plural(ret.length, 'entry', 'entries') + ' returned for correction', s: ret.map(x => x.what).slice(0, 2).join(' · '),
      more: ret.map(x => `<div class="msg w"><b>${esc(x.what)}</b><br>${esc(x.remark || 'No reason given')}<div class="muted">${esc(x.by)} · ${esc(x.on)}</div></div>`).join('') + '<p class="muted">Correct the entry and save it again; it then goes back for approval.</p>' });
    const tReq = (d.transfersOut || []).filter(t => t.status === 'Awaiting outgoing institution').length, tAcc = (d.transfersIn || []).filter(t => t.status === 'Awaiting receiving institution').length;
    if (tReq + tAcc) items.push({ n: tReq + tAcc, cls: 'w', t: [tReq ? plural(tReq, 'transfer request') + ' to confirm' : '', tAcc ? plural(tAcc, 'joining') + ' to accept' : ''].filter(Boolean).join(' · '), s: 'Staff', go: "go('staff')" });
    const fixes = (d.corrections || []).filter(c => c.status === 'Pending' || String(c.decided_on || '').slice(0, 10) >= new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10)).slice(-8).reverse();
    if (fixes.length) items.push({ n: fixes.length, cls: 'n', t: plural(fixes.length, 'correction request'), s: fixes.filter(c => c.status === 'Pending').length + ' waiting for a decision',
      more: fixes.map(c => `<div class="it"><div class="grow"><b>${esc(c.label || '')}</b><div class="sub">${esc(c.what || '')}</div>${c.decision_remark ? `<div class="sub">${esc(c.decision_remark)}</div>` : ''}</div><span class="badge ${c.status === 'Refused' ? 'w' : /Allowed/.test(c.status) ? 'ok' : 'n'}">${esc(c.status === 'Allowed' && c.open_until ? 'Allowed until ' + dmy(c.open_until) : c.status)}</span></div>`).join('') });
    if (i.level !== 'Office') {
      if (!w || !w.children || !w.today) items.push({ n: '…', cls: 'n', t: 'Children to look after', s: navigator.onLine ? 'Working out…' : 'Appears after the next connection to the internet' });
      else {
        const R = w.rules || {}, C = w.children, n = Array.isArray(C) ? C.length : C.count, hi = Array.isArray(C) ? C.filter(x => x.level === 'high').length : C.high;
        const notYet = w.ready && w.ready.days < (R.minDays || 15) && w.ready.exams < (R.minExams || 2);
        if (notYet && !n) items.push({ n: '–', cls: 'n', t: 'Children to look after', s: `Shown once a class has ${R.minDays || 15} days of attendance or ${R.minExams || 2} tests (now ${w.ready.days} days, ${w.ready.exams} tests)` });
        else if (n) items.push({ n, cls: hi ? 'bad' : 'w', t: plural(n, 'child', 'children') + ' to look after', s: own() ? (hi ? hi + ' high · ' : '') + esc(C[0].signals[0].text) : (hi ? hi + ' high · ' : '') + 'names stay with the school', go: own() ? "go('look')" : '' });
        else items.push({ n: '✓', cls: 'ok', t: 'No child needs looking after this week', s: 'Attendance and test results are within the limits' });
        const tn = Array.isArray(w.teachers) ? w.teachers.length : w.teachers.count;
        if (tn) items.push({ n: tn, cls: 'w', t: plural(tn, 'teacher') + ' often late or absent after holidays', s: own() ? 'For the head only' : 'Names stay with the school', go: own() ? "go('late')" : '' });
        const P = w.praise || {};
        if (P.fullMonth || P.improved) items.push({ n: '★', cls: 'star', t: P.fullMonth ? plural(P.fullMonth, 'child', 'children') + ' with full attendance this month' : 'Results improving', s: P.improved ? `Most improved: class ${esc(P.improved.class)}, +${P.improved.change} points in ${esc(P.improved.exam.replace(/^\d{4}-\d{2} /, ''))}` : '' });
      }
    }
    const r60 = ds && ds.retiring && ds.retiring.count;
    if (r60) items.push({ n: r60, cls: 'n', t: plural(r60, 'employee') + (r60 === 1 ? ' reaches' : ' reach') + ' age 60 within 12 months', s: ds.retiring.next[0] ? esc(ds.retiring.next[0].name) + ', ' + dmy(ds.retiring.next[0].date) : '', go: "go('staff')" });
    const li = items.map((x, k) => `<li class="${x.go || x.more ? 'tap' : ''}" ${x.go ? `onclick="${x.go}" role="button" tabindex="0"` : x.more ? `onclick="HOME.more(${k})" role="button" tabindex="0" aria-expanded="false"` : ''}>
      <span class="hn ${x.cls}">${x.n}</span><span class="ht">${esc(x.t)}${x.s ? `<small>${x.s}</small>` : ''}</span>${x.go || x.more ? '<span class="chev" aria-hidden="true">›</span>' : ''}</li>${x.more ? `<li class="hmore" id="hm${k}" hidden>${x.more}</li>` : ''}`).join('');
    return `<div class="hsec"><h3>This week</h3><span class="ur">اس ہفتے</span></div><ul class="hweek">${li || '<li><span class="hn ok">✓</span><span class="ht">Nothing is waiting<small>All entries are up to date</small></span></li>'}</ul>
      ${role() !== 'SCHOOL' && S.emis && i.level !== 'Office' ? '<div id="schpend"></div>' : ''}`;
  }

  /* ---------- tiles: each shows the state of its record ---------- */
  function tile(p, en, ur, state, pill, cls, view, wide) {
    return `<button class="htile${wide ? ' wide' : ''}" onclick="go('${view}')"><span class="htop">${picto(p)}${pill ? `<span class="hpill ${cls || ''}">${esc(pill)}</span>` : ''}</span>
      <span class="hnm"><b>${en}</b><span class="ur">${ur}</span></span><span class="hst">${state}</span></button>`;
  }
  function tiles(i, w, ds) {
    const d = D() || {}, cm = today().slice(0, 7), pm = recentMonths(2)[1];
    const E = (d.employees || []).filter(e => e.record_state !== 'Left'), unv = E.filter(e => e.verified !== 'Verified').length;
    const filled = d.ddoFilled ? Object.keys(d.ddoFilled).reduce((a, k) => a + d.ddoFilled[k], 0) : E.filter(e => e.post_id && e.placement !== 'Current charge basis').length;
    const sanc = (d.posts || []).reduce((a, p) => a + Number(p.sanctioned || 0), 0);
    const staffT = tile('staff', 'Staff', 'عملہ', `${plural(E.length, 'employee')}${i.level === 'Primary' ? ' · posts sanctioned at AEO circle' : sanc ? ` · ${nf(Math.min(filled, sanc))} of ${nf(sanc)} posts filled` : ''}`,
      !E.length ? 'To enter' : unv ? unv + ' to verify' : 'Verified', !E.length || unv ? 'w' : '', 'staff');
    if (i.level === 'Office') return `<div class="hsec"><h3>Records</h3><span class="ur">ریکارڈ</span></div><div class="htiles">${staffT}</div>`;
    const has = (rows, m) => (rows || []).some(r => r.month === m);
    const enT = has(d.enrolment, cm) ? tile('enrol', 'Enrolment', 'داخلہ', monthLabel(cm) + ' entered', 'Entered', '', 'enrol')
      : tile('enrol', 'Enrolment', 'داخلہ', monthLabel(cm) + ' not entered yet' + (has(d.enrolment, pm) ? '' : ` · ${monthLabel(pm)} missing too`), 'To enter', 'w', 'enrol');
    const prim = i.level === 'Primary';
    const feeT = prim ? tile('rupee', 'Fees', 'فیس', 'Collected, deposited and entered by the AEO', '', '', 'fees')
      : has(d.fees, cm) ? tile('rupee', 'Fees', 'فیس', monthLabel(cm) + ' collection entered', 'Entered', '', 'fees')
      : tile('rupee', 'Fees', 'فیس', `${monthLabel(cm)} collection not entered${has(d.fees, pm) ? '' : ` · ${monthLabel(pm)} missing too`}`, has(d.fees, pm) ? 'To enter' : 'Late', has(d.fees, pm) ? 'w' : 'bad', 'fees');
    const R = ds && ds.results, due = nextDue();
    const dueEx = due && R && R.exam === due.exam;
    const resT = tile('report', 'Results and tests', 'نتائج',
      [R && R.exam ? 'Latest: ' + esc(R.examLabel || R.exam) + (R.appeared ? ` · ${Math.round(R.passed * 100 / R.appeared)}% passed` : '') : 'No result entered yet', due ? `${esc(due.exam.replace(/^\d{4}-\d{2} /, ''))} due ${dmy(due.date)}` : ''].filter(Boolean).join(' · '),
      due ? (dueEx ? 'Entered' : due.n <= 14 ? 'Due in ' + due.n + ' days' : 'Due ' + dmy(due.date).slice(0, 5)) : R && R.exam ? 'Entered' : 'To enter', due ? (dueEx ? '' : due.n <= 7 ? 'bad' : 'w') : R && R.exam ? '' : 'w', 'results', true);
    let kids = null, inc = null;
    if (typeof REG !== 'undefined' && REG.get()) { const st = REG.students() || []; kids = st.length; inc = typeof STU !== 'undefined' ? st.filter(s => STU.missing(s).length).length : null; }
    else if (ds && ds.reg && ds.reg.schools) kids = ds.reg.enrolled;
    const stuT = tile('children', 'Students', 'طلبہ', kids == null ? 'Admission register' : plural(kids, 'child', 'children') + ' in the register', kids == null || !kids ? 'To start' : inc ? inc + ' incomplete' : inc === 0 ? 'Complete' : '', kids == null || !kids || inc ? 'w' : '', 'students');
    const tt = d.tt && d.tt.sections && d.tt.sections.length ? { sections: d.tt.sections.length, withGrid: d.tt.sections.filter(s => (d.tt.grid || []).some(g => g.class === s.class && (g.section || '') === (s.section || ''))).length } : w && w.tt;
    const ttT = tile('board', 'Timetable', 'ٹائم ٹیبل', tt && tt.sections ? `${nf(tt.withGrid)} of ${plural(tt.sections, 'class', 'classes')} timetabled` : 'Subjects, teachers and periods',
      tt && tt.sections ? tt.withGrid + '/' + tt.sections : 'To make', tt && tt.sections && tt.withGrid >= tt.sections ? '' : 'w', 'timetable');
    const f = d.facilities, fok = f && /^(Accepted|Approved)$/.test(f.status || ''), fret = f && /^Returned/.test(f.status || '');
    const bT = tile('school', 'Building', 'عمارت', !f ? 'Facilities profile not entered' : fok ? 'Facilities profile recorded' : fret ? 'Facilities profile returned for correction' : 'Facilities profile awaiting approval',
      !f ? 'To enter' : fok ? 'Recorded' : fret ? 'Returned' : 'Waiting', !f ? 'w' : fok ? '' : fret ? 'bad' : 'n', 'building');
    return `<div class="hsec"><h3>This month</h3><span class="ur">اس مہینے</span></div><div class="htiles">${enT}${feeT}${resT}</div>
      <div class="hsec"><h3>School records</h3><span class="ur">سکول کا ریکارڈ</span></div><div class="htiles">${staffT}${stuT}${ttT}${bT}</div>`;
  }

  /** school at a glance: children and learning, in two lines */
  function glance(i, ds) {
    if (i.level === 'Office' || !ds) return '';
    const RG = ds.reg || {}, R = ds.results || {}, G = R.grid || { classes: [], rows: [] };
    let weak = null; G.rows.forEach(r => r.cells.forEach((c, k) => { if (c && c[1] >= 5 && (!weak || c[0] < weak.v)) weak = { v: c[0], s: r.subject, c: G.classes[k] }; }));
    const ch = RG.schools ? `${plural(RG.enrolled, 'child', 'children')} in the register · ${nf(RG.boys)} boys, ${nf(RG.girls)} girls · <i>${RG.enrolled ? nf(RG.enrolled - RG.withBform) + ' without a B-form · ' : ''}${nf(RG.disabled)} with a disability · ${plural(RG.dropouts12, 'dropout')} in 12 months</i>` : 'The admission register has not been started.';
    const le = R.exam ? `${esc(R.examLabel || R.exam)}: ${Math.round(R.passed * 100 / R.appeared)}% passed in all subjects · <i>${weak ? `weakest: ${esc(weak.s)}, class ${esc(weak.c)} (${Math.round(weak.v)}% passed)` : nf(R.appeared) + ' appeared'}</i>` : 'No test or examination result has been entered yet.';
    return `<div class="hsec"><h3>School at a glance</h3><span class="ur">ایک نظر میں</span></div><div class="hglance"><div><b>Children</b><span>${ch}</span></div><div><b>Learning</b><span>${le}</span></div>
      <button class="btn alt" onclick="go('figures')">All figures and charts</button></div>`;
  }

  function view() {
    const i = inst(), d = D(), w0 = W(), w = w0 && w0.today && w0.children ? w0 : null, ds = DS();
    if (!d) return `${errorsCard()}${instMsg()}`;
    const at = LS.get('inst_at_' + S.emis, 0), waiting = S.warming || Date.now() < (S.warmUntil || 0);
    const note = waiting ? `<p class="hwarm" role="status">Showing the copy saved on this phone${at ? ' (' + esc(new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) + ')' : ''}. Updating shortly; no need to reopen the app.</p>` : '';
    return `${errorsCard()}${note}<div class="home">${header(i, w)}${contact(i)}<div class="hcols"><div>${todayBand(i, w)}${week(i, w, ds)}</div><div>${tiles(i, w, ds)}</div></div>${glance(i, ds)}</div>${DASH.credit()}`;
  }
  function repaint() { if (S.view !== 'home') return; const a = $('#app'); if (!a || !a.querySelector('.home')) return; const y = window.scrollY; render(); window.scrollTo(0, y); }

  /* ---------- fetching ---------- */
  /* v4O.1: asked for at most every 30 minutes, or after a save from this phone (then at most every 2 minutes); one request at a
     time; held like the other background downloads while the server is busy (HOLD); the copy on the phone stays on screen. */
  function loadWatch(fresh) {
    if (!navigator.onLine || !S.emis || role() === 'VERIFIER' || inst().level === 'Office') return;
    const at = LS.get(wkey() + '_at', 0), tried = (S.tryAt || {})['w:' + S.emis] || 0, age = Date.now() - Math.max(at, tried);
    if (!fresh && !(S.watchStale && age > 120e3) && age < 30 * 60e3) return;
    const k = wkey(); return once('watch:' + S.emis, async () => {
      (S.tryAt = S.tryAt || {})['w:' + S.emis] = Date.now(); S.watchStale = false;
      try { const j = await api('watch', { emis: S.emis }, 45000, fresh ? { now: 1 } : null);
        if (j.ok && j.today && j.children && k === wkey()) { const prev = JSON.stringify(W()); LS.set(k, j); LS.set(k + '_at', Date.now()); if (JSON.stringify(j) !== prev) repaint(); } }
      catch (e) { /* the copy on the phone stays */ }
    });
  }
  /** v4O.2: called by WARM after the institution: Today/This week, then the figures, one after the other */
  async function warm(force) {
    if (!S.emis || role() === 'VERIFIER' || inst().level === 'Office') return;
    await loadWatch(!!force);
    await DASH.load(dsd => { if (S.view === 'home') { const prev = JSON.stringify(DS()); if (JSON.stringify(dsd) !== prev) repaint(); } }, role() !== 'SCHOOL' ? S.emis : '', !!force);
  }
  function bind() {
    if ($('#schpend')) SCHPEND.show();
    if (S.warming || Date.now() < (S.warmUntil || 0)) return;   // v4O.2: the opening update (WARM) fetches these one at a time
    DASH.load(dsd => { if (S.view === 'home') { const prev = JSON.stringify(DS()); if (JSON.stringify(dsd) !== prev) repaint(); } }, role() !== 'SCHOOL' ? S.emis : '');
    loadWatch(false);
  }
  return { view, bind, warm, loadWatch, todayFig, W, more(k) { const el = $('#hm' + k); if (el) { el.hidden = !el.hidden; const li = el.previousElementSibling; if (li) li.setAttribute('aria-expanded', String(!el.hidden)); } } };
})();

V.home = () => HOME.view();
BIND.home = () => HOME.bind();
/** the dashboard's figures and charts of one school (what the home page showed before v4O) */
V.figures = () => `<div id="dash"></div>${DASH.credit()}`;
BIND.figures = () => { if ($('#dash')) DASH.load($('#dash'), role() !== 'SCHOOL' ? S.emis : ''); };

/* ---------- children to look after (school login) ---------- */
const LOOK = {
  ACTIONS: ['Called parents', 'Met parents', 'Home visit', 'Resolved', 'Left school'],
  SIG: { streak: 'Absent days in a row', low: 'Low attendance', drop: 'Attendance falling', fail: 'Failing subjects', fall: 'Marks falling', age: 'Over-age for the class' },
  save(adm, action) {
    const w = HOME.W(), c = w && Array.isArray(w.children) && w.children.find(x => x.adm_no === adm); if (!c) return;
    const note = ($('#ln_' + adm) || {}).value || '';
    if (action === 'Left school' && !confirm('Record that ' + c.name + ' has left school? The leaving record (SLC) is then made in Students.')) return;
    queue('saveFollowUp', { emis: S.emis, kind: 'child', id: adm, action, note: note.trim(), signals: c.signals.map(s => s.code) }, 'Follow-up: ' + c.name + ' (' + action + ')');
    c.last = { action, date: today(), note: note.trim() };
    if (action === 'Resolved') w.children = w.children.filter(x => x.adm_no !== adm);
    LS.set('watch_' + S.user.code + '_' + S.emis, w); S.watchStale = true;
    if (action === 'Left school') return go('student', { mode: 'edit', adm_no: adm });
    render();
  }
};
V.look = () => {
  const w = HOME.W();
  if (role() !== 'SCHOOL') return `<div class="card"><h2>Children to look after</h2><p>The names stay with the school. Officers see how many children are on the list on the school's page.</p></div>`;
  if (!w || !Array.isArray(w.children)) return `<div class="card"><h2>Children to look after</h2><p class="muted">${navigator.onLine ? 'Working out… open this page again in a moment.' : 'This list appears after the next connection to the internet.'}</p></div>`;
  const R = w.rules, C = w.children;
  const rule = `<details class="card lrule"><summary>How a child comes on this list</summary><ul>
    <li>Absent the last ${R.streakNow} school days in a row, or ${R.streakAny} days in a row in the last 4 weeks</li>
    <li>Attendance below ${R.lowPct}% in the last 4 weeks, or down ${R.dropPts} points on the 4 weeks before</li>
    <li>Failed ${R.failSubjects} or more subjects in the latest test, or average marks down ${R.avgDropPts} points</li>
    <li>${R.overAge} or more years older than the usual age for the class (class + 5 at the start of the session)</li></ul>
    <p class="muted">Attendance signals start once the child's class has ${R.minDays} marked days this session; test signals after ${R.minExams} tests. ${R.high} signals or more: high. A child marked “Resolved” stays off the list for ${R.resolvedDays} days unless a new signal appears. Leave and half days count as not present for the percentage, not for days in a row.</p></details>`;
  const card = c => `<div class="card lk ${c.level}"><div class="lk-h"><div><b>${esc(c.name)}</b><div class="muted">Class ${esc(c.class)}${c.section ? '-' + esc(c.section) : ''} · Adm. ${esc(c.adm_no)}${c.father ? ' · ' + rel('') + ' ' + esc(c.father) : ''}</div></div>${c.level === 'high' ? '<span class="hpill bad">High</span>' : ''}</div>
    <ul class="lk-s">${c.signals.map(s => `<li><b>${esc(LOOK.SIG[s.code] || s.code)}</b> ${esc(s.text)}</li>`).join('')}</ul>
    ${c.last ? `<p class="lk-l">Last follow-up: <b>${esc(c.last.action)}</b>, ${esc(dmy(c.last.date))}${c.last.note ? ' · ' + esc(c.last.note) : ''}</p>` : ''}
    ${c.mobile ? `<a class="btn alt lk-call" href="tel:${esc(String(c.mobile).replace(/[^\d+]/g, ''))}">Call parent ${esc(c.mobile)}</a>` : ''}
    <label for="ln_${esc(c.adm_no)}">Note (what was learnt or agreed)</label><input id="ln_${esc(c.adm_no)}" maxlength="300" placeholder="For example: fever, back on Monday">
    <div class="lk-a">${LOOK.ACTIONS.map(a => `<button class="btn ${a === 'Resolved' ? '' : 'alt'}" onclick="LOOK.save('${esc(c.adm_no)}','${a}')">${a}</button>`).join('')}</div></div>`;
  return `<div class="card"><h2>Children to look after</h2><div class="ur">توجہ طلب بچے</div>
    <p>${C.length ? `${plural0(C.length, 'child', 'children')} this week${C.filter(c => c.level === 'high').length ? `, ${C.filter(c => c.level === 'high').length} high` : ''}. Speak to the class teacher, then call or meet the parents and record what was done. These notes stay in the school's register.` : 'No child needs looking after this week.'}</p>
    ${w.ready && w.ready.waiting ? `<p class="muted">${plural0(w.ready.waiting, 'child', 'children')} are in classes with fewer than ${R.minDays} marked days; their attendance is not judged yet.</p>` : ''}</div>
    ${C.map(card).join('')}${rule}`;
};
const plural0 = (n, w, ws) => Number(n).toLocaleString('en-US') + ' ' + (n === 1 ? w : ws || w + 's');

/* ---------- teachers often late (school login: the head) ---------- */
const LATE = {
  save(id) {
    const w = HOME.W(), t = w && Array.isArray(w.teachers) && w.teachers.find(x => x.id === id); if (!t) return;
    const note = (($('#tn_' + CSS.escape(id)) || {}).value || '').trim(), action = ($('#ta_' + CSS.escape(id)) || {}).value || 'Reason noted';
    if (!note) return toast('Write the reason or what was said');
    queue('saveFollowUp', { emis: S.emis, kind: 'staff', id, action, note }, 'Staff note: ' + t.name);
    t.last = { action, date: today(), note }; if (action === 'Resolved') w.teachers = w.teachers.filter(x => x.id !== id);
    LS.set('watch_' + S.user.code + '_' + S.emis, w); S.watchStale = true; render();
  }
};
V.late = () => {
  const w = HOME.W();
  if (role() !== 'SCHOOL') return `<div class="card"><h2>Teachers often late</h2><p>This list is for the head of the school. Officers see the school's attendance rates.</p></div>`;
  if (!w || !Array.isArray(w.teachers)) return `<div class="card"><h2>Teachers often late</h2><p class="muted">This list appears after the next connection to the internet.</p></div>`;
  const R = w.rules;
  return `<div class="card"><h2>Teachers often late</h2><div class="ur">بار بار تاخیر</div>
    <p>For the head only. A teacher is listed when late ${R.lateTimes} or more times in the last ${R.lateDays} school days, or absent ${R.afterBreak} or more times in ${R.afterBreakDays} days on a Monday or the day after a holiday. Hear the reason first and note it; a reason that is accepted can be marked “Resolved”.</p></div>
    ${w.teachers.length ? w.teachers.map(t => `<div class="card lk"><b>${esc(t.name)}</b><div class="muted">${esc(t.designation || '')}</div>
      <ul class="lk-s">${t.why.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      ${t.last ? `<p class="lk-l">Last note: <b>${esc(t.last.action)}</b>, ${esc(dmy(t.last.date))} · ${esc(t.last.note)}</p>` : ''}
      <label for="tn_${esc(t.id)}">Reason or what was said</label><input id="tn_${esc(t.id)}" maxlength="300">
      <label for="ta_${esc(t.id)}">Record as</label><select id="ta_${esc(t.id)}"><option>Reason noted</option><option>Spoken to</option><option>Resolved</option></select>
      <button class="btn" onclick="LATE.save('${esc(t.id)}')">Save note</button></div>`).join('') : '<div class="card"><p>No teacher is on the list.</p></div>'}`;
};

/* ---------- periods to cover today ---------- */
V.cover = () => {
  const w = HOME.W(), C = w && w.today && w.today.date === today() && Array.isArray(w.today.cover) ? w.today.cover : null;
  if (!C) return `<div class="card"><h2>Periods to cover today</h2><p class="muted">${role() === 'SCHOOL' ? 'Worked out from today\'s teacher attendance and the timetable once attendance is sent.' : 'This list is for the school.'}</p></div>`;
  return `<div class="card"><h2>Periods to cover today</h2><div class="ur">آج کے خالی پیریڈ</div>
    <p class="muted">Periods whose teacher is absent or on leave today, from the timetable. Teachers marked present who have no period at that time are shown as free.</p>
    ${C.length ? `<div class="scroll"><table><tr><th>Period</th><th>Class</th><th>Subject</th><th>Teacher</th><th>Free then</th></tr>
      ${C.map(c => `<tr><td class="num">${esc(c.period)}</td><td>${esc(c.class)}${c.section ? '-' + esc(c.section) : ''}</td><td>${esc(c.subject)}</td><td>${esc(c.teacher)} <span class="badge w">${esc(c.status)}</span></td><td>${c.free.length ? c.free.map(esc).join(', ') : '<span class="muted">nobody free</span>'}</td></tr>`).join('')}</table></div>`
      : '<p>Every period has its teacher today.</p>'}
    <button class="btn alt" onclick="go('timetable')">Open timetable</button></div>`;
};
