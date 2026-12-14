/* =====================================================================
   VERIFIERS AND SUBSTANTIVE VERIFICATION (v4N.8)
   The DEO nominates verifiers and gives each a login for the schools assigned to it (only the DEO's own login can).
   A verifier opens each staff record already verified by the supervising officer, checks it against the service book and
   marks it "Substantively verified", or returns it to the school with the reason. A later change to the service particulars
   sends it back to tentative. Staff service cards are printed only for substantively verified records.
   ===================================================================== */
const SV = {
  CHECKS: [['book', 'Service book seen'], ['dob', 'Date of birth as on the SSC certificate'], ['appt', 'Order of first appointment'], ['orders', 'Orders of every promotion, upgradation and transfer']],
  can: () => role() === 'VERIFIER' || role() === 'DEO_OFFICE',
  /** status line on every employee record, and the verification panel for a verifier or the DEO office */
  box(e) {
    if (!e || !e.cnic) return '';
    const sub = e.verified === 'Verified' && e.verify_basis === 'Substantive';
    const line = sub ? `<div class="msg o"><b>Substantively verified</b> against the service book${e.sverified_by ? ' by ' + esc(String(e.sverified_by)) : ''}${e.sverified_on ? ' on ' + esc(dmy(String(e.sverified_on).slice(0, 10))) : ''}.</div>`
      : e.verified === 'Verified' && e.sverify_remark && /^Changed after/.test(e.sverify_remark) ? `<div class="msg w">${esc(e.sverify_remark)}: to be verified against the service book again.</div>` : '';
    if (sub || !SV.can() || e.verified !== 'Verified') return line;
    if ((e.missing || []).length) return line + (role() === 'VERIFIER' ? '<div class="msg w">The record is not complete (see above), so it cannot be verified against the service book yet.</div>' : '');
    return line + `<div class="card svbox" id="svbox"><h3>Verify against the service book</h3>
      <p class="muted">Tick each check only after seeing the document. "Verify" marks the record substantively verified in your name; "Return" sends it back to the school with your reason.</p>
      ${SV.CHECKS.map(([k, l]) => `<label class="chk"><input type="checkbox" class="svck" data-k="${k}"> ${esc(l)}</label>`).join('')}
      <label>Remarks (required when returning)</label><input id="svrm" maxlength="300">
      <div class="actrow"><button type="button" class="btn" style="background:var(--ok)" onclick="SV.decide('${esc(e.cnic)}','verify')">Verify</button><button type="button" class="btn warn" onclick="SV.decide('${esc(e.cnic)}','return')">Return to the school</button></div></div>`;
  },
  decide(cnic, decision) {
    const checks = {}; document.querySelectorAll('.svck').forEach(c => { if (c.checked) checks[c.dataset.k] = 1; });
    const remark = ($('#svrm') || {}).value || '';
    if (decision === 'verify' && SV.CHECKS.some(([k]) => !checks[k])) return toast('Tick every check before verifying');
    if (decision === 'return' && !remark.trim()) return toast('Write the reason for returning it');
    queue('verifySubstantive', { emis: S.emis, cnic, decision, checks, remark }, (decision === 'verify' ? 'Substantively verified: ' : 'Returned to the school: ') + cnic);
    const d = D(), e = d && (d.employees || []).find(x => x.cnic === cnic);
    if (e) { if (decision === 'verify') Object.assign(e, { verify_basis: 'Substantive', sverified_by: S.user.name, sverified_on: new Date().toISOString().slice(0, 10) }); else Object.assign(e, { verified: 'Returned: ' + remark, verify_basis: '' }); saveD(d); }
    if (S.vq) S.vq.forEach(s => { s.ready = s.ready.filter(x => x.cnic !== cnic); if (decision === 'verify' && s.emis === S.emis) s.done++; });
    toast(decision === 'verify' ? 'Verified' : 'Returned to the school');
    if (role() === 'VERIFIER') { S.stack = []; jump('verify'); } else back();
  },
  /** a verifier opens one record: the school's data is downloaded first if this phone does not have it */
  async open(emis, cnic) {
    S.emis = emis; LS.set('emis', emis);
    if (!D()) { if (!navigator.onLine) return toast('Connect to the internet to open this school once'); toast('Opening the school’s records…'); await refreshInst(true); if (!D()) return toast('Could not open the school’s records. Try again.'); }
    go('emp', { cnic });
  }
};
window.SV = SV;

