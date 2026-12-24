/* v4Q: CHECK BEFORE SENDING and SENT CONFIRMATION (DEO decisions 19-12-2026).
   REVIEW: after each data entry the school sees what it entered, in plain words, on one sheet, and chooses
     "Correct it" (back to the form, nothing kept) or "Send" (kept on the phone and sent as before).
   SENT: every entry the server has received is listed with the time it was saved and the time the server
     received it (Settings › Sent entries, or tap the "Up to date" label in the header). */
'use strict';

/* ---------- the sheet itself (one in-app box, no browser pop-up) ---------- */
const SHEET = (() => {
  let open = null;
  function show({ title, ur, sub, body, ok, cancel }) {
    return new Promise(res => {
      if (open) open(false);
      const w = document.createElement('div'); w.className = 'sheetw'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true'); w.setAttribute('aria-labelledby', 'sheett');
      w.innerHTML = `<div class="sheet"><div class="sheeth"><h2 id="sheett">${esc(title)}</h2>${ur ? `<span class="ur">${ur}</span>` : ''}</div>
        ${sub ? `<p class="sheets">${sub}</p>` : ''}<div class="sheetb">${body}</div>
        <div class="sheetf"><button class="btn alt" data-r="0">${esc(cancel || 'Correct it')}</button><button class="btn" data-r="1">${esc(ok || 'Send')}</button></div></div>`;
      const done = v => { if (!w.parentNode) return; w.remove(); document.removeEventListener('keydown', key); open = null; document.body.classList.remove('sheeton'); res(v); };
      const key = e => { if (e.key === 'Escape') done(false); };
      w.addEventListener('click', e => { if (e.target === w) done(false); const b = e.target.closest('[data-r]'); if (b) done(b.dataset.r === '1'); });
      document.addEventListener('keydown', key); document.body.appendChild(w); document.body.classList.add('sheeton'); open = done;
      setTimeout(() => { const b = w.querySelector('[data-r="1"]'); if (b) b.focus(); }, 30);
    });
  }
  return { show, close: () => open && open(false) };
})();

