/* =====================================================================
   MARKS OF EACH STUDENT · CLASS RESULT · RESULT CARD (v4H)
   Entry per class (section, group) and subject: one subject at a time on
   a phone, or the whole class as a grid on a laptop. Subjects and maximum
   marks from the DCRD Scheme of Studies 2025 (scheme.js). Works offline:
   marks are kept on the phone and sent when there is internet. The
   district's class summary is worked out from these marks on the server.
   Rules: pass mark RESULT_RULES.pass_pct in every subject (33% now);
   the head may promote on trial with one or two subjects failed;
   position in class from Class VI.
   Annual result (v4H.2): each subject = (Term-1 + Term-2) / 2 out of the
   same maximum, half marks kept; Term-1 missing or absent -> Term-2 alone;
   absent in Term-2 -> fail; totals rounded up to the next whole mark.
   Card: class average (all sections, only where 10+ sat), change since
   Term-1, strengths and needs, Urdu explanation. Same rule on the server
   (Marks.gs subjResult_).
   ===================================================================== */
const MK = {
  rules() { return (S.boot.meta && S.boot.meta.resultRules) || { pass_pct: 33, trial_max_fails: 2, position_from: 'VI' }; },
  ctx() { return LS.get('mk_ctx_' + S.emis, {}); },
  setCtx(c) { LS.set('mk_ctx_' + S.emis, c); },
  key(c) { return [c.exam, c.class, c.section || '', c.group || ''].join('|'); },
  data(c) { return LS.get('mk_' + S.emis + '|' + MK.key(c), null); },
  saveData(c, d) { LS.set('mk_' + S.emis + '|' + MK.key(c), d); },
  async load(c) {
    let d = MK.data(c);
    if (navigator.onLine) { try { const j = await api('getMarks', { emis: S.emis, exam: c.exam, class: c.class, section: c.section || '', group: c.group || '' }); if (j.ok) {
      // keep marks typed on this phone that have not reached the server yet
      const pend = outbox().filter(o => o.action === 'saveMarks' && o.payload.emis === S.emis && MK.key(o.payload) === MK.key(c));
      pend.forEach(o => o.payload.rows.forEach(r => MK.put(j, c.exam, o.payload, r.adm_no, r.v)));
      d = j; MK.saveData(c, d); } } catch (e) { } }
    if (!d) { const st = REG.students().filter(s => s.class === c.class && (s.section || '') === (c.section || '')); d = { exam: c.exam, term1: /Term-2/.test(c.exam) ? c.exam.replace(/Term-2.*$/, 'Term-1') : '', students: st, marks: [], decisions: [], att: {}, offline: true }; }
    return d;
  },
  put(d, exam, p, adm, v, tp) {
    const k = [exam, p.class, p.section || '', p.group || '', adm, p.subject].join('|'); let r = d.marks.find(x => x.key === k);
    if (!r) { r = { key: k, exam, class: p.class, section: p.section || '', group: p.group || '', adm_no: adm, subject: p.subject }; d.marks.push(r); }
    Object.assign(r, { max: String(p.max || ''), kind: p.kind, obtained: String(v == null ? '' : v).toUpperCase() }, tp ? { theory: tp.t, practical: tp.p } : {});
  },
  /** v4R.1: theory and practical of a Class X science subject ({t, p}, '' when not entered) */
  part(d, exam, adm, sub) { const r = (d.marks || []).find(x => x.exam === exam && x.adm_no === adm && x.subject === sub); return { t: (r && r.theory) || '', p: (r && r.practical) || '', old: r && !r.theory && r.obtained ? r.obtained : '' }; },
  /** theory + practical → the stored mark: absent if theory is A, the sum when both are in, else '' (not entered yet) */
  sum(t, p) { return t === 'A' ? 'A' : t !== '' && p !== '' ? String(Number(t) + Number(p)) : ''; },
  /** subjects for the class and group: [{s, max, kind}] fixed + electives added + graded areas */
  subjects(c, d) {
    const sc = SCHEME.forClass(c.class); if (!sc) return [];
    const g = sc.get(c.group || sc.groups[0]);
    const extra = LS.get('mkx_' + S.emis + '|' + c.class + '|' + (c.group || ''), []);
    (d ? d.marks : []).forEach(m => { if (m.kind !== 'grade' && !g.fixed.some(f => f[0] === m.subject) && !extra.some(e => e[0] === m.subject)) extra.push([m.subject, Number(m.max) || g.electiveMax || 100]); });
    return g.fixed.map(([s, max]) => ({ s, max, kind: 'marks', parts: SCHEME.parts ? SCHEME.parts(c.class, s) : null })).concat(extra.map(([s, max]) => ({ s, max, kind: 'marks', elective: true })), g.grades.map(s => ({ s, max: '', kind: 'grade' })));
  },
  electives(c) { const sc = SCHEME.forClass(c.class); if (!sc) return { list: [], max: 0 }; const g = sc.get(c.group || sc.groups[0]); return { list: g.electives || [], max: g.electiveMax || 100 }; },
  students(c, d) {
    let st = (d && d.students && d.students.length ? d.students : REG.students()).filter(s => s.class === c.class && (s.section || '') === (c.section || '') || (d && d.marks.some(m => m.adm_no === s.adm_no && m.exam === c.exam)));
    const sc = SCHEME.forClass(c.class);
    if (c.group && sc && sc.groups.length > 1) {   // register "group" is free text: match on the first word of the scheme group
      const w = c.group.split(/[\s(-]/)[0].toLowerCase(), hit = st.filter(s => String(s.group || '').toLowerCase().includes(w));
      if (hit.length && !c.allGroups) st = hit.concat(st.filter(s => !hit.includes(s) && d && d.marks.some(m => m.adm_no === s.adm_no && m.exam === c.exam)));
    }
    return st.slice().sort((a, b) => (Number(a.roll_no) || 9999) - (Number(b.roll_no) || 9999) || a.name.localeCompare(b.name));
  },
  /** v4R: the students who take a subject (an elective only those who chose it; students with no choices recorded are included) */
  takers(c, d, x, st) { st = st || MK.students(c, d); if (!x.elective || typeof SCH === 'undefined') return st; const ses = SCH.ses(c.exam); return st.filter(s => SCH.takes(s.adm_no, x.s, ses)); },
  val(d, exam, adm, sub) { const m = d.marks.find(x => x.exam === exam && x.adm_no === adm && x.subject === sub); return m ? m.obtained : ''; },
  gradeOf(p) { const pass = MK.rules().pass_pct; return p >= 80 ? 'A+' : p >= 70 ? 'A' : p >= 60 ? 'B' : p >= 50 ? 'C' : p >= 40 ? 'D' : p >= pass ? 'E' : 'F'; },
  /** one subject: v1 Term-1, v2 this exam ('' none, 'A' absent) → null | {mark, pct, pass, absent} (Marks.gs subjResult_) */
  sres(v1, v2, max, annual) {
    v2 = String(v2 == null ? '' : v2).toUpperCase(); v1 = String(v1 == null ? '' : v1).toUpperCase(); max = Number(max);
    if (v2 === '' || !(max > 0)) return null;
    const pass = MK.rules().pass_pct, has1 = annual && v1 !== '' && v1 !== 'A';
    if (v2 === 'A') { const m = has1 ? Number(v1) / 2 : 0; return { mark: m, pct: Math.round(m * 1000 / max) / 10, pass: false, absent: true }; }
    const mark = has1 ? (Number(v1) + Number(v2)) / 2 : Number(v2);
    return { mark, pct: Math.round(mark * 1000 / max) / 10, pass: mark * 100 / max >= pass, absent: false };
  },
  ceil(x) { return Math.ceil(x - 1e-9); },
  fm(x) { return String(Number(Number(x).toFixed(2))); },
  /** marks as a lookup exam|adm|subject → obtained */
  lk(rows) { const L = {}; (rows || []).forEach(m => { L[m.exam + '|' + m.adm_no + '|' + m.subject] = m.obtained; }); return L; },
  t1of(c, d) { return /Term-2/.test(c.exam) ? (d && d.term1) || c.exam.replace(/Term-2.*$/, 'Term-1') : ''; },
  /** one student's subjects and totals */
  student(c, d, adm, subs, L, req) {
    const annual = /Term-2/.test(c.exam), t1 = MK.t1of(c, d);
    let got = 0, max = 0, fails = 0, missing = 0, t1missing = 0, el = 0, s1 = 0, s2 = 0, sm = 0; const failed = [], det = [];
    const mine = typeof SCH !== 'undefined' ? SCH.of(adm, SCH.ses(c.exam)) : null;   // v4R: the student's own electives, when recorded
    subs.forEach(x => {
      const v2 = L[c.exam + '|' + adm + '|' + x.s] || '', v1 = t1 ? L[t1 + '|' + adm + '|' + x.s] || '' : '', r = MK.sres(v1, v2, x.max, annual);
      if (!r) { if (!x.elective || (mine && mine.includes(x.s))) missing++; return; }
      if (x.elective) el++; if (annual && v1 === '') t1missing++;
      max += Number(x.max); got += r.mark; if (!r.pass) { fails++; failed.push(x.s); }
      const n1 = v1 !== '' && v1 !== 'A', n2 = v2 !== 'A', ch = annual && n1 && n2 ? Math.round((Number(v2) - Number(v1)) * 100 / x.max) : null;
      if (ch != null) { s1 += Number(v1); s2 += Number(v2); sm += Number(x.max); }
      det.push({ x, v1, v2, r, ch });
    });
    if (!mine && req && el < req) missing += req - el;
    if (mine && req && mine.length < req) missing += req - mine.length;
    const total = MK.ceil(got);
    return { got: total, max, pct: max ? Math.round(total * 1000 / max) / 10 : null, fails, failed, missing, t1missing, det, ch: sm ? Math.round((s2 - s1) * 100 / sm) : null };
  },
  req(c) { const sc = SCHEME.forClass(c.class); if (!sc) return 0; const g = sc.get(c.group || sc.groups[0]); return g.electiveReq || 0; },
  /** each student's result for exam c.exam */
  results(c, d) {
    const subs = MK.subjects(c, d).filter(x => x.kind === 'marks'), annual = /Term-2/.test(c.exam), L = MK.lk(d.marks), req = MK.req(c);
    const dec = {}; (d.decisions || []).forEach(x => { dec[x.adm_no] = x; });
    const out = MK.students(c, d).map(s => {
      const o = MK.student(c, d, s.adm_no, subs, L, req), dx = dec[s.adm_no] || {};
      const trialOk = o.fails > 0 && o.fails <= MK.rules().trial_max_fails && annual;
      const result = !o.max ? '' : !o.fails ? (annual ? 'Promoted' : 'Pass') : trialOk && dx.decision === 'Promoted on trial' ? 'Promoted on trial' : annual ? 'Not promoted' : 'Fail';
      return Object.assign(o, { s, grade: o.pct == null ? '' : o.fails ? 'F' : MK.gradeOf(o.pct), trialOk, result, decision: dx.decision || '', remark: dx.remark || '',
        att_days: dx.att_days || (d.att && d.att[s.adm_no] ? String(d.att[s.adm_no].days) : ''), att_present: dx.att_present || (d.att && d.att[s.adm_no] ? String(d.att[s.adm_no].present) : ''), attFromApp: !dx.att_days && !!(d.att && d.att[s.adm_no]) });
    });
    if (CLASSES.indexOf(c.class) >= CLASSES.indexOf(MK.rules().position_from)) {
      const ranked = out.filter(r => r.max && !r.fails).sort((a, b) => b.pct - a.pct); let pos = 0, prev = null;
      ranked.forEach((r, k) => { if (r.pct !== prev) { pos = k + 1; prev = r.pct; } r.position = pos; });
    }
    return out;
  },
  AVG_MIN: 10,
  /** last dates for entering marks (DEO); from v4I these come from the Deadlines sheet */
  DUE: { '2026-27 Term-1': '2026-12-31', '2026-27 Term-2 (Annual)': '2027-02-25' },
  due(exam) { const m = S.boot && S.boot.meta && S.boot.meta.deadlines; return (m && m[exam]) || MK.DUE[exam] || ''; },
  /** subjects (marks and graded) complete for every student of the class: {done, total} */
  progress(c, d, exam) {
    const st = MK.students(c, d), subs = MK.subjects(c, d).filter(x => x.kind === 'marks' && (!x.elective || st.some(s => MK.val(d, exam, s.adm_no, x.s) !== '')));   // marked subjects, as in the officers' report
    const req = MK.req(c), el = MK.subjects(c, d).filter(x => x.kind === 'marks' && x.elective && st.some(s => MK.val(d, exam, s.adm_no, x.s) !== '')).length;
    const total = subs.filter(x => !x.elective).length + req, ok = x => st.length && st.every(s => MK.val(d, exam, s.adm_no, x.s) !== '');
    // v4R: where every student's electives are recorded, each chosen elective counts once and is complete when all who take it have marks
    if (typeof SCH !== 'undefined' && st.length && SCH.missing(c, st) === 0) {
      const ses = SCH.ses(exam), chosen = [...new Set(st.flatMap(s => SCH.of(s.adm_no, ses) || []))], fx = MK.subjects(c, d).filter(x => x.kind === 'marks' && !x.elective);
      const okE = e => st.filter(s => SCH.of(s.adm_no, ses).includes(e)).every(s => MK.val(d, exam, s.adm_no, e) !== '');
      return { done: fx.filter(ok).length + chosen.filter(okE).length, total: fx.length + chosen.length, el: chosen.length };
    }
    return { done: subs.filter(x => !x.elective && ok(x)).length + Math.min(req, subs.filter(x => x.elective && ok(x)).length), total, el };
  },
  /** class averages over every section of the class (d.peers from the server; this section's marks offline). Only where AVG_MIN or more sat */
  avgs(c, d) {
    const src = d.peers && d.peers.length ? d.peers : d.marks.filter(m => m.kind !== 'grade'), annual = /Term-2/.test(c.exam), t1 = MK.t1of(c, d), L = MK.lk(src);
    const maxOf = {}, adms = {}; src.forEach(m => { if (m.exam === c.exam) { maxOf[m.subject] = Number(m.max); adms[m.adm_no] = 1; } });
    const fixed = MK.subjects(c, null).filter(x => x.kind === 'marks' && !x.elective), req = MK.req(c), sub = {}, tots = [];
    Object.keys(maxOf).forEach(k => { const v = Object.keys(adms).map(a => MK.sres(t1 ? L[t1 + '|' + a + '|' + k] : '', L[c.exam + '|' + a + '|' + k], maxOf[k], annual)).filter(r => r && !r.absent);
      if (v.length >= MK.AVG_MIN) sub[k] = Math.round(v.reduce((a, r) => a + r.mark, 0) * 10 / v.length) / 10; });
    Object.keys(adms).forEach(a => { let t = 0, ok = true, el = 0;
      fixed.forEach(x => { const r = MK.sres(t1 ? L[t1 + '|' + a + '|' + x.s] : '', L[c.exam + '|' + a + '|' + x.s], x.max, annual); if (!r) ok = false; else t += r.mark; });
      Object.keys(maxOf).filter(k => !fixed.some(x => x.s === k)).forEach(k => { const r = MK.sres(t1 ? L[t1 + '|' + a + '|' + k] : '', L[c.exam + '|' + a + '|' + k], maxOf[k], annual); if (r) { t += r.mark; el++; } });
      if (ok && el >= req) tots.push(MK.ceil(t)); });
    return { sub, total: tots.length >= MK.AVG_MIN ? MK.ceil(tots.reduce((a, b) => a + b, 0) / tots.length) : null };
  },
  /** "Strongest … · Needs attention …" (below 40%), or "Most improved …" when nothing is below 40% */
  strengths(r) {
    const p = r.det.filter(z => z.r && !z.r.absent).map(z => [z.x.s, z.r.pct]); if (!p.length) return '';
    const best = p.slice().sort((a, b) => b[1] - a[1])[0], need = p.filter(z => z[1] < 40).sort((a, b) => a[1] - b[1]).slice(0, 2);
    r.det.filter(z => z.r && z.r.absent).forEach(z => { if (need.length < 2) need.unshift([z.x.s, 'absent']); });
    let t = `Strongest: ${best[0]} (${fmtN(best[1])}%)`;
    if (need.length) t += ' · Needs attention: ' + need.map(z => `${z[0]} (${z[1] === 'absent' ? 'absent' : fmtN(z[1]) + '%'})`).join(', ');
    else { const imp = r.det.filter(z => z.ch > 0).sort((a, b) => b.ch - a.ch)[0]; if (imp) t += ` · Most improved: ${imp.x.s} (+${imp.ch} since Term-1)`; }
    return t;
  },
  ord(n) { return n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th'); },
  title(c) { return c.exam.replace(/^(\d{4}-\d{2}) /, '') + (c.exam.match(/^\d{4}-\d{2}/) ? ' ' + c.exam.slice(0, 7) : ''); }
};

/* ---------- the hub: choose exam, class, section, group; subjects with progress ---------- */
/* ---------- exam papers: attendance sheet and award list (blank or with the marks entered) ---------- */
V.mpapers = () => {
  const c = MK.ctx(); if (!c.exam) return '<div class="card"><p>Choose the examination and class first.</p></div>';
  return `<div class="card"><h2>Exam papers</h2><p class="muted">${esc(MK.title(c))} · Class ${esc(c.class)}${secPart(c.section, 1)}${c.group ? ' (' + esc(c.group) + ')' : ''}. A4 PDFs from the student register; work without internet.</p>
    <label>Subject</label><select id="pps"></select>
    <div class="decide"><button class="btn" id="ppa">Attendance sheet</button><button class="btn alt" id="ppb">Award list (blank)</button><button class="btn alt" id="ppf">Award list (with marks)</button></div>
    <p class="muted">Attendance sheet: for the exam hall, with a column for each student's signature. Award list (blank): for the examiner to write the marks. Award list (with marks): the marks entered in the app, to be signed by the examiner and kept on file.</p></div>`;
};
BIND.mpapers = async () => {
  const c = MK.ctx(), d = await MK.load(c), subs = MK.subjects(c, d).filter(x => x.kind === 'marks');
  $('#pps').innerHTML = opts([['*', 'All subjects (one page each)']].concat(subs.map((x, k) => [String(k), x.s + ' (' + x.max + ')'])), '*');
  const pick = () => $('#pps').value === '*' ? subs : [subs[Number($('#pps').value)]];
  $('#ppa').onclick = () => MKP.papers(c, d, pick(), 'att'); $('#ppb').onclick = () => MKP.papers(c, d, pick(), 'blank'); $('#ppf').onclick = () => MKP.papers(c, d, pick(), 'filled');
};

V.marks = () => {
  const d0 = D(); if (!d0) return noData();
  if (!REG.students().length) return '<div class="card"><h2>Marks of each student</h2><p>Register the students first (Students). Marks are entered against the student register.</p></div>';
  const c = MK.ctx(), cls = classesFor(d0.inst.level).filter(x => x !== 'ECE');
  const exams = examList();
  return `<div class="card"><h2>Marks of each student</h2><div class="ur">طلبہ کے نمبر</div>
    <p class="muted">Subjects and maximum marks follow the Scheme of Studies 2025. Pass mark ${MK.rules().pass_pct}% in every subject. The class summary for the district is worked out from these marks.</p>
    <div class="row"><div><label>Examination</label><select id="mx">${opts(exams, c.exam || exams[0][0])}</select></div><div><label>Class</label><select id="mc">${opts(cls, c.class || cls[0])}</select></div></div>
    <div class="row"><div id="msw"></div><div id="mgw"></div></div>
    <div id="mlist"><p class="muted">Loading…</p></div></div>`;
};
BIND.marks = () => {
  if (!$('#mx')) return;
  const cur = () => { const c = { exam: $('#mx').value, class: $('#mc').value, section: $('#ms') ? $('#ms').value : '', group: $('#mg') ? $('#mg').value : '' }; MK.setCtx(c); return c; };
  const selectors = () => {
    const cl = $('#mc').value, secs = [...new Set(REG.students().filter(s => s.class === cl).map(s => s.section || ''))].sort(), sc = SCHEME.forClass(cl), c0 = MK.ctx();
    $('#msw').innerHTML = secs.length > 1 ? `<label>Section</label><select id="ms">${opts(secs.map(s => [s, s || '(none)']), secs.includes(c0.section) ? c0.section : secs[0])}</select>` : `<input type="hidden" id="ms" value="${esc(secs[0] || '')}">`;
    // IX–XII: the group is never assumed; it comes from the last choice, the timetable or the students' register, else the user chooses
    const gOf = sec => { if (!sc || sc.groups.length < 2) return '';
      if (sc.groups.includes(c0.group) && c0.class === cl) return c0.group;
      try { const t = typeof TT !== 'undefined' ? TT.get().sections.find(x => x.class === cl && (x.section || '') === (sec || '')) : null; if (t && sc.groups.includes(t.group)) return t.group; } catch (e) { }
      const n = {}; REG.students().filter(s => s.class === cl && (s.section || '') === (sec || '') && sc.groups.includes(s.group)).forEach(s => { n[s.group] = (n[s.group] || 0) + 1; });
      return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || ''; };
    $('#mgw').innerHTML = sc && sc.groups.length > 1 ? `<label>Group *</label><select id="mg">${opts(sc.groups, gOf($('#ms') ? $('#ms').value : ''), '— choose the group —')}</select>` : '';
    ['ms', 'mg'].forEach(id => { const el = $('#' + id); if (el) el.onchange = draw; });
  };
  const draw = async () => {
    const c = cur();
    if ($('#mg') && !c.group) { $('#mlist').innerHTML = `<p class="warn">Choose the group of Class ${esc(c.class)} (${esc(SCHEME.forClass(c.class).groups.join(', '))}); the subjects follow the Scheme of Studies for that group.</p>`; return; }
    $('#mlist').innerHTML = '<p class="muted">Loading…</p>';
    const d = await MK.load(c), subs = MK.subjects(c, d), st = MK.students(c, d), el = MK.electives(c);
    const tk = x => MK.takers(c, d, x, st), done = x => tk(x).filter(s => MK.val(d, c.exam, s.adm_no, x.s) !== '').length;
    const chMiss = el.list.length && typeof SCH !== 'undefined' ? SCH.missing(c, st.filter(s => s.class === c.class && (s.section || '') === (c.section || ''))) : 0;
    const pl = ex => { const p = MK.progress(c, d, ex), due = MK.due(ex); return `<div class="sub ${p.done < p.total ? 'warn' : ''}"><b>${esc(MK.title({ exam: ex }))}:</b> ${p.done} of ${p.total} subjects complete${due ? ' · last date ' + dmy(due) : ''}</div>`; };
    const t1 = MK.t1of(c, d);
    $('#mlist').innerHTML = `<div class="actrow"><button class="btn" onclick="go('mresult')">Class result & result cards</button><button class="btn alt wideonly" onclick="go('mkgrid')">Enter as a grid</button><button class="btn alt" onclick="go('mpapers')">Exam papers</button>${el.list.length ? `<button class="btn alt" onclick="go('choices')">Subject choices</button>` : ''}</div>
      ${chMiss ? `<div class="msg w">Subject choices are not recorded for ${chMiss} student${chMiss > 1 ? 's' : ''}: every elective lists the whole class and the result cannot tell a missing mark from a subject not taken. <a href="#" onclick="go('choices');return false">Record subject choices</a></div>` : ''}
      <p class="muted">${st.length} students${d.offline ? ' · offline: showing what is on this phone' : ''}</p>${st.length ? (t1 ? pl(t1) : '') + pl(c.exam) : ''}
      <div class="list">${subs.map((x, k) => { const n = done(x); return `<div class="it tap" onclick="go('mksub',{k:${k}})"><div class="grow"><b>${esc(x.s)}</b><div class="sub">${x.kind === 'grade' ? 'graded A–D' : 'out of ' + x.max}${x.elective ? ' · elective' : ''}</div></div><span class="badge ${n === tk(x).length && n ? 'o' : n ? 'w' : ''}">${n}/${tk(x).length}</span><span class="chev">›</span></div>`; }).join('')}</div>
      ${el.list.length ? `<label>${MK.req(c) ? 'Add the elective subject of this class (one is required)' : 'Add an elective / optional subject of this class'}</label><select id="mel">${opts(el.list.filter(x => !subs.some(s => s.s === x)).map(x => [x, SCHEME.label(x)]), '', '— choose to add —')}</select>` : ''}`;
    const m = $('#mel'); if (m) m.onchange = () => { if (!m.value) return; const k = 'mkx_' + S.emis + '|' + c.class + '|' + (c.group || ''); const x = LS.get(k, []); x.push([m.value, el.max]); LS.set(k, x); draw(); };
  };
  $('#mx').onchange = draw; $('#mc').onchange = () => { selectors(); draw(); };
  selectors(); draw();
};

/* ---------- one subject: a column of students (phone) ---------- */
V.mksub = arg => `<div class="card"><h2 id="mkt">Marks</h2><p class="muted" id="mkn"></p><div id="mkl"><p class="muted">Loading…</p></div>
  <div class="decide"><button class="btn" id="mksv">Save marks</button></div></div>`;
BIND.mksub = async arg => {
  const c = MK.ctx(), d = await MK.load(c), x = MK.subjects(c, d)[arg.k]; if (!x) return back();
  const all = MK.students(c, d), st = MK.takers(c, d, x, all), others = all.filter(s => !st.includes(s));   // v4R: an elective lists those who chose it
  $('#mkt').textContent = x.s; $('#mkn').textContent = `${MK.title(c)} · Class ${c.class}${secPart(c.section)}${c.group ? ' · ' + c.group : ''} · ${x.kind === 'grade' ? 'grade A, B, C or D' : 'out of ' + x.max + ' · A for absent'}`;
  const P = x.parts, tpTag = s => { const q = MK.part(d, c.exam, s.adm_no, x.s), v = MK.val(d, c.exam, s.adm_no, x.s);
      return q.old ? `saved before as a total of ${esc(q.old)}: enter theory and practical` : q.t === 'A' ? 'absent' : q.t !== '' && q.p === '' ? 'practical not entered: result waits' : v !== '' ? `total ${esc(v)} / ${x.max}${Number(q.t) < Math.ceil(P[0] * MK.rules().pass_pct / 100) ? ' · theory below pass mark' : ''}` : ''; };
  if (P) $('#mkn').textContent = `${MK.title(c)} · Class ${c.class}${secPart(c.section)}${c.group ? ' · ' + c.group : ''} · theory out of ${P[0]} + practical out of ${P[1]} · A for absent`;
  const row = s => P ? `<div class="mkr mkr2"><span class="mkroll">${esc(s.roll_no || '')}</span><span class="grow"><b>${esc(s.name)}</b><small>${esc(REG.num(s.adm_no))}</small><small class="tps">${tpTag(s)}</small></span>
    <input data-a="${esc(s.adm_no)}" data-tp="t" aria-label="${esc(s.name)} theory" placeholder="T /${P[0]}" value="${esc(MK.part(d, c.exam, s.adm_no, x.s).t)}" inputmode="decimal" autocomplete="off" maxlength="5"><input data-a="${esc(s.adm_no)}" data-tp="p" aria-label="${esc(s.name)} practical" placeholder="P /${P[1]}" value="${esc(MK.part(d, c.exam, s.adm_no, x.s).p)}" inputmode="decimal" autocomplete="off" maxlength="5"></div>`
    : `<div class="mkr"><span class="mkroll">${esc(s.roll_no || '')}</span><span class="grow"><b>${esc(s.name)}</b><small>${esc(REG.num(s.adm_no))}</small></span>
    ${x.kind === 'grade' ? `<select data-a="${esc(s.adm_no)}">${opts(['', 'A', 'B', 'C', 'D'], MK.val(d, c.exam, s.adm_no, x.s))}</select>` : `<input data-a="${esc(s.adm_no)}" value="${esc(MK.val(d, c.exam, s.adm_no, x.s))}" inputmode="decimal" autocomplete="off" maxlength="5">`}</div>`;
  $('#mkl').innerHTML = `${P ? `<div class="mkh2"><span>Theory</span><span>Practical</span></div>` : ''}<div class="mkrows">${st.map(row).join('')}</div>${!st.length ? `<p class="muted">No student of this class has chosen ${esc(x.s)}.</p>` : ''}
    ${others.length ? `<details class="opener"><summary>Students who have not chosen ${esc(x.s)} (${others.length})</summary><div class="mkrows">${others.map(row).join('')}</div></details>` : ''}`;
  const ins = [...$('#mkl').querySelectorAll('[data-a]')];
  ins.forEach((el, k) => { el.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); (ins[k + 1] || $('#mksv')).focus(); } };
    el.oninput = () => { const v = el.value.trim().toUpperCase(), mx = P ? P[el.dataset.tp === 'p' ? 1 : 0] : x.max; el.classList.toggle('bad', x.kind === 'marks' && v !== '' && v !== 'A' && !(Number(v) >= 0 && Number(v) <= mx)); }; });
  $('#mksv').onclick = async () => {
    const rows = []; let bad = '';
    if (P) {   // v4R.1: Class X science, theory + practical
      const by = {}; ins.forEach(el => { (by[el.dataset.a] = by[el.dataset.a] || {})[el.dataset.tp] = el.value.trim().toUpperCase(); if (el.classList.contains('bad')) bad = bad || el.closest('.mkr').querySelector('b').textContent; });
      if (bad) return toast(`${bad}: theory 0 to ${P[0]}, practical 0 to ${P[1]}, or A for absent`);
      Object.keys(by).forEach(a => { const q = MK.part(d, c.exam, a, x.s), t = by[a].t || '', pp = t === 'A' ? '' : (by[a].p || ''); if (t !== q.t || pp !== q.p) rows.push({ adm_no: a, t, p: pp, v: MK.sum(t, pp) }); });
      if (!rows.length) return back();
      const p = { emis: S.emis, exam: c.exam, class: c.class, section: c.section || '', group: c.group || '', subject: x.s, max: x.max, kind: x.kind, rows };
      if (!(await queue('saveMarks', p, `Marks ${x.s} · Class ${c.class}`))) return;
      rows.forEach(r => MK.put(d, c.exam, p, r.adm_no, r.v, { t: r.t, p: r.p })); MK.saveData(c, d); toast('Saved'); return back();
    }
    ins.forEach(el => { const v = el.value.trim().toUpperCase(), old = MK.val(d, c.exam, el.dataset.a, x.s);
      if (x.kind === 'marks' && v && v !== 'A' && !(Number(v) >= 0 && Number(v) <= x.max)) bad = bad || el.closest('.mkr').querySelector('b').textContent;
      if (v !== old) rows.push({ adm_no: el.dataset.a, v }); });
    if (bad) return toast(`${bad}: marks must be 0 to ${x.max}, or A for absent`);
    if (!rows.length) return back();
    const p = { emis: S.emis, exam: c.exam, class: c.class, section: c.section || '', group: c.group || '', subject: x.s, max: x.max, kind: x.kind, rows };
    if (!(await queue('saveMarks', p, `Marks ${x.s} · Class ${c.class}`))) return;
    rows.forEach(r => MK.put(d, c.exam, p, r.adm_no, r.v)); MK.saveData(c, d); toast('Saved');
    if (x.elective && typeof SCH !== 'undefined') await SCH.offerAdd(c, x.s, rows.filter(r => r.v !== '').map(r => r.adm_no));   // v4R: never refused; offered once
    back();
  };
};

