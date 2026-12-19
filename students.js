/* =====================================================================
   STUDENT REGISTER (v4 part D)
   The school's admission register in the app: every enrolled child,
   admission by form or bulk upload, leaving, transfer-in by SLC number,
   enrolment return derived from the register, printable admission form.
   Children's records are seen only by the school and its officers.
   ===================================================================== */

const LEFT_REASONS = ['Passed out', 'Transferred to another school', 'Migrated', 'Dropped out', 'Expelled', 'Death', 'Other'];
const DROPOUT_REASONS = ['Distance', 'Poverty', 'Child work', 'Marriage', 'Illness', 'Parents unwilling', 'Not known', 'Other'];
const PREV_TYPES = ['Fresh admission (never schooled)', 'From another school', 'Re-admission'];
const RELIGIONS = ['Islam', 'Christianity', 'Hinduism', 'Other'];
const TONGUES = ['Hindko', 'Kashmiri', 'Pahari', 'Gojri', 'Punjabi', 'Pashto', 'Urdu', 'Other'];
const DISABILITIES = ['None', 'Visual', 'Hearing', 'Speech', 'Physical', 'Intellectual', 'Multiple', 'Other'];
const BFORM_STATUS = ['Not issued yet', 'Applied', 'Not known'], FCNIC_STATUS = ['Father deceased', 'Not available', 'Not known'];
const DOCS = ['B-Form copy', "Father's CNIC copy", 'School leaving certificate', 'Previous result card', 'Photographs'];
const IMPORT_COLS = [['adm_no', 'Admission No.*'], ['adm_date', 'Date of admission* (YYYY-MM-DD)'], ['name', 'Student name*'], ['name_ur', 'Name in Urdu'], ['father_name', "Father's name*"], ['father_name_ur', "Father's name in Urdu"],
  ['gender', 'Gender* (Male/Female)'], ['dob', 'Date of birth* (YYYY-MM-DD)'], ['class', 'Class* (ECE, I … XII or 1 … 12)'], ['section', 'Section'], ['roll_no', 'Roll No.'], ['bform', 'B-Form No.'], ['bform_status', 'If no B-Form: Not issued yet / Applied / Not known'], ['father_cnic', "Father's CNIC"], ['father_cnic_status', 'If no CNIC: Father deceased / Not available / Not known'], ['mobile', 'Mobile'],
  ['religion', 'Religion'], ['address', 'Address'], ['uc', 'Union council'], ['orphan', 'Orphan (Yes/No)'], ['disability', 'Disability'], ['prev_school', 'Previous school (if any)'], ['refugee', '1989 refugee (Yes/No)'], ['refugee_card', 'Refugee card No.'], ['adm_reg', 'Register (Primary / Middle / High / Higher Secondary; blank = by class)']];

/* ---------- local register cache (per institution, inside D()) ---------- */
const REG = {
  get() { const d = D(); return d && d.register ? d.register : null; },
  set(r) { const d = D(); if (!d) return; d.register = r; saveD(d); },
  async refresh(force) {
    if (!navigator.onLine || !S.emis) return;
    const cur = REG.get(); if (!force && cur && Date.now() - (cur.at || 0) < 10 * 60e3) return;
    const tk = 'reg:' + S.emis; if (!force && cur && Date.now() - ((S.tryAt || {})[tk] || 0) < 120e3) return;   // v4N.8b: no answer last time: wait 2 min
    return once(tk, async () => { (S.tryAt = S.tryAt || {})[tk] = Date.now();
      try { const j = await api('getRegister', { emis: S.emis, left: 1 }, cur ? 45000 : 60000, force || !cur ? { now: 1 } : null); if (j.ok) { j.at = Date.now(); REG.set(j); } } catch (e) { } });   // v4N.1: the first download may take up to a minute; v4N.8b: a refresh waits 45 s like the others (was 20 s)
  },
  students() { const r = REG.get(); return (r && r.students) || []; },
  /* separate admission registers (v4M): stored key "M-968"; the school sees and prints the bare number with the register named */
  RN: { P: 'Primary', M: 'Middle', H: 'High', HS: 'Higher Secondary' }, RF: { P: 'ECE', M: 'VI', H: 'IX', HS: 'XI' },
  allowed() { const i = inst() || {}; return ((S.boot && S.boot.meta.regsByLevel) || {})[i.level] || { Primary: ['P'], Middle: ['P', 'M'], High: ['P', 'M', 'H'], 'Higher Secondary': ['P', 'M', 'H', 'HS'] }[i.level] || ['P']; },
  regs() { const i = inst() || {}, ok = REG.allowed(), k = ['P', 'M', 'H', 'HS'].filter(c => ok.includes(c) && String(i.registers || '').split(',').includes(c)); return k.length > 1 ? k : []; },
  regOf(cls) { const kept = REG.regs(); if (!kept.length || !cls) return ''; let r = kept[0]; kept.forEach(c => { if (CLASSES.indexOf(REG.RF[c]) <= CLASSES.indexOf(cls)) r = c; }); return r; },
  split(k) { const m = /^(P|M|H|HS)-(.+)$/.exec(String(k || '')); return m ? { reg: m[1], num: m[2] } : { reg: '', num: String(k || '') }; },
  num(k) { return REG.split(k).num; },
  key(num, reg) { return reg ? reg + '-' + num : num; },
  show(k) { const a = REG.split(k); return a.num + (a.reg ? ' (' + REG.RN[a.reg] + ')' : ''); },
  long(k) { const a = REG.split(k); return a.num + (a.reg ? ', ' + REG.RN[a.reg] + ' section register' : ''); },
  nextAdm(reg) { const n = REG.students().concat((REG.get() || {}).left || []).filter(s => REG.split(s.adm_no).reg === (reg || '') && !/^(DEL|X-)/.test(s.adm_no)).map(s => parseInt(REG.num(s.adm_no).replace(/\D.*$/, ''), 10)).filter(x => isFinite(x)); return n.length ? String(Math.max.apply(null, n) + 1) : ''; },
  /** apply a local change at once so the list is right before the sync */
  put(s) { const r = REG.get() || { students: [], left: [], exists: true }; const i = r.students.findIndex(x => x.adm_no === s.adm_no); if (i >= 0) r.students[i] = Object.assign(r.students[i], s); else r.students.push(s); r.exists = true; REG.set(r); },
  remove(adm_no, upd) { const r = REG.get(); if (!r) return; const i = r.students.findIndex(x => x.adm_no === adm_no); if (i >= 0) { const s = Object.assign(r.students[i], upd, { status: 'Left' }); r.students.splice(i, 1); (r.left = r.left || []).push(s); REG.set(r); } },
  /** a school may correct the admission number or remove a wrong entry until 31-01-2027 (first registration period), then within 30 days of entering it; officers at any time */
  FIX_UNTIL: '2027-01-31',
  isNewRec(s) { if (role() !== 'SCHOOL' || s._pending || today() <= REG.FIX_UNTIL || (s.fix_until && s.fix_until >= today())) return true;   // fix_until: correction allowed by the officer (v4N.5)
    const d = String(s.created_on || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) && (new Date(today()) - new Date(d)) / 864e5 <= 30; },
  /** counts for the enrolment return, same rule as the server */
  counts(month) {
    const out = {}; const all = REG.students().concat(((REG.get() || {}).left || []));
    all.forEach(s => {
      if (s.left_reason === 'Entered by mistake') return; if (s.status === 'Left' && s.left_date < month + '-01') return; if (s.adm_date > month + '-31') return;
      const o = out[s.class] = out[s.class] || { class: s.class, boys: 0, girls: 0, new_admissions: 0, refugees: 0, refugee_adm: 0 };
      o[s.gender === 'Female' ? 'girls' : 'boys']++; if ((s.adm_date || '').slice(0, 7) === month) o.new_admissions++;
      if (s.refugee === 'Yes') { o.refugees++; if ((s.adm_date || '').slice(0, 7) === month) o.refugee_adm++; }
    });
    return CLASSES.filter(c => out[c]).map(c => out[c]);
  }
};

/* ---------- list ---------- */
V.students = () => {
  const d = D(); if (!d) return noData();
  const r = REG.get();
  // v4M.9: actions at the top (Admit, Print register, More); the list comes after
  return `<div class="card"><div class="db-sh rhead"><h3>Students</h3></div>
    <div class="actrow noprint"><button class="btn" onclick="go('student',{mode:'new'})">+ Admit</button>${r && r.exists ? `<button class="btn alt" onclick="go('sreg')">Print register</button>` : ''}<button class="btn alt" id="smore" aria-expanded="${S.smoreOpen ? 'true' : 'false'}" aria-controls="smorel">More ▾</button></div>
    <div class="list moremenu noprint" id="smorel" ${S.smoreOpen ? '' : 'hidden'}>
      <div class="it tap" onclick="go('slc')"><div class="grow"><b>Receive a student from another school</b><div class="sub">By the leaving certificate number</div></div><span class="chev">›</span></div>
      <div class="it tap" onclick="go('simport')"><div class="grow"><b>Upload students from an Excel sheet</b><div class="sub">For first-time registration of the whole roll</div></div><span class="chev">›</span></div>
      <div class="it tap" onclick="go('sleft')"><div class="grow"><b>Students who left</b><div class="sub">${((r || {}).left || []).length} in the last 10 years · leaving certificates</div></div><span class="chev">›</span></div>
      <div class="it tap" onclick="go('sregs')"><div class="grow"><b>Admission registers kept</b><div class="sub">${REG.regs().length ? REG.regs().map(c => REG.RN[c]).join(', ') + ': separate number series' : 'One register for all classes'}</div></div><span class="chev">›</span></div>
      <div class="it tap" onclick="go('sreg')"><div class="grow"><b>Print admission register (PDF)</b><div class="sub">To match with the paper register: by admission number, with missing numbers listed</div></div><span class="chev">›</span></div>
      <div class="it tap" onclick="go('scards')"><div class="grow"><b>Print student identity cards</b><div class="sub">With photos taken on this device (not saved anywhere) and a QR code to check the card</div></div><span class="chev">›</span></div>
      <div class="it tap" onclick="go('sprint',{blank:1})"><div class="grow"><b>Print blank admission form</b><div class="sub">For parents to fill by hand</div></div><span class="chev">›</span></div>
    </div>
    ${!r || !r.exists ? `<p class="muted">The register is empty. Register every child now on the roll, with the admission numbers from the school's admission register — by uploading a filled sheet (fastest) or one by one.</p>
      <button class="btn alt" onclick="go('simport')">Upload from Excel sheet</button>` : `<p class="muted" id="scount"></p>`}
    <input id="sq" placeholder="Search by name, father's name, admission or roll No."><div class="seg" id="scls"></div></div>
    <div class="list" id="sl"></div>`;
};
BIND.students = () => {
  let cls = LS.get('s_cls_' + S.emis, null);   // v4M.9: opens on the last class chosen, else the first class ("All" stays a chip)
  const mb = $('#smore'); if (mb) mb.onclick = () => { S.smoreOpen = !S.smoreOpen; $('#smorel').hidden = !S.smoreOpen; mb.setAttribute('aria-expanded', S.smoreOpen ? 'true' : 'false'); };
  const draw = () => {
    const all = REG.students(); const q = ($('#sq').value || '').trim().toLowerCase();
    const classes = CLASSES.filter(c => all.some(s => s.class === c));
    if (cls === null || (cls && !classes.includes(cls))) cls = classes[0] || '';
    $('#scls').innerHTML = `<button class="${cls === '' ? 'on' : ''}" data-c="">All ${all.length}</button>` + classes.map(c => `<button class="${cls === c ? 'on' : ''}" data-c="${c}">${c} <small>${all.filter(s => s.class === c).length}</small></button>`).join('');
    $('#scls').querySelectorAll('button').forEach(b => b.onclick = () => { cls = b.dataset.c; LS.set('s_cls_' + S.emis, cls); draw(); });
    const list = all.filter(s => (!cls || q || s.class === cls) && (!q || (s.name + ' ' + s.father_name + ' ' + REG.num(s.adm_no) + ' ' + (s.roll_no || '')).toLowerCase().includes(q)));
    if ($('#scount')) $('#scount').innerHTML = `${all.length} enrolled · ${all.filter(s => s.gender !== 'Female').length} boys · ${all.filter(s => s.gender === 'Female').length} girls · ${all.filter(s => s.bform).length} with B-Form · <a href="#" onclick="go('missing');return false">${all.filter(s => STU.missing(s).length).length} with details missing</a>`;
    $('#sl').innerHTML = list.slice(0, 400).map(s => `<div class="it tap" onclick="go('student',{mode:'edit',adm_no:'${esc(s.adm_no)}'})"><div class="grow"><b>${esc(s.name)}</b> <span class="muted">${rel(s.gender)} ${esc(s.father_name)}</span>
      <div class="sub">Adm. ${esc(REG.show(s.adm_no))} · Class ${esc(s.class)}${secPart(s.section, 1)}${s.roll_no ? ' · Roll ' + esc(s.roll_no) : ''}${s.name_ur ? ' · <span class="ur2">' + esc(s.name_ur) + '</span>' : ''}</div></div>
      ${s._pending ? '<span class="badge w">Sending</span>' : ''}<span class="chev">›</span></div>`).join('') || (all.length ? '<p class="muted">No match.</p>' : '');
  };
  $('#sq').oninput = draw; draw();
  REG.refresh(false).then(() => { if (S.view === 'students') draw(); });
};