/* ---------- the verifier's list ---------- */
V.verify = () => {
  const q = S.vq;
  if (!q) return `<div class="card"><h2>Records to verify</h2><p class="muted">${navigator.onLine ? 'Loading…' : 'Connect to the internet to load the list.'}</p></div>`;
  const total = q.reduce((a, s) => a + s.ready.length, 0), done = q.reduce((a, s) => a + s.done, 0);
  return `<div class="card"><h2>Records to verify</h2>
    <p class="muted">${q.length} school${q.length === 1 ? '' : 's'} assigned. ${total} record${total === 1 ? '' : 's'} ready for verification against the service book; ${done} verified so far. A record comes here after the supervising officer has verified it and it is complete.</p></div>
    ${q.map(s => `<div class="card"><h3>${esc(nameCase(s.name))}</h3><div class="sub">${esc(s.level)} · ${esc(s.emis)}${s.halqa ? ' · ' + esc(s.halqa) : ''} · staff ${s.staff}, verified ${s.done}, ready ${s.ready.length}, not ready yet ${s.waiting}</div>
      <div class="list">${s.ready.map(e => `<div class="it tap" onclick="SV.open('${esc(s.emis)}','${esc(e.cnic)}')"><div class="grow"><b>${esc(e.name)}</b><div class="sub">${esc(e.designation || '')} · ${esc(e.cnic)}${e.remark ? ' · ' + esc(e.remark) : ''}</div></div><span class="chev">›</span></div>`).join('') || '<p class="muted">Nothing ready in this school.</p>'}</div></div>`).join('')}`;
};
BIND.verify = () => {
  if (!navigator.onLine) return;
  api('verifierQueue', {}, 60000).then(j => { if (j.ok) { const was = !S.vq; S.vq = j.schools; if (S.view === 'verify' && (was || true)) { const a = $('#app'); if (a) { a.innerHTML = V.verify(); } } } else toast(j.error || 'Could not load the list'); }).catch(e => toast(e.message));
};