/* ---------- the whole class as a grid (laptop) ---------- */
V.mkgrid = () => `<div class="card"><h2>Marks · whole class</h2><p class="muted" id="mgn"></p><div class="rwrap"><table class="rtable mkgrid" id="mgt"><tbody><tr><td class="muted">Loading…</td></tr></tbody></table></div>
  <div class="decide"><button class="btn" id="mgsv">Save all marks</button></div></div>`;
BIND.mkgrid = async () => {
  const c = MK.ctx(), d = await MK.load(c), subs = MK.subjects(c, d), st = MK.students(c, d);
  $('#mgn').textContent = `${MK.title(c)} · Class ${c.class}${secPart(c.section)}${c.group ? ' · ' + c.group : ''} · A for absent; graded areas A–D. Tab or Enter moves to the next box.${subs.some(x => x.parts) ? ' Physics, Chemistry and Biology (theory + practical) are entered on each subject\'s own screen.' : ''}`;
  $('#mgt').innerHTML = `<thead><tr><th>Roll</th><th>Student</th>${subs.map(x => `<th title="${esc(x.s)}">${esc(x.s.length > 14 ? x.s.slice(0, 13) + '…' : x.s)}<br><small>${x.kind === 'grade' ? 'A–D' : '/' + x.max}</small></th>`).join('')}</tr></thead><tbody>
    ${st.map(s => `<tr><td>${esc(s.roll_no || '')}</td><td><b>${esc(s.name)}</b></td>${subs.map((x, j) => { const no = x.elective && typeof SCH !== 'undefined' && !SCH.takes(s.adm_no, x.s, SCH.ses(c.exam)); if (x.parts) return `<td class="notake" title="Theory and practical are entered on the subject's own screen">${esc(MK.val(d, c.exam, s.adm_no, x.s) || '–')}</td>`; return `<td${no ? ' class="notake" title="Has not chosen this subject"' : ''}><input data-a="${esc(s.adm_no)}" data-j="${j}" value="${esc(MK.val(d, c.exam, s.adm_no, x.s))}" maxlength="5" autocomplete="off"${no ? ' placeholder="–"' : ''}></td>`; }).join('')}</tr>`).join('')}</tbody>`;
  const ins = [...$('#mgt').querySelectorAll('input')];
  ins.forEach((el, k) => { el.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); (ins[k + 1] || $('#mgsv')).focus(); } };
    el.oninput = () => { const x = subs[el.dataset.j], v = el.value.trim().toUpperCase(); el.classList.toggle('bad', v !== '' && (x.kind === 'grade' ? !['A', 'B', 'C', 'D'].includes(v) : v !== 'A' && !(Number(v) >= 0 && Number(v) <= x.max))); }; });
  $('#mgsv').onclick = async () => {
    if ($('#mgt').querySelector('input.bad')) return toast('Correct the boxes marked in red first');
    let n = 0;
    // v4Q: all subjects changed on this sheet are checked together in one review, then sent one entry per subject
    const parts = subs.map((x, j) => { const rows = ins.filter(el => Number(el.dataset.j) === j).map(el => ({ adm_no: el.dataset.a, v: el.value.trim().toUpperCase() })).filter(r => r.v !== MK.val(d, c.exam, r.adm_no, x.s));
      return rows.length ? { emis: S.emis, exam: c.exam, class: c.class, section: c.section || '', group: c.group || '', subject: x.s, max: x.max, kind: x.kind, rows } : null; }).filter(Boolean);
    if (parts.length && typeof REVIEW !== 'undefined' && !(await REVIEW.ask('saveMarksMany', { parts }, `Marks · Class ${c.class}`))) return;
    parts.forEach(p => { n++; queue('saveMarks', p, `Marks ${p.subject} · Class ${c.class}`, { reviewed: true }); p.rows.forEach(r => MK.put(d, c.exam, p, r.adm_no, r.v)); });
    MK.saveData(c, d); toast(n ? `Saved ${n} subject${n > 1 ? 's' : ''}` : 'Nothing changed');
    if (typeof SCH !== 'undefined') for (const p of parts) { const x = subs.find(y => y.s === p.subject); if (x && x.elective) await SCH.offerAdd(c, x.s, p.rows.filter(r => r.v !== '').map(r => r.adm_no)); }   // v4R
    back();
  };
};

