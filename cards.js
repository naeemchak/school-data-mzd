/* =====================================================================
   IDENTITY CARDS (v4N.7)
   Student cards are printed by the school; staff cards by the DEO office.
   Photos never leave the device: each photo is cropped to passport shape, made small (about 25 KB), put into the PDF and
   forgotten when the PDF is made. The server keeps only a card register (card No., date, copies) and answers the QR check.
   Card: 85.6 × 54 mm (bank-card size), 10 to an A4 sheet; page 1 the fronts, page 2 the backs (print both sides,
   flip on the long edge). Family details on the back of a staff card come from the staff record (voluntary, verified).
   ===================================================================== */
const CARDS = {
  W: 85.6, H: 54,
  photos: {},   // ref -> JPEG data URL, in memory only
  /** a picked or camera photo: centre-cropped to 3:4 and reduced to 300 × 400 px */
  async photo(file) {
    let src;
    try { src = await createImageBitmap(file); }
    catch (e) { src = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); }); }
    const w = src.width, h = src.height, want = 3 / 4;
    let sw = w, sh = h; if (w / h > want) sw = h * want; else sh = w / want;
    const c = document.createElement('canvas'); c.width = 300; c.height = 400;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 300, 400);
    g.drawImage(src, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, 300, 400);
    if (src.close) src.close();
    return c.toDataURL('image/jpeg', 0.82);
  },
  /** files named by admission No. or CNIC (digits only compared): matched to the list; returns names not matched */
  async many(files, refs) {
    const key = v => String(v).toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]/g, '');
    const map = {}; refs.forEach(r => { map[key(r)] = r; });
    const miss = [];
    for (const f of files) { const r = map[key(f.name)]; if (!r) { miss.push(f.name); continue; } try { CARDS.photos[r] = await CARDS.photo(f); } catch (e) { miss.push(f.name); } }
    return miss;
  },
  clear() { CARDS.photos = {}; },
  verifyUrl(no, sig) { return location.origin + location.pathname.replace(/[^/]*$/, '') + 'verify.html?c=' + encodeURIComponent(no) + '&s=' + encodeURIComponent(sig); },
  /** positions of 10 cards on A4 (2 × 5); backs mirrored so they fall behind their fronts when printed on both sides */
  slot(k, back) { const col = k % 2, row = Math.floor(k / 2), gx = 12, gy = 12, x0 = (210 - 2 * CARDS.W - gx) / 2, y0 = (297 - 5 * CARDS.H - 4 * (gy - 6)) / 2;
    const c = back ? 1 - col : col; return { x: x0 + c * (CARDS.W + gx), y: y0 + row * (CARDS.H + gy - 6) }; },
  frame(d, x, y) { d.setDrawColor(170); d.setLineWidth(0.2); d.roundedRect(x, y, CARDS.W, CARDS.H, 3, 3, 'S'); },
  GREEN: [23, 74, 56],
  /** a line of text made smaller (down to min) until it fits the width, then shortened */
  fit(d, text, x, y, maxW, size, min, align) { let t = PDFK.t(text || ''), f = size; d.setFontSize(f);
    while (f > min && d.getTextWidth(t) > maxW) d.setFontSize(f -= 0.2);
    while (d.getTextWidth(t) > maxW && t.length > 5) t = t.slice(0, -2) + '…';
    d.text(t, x, y, align ? { align } : undefined); },
  mob(v) { const n = String(v || '').replace(/\D/g, ''); return n.length === 11 ? n.slice(0, 4) + '-' + n.slice(4) : (v || ''); },
  /** card header: state emblem, Government of the State of AJK, the department, department emblem; a green band with the institution */
  head(d, x, y, office) {
    const E = typeof EMBLEMS !== 'undefined' ? EMBLEMS : null, G = CARDS.GREEN, cx = x + CARDS.W / 2;
    if (E) { d.addImage(E.state, 'JPEG', x + 2.4, y + 1.3, 10.4, 10.4); d.addImage(E.dept, 'JPEG', x + CARDS.W - 12.8, y + 1.3, 10.4, 10.4); }
    d.setTextColor(G[0], G[1], G[2]); d.setFont('helvetica', 'bold');
    CARDS.fit(d, 'GOVERNMENT OF THE STATE OF AZAD JAMMU & KASHMIR', cx, y + 4.9, 57, 5.4, 4.4, 'center');
    CARDS.fit(d, 'Department of Elementary & Secondary Education', cx, y + 8.4, 57, 6.3, 5, 'center');
    d.setFont('helvetica', 'normal'); d.setTextColor(70); CARDS.fit(d, 'District Muzaffarabad', cx, y + 11.4, 57, 5.4, 4.6, 'center');
    d.setFillColor(G[0], G[1], G[2]); d.rect(x + 0.1, y + 13, CARDS.W - 0.2, 4.7, 'F'); d.setFillColor(230, 170, 40); d.rect(x + 0.1, y + 17.7, CARDS.W - 0.2, 0.6, 'F');
    d.setTextColor(255); d.setFont('helvetica', 'bold'); CARDS.fit(d, office, cx, y + 16.3, CARDS.W - 8, 7, 5.4, 'center'); d.setTextColor(0);
  },
  photoBox(d, x, y, img) { const w = 16.5, h = 22; if (img) d.addImage(img, 'JPEG', x, y, w, h); else { d.setDrawColor(150); d.rect(x, y, w, h); d.setFontSize(5.5); d.setTextColor(120); d.text('PHOTO', x + w / 2, y + h / 2, { align: 'center' }); d.setTextColor(0); } },
  kv(d, x, y, k, v, bold, max) { d.setFont('helvetica', 'normal'); d.setFontSize(5.4); d.setTextColor(95); d.text(k, x, y); d.setTextColor(0); d.setFont('helvetica', bold ? 'bold' : 'normal'); d.setFontSize(bold ? 7.6 : 6.6); d.text(PDFK.t(v || '-').slice(0, max || 40), x + 16, y); },
  title(d, x, y, t) { const G = CARDS.GREEN; d.setFont('helvetica', 'bold'); d.setFontSize(6.2); d.setTextColor(G[0], G[1], G[2]); d.text(t, x, y); d.setTextColor(0); },
  async studentPdf(items, school) {
    const d = await PDFK.doc(false), sch = nameCase(school.name), schPhone = CARDS.mob(school.head_mobile || school.focal_mobile || '');
    for (let p = 0; p < items.length; p += 10) {
      if (p) d.addPage();
      const part = items.slice(p, p + 10);
      part.forEach((it, k) => { const { x, y } = CARDS.slot(k), s = it.s;
        CARDS.frame(d, x, y); CARDS.head(d, x, y, sch);
        CARDS.photoBox(d, x + 3, y + 19.8, CARDS.photos[s.adm_no]);
        CARDS.title(d, x + 22.5, y + 22.2, 'STUDENT IDENTITY CARD');
        CARDS.kv(d, x + 22.5, y + 26, 'Name', s.name, true, 26);
        let yy = 29.5; if (s.name_ur) { PDFK.ur(d, s.name_ur, x + 66, y + 29.6, 7.5, 'right'); yy = 33; }
        CARDS.kv(d, x + 22.5, y + yy, rel(s) === 'd/o' ? 'Daughter of' : 'Son of', s.father_name, false, 28);
        CARDS.kv(d, x + 22.5, y + yy + 3.5, 'Class', (s.class || '') + secPart(s.section));
        CARDS.kv(d, x + 22.5, y + yy + 7, 'Admission No.', REG.split(s.adm_no).num);
        CARDS.kv(d, x + 22.5, y + yy + 10.5, 'Parent/Guardian', CARDS.mob(s.mobile) || '-');
        PDFK.qr(d, CARDS.verifyUrl(it.card.card_no, it.card.sig), x + CARDS.W - 17.5, y + 35.6, 14.5);
        d.setFont('helvetica', 'normal'); d.setFontSize(4.8); d.setTextColor(110); d.text('Scan to check', x + CARDS.W - 10.25, y + 52.4, { align: 'center' });
        d.setFontSize(5.4); d.setTextColor(95); d.text('Card No.', x + 3, y + 46.3); d.setTextColor(0); d.setFont('helvetica', 'bold'); d.setFontSize(6.6); d.text(it.card.card_no, x + 3, y + 49.6);
      });
      d.addPage();
      part.forEach((it, k) => { const { x, y } = CARDS.slot(k, true), s = it.s;
        CARDS.frame(d, x, y); d.setFont('helvetica', 'bold'); CARDS.fit(d, sch, x + CARDS.W / 2, y + 6.5, CARDS.W - 10, 7.4, 5.6, 'center');
        d.setFont('helvetica', 'normal'); d.setFontSize(6); d.text(PDFK.t([school.halqa, 'District Muzaffarabad'].filter(Boolean).join(', ')), x + CARDS.W / 2, y + 10.3, { align: 'center' });
        d.setFontSize(6); d.text(d.splitTextToSize('This card is the property of the school. Valid while the student is on the roll of this school. If found, please return it to the school.', CARDS.W - 10), x + 5, y + 15);
        d.setDrawColor(200); d.setFillColor(246, 248, 247); d.roundedRect(x + 5, y + 21.5, CARDS.W - 10, 8.4, 1, 1, 'FD');
        d.setFont('helvetica', 'bold'); d.setFontSize(6); d.setTextColor(170, 30, 30); d.text('In an emergency, call', x + 7, y + 24.8); d.setTextColor(0);
        d.setFont('helvetica', 'normal'); d.setFontSize(6.2);
        d.text('Parent/Guardian: ' + (CARDS.mob(s.mobile) || '-'), x + 7, y + 28.4); d.text('School: ' + (schPhone || '-'), x + 48, y + 28.4);
        d.setFontSize(6); d.text('Issued on ' + dmy(it.card.issued_on), x + 5, y + 34.5);
        d.setDrawColor(120); d.rect(x + 5, y + 37, 20, 13); d.setFontSize(5); d.setTextColor(120); d.text('School seal', x + 15, y + 44.3, { align: 'center' }); d.setTextColor(0);
        d.line(x + 42, y + 46.5, x + CARDS.W - 5, y + 46.5); d.setFontSize(6); d.text('Head of institution', x + (42 + CARDS.W - 5) / 2, y + 50, { align: 'center' });
      });
    }
    return d;
  },
  async staffPdf(items) {
    const d = await PDFK.doc(false);
    for (let p = 0; p < items.length; p += 10) {
      if (p) d.addPage();
      const part = items.slice(p, p + 10);
      part.forEach((it, k) => { const { x, y } = CARDS.slot(k), e = it.e;
        CARDS.frame(d, x, y); CARDS.head(d, x, y, 'District Education Office (Male) Muzaffarabad');
        CARDS.photoBox(d, x + 3, y + 19.8, CARDS.photos[e.cnic]);
        CARDS.title(d, x + 22.5, y + 22.2, 'EMPLOYEE SERVICE CARD');
        CARDS.kv(d, x + 22.5, y + 26, 'Name', e.name, true, 26);
        CARDS.kv(d, x + 22.5, y + 29.4, rel(e) === 'd/o' ? 'Daughter of' : 'Son of', e.father_name, false, 28);
        CARDS.kv(d, x + 22.5, y + 32.7, 'Designation', (e.own_designation || e.designation) + (e.own_bps ? ', BPS-' + e.own_bps : ''), false, 32);
        CARDS.kv(d, x + 22.5, y + 36, 'CNIC', e.cnic);
        CARDS.kv(d, x + 22.5, y + 39.3, 'Personnel No.', e.personnel_no);
        CARDS.kv(d, x + 22.5, y + 42.6, 'Mobile', CARDS.mob(e.mobile) || '-');
        if (it.blood) { d.setFont('helvetica', 'bold'); d.setFontSize(6.2); d.setTextColor(170, 30, 30); d.text('Blood ' + PDFK.t(it.blood), x + 3, y + 44.4); d.setTextColor(0); }
        d.setFont('helvetica', 'normal'); d.setFontSize(5.4); d.setTextColor(95); d.text('Posted at (on issue)', x + 3, y + 47.2); d.setTextColor(0);
        CARDS.fit(d, nameCase(it.station || ''), x + 22.5, y + 47.2, 42, 6.4, 5);
        const G = CARDS.GREEN; d.setFillColor(G[0], G[1], G[2]); d.roundedRect(x + 3, y + 48.6, 36, 4.3, 1, 1, 'F'); d.setTextColor(255); d.setFont('helvetica', 'bold'); d.setFontSize(7); d.text('Valid until ' + dmy(it.card.valid_until), x + 21, y + 51.75, { align: 'center' }); d.setTextColor(0);
        d.setFont('helvetica', 'normal'); d.setFontSize(5.2); d.setTextColor(95); d.text('Card No.', x + 41, y + 51.7); d.setTextColor(0); d.setFont('helvetica', 'bold'); d.setFontSize(6.6); d.text(it.card.card_no, x + 49, y + 51.7);
        PDFK.qr(d, CARDS.verifyUrl(it.card.card_no, it.card.sig), x + CARDS.W - 17.5, y + 35.6, 14.5);
      });
      d.addPage();
      part.forEach((it, k) => { const { x, y } = CARDS.slot(k, true), em = String(it.e.emergency_contact || '').split('|');
        CARDS.frame(d, x, y); d.setFont('helvetica', 'bold'); d.setFontSize(6.8); d.text('Family members (medical treatment)', x + 4, y + 5.5);
        const fam = it.family || [];
        d.setFontSize(5.6); d.setFont('helvetica', 'bold'); d.text('Relation', x + 4, y + 9.5); d.text('Name', x + 17, y + 9.5); d.text('CNIC / B-form', x + 46, y + 9.5); d.text('Born', x + 67, y + 9.5);
        d.setFont('helvetica', 'normal'); d.setDrawColor(200); d.line(x + 4, y + 10.5, x + CARDS.W - 4, y + 10.5);
        if (!fam.length) d.text('None recorded.', x + 4, y + 14);
        fam.slice(0, 6).forEach((m, j) => { const yy = y + 14 + j * 3.3; d.text(m.relation, x + 4, yy); d.text(PDFK.t(m.name).slice(0, 24), x + 17, yy); d.text(m.id_no || '-', x + 46, yy); d.text(m.dob ? dmy(m.dob) : '-', x + 67, yy); });
        d.setFontSize(5.2); d.setTextColor(60); d.text('Children are covered up to the age of 18.', x + 4, y + 34.6);
        d.setDrawColor(200); d.setFillColor(246, 248, 247); d.roundedRect(x + 4, y + 36.2, CARDS.W - 8, 4.8, 1, 1, 'FD');
        d.setFont('helvetica', 'bold'); d.setFontSize(5.8); d.setTextColor(170, 30, 30); d.text('Emergency contact', x + 6, y + 39.5); d.setTextColor(0); d.setFont('helvetica', 'normal');
        CARDS.fit(d, em[2] ? em[0] + (em[1] ? ' (' + em[1] + ')' : '') + ':  ' + CARDS.mob(em[2]) : 'Not given', x + 27, y + 39.5, CARDS.W - 33, 6.2, 5);
        d.setFontSize(4.8); d.setTextColor(90); d.text(d.splitTextToSize('Void on retirement, termination, death, transfer out of District Muzaffarabad or if reported lost. Scan the QR to check. If found, return to the District Education Office (Male), Muzaffarabad.', 44), x + 4, y + 44.2); d.setTextColor(0);
        d.setDrawColor(120); d.line(x + 51, y + 47, x + CARDS.W - 4, y + 47); d.setFontSize(5.4); d.text('District Education Officer (Male)', x + (51 + CARDS.W - 4) / 2, y + 50, { align: 'center' }); d.text('Muzaffarabad', x + (51 + CARDS.W - 4) / 2, y + 52.5, { align: 'center' });
      });
    }
    return d;
  },
  thumb(ref) { const p = CARDS.photos[ref]; return p ? `<img class="cph" src="${p}" alt="">` : '<span class="cph none">photo</span>'; }
};