/* ---------- the DEO: verifier logins ---------- */
V.verifiers = () => {
  const list = S.vlist, f = S.vform;
  const insts = ((S.boot && S.boot.institutions) || []).filter(i => i.level && i.level !== 'Office');
  if (f) {
    const halqas = [...new Set(insts.map(i => i.halqa).filter(Boolean))].sort(), levels = ['Higher Secondary', 'High', 'Middle', 'Primary'].filter(l => insts.some(i => i.level === l));
    const shown = insts.filter(i => (!S.vfH || i.halqa === S.vfH) && (!S.vfL || i.level === S.vfL) && (!S.vfQ || (i.name + i.emis).toLowerCase().includes(S.vfQ.toLowerCase())));
    return `<div class="card"><h2>${f.code ? 'Change verifier ' + esc(f.code) : 'New verifier login'}</h2>
      <label>Name *</label><input id="vfn" value="${esc(f.name || '')}">
      <div class="row"><div><label>Designation</label><input id="vfd" value="${esc(f.designation || '')}" placeholder="e.g. Senior Headmaster"></div><div><label>Mobile</label><input id="vfm" value="${esc(f.mobile || '')}" inputmode="tel" placeholder="03XX-XXXXXXX"></div></div>
      <h3>Schools assigned (${f.schools.length})</h3>
      <div class="chips"><button class="chip ${!S.vfH ? 'on' : ''}" onclick="S.vfH='';render()">All Halqas</button>${halqas.map(h => `<button class="chip ${S.vfH === h ? 'on' : ''}" onclick="S.vfH='${esc(h)}';render()">${esc(h)}</button>`).join('')}</div>
      <div class="chips"><button class="chip ${!S.vfL ? 'on' : ''}" onclick="S.vfL='';render()">All levels</button>${levels.map(l => `<button class="chip ${S.vfL === l ? 'on' : ''}" onclick="S.vfL='${esc(l)}';render()">${esc(l)}</button>`).join('')}</div>
      <input id="vfq" placeholder="Search school or EMIS" value="${esc(S.vfQ || '')}">
      <div class="actrow"><button type="button" class="btn alt" id="vfall">Tick all ${shown.length} shown</button><button type="button" class="btn alt" id="vfnone">Untick all shown</button></div>
      <div class="list" style="max-height:420px;overflow:auto">${shown.map(i => `<label class="it chk"><input type="checkbox" class="vfs" data-e="${esc(i.emis)}" ${f.schools.includes(i.emis) ? 'checked' : ''}><div class="grow"><b>${esc(nameCase(i.name))}</b><div class="sub">${esc(i.level)} · ${esc(i.emis)}${i.halqa ? ' · ' + esc(i.halqa) : ''}</div></div></label>`).join('') || '<p class="muted">No school matches.</p>'}</div>
      <div class="decide"><button class="btn" id="vfsave">${f.code ? 'Save changes' : 'Create login'}</button><button class="btn alt" onclick="S.vform=null;render()">Cancel</button></div></div>`;
  }
  return `<div class="card"><h2>Verifier logins</h2>
    <p class="muted">Verifiers check staff records against the service books of the schools assigned to them and mark them substantively verified; staff service cards need this. Only the District Education Officer's own login can create, change or switch off these logins. A new login's PIN is shown once: give it to the verifier in person.</p>
    ${S.vpin ? `<div class="msg o"><b>${esc(S.vpin.code)}</b>: PIN <b style="font-size:1.25em;letter-spacing:.12em">${esc(S.vpin.pin)}</b>. Note it now; it will not be shown again. <button class="btn alt" onclick="S.vpin=null;render()">Done</button></div>` : ''}
    <button class="btn" onclick="S.vform={schools:[]};render()">+ New verifier login</button></div>
    <div class="card">${!list ? `<p class="muted">${navigator.onLine ? 'Loading…' : 'Connect to the internet.'}</p>` : list.length ? `<div class="list">${list.map(v => `<div class="it"><div class="grow"><b>${esc(v.name)}</b> <span class="badge ${v.status === 'Disabled' ? 'w' : 'o'}">${esc(v.status)}</span>
      <div class="sub">${esc(v.code)}${v.designation ? ' · ' + esc(v.designation) : ''}${v.mobile ? ' · ' + esc(v.mobile) : ''} · ${v.schools.length} school${v.schools.length === 1 ? '' : 's'}</div>
      <div class="actrow"><button class="btn alt" onclick="VRF.edit('${esc(v.code)}')">Change schools</button><button class="btn alt" onclick="VRF.reset('${esc(v.code)}')">New PIN</button><button class="btn ${v.status === 'Disabled' ? 'alt' : 'warn'}" onclick="VRF.status('${esc(v.code)}','${v.status === 'Disabled' ? 'Active' : 'Disabled'}')">${v.status === 'Disabled' ? 'Switch on' : 'Switch off'}</button></div></div></div>`).join('')}</div>` : '<p class="muted">No verifier logins yet.</p>'}</div>`;
};
const VRF = {
  async load() { try { const j = await api('listVerifiers', {}, 45000); if (j.ok) { S.vlist = j.verifiers; if (S.view === 'verifiers') render(); } else toast(j.error); } catch (e) { toast(e.message); } },
  edit(code) { const v = (S.vlist || []).find(x => x.code === code); if (!v) return; S.vform = { code, name: v.name, designation: v.designation, mobile: v.mobile, schools: v.schools.slice() }; render(); },
  async reset(code) { if (!confirm('Give ' + code + ' a new PIN? The old PIN stops working at once.')) return; try { const j = await api('setVerifier', { code, reset: 1 }); if (!j.ok) return toast(j.error); S.vpin = { code, pin: j.pin }; render(); } catch (e) { toast(e.message); } },
  async status(code, status) { if (status === 'Disabled' && !confirm('Switch off ' + code + '? The verifier is signed out at once.')) return; try { const j = await api('setVerifier', { code, status }); if (!j.ok) return toast(j.error); toast(status === 'Disabled' ? 'Switched off' : 'Switched on'); VRF.load(); } catch (e) { toast(e.message); } }
};
window.VRF = VRF;
BIND.verifiers = () => {
  if (!S.vlist && navigator.onLine) VRF.load();
  const f = S.vform; if (!f) return;
  const keep = () => { f.name = $('#vfn').value; f.designation = $('#vfd').value; f.mobile = $('#vfm').value; };
  ['#vfn', '#vfd', '#vfm'].forEach(k => { $(k).oninput = keep; });
  document.querySelectorAll('.vfs').forEach(c => { c.onchange = () => { const e = c.dataset.e; f.schools = f.schools.filter(x => x !== e); if (c.checked) f.schools.push(e); const h = document.querySelector('#app h3'); if (h) h.textContent = 'Schools assigned (' + f.schools.length + ')'; }; });
  $('#vfq').oninput = ev => { S.vfQ = ev.target.value; const pos = ev.target.selectionStart; render(); const q = $('#vfq'); q.focus(); q.setSelectionRange(pos, pos); };
  const shown = () => Array.from(document.querySelectorAll('.vfs')).map(c => c.dataset.e);
  $('#vfall').onclick = () => { keep(); shown().forEach(e => { if (!f.schools.includes(e)) f.schools.push(e); }); render(); };
  $('#vfnone').onclick = () => { keep(); const s = shown(); f.schools = f.schools.filter(e => !s.includes(e)); render(); };
  $('#vfsave').onclick = async () => {
    keep(); if (!f.name.trim()) return toast('Give the verifier’s name'); if (!f.schools.length) return toast('Tick at least one school');
    if (!navigator.onLine) return toast('Connect to the internet');
    try { const j = await api('saveVerifier', { code: f.code || '', name: f.name.trim(), designation: f.designation || '', mobile: (f.mobile || '').replace(/\D/g, ''), schools: f.schools }, 45000);
      if (!j.ok) return toast(j.error);
      if (j.pin) S.vpin = { code: j.code, pin: j.pin }; else toast('Saved');
      S.vform = null; S.vlist = null; render(); } catch (e) { toast(e.message); }
  };
};