/* ---------- what each entry looks like in plain words ---------- */
const REVIEW = (() => {
  const ACTIONS = { saveEnrolment: 1, saveFees: 1, saveFeeOpening: 1, saveDeposit: 1, saveResults: 1, saveEmployee: 1, saveFamily: 1, updateHead: 1, saveFacilities: 1, saveStudent: 1,
    withdrawStudent: 1, saveTeacherAttendance: 1, saveStudentAttendance: 1, saveMarks: 1, saveResultDecisions: 1, saveSMCMember: 1, saveSMCMeeting: 1, saveCommunityTeacher: 1, saveChallan: 1, depositChallan: 1, saveChoices: 1 };
  const L = { adm_no: 'Admission No.', adm_date: 'Date of admission', dob: 'Date of birth', cnic: 'CNIC', bform: 'B-Form No.', father_cnic: 'Father’s CNIC', father_name: 'Father’s name',
    name_ur: 'Name in Urdu', father_name_ur: 'Father’s name in Urdu', bps: 'BPS', post_bps: 'Post BPS', own_bps: 'Own BPS', personal_bps: 'Personal BPS', own_designation: 'Own job title',
    designation: 'Post occupied', first_appt_date: 'First appointment', first_designation: 'First appointed as', first_bps: 'First BPS', joined_on: 'Joined this institution',
    appt_mode: 'Mode of appointment', prof_qualification: 'Professional qualification', personnel_no: 'Personnel No.', service_status: 'Employment status', mobile: 'Mobile',
    head_name: 'Head’s name', head_mobile: 'Head’s mobile', focal_name: 'Focal person', focal_designation: 'Focal person’s designation', focal_mobile: 'Focal person’s mobile',
    left_date: 'Date of leaving', left_reason: 'Reason for leaving', left_detail: 'Detail', issue_slc: 'Leaving certificate', challan_no: 'Challan No.', challan_date: 'Challan date',
    bank_branch: 'Bank branch', txn_no: 'Transaction No.', deposit_date: 'Date deposited', annual_fund: 'Annual fund', term_from: 'Term from', term_to: 'Term to',
    bform_status: 'B-Form (why none)', father_cnic_status: 'Father’s CNIC (why none)', prev_school: 'Previous school', prev_class_passed: 'Class passed' };
  const HIDE = /^(emis|id|key|client_id|device_time|_.*|mode|force|student_id|status|created_.*|updated_.*|missing|verified.*|record_state|sverif.*|verify_basis)$/;
  const lab = k => L[k] || (k.charAt(0).toUpperCase() + k.slice(1)).replace(/_/g, ' ');
  const val = (k, v) => { if (v === true) return 'Yes'; if (v === false) return 'No'; const s = String(v == null ? '' : v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return dmy(s); if (/^\d{4}-\d{2}$/.test(s) && typeof monthLabel === 'function') return monthLabel(s); return s; };
  const kv = (o, only) => { const ks = (only || Object.keys(o || {})).filter(k => !HIDE.test(k) && o[k] !== '' && o[k] != null && typeof o[k] !== 'object');
    return ks.length ? `<div class="kv2">${ks.map(k => `<b>${esc(lab(k))}</b><span>${esc(val(k, o[k]))}</span>`).join('')}</div>` : '<p class="muted">Nothing filled in.</p>'; };
  const table = (head, rows) => `<div class="scroll"><table class="rvt"><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map((c, i) => `<td${i && typeof c === 'number' ? ' class="num"' : ''}>${esc(c == null ? '' : c)}</td>`).join('')}</tr>`).join('')}</table></div>`;
  const kid = a => { try { const s = (typeof REG !== 'undefined' ? REG.students() : []).find(x => x.adm_no === a); return s ? nameCase(s.name) + ' (' + a + ')' : a; } catch (e) { return a; } };
  const emp = c => { const e = ((D() || {}).employees || []).find(x => x.cnic === c); return e ? nameCase(e.name) : c; };
  const n = v => Number(v) || 0;
  const F = {
    saveEnrolment: p => { const t = p.rows.reduce((a, r) => a + n(r.boys) + n(r.girls), 0);
      return `<p><b>${esc(monthLabel(p.month))}</b>: ${t} students in ${p.rows.length} classes.</p>` + table(['Class', 'Boys', 'Girls', 'Total', 'New admissions', '1989 refugees'],
        p.rows.map(r => [r.class, n(r.boys), n(r.girls), n(r.boys) + n(r.girls), n(r.new_admissions), n(r.refugees)]).concat([['Total', p.rows.reduce((a, r) => a + n(r.boys), 0), p.rows.reduce((a, r) => a + n(r.girls), 0), t, p.rows.reduce((a, r) => a + n(r.new_admissions), 0), p.rows.reduce((a, r) => a + n(r.refugees), 0)]])); },
    saveFees: p => { let ex = {}; try { ex = expected(D(), p.month).ex || {}; } catch (e) { }
      const H = { tuition: 'Tuition fee', admission: 'Admission fee', annual_fund: 'Annual fund', scout_fund: 'Scout fund' };
      return `<p><b>${esc(monthLabel(p.month))}</b></p>` + table(['Fee', 'Expected (Rs)', 'Collected (Rs)'], p.rows.map(r => [H[r.fee_head] || r.fee_head, ex[r.fee_head] == null ? '' : n(ex[r.fee_head]), n(r.collected)]))
        + (p.remark ? `<p>Reason: ${esc(p.remark)}</p>` : ''); },
    saveDeposit: p => kv(p.deposit, ['month', 'account', 'challan_no', 'challan_date', 'bank_branch', 'amount', 'remark']),
    saveResults: p => `<p><b>${esc(p.exam)}</b>, Class ${esc(p.class)}${p.group ? ' ' + esc(p.group) : ''}</p>` + table(['Subject', 'A+', 'A', 'B', 'C', 'D', 'E', 'F', 'Appeared'],
      p.rows.map(r => [r.subject, n(r.aplus), n(r.a), n(r.b), n(r.c), n(r.d), n(r.e), n(r.f), ['aplus', 'a', 'b', 'c', 'd', 'e', 'f'].reduce((s, k) => s + n(r[k]), 0)])),
    saveEmployee: p => { const e = p.employee || {};
      return kv(e, ['name', 'father_name', 'cnic', 'dob', 'personnel_no', 'own_designation', 'own_bps', 'designation', 'post_bps', 'personal_bps', 'service_status', 'first_appt_date', 'first_designation', 'first_bps', 'appt_mode', 'joined_on', 'qualification', 'prof_qualification', 'domicile', 'mobile', 'placement', 'charge_type'])
        + (Array.isArray(p.promotions) && p.promotions.length ? '<h3>Promotions and changes</h3>' + table(['Date', 'Kind', 'To', 'BPS', 'Order'], p.promotions.map(x => [val('', x.date), x.kind || 'Promotion', x.to_designation, x.to_bps, x.order_no])) : '')
        + (Array.isArray(p.postings) && p.postings.length ? '<h3>Postings</h3>' + table(['Station', 'As', 'From', 'To', 'Order'], p.postings.map(x => [x.station_name, x.designation, val('', x.from_date), x.to_date ? val('', x.to_date) : 'to date', x.order_no])) : ''); },
    saveFamily: p => `<p>${esc(emp(p.cnic))}</p>` + (p.members.length ? table(['Relation', 'Name', 'CNIC / B-Form', 'Date of birth'], p.members.map(m => [m.relation, m.name, m.id_no, val('', m.dob)])) : '<p>No family members (details removed).</p>')
      + (p.emergency && p.emergency.mobile ? `<p>Emergency contact: ${esc(p.emergency.name)} (${esc(p.emergency.relation)}), ${esc(p.emergency.mobile)}</p>` : ''),
    updateHead: p => kv(p),
    saveFacilities: p => { const d = p.data || {};
      return kv(d, ['building_status', 'built_by', 'year_built', 'construction', 'condition', 'classrooms', 'classrooms_usable', 'classrooms_dangerous', 'electricity', 'water', 'water_source', 'toilets_usable', 'boundary_wall', 'playground', 'desks_u', 'desks_r', 'computers_working'])
        + `<p class="muted">${Object.keys(d).filter(k => d[k] !== '').length} details filled in${p.gps && p.gps.lat ? '; location recorded (±' + Math.round(p.gps.acc || 0) + ' m)' : ''}.</p>`; },
    saveStudent: p => `<p>${p.mode === 'new' ? 'New admission' : 'Changes to the record'}</p>` + kv(p.student, ['adm_no', 'adm_date', 'name', 'name_ur', 'father_name', 'gender', 'dob', 'class', 'section', 'roll_no', 'bform', 'bform_status', 'father_cnic', 'father_cnic_status', 'mobile', 'religion', 'address', 'orphan', 'disability', 'refugee', 'prev_school', 'prev_class_passed']),
    withdrawStudent: p => `<p>${esc(kid(p.adm_no))}</p>` + kv(p, ['left_date', 'left_reason', 'left_detail', 'left_to_school', 'issue_slc']),
    saveTeacherAttendance: p => { const c = s => p.rows.filter(r => r.status === s).length;
      return `<p><b>${esc(dmy(p.date))}</b>: ${c('Present')} present, ${c('Absent')} absent, ${c('Leave')} on leave, ${c('On duty')} on duty${c('Half leave') ? ', ' + c('Half leave') + ' half leave' : ''}.</p>`
        + table(['Name', 'Status', 'Arrival', 'Departure'], p.rows.map(r => [emp(r.cnic), r.status + (r.leave_type ? ' (' + r.leave_type + ')' : ''), r.arrival || '', r.departure || ''])); },
    saveStudentAttendance: p => `<p><b>${esc(dmy(p.date))}</b>, Class ${esc(p.class)}${p.section ? '-' + esc(p.section) : ''}: ${p.absent.length} absent, ${p.leave.length} on leave${(p.half || []).length ? ', ' + p.half.length + ' half day' : ''}; everyone else present.</p>`
      + (p.absent.length ? `<p><b>Absent:</b> ${p.absent.map(kid).map(esc).join(', ')}</p>` : '') + (p.leave.length ? `<p><b>Leave:</b> ${p.leave.map(kid).map(esc).join(', ')}</p>` : '') + ((p.half || []).length ? `<p><b>Half day:</b> ${p.half.map(kid).map(esc).join(', ')}</p>` : ''),
    // v4Q.2: graded areas (co-curricular activities etc.) use A–D, where A is a grade, not "absent"
    saveMarks: p => { const g = p.kind === 'grade';
      return `<p><b>${esc(p.subject)}</b> (${g ? 'grade A, B, C or D' : 'out of ' + esc(p.max)}), Class ${esc(p.class)}${p.section ? '-' + esc(p.section) : ''}, ${esc(p.exam)}</p>`
        + table(['Student', g ? 'Grade' : 'Marks'], p.rows.map(r => [kid(r.adm_no), 't' in r ? (r.t === 'A' ? 'Absent' : `theory ${r.t || '–'} + practical ${r.p || '–'}${r.v !== '' ? ' = ' + r.v : ' (result waits for both)'}`) : r.v === '' ? '(cleared)' : !g && r.v === 'A' ? 'Absent' : r.v])); },
    saveMarksMany: p => p.parts.map(x => F.saveMarks(x)).join(''),
    // v4R: subject choices of a class-section
    saveChoices: p => `<p>Class <b>${esc(p.class)}${p.section ? '-' + esc(p.section) : ''}</b>${p.group ? ' · ' + esc(p.group) : ''} · session ${esc(p.session)}</p>` + table(['Student', 'Elective subjects'], p.rows.map(r => [kid(r.adm_no), (r.subjects || []).join(', ') || '(none)'])),
    saveResultDecisions: p => `<p>${esc(p.exam)}, Class ${esc(p.class)}</p>` + table(['Student', 'Decision', 'Remarks'], p.rows.map(r => [kid(r.adm_no), r.decision || '', r.remark || r.remarks || ''])),
    saveSMCMember: p => p.remove ? '<p>This member is marked as former.</p>' : kv(p.member),
    saveSMCMeeting: p => kv(p.meeting),
    saveCommunityTeacher: p => kv(p.teacher),
    saveChallan: p => { const c = p.challan; return `<p>Challan <b>${esc(c.no)}</b> for ${c.months.map(m => monthLabel(m)).map(esc).join(', ')}: <b>Rs ${n(c.total).toLocaleString('en-US')}</b></p>`; },
    depositChallan: p => kv(p)
  };
  function wants(action) { return !!ACTIONS[action] || action === 'saveMarksMany'; }
  async function ask(action, payload, label) {
    let body = ''; try { body = (F[action] || (q => kv(q)))(payload); } catch (e) { body = kv(payload); }
    return SHEET.show({ title: 'Check before sending', ur: 'بھیجنے سے پہلے دیکھ لیں', sub: esc(label || ''), body,
      ok: navigator.onLine ? 'Send' : 'Save on phone', cancel: 'Correct it' });
  }
  return { wants, ask };
})();

/* ---------- sent confirmation ---------- */
const SENT = (() => {
  const all = () => LS.get('sent_log', []);
  function record(item, x) {
    const l = all(); l.push({ id: item.client_id, label: item.label || item.action, action: item.action, saved: item.ts, sent: new Date().toISOString(), ref: (x && x.ref) || '', dup: !!(x && x.duplicate), emis: (item.payload && item.payload.emis) || '' });
    LS.set('sent_log', l.slice(-200));
  }
  const last = () => { const l = all(); return l.length ? l[l.length - 1] : null; };
  const hm = iso => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const day = iso => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return { record, all, last, hm, day };
})();
V.sent = () => {
  const ob = outbox(), l = SENT.all().slice().reverse(), errs = LS.get('errors', []);
  const groups = {}; l.forEach(x => { const d = SENT.day(x.sent); (groups[d] = groups[d] || []).push(x); });
  return `<div class="card"><h2>Sent entries</h2><div class="ur">بھیجا گیا ڈیٹا</div>
    <p class="muted">Every entry made on this phone, with the time it was saved and the time the server received it. An entry listed under “Received” is safe: there is no need to enter it again.</p>
    ${ob.length ? `<h3>Waiting to be sent (${ob.length})</h3><div class="list">${ob.map(o => `<div class="it"><div class="grow"><b>${esc(o.label || o.action)}</b><div class="sub">Saved on this phone ${esc(SENT.day(o.ts))}, ${esc(SENT.hm(o.ts))} · ${navigator.onLine ? 'will be sent in a moment' : 'will be sent when internet is available'}</div></div><span class="badge n">Waiting</span></div>`).join('')}</div>` : `<div class="msg o">Nothing is waiting: everything entered on this phone has reached the server.</div>`}
    ${errs.length ? `<h3>Not accepted (${errs.length})</h3><div class="list">${errs.slice(-10).reverse().map(x => `<div class="it"><div class="grow"><b>${esc(x.label)}</b><div class="sub">${esc(x.error)}</div></div><span class="badge b">Not accepted</span></div>`).join('')}</div><p class="muted">Correct these and save them again.</p>` : ''}
    ${l.length ? Object.keys(groups).map(d => `<h3>Received · ${esc(d)}</h3><div class="list">${groups[d].map(x => `<div class="it"><div class="grow"><b>${esc(x.label)}</b><div class="sub">Saved ${esc(SENT.hm(x.saved))} · received by the server ${esc(SENT.hm(x.sent))}${x.dup ? ' · had already arrived (sent twice, kept once)' : ''}</div></div><span class="badge o">Received ✓</span></div>`).join('')}</div>`).join('') : '<p class="muted">No entry has been sent from this phone yet.</p>'}</div>`;
};