/* ---------- admission / edit form ---------- */
V.student = arg => {
  const d = D(); if (!d) return noData();
  const isNew = arg.mode === 'new';
  const s = isNew ? Object.assign({ adm_no: '', adm_date: today(), gender: '', religion: 'Islam', nationality: 'Pakistani', prev_type: PREV_TYPES[0], orphan: 'No', disability: 'None', class: '' }, arg.prefill || {})
    : (REG.students().find(x => x.adm_no === arg.adm_no) || ((REG.get() || {}).left || []).find(x => x.adm_no === arg.adm_no));
  if (!s) return '<div class="card"><p class="muted">Student not found in the register on this phone.</p></div>';
  const left = s.status === 'Left';
  const lv = inst().level, classes = classesFor(lv);
  const f = (n, l, extra = '') => `<label>${l}</label><input name="${n}" value="${esc(s[n] || '')}" ${extra}>`;
  const sel = (n, l, o, blank) => `<label>${l}</label><select name="${n}">${opts(o, s[n] || '', blank)}</select>`;
  return `<form id="sf" class="card" autocomplete="off">
    <h2>${isNew ? (arg.prefill ? 'Admit transferred student' : 'New admission') : esc(s.name)}</h2>
    ${!isNew && !left && STU.missing(s).length ? `<div class="msg w"><b>Details still missing:</b> ${STU.missing(s).map(esc).join(' · ')}</div>` : ''}
    ${left ? `<div class="msg w">Left on ${esc(dmy(s.left_date))} — ${esc(s.left_reason)}${s.left_detail ? ' (' + esc(s.left_detail) + ')' : ''}${s.slc_no ? ' · SLC No. ' + esc(s.slc_no) : ''}. Record is read-only.${s.left_reason !== 'Death' && s.left_reason !== 'Entered by mistake' ? `<div class="actrow" style="margin:10px 0 0"><button type="button" class="btn" onclick="go('slcp',{adm_no:'${esc(s.adm_no)}'})">School leaving certificate (PDF)</button></div>` : ''}</div>` : ''}
    <fieldset ${left ? 'disabled' : ''}>
    <h3>Admission</h3>
    <div class="row"><div>${isNew ? `<label>Admission No. *</label><input name="adm_no" value="" inputmode="text" autocomplete="off"><small class="muted" id="sregw">Continues the school register</small>`
      : left ? `<label>Admission No.</label><input value="${esc(REG.show(s.adm_no))}" readonly><input type="hidden" name="adm_no" value="${esc(s.adm_no)}">`
      : `<label>Admission No. *</label><div style="display:flex;gap:6px;align-items:center"><input value="${esc(REG.show(s.adm_no))}" readonly style="flex:1;min-width:0"><input type="hidden" name="adm_no" value="${esc(s.adm_no)}"><button type="button" class="btn alt sm" id="sfixb" onclick="go('sfix',{adm_no:'${esc(s.adm_no)}'})">Correct</button></div><small class="muted">Wrong number, or entered by mistake? Tap Correct.</small>`}</div><div>${f('adm_date', 'Date of admission *', 'type="date"')}</div></div>
    <div class="row"><div>${sel('class', 'Class *', classes, '— choose —')}</div><div>${f('section', 'Section')}</div><div>${f('roll_no', 'Roll No.')}</div></div>
    <div id="snewbox" class="msg n" hidden><b id="snewt"></b><label>New admission No. in that register *</label><input id="snew" inputmode="text" autocomplete="off"></div>
    ${['High', 'Higher Secondary'].includes(lv) ? f('group', 'Group / electives (IX–XII)') : ''}
    <h3>Student</h3>
    <label>Boy or girl *</label><input type="hidden" name="gender" value="${esc(s.gender || '')}">
    <div class="gsel" id="gsel">${[['Male', 'Boy', 'لڑکا'], ['Female', 'Girl', 'لڑکی']].map(([v, l, u]) => `<button type="button" data-v="${v}" class="${s.gender === v ? 'on' : ''}">${l}<span>${u}</span></button>`).join('')}</div>
    ${f('name', 'Name (English) *', 'style="text-transform:uppercase"')}
    <label>نام (اردو)</label><input name="name_ur" class="ur2" dir="rtl" lang="ur" value="${esc(s.name_ur || '')}">
    ${f('father_name', "Father's name (English) *", 'style="text-transform:uppercase"')}
    <label>والد کا نام (اردو)</label><input name="father_name_ur" class="ur2" dir="rtl" lang="ur" value="${esc(s.father_name_ur || '')}">
    ${f('dob', 'Date of birth *', 'type="date"')}
    <div class="row"><div>${f('bform', 'B-Form / CRC No. *', 'inputmode="numeric" placeholder="xxxxx-xxxxxxx-x"')}</div><div>${sel('bform_status', 'If there is no B-Form', BFORM_STATUS, '— has a B-Form —')}</div></div>
    ${sel('religion', 'Religion', RELIGIONS)}
    <div class="row"><div>${sel('mother_tongue', 'Mother tongue', TONGUES, '—')}</div><div>${f('nationality', 'Nationality')}</div></div>
    <div class="row"><div>${sel('orphan', 'Orphan', ['No', 'Yes'])}</div><div>${sel('disability', 'Disability', DISABILITIES)}</div></div>
    <div class="row"><div><label>1989 refugee (fee exempt)</label><select name="refugee">${opts([['', 'No'], ['Yes', 'Yes']], s.refugee || '')}</select></div><div id="refw" ${s.refugee === 'Yes' ? '' : 'hidden'}>${f('refugee_card', 'Refugee card No. *')}</div></div>
    <h3>Family and contact</h3>
    <div class="row"><div>${f('father_cnic', "Father's / guardian's CNIC *", 'inputmode="numeric" placeholder="xxxxx-xxxxxxx-x"')}</div><div>${sel('father_cnic_status', 'If there is no CNIC', FCNIC_STATUS, '— has a CNIC —')}</div></div>
    ${f('mobile', 'Mobile (WhatsApp) *', 'inputmode="tel"')}
    <div class="row"><div>${f('guardian_name', 'Guardian (if not father)')}</div><div>${f('guardian_relation', 'Relation')}</div></div>
    <div class="row"><div>${f('occupation', "Father's / guardian's occupation")}</div><div>${f('mother_name', "Mother's name (optional)")}</div></div>
    ${f('address', 'Address (village / mohalla)')}
    <div class="row"><div>${f('uc', 'Union council')}</div><div>${f('distance_km', 'Distance from school (km)', 'type="number" step="0.1" min="0"')}</div></div>
    <h3>Previous schooling</h3>
    ${sel('prev_type', 'Admission type', PREV_TYPES)}
    <div id="prevw" ${s.prev_type === PREV_TYPES[1] ? '' : 'hidden'}>
    <div class="row"><div>${f('prev_school', 'Previous school')}</div><div>${f('prev_emis', 'EMIS code (if government)')}</div></div>
    <div class="row"><div>${f('prev_class_passed', 'Class passed')}</div><div>${f('prev_slc_no', 'SLC No.')}</div><div>${f('prev_slc_date', 'SLC date', 'type="date"')}</div></div></div>
    <h3>Documents received</h3>
    <div class="chips" id="docs">${DOCS.map(x => `<button type="button" class="${(s.docs || '').includes(x) ? 'on' : ''}" data-v="${x}">${x}</button>`).join('')}</div>
    ${f('notes', 'Notes')}
    </fieldset>
    ${left ? '' : `<div class="decide"><button class="btn" id="ss">${isNew ? 'Admit student' : 'Save changes'}</button>${isNew ? '' : `<button class="btn alt" type="button" onclick="go('sprint',{adm_no:'${esc(s.adm_no)}'})">Print</button><button class="btn warn" type="button" onclick="go('withdraw',{adm_no:'${esc(s.adm_no)}'})">Record leaving</button>`}</div>
`}
  </form>`;
};
BIND.student = arg => {
  const form = $('#sf'); if (!form) return;
  const q = n => form.querySelector(`[name="${n}"]`);
  q('prev_type').onchange = () => { $('#prevw').hidden = q('prev_type').value !== PREV_TYPES[1]; };
  q('refugee').onchange = () => { $('#refw').hidden = q('refugee').value !== 'Yes'; };
  $('#docs').querySelectorAll('button').forEach(b => b.onclick = () => b.classList.toggle('on'));
  $('#gsel').querySelectorAll('button').forEach(b => b.onclick = () => { q('gender').value = b.dataset.v; $('#gsel').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); $('#gsel').classList.remove('need'); });
  const cnicFmt = v => { const d = v.replace(/\D/g, ''); return d.length === 13 ? d.slice(0, 5) + '-' + d.slice(5, 12) + '-' + d.slice(12) : v.trim(); };
  // registers (v4M): the class decides the register; a new admission suggests the next number in it, a move into the next section asks for a new number
  const isNewF = arg.mode === 'new', orig = isNewF ? null : REG.split(q('adm_no').value);
  let sugg = '';
  const regUi = () => { const cls = q('class').value, reg = REG.regOf(cls);
    if (isNewF) { const nx = REG.nextAdm(reg); if (!q('adm_no').value || q('adm_no').value === sugg) { q('adm_no').value = nx; sugg = nx; }
      if ($('#sregw')) $('#sregw').textContent = reg ? 'In the ' + REG.RN[reg] + ' register' + (nx ? ' (next free: ' + nx + ')' : ': write the number from the paper register') : 'Continues the school register'; return; }
    const cross = !!reg && orig && orig.reg !== reg && (REG.students().find(x => x.adm_no === arg.adm_no) || {}).status !== 'Left';
    $('#snewbox').hidden = !cross;
    if (cross) { $('#snewt').textContent = 'Class ' + cls + ' is written in the ' + REG.RN[reg] + ' register. The student is admitted there under a new number; the old number ' + orig.num + ' stays in the record.'; if (!$('#snew').value) $('#snew').value = REG.nextAdm(reg); } };
  q('class').addEventListener('change', regUi); regUi();
  form.onsubmit = async e => {
    e.preventDefault();
    const s = {}; form.querySelectorAll('[name]').forEach(el => { s[el.name] = el.value.trim(); });
    s.docs = [...$('#docs').querySelectorAll('button.on')].map(b => b.dataset.v).join(', ');
    s.name = s.name.toUpperCase().replace(/\s+/g, ' '); s.father_name = s.father_name.toUpperCase().replace(/\s+/g, ' '); s.adm_no = s.adm_no.toUpperCase();
    if (isNewF && s.adm_no) { if (!/^\d{1,6}[A-Z\-\/]?\d{0,4}$/.test(s.adm_no)) return toast('Admission No.: the number from the register (digits, optionally with a suffix)'); s.adm_reg = REG.regOf(s.class); s.adm_no = REG.key(s.adm_no, s.adm_reg); }
    let newAdm = '';
    if (!$('#snewbox').hidden) { newAdm = $('#snew').value.trim().toUpperCase(); if (!/^\d{1,6}[A-Z\-\/]?\d{0,4}$/.test(newAdm)) return toast('Write the new admission number in the ' + REG.RN[REG.regOf(s.class)] + ' register');
      const nk = REG.key(newAdm, REG.regOf(s.class)); if (REG.students().concat((REG.get() || {}).left || []).some(x => x.adm_no === nk)) return toast('Admission No. ' + REG.show(nk) + ' is already used'); newAdm = nk; }
    s.bform = cnicFmt(s.bform); s.father_cnic = cnicFmt(s.father_cnic);
    if (!s.gender) { $('#gsel').classList.add('need'); $('#gsel').scrollIntoView({ block: 'center' }); return toast('Choose boy or girl'); }
    for (const k of ['adm_no', 'adm_date', 'name', 'father_name', 'dob', 'class']) if (!s[k]) return toast('Please fill: ' + q(k).previousElementSibling.textContent.replace(' *', ''));
    const age = (new Date(s.adm_date) - new Date(s.dob)) / 31557600000;
    if (!(age >= 2.5 && age <= 30)) return toast('Check the date of birth: age at admission would be ' + Math.round(age) + ' years');
    if (s.bform && !/^\d{5}-\d{7}-\d$/.test(s.bform)) return toast('B-Form No. should have 13 digits');
    if (s.father_cnic && !/^\d{5}-\d{7}-\d$/.test(s.father_cnic)) return toast('CNIC should have 13 digits');
    if (s.mobile && !/^0\d{10}$/.test(s.mobile)) return toast('Mobile should be 11 digits starting with 0');
    // no silent blanks (v4J): a number, or the reason there is none
    if (s.bform) s.bform_status = ''; else if (!s.bform_status) return toast('Write the B-Form No., or choose why there is none');
    if (s.father_cnic) s.father_cnic_status = ''; else if (!s.father_cnic_status) return toast("Write the father's CNIC, or choose why there is none");
    if (!s.mobile && !form.dataset.nomob) { form.dataset.nomob = '1'; return toast('No mobile number: parents cannot be reached. Press again to save without it.'); }
    if (s.refugee === 'Yes' && !s.refugee_card) return toast('1989 refugee: write the refugee card number');
    if (s.refugee !== 'Yes') s.refugee_card = '';
    const isNew = arg.mode === 'new';
    if (isNew) {
      if (REG.students().some(x => x.adm_no === s.adm_no)) return toast('Admission No. ' + REG.show(s.adm_no) + ' is already in the register');
      const dup = REG.students().find(x => x.name === s.name && x.father_name === s.father_name && x.dob === s.dob);
      if (dup && !form.dataset.force) { form.dataset.force = '1'; return toast('Same name, father and date of birth as Adm. ' + REG.show(dup.adm_no) + '. Press again if this is a different child.'); }
    }
    if (!(await queue('saveStudent', Object.assign({ emis: S.emis, mode: isNew ? 'new' : 'edit', student: s, force: form.dataset.force ? 1 : 0 }, newAdm ? { new_adm_no: REG.num(newAdm) } : {}), (isNew ? 'Admission: ' : 'Student: ') + s.name))) return;
    REG.put(Object.assign({ status: 'Enrolled', _pending: 1 }, s));
    if (newAdm) { const r = REG.get(); const x = r.students.find(y => y.adm_no === s.adm_no); if (x) { x.adm_history = (x.adm_history ? x.adm_history + '; ' : '') + REG.show(s.adm_no) + ' until ' + dmy(today()); x.adm_no = newAdm; } REG.set(r); }
    toast(isNew ? 'Admitted' : 'Saved'); back();
  };
};