/* ---------- Student cards (school) ---------- */
V.scards = () => {
  const r = REG.get(), studs = ((r && r.students) || []).filter(s => s.status === 'Active');
  const classes = [...new Set(studs.map(s => s.class))];
  const cls = S.scCls && classes.includes(S.scCls) ? S.scCls : classes[0];
  const list = studs.filter(s => s.class === cls);
  S.scSel = S.scSel || {};
  const g = (S.cgate || {})[S.emis];
  return `${CARDS.gateCard(g, studs)}<div class="card"><h2>Student identity cards</h2>
  <p class="muted">Add each student's photo: tap a student to take or choose one, or choose many photos at once named by admission number (e.g. <b>612.jpg</b>). <b>Photos stay on this device only</b> and are forgotten when the PDF is made; they are never sent to the server. Print on card stock, both sides (flip on the long edge), 10 cards to a sheet; the head signs and seals each card.</p>
  <div class="chips">${classes.map(c => `<button class="chip ${c === cls ? 'on' : ''}" onclick="S.scCls='${esc(c)}';render()">${esc(c)}</button>`).join('')}</div>
  <label class="btn alt" style="display:inline-block">Choose many photos<input type="file" accept="image/*" multiple id="scmany" hidden></label>
  <button class="btn alt" onclick="list_sel(true)">Tick all</button><button class="btn alt" onclick="list_sel(false)">Untick all</button>
  <div class="list" id="sclist">${list.map(s => `<div class="it"><input type="checkbox" class="scck" data-a="${esc(s.adm_no)}" ${S.scSel[s.adm_no] ? 'checked' : ''}>
    <label class="cphl">${CARDS.thumb(s.adm_no)}<input type="file" accept="image/*" capture="user" data-a="${esc(s.adm_no)}" class="scph" hidden></label>
    <div class="grow"><b>${esc(s.name)}</b><div class="sub">Adm. ${esc(REG.show(s.adm_no))} · ${esc(s.class)}${secPart(s.section, true)}</div></div></div>`).join('') || '<p class="muted">No students in this class.</p>'}</div>
  <div class="decide"><button class="btn" id="scgo">${g && !g.open ? 'Reprint cards already issued (PDF)' : 'Make cards (PDF)'}</button></div></div>`;
};
/** v4N.8: student cards unlock when every enrolled child is in the register, every record is complete and the implementation index is 80 or more */
CARDS.gateCard = (g, studs) => {
  if (!g) return navigator.onLine ? '<div class="card" id="cgate"><p class="muted">Checking whether student cards are unlocked for this school…</p></div>' : '';
  if (g.open) return `<div class="msg o">Student cards are unlocked: the register is complete and the implementation index is ${g.index}.</div>`;
  const byAdm = {}; (studs || []).forEach(s => { byAdm[s.adm_no] = s; });
  return `<div class="card" id="cgate"><h2>Unlock student cards</h2>
    <p class="muted">A school prints its students' cards once its admission register is complete and its implementation index is ${g.need} or more. Cards already printed can always be reprinted.</p>
    <div class="list">${g.items.map(it => `<div class="it"><span class="ick ${it.done ? 'on' : ''}">${it.done ? '✓' : ''}</span><div class="grow"><b>${esc(it.label)}</b><div class="sub">${esc(it.detail || '')}</div>
      ${!it.done && it.key === 'complete' && (it.adm || []).length ? `<details><summary>Show the incomplete records</summary><div class="list">${it.adm.slice(0, 200).map(a => `<div class="it tap" onclick="go('student',{mode:'edit',adm_no:'${esc(a)}'})"><div class="grow">${esc(byAdm[a] ? byAdm[a].name : '')} <span class="muted">Adm. ${esc(REG.show(a))}</span></div><span class="chev">›</span></div>`).join('')}</div></details>` : ''}
      ${!it.done && it.key === 'index' ? `<button class="btn alt" onclick="go('impl')">See what raises the index</button>` : ''}
      ${!it.done && it.key === 'cover' ? `<button class="btn alt" onclick="go('student',{mode:'new'})">Admit the missing students</button>` : ''}</div></div>`).join('')}</div></div>`;
};
window.list_sel = on => { document.querySelectorAll('.scck,.ecck').forEach(c => { c.checked = on; (S.scSel || (S.scSel = {}))[c.dataset.a] = on; (S.ecSel || (S.ecSel = {}))[c.dataset.a] = on; }); };
BIND.scards = () => {
  const r = REG.get(); if (!r || !r.students) REG.refresh().then(() => S.view === 'scards' && render());
  if (navigator.onLine && !(S.cgate || {})[S.emis]) { const emis = S.emis; once('cg:' + emis, () => api('cardGate', { emis }, 60000)).then(j => { if (j.ok && Array.isArray(j.items)) { (S.cgate = S.cgate || {})[emis] = j; if (S.view === 'scards' && S.emis === emis) render(); } }).catch(() => { }); }
  document.querySelectorAll('.scck').forEach(c => { c.onchange = () => { S.scSel[c.dataset.a] = c.checked; }; });
  document.querySelectorAll('.scph').forEach(inp => { inp.onchange = async () => { if (!inp.files[0]) return; CARDS.photos[inp.dataset.a] = await CARDS.photo(inp.files[0]); S.scSel[inp.dataset.a] = true; render(); }; });
  $('#scmany').onchange = async ev => { const studs = ((REG.get() || {}).students || []).map(s => s.adm_no);
    const nums = {}; studs.forEach(a => { nums[REG.split(a).num] = a; });   // a file named 612 matches 612 or M-612 when it is unique
    const files = Array.from(ev.target.files || []); toast('Preparing ' + files.length + ' photos…');
    const miss = []; for (const f of files) { const k = f.name.replace(/\.[^.]+$/, '').trim(); const a = studs.includes(k) ? k : nums[k]; if (!a) { miss.push(f.name); continue; } try { CARDS.photos[a] = await CARDS.photo(f); S.scSel[a] = true; } catch (e) { miss.push(f.name); } }
    render(); toast(miss.length ? miss.length + ' photo(s) not matched to an admission No.: ' + miss.slice(0, 5).join(', ') : 'Photos added'); };
  $('#scgo').onclick = async () => {
    const studs = ((REG.get() || {}).students || []), sel = studs.filter(s => S.scSel[s.adm_no] && s.status === 'Active');
    if (!sel.length) return toast('Tick the students');
    const noPhoto = sel.filter(s => !CARDS.photos[s.adm_no]).length;
    if (noPhoto && !confirm(noPhoto + ' card(s) have no photo: the photo box will be empty. Make the cards anyway?')) return;
    if (!navigator.onLine) return toast('Card numbers come from the server: connect to the internet once');
    toast('Getting card numbers…');
    let j; try { j = await api('issueCards', { kind: 'student', emis: S.emis, refs: sel.map(s => s.adm_no) }, 60000); } catch (e) { return toast(e.message); }
    if (!j.ok) { if (S.cgate) delete S.cgate[S.emis]; return toast(j.error || 'Not issued'); }
    const byRef = {}; j.cards.forEach(c => { byRef[c.ref] = c; });
    const d = await CARDS.studentPdf(sel.map(s => ({ s, card: byRef[s.adm_no] })), Object.assign({}, inst()));
    await PDFK.save(d, 'Student_cards_' + (S.scCls || '') + '_' + today());
    CARDS.clear(); S.scSel = {}; toast('Cards made. Photos cleared from this device.'); render();
  };
};

