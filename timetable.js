/* =====================================================================
   TIMETABLE (v4 part F)
   1. Subjects and teachers: for each class-section the subjects of the
      Scheme of Studies with their weekly periods; the head picks the
      teacher (staff, surplus staff attached here, Community Teachers),
      may plan fewer periods where teachers are short, and may combine
      classes taught together (multigrade).
   2. Weekly timetable: 8 periods (5 on Friday), drafted by the app from
      the assignments and adjusted by swapping two cells.
   3. Teachers: weekly load and each teacher's timetable.
   4. Results by teacher: the latest exam linked to who taught the class.
   ===================================================================== */

const TTD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], TTP = { Mon: 8, Tue: 8, Wed: 8, Thu: 8, Fri: 5, Sat: 8 }, TT_SLOTS = 45;
const TT = {
  get() { const d = D(); return (d && d.tt) || { sections: [], assignments: [], history: [], grid: [] }; },
  set(v, fromServer) { const d = D(); if (!d) return; if (!fromServer) v._edit = (v._edit || 0) + 1; d.tt = v; saveD(d); },
  /** a timetable save of this institution still waiting on the phone to be sent */
  pending() { return outbox().some(o => o.action === 'saveTimetable' && o.payload && o.payload.emis === S.emis); },
  /** v4M.1: the server's copy never replaces work on the phone that is unsaved, still to be sent, or changed while the copy was downloading */
  async load(force) {
    if (!navigator.onLine || !S.emis) return;
    const cur = TT.get(); if (cur._dirty || TT.pending()) return;
    if (!force && cur.at && Date.now() - cur.at < 10 * 60e3) return;
    const mark = cur._edit || 0, emis = S.emis;
    try {
      const j = await api('getTimetable', { emis }); if (!j.ok || S.emis !== emis) return;
      const now = TT.get(); if (now._dirty || TT.pending() || (now._edit || 0) !== mark) return;
      const sig = g => (g || []).map(x => [x.day, x.period, x.class, x.section || '', x.subject, x.teacher_id || ''].join('|')).sort().join(';');
      const other = now.grid && now.grid.length && now._sent && sig(now.grid) !== sig(j.grid) && j.saved && j.saved.on;   // the copy on this phone was saved, and someone has saved a different one since
      TT.set({ sections: j.sections, assignments: j.assignments, history: j.history, grid: j.grid, at: Date.now(), _edit: mark, _sent: 1,
        _note: other ? 'The timetable saved by ' + j.saved.by + ' on ' + dmy(j.saved.on.slice(0, 10)) + j.saved.on.slice(10) + ' is shown. It replaced the copy on this phone.' : (now._note || '') }, true);
    } catch (e) { }
  },
  /** teachers who can be given periods */
  teachers() {
    const d = D(); if (!d) return [];
    const emp = d.employees.filter(e => e.record_state !== 'Left' && !(e.attached_to && e.attached_to !== S.emis))
      .map(e => ({ id: e.cnic, name: e.name, title: e.own_designation || e.designation, kind: e.surplus ? 'Surplus' : 'Staff' }));
    // v4Q: every member of staff, contingent-paid staff included (DEO 19-12-2026); teaching staff first, then the others
    const ct = (d.community || []).filter(c => c.state !== 'Left').map(c => ({ id: 'CT:' + c.id, name: c.name, title: (c.kind || 'Community Teacher') === 'Community Teacher' ? 'Community Teacher' : (c.job || c.kind), kind: (c.kind || 'Community Teacher') === 'Contingent paid' ? 'Contingent' : 'Community' }));   // contingent paid staff are not given periods
    const teach = /teacher|specialist|instructor|headmaster|principal|qari|mualim|moalim|lecturer/i;
    return emp.filter(t => teach.test(t.title)).concat(ct.filter(t => t.kind === 'Community'), emp.filter(t => !teach.test(t.title)), ct.filter(t => t.kind === 'Contingent'));
  },
  isTeaching(t) { return /teacher|specialist|instructor|headmaster|principal|qari|mualim|moalim|lecturer/i.test(t.title) || t.kind === 'Community'; },
  tname(id) { const t = TT.teachers().find(x => x.id === id); return t ? t.name : ''; },
  /** class-sections: saved sections, then the register's, then the latest enrolment's */
  sections() {
    const g = {}; const add = (c, s) => { if (CLASSES.includes(c)) g[c + '|' + (s || '')] = g[c + '|' + (s || '')] || { class: c, section: s || '', group: '', electives: [] }; };
    TT.get().sections.forEach(s => { add(s.class, s.section); const el = typeof s.electives === 'string' ? JSON.parse(s.electives || '[]') : (s.electives || []);
      Object.assign(g[s.class + '|' + (s.section || '')], { group: s.group || '', mg: s.mg || '', electives: el.filter(x => typeof x === 'string'), esets: s.esets || (el.find(x => x && typeof x === 'object') || {}).set || {} }); });
    if (typeof REG !== 'undefined') REG.students().forEach(st => add(st.class, st.section || ''));
    const d = D(); if (d) { const lm = d.enrolment.map(r => r.month).sort().pop(); d.enrolment.filter(r => r.month === lm && Number(r.boys || 0) + Number(r.girls || 0) > 0).forEach(r => { if (!Object.keys(g).some(k => k.startsWith(r.class + '|'))) add(r.class, ''); }); }
    return Object.keys(g).sort((a, b) => CLASSES.indexOf(a.split('|')[0]) - CLASSES.indexOf(b.split('|')[0]) || a.localeCompare(b)).map(k => Object.assign({ key: k }, g[k]));
  },
  label(sec) { return sec.class + (sec.section ? '-' + sec.section : ''); },
  /* ---------- multigrade groups (v4M): one teacher takes several classes together where teachers are short ----------
     ECE–V in a group may each do their own subject in the same period; a group with Class VI or above is taught the same subject together. */
  mgMap() { const m = {}; TT.sections().forEach(s => { if (s.mg) m[s.key] = s.mg; }); const n = {}; Object.values(m).forEach(g => { n[g] = (n[g] || 0) + 1; }); Object.keys(m).forEach(k => { if (n[m[k]] < 2) delete m[k]; }); return m; },
  mgMembers(g) { const m = TT.mgMap(); return TT.sections().filter(s => m[s.key] === g); },
  mgSenior(g) { return TT.mgMembers(g).some(s => CLASSES.indexOf(s.class) > CLASSES.indexOf('V')); },
  /** teacher-periods a week the school needs: a group needs its fullest class once; other classes each their own */
  need() { const m = TT.mgMap(), gmax = {}; let n = 0;
    TT.sections().forEach(sec => { const t = Math.min(TT_SLOTS, TT.plannedTotal(TT.rows(sec))); if (m[sec.key]) gmax[m[sec.key]] = Math.max(gmax[m[sec.key]] || 0, t); else n += t; });
    return n + Object.values(gmax).reduce((a, b) => a + b, 0); },
  teachingStaff() { const teach = /teacher|specialist|instructor|headmaster|principal|qari|mualim|moalim|lecturer|community/i; return TT.teachers().filter(t => teach.test(t.title) || t.kind === 'Community'); },
  /** groups suggested for t teachers: classes in order, split into t runs of nearly equal size (ECE–V apart from VI and above) */
  suggestGroups(t) { const secs = TT.sections(); if (!t || t >= secs.length) return {};
    const out = {}, L = 'ABCDEFGH', parts = [secs.filter(s => CLASSES.indexOf(s.class) <= 5), secs.filter(s => CLASSES.indexOf(s.class) > 5)].filter(x => x.length);
    let left = t, gi = 0; parts.forEach((ps, pi) => { const share = pi === parts.length - 1 ? left : Math.max(1, Math.round(t * ps.length / secs.length)); left -= share;
      const per = Math.ceil(ps.length / Math.max(1, share)); for (let i = 0; i < ps.length; i += per) { const grp = ps.slice(i, i + per); if (grp.length > 1) grp.forEach(s => { out[s.key] = L[gi]; }); gi++; } });
    return out; },
  keyLabel(k) { const [c, s] = k.split('|'); return c + (s ? '-' + s : ''); },
  /** the subject rows of a section with planned periods and teachers (assignment if saved, scheme otherwise) */
  rows(sec) {
    const f = SCHEME.forClass(sec.class); if (f && f.groups.length > 1 && !sec.group) return [];   // IX–XII: subjects only once the section's group is chosen
    const sub = SCHEME.timetableSubjects(sec.class, sec.group, sec.electives);
    const as = TT.get().assignments.filter(a => a.class === sec.class && (a.section || '') === sec.section);
    const out = sub.map(s => { const a = as.find(x => x.subject === s.subject);
      return { subject: s.subject, scheme: s.periods, kind: s.kind, periods: a ? Number(a.periods) : s.periods, teacher_id: a ? a.teacher_id : '', combine: a ? a.combine || '' : '',
        set: s.pair !== undefined ? s.pair : s.kind === 'elective' ? TT.eset(sec, s.subject) : 0, side: s.side || '' }; });
    // electives taught at the same time to different students (e.g. boys Agriculture, girls Home Economics): one set of periods, several teachers (v4K)
    // v4M.2 Science + Humanities: each Science subject is paired with a Humanities one (Maths/Gen. Maths, Physics/Gen. Science, Chemistry/elective set 1, Biology or Computer/elective set 2)
    const live = x => x.periods || x.scheme;
    out.forEach(r => { r.par = r.set && live(r) && out.filter(x => x.set === r.set && live(x)).length > 1 ? r.set : 0; });
    // IX–X Science: Biology OR Computer Education & IT; when both are taught (periods given to both) they run side by side in the same periods (v4L)
    const alt = out.find(r => r.subject === 'Computer Education & IT' && sub.find(s => s.subject === r.subject && s.alt)), bio = alt && out.find(r => r.subject === sub.find(s => s.subject === alt.subject).alt);
    if (alt) { alt.alt = bio ? bio.subject : 'Biology';
      if (bio && alt.periods > 0 && bio.periods > 0) { alt.scheme = bio.scheme; if (sec.group === SCHEME.SH) bio.par = alt.par = bio.set; else bio.par = alt.par = 'BC'; } }
    as.filter(a => !out.some(o => o.subject === a.subject)).forEach(a => out.push({ subject: a.subject, scheme: 0, kind: 'extra', periods: Number(a.periods), teacher_id: a.teacher_id, combine: a.combine || '' }));
    return out;
  },
  /** period set of an offered elective: VI–VIII all electives share one set; IX–XII as many sets as each student takes (chosen by the school when more are offered) */
  eset(sec, subj) { const ne = SCHEME.electiveCount(sec.class, sec.group) || 1, list = sec.electives || [], i = list.indexOf(subj); if (i < 0) return 0;
    if (ne === 1) return 1; const m = sec.esets || {}; return Number(m[subj]) >= 1 && Number(m[subj]) <= ne ? Number(m[subj]) : (i % ne) + 1; },
  /** scheme periods of a section, each elective set counted once */
  schemeTotal(rows) { const seen = {}; return rows.reduce((a, r) => { if (r.par) { if (seen[r.par]) return a; seen[r.par] = 1; return a + Math.max(...rows.filter(x => x.par === r.par).map(x => x.scheme)); } return a + r.scheme; }, 0); },
  plannedTotal(rows) { const seen = {}; return rows.reduce((a, r) => { if (r.par) { if (seen[r.par]) return a; seen[r.par] = 1; return a + Math.max(...rows.filter(x => x.par === r.par).map(x => x.periods || 0)); } return a + (r.periods || 0); }, 0); },
  /* ---------- sections made before the register (v4K): "VI" saved without a section, the register has "VI-A" ---------- */
  regSections(cls) { return typeof REG === 'undefined' ? [] : [...new Set(REG.students().filter(st => st.class === cls).map(st => st.section || ''))]; },
  hasWork(v, cls, sec) { return v.assignments.some(a => a.class === cls && (a.section || '') === sec && (a.teacher_id || a.periods)) || v.grid.some(g => g.class === cls && (g.section || '') === sec); },
  /** move everything of class cls from section `from` to section `to` (renaming a section) */
  moveSection(cls, from, to) {
    const v = TT.get(), fk = cls + '|' + from, tk = cls + '|' + to;
    const has = a => v.assignments.some(x => x !== a && x.class === cls && (x.section || '') === to && x.subject === a.subject);
    v.assignments = v.assignments.filter(a => !(a.class === cls && (a.section || '') === from && has(a)));
    v.assignments.forEach(a => { if (a.class === cls && (a.section || '') === from) a.section = to; if (a.combine) a.combine = a.combine.split(',').map(x => x === fk ? tk : x).join(','); });
    const taken = new Set(v.grid.filter(g => g.class === cls && (g.section || '') === to).map(g => g.day + '|' + g.period));
    v.grid = v.grid.filter(g => !(g.class === cls && (g.section || '') === from && taken.has(g.day + '|' + g.period)));
    v.grid.forEach(g => { if (g.class === cls && (g.section || '') === from) g.section = to; if (g.combine) g.combine = g.combine.split(',').map(x => x === fk ? tk : x).join(','); });
    const sf = v.sections.find(x => x.class === cls && (x.section || '') === from), st = v.sections.find(x => x.class === cls && (x.section || '') === to);
    if (sf && !st) sf.section = to; else if (sf) { if (!st.group) st.group = sf.group; if (!(st.electives || []).length) st.electives = sf.electives; v.sections = v.sections.filter(x => x !== sf); }
    v._dirty = true; TT.set(v);
  },
  removeSection(cls, sec) { const v = TT.get();
    v.assignments = v.assignments.filter(a => !(a.class === cls && (a.section || '') === sec)); v.grid = v.grid.filter(g => !(g.class === cls && (g.section || '') === sec));
    v.sections = v.sections.filter(x => !(x.class === cls && (x.section || '') === sec)); v._dirty = true; TT.set(v); },
  /** automatic merge where it is certain: lessons saved without a section, and the register has exactly one section of that class with no lessons of its own */
  autoMerge() {
    const v = TT.get(), done = [];
    [...new Set(v.sections.filter(x => !(x.section || '')).map(x => x.class).concat(v.assignments.filter(a => !(a.section || '')).map(a => a.class)))].forEach(cls => {
      const rs = TT.regSections(cls).filter(x => x); if (rs.length !== 1 || TT.regSections(cls).includes('')) return;
      if (TT.hasWork(TT.get(), cls, rs[0])) return;
      TT.moveSection(cls, '', rs[0]); done.push(cls + '-' + rs[0]); });
    return done;
  },
  /** classes still holding lessons without a section while the register has several sections */
  orphans() { const v = TT.get(); return [...new Set(v.sections.filter(x => !(x.section || '')).map(x => x.class))].filter(cls => { const rs = TT.regSections(cls); return rs.filter(x => x).length > 1 && !rs.includes(''); }); },
  /** periods actually placed in the grid per section+subject */
  placed() { const c = {}; TT.get().grid.forEach(g => { const k = g.class + '|' + (g.section || '') + '|' + g.subject; c[k] = (c[k] || 0) + 1; }); return c; },
  compliance(sec, rows, placed) {
    const sch = TT.schemeTotal(rows); if (!sch) return null;
    const one = r => Math.min(r.scheme, placed ? (placed[sec.key + '|' + r.subject] || 0) : r.teacher_id ? r.periods : 0), seen = {};
    const got = rows.reduce((a, r) => { if (r.par) { if (seen[r.par]) return a; seen[r.par] = 1; return a + Math.min(...rows.filter(x => x.par === r.par).map(one)); } return a + one(r); }, 0);
    return Math.round(got * 100 / sch);
  },
  /** period clock times from the Scheme of Studies (assembly 30 min, attendance 10, periods 35, recess 30 after the 5th) */
  times(day) {
    const i = inst(), date = today(), t = ATTC.timings(date, i.level); const st = ATTC.mins(t.assembly) + 40, out = [];
    let m = st; for (let p = 1; p <= TTP[day]; p++) { if (p === 6) m += 30; out.push(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')); m += 35; }
    return out;
  },
  short(s) { return ({ 'Islamiat / Religious Education': 'Islamiat', 'Nazra Quran & Tajweed / Ethics': 'Nazra', 'Nazra Quran / Ethics': 'Nazra', 'Understanding the Holy Quran / Ethics': 'Quran',
    'Foundational skills & character building': 'Found. skills', 'Library / additional reading': 'Library', 'Physical training': 'PT', 'Personal growth & responsible citizenship': 'Citizenship',
    'Co-curricular activities': 'Co-curr.', 'Good citizenship & character building': 'Citizenship', 'General Knowledge': 'G.K.', 'Computer Education & IT': 'Computer', 'Computer Education': 'Computer',
    'General Mathematics': 'Gen. Maths', 'General Science': 'Gen. Science', 'Mathematics': 'Maths', 'Pakistan Studies': 'Pak. St.', 'Social Studies': 'Soc. St.', 'ECE activities (class teacher)': 'ECE' })[s] || s; },
  initials(n) { return String(n || '').split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 3); },
  /** draft a grid from the assignments: each lesson spread over the week, core subjects early, activities late; no teacher in two places */
  draft() {
    const secs = TT.sections(), grid = {}, busy = {}, units = {}, mg = TT.mgMap();
    secs.forEach(sec => TT.rows(sec).forEach(r => { if (!r.periods) return;
      if (r.par) { const k = 'P:' + sec.key + ':' + r.par; const u = units[k] = units[k] || { secs: [sec.key], subject: r.subject, teacher: '', periods: 0, kind: 'elective', combine: '', members: [] };
        u.members.push({ subject: r.subject, teacher: r.teacher_id, combine: r.combine || '', secs: [sec.key] }); u.periods = Math.max(u.periods, r.periods); return; }
      const g = mg[sec.key], senior = g && TT.mgSenior(g);
      const k = r.combine ? 'C:' + r.combine + ':' + r.subject : senior ? 'G:' + g + ':' + r.subject : sec.key + '|' + r.subject;   // a senior multigrade group learns each subject together
      const u = units[k] = units[k] || { secs: [], subject: r.subject, teacher: r.teacher_id, periods: 0, kind: r.kind, combine: r.combine || (senior ? 'MG:' + g : ''), mg: g || '' };
      u.secs.push(sec.key); u.periods = Math.max(u.periods, r.periods); if (!u.teacher) u.teacher = r.teacher_id; }));
    Object.values(units).forEach(u => { if (u.combine && /^MG:/.test(u.combine)) u.combine = u.secs.length > 1 ? u.secs.slice().sort().join(',') : ''; });
    // v4M.2: a paired subject taught to several sections together (e.g. Physics of IX-A and IX-B) joins those sections' sets into one unit,
    // so the partner subjects of every section involved fall in the same period
    const pk = () => Object.keys(units).filter(k => /^P:/.test(k));
    const linked = (a, b) => a.members.some(m => m.combine && b.members.some(n => n.combine === m.combine && n.subject === m.subject));
    for (let again = true; again;) { again = false;
      const ks = pk(); outer: for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) { const A = units[ks[i]], B = units[ks[j]];
        if (!linked(A, B)) continue; B.secs.forEach(x => { if (!A.secs.includes(x)) A.secs.push(x); }); A.members.push(...B.members); A.periods = Math.max(A.periods, B.periods); delete units[ks[j]]; again = true; break outer; } }
    pk().forEach(k => { const A = units[k]; A.members.slice().forEach(m => { if (!m.combine) return; const ck = 'C:' + m.combine + ':' + m.subject, C = units[ck]; if (!C) return;   // the same subject in a section without groups
      C.secs.forEach(x => { if (!A.secs.includes(x)) A.secs.push(x); }); A.members.push({ subject: C.subject, teacher: C.teacher, combine: m.combine, secs: C.secs.slice() }); A.periods = Math.max(A.periods, C.periods); delete units[ck]; }); });
    pk().forEach(k => { const A = units[k], one = {};   // one member per combined lesson
      A.members.forEach(m => { const key = m.combine ? m.combine + '|' + m.subject : m.secs[0] + '|' + m.subject; const o = one[key];
        if (!o) one[key] = Object.assign({}, m, { secs: m.secs.slice() }); else { m.secs.forEach(x => { if (!o.secs.includes(x)) o.secs.push(x); }); if (!o.teacher) o.teacher = m.teacher; } });
      A.members = Object.values(one);
      const seen = {}; A.members.forEach(m => { if (!m.teacher) return; if (seen[m.teacher] && seen[m.teacher] !== m) A.conflict = TT.tname(m.teacher) + ' teaches ' + seen[m.teacher].subject + ' (' + seen[m.teacher].secs.map(TT.keyLabel).join('+') + ') and ' + m.subject + ' (' + m.secs.map(TT.keyLabel).join('+') + ') at the same time: tick "With" to combine them, or give one to another teacher'; seen[m.teacher] = m; }); });
    const tl = u => u.members ? [...new Set(u.members.map(m => m.teacher).filter(Boolean))] : u.teacher ? [u.teacher] : [];
    const load = {}; Object.values(units).forEach(u => tl(u).forEach(t => { load[t] = (load[t] || 0) + u.periods; }));
    const top = u => Math.max(0, ...tl(u).map(t => load[t] || 0));
    const list = Object.values(units).sort((a, b) => top(b) - top(a) || b.periods - a.periods || b.secs.length - a.secs.length);
    // a teacher already teaching in this slot may take another class of the same multigrade group (ECE–V), never one outside it
    const gk = u => u.mg && !TT.mgSenior(u.mg) ? 'MG:' + u.mg : 'U';
    const free = (u, d, p) => u.secs.every(s => !grid[d + '|' + p + '|' + s]) && tl(u).every(t => { const b = busy[d + '|' + p + '|' + t]; return !b || (b === gk(u) && b !== 'U'); });
    const put = (u, d, p) => { u.secs.forEach(s => { const [c, sc] = s.split('|');
        grid[d + '|' + p + '|' + s] = u.members ? u.members.filter(m => !m.secs || m.secs.includes(s)).map(m => ({ day: d, period: p, class: c, section: sc, subject: m.subject, teacher_id: m.teacher || '', combine: m.secs && m.secs.length > 1 ? m.combine : '' }))
          : { day: d, period: p, class: c, section: sc, subject: u.subject, teacher_id: u.teacher || '', combine: u.secs.length > 1 ? u.combine : '' }; });
      tl(u).forEach(t => { busy[d + '|' + p + '|' + t] = gk(u); }); };
    const unplaced = [];
    list.forEach(u => {
      if (u.conflict) { unplaced.push({ unit: u, left: u.periods, reason: u.conflict }); return; }
      let need = u.periods; const perDay = {};   // spread over the week; a class-teacher subject such as ECE activities (40 periods) may fill whole days as a last step (v4M)
      for (const cap of [1, 2, 3, 8]) {
        if (!need) break;
        let progress = true;
        while (need && progress) {
          progress = false;
          const days = TTD.slice().sort((a, b) => (perDay[a] || 0) - (perDay[b] || 0) || TTD.indexOf(a) - TTD.indexOf(b));
          for (const d of days) {
            if (!need) break; if ((perDay[d] || 0) >= cap) continue;
            const ps = Array.from({ length: TTP[d] }, (_, i) => i + 1); if (u.kind === 'grade') ps.reverse();
            const p = ps.find(p => free(u, d, p)); if (!p) continue;
            put(u, d, p); perDay[d] = (perDay[d] || 0) + 1; need--; progress = true;
          }
        }
      }
      if (need) unplaced.push({ unit: u, left: need });
    });
    return { grid: [].concat(...Object.values(grid)), unplaced };
  },
  /** clash check: teacher in two places in one slot (combined lessons excepted) */
  clashes(grid) {
    const at = {}, bad = new Set(), mg = TT.mgMap();
    grid.forEach(g => { if (!g.teacher_id) return; const k = g.day + '|' + g.period + '|' + g.teacher_id; (at[k] = at[k] || []).push(g); });
    Object.keys(at).forEach(k => { const cs = at[k]; if (cs.length < 2) return; const keys = cs.map(g => g.class + '|' + (g.section || ''));
      if (new Set(keys).size === 1) return;                                                            // electives of one section
      if (cs.every(g => g.combine && g.combine === cs[0].combine)) return;                              // classes combined for this lesson
      const grp = mg[keys[0]]; if (grp && keys.every(x => mg[x] === grp) && !(TT.mgSenior(grp) && new Set(cs.map(g => g.subject)).size > 1)) return;   // one multigrade group
      bad.add(k); });
    return bad;
  },
  /** v4M.2: in a Science + Humanities section the two subjects of a pair are taught in the same period; a slot holding one without the other leaves one group without a lesson */
  pairBreaks(grid) {
    const out = [];
    TT.sections().filter(sec => sec.group === SCHEME.SH).forEach(sec => {
      const rows = TT.rows(sec).filter(r => r.par && r.periods), by = {};
      grid.filter(g => g.class === sec.class && (g.section || '') === sec.section).forEach(g => { const k = g.day + '|' + g.period; (by[k] = by[k] || new Set()).add(g.subject); });
      Object.keys(by).forEach(k => { const have = by[k]; [...new Set(rows.map(r => r.par))].forEach(pr => { const mem = rows.filter(r => r.par === pr);
        if (mem.some(r => have.has(r.subject)) && mem.some(r => !have.has(r.subject))) { const [d, p] = k.split('|');
          out.push({ sec: sec.key, day: d, period: Number(p), text: TT.label(sec) + ' ' + d + ' period ' + p + ': ' + mem.filter(r => have.has(r.subject)).map(r => r.subject).join(', ') + ' without ' + mem.filter(r => !have.has(r.subject)).map(r => r.subject).join(', ') }); } }); });
    });
    return out;
  },
  save(label) {
    const v = TT.get(); const secs = TT.sections();
    const assignments = []; secs.forEach(sec => TT.rows(sec).forEach(r => { if (r.periods || r.teacher_id) assignments.push({ class: sec.class, section: sec.section, subject: r.subject, teacher_id: r.teacher_id, teacher_name: TT.tname(r.teacher_id), periods: r.periods, combine: r.combine }); }));
    const pl = TT.placed(), cs = secs.map(sec => TT.compliance(sec, TT.rows(sec), v.grid.length ? pl : null)).filter(x => x != null);
    queue('saveTimetable', { emis: S.emis, date: today(), compliance: cs.length ? Math.round(cs.reduce((a, b) => a + b, 0) / cs.length) : null, sections: secs.map(s => ({ class: s.class, section: s.section, group: s.group, mg: s.mg || '', electives: (s.electives || []).concat(Object.keys(s.esets || {}).length ? [{ set: s.esets }] : []) })), assignments, grid: v.grid }, label || 'Timetable');
    v._dirty = false; v._err = ''; v._note = ''; v._sent = 1; TT.set(v);
  }
};