/* ---------- correcting a new record ---------- */
V.sfix = arg => {
  const s = REG.students().find(x => x.adm_no === arg.adm_no); if (!s) return '<div class="card"><p class="muted">Not found.</p></div>';
  const head = `<div class="card"><h2>Correct a record</h2><p class="muted"><b>${esc(s.name)}</b> ${rel(s.gender)} ${esc(s.father_name)} · Adm. ${esc(REG.show(s.adm_no))} · Class ${esc(s.class)}</p>`;
  if (!REG.isNewRec(s)) { const asked = ((D() && D().corrections) || []).find(c => c.kind === 'student' && c.ref === s.adm_no && c.status === 'Pending');
    return head + `<div class="msg w">This student was entered more than 30 days ago, so the school can no longer change the admission number or remove the entry by itself.</div></div>
    ${asked ? `<div class="card"><div class="msg n">Correction asked on ${esc(dmy(String(asked.requested_on).slice(0, 10)))}: waiting for the supervising officer.</div></div>` : `<form id="fxq" class="card"><h3>Ask to correct</h3><p class="muted">The supervising officer (AEO for primary schools, DDEO for middle schools, DEO office for high schools) sees the request. If allowed, this record opens for correction for 7 days.</p>
      <label>What is to be corrected? *</label><input name="what" placeholder="e.g. admission number should be 612; or: duplicate of Adm. 512">
      <label>Reason *</label><input name="why" placeholder="e.g. typing mistake, as in the paper register">
      <div class="decide"><button class="btn">Send the request</button></div></form>`}`; }
  const rule = role() !== 'SCHOOL' ? 'Officers can correct any record of their schools.' : today() <= REG.FIX_UNTIL ? 'Schools can correct any record until 31-01-2027. After that, only within 30 days of entering the student.' : 'Allowed within 30 days of entering the student. After that, ask the supervising officer.';
  return head + `<p class="muted">${rule} Every correction is noted on the record.</p></div>
    <form id="fxa" class="card"><h3>Wrong admission number</h3><p class="muted">Write the number as it is in the admission register. It must not be used by another student. Attendance, marks and result decisions already entered move to the new number.</p>
      <label>Correct Admission No.</label><input name="nw" value="" inputmode="text" autocomplete="off">
      ${REG.regs().length ? `<label>Register</label><select name="rg">${opts(REG.regs().map(c => [c, REG.RN[c] + ' register']), REG.split(s.adm_no).reg)}</select>` : ''}
      <div class="decide"><button class="btn">Change number</button></div></form>
    <form id="fxr" class="card"><h3>Entered by mistake</h3><p class="muted">For a wrong child or a duplicate entry. The record is removed from the register and the class; it is <b>not</b> counted as leaving or dropout, and its admission number becomes free. A student who actually left school is recorded with “Record leaving” instead.</p>
      <label>What was the mistake?</label><input name="why" placeholder="e.g. duplicate of Adm. 512">
      <div class="decide"><button class="btn warn">Remove this entry</button></div></form>`;
};
BIND.sfix = arg => {
  if ($('#fxq')) $('#fxq').onsubmit = ev => { ev.preventDefault(); const f = formData($('#fxq'));   // v4N.5: ask the officer
    if (!f.what.trim() || !f.why.trim()) return toast('Write what is to be corrected and the reason');
    queue('requestCorrection', { emis: S.emis, kind: 'student', ref: arg.adm_no, what: f.what.trim(), reason: f.why.trim() }, 'Correction asked: Adm. ' + REG.show(arg.adm_no));
    const d = D(); if (d) { d.corrections = (d.corrections || []).concat([{ kind: 'student', ref: arg.adm_no, status: 'Pending', what: f.what.trim(), label: 'Adm. ' + REG.show(arg.adm_no), requested_on: today() }]); saveD(d); }
    toast('Sent to the supervising officer'); back(); };
  if (!$('#fxa')) return;
  $('#fxa').onsubmit = e => { e.preventDefault(); const num = $('#fxa').querySelector('[name=nw]').value.trim().toUpperCase(), rg = $('#fxa').querySelector('[name=rg]'), reg = rg ? rg.value : REG.split(arg.adm_no).reg;
    if (!/^\d{1,6}[A-Z\-\/]?\d{0,4}$/.test(num)) return toast('Admission No.: digits, optionally with a suffix');
    const nw = REG.key(num, reg);
    if (nw === arg.adm_no) return toast('That is the same number');
    if (REG.students().concat((REG.get() || {}).left || []).some(x => x.adm_no === nw)) return toast('Admission No. ' + REG.show(nw) + ' is already used in the register');
    queue('changeAdmNo', { emis: S.emis, adm_no: arg.adm_no, new_adm_no: num, new_reg: reg }, 'Adm. No. ' + REG.show(arg.adm_no) + ' → ' + REG.show(nw));
    const r = REG.get(); const x = r.students.find(y => y.adm_no === arg.adm_no); if (x) x.adm_no = nw; REG.set(r);
    toast('Admission No. changed to ' + REG.show(nw)); S.stack.pop(); back(); };
  $('#fxr').onsubmit = e => { e.preventDefault(); if (!confirm('Remove this entry from the register? It will not be counted as leaving.')) return;
    queue('removeStudent', { emis: S.emis, adm_no: arg.adm_no, remark: $('#fxr').querySelector('[name=why]').value.trim() }, 'Removed (entered by mistake): ' + arg.adm_no);
    const r = REG.get(); r.students = r.students.filter(y => y.adm_no !== arg.adm_no); REG.set(r);
    toast('Removed'); S.stack.pop(); back(); };
};