/* ---------- class result: totals, result, position, decisions; cards ---------- */
V.mresult = () => `<div class="card"><h2>Class result</h2><p class="muted" id="mrn"></p>
  <div class="actrow"><button class="btn" id="mrcards">Result cards (PDF)</button><button class="btn alt" id="mrsheet">Class result sheet (PDF)</button></div><div class="rwrap"><table class="rtable" id="mrt"><tbody><tr><td class="muted">Loading…</td></tr></tbody></table></div>
  <p class="muted" id="mrh"></p>
  <div class="decide" id="mrbar" hidden><button class="btn" id="mrsv">Save decisions and remarks</button></div></div>`;
BIND.mresult = async () => {
  const c = MK.ctx(), d = await MK.load(c), R = MK.results(c, d), annual = /Term-2/.test(c.exam), posOn = CLASSES.indexOf(c.class) >= CLASSES.indexOf(MK.rules().position_from);
  $('#mrn').textContent = `${MK.title(c)} · Class ${c.class}${secPart(c.section)}${c.group ? ' · ' + c.group : ''} · pass mark ${MK.rules().pass_pct}% in every subject${posOn ? '' : ' · no position below Class ' + MK.rules().position_from}`;
  $('#mrt').innerHTML = `<thead><tr><th>Roll</th><th>Student</th><th class="num">Total</th><th class="num">%</th><th>Grade</th><th>Failed in</th><th>Result</th>${posOn ? '<th class="num">Position</th>' : ''}<th>Days / present</th><th>Remarks</th><th></th></tr></thead><tbody>
    ${R.map((r, k) => `<tr data-k="${k}"><td>${esc(r.s.roll_no || '')}</td><td><b>${esc(r.s.name)}</b>${r.missing ? `<div class="sub warn">${r.missing} subject${r.missing > 1 ? 's' : ''} not entered</div>` : ''}${r.t1missing ? `<div class="sub warn">Term-1 not entered in ${r.t1missing} subject${r.t1missing > 1 ? 's' : ''} (Term-2 counts alone)</div>` : ''}</td>
      <td class="num">${r.max ? fmtN(r.got) + ' / ' + fmtN(r.max) : '–'}</td><td class="num">${r.pct == null ? '–' : r.pct}</td><td>${esc(r.grade)}</td><td>${esc(r.failed.join(', '))}</td>
      <td>${r.trialOk ? `<select data-f="decision">${opts([['', 'Not promoted'], ['Promoted on trial', 'Promoted on trial']], r.decision)}</select>` : `<b class="${/Not|Fail/.test(r.result) ? 'cb' : ''}">${esc(r.result)}</b>`}</td>
      ${posOn ? `<td class="num">${r.position ? MK.ord(r.position) : ''}</td>` : ''}
      <td class="nowrap"><input data-f="att_days" value="${esc(r.att_days)}" size="3" inputmode="numeric" ${r.attFromApp ? 'title="From daily attendance"' : ''}> / <input data-f="att_present" value="${esc(r.att_present)}" size="3" inputmode="decimal"></td>
      <td><input data-f="remark" value="${esc(r.remark)}" maxlength="200"></td><td><button class="btn alt sm" data-card="${k}">Card</button></td></tr>`).join('')}</tbody>`;
  $('#mrh').textContent = annual ? `Annual result: each subject is half Term-1 + half Term-2; absent in Term-2 is a fail. Promoted on trial: allowed by the head when one or ${MK.rules().trial_max_fails === 2 ? 'two' : MK.rules().trial_max_fails} subjects are failed. Attendance comes from the daily attendance where it was marked; type it where it was not.` : 'Promotion decisions are made on the Term-2 (annual) result.';
  const collect = () => [...$('#mrt').querySelectorAll('tbody tr')].map(tr => { const r = R[tr.dataset.k], o = { adm_no: r.s.adm_no }; tr.querySelectorAll('[data-f]').forEach(el => { o[el.dataset.f] = el.value.trim(); }); if (!('decision' in o)) o.decision = ''; return o; });
  const apply = rows => { rows.forEach(o => { let x = (d.decisions || []).find(z => z.adm_no === o.adm_no); if (!x) { x = { adm_no: o.adm_no }; d.decisions = (d.decisions || []).concat([x]); } Object.assign(x, o); }); MK.saveData(c, d); };
  $('#mrsv').onclick = async () => { const rows = collect(); if (rows.some(o => o.att_days && o.att_present && Number(o.att_present) > Number(o.att_days))) return toast('Days present cannot be more than school days');
    if (!(await queue('saveResultDecisions', { emis: S.emis, exam: c.exam, class: c.class, section: c.section || '', group: c.group || '', rows }, `Result decisions · Class ${c.class}`))) return; apply(rows); toast('Saved'); $('#mrbar').hidden = true; BIND.mresult(); };
  const fresh = () => { apply(collect()); return MK.results(c, d); };
  const showBar = () => { $('#mrbar').hidden = false; };   // v4M.9: the save bar appears once something is changed, and stays at the foot of the screen
  $('#mrt').addEventListener('input', showBar); $('#mrt').addEventListener('change', showBar);
  $('#mrcards').onclick = () => MKP.cards(c, d, fresh());
  $('#mrsheet').onclick = () => MKP.sheet(c, d, fresh());
  $('#mrt').querySelectorAll('[data-card]').forEach(b => b.onclick = () => { const all = fresh(); MKP.cards(c, d, [all[b.dataset.card]], all); });
};