/* ---------- Staff cards (DEO office) and photos sent by schools ---------- */
/** why no staff card can be printed for this employee (same rules as the server) */
CARDS.bar = e => (e.service_status || '') !== 'Regular' ? 'regular employees only' : e.verified !== 'Verified' ? 'record not verified' : e.verify_basis !== 'Substantive' ? 'not yet verified against the service book' : !/^\d{4}-\d{2}-\d{2}$/.test(e.dob || '') ? 'date of birth not recorded' : '';
CARDS.stn = emis => { const i = ((S.boot && S.boot.institutions) || []).find(x => x.emis === emis) || (emis === S.emis ? inst() : null); return i ? i.name : emis; };
CARDS.cur = (d, cnic) => (d.staffCards || []).filter(c => c.cnic === cnic && c.status === 'Active').pop();
V.ecards = () => {
  const d = D() || {}, emps = (d.employees || []).filter(e => e.record_state !== 'Left' && !e.attached_here);
  S.ecSel = S.ecSel || {}; S.ecBlood = S.ecBlood || {}; S.ecLost = S.ecLost || {};
  const fam = c => (d.family || []).filter(m => m.cnic === c && m.status === 'Verified').length;
  return `<div class="card"><h2>Staff service cards</h2>
  <p class="muted">For regular employees whose service record has been verified against the service book (by a verifier or the DEO office). Valid 5 years, or to the 60th birthday if earlier; void on retirement, termination, death, transfer out of the district or loss. The school sends each photo as a file named by CNIC (<b>82203-1234567-1.jpg</b>, from "Photos for staff cards"); choose all the files at once. <b>Photos stay on this device only.</b> A damaged card is reprinted with the same number; a lost card, changed family details or a changed name gives the same number with -1, -2 … and the old card stops being valid.</p>
  <label class="btn alt" style="display:inline-block">Choose photo files<input type="file" accept="image/*" multiple id="ecmany" hidden></label>
  <button class="btn alt" onclick="list_sel(true)">Tick all</button><button class="btn alt" onclick="list_sel(false)">Untick all</button>
  <div class="list">${emps.map(e => { const bar = CARDS.bar(e), cur = CARDS.cur(d, e.cnic);
    return `<div class="it${bar ? ' off' : ''}"><input type="checkbox" class="ecck" data-a="${esc(e.cnic)}" ${S.ecSel[e.cnic] && !bar ? 'checked' : ''} ${bar ? 'disabled' : ''}>
    <label class="cphl">${CARDS.thumb(e.cnic)}<input type="file" accept="image/*" data-a="${esc(e.cnic)}" class="ecph" hidden ${bar ? 'disabled' : ''}></label>
    <div class="grow"><b>${esc(e.name)}</b><div class="sub">${esc(e.own_designation || e.designation)} · ${esc(e.cnic)} · family: ${fam(e.cnic) || 'none'}</div>
    ${bar ? `<div class="sub"><span class="badge w">No card: ${esc(bar)}</span></div>` : `<div class="sub">${cur ? 'Card ' + esc(cur.card_no) + ', valid until ' + esc(dmy(cur.valid_until)) : (() => { const l = (d.staffCards || []).filter(c => c.cnic === e.cnic).pop(); return l && l.status === 'Void' ? 'Card ' + esc(l.card_no) + ' ' + esc(String(l.void_reason || 'void').toLowerCase()) + ': the next card is a reissue' : 'No card yet'; })()}</div>
    ${cur ? `<label class="chk"><input type="checkbox" class="eclost" data-a="${esc(e.cnic)}" ${S.ecLost[e.cnic] ? 'checked' : ''}> Card lost: reissue</label>` : ''}
    <input class="ecbl" data-a="${esc(e.cnic)}" placeholder="Blood group (optional, not saved)" value="${esc(S.ecBlood[e.cnic] || '')}" maxlength="4" style="max-width:220px">`}</div></div>`; }).join('')}</div>
  <div class="decide"><button class="btn" id="ecgo">Make cards (PDF)</button></div></div>`;
};
BIND.ecards = () => {
  document.querySelectorAll('.ecck').forEach(c => { c.onchange = () => { S.ecSel[c.dataset.a] = c.checked; }; });
  document.querySelectorAll('.eclost').forEach(c => { c.onchange = () => { S.ecLost[c.dataset.a] = c.checked; if (c.checked) { S.ecSel[c.dataset.a] = true; render(); } }; });
  document.querySelectorAll('.ecbl').forEach(c => { c.oninput = () => { S.ecBlood[c.dataset.a] = c.value.toUpperCase(); }; });
  document.querySelectorAll('.ecph').forEach(inp => { inp.onchange = async () => { if (!inp.files[0]) return; CARDS.photos[inp.dataset.a] = await CARDS.photo(inp.files[0]); S.ecSel[inp.dataset.a] = true; render(); }; });
  $('#ecmany').onchange = async ev => { const emps = ((D() || {}).employees || []).filter(e => !CARDS.bar(e)).map(e => e.cnic); const files = Array.from(ev.target.files || []);
    toast('Preparing ' + files.length + ' photos…'); const miss = await CARDS.many(files, emps);
    emps.forEach(c => { if (CARDS.photos[c]) S.ecSel[c] = true; }); render(); toast(miss.length ? miss.length + ' file(s) not matched to an eligible employee’s CNIC: ' + miss.slice(0, 5).join(', ') : 'Photos added'); };
  $('#ecgo').onclick = async () => {
    const d = D() || {}, sel = (d.employees || []).filter(e => S.ecSel[e.cnic] && e.record_state !== 'Left' && !CARDS.bar(e));
    if (!sel.length) return toast('Tick the staff');
    const noPhoto = sel.filter(e => !CARDS.photos[e.cnic]).length;
    if (noPhoto && !confirm(noPhoto + ' card(s) have no photo. Make them anyway?')) return;
    if (!navigator.onLine) return toast('Card numbers come from the server: connect to the internet');
    toast('Getting card numbers…');
    let j; try { j = await api('issueCards', { kind: 'staff', refs: sel.map(e => e.cnic), lost: sel.filter(e => S.ecLost[e.cnic]).map(e => e.cnic) }, 60000); } catch (e) { return toast(e.message); }
    if (!j.ok) return toast(j.error || 'Not issued');
    const byRef = {}; j.cards.forEach(c => { byRef[c.ref] = c; });
    const pdf = await CARDS.staffPdf(sel.map(e => ({ e, card: byRef[e.cnic], station: CARDS.stn(byRef[e.cnic].station), blood: S.ecBlood[e.cnic] || '', family: byRef[e.cnic].family || [] })));
    await PDFK.save(pdf, 'Staff_cards_' + S.emis + '_' + today());
    const re = j.cards.filter(c => /^Reissue/.test(c.how));
    CARDS.clear(); S.ecSel = {}; S.ecBlood = {}; S.ecLost = {};
    toast('Cards made' + (re.length ? '; ' + re.length + ' reissued (old card no longer valid)' : '') + '. Photos cleared from this device.');
    refreshInst(true); render();
  };
};
/** the school: photos for staff cards, saved as files named by CNIC and shared (WhatsApp / e-mail) with the DEO office */
V.ephotos = () => {
  const d = D() || {}, emps = (d.employees || []).filter(e => e.record_state !== 'Left' && !e.attached_here);
  return `<div class="card"><h2>Photos for staff cards</h2>
  <p class="muted">Take or choose a passport-style photo of each employee (face clearly visible, plain background). The app saves each one as a small file named by CNIC. Then tap <b>Send the photos</b> and share them with the DEO office (WhatsApp or e-mail). <b>The photos are not saved in the app or on the server.</b></p>
  <div class="list">${emps.map(e => `<div class="it"><label class="cphl">${CARDS.thumb(e.cnic)}<input type="file" accept="image/*" capture="user" data-a="${esc(e.cnic)}" class="epph" hidden></label>
    <div class="grow"><b>${esc(e.name)}</b><div class="sub">${esc(e.own_designation || e.designation)} · ${esc(e.cnic)}</div></div></div>`).join('')}</div>
  <div class="decide"><button class="btn" id="epgo">Send the photos</button></div></div>`;
};
BIND.ephotos = () => {
  document.querySelectorAll('.epph').forEach(inp => { inp.onchange = async () => { if (!inp.files[0]) return; CARDS.photos[inp.dataset.a] = await CARDS.photo(inp.files[0]); render(); }; });
  $('#epgo').onclick = async () => {
    const refs = Object.keys(CARDS.photos); if (!refs.length) return toast('Add at least one photo');
    const files = await Promise.all(refs.map(async c => new File([await (await fetch(CARDS.photos[c])).blob()], c + '.jpg', { type: 'image/jpeg' })));
    if (navigator.canShare && navigator.canShare({ files })) { try { await navigator.share({ files, title: 'Photos for staff cards: ' + nameCase((inst() || {}).name || '') }); CARDS.clear(); render(); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    files.forEach(f => { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); });
    toast(files.length + ' photo file(s) saved in Downloads: send them to the DEO office'); CARDS.clear(); render();
  };
};