/* ---------- admission registers kept (v4M) ---------- */
V.sregs = () => {
  const ok = REG.allowed(), kept = REG.regs();
  if (ok.length < 2) return `<div class="card"><h2>Admission registers</h2><p class="muted">A primary school keeps one admission register for all its classes.</p></div>`;
  return `<div class="card"><h2>Admission registers kept</h2>
    <p class="muted">Tick the registers this school keeps on paper. Each has its own number series, so the same number (for example 968) may appear once in each. When a student moves up into the next register (for example from Class V to VI), the student is admitted there under a new number; the old number stays in the record. Printed forms show the number and name the register.</p>
    <div class="chips" id="rgc">${ok.map(c => `<button type="button" data-v="${c}" class="${kept.includes(c) || (!kept.length && c === 'P') ? 'on' : ''}">${REG.RN[c]} <small>(from ${REG.RF[c]})</small></button>`).join('')}</div>
    <p class="muted">Classes of a register not ticked are written in the register below it. Tick only Primary for one register for all classes.</p>
    <div class="decide"><button class="btn" id="rgs">Save</button></div><div id="rgm"></div></div>`;
};
BIND.sregs = () => {
  if (!$('#rgs')) return;
  $('#rgc').querySelectorAll('button').forEach(b => b.onclick = () => b.classList.toggle('on'));
  $('#rgs').onclick = async () => {
    if (!navigator.onLine) return toast('Needs internet: existing admission numbers are converted on the server');
    const regs = [...$('#rgc').querySelectorAll('button.on')].map(b => b.dataset.v);
    if (!confirm('Save the registers? Students already entered will be placed in the register of their present class, and their marks and attendance follow.')) return;
    $('#rgs').disabled = true; $('#rgm').innerHTML = '<p class="muted">Saving and converting…</p>';
    try { const j = await api('saveRegisters', { emis: S.emis, registers: regs });
      if (!j.ok) { $('#rgm').innerHTML = `<div class="msg b">${esc(j.error)}</div>`; $('#rgs').disabled = false; return; }
      const d = D(); if (d && d.inst) { d.inst.registers = j.registers; saveD(d); } const bi = (S.boot.institutions || []).find(x => x.emis === S.emis); if (bi) bi.registers = j.registers;
      await REG.refresh(true);
      $('#rgm').innerHTML = `<div class="msg o">Saved. ${j.converted ? j.converted + ' admission numbers placed in their registers: ' + Object.keys(j.by).map(k => j.by[k] + ' ' + (REG.RN[k] || 'one register')).join(', ') + '. Check the student list: where a number belongs to another register, open the student and tap Correct.' : 'No numbers needed converting.'}</div>`;
    } catch (e) { $('#rgm').innerHTML = '<div class="msg b">Could not reach the server. Try again.</div>'; $('#rgs').disabled = false; }
  };
};

/* ---------- leaving ---------- */
V.withdraw = arg => {
  const s = REG.students().find(x => x.adm_no === arg.adm_no); if (!s) return '<div class="card"><p class="muted">Not found.</p></div>';
  return `<form id="wf" class="card"><h2>Record leaving</h2><p class="muted"><b>${esc(s.name)}</b> ${rel(s.gender)} ${esc(s.father_name)} · Adm. ${esc(REG.show(s.adm_no))} · Class ${esc(s.class)}</p>
    <label>Date of leaving *</label><input name="left_date" type="date" value="${today()}" required>
    <label>Reason *</label><select name="left_reason">${opts(LEFT_REASONS, '', '— choose —')}</select>
    <div id="wdrop" hidden><label>Dropout reason *</label><select name="dropout">${opts(DROPOUT_REASONS, '', '— choose —')}</select></div>
    <div id="wschool" hidden><label>Name of the school joined (if known)</label><input name="left_to_school"></div>
    <div id="wother" hidden><label>Details</label><input name="left_other"></div>
    <label class="chk"><input type="checkbox" name="issue_slc"> Issue school leaving certificate (gives the next SLC number)</label>
    <div class="decide"><button class="btn warn">Record leaving</button></div></form>`;
};
BIND.withdraw = arg => {
  const f = $('#wf'), q = n => f.querySelector(`[name="${n}"]`);
  q('left_reason').onchange = () => { const v = q('left_reason').value; $('#wdrop').hidden = v !== 'Dropped out'; $('#wschool').hidden = v !== 'Transferred to another school'; $('#wother').hidden = !['Other', 'Migrated', 'Expelled'].includes(v); if (v === 'Transferred to another school') q('issue_slc').checked = true; };
  f.onsubmit = async e => {
    e.preventDefault();
    const reason = q('left_reason').value; if (!reason) return toast('Choose the reason');
    const detail = reason === 'Dropped out' ? q('dropout').value : reason === 'Transferred to another school' ? q('left_to_school').value : q('left_other').value;
    if (reason === 'Dropped out' && !detail) return toast('Choose the dropout reason');
    const p = { emis: S.emis, adm_no: arg.adm_no, left_date: q('left_date').value, left_reason: reason, left_detail: detail, left_to_school: reason === 'Transferred to another school' ? detail : '', issue_slc: q('issue_slc').checked ? 1 : 0 };
    if (!(await queue('withdrawStudent', p, 'Left: ' + REG.show(arg.adm_no)))) return;
    REG.remove(arg.adm_no, { left_date: p.left_date, left_reason: reason, left_detail: detail, slc_no: p.issue_slc ? 'pending' : '' });
    toast(p.issue_slc ? 'Recorded. The SLC number appears after sending.' : 'Recorded'); S.stack.pop(); back();
  };
};

V.sleft = () => { const l = ((REG.get() || {}).left || []).slice().sort((a, b) => b.left_date < a.left_date ? -1 : 1);
  return `<div class="card"><h2>Students who left</h2>${l.length ? `<div class="list">${l.map(s => `<div class="it tap" onclick="go('student',{mode:'edit',adm_no:'${esc(s.adm_no)}'})"><div class="grow"><b>${esc(s.name)}</b> <span class="muted">${rel(s.gender)} ${esc(s.father_name)}</span><div class="sub">Adm. ${esc(REG.show(s.adm_no))} · left class ${esc(s.left_class || s.class)} on ${esc(dmy(s.left_date))} · ${esc(s.left_reason)}${s.left_detail ? ' (' + esc(s.left_detail) + ')' : ''}${s.slc_no ? ' · SLC ' + esc(s.slc_no) : ''}</div></div><span class="chev">›</span></div>`).join('')}</div>` : '<p class="muted">None recorded.</p>'}</div>`; };

/* ---------- receive by SLC ---------- */
V.slc = () => `<div class="card"><h2>Receive a student</h2><p class="muted">For a child coming from another government school in the district that uses this register. Enter that school, the leaving certificate number and the child's date of birth as written on the certificate. The record is copied; the class, admission number and the parent's contact details are then filled in.</p>
  <label>Previous school</label><select id="slcs">${opts((S.boot.directory || S.boot.institutions || []).filter(i => i.level !== 'Office' && i.emis !== S.emis).map(i => [i.emis, i.name + ' (' + i.emis + ')']), '', '— choose —')}</select>
  <label>SLC No.</label><input id="slcn" inputmode="numeric">
  <label>Date of birth (as on the certificate)</label><input id="slcd" type="date">
  <button class="btn" id="slcb">Find</button><p class="muted" id="slcm"></p>
  <p class="muted">If the previous school is not on the list or is private, use <b>+ Admit</b> and fill the previous-schooling section by hand.</p></div>`;
BIND.slc = () => { $('#slcb').onclick = async () => {
  if (!navigator.onLine) return toast('Needs internet'); const prev_emis = $('#slcs').value, slc_no = $('#slcn').value.trim(), dob = $('#slcd').value; if (!prev_emis || !slc_no || !dob) return toast('Choose the school, and enter the SLC number and the date of birth');
  $('#slcm').textContent = 'Looking up…';
  try { const j = await api('findBySlc', { prev_emis, slc_no, dob }); if (!j.ok) { $('#slcm').textContent = j.error; return; }
    const pre = Object.assign({}, j.student); delete pre.left_class; delete pre.left_date; delete pre.left_reason; delete pre.slc_no; delete pre.slc_date;
    pre.class = CLASSES[Math.min(CLASSES.length - 1, CLASSES.indexOf(j.student.left_class) + 1)] || ''; pre.adm_date = today();
    S.stack.pop(); go('student', { mode: 'new', prefill: pre });
  } catch (e) { $('#slcm').textContent = 'Could not reach the server'; } }; };

/* ---------- bulk upload ---------- */
V.simport = () => `<div class="card"><h2>Upload students</h2>
  <ol class="steps"><li>Download the sheet and open it in Excel or Google Sheets.</li><li>Fill one row per enrolled child, copying the admission number from the register. Dates best as <b>2018-03-05</b> (year-month-day); 05-03-2018 (day first) and Excel date cells are also read; class as ECE, I, II … X. Urdu names may be typed in the Urdu columns.</li><li>Save as <b>CSV UTF-8</b> (or keep .xlsx) and choose the file here. Rows with mistakes are listed; the rest are saved.</li></ol>
  <button class="btn alt" onclick="STU.template()">Download the sheet</button>
  <label>Choose the filled file</label><input type="file" id="sfile" accept=".csv,.xlsx,.xls">
  <div id="sprev"></div></div>`;