/* ---------- PDFs: result card (A4 portrait, one student a page) and class result sheet ---------- */
const MKP = {
  head(doc, c, d0, y, title) {
    const ins = d0.inst, W = doc.internal.pageSize.getWidth();
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(80);
    doc.text('Azad Government of the State of Jammu & Kashmir · Elementary & Secondary Education Department', W / 2, y, { align: 'center' }); doc.setTextColor(0);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(PDFK.t(ins.name), W / 2, y + 7, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.text(PDFK.t(`EMIS ${S.emis}${ins.halqa ? ' · ' + ins.halqa : ''} · District Muzaffarabad${ins.head_mobile ? ' · ' + ins.head_mobile : ''}`), W / 2, y + 12, { align: 'center' });
    doc.setFillColor(15, 74, 50); doc.rect(14, y + 15, W - 28, 8, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5);
    doc.text(PDFK.t(title + ' · ' + (/Term-2/.test(c.exam) && /CARD/.test(title) ? 'Annual result ' + c.exam.slice(0, 7) + ' (Term-1 and Term-2, 50:50)' : MK.title(c))), W / 2, y + 20.3, { align: 'center' }); doc.setTextColor(0); doc.setFont('helvetica', 'normal');
    return y + 28;
  },
  async cards(c, d, list, all) {
    try {
      toast('Making the result cards…');
      const doc = await PDFK.doc(false), W = doc.internal.pageSize.getWidth(), d0 = D(), subs = MK.subjects(c, d), ms = subs.filter(x => x.kind === 'marks'), gs = subs.filter(x => x.kind === 'grade');
      const t1 = d.term1 && d.marks.some(m => m.exam === d.term1), annual = /Term-2/.test(c.exam), posOn = CLASSES.indexOf(c.class) >= CLASSES.indexOf(MK.rules().position_from);
      const rows = list.filter(r => r.max);
      if (!rows.length) return toast('No marks entered yet');
      const avg = MK.avgs(c, d);
      rows.forEach((r, n) => {
        if (n) doc.addPage();
        let y = MKP.head(doc, c, d0, 14, 'RESULT CARD');
        // student
        const s = r.s, L = 14, M = W / 2 + 4;
        // v4M.4: the Urdu name has its own line under the English one, so the two never overlap; a long English name is set smaller to stay in its column
        const kv = (l, v, x, yy, room) => { doc.setFontSize(8); doc.setTextColor(100); doc.text(l, x, yy); doc.setTextColor(0); doc.setFont('helvetica', 'bold');
          const tx = PDFK.t(v || '–'); let fs = 10; doc.setFontSize(fs); while (room && fs > 7 && doc.getTextWidth(tx) > room) { fs -= 0.5; doc.setFontSize(fs); }
          doc.text(tx, x + 26, yy); doc.setFont('helvetica', 'normal'); doc.setFontSize(10); };
        const room = W / 2 - 4 - (L + 26), urLine = (ur, yy) => { if (!ur) return 0; PDFK.ur(doc, ur, L + 26 + room, yy + 4.2, 11, 'right'); return 5.5; };
        let yl = y;
        kv('Student', s.name, L, yl, room); kv('Class', c.class + secPart(s.section) + (c.group ? ' (' + c.group + ')' : ''), M, yl, W - 14 - M - 26); yl += urLine(s.name_ur, yl) + 7;
        kv("Father's name", s.father_name, L, yl, room); kv('Roll No.', s.roll_no, M, yl); yl += urLine(s.father_name_ur, yl) + 7;
        kv('Date of birth', dmy(s.dob), L, yl); kv('Admission No.', REG.long(s.adm_no), M, yl, W - 14 - M - 26);
        y = yl + 7;
        // subjects: annual card shows Term-1, Term-2, annual (50:50), change since Term-1; every card the class average where 10+ sat
        const ann = annual, AV = avg.sub, hasAv = Object.keys(AV).length > 0, t1d = r.det.some(z => z.v1 !== '');
        const cols = [{ h: 'Subject', w: 64 }, { h: 'Max.', w: 13, align: 'right' }].concat(ann ? [{ h: 'Term-1', w: 15, align: 'right' }, { h: 'Term-2', w: 15, align: 'right' }, { h: 'Annual (T1+T2)/2', w: 19, align: 'right' }] : [{ h: 'Marks obtained', w: 22, align: 'right' }],
          [{ h: '%', w: 13, align: 'right' }, { h: 'Grade', w: 12, align: 'right' }], ann && t1d ? [{ h: 'Since Term-1', w: 15, align: 'right' }] : [], hasAv ? [{ h: 'Class average', w: 16, align: 'right' }] : []);
        const tw = cols.reduce((a, x) => a + x.w, 0), k = (W - 28) / tw; cols.forEach(x => { x.w *= k; });
        const cav = cols.findIndex(x => x.h === 'Class average'), cch = cols.findIndex(x => x.h === 'Since Term-1'), shw = v => v === 'A' ? 'Absent' : v === '' ? '–' : v;
        const chs = [];
        const body = r.det.map(z => { const row = [z.x.s, z.x.max]; if (ann) row.push(shw(z.v1), shw(z.v2), MK.fm(z.r.mark)); else row.push(shw(z.v2));
          row.push(z.r.absent && !ann ? '–' : fmtN(z.r.pct), z.r.pass ? MK.gradeOf(z.r.pct) : 'F'); if (cch >= 0) row.push(''); if (hasAv) row.push(AV[z.x.s] != null ? fmtN(AV[z.x.s]) : '–'); chs.push(z.ch); return row; });
        ms.filter(x => !x.elective && !r.det.some(z => z.x.s === x.s)).forEach(x => { const row = [x.s, x.max].concat(ann ? ['–', '–', '–'] : ['–'], ['–', '–'], cch >= 0 ? [''] : [], hasAv ? ['–'] : []); chs.push(null); body.push(row); });
        const sum = f => r.det.reduce((a, z) => a + (z[f] !== '' && z[f] !== 'A' ? Number(z[f]) : 0), 0);
        const trow = ['Total', r.max].concat(ann ? [fmtN(sum('v1')), fmtN(sum('v2')), fmtN(r.got)] : [fmtN(r.got)], [r.pct == null ? '–' : r.pct, r.grade || '–'], cch >= 0 ? [''] : [], hasAv ? [avg.total != null ? fmtN(avg.total) : '–'] : []);
        body.push(trow); chs.push(r.ch);
        const tri = (d, x, y, up, col) => { d.setFillColor(...col); if (up) d.triangle(x, y, x + 2.2, y, x + 1.1, y - 2, 'F'); else d.triangle(x, y - 2, x + 2.2, y - 2, x + 1.1, y, 'F'); };
        y = PDFK.table(doc, { x: 14, y, cols, rows: body, fs: 9.2, pad: 1.35, bold: (x, i) => i === body.length - 1,
          shade: (x, i) => i < body.length - 1 && x[x.length - 1 - (cch >= 0 ? 1 : 0) - (hasAv ? 1 : 0)] === 'F' ? [253, 236, 234] : null,
          color: (x, i, j) => j === cav ? [135, 140, 138] : null,
          draw: (d, x, i, j, cx, cy, w, h, pad, lh) => { if (j !== cch) return false; const v = chs[i]; if (v == null) return true;
            const ty = cy + pad + lh * 0.8, col = v > 0 ? [29, 122, 70] : v < 0 ? [164, 85, 42] : [150, 150, 150];
            d.setTextColor(...col); d.setFontSize(8.2); const t = v ? String(Math.abs(v)) : '–', tw2 = d.getTextWidth(t); d.text(t, cx + w - pad, ty, { align: 'right' });
            if (v) tri(d, cx + w - pad - tw2 - 3, ty - 0.2, v > 0, col); d.setTextColor(0); d.setFontSize(9.2); return true; } }) + 4;
        if (gs.length) { y = PDFK.table(doc, { x: 14, y, cols: ann && t1d ? [{ h: 'Graded areas', w: (W - 28) * 0.7 }, { h: 'Term-1', w: (W - 28) * 0.15, align: 'right' }, { h: 'Term-2', w: (W - 28) * 0.15, align: 'right' }] : [{ h: 'Graded areas', w: (W - 28) * 0.8 }, { h: 'Grade', w: (W - 28) * 0.2, align: 'right' }],
            rows: gs.map(x => [x.s].concat(ann && t1d ? [MK.val(d, d.term1, s.adm_no, x.s) || '–'] : [], [MK.val(d, c.exam, s.adm_no, x.s) || '–'])), fs: 9, pad: 1.2 }) + 4; }
        // summary boxes
        const box = (l, v, x, w) => { doc.setDrawColor(150); doc.roundedRect(x, y, w, 15, 1.5, 1.5); doc.setFontSize(7.5); doc.setTextColor(100); doc.text(l, x + w / 2, y + 5, { align: 'center' }); doc.setTextColor(0); doc.setFont('helvetica', 'bold');
          let f = 12; doc.setFontSize(f); while (doc.getTextWidth(PDFK.t(String(v))) > w - 3 && f > 7) doc.setFontSize(f -= 0.5); doc.text(PDFK.t(String(v)), x + w / 2, y + 11.5, { align: 'center' }); doc.setFont('helvetica', 'normal'); };
        const items = [['Marks', `${fmtN(r.got)} / ${fmtN(r.max)}`], ['Percentage', r.pct == null ? '–' : r.pct + '%'], ['Grade', r.grade || '–']].concat(posOn ? [['Position', r.position ? MK.ord(r.position) : '–']] : [], [['Result', r.result || '–']]);
        const wts = items.map(([l]) => l === 'Result' ? 1.6 : 1), wsum = wts.reduce((a, b) => a + b, 0), unit = (W - 28 - (items.length - 1) * 3) / wsum;
        let bx = 14; items.forEach(([l, v], j) => { box(l, v, bx, unit * wts[j]); bx += unit * wts[j] + 3; }); y += 21;
        // strengths and needs
        const sn = MK.strengths(r);
        if (sn) { doc.setFillColor(244, 247, 245); doc.rect(14, y - 4.2, W - 28, 7, 'F'); doc.setFillColor(15, 74, 50); doc.rect(14, y - 4.2, 1.2, 7, 'F'); doc.setFontSize(8.8); doc.text(doc.splitTextToSize(PDFK.t(sn), W - 34)[0], 18, y); y += 8; }
        const pres = r.att_days ? `${r.att_present || 0} of ${r.att_days} days (${Math.round(Number(r.att_present || 0) * 100 / Number(r.att_days))}%)` : '–';
        doc.setFontSize(9); doc.setTextColor(100); doc.text('Attendance', 14, y); doc.setTextColor(0); doc.text(PDFK.t(pres), 40, y);
        doc.setTextColor(100); doc.text('Remarks', 14, y + 7); doc.setTextColor(0); doc.text(doc.splitTextToSize(PDFK.t(r.remark || '______________________________________________________________'), W - 54), 40, y + 7);
        // signatures
        const sy = 229; doc.setDrawColor(90); [['Class teacher', 14], ['Head of institution', 80], ['Parent / guardian', 146]].forEach(([l, x]) => { doc.line(x, sy, x + 50, sy); doc.setFontSize(8.5); doc.text(l, x + 25, sy + 4, { align: 'center' }); });
        doc.setFontSize(8); doc.text(`Date of issue: ${dmy(today())}`, 14, sy + 11);
        // explanation for parents in Urdu
        const uh = PDFK.urPara(doc, MKP.urdu(annual, t1d, hasAv), 17, 245, W - 34, 8.4, '#222');
        doc.setDrawColor(200); doc.roundedRect(14, 244, W - 28, Math.min(34, uh + 3), 1.5, 1.5);
        doc.setFontSize(6.6); doc.setTextColor(110);
        doc.text(doc.splitTextToSize(PDFK.t(`Grades: A+ 80% and above · A 70–79 · B 60–69 · C 50–59 · D 40–49 · E ${MK.rules().pass_pct}–39 · F below ${MK.rules().pass_pct}% (fail). Pass: ${MK.rules().pass_pct}% in every subject.${annual ? ' Annual marks per subject are the average of Term-1 and Term-2; absent in Term-2 is a fail.' : ''} Totals are rounded up to the next whole mark. Subjects and maximum marks: DCRD Scheme of Studies 2025.${hasAv ? ` Class average: all sections of Class ${c.class}; shown only where ${MK.AVG_MIN} or more students sat the subject.` : ''} Seal of the institution applied by hand.`), W - 28), 14, 281.5); doc.setTextColor(0);
      });
      await PDFK.save(doc, `Result cards ${c.class}${secPart(c.section)} ${MK.title(c)}${rows.length === 1 ? ' ' + rows[0].s.name : ''}`);
    } catch (e) { toast(e.message || String(e)); }
  },
  urdu(annual, t1, avg) {
    const p = MK.rules().pass_pct;
    return `نتیجے کی وضاحت: ہر مضمون میں کامیابی کے لیے کم از کم ${p} فیصد نمبر ضروری ہیں۔` +
      (annual ? ' سالانہ نتیجہ پہلی اور دوسری ٹرم کو برابر وزن (پچاس پچاس فیصد) دے کر بنایا جاتا ہے، یعنی ہر مضمون میں دونوں ٹرم کے نمبروں کا اوسط؛ دوسری ٹرم میں غیر حاضر طالب علم اس مضمون میں ناکام شمار ہوتا ہے۔' : '') +
      ' گریڈ کا پیمانہ نیچے درج ہے۔' + (annual ? ' مشروط ترقی (Promoted on trial): ایک یا دو مضامین میں ناکامی کے باوجود سربراہِ ادارہ کی صوابدید پر اگلی جماعت میں ترقی۔' : '') +
      (annual && t1 ? ' تیر کے نشان پہلی ٹرم کے مقابلے میں دوسری ٹرم میں فیصد کا اضافہ یا کمی ظاہر کرتے ہیں۔' : '') + (avg ? ' سرمئی خانے میں جماعت (تمام سیکشن) کی اوسط درج ہے۔' : '');
  },
  t1total(d, s, ms) { let g = 0; ms.forEach(x => { const v = MK.val(d, d.term1, s.adm_no, x.s); if (v !== '' && v !== 'A') g += Number(v); }); return fmtN(g); },
  /** marks in words: 33.5 → Thirty Three and a half */
  mw(v) { const n = Number(v); if (!isFinite(n)) return ''; const i = Math.floor(n), h = n - i >= 0.5; return (i ? PDFK.words(i).replace(/^Rupees /, '').replace(/ only$/, '') : 'Zero') + (h ? ' and a half' : ''); },
  async papers(c, d, subs, kind) {
    try {
      if (!subs.length) return toast('No subjects for this class');
      const st = MK.students(c, d).filter(s => s.status !== 'Left').sort((a, b) => Number(a.roll_no || 9999) - Number(b.roll_no || 9999) || a.name.localeCompare(b.name));
      if (!st.length) return toast('No students in this class');
      const doc = await PDFK.doc(false), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), D0 = D();
      const cls = 'Class ' + c.class + secPart(c.section) + (c.group ? ' (' + c.group + ')' : '');
      subs.forEach((x, k) => {
        if (k) doc.addPage();
        let y = MKP.head(doc, c, D0, 12, kind === 'att' ? 'EXAMINATION ATTENDANCE SHEET' : 'AWARD LIST');
        doc.setFontSize(9.5); doc.setFont('helvetica', 'bold'); doc.text(PDFK.t(`${cls}   ·   Subject: ${x.s}   ·   Maximum marks: ${x.max}`), 14, y); doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5); doc.text(kind === 'att' ? 'Date: __________  Time: ________' : 'Date of examination: __________', W - 14, y + 5, { align: 'right' }); y += 8;
        let cols, rows;
        if (kind === 'att') {
          cols = [{ h: 'Roll', w: 11 }, { h: 'Adm. No.', w: 17 }, { h: 'Student', w: 46 }, { h: "Father's name", w: 42 }, { h: 'Signature of student', w: 50 }, { h: 'P / A', w: 16 }];
          rows = st.map(s => [s.roll_no || '', REG.num(s.adm_no), s.name, s.father_name || '', '', '']);
        } else {
          cols = [{ h: 'Roll', w: 11 }, { h: 'Adm. No.', w: 17 }, { h: 'Student', w: 42 }, { h: "Father's name", w: 34 }, { h: 'Marks (figures)', w: 18, align: 'right' }, { h: 'Marks (in words)', w: 40 }, { h: 'Remarks', w: 20 }];
          rows = st.map(s => { const v = kind === 'filled' ? MK.val(d, c.exam, s.adm_no, x.s) : '';
            return [s.roll_no || '', REG.num(s.adm_no), s.name, s.father_name || '', v === 'A' ? 'Absent' : v, v && v !== 'A' ? MKP.mw(v) : '', v !== '' && v !== 'A' && Number(v) * 100 / x.max < MK.rules().pass_pct ? 'Fail' : '']; });
        }
        const tw = cols.reduce((a, q) => a + q.w, 0); cols.forEach(q => { q.w *= (W - 28) / tw; });
        y = PDFK.table(doc, { x: 14, y, cols, rows, fs: 8.6, pad: kind === 'att' ? 2.4 : 1.8, top: 14 }) + 6;
        if (y > H - 40) { doc.addPage(); y = 20; }
        doc.setFontSize(9);
        if (kind === 'filled') {
          const v = st.map(s => MK.val(d, c.exam, s.adm_no, x.s)), ap = v.filter(q => q !== '' && q !== 'A'), pass = ap.filter(q => Number(q) * 100 / x.max >= MK.rules().pass_pct).length;
          doc.text(PDFK.t(`Students ${st.length} · appeared ${ap.length} · absent ${v.filter(q => q === 'A').length} · not entered ${v.filter(q => q === '').length} · passed ${pass}${ap.length ? ' (' + Math.round(pass * 100 / ap.length) + '%)' : ''} · pass mark ${MK.rules().pass_pct}%`), 14, y); y += 7;
        } else if (kind === 'blank') { doc.text('Students ______   Appeared ______   Absent ______   Passed ______', 14, y); y += 7; }
        else { doc.text('Students ______   Present ______   Absent ______', 14, y); y += 7; }
        y = Math.max(y + 12, H - 30);
        const sg = kind === 'att' ? ['Invigilator (name and signature)', 'Head of institution'] : ['Examiner (name and signature)', 'Head of institution'];
        doc.setDrawColor(90); sg.forEach((l, j) => { const x0 = j ? W - 14 - 70 : 14; doc.line(x0, y, x0 + 70, y); doc.setFontSize(8.5); doc.text(l, x0 + 35, y + 4, { align: 'center' }); });
      });
      PDFK.footer(doc, `${kind === 'att' ? 'Examination attendance sheet' : kind === 'blank' ? 'Award list (blank)' : 'Award list: marks as entered in the School Data app'} · ${cls} · ${MK.title(c)} · printed ${dmy(today())}`);
      await PDFK.save(doc, `${kind === 'att' ? 'Attendance sheet' : 'Award list'} ${c.class}${secPart(c.section)} ${MK.title(c)}${subs.length === 1 ? ' ' + subs[0].s : ''}`);
    } catch (e) { toast(e.message || String(e)); }
  },
  async sheet(c, d, R) {
    try {
      const rows = R.filter(r => r.max); if (!rows.length) return toast('No marks entered yet');
      const doc = await PDFK.doc(true), W = doc.internal.pageSize.getWidth(), ms = MK.subjects(c, d).filter(x => x.kind === 'marks' && rows.some(r => MK.val(d, c.exam, r.s.adm_no, x.s) !== ''));
      const posOn = CLASSES.indexOf(c.class) >= CLASSES.indexOf(MK.rules().position_from);
      let y = MKP.head(doc, c, D(), 10, 'CLASS RESULT SHEET · Class ' + c.class + secPart(c.section) + (c.group ? ' (' + c.group + ')' : ''));
      const head = ['Roll', 'Adm. No.', 'Student'].concat(ms.map(x => x.s + ' /' + x.max), ['Total', '%', 'Grade', 'Result', 'Failed in'], posOn ? ['Pos.'] : []);
      const annual = /Term-2/.test(c.exam), avg = MK.avgs(c, d);
      // v4N.8.1: a failing mark carries *, the subjects failed are named, and a student with a subject not yet entered is "Incomplete" (no grade, no result)
      const gap = r => ms.filter(x => !r.det.some(q => q.x.s === x.s) && (!x.elective || typeof SCH === 'undefined' || SCH.takes(r.s.adm_no, x.s, SCH.ses(c.exam)))).length, none = MK.subjects(c, d).filter(x => x.kind === 'marks' && !x.elective && !ms.some(m => m.s === x.s)).map(x => x.s);
      rows.forEach(r => { r._gap = gap(r); });
      const short = n => n.length > 18 ? n.split(/[\s/&]+/).filter(Boolean).slice(0, 2).join(' ') : n;
      const body = rows.map(r => [r.s.roll_no || '', REG.num(r.s.adm_no), r.s.name].concat(ms.map(x => { const z = r.det.find(q => q.x.s === x.s); return !z ? '–' : z.v2 === 'A' ? 'A*' : (annual ? MK.fm(z.r.mark) : z.v2) + (z.r.pass ? '' : '*'); }), r._gap ? [fmtN(r.got) + '/' + fmtN(r.max), '', '–', 'Incomplete', ''] : [fmtN(r.got) + '/' + fmtN(r.max), r.pct, r.grade, r.result, r.failed.map(short).join(', ')], posOn ? [r._gap ? '' : r.position || ''] : []));
      if (Object.keys(avg.sub).length) body.push(['', '', 'Class average (all sections)'].concat(ms.map(x => avg.sub[x.s] != null ? fmtN(avg.sub[x.s]) : '–'), [avg.total != null ? fmtN(avg.total) : '–', '', '', '', ''], posOn ? [''] : []));
      const fixed = [9, 14, 42], rest = W - 20 - fixed.reduce((a, b) => a + b, 0), tail = [16, 10, 10, 20, 26].concat(posOn ? [9] : []), sw = Math.max(9, (rest - tail.reduce((a, b) => a + b, 0)) / Math.max(1, ms.length));
      const cols = head.map((h, j) => ({ h, w: j < 3 ? fixed[j] : j < 3 + ms.length ? sw : tail[j - 3 - ms.length], align: j >= 3 && h !== 'Result' && h !== 'Grade' && h !== 'Failed in' ? 'right' : 'left' }));
      const done = rows.filter(r => !r._gap), pass = done.filter(r => !r.fails).length, inc = rows.length - done.length;
      const yEnd = PDFK.table(doc, { x: 10, y, cols, rows: body, fs: ms.length > 9 ? 6.5 : 7.5, top: 10, bold: (x, i) => i === rows.length, shade: (x, i) => i === rows.length ? [240, 243, 241] : null });
      // what the sheet does not yet cover, under the table
      const notes = [`Pass mark ${MK.rules().pass_pct}% in every subject: a student below it in any subject fails (grade F) whatever the total. * = below the pass mark; A = absent.`]
        .concat(inc ? [`${inc} student${inc > 1 ? 's' : ''} "Incomplete": the marks of a subject are not yet entered for ${inc > 1 ? 'them' : 'this student'}.`] : [], none.length ? [`No marks entered yet, so not in the totals: ${none.join(', ')}.`] : []);
      doc.setFontSize(7.5); doc.setTextColor(60); let yy = (yEnd || y) + 5; notes.forEach(n => { const ls = doc.splitTextToSize(PDFK.t(n), W - 20); if (yy + ls.length * 3.4 > doc.internal.pageSize.getHeight() - 12) { doc.addPage(); yy = 14; } doc.text(ls, 10, yy); yy += ls.length * 3.4 + 1; }); doc.setTextColor(0);
      PDFK.footer(doc, `${annual ? 'Annual marks: (Term-1 + Term-2) / 2 · ' : ''}${done.length} students complete · passed ${pass}${done.length ? ' (' + Math.round(pass * 100 / done.length) + '%)' : ''}${inc ? ' · ' + inc + ' incomplete' : ''} · ${dmy(today())}`);
      await PDFK.save(doc, `Result sheet ${c.class}${secPart(c.section)} ${MK.title(c)}`);
    } catch (e) { toast(e.message || String(e)); }
  }
};
