/* =====================================================================
   AG FORMS (v4K): Employee Master File Creation Form (FO-1), Change Form
   for General Data, non-monetary (FO-2 / PAY02), Change Form for Pay &
   Allowances, monetary (FO-3 / PAY03) of the Accountant General AJK.
   The official forms are printed as page images (vendor/agforms) and the
   details the app holds are written over them in bold navy, one character
   per box, as the AG office asked. Code boxes (List of Codes not yet
   available), bank, address, family, GP Fund and allowances are left
   blank for the school to write. Primary schools: printed by the AEO;
   other institutions: by the head (DDEO / DEO office may also print).
   ===================================================================== */
const AGF = {
  PT: 25.4 / 72,                                   // points to mm
  NAVY: [10, 35, 110],
  /** who may print for this institution */
  can() { const r = role(), i = inst(); if (r === 'VIEWER') return false; if (r === 'SCHOOL') return i.level !== 'Primary'; return true; },
  why() { return 'AG forms of primary-school staff are printed by the AEO.'; },
  /** AG convention (instructions, field 14): "Mr. Javed Saleem Arif" -> first name Javed, last name Saleem Arif */
  split(name) { const w = String(name || '').trim().toUpperCase().replace(/^(MR|MRS|MS|MISS)\.?\s+/, '').split(/\s+/).filter(Boolean);
    if (w.length < 2) return { first: w[0] || '', last: w[0] || '' }; return { first: w[0], last: w.slice(1).join(' ') }; },
  cat(st) { return /ad\s*hoc/i.test(st) ? 'Adhoc' : /contract/i.test(st) ? 'Contract' : /regular|permanent/i.test(st || 'Regular') ? 'Permanent' : 'Temporary'; },
  ddo() { const i = inst(); const code = i.ddo || ''; const off = (S.boot.institutions || []).find(x => x.emis === code && x.level === 'Office');
    return { code, desc: (off ? off.name : i.name) || '' }; },
  async bg(name) {
    const r = await fetch('vendor/agforms/' + name + '.png'); if (!r.ok) throw new Error('The form image could not be loaded. Open the app once with internet, then try again.');
    const b = await r.blob(); return await new Promise(res => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b); });
  },
  /* ---------- drawing helpers (coordinates in points of the form page) ---------- */
  pen(d, size) { d.setFont('helvetica', 'bold'); d.setFontSize(size || 11); d.setTextColor(...AGF.NAVY); },
  /** one character per box; xs = box boundaries; slashes = indexes of boxes printed with "/" (skipped) */
  boxes(d, xs, top, bottom, text, o = {}) {
    const P = AGF.PT, cells = []; for (let k = 0; k < xs.length - 1; k++) if (!(o.skip || []).includes(k)) cells.push([xs[k], xs[k + 1]]);
    let s = String(text == null ? '' : text).toUpperCase(); if (!s) return;
    if (o.right) { s = s.slice(-cells.length); if (o.zeros) s = s.padStart(cells.length, '0'); else s = s.padStart(cells.length, ' '); }
    AGF.pen(d, o.size || 11);
    for (let k = 0; k < Math.min(s.length, cells.length); k++) { const ch = s[k]; if (ch === ' ') continue; const [a, b] = cells[k];
      d.text(PDFK.t(ch), (a + b) / 2 * P, (top + (bottom - top) * 0.72) * P, { align: 'center' }); }
    return s.length > cells.length;
  },
  /** dd/mm/yyyy into a 10-box date run with "/" in boxes 3 and 6 */
  date(d, xs, top, bottom, iso) { if (!iso) return; const [y, m, dd] = String(iso).slice(0, 10).split('-'); AGF.boxes(d, xs, top, bottom, dd + m + y, { skip: [2, 5] }); },
  line(d, x, y, text, size, maxw) { if (!text) return; AGF.pen(d, size || 10); const P = AGF.PT; let s = PDFK.t(String(text).toUpperCase());
    if (maxw) while (s.length > 3 && d.getTextWidth(s) > maxw * P) { AGF.pen(d, (size || 10) - 1); size = (size || 10) - 1; if (size < 6) { s = s.slice(0, -1); size = 6; } }
    d.text(s, x * P, y * P); },
  dot(d, x, y) { const P = AGF.PT; d.setFillColor(...AGF.NAVY); d.circle(x * P, y * P, 2.6 * P, 'F'); },
  tick(d, x, y, s = 1) { const P = AGF.PT; d.setDrawColor(...AGF.NAVY); d.setLineWidth(0.7); d.line((x - 5 * s) * P, y * P, (x - 1.5 * s) * P, (y + 4 * s) * P); d.line((x - 1.5 * s) * P, (y + 4 * s) * P, (x + 6 * s) * P, (y - 6 * s) * P); },
  stamp(d, e, w, h) {   // draft mark for a record not yet verified, in the margin
    if (e.verified === 'Verified') return; d.setFont('helvetica', 'bold'); d.setFontSize(8); d.setTextColor(180, 0, 0);
    d.text('DRAFT: record not yet verified by the supervising officer', w / 2, h - 4, { align: 'center' }); },
  page(d, img, first, letter) {
    if (!first) d.addPage('a4', 'portrait');
    const W = 210, H = 297; if (!letter) { d.addImage(img, 'PNG', 0, 0, W, H, undefined, 'FAST'); return { k: 1, oy: 0 }; }
    const k = 595.3 / 612, h = 792 * k * AGF.PT, oy = (H - h) / 2; d.addImage(img, 'PNG', 0, oy, W, h, undefined, 'FAST'); return { k, oy: oy / AGF.PT };
  },
  months: ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'],

  /* ---------- FO-1: Employee Master File Creation Form ---------- */
  async fo1(f, nm) {
    const e = f.employee || f, d = await PDFK.doc(), D0 = AGF.ddo(), i = inst(), bps = Number(e.own_bps || e.post_bps || 0);
    const imgs = []; for (let k = 1; k <= 8; k++) imgs.push(await AGF.bg('fo1-' + k));
    // page 1: 01 office, 02 month, 03 DDO code, 04 description
    AGF.page(d, imgs[0], true);
    AGF.line(d, 116, 631, i.name, 10, 440);
    const now = new Date(); AGF.line(d, 140, 667, AGF.months[now.getMonth()], 10); AGF.line(d, 308, 667, String(now.getFullYear()).slice(2), 10);
    AGF.boxes(d, [47, 69, 90, 111, 133, 154, 176], 706, 723, D0.code);
    AGF.line(d, 330, 722, D0.desc, 9, 228);
    AGF.stamp(d, e, 210, 297);
    // page 2: personal data and organisational assignment
    AGF.page(d, imgs[1]);
    if (bps) AGF.boxes(d, [46, 69, 91], 112, 130, String(bps), { right: true, zeros: true });                                   // 08 grade (BPS)
    AGF.boxes(d, [283.5, 304.5, 326.5, 347.5, 368.5, 390.5, 411.5, 433.5, 455.5, 475.5, 497.5, 518.5, 540.5, 561.5], 112, 130, String(e.cnic || '').replace(/\D/g, ''));   // 09 NIC
    const DX = [46, 69, 91, 111, 133, 154.5, 176.5, 197.5, 218.5, 240.5, 261.5], EX = [347.5, 368.5, 390.5, 411.5, 433.5, 455.5, 475.5, 497.5, 518.5, 540.5, 561.5];
    AGF.date(d, DX, 154, 172, e.dob);                                                                                                 // 10 DOB
    AGF.date(d, EX, 154, 172, e.first_appt_date);                                                                                     // 11 entry into service
    if (!/^f/i.test(e.gender || '')) AGF.dot(d, 58.6, 249.2);                                                                          // 13 Mr.
    const NX = [46.3, 67.7, 89.2, 110.5, 131.9, 153.5, 174.9, 196.2, 217.7, 239.1, 260.5, 281.9, 303.4, 324.9, 346.2, 367.6, 389.0, 410.5, 431.9, 453.4, 474.7, 496.1, 517.5, 539.0, 560.4];
    AGF.boxes(d, NX, 282, 302, nm.last); AGF.boxes(d, NX, 319, 339, nm.first);                                                       // 14, 15
    const FX = Array.from({ length: 25 }, (_, k) => 46 + k * 21.42), fn = String(e.father_name || '').toUpperCase();
    AGF.boxes(d, FX, 364, 382, fn.slice(0, 24)); AGF.boxes(d, FX, 382, 401, fn.slice(24, 48));                                       // 16
    AGF.line(d, 137, 424, e.domicile, 10, 165);                                                                                       // 17
    AGF.line(d, 205, 491, 'AZAD JAMMU & KASHMIR', 8, 98);                                                                             // 21 description (code box blank)
    const ddo6 = String(D0.code).toUpperCase();
    AGF.boxes(d, [47, 69, 90, 111, 133, 154, 175.5], 576, 594, ddo6);                                                                 // 25 (6th character just after the boxes)
    AGF.boxes(d, [326, 347, 368, 390, 411, 433, 454.5], 576, 594, ddo6);                                                              // 26
    AGF.line(d, 180, 592, D0.desc, 7, 100);
    AGF.line(d, 95, 646, 'MUZAFFARABAD', 9, 120);                                                                                     // 27 description
    if (/contract/i.test(e.service_status || '')) AGF.dot(d, 467.1, 635.1); else AGF.dot(d, 338.5, 631.5);                                  // 28
    AGF.dot(d, bps >= 16 ? 60.9 : 146.6, 679.4);                                                                                      // 29 gazetted from BPS-16
    AGF.line(d, 458, 688, e.own_designation || e.designation, 7, 102);                                                                // 30 designation (code boxes blank)
    AGF.stamp(d, e, 210, 297);
    // page 3: basic pay
    AGF.page(d, imgs[2]);
    if (bps) AGF.boxes(d, [433, 454, 475], 526, 544, String(bps), { right: true, zeros: true });                                     // 53 grade
    AGF.line(d, 224, 646, 'BASIC PAY', 9, 120);
    if (Number(e.basic_pay)) AGF.boxes(d, [348, 369, 391, 412, 434, 455, 476], 632, 650, String(Math.round(Number(e.basic_pay))), { right: true, zeros: true });
    AGF.stamp(d, e, 210, 297);
    // page 4: previous personal number (field 71)
    AGF.page(d, imgs[3]);
    if (e.personnel_no && /\d/.test(e.personnel_no)) AGF.boxes(d, [48.5, 70.5, 91.5, 112.5, 134.5, 155.5, 177.5, 198.5, 220.0, 242.0, 263.0, 285.0, 306.0], 603, 622, e.personnel_no);
    AGF.stamp(d, e, 210, 297);
    AGF.page(d, imgs[4]); AGF.stamp(d, e, 210, 297);
    // page 6: payroll status and employee category
    AGF.page(d, imgs[5]);
    AGF.tick(d, 186.5, 296);
    const cx = { Permanent: 185, Adhoc: 292, Contract: 397, Temporary: 502 }[AGF.cat(e.service_status)]; AGF.tick(d, cx, 398, 1.3);
    AGF.stamp(d, e, 210, 297);
    AGF.page(d, imgs[6]); AGF.page(d, imgs[7]);
    return d;
  },

  /* ---------- FO-2 / FO-3 headers (letter-size forms placed on A4) ---------- */
  head(d, g, e, which, ddo) {
    const L = (x, y, t, s, w) => AGF.line(d, x * g.k, y * g.k + g.oy, t, s || 9, w ? w * g.k : 0);
    const o = which === 3 ? { date: 89, ddo: 177, desc: 335, name: 177, des: 441, pno: 159, scale: 299, cnic: 423, act: 306, r1: 86, r2: 108, r3: 131, r4: 154, ra: 171 }
      : { date: 85, ddo: 174, desc: 336, name: 174, des: 444, pno: 156, scale: 299, cnic: 426, act: 306, r1: 86, r2: 108, r3: 131, r4: 154, ra: 173 };
    const t = today().split('-').reverse().join('/');
    L(o.date, o.r1, t, 9); L(which === 3 ? 476 : 480, o.r1, '1', 9);
    L(o.ddo, o.r2, ddo.code, 9, 84); L(o.desc, o.r2, ddo.desc, 7.5, 222);
    L(o.name, o.r3, e.name, 9, 190); L(o.des, o.r3, e.own_designation || e.designation, 7, 120);
    if (e.personnel_no && /\d/.test(e.personnel_no)) L(o.pno, o.r4, e.personnel_no, 9, 100);
    L(o.scale, o.r4, 'BPS-' + (e.own_bps || e.post_bps || ''), 9, 50); L(o.cnic, o.r4, e.cnic, 9, 136);
    AGF.tick(d, o.act * g.k, (o.ra - 3) * g.k + g.oy, 0.8);
  },
  /** FO-2 rows: [[new contents, effective date (iso), remarks]] */
  async fo2(f, rows) {
    const e = f.employee || f, d = await PDFK.doc(), g = AGF.page(d, await AGF.bg('fo2'), true, true), D0 = AGF.ddo();
    AGF.head(d, g, e, 2, D0);
    const Y = [209, 232, 255, 278, 301, 324, 347, 370, 392, 415, 438, 461, 484, 507, 530, 553, 576, 599, 622];
    rows.slice(0, 18).forEach((r, k) => { const y = (Y[k] + Y[k + 1]) / 2 + 3;
      AGF.line(d, 139 * g.k, y * g.k + g.oy, r[0], 7.5, 136 * g.k);
      if (r[1]) AGF.line(d, 290 * g.k, y * g.k + g.oy, r[1].split('-').reverse().join('/'), 9);
      if (r[2]) AGF.line(d, 427 * g.k, y * g.k + g.oy, r[2], 6.5, 136 * g.k); });
    AGF.stamp(d, e, 210, 297); return d;
  },
  /** FO-3 rows: [[wage type description, amount, effective date (iso), remarks]] */
  async fo3(f, rows) {
    const e = f.employee || f, d = await PDFK.doc(), g = AGF.page(d, await AGF.bg('fo3'), true, true), D0 = AGF.ddo();
    AGF.head(d, g, e, 3, D0);
    const Y = [220, 242, 265, 287, 309, 332, 354, 377];
    rows.slice(0, 7).forEach((r, k) => { const y = (Y[k] + Y[k + 1]) / 2 + 3;
      AGF.line(d, 143 * g.k, y * g.k + g.oy, r[0], 7.5, 132 * g.k);
      if (r[1]) AGF.line(d, 330 * g.k, y * g.k + g.oy, Number(r[1]).toLocaleString('en-US'), 9);
      if (r[2]) AGF.line(d, 423 * g.k, y * g.k + g.oy, r[2].split('-').reverse().join('/'), 7.5);
      if (r[3]) AGF.line(d, 493 * g.k, y * g.k + g.oy, r[3], 6, 64 * g.k); });
    AGF.stamp(d, e, 210, 297); return d;
  }
};