/* ---------- hub ---------- */
V.timetable = arg => `<div class="card noprint"><div class="db-sh rhead"><h3>Timetable</h3><span class="rbtn"><button class="btn alt" id="ttpr">Print</button></span></div>
  <div class="seg" id="ttt">${[['assign', 'Subjects and teachers'], ['grid', 'Weekly timetable'], ['teachers', 'Teachers'], ['results', 'Results by teacher']].map(([k, l]) => `<button data-t="${k}" class="${(arg && arg.tab || 'assign') === k ? 'on' : ''}">${l}</button>`).join('')}</div>
  <p class="muted" id="ttnote"></p></div><div id="ttb"></div>`;
BIND.timetable = arg => {
  let tab = (arg && arg.tab) || LS.get('tt_tab', 'assign'), secKey = LS.get('tt_sec_' + S.emis, '');
  { const m = TT.autoMerge(); if (m.length) { TT.save('Timetable: sections joined with the register'); toast('Timetable joined with the register sections: ' + m.join(', ')); } }
  const draw = () => {
    document.querySelectorAll('#ttt button').forEach(b => b.classList.toggle('on', b.dataset.t === tab));
    const secs = TT.sections();
    if (!secs.length) { $('#ttb').innerHTML = `<div class="card"><p class="muted">No classes yet. Enter enrolment or register the students first, or add a class here.</p>${addSecForm()}</div>`; bindAdd(); return; }
    if (!secs.some(s => s.key === secKey)) secKey = secs[0].key;
    const gone = TT.get().assignments.filter(a => a.teacher_id && !TT.teachers().some(t => t.id === a.teacher_id));
    const tv = TT.get();
    $('#ttnote').innerHTML = (tv._err ? `<span class="msg b" style="display:block"><b>Not saved: the server did not accept the timetable.</b> ${esc(tv._err)} Correct it and press Save timetable again.</span>` : '')
      + (tv._note && !tv._dirty ? `<span class="msg w" style="display:block">${esc(tv._note)}</span>` : '')
      + (TT.pending() ? '<b>Saved on the phone; still to be sent.</b> Keep the app open until the top shows ✓ Up to date. ' : '')
      + (tv._dirty && !tv._err ? '<b>Changes not saved yet.</b> ' : '') + (gone.length ? `<span class="db-no">${gone.length} lesson${gone.length > 1 ? 's' : ''} of teachers who have left: to be reassigned.</span>` : '');
    ({ assign: drawAssign, grid: drawGrid, teachers: drawTeachers, results: drawResults })[tab](secs);
    // lessons saved without a section while the register has several sections: ask once where they belong
    const orf = TT.orphans(); if (orf.length && (tab === 'assign' || tab === 'grid')) $('#ttb').insertAdjacentHTML('afterbegin', orf.map(cls => `<div class="card"><div class="msg w">Lessons of Class ${esc(cls)} were saved without a section, but the register has sections ${esc(TT.regSections(cls).join(', '))}. Where do they belong?</div>
      <div class="tbar">${TT.regSections(cls).map(sc => `<button class="btn alt" data-mv="${esc(cls)}|${esc(sc)}">Move to ${esc(cls)}-${esc(sc)}</button>`).join('')}<button class="btn warn" data-rm="${esc(cls)}">Remove them</button></div></div>`).join(''));
    document.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const [c, sc] = b.dataset.mv.split('|'); if (TT.hasWork(TT.get(), c, sc) && !confirm(c + '-' + sc + ' already has lessons. Lessons already there are kept; the others are moved. Continue?')) return;
      TT.moveSection(c, '', sc); TT.save('Timetable: section corrected'); toast('Moved to ' + c + '-' + sc); draw(); });
    document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { if (!confirm('Remove the lessons of Class ' + b.dataset.rm + ' saved without a section?')) return; TT.removeSection(b.dataset.rm, ''); TT.save('Timetable: section removed'); draw(); });
  };
  const chips = secs => `<div class="seg" id="tts">${secs.map(s => `<button data-k="${esc(s.key)}" class="${s.key === secKey ? 'on' : ''}">${esc(TT.label(s))}</button>`).join('')}<button data-k="+">+ Section</button></div>
    <p class="muted"><a href="#" id="tsren">Rename this section</a> · <a href="#" id="tsdel">Remove this section</a></p>`;
  const bindChips = () => { document.querySelectorAll('#tts button').forEach(b => b.onclick = () => { if (b.dataset.k === '+') { $('#addsec').hidden = false; return; } secKey = b.dataset.k; LS.set('tt_sec_' + S.emis, secKey); draw(); });
    const [c, sc] = secKey.split('|');
    if ($('#tsren')) $('#tsren').onclick = e => { e.preventDefault(); const to = (prompt('New section name for Class ' + c + ' (e.g. A; leave empty for no section):', sc) || '').trim().toUpperCase();
      if (to === sc || to.length > 3) return; if (TT.hasWork(TT.get(), c, to) && !confirm(c + (to ? '-' + to : '') + ' already has lessons. Keep those and move the rest?')) return;
      TT.moveSection(c, sc, to); secKey = c + '|' + to; LS.set('tt_sec_' + S.emis, secKey); TT.save('Timetable: section renamed'); toast('Renamed'); draw(); };
    if ($('#tsdel')) $('#tsdel').onclick = e => { e.preventDefault(); if (TT.regSections(c).includes(sc)) return toast('The register has students in ' + c + (sc ? '-' + sc : '') + '. A section with students cannot be removed.');
      if (!confirm('Remove ' + c + (sc ? '-' + sc : '') + ' and its lessons from the timetable?')) return; TT.removeSection(c, sc); secKey = ''; TT.save('Timetable: section removed'); toast('Removed'); draw(); }; };
  const addSecForm = () => `<div id="addsec" ${TT.sections().length ? 'hidden' : ''}><div class="row"><div><label>Class</label><select id="asc">${opts(CLASSES, '', '—')}</select></div><div><label>Section (optional)</label><input id="ass" maxlength="3" placeholder="A"></div><div><label>&nbsp;</label><button class="btn alt" id="asb">Add</button></div></div></div>`;
  const bindAdd = () => { const b = $('#asb'); if (b) b.onclick = () => { const c = $('#asc').value, sc = $('#ass').value.trim().toUpperCase(); if (!c) return toast('Choose the class');
    const v = TT.get(); if (!v.sections.some(s => s.class === c && (s.section || '') === sc)) v.sections.push({ class: c, section: sc, group: '', electives: [] }); v._dirty = true; TT.set(v); secKey = c + '|' + sc; draw(); }; };

  /* ---- 1. subjects and teachers ---- */
  const drawAssign = secs => {
    const sec = secs.find(s => s.key === secKey), teachers = TT.teachers();
    const f = SCHEME.forClass(sec.class), needGroup = !!(f && f.groups.length > 1 && !sec.group);   // IX–XII: no silent default; the section must choose its group
    const rows = TT.rows(sec), ne = SCHEME.electiveCount(sec.class, sec.group || (f && f.groups[0]));
    const g = f && !needGroup ? f.get(sec.group || f.groups[0]) : null;
    const planned = TT.plannedTotal(rows), sch = TT.schemeTotal(rows), comp = TT.compliance(sec, rows);
    const others = secs.filter(s => s.key !== sec.key);
    $('#ttb').innerHTML = `<div class="card">${chips(secs)}${addSecForm()}
      ${f && f.groups.length > 1 ? `<div class="row"><div><label>Subject group *</label><select id="tgrp">${opts(f.ttGroups || f.groups, sec.group, '— choose the subject group —')}</select></div></div>` : ''}
      ${sec.group === SCHEME.SH ? `<p class="msg n">Science and Humanities students in one section: Urdu, English, Islamiat or Pakistan Studies and Quran are taught to the whole class; each Science subject runs in the same periods as a Humanities one (Mathematics with General Mathematics, Physics with General Science, Chemistry with elective set 1, Biology or Computer with elective set 2). To teach the Science students of two sections together, tick "With" on the Science subject.</p>` : ''}
      ${needGroup ? `<p class="warn">Choose the subject group of Class ${esc(TT.label(sec))} first (${esc(f.groups.join(', '))}); its subjects follow the Scheme of Studies for that group.</p>` : ''}
      ${ne && g && g.electives.length ? `<label>Elective subjects offered in this section <small class="muted">(each student takes ${ne}; several can be offered side by side, e.g. boys Agriculture, girls Home Economics)</small></label><div class="chips" id="tel">${g.electives.map(e => `<button type="button" class="${sec.electives.includes(e) ? 'on' : ''}" data-v="${esc(e)}">${esc(SCHEME.label(e))}</button>`).join('')}</div>
        ${ne > 1 && sec.electives.length > ne ? `<div class="row">${sec.electives.map(e => `<div><label>${esc(e)}: period set</label><select class="tes" data-e="${esc(e)}">${opts(Array.from({ length: ne }, (_, k) => [String(k + 1), 'Set ' + (k + 1)]), String(TT.eset(sec, e)))}</select></div>`).join('')}</div><p class="muted">Electives in the same set are taught at the same time to different students.</p>` : ''}` : ''}
      <p class="muted">Scheme of Studies: <b>${sch}</b> periods a week · planned <b>${planned}</b> of ${TT_SLOTS} slots${comp != null ? ` · teachers assigned for <b>${comp}%</b> of the scheme` : ''}${planned > TT_SLOTS ? ' · <span class="db-no">more periods than the week has</span>' : ''}</p></div>
      ${mgCard(secs)}
      <div class="card"><div class="ttrows">${rows.map((r, k) => { const gone = r.teacher_id && !teachers.some(t => t.id === r.teacher_id);
        const head = r.kind === 'extra' && !(rows[k - 1] && rows[k - 1].kind === 'extra') ? `<div class="msg w" style="margin-top:12px"><b>Not part of ${esc(sec.group || 'this section')}.</b> These were given before the group was changed. Remove them, unless they are really taught here. <button type="button" class="btn alt" id="txall">Remove all</button></div>` : '';
        return `${head}<div class="ttr${r.periods < r.scheme ? ' short' : ''}" data-k="${k}"><div class="ttsub"><b>${esc(SCHEME.label(r.subject))}</b>${r.kind === 'extra' ? ` <button type="button" class="btn alt txr" data-s="${esc(r.subject)}">Remove</button>` : ''}<span>${r.side ? esc(r.side) + ' · ' : ''}scheme ${r.scheme || '–'}${r.kind === 'grade' ? ' · graded' : ''}${r.par ? ' · same periods as ' + esc(rows.filter(x => x.par === r.par && x !== r).map(x => x.subject).join(', ')) : r.alt ? ' · alternative to ' + esc(r.alt) + ': if both are taught, give it the same periods' : ''}</span></div>
          <input class="ttper" type="number" min="0" max="45" inputmode="numeric" value="${r.periods}" title="Periods a week">
          <select class="ttt">${opts(teachers.map(t => [t.id, t.name + ' · ' + t.title + (t.kind === 'Community' ? ' (community)' : t.kind === 'Contingent' ? ' (contingent paid)' : t.kind === 'Surplus' ? ' (surplus)' : '') + (TT.isTeaching(t) ? '' : ' · non-teaching')]), r.teacher_id, gone ? '— left: reassign —' : '— not assigned —')}</select>
          <div class="ttc" role="group" aria-label="Taught together with"><span class="muted">With</span>${others.map(o => `<button type="button" class="tcc${(r.combine || '').split(',').includes(o.key) ? ' on' : ''}" data-o="${esc(o.key)}" aria-pressed="${(r.combine || '').split(',').includes(o.key)}">${esc(TT.label(o))}</button>`).join('')}</div></div>`; }).join('')}</div>
      <div class="decide"><button class="btn" id="tsv">Save subjects and teachers</button></div></div>`;
    bindChips(); bindAdd(); bindMg();
    const v = TT.get();
    const setSec = (patch) => { let s = v.sections.find(x => x.class === sec.class && (x.section || '') === sec.section); if (!s) { s = { class: sec.class, section: sec.section, group: '', electives: [] }; v.sections.push(s); }
      Object.assign(s, patch); v._dirty = true; TT.set(v); draw(); };
    // v4M.2: subjects not in the new group are listed and removed with one confirmation; electives the new group also offers are kept
    const dropSubjects = subs => { const gone = new Set(subs);
      v.assignments.filter(a => a.class === sec.class && (a.section || '') === sec.section && gone.has(a.subject) && a.combine).forEach(a => {
        const rest = a.combine.split(',').filter(x => x !== sec.key), code = rest.length > 1 ? rest.join(',') : '';
        v.assignments.filter(x => x !== a && x.combine === a.combine && x.subject === a.subject).forEach(x => { x.combine = code; });
        v.grid.filter(g => g.combine === a.combine && g.subject === a.subject && g.class + '|' + (g.section || '') !== sec.key).forEach(g => { g.combine = code; }); });
      v.assignments = v.assignments.filter(a => !(a.class === sec.class && (a.section || '') === sec.section && gone.has(a.subject)));
      v.grid = v.grid.filter(g => !(g.class === sec.class && (g.section || '') === sec.section && gone.has(g.subject))); };
    if ($('#tgrp')) $('#tgrp').onchange = e => { const ng = e.target.value, G = ng ? f.get(ng) : null, keepE = G ? [...new Set((sec.electives || []).concat(v.assignments.filter(a => a.class === sec.class && (a.section || '') === sec.section).map(a => a.subject)))].filter(x => (G.electives || []).includes(x)) : [];
      const keep = new Set(ng ? SCHEME.timetableSubjects(sec.class, ng, keepE).map(x => x.subject) : []);
      const drop = v.assignments.filter(a => a.class === sec.class && (a.section || '') === sec.section && !keep.has(a.subject) && (a.teacher_id || Number(a.periods)));
      if (drop.length && !confirm('Changing ' + TT.label(sec) + ' to ' + (ng || 'no group') + ' removes the subjects that are not part of it:\n' + drop.map(a => '• ' + a.subject + (a.teacher_id ? ' (' + TT.tname(a.teacher_id) + ')' : '')).join('\n') + '\n\nContinue?')) { e.target.value = sec.group || ''; return; }
      dropSubjects(drop.map(a => a.subject)); setSec({ group: ng, electives: keepE }); };
    document.querySelectorAll('.txr').forEach(b => b.onclick = () => { if (!confirm('Remove ' + b.dataset.s + ' from ' + TT.label(sec) + '?')) return; dropSubjects([b.dataset.s]); v._dirty = true; TT.set(v); draw(); });
    if ($('#txall')) $('#txall').onclick = () => { const xs = rows.filter(r => r.kind === 'extra').map(r => r.subject); if (!confirm('Remove ' + xs.join(', ') + ' from ' + TT.label(sec) + '?')) return; dropSubjects(xs); v._dirty = true; TT.set(v); draw(); };
    if ($('#tel')) $('#tel').querySelectorAll('button').forEach(b => b.onclick = () => { const cur = sec.electives.slice(); const i = cur.indexOf(b.dataset.v);
      if (i >= 0) cur.splice(i, 1); else { if (cur.length >= ne * 4) return toast('Up to ' + ne * 4 + ' electives can be offered'); cur.push(b.dataset.v); } setSec({ electives: cur }); });
    document.querySelectorAll('.tes').forEach(x => x.onchange = () => { const m = Object.assign({}, sec.esets || {}); m[x.dataset.e] = Number(x.value); setSec({ esets: m }); });
    // edits go to the assignment list at once (saved with the button)
    const upd = (r, patch) => {
      const a = v.assignments.find(x => x.class === sec.class && (x.section || '') === sec.section && x.subject === r.subject);
      const base = a || { class: sec.class, section: sec.section, subject: r.subject, teacher_id: r.teacher_id, periods: r.periods, combine: r.combine };
      Object.assign(base, patch); if (!a) v.assignments.push(base); v._dirty = true; TT.set(v); return base;
    };
    document.querySelectorAll('.ttr').forEach(el => { const r = rows[Number(el.dataset.k)];
      el.querySelector('.ttper').onchange = e => { upd(r, { periods: Math.max(0, Math.min(45, Number(e.target.value) || 0)) }); draw(); };
      el.querySelector('.ttt').onchange = e => { const a = upd(r, { teacher_id: e.target.value, teacher_name: TT.tname(e.target.value) });
        if (a.combine) v.assignments.filter(x => x.combine === a.combine && x.subject === a.subject).forEach(x => { x.teacher_id = a.teacher_id; x.teacher_name = a.teacher_name; }); TT.set(v); draw(); };
      el.querySelectorAll('.tcc').forEach(bt => bt.onclick = () => { bt.classList.toggle('on'); const chosen = [...el.querySelectorAll('.tcc.on')].map(o => o.dataset.o);   // v4M: any number of classes
        // leaving a combination: clear it everywhere for this subject
        if (r.combine) v.assignments.filter(x => x.combine === r.combine && x.subject === r.subject).forEach(x => { x.combine = ''; });
        if (chosen.length) { const code = [sec.key].concat(chosen).sort().join(',');
          upd(r, { combine: code });
          chosen.forEach(other => { const [oc, os] = other.split('|');
            let b = v.assignments.find(x => x.class === oc && (x.section || '') === os && x.subject === r.subject);
            if (!b) { b = { class: oc, section: os, subject: r.subject, periods: r.periods, teacher_id: '', combine: '' }; v.assignments.push(b); }
            if (b.combine && b.combine !== code) v.assignments.filter(x => x.combine === b.combine && x.subject === r.subject).forEach(x => { x.combine = ''; });
            b.combine = code; if (r.teacher_id) { b.teacher_id = r.teacher_id; b.teacher_name = TT.tname(r.teacher_id); } b.periods = Math.max(Number(b.periods || 0), r.periods); }); }
        else upd(r, { combine: '' });
        v._dirty = true; TT.set(v); draw(); });
    });
    $('#tsv').onclick = () => { TT.save('Timetable: subjects and teachers'); toast('Saved'); draw(); };
  };

  /* ---- multigrade groups (v4M) ---- */
  const mgCard = secs => {
    const ts = TT.teachingStaff(), need = TT.need(), have = ts.length * TT_SLOTS, m = TT.mgMap(), groups = [...new Set(Object.values(m))].sort(), short = need > have;
    const open = short || groups.length;
    return `<div class="card"><details ${open ? 'open' : ''}><summary><b>Multigrade groups</b> <span class="muted">· one teacher takes several classes together</span></summary>
      <p class="${short ? 'warn' : 'muted'}">${secs.length} class${secs.length > 1 ? 'es' : ''} need <b>${need}</b> teacher-periods a week${groups.length ? ' with the groups below' : ''}; ${ts.length} teacher${ts.length === 1 ? '' : 's'} give <b>${have}</b>.${short ? ' Teachers are short: put classes taught together into groups.' : ''}</p>
      ${short && ts.length && !groups.length ? `<button type="button" class="btn alt" id="mgsug">Suggest ${ts.length} group${ts.length > 1 ? 's' : ''}</button>` : ''}
      <div class="row">${secs.map(s => `<div><label>${esc(TT.label(s))}</label><select class="mgsel" data-k="${esc(s.key)}">${opts([['', 'Alone']].concat('ABCDEF'.split('').map(x => [x, 'Group ' + x])), s.mg || '')}</select></div>`).join('')}</div>
      ${groups.map(g => { const mem = TT.mgMembers(g), sen = TT.mgSenior(g), cur = (() => { const ids = new Set(); mem.forEach(sec => TT.rows(sec).forEach(r => { if (r.teacher_id) ids.add(r.teacher_id); })); return ids.size === 1 ? [...ids][0] : ''; })();
        return `<div class="msg n"><b>Group ${g}: ${esc(mem.map(TT.label).join(' + '))}</b> · ${sen ? 'Class VI or above: the classes are taught each subject together.' : 'each class may do its own subject in the same period.'}
          <label>Teacher of group ${g} (fills every subject of these classes)</label><select class="mgt" data-g="${g}">${opts(ts.map(t => [t.id, t.name + ' · ' + t.title]), cur, '— choose —')}</select></div>`; }).join('')}
      <p class="muted">Each class still gets the periods of the Scheme of Studies. Groups are shown to officers as teacher shortage.</p></details></div>`;
  };
  const bindMg = () => {
    const v = TT.get();
    const setMg = map => { TT.sections().forEach(sec => { let s = v.sections.find(x => x.class === sec.class && (x.section || '') === sec.section);
      if (!s) { s = { class: sec.class, section: sec.section, group: sec.group || '', electives: sec.electives || [] }; v.sections.push(s); } s.mg = map[sec.key] || ''; }); v._dirty = true; TT.set(v); draw(); };
    document.querySelectorAll('.mgsel').forEach(x => x.onchange = () => { const map = {}; TT.sections().forEach(s => { map[s.key] = s.mg || ''; }); map[x.dataset.k] = x.value; setMg(map); });
    if ($('#mgsug')) $('#mgsug').onclick = () => setMg(TT.suggestGroups(TT.teachingStaff().length));
    document.querySelectorAll('.mgt').forEach(x => x.onchange = () => { const t = x.value; if (!t) return;
      TT.mgMembers(x.dataset.g).forEach(sec => TT.rows(sec).forEach(r => { if (!r.periods && !r.scheme) return;
        let a = v.assignments.find(y => y.class === sec.class && (y.section || '') === sec.section && y.subject === r.subject);
        if (!a) { a = { class: sec.class, section: sec.section, subject: r.subject, periods: r.periods, combine: r.combine || '' }; v.assignments.push(a); }
        a.teacher_id = t; a.teacher_name = TT.tname(t); }));
      v._dirty = true; TT.set(v); toast('Teacher set for every subject of group ' + x.dataset.g); draw(); });
  };

  /* ---- 2. weekly grid ---- */
  let pick = null;
  const drawGrid = secs => {
    const sec = secs.find(s => s.key === secKey), v = TT.get(), cell = {}, cellAll = {}; v.grid.filter(g => g.class === sec.class && (g.section || '') === sec.section).forEach(g => { const k = g.day + '|' + g.period; if (!cell[k]) cell[k] = g; (cellAll[k] = cellAll[k] || []).push(g); });
    const bad = TT.clashes(v.grid), brk = new Set(TT.pairBreaks(v.grid).filter(x => x.sec === sec.key).map(x => x.day + '|' + x.period)), rows = TT.rows(sec), placed = TT.placed(), comp = TT.compliance(sec, rows, placed), times = TT.times('Mon'), mgx = TT.mgMap();
    const left = rows.filter(r => r.periods > (placed[sec.key + '|' + r.subject] || 0)).map(r => `${esc(TT.short(r.subject))} ${r.periods - (placed[sec.key + '|' + r.subject] || 0)}`);   // each elective of a set is shown, as each must be placed
    $('#ttb').innerHTML = `<div class="card">${chips(secs)}${addSecForm()}
      <p class="muted">${v.grid.length ? `Placed <b>${Object.keys(cell).length}</b> of ${TT_SLOTS} periods${comp != null ? ` · Scheme of Studies followed <b>${comp}%</b>` : ''}${left.length ? ` · still to place: ${left.join(', ')}` : ''}` : 'No timetable yet. Draft one from the subjects and teachers, then adjust.'}<br>Tap a period, then another to swap them. Tap the same period twice to change or clear it.</p>
      ${brk.size ? `<p class="warn">Red ${brk.size === 1 ? 'period has' : 'periods have'} a Science subject without its Humanities partner (or the other way round). Both groups must have a lesson in every period.</p>` : ''}
      <div class="tbar"><button class="btn alt" id="tdr">${v.grid.length ? 'Draft again from assignments' : 'Draft timetable'}</button><button class="btn" id="tgs">Save timetable</button></div></div>
      <div class="card"><div class="rwrap"><table class="ttg"><thead><tr><th></th>${TTD.map(d => `<th>${d}</th>`).join('')}</tr></thead><tbody>
      ${[1, 2, 3, 4, 5, 6, 7, 8].map(p => `${p === 6 ? `<tr class="rec"><td colspan="7">Recess</td></tr>` : ''}<tr><th>${p}<small>${times[p - 1] || ''}</small></th>${TTD.map(d => { if (p > TTP[d]) return '<td class="na"></td>';
        const g = cell[d + '|' + p], all = cellAll[d + '|' + p] || [], cl = all.some(x => x.teacher_id && bad.has(d + '|' + p + '|' + x.teacher_id)) || brk.has(d + '|' + p), on = pick === d + '|' + p;
        return `<td class="tc${g ? '' : ' empty'}${cl ? ' clash' : ''}${on ? ' pick' : ''}${g && g.combine ? ' comb' : ''}" data-s="${d}|${p}">${g ? `<b>${esc(all.map(x => TT.short(x.subject)).join(' / '))}</b><small>${esc(all.map(x => TT.initials(TT.tname(x.teacher_id)) || '—').join(' / '))}${g.combine ? ' · ' + esc(g.combine.split(',').filter(x => x !== sec.key).map(TT.keyLabel).join('+')) : mgx[sec.key] ? ' · group ' + esc(mgx[sec.key]) : ''}</small>` : ''}</td>`; }).join('')}</tr>`).join('')}
      </tbody></table></div><div id="tced"></div></div>`;
    bindChips(); bindAdd();
    $('#tdr').onclick = () => { if (v.grid.length && !confirm('Replace the whole timetable with a new draft?')) return; const r = TT.draft(); v.grid = r.grid; v._dirty = true; TT.set(v);
      const why = [...new Set(r.unplaced.filter(u => u.reason).map(u => u.reason))];
      toast(r.unplaced.length ? `Drafted. ${r.unplaced.reduce((a, u) => a + u.left, 0)} periods could not be placed (${why.length ? why.join('; ') : 'teacher or slot shortage'}).` : 'Drafted. Check and adjust, then save.'); draw(); };
    $('#tgs').onclick = () => { if (TT.clashes(v.grid).size) return toast('Some teachers are in two classes at once (shown in red). Fix them first.');
      const pb = TT.pairBreaks(v.grid); if (pb.length) return toast('Science and Humanities subjects must be in the same period: ' + pb.slice(0, 3).map(x => x.text).join('; ') + (pb.length > 3 ? ' and ' + (pb.length - 3) + ' more' : '') + '.');
      TT.save('Timetable'); toast('Saved'); draw(); };
    document.querySelectorAll('.ttg td.tc').forEach(td => td.onclick = () => {
      const s = td.dataset.s;
      if (!pick) { pick = s; draw(); return; }
      if (pick === s) { pick = null; editCell(sec, s); return; }
      swap(sec, pick, s); pick = null; draw();
    });
  };
  const sectionsOf = g => g && g.combine ? g.combine.split(',') : null;
  const swap = (sec, a, b) => {
    const v = TT.get(); const [da, pa] = a.split('|'), [db, pb] = b.split('|');
    const findAll = (k, d, p) => v.grid.filter(g => g.class + '|' + (g.section || '') === k && g.day === d && String(g.period) === String(p));
    const find = (k, d, p) => findAll(k, d, p)[0];
    const ga = find(sec.key, da, pa), gb = find(sec.key, db, pb);
    const keys = new Set([sec.key].concat(sectionsOf(ga) || [], sectionsOf(gb) || []));     // combined lessons move in every class of the combination
    const moves = [];
    keys.forEach(k => { findAll(k, da, pa).forEach(x => moves.push([x, db, pb])); findAll(k, db, pb).forEach(y => moves.push([y, da, pa])); });   // parallel electives move together
    const before = JSON.stringify(v.grid);
    moves.forEach(([g, d, p]) => { g.day = d; g.period = Number(p); });
    if (TT.clashes(v.grid).size > TT.clashes(JSON.parse(before)).size) { v.grid = JSON.parse(before); TT.set(v); return toast('That move puts a teacher in two classes at once.'); }
    v._dirty = true; TT.set(v);
  };
  const editCell = (sec, s) => {
    const [d, p] = s.split('|'), v = TT.get(), rows = TT.rows(sec).filter(r => r.periods), cur = v.grid.find(g => g.class === sec.class && (g.section || '') === sec.section && g.day === d && String(g.period) === p);
    $('#tced').innerHTML = `<div class="tced"><b>${d}, period ${p}</b><select id="tcs">${opts(rows.map(r => [r.subject, r.subject + (r.teacher_id ? ' · ' + TT.tname(r.teacher_id) : '')]), cur ? cur.subject : '', '— free period —')}</select><button class="btn" id="tcok">Set</button></div>`;
    $('#tcok').onclick = () => { const subj = $('#tcs').value; v.grid = v.grid.filter(g => !(g.class === sec.class && (g.section || '') === sec.section && g.day === d && String(g.period) === p));
      if (subj) { const r = rows.find(x => x.subject === subj), set = r.par ? rows.filter(x => x.par === r.par) : [r];   // an elective of a set brings the others of its set
        set.forEach(x => v.grid.push({ day: d, period: Number(p), class: sec.class, section: sec.section, subject: x.subject, teacher_id: x.teacher_id || '', combine: '' })); }
      v._dirty = true; TT.set(v); draw(); };
  };

  /* ---- 3. teachers ---- */
  const drawTeachers = () => {
    const v = TT.get(), ts = TT.teachers(), times = TT.times('Mon');
    const load = {}, placedN = {};
    const mgl = TT.mgMap(), gl = {};
    TT.sections().forEach(sec => TT.rows(sec).forEach(r => { if (!r.teacher_id) return;
      if (mgl[sec.key] && !r.combine) { const gk = r.teacher_id + '|' + mgl[sec.key]; (gl[gk] = gl[gk] || {})[sec.key] = ((gl[gk] || {})[sec.key] || 0) + r.periods; return; }   // a multigrade group: the fullest class counts once
      const k = r.combine ? r.teacher_id + '|' + r.combine + '|' + r.subject : r.teacher_id + '|' + sec.key + '|' + r.subject; (load[r.teacher_id] = load[r.teacher_id] || {})[k] = r.periods; }));
    Object.keys(gl).forEach(gk => { const t = gk.split('|')[0]; (load[t] = load[t] || {})['MG|' + gk] = Math.max(...Object.values(gl[gk])); });
    const seen = {}; v.grid.forEach(g => { if (!g.teacher_id) return; const k = g.day + '|' + g.period + '|' + g.teacher_id; if (seen[k]) return; seen[k] = 1; placedN[g.teacher_id] = (placedN[g.teacher_id] || 0) + 1; });
    const sel = LS.get('tt_t_' + S.emis, ts[0] ? ts[0].id : '');
    const mine = v.grid.filter(g => g.teacher_id === sel), at = {}; mine.forEach(g => { const k = g.day + '|' + g.period; at[k] = at[k] ? at[k] + '+' + TT.label(g) : TT.label(g) + ' ' + TT.short(g.subject); });
    $('#ttb').innerHTML = `<div class="card"><table class="ptab"><tr><th>Teacher</th><th class="num">Periods assigned</th><th class="num">In timetable</th></tr>
      ${ts.map(t => { const a = Object.values(load[t.id] || {}).reduce((x, y) => x + y, 0); return `<tr class="tap${t.id === sel ? ' tot' : ''}" data-t="${esc(t.id)}"><td>${esc(t.name)}<small class="muted"> · ${esc(t.title)}</small></td><td class="num">${a}</td><td class="num">${placedN[t.id] || 0}</td></tr>`; }).join('')}</table></div>
      ${sel ? `<div class="card"><h3>${esc(TT.tname(sel))}</h3><div class="rwrap"><table class="ttg"><thead><tr><th></th>${TTD.map(d => `<th>${d}</th>`).join('')}</tr></thead><tbody>
        ${[1, 2, 3, 4, 5, 6, 7, 8].map(p => `<tr><th>${p}<small>${times[p - 1] || ''}</small></th>${TTD.map(d => p > TTP[d] ? '<td class="na"></td>' : `<td class="tc${at[d + '|' + p] ? '' : ' empty'}">${at[d + '|' + p] ? `<b>${esc(at[d + '|' + p])}</b>` : ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>` : ''}`;
    document.querySelectorAll('tr[data-t]').forEach(tr => tr.onclick = () => { LS.set('tt_t_' + S.emis, tr.dataset.t); draw(); });
  };

  /* ---- 4. results by teacher ---- */
  const examMonth = x => { let m = String(x).match(/(\d{4})-(\d{2})$/); if (m) return m[1] + '-' + m[2]; m = String(x).match(/^(\d{4})-\d{2} Term-(\d)/); if (m) return m[2] === '1' ? m[1] + '-09' : (Number(m[1]) + 1) + '-02'; return '0000-00'; };
  const drawResults = () => {
    const d = D(), res = (d.results || []).filter(r => r.subject !== 'OVERALL'); const v = TT.get(), all = v.assignments.concat(v.history || []);
    if (!res.length) { $('#ttb').innerHTML = '<div class="card"><p class="muted">No results entered yet.</p></div>'; return; }
    const exams = [...new Set(res.map(r => r.exam))].sort((a, b) => examMonth(a) < examMonth(b) ? 1 : -1);
    const ex = LS.get('tt_ex_' + S.emis, exams[0]); const e = exams.includes(ex) ? ex : exams[0], when = examMonth(e) + '-28';
    const by = {};
    res.filter(r => r.exam === e).forEach(r => {
      const who = all.filter(a => a.class === r.class && a.subject === r.subject && a.teacher_id && (a.from_date || '0000') <= when && (!a.to_date || a.to_date >= when));
      const names = [...new Set(who.map(a => a.teacher_name || TT.tname(a.teacher_id)))]; const key = names.join(', ') || 'Not assigned';
      (by[key] = by[key] || []).push(r);
    });
    $('#ttb').innerHTML = `<div class="card"><label>Exam</label><select id="tre">${opts(exams, e)}</select><p class="muted">Each subject's result is linked to the teacher who taught that class when the exam was held.</p></div>
      ${Object.keys(by).sort().map(t => { const list = by[t], app = list.reduce((a, r) => a + Number(r.appeared || 0), 0), pass = list.reduce((a, r) => a + Number(r.passed || 0), 0);
        return `<div class="card"><div class="db-sh rhead"><h3>${esc(t)}</h3><span class="pill ${app && pass / app < .5 ? 'bad' : 'ok'}">${app ? Math.round(pass * 100 / app) : '–'}% passed</span></div>
          <table class="ptab"><tr><th>Class</th><th>Subject</th><th class="num">Appeared</th><th class="num">Passed</th><th class="num">A+ / A</th><th class="num">F</th></tr>
          ${list.map(r => `<tr><td>${esc(r.class)}${r.group ? ' ' + esc(r.group) : ''}</td><td>${esc(r.subject)}</td><td class="num">${r.appeared}</td><td class="num">${r.passed}</td><td class="num">${Number(r.aplus || 0) + Number(r.a || 0)}</td><td class="num">${r.f}</td></tr>`).join('')}</table></div>`; }).join('')}`;
    $('#tre').onchange = ev => { LS.set('tt_ex_' + S.emis, ev.target.value); draw(); };
  };

  document.querySelectorAll('#ttt button').forEach(b => b.onclick = () => { tab = b.dataset.t; LS.set('tt_tab', tab); pick = null; draw(); });
  $('#ttpr').onclick = () => go('ttprint', { kind: tab === 'teachers' ? 'teachers' : 'classes' });
  draw();
  TT.load(false).then(() => { if (S.view === 'timetable') draw(); });
  if (typeof REG !== 'undefined') REG.refresh(false).then(() => { if (S.view === 'timetable') draw(); });
};

/* ---------- printing: every class, or every teacher, one block each ---------- */
V.ttprint = arg => {
  const v = TT.get(), i = inst(), times = TT.times('Mon');
  const table = (title, at) => `<section class="ttpage"><h3>${esc(i.name)} · ${esc(title)}</h3><table class="ttg"><thead><tr><th></th>${TTD.map(d => `<th>${d}</th>`).join('')}</tr></thead><tbody>
    ${[1, 2, 3, 4, 5, 6, 7, 8].map(p => `${p === 6 ? `<tr class="rec"><td colspan="7">Recess</td></tr>` : ''}<tr><th>${p}<small>${times[p - 1]}</small></th>${TTD.map(d => p > TTP[d] ? '<td class="na"></td>' : `<td class="tc">${at(d, p) || ''}</td>`).join('')}</tr>`).join('')}</tbody></table></section>`;
  const blocks = arg.kind === 'teachers'
    ? TT.teachers().filter(t => v.grid.some(g => g.teacher_id === t.id)).map(t => table(t.name + ' (' + t.title + ')', (d, p) => [...new Set(v.grid.filter(g => g.teacher_id === t.id && g.day === d && Number(g.period) === p).map(g => TT.label(g) + ' ' + TT.short(g.subject)))].join(' + ')))
    : TT.sections().map(sec => table('Class ' + TT.label(sec), (d, p) => { const gs = v.grid.filter(x => x.class === sec.class && (x.section || '') === sec.section && x.day === d && Number(x.period) === p); return gs.length ? `<b>${esc(gs.map(g => TT.short(g.subject)).join(' / '))}</b><small>${esc(gs.map(g => TT.tname(g.teacher_id)).join(' / '))}</small>` : ''; }));
  return `<div class="card noprint"><button class="btn" onclick="window.print()">Print</button> <span class="muted">${arg.kind === 'teachers' ? 'Each teacher\'s timetable' : 'Each class timetable'}, A4 landscape</span></div><div class="ttprint">${blocks.join('') || '<p class="muted">No timetable yet.</p>'}</div>`;
};
BIND.ttprint = () => { };