BIND.simport = () => {
  $('#sfile').onchange = async () => {
    const file = $('#sfile').files[0]; if (!file) return;
    let rows;
    try { rows = /\.xlsx?$/i.test(file.name) ? await STU.readXlsx(file) : STU.parseCsv(await file.text()); } catch (e) { return toast('Could not read the file: ' + e.message); }
    const have = {}; REG.students().forEach(s => { have[s.adm_no] = 1; });
    const probs = rows.map((r, k) => { const m = []; ['adm_no', 'adm_date', 'name', 'father_name', 'gender', 'dob', 'class'].forEach(c => { if (!r[c]) m.push(c.replace('_', ' ')); }); if (r.adm_no) { const rgv = String(r.adm_reg || '').trim().toLowerCase().replace(/\s*register$/, ''), rg = REG.regs().find(c => c.toLowerCase() === rgv || REG.RN[c].toLowerCase() === rgv) || REG.regOf(r.class); if (have[REG.key(String(r.adm_no).toUpperCase(), rg)]) m.push('already in register' + (rg ? ' (' + REG.RN[rg] + ')' : '')); }
      if (/^\?/.test(r.class || '')) m.push('class not understood: ' + r.class.slice(1) + ' (write I–XII or 1–12, or ECE)');
      [['adm_date', 'date of admission'], ['dob', 'date of birth']].forEach(([c, l]) => { if (/^\?/.test(r[c] || '')) m.push(l + ' not understood: ' + r[c].slice(1) + ' (write as 2018-03-05)'); });
      if (r.mobile && !/^0\d{10}$/.test(r.mobile)) m.push('mobile should be 11 digits, e.g. 03001234567'); return m.length ? { row: k + 2, adm_no: r.adm_no, name: r.name, error: m.join(', ') } : null; }).filter(Boolean);
    const gaps = rows.filter(r => STU.missing(r).length).length;
    $('#sprev').innerHTML = `<p><b>${rows.length}</b> rows read${probs.length ? `, <b>${probs.length}</b> with problems` : ''}.</p>
      ${gaps ? `<p class="warn">${gaps} row${gaps > 1 ? 's have' : ' has'} details missing (B-Form or father's CNIC without a reason, or no mobile). They will be saved, and listed under "details missing" to complete later.</p>` : ''}
      ${probs.length ? `<div class="scroll"><table><tr><th>Row</th><th>Adm.</th><th>Name</th><th>Problem</th></tr>${probs.slice(0, 30).map(p => `<tr><td>${p.row}</td><td>${esc(p.adm_no)}</td><td>${esc(p.name)}</td><td>${esc(p.error)}</td></tr>`).join('')}</table></div>` : ''}
      <button class="btn" id="sgo" ${navigator.onLine ? '' : 'disabled'}>Save ${rows.length - probs.length} students</button>${navigator.onLine ? '' : '<p class="muted">Uploading needs internet.</p>'}<p class="muted" id="smsg"></p>`;
    const bad = new Set(probs.map(p => p.row)); const good = rows.filter((r, k) => !bad.has(k + 2)).map((r, k) => Object.assign({ _row: k + 2 }, r));
    $('#sgo').onclick = async () => {
      $('#sgo').disabled = true; let added = 0; const errors = [];
      for (let i = 0; i < good.length; i += 150) {
        $('#smsg').textContent = `Saving ${Math.min(i + 150, good.length)} of ${good.length}…`;
        try { const j = await api('importStudents', { emis: S.emis, rows: good.slice(i, i + 150) }); if (!j.ok) { errors.push({ row: '', error: j.error }); break; } added += j.added; errors.push(...j.errors); }
        catch (e) { errors.push({ row: '', error: 'Connection lost; try again — saved rows are not repeated' }); break; }
      }
      $('#smsg').innerHTML = `<b>${added}</b> students saved.` + (errors.length ? ` ${errors.length} not saved:<div class="scroll"><table>${errors.slice(0, 50).map(e => `<tr><td>${e.row}</td><td>${esc(e.adm_no || '')}</td><td>${esc(e.name || '')}</td><td>${esc(e.error)}</td></tr>`).join('')}</table></div>` : '');
      await REG.refresh(true); S.dashStale = true;
    };
  };
};
const STU = {
  template() {
    const head = IMPORT_COLS.map(c => c[1]);
    // the example row is built by column name, so it always lines up with the headings
    const EX = { adm_no: 'EXAMPLE – delete this row', adm_date: '2024-04-01', name: 'MUHAMMAD AHMAD', name_ur: 'محمد احمد', father_name: 'ABDUL RASHID', father_name_ur: 'عبدالرشید', gender: 'Male', dob: '2018-03-15', class: 'I', section: 'A', roll_no: '1',
      bform: '34601-1234567-1', father_cnic: '34601-7654321-1', mobile: '03001234567', religion: 'Islam', address: 'Mohallah …, village …', orphan: 'No', disability: 'None', refugee: 'No' };
    const ex = IMPORT_COLS.map(c => EX[c[0]] || '');
    const q = v => '"' + String(v).replace(/"/g, '""') + '"';
    const csv = '﻿' + [head.map(q).join(','), ex.map(q).join(',')].join('\r\n') + '\r\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = 'Students_' + S.emis + '.csv'; a.click();
  },
  /* v4N.1: a sheet opened in the wrong encoding keeps the BOM as ï»¿ and the quotes round the heading */
  mapHead(h) { const k = String(h || '').replace(/\ufeff|ï»¿/g, '').trim().replace(/^["']+|["']+$/g, '').trim().toLowerCase(); if (k === 'register') return 'adm_reg'; const hit = IMPORT_COLS.find(c => c[1].toLowerCase() === k || c[0] === k || c[1].toLowerCase().split('*')[0].trim() === k.split('*')[0].split('(')[0].trim()); return hit ? hit[0] : null; },
  parseCsv(text) {
    const lines = []; let row = [], cell = '', q = false; text = text.replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) { const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); lines.push(row); row = []; cell = ''; } else cell += ch; }
    if (cell || row.length) { row.push(cell); lines.push(row); }
    return STU.rowsFrom(lines);
  },
  /** v4N.1: the heading row is looked for in the first 15 rows; a row held in one cell ("a,b,c" or "a;b;c", as some phone apps save a CSV) is split first */
  splitRow(r) { r = (r || []).map(v => v == null ? '' : v); const filled = r.filter(v => String(v).trim() !== '');
    if (filled.length === 1 && /[,;\t]/.test(String(filled[0]))) { const t = String(filled[0]), sep = t.indexOf('\t') >= 0 ? '\t' : (t.split(';').length > t.split(',').length ? ';' : ',');
      return STU.parseLine(t, sep); } return r; },
  parseLine(t, sep) { const out = []; let cell = '', q = false; for (let i = 0; i < t.length; i++) { const ch = t[i];
      if (q) { if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; } else if (ch === '"') q = true; else if (ch === sep) { out.push(cell); cell = ''; } else cell += ch; }
    out.push(cell); return out; },
  headAt(lines) { for (let k = 0; k < Math.min(15, lines.length); k++) { const h = STU.splitRow(lines[k]).map(STU.mapHead); if (h.includes('adm_no') && h.includes('name')) return k; } return -1; },
  rowsFrom(lines) {
    const at = STU.headAt(lines);
    if (at < 0) { const seen = STU.splitRow(lines.find(r => (r || []).some(v => String(v).trim())) || []).filter(v => String(v).trim()).slice(0, 4).map(v => '"' + String(v).trim().slice(0, 25) + '"');
      throw new Error('the headings "Admission No.*" and "Student name*" were not found in the first rows of the file' + (seen.length ? ' (first cells found: ' + seen.join(', ') + ')' : ' (the file looks empty)') + '. Download the sheet again and paste the students under its headings.'); }
    lines = lines.slice(at).map(STU.splitRow);
    const head = lines[0].map(STU.mapHead);
    // v4N.1: rows with no admission No., name, father's name or date of birth are left out (e.g. a religion or address dragged down past the last student)
    const core = ['adm_no', 'name', 'father_name', 'dob'].map(k => head.indexOf(k)).filter(j => j >= 0);
    return lines.slice(1).filter(r => core.some(j => String(r[j] == null ? '' : r[j]).trim()) && !/^EXAMPLE/i.test(String(r[head.indexOf('adm_no')] || ''))).map(r => { const o = {}; head.forEach((k, j) => { if (k && k !== 'class') o[k] = STU.cell(r[j], k); }); if ('section' in o) o.section = secShow(o.section);   // v4M.4: None / Nil / 00 in the sheet means no section
      const ci = head.indexOf('class');
      if (ci >= 0) { const c = STU.cls(r[ci]); o.class = c.class || (c.raw ? '?' + c.raw : ''); if (secShow(c.section) && !o.section) o.section = secShow(c.section); }   // '?' marks a class not understood, shown in the preview
      return o; });
  },
  /** a date as written in a sheet → yyyy-mm-dd, or '' if it cannot be understood.
      Accepts 2018-03-05; Excel's day numbers (43164); day-first 05-03-2018, 5/3/2018, 05.03.18; a month-first date is recognised only when the day is above 12 (3/15/2018) */
  date(v) {
    if (v instanceof Date) return isNaN(v) ? '' : `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
    v = String(v == null ? '' : v).trim(); if (!v) return '';
    const ok = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : ''; };
    let a;
    if ((a = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v))) return ok(+a[1], +a[2], +a[3]);
    if (/^\d{4,5}(\.\d+)?$/.test(v)) { const n = Math.floor(Number(v)); if (n > 3000 && n < 80000) { const t = new Date(Date.UTC(1899, 11, 30) + n * 864e5); return t.toISOString().slice(0, 10); } return ''; }   // Excel day number
    if ((a = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2}|\d{4})$/.exec(v))) {
      let d = +a[1], m = +a[2], y = +a[3];
      if (a[3].length === 2) { const cy = new Date().getFullYear() % 100; y += y <= cy ? 2000 : 1900; }
      if (m > 12 && d <= 12) [d, m] = [m, d];          // clearly month-first (US): 3/15/2018
      return ok(y, m, d);
    }
    return '';
  },
  /** key details missing from a record (as Students.gs studentMissing_) */
  missing(r) { const m = [];
    if (!r.bform && !r.bform_status) m.push('B-Form No. (or why none)');
    if (!r.father_cnic && !r.father_cnic_status) m.push("Father's CNIC (or why none)");
    if (!r.mobile) m.push('Mobile'); if (!r.dob) m.push('Date of birth'); if (!r.adm_date) m.push('Date of admission');
    return m; },
  cell(v, k) {
    if (k === 'dob' || k === 'adm_date') { const d = STU.date(v); return d || (v == null ? '' : '?' + String(v).trim()); }   // '?' marks a date not understood, shown in the preview
    v = String(v == null ? '' : v).trim();
    if (k === 'mobile' && v) { let m = v.replace(/\D/g, ''); if (/^92\d{10}$/.test(m)) m = '0' + m.slice(2); else if (/^3\d{9}$/.test(m)) m = '0' + m; v = m; }   // Excel drops the leading 0
    if ((k === 'bform' || k === 'father_cnic') && /^\d{13}(\.0+)?$/.test(v)) v = v.replace(/\.0+$/, '');
    if (k === 'adm_no' || k === 'roll_no') v = v.replace(/\.0+$/, '');
    if (k === 'class') return STU.cls(v).class;
    return v; },
  /** class as written in a sheet → {class, section}: 9, 09, 9th, 9.0, Grade 9, Class-9, ۹, Ninth, IX, IXth, 9-A, 9A, V-B, KG … ('' class if not understood, keeps the text in .raw) */
  cls(v) {
    const raw = String(v == null ? '' : v).trim(); let t = raw.replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).toUpperCase();
    const R = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
    const W = { ONE: 1, FIRST: 1, TWO: 2, SECOND: 2, THREE: 3, THIRD: 3, FOUR: 4, FOURTH: 4, FIVE: 5, FIFTH: 5, SIX: 6, SIXTH: 6, SEVEN: 7, SEVENTH: 7, EIGHT: 8, EIGHTH: 8, NINE: 9, NINTH: 9, TEN: 10, TENTH: 10, ELEVEN: 11, ELEVENTH: 11, TWELVE: 12, TWELFTH: 12 };
    if (/^(ECE|KG|K\.G|PREP|NURSERY|KACHI|KATCHI|PRE)/.test(t)) return { class: 'ECE', section: '', raw };
    t = t.replace(/^(CLASS|GRADE|STD|STANDARD|JAMAAT|JAMAT)\b[\s.\-:]*/, '').trim();
    let m = /^0*(\d{1,2})(?:\.0+)?\s*(?:ST|ND|RD|TH)?(?:\s*[\-\/\s]\s*|\s*)([A-Z])?$/.exec(t);
    if (m && R[Number(m[1])]) return { class: R[Number(m[1])], section: m[2] || '', raw };
    m = /^([IVX]{1,4})(?:TH|ST|ND|RD)?(?:\s*[\-\/\s]\s*([A-Z]))?$/.exec(t);
    if (m && R.indexOf(m[1]) > 0) return { class: m[1], section: m[2] || '', raw };
    m = /^([A-Z]+)(?:\s*[\-\/\s]\s*([A-Z]))?$/.exec(t);
    if (m && W[m[1]]) return { class: R[W[m[1]]], section: m[2] || '', raw };
    return { class: '', section: '', raw };
  },
  async readXlsx(file) {
    if (!window.XLSX) { await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = res; s.onerror = () => rej(new Error('could not load the Excel reader; save the file as CSV UTF-8 instead')); document.head.appendChild(s); }); }
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });            // dates arrive as Excel day numbers and are converted in STU.date (no time-zone shift)
    // v4N.1: the sheet holding the headings is used, whichever position it has in the file
    const all = wb.SheetNames.map(n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }));
    const lines = all.find(l => STU.headAt(l) >= 0) || all[0] || [];
    return STU.rowsFrom(lines);
  }
};