/* ---------- screen: choose the form; correct the name split; print ---------- */
V.agforms = arg => {
  const d = D(), e = (d && d.employees.find(x => x.cnic === arg.cnic)) || {}, f = S.agFull && S.agFull.employee && S.agFull.employee.cnic === arg.cnic ? S.agFull : null;
  if (!AGF.can()) return `<div class="card"><h2>AG forms</h2><div class="msg w">${AGF.why()}</div></div>`;
  const nm = AGF.split(e.name), tr = f ? (f.transfers || []).filter(t => t.status === 'Completed' && t.to_emis === S.emis).pop() : null;
  const pr = f ? (f.promotions || []).filter(p => /^Promotion|^Appointment/.test(p.kind || 'Promotion')).slice(-1)[0] : null;
  return `<div class="card"><h2>AG forms: ${esc(e.name)}</h2><p class="muted">The Accountant General's forms, printed with the details held in the app in bold. Code boxes, bank, address, family, GP Fund and allowances are left blank to be written by hand.</p>
    ${e.verified !== 'Verified' ? '<div class="msg w">This record is not yet verified: the forms print with a DRAFT mark.</div>' : ''}
    <h3>Name as the AG office records it</h3><div class="row"><div><label>Last name</label><input id="agl" value="${esc(nm.last)}"></div><div><label>First name</label><input id="agf" value="${esc(nm.first)}"></div></div>
    <p class="muted">AG rule: "Mr. Javed Saleem Arif" → first name JAVED, last name SALEEM ARIF.</p></div>
  <div class="card"><h3>FO-1 · Employee Master File Creation</h3><p class="muted">For a new entrant to government service.</p><button class="btn" id="ag1">Print FO-1</button></div>
  <div class="card"><h3>FO-2 · Change of general data (non-monetary)</h3><p class="muted">${tr ? `Filled from the transfer to this institution: joined ${esc(dmy(tr.joined_on))}, order ${esc(tr.order_no)}.` : 'Header filled; write the changes by hand.'}</p><button class="btn" id="ag2">Print FO-2</button></div>
  <div class="card"><h3>FO-3 · Change of pay and allowances (monetary)</h3><p class="muted">${pr ? `Filled from the ${esc((pr.kind || 'promotion').toLowerCase())} of ${esc(dmy(pr.date))}${pr.to_bps ? ' (BPS-' + esc(pr.to_bps) + ')' : ''}.` : 'Header filled; write the changes by hand.'}</p><button class="btn" id="ag3">Print FO-3</button></div>
  ${!f ? `<p class="muted">${navigator.onLine ? 'Loading the service history…' : 'Transfer and promotion details are filled when the app is online.'}</p>` : ''}`;
};
BIND.agforms = async arg => {
  if (!$('#ag1')) return;
  if (!(S.agFull && S.agFull.employee && S.agFull.employee.cnic === arg.cnic) && navigator.onLine) {
    try { const j = await api('searchEmployee', { q: arg.cnic }); if (j.ok && j.found[0]) { S.agFull = j.found[0]; if (S.view === 'agforms') return render(); } } catch (e) { } }
  const d = D(), base = (d && d.employees.find(x => x.cnic === arg.cnic)) || {}, full = S.agFull && S.agFull.employee && S.agFull.employee.cnic === arg.cnic ? S.agFull : { employee: base, transfers: [], promotions: [] };
  const e = Object.assign({}, base, full.employee), nm = () => ({ last: $('#agl').value.trim(), first: $('#agf').value.trim() });
  const run = async (fn, name) => { try { toast('Preparing the form…'); const doc = await fn(); await PDFK.save(doc, name + ' ' + e.name); } catch (err) { toast(err.message || String(err)); } };
  $('#ag1').onclick = () => run(() => AGF.fo1({ employee: e }, nm()), 'FO-1');
  $('#ag2').onclick = () => { const tr = (full.transfers || []).filter(t => t.status === 'Completed' && t.to_emis === S.emis).pop(), rows = [];
    if (tr) { const D0 = AGF.ddo(); rows.push(['DDO CODE (COST CENTER): ' + D0.code + ' ' + D0.desc, tr.joined_on, 'TRANSFER ORDER ' + tr.order_no + (tr.order_date ? ' DT ' + dmy(tr.order_date) : '')]);
      if (tr.new_designation && tr.new_designation !== tr.designation) rows.push(['DESIGNATION: ' + tr.new_designation, tr.joined_on, '']); }
    run(() => AGF.fo2({ employee: e }, rows), 'FO-2'); };
  $('#ag3').onclick = () => { const pr = (full.promotions || []).filter(p => /^Promotion|^Appointment/.test(p.kind || 'Promotion')).slice(-1)[0], rows = [];
    if (pr) rows.push(['BASIC PAY (BPS-' + (pr.to_bps || e.own_bps || '') + ')', e.basic_pay, pr.date, pr.order_no || '']);
    run(() => AGF.fo3({ employee: e }, rows), 'FO-3'); };
};