/* ---------- admission register as a PDF, to match with the paper register (v4M.3) ---------- */
const SREG = {
  /** all entries of the phone's copy, mistakes and temporary keys left out */
  all() { const r = REG.get() || {}; return (r.students || []).concat(r.left || []).filter(s => !/^(DEL|X-)/.test(s.adm_no) && s.left_reason !== 'Entered by mistake'); },
  n(s) { const v = parseInt(REG.num(s.adm_no), 10); return isFinite(v) && String(v) === REG.num(s.adm_no).replace(/^0+(?=\d)/, '') ? v : null; },
  /** numbers already used in a register by students who moved up (kept in adm_history, e.g. "1202 (Primary register) until 03-12-2026") */
  oldNums(reg) { const out = new Set(); SREG.all().forEach(s => String(s.adm_history || '').split(/;|\n/).forEach(h => { const m = /^\s*(\d+)\s*\((\w[\w ]*?) register\)/.exec(h); if (m && (!reg || REG.RN[reg] === m[2])) out.add(Number(m[1])); })); return out; },
  /** gaps as "1043" or "1043–1047" */
  gaps(nums, from, to) { const has = new Set(nums), out = []; let a = null;
    for (let k = from; k <= to + 1; k++) { if (k <= to && !has.has(k)) { if (a === null) a = k; } else if (a !== null) { out.push(a === k - 1 ? String(a) : a + '–' + (k - 1)); a = null; } } return out; }
};
V.sreg = () => {
  const regs = REG.regs(), r = REG.get();
  if (!r) return `<div class="card"><h3>Print admission register</h3><p class="muted">${navigator.onLine ? 'Loading the register…' : 'The register has not been opened on this phone yet. Connect to the internet once and open this page again.'}</p></div>`;
  if (!r.exists) return `<div class="card"><h3>Print admission register</h3><p class="muted">The register is empty. Enter the students first.</p></div>`;
  return `<div class="card"><h3>Print admission register</h3>
    <p class="muted">A PDF of the register as entered in the app, in admission-number order, to match line by line with the paper register. The last page lists numbers not found in the app.</p>
    ${regs.length ? `<label>Register</label><div class="seg" id="srr">${regs.map((c, k) => `<button type="button" data-v="${c}" class="${k ? '' : 'on'}">${REG.RN[c]}</button>`).join('')}</div>` : ''}
    <label>Students</label><div class="seg" id="srw"><button type="button" data-v="all" class="on">All</button><button type="button" data-v="on">On the roll</button><button type="button" data-v="left">Left</button></div>
    <div class="row"><div><label>From admission No.</label><input id="srf" inputmode="numeric" placeholder="first"></div><div><label>To admission No.</label><input id="srt" inputmode="numeric" placeholder="last"></div></div>
    <label>Details</label><div class="seg" id="srd"><button type="button" data-v="std" class="on">Standard (recommended)</button><button type="button" data-v="full">Full details</button></div>
    <p class="muted" id="srdn"></p>
    <div class="decide"><button class="btn" id="srgo">Make PDF</button></div>
    <p class="muted">Students who left more than three years ago are not kept on the phone. Their numbers appear in the list of numbers not found.</p></div>`;
};
BIND.sreg = () => {
  if (!REG.get()) { REG.refresh(true).then(() => { if (S.view === 'sreg' && REG.get()) render(); }); return; }
  if (!$('#srgo')) return; REG.refresh();
  const pick = id => { const b = document.querySelector(id + ' button.on'); return b ? b.dataset.v : ''; };
  ['#srr', '#srw', '#srd'].forEach(id => { const g = $(id); if (g) g.querySelectorAll('button').forEach(b => b.onclick = () => { g.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); note(); }); });
  const note = () => { $('#srdn').innerHTML = pick('#srd') === 'full'
    ? `<span class="msg w" style="display:block"><b>Full details</b> adds the father's or guardian's CNIC, mobile number and address. Keep the printout in the school office and do not share the file on WhatsApp.</span>`
    : 'Standard: admission No., date of admission, name, father\'s name, date of birth, B-Form No., class, leaving details and SLC No. The father\'s CNIC, mobile and address are left out.'; };
  note();
  $('#srgo').onclick = async () => {
    const reg = REG.regs().length ? pick('#srr') : '', who = pick('#srw'), full = pick('#srd') === 'full';
    const f = parseInt($('#srf').value, 10), t = parseInt($('#srt').value, 10);
    let list = SREG.all().filter(s => REG.split(s.adm_no).reg === reg)
      .filter(s => who === 'all' || (who === 'left' ? s.status === 'Left' : s.status !== 'Left'));
    if (isFinite(f)) list = list.filter(s => SREG.n(s) === null || SREG.n(s) >= f);
    if (isFinite(t)) list = list.filter(s => SREG.n(s) === null || SREG.n(s) <= t);
    list.sort((a, b) => (SREG.n(a) === null) - (SREG.n(b) === null) || (SREG.n(a) || 0) - (SREG.n(b) || 0) || REG.num(a.adm_no).localeCompare(REG.num(b.adm_no)));
    if (!list.length) return toast('No students in this choice.');
    try {
      toast('Preparing the register…');
      const i = inst() || {}, d = await PDFK.doc(true), W = d.internal.pageSize.getWidth(), dm = x => x ? dmy(String(x).slice(0, 10)) : '';
      const regName = reg ? REG.RN[reg] + ' section register' : 'Admission register';
      const title = () => { d.setFont('helvetica', 'bold'); d.setFontSize(12); d.text(PDFK.t(i.name || S.emis), W / 2, 11, { align: 'center' });
        d.setFont('helvetica', 'normal'); d.setFontSize(9); d.text(PDFK.t(`EMIS ${S.emis} · ${regName} · ${who === 'on' ? 'students on the roll' : who === 'left' ? 'students who left' : 'all students'}${isFinite(f) || isFinite(t) ? ` · No. ${isFinite(f) ? f : '…'} to ${isFinite(t) ? t : '…'}` : ''} · as entered in the app on ${dm(today())}${full ? ' · FULL DETAILS: keep confidential' : ''}`), W / 2, 16, { align: 'center' }); };
      title();
      const cols = [{ h: 'Adm. No.', w: 15 }, { h: 'Date of admission', w: 19 }, { h: 'Name', w: full ? 30 : 40 }, { h: "Father's name", w: full ? 30 : 40 }, { h: 'Date of birth', w: 19 }, { h: 'B-Form No.', w: full ? 27 : 30 },
        { h: 'Class', w: 12 }, { h: 'Date of leaving', w: 19 }, { h: 'Class at leaving', w: 13 }, { h: 'Reason', w: full ? 16 : 31 }, { h: 'SLC No.', w: full ? 13 : 18 }];
      if (full) cols.push({ h: "Father's / guardian's CNIC", w: 30 }, { h: 'Mobile', w: 24 }, { h: 'Address', w: 26 });
      const tw = cols.reduce((a, c) => a + c.w, 0), k = (W - 20) / tw; cols.forEach(c => { c.w *= k; });
      const rows = list.map(s => { const row = [REG.num(s.adm_no), dm(s.adm_date), s.name || '', s.father_name || '', dm(s.dob), s.bform || s.bform_status || '',
        s.status === 'Left' ? '' : (s.class || '') + secPart(s.section), s.status === 'Left' ? dm(s.left_date) : '', s.status === 'Left' ? s.left_class || '' : '', s.status === 'Left' ? s.left_reason || '' : '', s.slc_no || ''];
        if (full) row.push(s.father_cnic || s.father_cnic_status || '', s.mobile || '', s.address || ''); return row; });
      PDFK.table(d, { x: 10, y: 20, cols, rows, fs: full ? 7.2 : 7.6, top: 12, shade: (r, n) => n % 2 ? [246, 248, 247] : null });
      // matching aid
      d.addPage(); title(); let y = 24; d.setFontSize(10); d.setFont('helvetica', 'bold'); d.text('For matching with the paper register', 10, y); y += 7; d.setFont('helvetica', 'normal'); d.setFontSize(9);
      const used = SREG.all().filter(s => REG.split(s.adm_no).reg === reg).map(SREG.n).filter(x => x !== null), old = [...SREG.oldNums(reg)], nums = used.concat(old);
      const lo = isFinite(f) ? f : Math.min(...nums), hi = isFinite(t) ? t : Math.max(...nums), gaps = nums.length ? SREG.gaps(nums, lo, hi) : [];
      const line = txt => { d.splitTextToSize(PDFK.t(txt), W - 20).forEach(l => { if (y > d.internal.pageSize.getHeight() - 14) { d.addPage(); y = 14; } d.text(l, 10, y); y += 5; }); y += 2; };
      line(`Entries in this printout: ${list.length}. Numbers from ${lo} to ${hi}.`);
      if (old.length) line(`Numbers used earlier by students who moved to the next section's register (kept in their record, counted as used): ${old.length}.`);
      line(gaps.length ? `Numbers not found in the app (${gaps.reduce((a, g) => a + (g.includes('–') ? Number(g.split('–')[1]) - Number(g.split('–')[0]) + 1 : 1), 0)}): ${gaps.join(', ')}. Check each in the paper register: a child not yet entered in the app, a student who left more than three years ago, or a number not used.` : 'No number is missing in this range.');
      const odd = list.filter(s => SREG.n(s) === null); if (odd.length) line(`Admission numbers that are not plain numbers (check the paper register): ${odd.map(s => REG.num(s.adm_no)).join(', ')}.`);
      const on = SREG.all().filter(s => s.status !== 'Left').length, en = (D() || {}).enrolment || [], lm = en.map(x => x.month).sort().pop(), et = en.filter(x => x.month === lm).reduce((a, x) => a + Number(x.boys || 0) + Number(x.girls || 0), 0);
      if (lm) line(`Students on the roll in the app (all registers): ${on}. Latest monthly enrolment (${lm.split('-').reverse().join('-')}): ${et}.${on < et ? ` ${et - on} still to be entered in the app.` : ''}`);
      y += 6; line('Checked with the paper register by: ____________________   Signature: ______________   Date: ____________');
      PDFK.footer(d, `${i.name || S.emis} · ${regName} · School Data system${full ? ' · confidential' : ''}`);
      await PDFK.save(d, `Admission register ${S.emis}${reg ? ' ' + REG.RN[reg] : ''}`);
    } catch (e) { toast(e.message || String(e)); }
  };
};

/* ---------- printable admission form / record ---------- */
V.sprint = arg => {
  const i = inst(); const s = arg.blank ? {} : (REG.students().find(x => x.adm_no === arg.adm_no) || {});
  const v = k => esc(dmy(s[k] || '')); const tick = (on, l) => `<span><i class="${on ? 'on' : ''}"></i>${l}</span>`;
  return `<div class="noprint card"><button class="btn" onclick="window.print()">Print</button> <span class="muted">A4 portrait. ${arg.blank ? 'Blank form for parents.' : 'Record as entered in the register.'}</span></div>
  <section class="page form pf">
    <div class="lh"><div class="seal">AJK<br>E&amp;SE</div><div class="c"><div class="gov">Azad Government of the State of Jammu &amp; Kashmir · Elementary &amp; Secondary Education Department</div><h1>${esc(i.name)}</h1><div class="sub">EMIS ${esc(i.emis)}${i.halqa ? ' · ' + esc(i.halqa) : ''}</div></div><div class="seal" style="border-radius:2mm;font-size:8pt">Photo</div></div>
    <div class="doc"><h2>ADMISSION FORM <span class="ur" style="font-weight:700">داخلہ فارم</span></h2><div class="ex">Admission No. <b>${s.adm_no ? esc(REG.long(s.adm_no)) : '________'}</b> · Date of admission <b>${v('adm_date') || '__-__-____'}</b></div></div>
    <div class="sec"><span>1. Student</span><span class="ur">طالب علم کے کوائف</span></div>
    <div class="row c2"><div class="f"><span>Name (English)</span><b>${v('name')}</b></div><div class="f"><span class="ur">نام (اردو)</span><b class="ur">${v('name_ur')}</b></div></div>
    <div class="row c2"><div class="f"><span>Father's name (English)</span><b>${v('father_name')}</b></div><div class="f"><span class="ur">والد کا نام (اردو)</span><b class="ur">${v('father_name_ur')}</b></div></div>
    <div class="row c3"><div class="f"><span>Date of birth</span><b>${v('dob')}</b></div><div class="f"><span>B-Form / CRC No.</span><b>${s.bform ? v('bform') : esc(s.bform_status || '')}</b></div><div class="f"><span>Gender</span><b>${v('gender')}</b></div></div>
    <div class="row c3"><div class="f"><span>Religion</span><b>${v('religion')}</b></div><div class="f"><span>Mother tongue</span><b>${v('mother_tongue')}</b></div><div class="f"><span>Nationality</span><b>${v('nationality')}</b></div></div>
    <div class="row c2"><div class="tick"><span>Orphan:</span>${tick(s.orphan === 'Yes', 'Yes')}${tick(s.orphan === 'No', 'No')}</div><div class="tick"><span>Disability:</span>${tick(s.disability === 'None', 'None')}${tick(s.disability && s.disability !== 'None', 'Yes: ' + (s.disability && s.disability !== 'None' ? v('disability') : '__________'))}</div></div>
    <div class="sec"><span>2. Family and contact</span><span class="ur">خاندان اور رابطہ</span></div>
    <div class="row c2"><div class="f"><span>Father's / guardian's CNIC</span><b>${s.father_cnic ? v('father_cnic') : esc(s.father_cnic_status || '')}</b></div><div class="f"><span>Guardian and relation (if not father)</span><b>${v('guardian_name')}${s.guardian_relation ? ' (' + v('guardian_relation') + ')' : ''}</b></div></div>
    <div class="row c2"><div class="f"><span>Occupation</span><b>${v('occupation')}</b></div><div class="f"><span>Mobile No. (WhatsApp)</span><b>${v('mobile')}</b></div></div>
    <div class="row"><div class="f"><span>Home address (village / mohalla, union council)</span><b>${v('address')}${s.uc ? ', UC ' + v('uc') : ''}</b></div></div>
    <div class="row c2"><div class="f"><span>Distance from school (km)</span><b>${v('distance_km')}</b></div><div class="f"><span>Mother's name (optional)</span><b>${v('mother_name')}</b></div></div>
    <div class="sec"><span>3. Previous schooling</span><span class="ur">سابقہ تعلیم</span></div>
    <div class="row"><div class="tick">${PREV_TYPES.map(t => tick(s.prev_type === t, t)).join('')}</div></div>
    <div class="row c21"><div class="f"><span>Name of previous school</span><b>${v('prev_school')}</b></div><div class="f"><span>EMIS code (if government)</span><b>${v('prev_emis')}</b></div></div>
    <div class="row c3"><div class="f"><span>Class passed</span><b>${v('prev_class_passed')}</b></div><div class="f"><span>SLC No.</span><b>${v('prev_slc_no')}</b></div><div class="f"><span>SLC date</span><b>${v('prev_slc_date')}</b></div></div>
    <div class="sec"><span>4. Admission</span><span class="ur">داخلہ</span></div>
    <div class="row c3"><div class="f"><span>Class</span><b>${v('class')}</b></div><div class="f"><span>Group / electives (IX–XII)</span><b>${v('group')}</b></div><div class="f"><span>Section / Roll No.</span><b>${v('section')}${s.roll_no ? ' / ' + v('roll_no') : ''}</b></div></div>
    <div class="row"><div class="tick"><span>Documents:</span>${DOCS.map(x => tick((s.docs || '').includes(x), x)).join('')}</div></div>
    <div class="sec"><span>5. Declaration of parent / guardian</span><span class="ur">اقرار نامہ</span></div>
    <div class="note">I certify that the date of birth and other particulars given above are correct. I undertake that my child will follow the rules of the school. I consent to the school keeping my child's record in its register, including the digital register of the District Education Office, for school and departmental purposes only.</div>
    <div class="note ur" style="font-size:11pt">میں تصدیق کرتا/کرتی ہوں کہ درج بالا کوائف درست ہیں۔ میں سکول کے قواعد کی پابندی کا اقرار کرتا/کرتی ہوں اور سکول کو اپنے بچے کا ریکارڈ ضلعی ڈیجیٹل رجسٹر میں محفوظ رکھنے کی اجازت دیتا/دیتی ہوں۔</div>
    <div class="sig"><div>Signature / thumb of parent</div><div>Date</div><div>Head of institution</div></div>
    <div class="foot"><span>Entered in the admission register and the District School Data System${s.created_by ? ' by ' + esc(s.created_by) + ' on ' + esc(dmy((s.created_on || '').slice(0, 10))) : ''}</span><span>${esc(i.name)}</span></div>
  </section>`;
};
BIND.sprint = () => { };

/* ---------- v4M.10 school leaving certificate (A4 PDF with counterfoil) ---------- */
const SLC_CONDUCT = ['Excellent', 'Good', 'Satisfactory'];
const SLCP = {
  left(adm_no) { return ((REG.get() || {}).left || []).find(x => x.adm_no === adm_no); },
  numbered(s) { return /^\d/.test(String(s.slc_no || '')); },
  /** whole numbers in words (thousand / hundred) */
  num(n) {
    const o = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const t = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const two = x => x < 20 ? o[x] : t[Math.floor(x / 10)] + (x % 10 ? '-' + o[x % 10] : '');
    const three = x => (x >= 100 ? o[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' and ' : '') : '') + (x % 100 || x < 100 ? two(x % 100) : '');
    return n >= 1000 ? o[Math.floor(n / 1000)] + ' Thousand' + (n % 1000 ? (n % 1000 < 100 ? ' and ' : ' ') + three(n % 1000) : '') : three(n);
  },
  /** 2013-01-15 -> Fifteenth January, Two Thousand and Thirteen */
  dateWords(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); if (!m) return '';
    const ord = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth', 'Eighteenth', 'Nineteenth', 'Twentieth',
      'Twenty-first', 'Twenty-second', 'Twenty-third', 'Twenty-fourth', 'Twenty-fifth', 'Twenty-sixth', 'Twenty-seventh', 'Twenty-eighth', 'Twenty-ninth', 'Thirtieth', 'Thirty-first'];
    const mon = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return `${ord[+m[3]]} ${mon[+m[2] - 1]}, ${SLCP.num(+m[1])}`;
  },
  reason(s) { return s.left_reason === 'Transferred to another school' && (s.left_to_school || s.left_detail) ? 'Transferred to ' + (s.left_to_school || s.left_detail) : s.left_reason + (s.left_detail && s.left_reason !== 'Transferred to another school' ? ' (' + s.left_detail + ')' : ''); },
  /** the certificate. dup: a copy printed on a later day than the original */
  async pdf(s, ins, dup) {
    const d = await PDFK.doc(false), W = d.internal.pageSize.getWidth(), L = 14, R = W - 14, today_ = dmy(today());
    const T = v => PDFK.t(v == null ? '' : v), bold = (z, sz) => { d.setFont('helvetica', z ? 'bold' : 'normal'); if (sz) d.setFontSize(sz); };
    const cls = s.left_class || s.class || '', no = s.slc_no, first = dmy(s.slc_printed_on || today());
    // --- counterfoil (kept by the school)
    bold(true, 9.5); d.text('COUNTERFOIL  (kept in the school record)', L, 13);
    bold(false, 8.5); d.text(T(ins.name + ' · EMIS ' + S.emis), R, 13, { align: 'right' });
    const cf = [['SLC No.', no + (dup ? '  (DUPLICATE, copy ' + (s.slc_copies || 2) + ')' : '')], ['Date of issue', dup ? today_ + ' (original ' + first + ')' : first], ['Admission No.', REG.num(s.adm_no)],
      ['Name', s.name], ['Father\'s name', s.father_name], ['Date of birth', dmy(s.dob)], ['Class at leaving', cls + secPart(s.section)], ['Date of leaving', dmy(s.left_date)], ['Reason', SLCP.reason(s)], ['Conduct', s.slc_conduct]];
    let y = 20; bold(false, 8.5);
    cf.forEach(([k, v], i) => { const x = i % 2 ? W / 2 + 2 : L; if (i % 2 === 0 && i) y += 5.6; d.setTextColor(90); d.text(T(k), x, y); d.setTextColor(0); bold(true); d.text(d.splitTextToSize(T(v), 58)[0] || '', x + 30, y); bold(false); });
    y += 10; d.setDrawColor(120); d.setLineWidth(0.2);
    d.text('Received by (name, relation, CNIC, signature):', L, y); d.line(L + 72, y + 0.8, R - 62, y + 0.8); d.text('Head:', R - 58, y); d.line(R - 48, y + 0.8, R, y + 0.8);
    y += 7; d.setLineDashPattern([1.5, 1.2], 0); d.line(6, y, W - 6, y); d.setLineDashPattern([], 0); bold(false, 7); d.setTextColor(120); d.text('cut here', W / 2, y - 1, { align: 'center' }); d.setTextColor(0);
    // --- certificate
    const top = y + 6;
    if (dup) { d.saveGraphicsState(); d.setTextColor(232); bold(true, 78); d.text('DUPLICATE', W / 2, top + 150, { align: 'center', angle: 30 }); d.restoreGraphicsState(); d.setTextColor(0); }
    bold(false, 8); d.setTextColor(80); d.text('Azad Government of the State of Jammu & Kashmir · Elementary & Secondary Education Department', W / 2, top + 4, { align: 'center' }); d.setTextColor(0);
    bold(true, 15); d.text(T(ins.name), W / 2, top + 11, { align: 'center' });
    bold(false, 8.5); d.text(T(`EMIS ${S.emis}${ins.halqa ? ' · ' + ins.halqa : ''} · District Muzaffarabad${ins.head_mobile ? ' · ' + ins.head_mobile : ''}`), W / 2, top + 16, { align: 'center' });
    d.setFillColor(15, 74, 50); d.rect(L, top + 19, R - L, 9, 'F'); d.setTextColor(255); bold(true, 12); d.text('SCHOOL LEAVING CERTIFICATE', W / 2, top + 25.2, { align: 'center' }); d.setTextColor(0);
    PDFK.ur(d, 'سکول لیونگ سرٹیفکیٹ', W / 2, top + 33, 12, 'center', true, '#0f4a32');
    y = top + 41; bold(true, 10); d.text(T('Certificate No. ' + no), L, y); d.text(T('Date of issue: ' + (dup ? today_ : first)), R, y, { align: 'right' });
    if (dup) { y += 5; bold(true, 9); d.setTextColor(180, 35, 24); d.text(T(`DUPLICATE (copy ${s.slc_copies || 2}) · original issued on ${first} · particulars as in the original`), W / 2, y, { align: 'center' }); d.setTextColor(0); }
    y += 4;
    const rows = [
      ['Name of student', s.name, s.name_ur], ['Father\'s name', s.father_name, s.father_name_ur], ['B-Form / CRC No.', s.bform || ('Not available' + (s.bform_status ? ' (' + String(s.bform_status).toLowerCase() + ')' : ''))],
      ['Date of birth (in figures)', dmy(s.dob)], ['Date of birth (in words)', SLCP.dateWords(s.dob)],
      ['Admission No. and date of admission', REG.num(s.adm_no) + (REG.split(s.adm_no).reg ? ' (' + REG.RN[REG.split(s.adm_no).reg] + ' register)' : '') + '  ·  ' + dmy(s.adm_date)],
      ['Class at admission', s.slc_adm_class || ''], ['Class at the time of leaving', cls + secPart(s.section)], ['Promoted to the next class', s.slc_promoted],
      ['Last examination passed', s.slc_last_exam || '-'], ['Date of leaving', dmy(s.left_date)], ['Reason for leaving', SLCP.reason(s)],
      ['School dues', s.slc_dues === 'Not cleared' ? 'Not cleared' : 'Cleared'], ['Conduct', s.slc_conduct]
    ].filter(r => r[0] !== 'Class at admission' || r[1]);
    const c1 = 68; d.setDrawColor(170); d.setLineWidth(0.25);
    rows.forEach(([k, v, u]) => {
      const lines = d.splitTextToSize(T(v), R - L - c1 - 4), h = Math.max(7.6, lines.length * 4.6 + 3.2) + (u ? 6 : 0);
      d.rect(L, y, R - L, h); d.line(L + c1, y, L + c1, y + h);
      bold(false, 9.5); d.setTextColor(70); d.text(T(k), L + 2, y + 5); d.setTextColor(0);
      bold(true, 10.5); d.text(lines, L + c1 + 2.5, y + 5.2);
      if (u) PDFK.ur(d, u, R - 2.5, y + lines.length * 4.6 + 5.6, 11.5, 'right', true);
      y += h;
    });
    y += 6; bold(false, 9.5);
    d.text(d.splitTextToSize('Certified that the particulars above are correct as recorded in the Admission and Withdrawal Register of this institution.', R - L), L, y);
    y += 6; y += PDFK.urPara(d, 'تصدیق کی جاتی ہے کہ مندرجہ بالا کوائف اس ادارے کے رجسٹر داخلہ و خارج کے مطابق درست ہیں۔', L, y, R - L, 10.5);
    y += 8; const sy = Math.max(y, 248);
    d.setLineDashPattern([1, 1], 0); d.setDrawColor(150); d.rect(L + 32, sy - 4, 34, 24); d.setLineDashPattern([], 0); bold(false, 8); d.setTextColor(120); d.text('Seal', L + 49, sy + 9, { align: 'center' }); d.setTextColor(0);
    PDFK.qr(d, `SLC ${no} | EMIS ${S.emis} | Adm ${REG.num(s.adm_no)} | DOB ${dmy(s.dob)}${dup ? ' | DUPLICATE' : ''}`, L, sy - 4, 24);
    d.setDrawColor(60); d.line(R - 62, sy + 12, R, sy + 12); bold(true, 9.5); d.text('Head of Institution', R - 31, sy + 16.5, { align: 'center' });
    bold(false, 8.5); d.text(T(ins.head_name || ''), R - 31, sy + 21, { align: 'center' });
    bold(false, 7); d.setTextColor(100);
    d.text(T('A government school of District Muzaffarabad can admit this student in the School Data app with the SLC No., this school\'s EMIS code and the date of birth.'), W / 2, 290, { align: 'center' });
    d.setTextColor(0);
    await PDFK.save(d, `SLC_${no}_${s.name}${dup ? '_DUPLICATE' : ''}`);
  }
};
V.slcp = arg => {
  const s = SLCP.left(arg.adm_no); if (!s) return '<div class="card"><p class="muted">This student is not among those who left on this phone. Open Students → More → Students who left.</p></div>';
  if (s.left_reason === 'Death') return '<div class="card"><h2>School leaving certificate</h2><p class="muted">No leaving certificate is issued when the reason for leaving is death.</p></div>';
  const done = !!s.slc_printed_on, later = done && today() > s.slc_printed_on;
  const head = `<p class="muted"><b>${esc(s.name)}</b> ${rel(s.gender)} ${esc(s.father_name)} · Adm. ${esc(REG.show(s.adm_no))} · left class ${esc(s.left_class || s.class)} on ${esc(dmy(s.left_date))}</p>`;
  if (done) return `<div class="card"><h2>School leaving certificate</h2>${head}
    <div class="msg ${later ? 'w' : 'n'}">Certificate No. <b>${esc(s.slc_no)}</b> was issued on ${esc(dmy(s.slc_printed_on))}. ${later ? 'A copy printed now is marked <b>DUPLICATE</b> and carries the same particulars.' : 'Printing again today gives the same certificate (not a duplicate).'}</div>
    <div class="list"><div class="it"><div class="grow">Promoted to the next class<div class="sub">${esc(s.slc_promoted)}</div></div></div><div class="it"><div class="grow">Last examination passed<div class="sub">${esc(s.slc_last_exam || '—')}</div></div></div>
    <div class="it"><div class="grow">School dues · Conduct<div class="sub">${esc(s.slc_dues)} · ${esc(s.slc_conduct)}</div></div></div></div>
    <div class="decide"><button class="btn" id="slcgo">${later ? 'Print duplicate (PDF)' : 'Print certificate (PDF)'}</button></div></div>`;
  const prom = s.left_reason === 'Passed out' ? 'Not applicable' : '';
  return `<form id="slcf" class="card" autocomplete="off"><h2>School leaving certificate</h2>${head}
    ${SLCP.numbered(s) ? `<div class="msg n">Certificate No. <b>${esc(s.slc_no)}</b> (given when the leaving was recorded).</div>` : `<div class="msg n">The next certificate number of the school will be given. This needs internet.</div>`}
    <p class="muted">These particulars are printed once and kept: any later copy carries the same particulars and is marked DUPLICATE.</p>
    <label>Class at admission (from the paper register, if known)</label><input name="adm_class" maxlength="20" placeholder="e.g. I">
    <label>Promoted to the next class *</label><select name="promoted">${opts(['Yes', 'No', 'Not applicable'], prom, '— choose —')}</select>
    <label>Last examination passed</label><input name="last_exam" maxlength="120" placeholder="e.g. Class IV, Annual 2025-26: Passed">
    <label>School dues *</label><select name="dues">${opts(['Cleared', 'Not cleared'], 'Cleared')}</select>
    <label>Conduct *</label><select name="conduct">${opts(SLC_CONDUCT, '', '— choose —')}</select>
    <div class="decide"><button class="btn">Issue certificate (PDF)</button></div></form>`;
};
BIND.slcp = arg => {
  const s0 = SLCP.left(arg.adm_no); if (!s0) return;
  const run = async (p, btn) => {
    if (btn) btn.disabled = true;
    try {
      const s = SLCP.left(arg.adm_no), ins = inst(), day = today(); let rec = null, sent = false;
      if (navigator.onLine) {
        try { const j = await api('issueSlc', Object.assign({ emis: S.emis, adm_no: s.adm_no, printed_on: day }, p)); if (!j.ok) { toast(j.error || 'Not accepted'); return; } rec = j; sent = true; }
        catch (e) { rec = null; }
      }
      if (!rec) {   // no internet: only a certificate that already has its number can be printed; the copy is recorded when the phone is online
        if (!SLCP.numbered(s)) { toast('The certificate number needs internet. Try again when online.'); return; }
        rec = s.slc_printed_on ? { slc_copies: String(day > s.slc_printed_on ? (Number(s.slc_copies) || 1) + 1 : (s.slc_copies || '1')) }
          : { slc_conduct: p.conduct, slc_promoted: p.promoted, slc_last_exam: p.last_exam, slc_dues: p.dues, slc_adm_class: p.adm_class, slc_printed_on: day, slc_copies: '1' };
      }
      const r = REG.get(); const t = (r.left || []).find(x => x.adm_no === s.adm_no); Object.keys(rec).forEach(k => { if (/^slc_/.test(k)) t[k] = rec[k]; }); REG.set(r);
      if (!sent) queue('issueSlc', Object.assign({ emis: S.emis, adm_no: s.adm_no, printed_on: day }, p), 'Leaving certificate: ' + REG.show(s.adm_no));
      toast('Making the certificate…');
      await SLCP.pdf(t, ins, Number(t.slc_copies) > 1);
      render();
    } catch (e) { toast(e.message || String(e)); }
    finally { if (btn) btn.disabled = false; }
  };
  const go1 = $('#slcgo'); if (go1) go1.onclick = () => run({}, go1);
  const f = $('#slcf'); if (!f) return;
  f.onsubmit = e => {
    e.preventDefault(); const q = n => f.querySelector(`[name="${n}"]`).value.trim();
    if (!q('promoted')) return toast('Say whether the student was promoted to the next class');
    if (!q('conduct')) return toast('Choose the conduct');
    run({ adm_class: q('adm_class'), promoted: q('promoted'), last_exam: q('last_exam'), dues: q('dues'), conduct: q('conduct') }, f.querySelector('button'));
  };
};
