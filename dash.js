/* DASHBOARD — opening page. Each login sees only its own scope (the server enforces this):
   school -> itself; AEO -> its circle; DDEO -> middle schools; DEO office -> the whole district.
   The last figures are kept on the phone, so the page also opens offline. */
'use strict';

const DASH = (() => {
  const nf = n => (n == null || isNaN(n)) ? '–' : Number(n).toLocaleString('en-US');
  const pct = (a, b) => b ? Math.round(a * 1000 / b) / 10 : null;
  const key = emis => 'dash_' + (S.user ? S.user.code : '') + '_' + (emis || '');
  const ORDER = ['ECE', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const LV = { 'Higher Secondary': 'higher secondary', High: 'high', Middle: 'middle', Primary: 'primary', 'Training Institute': 'training' };
  const plural = (n, w) => nf(n) + ' ' + w + (n === 1 ? '' : 's');
  const fmtTime = s => { if (!s) return ''; const [d, t] = s.split(' '); const m = Number(d.slice(5, 7)); return `${Number(d.slice(8))} ${MONTHS[m - 1]} ${d.slice(0, 4)}, ${t || ''}`; };

  /* ---------- small building blocks ---------- */
  const fig = (value, label, note, cls) =>
    `<div class="db-fig ${cls || ''}"><div class="db-num">${value}</div><div class="db-lab">${label}</div>${note ? `<div class="db-note">${note}</div>` : ''}</div>`;

  const sec = (title, side, body, span) =>
    `<section class="db-sec ${span || ''}"><div class="db-sh"><h3>${title}</h3>${side ? `<span class="db-side">${side}</span>` : ''}</div>${body}</section>`;

  const empty = (text, action) => `<div class="db-empty">${text}${action ? ` ${action}` : ''}</div>`;

  /** horizontal bars: rows [{label, value, tip}] scaled to the largest */
  function hbars(rows, opts = {}) {
    const max = opts.max || Math.max(1, ...rows.map(r => r.value));
    return `<div class="db-hb">${rows.map(r => `<div class="db-hbr" tabindex="0" data-tip="${esc(r.tip || r.label + ': ' + nf(r.value))}">
      <span class="db-hbl">${esc(r.label)}</span><span class="db-hbt"><i class="${opts.cls || ''}" style="width:${Math.max(2, r.value * 100 / max)}%"></i></span>
      <span class="db-hbv">${opts.fmt ? opts.fmt(r.value) : nf(r.value)}</span></div>`).join('')}</div>`;
  }

  /** one stacked bar with a legend: parts [{label, value, cls}] */
  function meter(parts, total) {
    total = total || parts.reduce((s, p) => s + p.value, 0) || 1;
    return `<div class="db-meter">${parts.map(p => p.value ? `<i class="${p.cls}" style="flex:${p.value}" tabindex="0" data-tip="${esc(p.label)}: ${nf(p.value)} (${pct(p.value, total)}%)"></i>` : '').join('')}</div>
      <div class="db-legend">${parts.map(p => `<span><b class="db-sw ${p.cls}"></b>${esc(p.label)} <strong>${nf(p.value)}</strong></span>`).join('')}</div>`;
  }

  /** vertical columns (SVG) for enrolment by class */
  function columns(byClass) {
    const cls = ORDER.filter(c => byClass[c]);
    if (!cls.length) return '';
    const max = Math.max(...cls.map(c => byClass[c]));
    const W = 100 / cls.length;
    return `<div class="db-cols" role="img" aria-label="Enrolment by class">${cls.map(c => {
      const h = Math.max(3, byClass[c] * 100 / max);
      return `<div class="db-col" tabindex="0" data-tip="Class ${c}: ${nf(byClass[c])} students" style="width:${W}%">
        <div class="db-colbar"><i style="height:${h}%"></i></div><span>${c}</span></div>`;
    }).join('')}</div><div class="db-axisnote">Highest: ${nf(max)} students</div>`;
  }

  /* ---------- the page ---------- */
  function render(d) {
    const single = d.single, E = d.enrol, P = d.posts, St = d.staff, R = d.results, F = d.fees, W = d.work;
    const lv = d.institutions.levels || {};
    const levelLine = ['Higher Secondary', 'High', 'Middle', 'Primary', 'Training Institute'].filter(k => lv[k])
      .map(k => `${nf(lv[k])} ${LV[k]}`).join(', ');
    const passRate = pct(R.passed, R.appeared);
    const vacRate = pct(P.vacant, P.sanctioned);
    const ptr = St.teaching ? Math.round(E.total / St.teaching) : null;

    /* hero */
    const heroFigs = single
      ? fig(nf(E.total), 'Students enrolled', E.total ? `${nf(E.boys)} boys, ${nf(E.girls)} girls` : 'Not entered yet')
        + fig(nf(St.total), 'Staff on register', St.total ? `${nf(St.teaching)} teaching` : 'None entered yet')
        + (P.atCircle ? fig('–', 'Vacant posts', 'Sanctioned at AEO circle level')
          : fig(nf(P.vacant), 'Vacant posts', P.sanctioned ? `of ${nf(P.sanctioned)} sanctioned` : '', P.vacant ? 'warn' : ''))
        + fig(passRate == null ? '–' : passRate + '%', 'Pass rate', R.exam ? esc(R.exam) : 'No result entered yet')
      : fig(`${nf(E.reporting)}<small>/${nf(d.institutions.total)}</small>`, 'Institutions reporting', 'Enrolment updated this or last month')
        + fig(nf(E.total), 'Students enrolled', E.census ? `EMIS census: ${nf(E.census)}` : '')
        + fig(nf(St.total), 'Staff on register', `${nf(St.verified)} tentatively verified`)
        + fig(nf(P.vacant), 'Vacant posts', P.sanctioned ? `${vacRate}% of ${nf(P.sanctioned)} sanctioned` : '', 'warn');

    const hero = `<section class="db-hero">
      <div class="db-ht"><div><div class="db-org">E&amp;SE Department, Azad Jammu &amp; Kashmir</div>
        <h2>${esc(nameCase(d.scope))}</h2><div class="db-meta">${single ? esc(inst().level || '') : esc(levelLine)}${d.institutions.offices && !single ? ` and ${plural(d.institutions.offices, 'office')}` : ''}</div></div>
        <button class="db-refresh" onclick="DASH.refresh()" aria-label="Refresh figures">Refresh</button></div>
      <div class="db-figs">${heroFigs}</div>
      <div class="db-stamp">Figures as of ${esc(fmtTime(d.generated))}</div></section>`;

    /* needs attention: every line opens the screen where it is dealt with */
    const att = [];
    const officer = !single && role() !== 'SCHOOL';
    if (W.pendingApprovals) att.push(['crit', W.pendingApprovals, 'items waiting for your approval', "DASHGO('approvals')"]);
    if (W.returned) att.push(['crit', W.returned, 'entries returned for correction', "window.scrollTo(0,document.body.scrollHeight)"]);
    if (!single && W.notReporting) att.push(['warn', W.notReporting, 'institutions have not updated enrolment this month or last', "DASHGO('report','compliance')"]);
    if (single && !E.total) att.push(['warn', 1, 'enrolment for this month is not entered', "DASHGO('enrol')"]);
    if (St.total - St.verified) att.push(['info', St.total - St.verified, 'staff records not yet verified', officer ? "DASHGO('approvals','Employees')" : "DASHGO('staff')"]);
    if (W.transfers) att.push(['info', W.transfers, 'transfers in process', officer ? "DASHGO('approvals','Transfers')" : "DASHGO('staff')"]);
    if (d.retiring.count) att.push(['info', d.retiring.count, 'employees reach age 60 within 12 months', officer ? "DASHGO('report','retirements')" : "document.getElementById('dbret').scrollIntoView({behavior:'smooth'})"]);
    const IM = !single && d.impl ? d.impl : null;
    const attention = sec('Needs attention', att.length ? '' : 'All clear',
      att.length ? `<ul class="db-att">${att.map(([lvl, n, t, go]) => `<li class="${lvl} db-tap" tabindex="0" role="button" onclick="${go}" onkeydown="if(event.key==='Enter')this.click()"><span class="db-cnt">${nf(n)}</span><span class="db-att-t">${t}</span><span class="chev">›</span></li>`).join('')}</ul>`
        : empty('Nothing is waiting. All entries are up to date.'), IM ? 'db-s4' : 'db-s12');

    /* implementation index in brief (officers) */
    const implSec = IM ? sec('Implementation', `${plural(IM.count, 'institution')}`, `<div class="db-impl">
        <div class="db-implr" onclick="DASHGO('impl')" role="button" tabindex="0">${typeof IMPLC !== 'undefined' ? IMPLC.ring(IM.avg, 120) : `<b>${IM.avg}</b>`}<span>average index</span></div>
        <div class="db-impld"><div class="ichips">${[['green', IM.green, 'fully implemented'], ['amber', IM.amber, 'in progress'], ['red', IM.red, 'getting started']].map(([b, n, w]) => `<button class="ich ${b}" onclick="DASHGO('impl','${b}')"><b>${nf(n)}</b>${w}</button>`).join('')}</div>
          ${IM.units.length > 1 ? `<h4>Average by ${IM.by.toLowerCase()}</h4>${hbars(IM.units.map(u => ({ label: u.name, value: u.avg, tip: `${u.name}: average ${u.avg} of 100, ${plural(u.n, 'institution')}` })), { fmt: v => v + '/100', cls: 'v1', max: 100 })}` : ''}
          <button class="btn alt" onclick="DASHGO('impl')">Open implementation index</button></div></div>`, 'db-s8') : '';

    /* staffing */
    const staffBody = (P.sanctioned ? meter([{ label: 'Filled', value: P.filled, cls: 'v1' }, { label: 'Vacant', value: P.vacant, cls: 'vw' }], P.sanctioned)
      : P.atCircle ? `<p class="db-p">Posts of primary schools are sanctioned at AEO circle level; the AEO's dashboard shows the vacancy position.</p>` : '')
      + `<div class="db-mini">
        ${fig(St.nonRegular ? nf(St.nonRegular) : '0', 'Non-regular', 'Temporary, ad hoc, contract')}
        ${fig(nf(St.outOfTitle), 'Against another post', [St.currentCharge ? nf(St.currentCharge) + ' current charge' : '', St.officiating ? nf(St.officiating) + ' officiating' : '', St.basisUnstated ? nf(St.basisUnstated) + ' basis not stated' : ''].filter(Boolean).join(' · ') || 'Own title differs from post', St.basisUnstated ? 'warn' : '')}
        ${fig(nf(St.charges), 'Holding charge', 'Additional or current')}
        ${fig(ptr == null ? '–' : '1 : ' + ptr, 'Pupils per teacher', ptr == null ? 'Needs staff and enrolment' : `${nf(St.teaching)} teaching staff`)}
      </div>`
      + (P.topVacant.length ? `<h4>Most vacant posts</h4>${hbars(P.topVacant.map(v => ({ label: v.title, value: v.vacant, tip: `${v.title}: ${v.vacant} vacant` })), { cls: 'vw' })}` : '');
    const staffing = sec('Staff and posts', P.sanctioned ? `${vacRate}% vacant` : '', staffBody, 'db-s8');

    /* students */
    const studentsBody = E.total ? `${columns(E.byClass)}
      <div class="db-split" tabindex="0" data-tip="Boys ${nf(E.boys)}, girls ${nf(E.girls)}"><i class="v1" style="flex:${E.boys || 0.0001}"></i><i class="v2" style="flex:${E.girls || 0.0001}"></i></div>
      <div class="db-legend"><span><b class="db-sw v1"></b>Boys <strong>${nf(E.boys)}</strong></span><span><b class="db-sw v2"></b>Girls <strong>${nf(E.girls)}</strong></span>
      ${E.newAdm ? `<span>New admissions <strong>${nf(E.newAdm)}</strong></span>` : ''}</div>`
      : empty('No enrolment has been entered for the last two months.', single ? `<button class="btn alt" onclick="go('enrol')">Enter enrolment</button>` : '');
    const students = sec('Students by class', E.total ? plural(E.total, 'student') : '', studentsBody, 'db-s6');

    /* fees */
    const feeBody = F.month ? `${hbars([
        { label: 'Expected', value: F.expected, tip: 'Expected from enrolment at notified rates: Rs ' + nf(F.expected) },
        { label: 'Collected', value: F.collected, tip: 'Collected: Rs ' + nf(F.collected) },
        { label: 'Deposited', value: F.deposited, tip: 'Deposited by challan: Rs ' + nf(F.deposited) }], { fmt: v => 'Rs ' + nf(v) })}
      <div class="db-mini db-mini3">
        ${fig(F.expected ? pct(F.collected, F.expected) + '%' : '–', 'Collected of expected', F.short || F.excess ? [F.short ? 'Rs ' + nf(F.short) + ' short' : '', F.excess ? 'Rs ' + nf(F.excess) + ' over' : ''].filter(Boolean).join(' · ') : '', F.short ? 'warn' : '')}
        ${fig(F.collected ? pct(F.deposited, F.collected) + '%' : '–', 'Deposited of collected')}
        ${fig('Rs ' + nf(Math.max(0, F.collected - F.deposited)), 'Not yet deposited', '', F.collected - F.deposited > 0 ? 'warn' : '')}
      </div>`
      : empty(single && inst().level === 'Primary' ? 'Primary-school fees are entered by the AEO.' : 'No fee collection has been entered yet.',
        single && inst().level !== 'Primary' ? `<button class="btn alt" onclick="go('fees')">Enter fees</button>` : '');
    const fees = sec('Fees', F.month ? monthLabel(F.month) + (single ? '' : `, ${plural(F.schools, 'institution')}`) : '', feeBody, 'db-s6');

    /* learning outcomes */
    const rc = ORDER.filter(c => R.byClass && R.byClass[c] && R.byClass[c].appeared);
    const T = R.trend || [];
    const prevT = T.length > 1 ? T[T.length - 2] : null, lastT = T.length ? T[T.length - 1] : null;
    const change = prevT && lastT ? Math.round((pct(lastT.passed, lastT.appeared) - pct(prevT.passed, prevT.appeared)) * 10) / 10 : null;
    const arrow = v => v == null ? '–' : (v > 0 ? '▲ +' : v < 0 ? '▼ ' : '') + v + ' pts';
    const G = [['aplus', 'a', 'A+ and A', 'g1'], ['b', 'c', 'B and C', 'g2'], ['d', 'e', 'D and E', 'g3'], ['f', null, 'F (failed)', 'g4']];
    const trendChart = T.length ? `<div class="db-tr" role="img" aria-label="Grade spread by examination">${T.map(t => {
        const tot = t.appeared || 1;
        return `<div class="db-trc" tabindex="0" data-tip="${esc(t.label)}: pass rate ${pct(t.passed, t.appeared)}%, ${nf(t.appeared)} appeared${single ? '' : ' in ' + plural(t.schools, 'institution')}. ${G.map(g => `${g[2]} ${pct((t[g[0]] || 0) + (g[1] ? t[g[1]] || 0 : 0), tot)}%`).join(', ')}">
          <div class="db-trp">${pct(t.passed, t.appeared)}%</div>
          <div class="db-trb">${G.slice().reverse().map(g => { const v = (t[g[0]] || 0) + (g[1] ? t[g[1]] || 0 : 0); return v ? `<i class="${g[3]}" style="flex:${v}"></i>` : ''; }).join('')}</div>
          <span>${esc(t.label)}</span></div>`; }).join('')}</div>
      <div class="db-legend">${G.map(g => `<span><b class="db-sw ${g[3]}"></b>${g[2]}</span>`).join('')}</div>
      ${T.length < 2 ? '<p class="db-p db-small">The trend builds up as monthly tests are entered each month.</p>' : ''}` : '';
    const heat = v => v == null ? '' : v < 40 ? 'h1' : v < 55 ? 'h2' : v < 70 ? 'h3' : v < 85 ? 'h4' : 'h5';
    const Gd = R.grid || { classes: [], rows: [] };
    const gridHtml = Gd.rows.length ? `<div class="db-tw"><table class="db-heat"><thead><tr><th>Subject</th>${Gd.classes.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>
      ${Gd.rows.map(r => `<tr><td>${esc(r.subject)}</td>${r.cells.map((c, k) => c ? `<td class="${heat(c[0])}" tabindex="0" data-tip="${esc(r.subject)}, Class ${Gd.classes[k]}: ${c[0]}% passed (${nf(c[1])} appeared)">${Math.round(c[0])}</td>` : '<td class="h0"></td>').join('')}</tr>`).join('')}
      </tbody></table></div>
      <div class="db-legend db-heatkey"><span><b class="db-sw h1"></b>below 40%</span><span><b class="db-sw h2"></b>40–54</span><span><b class="db-sw h3"></b>55–69</span><span><b class="db-sw h4"></b>70–84</span><span><b class="db-sw h5"></b>85 and above</span></div>` : '';
    const C = R.compare || [];
    const cmp = C.length ? `<h4>${C.some(x => x.gap) ? 'Top 10 and bottom 10 institutions' : 'Institutions ranked'} by latest pass rate</h4>
      <div class="db-tw"><table class="db-t db-rank"><thead><tr><th class="n">Rank</th><th>Institution</th><th>Latest exam</th><th class="n">Pass rate</th><th class="n">Change</th><th class="n">A+ and A</th></tr></thead><tbody>
      ${C.map(x => x.gap ? `<tr class="db-gap"><td colspan="6">${nf(x.gap)} more institutions in between</td></tr>`
        : `<tr onclick="pick('${esc(x.emis)}')" class="db-click"><td class="n">${x.rank}</td><td><b>${esc(nameCase(x.name))}</b><span>${esc(x.level)}${x.halqa ? ', ' + esc(x.halqa) : ''}</span></td>
          <td>${esc(x.exam)}</td><td class="n"><b>${x.pass}%</b></td><td class="n ${x.change > 0 ? 'db-up' : x.change < 0 ? 'db-down' : ''}">${arrow(x.change)}</td><td class="n">${x.top}%</td></tr>`).join('')}
      </tbody></table></div>` : '';
    const resBody = R.exam ? `<div class="db-mini">
        ${fig(passRate + '%', 'Pass rate', `${nf(R.passed)} of ${nf(R.appeared)} passed`)}
        ${fig(arrow(change), 'Change in pass rate', prevT ? 'Since ' + esc(prevT.label) : 'Needs two examinations', change > 0 ? 'up' : change < 0 ? 'warn' : '')}
        ${fig(pct(R.top, R.appeared) + '%', 'Scored A+ or A', '70% marks and above')}
        ${fig(pct(R.appeared - R.passed, R.appeared) + '%', 'Failed', `${nf(R.appeared - R.passed)} students`, R.appeared - R.passed ? 'warn' : '')}
      </div>
      <div class="db-two">
        <div><h4>Grade spread by examination</h4>${trendChart}</div>
        <div><h4>Pass rate by class, ${esc(R.examLabel || R.exam)}</h4>${hbars(rc.map(c => ({ label: 'Class ' + c, value: pct(R.byClass[c].passed, R.byClass[c].appeared),
          tip: `Class ${c}: ${R.byClass[c].passed} of ${R.byClass[c].appeared} passed` })), { fmt: v => v + '%' })}</div>
      </div>
      ${gridHtml ? `<h4>Pass rate by subject and class, ${esc(R.examLabel || R.exam)}</h4>${gridHtml}` : ''}
      ${cmp}`
      : empty('No exam result has been entered yet. Monthly test and term results entered by schools appear here as trends, subject-wise pass rates' + (single ? '.' : ' and school rankings.'),
        single ? `<button class="btn alt" onclick="go('results')">Enter results</button>` : '');
    const results = sec('Learning outcomes', R.exam ? `Latest: ${esc(R.examLabel || R.exam)}` : '', resBody, 'db-s12');

    /* buildings and facilities */
    const I = d.infra || { entered: 0, total: 0, list: [] };
    let infraBody;
    if (!I.entered) infraBody = empty(single ? 'The building and facilities profile has not been entered yet.' : 'No institution has entered its building and facilities profile yet.',
      single ? `<button class="btn alt" onclick="go('building')">Enter profile</button>` : '');
    else if (single) {
      const f = I.list[0];
      infraBody = `<div class="db-mini">
        ${fig(I.studentsPerRoom == null ? '–' : nf(I.studentsPerRoom), 'Students per usable classroom', I.classroomsUsable ? plural(I.classroomsUsable, 'usable classroom') : 'No usable classroom', I.studentsPerRoom > 40 ? 'warn' : '')}
        ${fig(I.seated == null ? '–' : I.seated + '%', 'Students with a seat', 'Desks and tablet chairs', I.seated != null && I.seated < 60 ? 'warn' : '')}
        ${fig(I.shelterless ? 'Shelterless' : I.dangerous ? 'Dangerous' : I.majorRepair ? 'Major repair' : 'Sound', 'Building', '', I.shelterless || I.dangerous ? 'warn' : 'up')}
        ${fig(I.noWater || I.noToilet || I.noElectricity || I.noWall ? [I.noWater && 'water', I.noToilet && 'toilet', I.noElectricity && 'power', I.noWall && 'wall'].filter(Boolean).join(', ') : 'Complete', 'Basic facilities missing', '', I.noWater || I.noToilet ? 'warn' : 'up')}
      </div>${f ? `<p class="db-p db-small">Flagged: ${esc(f.what)}.</p>` : ''}`;
    } else {
      const probs = [['shelterless', I.shelterless, 'Shelterless'], ['dangerous', I.dangerous, 'Dangerous buildings'], ['noWater', I.noWater, 'No drinking water'], ['noToilet', I.noToilet, 'No usable toilet'],
        ['noElectricity', I.noElectricity, 'No electricity'], ['noWall', I.noWall, 'No boundary wall'], ['noUsableDesks', I.noUsableDesks, 'No furniture']].filter(x => x[1]);
      infraBody = `<div class="db-mini">
        ${fig(`${nf(I.entered)} / ${nf(I.total)}`, 'Profiles entered', pct(I.entered, I.total) + '% of institutions', I.entered < I.total ? 'warn' : 'up')}
        ${fig(I.studentsPerRoom == null ? '–' : nf(I.studentsPerRoom), 'Students per usable classroom', 'Where profiles are entered')}
        ${fig(I.seated == null ? '–' : I.seated + '%', 'Students with a seat', 'Desks and tablet chairs')}
        ${fig(nf(I.rented), 'In rented buildings', '')}
      </div>
      ${probs.length ? hbars(probs.map(x => ({ label: x[2], value: x[1], tip: `${x[2]}: ${plural(x[1], 'institution')}` })), { cls: 'vw' }) : '<p class="db-p">No shortage flagged in the profiles entered so far.</p>'}
      ${I.list.length ? `<div class="db-nr">${I.list.slice(0, 8).map(i => `<button class="db-chip" onclick="pick('${esc(i.emis)}')" title="${esc(i.what)}">${esc(nameCase(i.name))}</button>`).join('')}</div>` : ''}`;
    }
    const infra = sec('Buildings and facilities', I.entered && !single ? plural(I.entered, 'profile') : '', infraBody, single ? 'db-s12' : 'db-s6');

    /* attendance */
    const AT = d.att || { started: false };
    let attBody;
    if (!AT.started) attBody = empty(single ? 'Attendance has not been marked yet. Teacher attendance is required from 1 December 2026.' : 'No institution has marked attendance yet. Teacher attendance is required from 1 December 2026.',
      single ? `<button class="btn alt" onclick="go('attendance')">Mark attendance</button>` : '');
    else {
      const T = AT.staff, sp = AT.students.enrolled ? pct(AT.students.present, AT.students.enrolled) : null;
      attBody = `<p class="db-p db-small">${AT.today ? 'Today' : 'Last day marked'}: ${esc(fmtTime(AT.date).replace(', ', ''))}${AT.closed ? ` · ${plural(AT.closed, 'institution')} closed` : ''}</p><div class="db-mini">
        ${single ? fig(T.marked ? `${nf(T.present)}<small>/${nf(T.total)}</small>` : '–', 'Staff present', T.marked < T.total ? `${nf(T.total - T.marked)} not marked` : 'all marked', T.marked < T.total ? 'warn' : 'up')
          : fig(`${nf(AT.marked)}<small>/${nf(AT.institutions)}</small>`, 'Institutions marked', AT.marked ? `${nf(AT.onTime)} by 11:00` : '', AT.marked < AT.institutions ? 'warn' : 'up')}
        ${fig(T.marked ? pct(T.present, T.marked) + '%' : '–', 'Staff present', single ? '' : `${nf(T.present)} of ${nf(T.marked)} marked`)}
        ${fig(nf(T.late), 'Arrived late', T.early ? `${nf(T.early)} left early` : '', T.late ? 'warn' : '')}
        ${fig(nf(T.absent), 'Absent without leave', `${nf(T.leave)} on leave${T.half ? ` · ${nf(T.half)} half leave` : ''}${T.duty ? ` · ${nf(T.duty)} on duty` : ''}`, T.absent ? 'warn' : '')}
        ${fig(sp == null ? '–' : sp + '%', 'Students present', AT.students.schools ? (single ? `${nf(AT.students.present)} of ${nf(AT.students.enrolled)}` : `${plural(AT.students.schools, 'school')} marked`) : 'not marked')}
      </div>
      ${T.noDeparture ? `<p class="db-p db-small">${plural(T.noDeparture, 'departure')} not yet recorded.</p>` : ''}
      ${!single && AT.notMarked && AT.notMarked.length ? `<p class="db-p db-small">Not marked${AT.notMarkedCount > AT.notMarked.length ? ` (${nf(AT.notMarkedCount)}; first ${AT.notMarked.length})` : ''}</p><div class="db-nr">${AT.notMarked.map(i => `<button class="db-chip" onclick="pick('${esc(i.emis)}')">${esc(nameCase(i.name))}</button>`).join('')}</div>` : ''}
      ${!single && AT.absentList.length ? `<p class="db-p db-small">Staff absent without leave</p><div class="db-nr">${AT.absentList.map(i => `<button class="db-chip" onclick="pick('${esc(i.emis)}')">${esc(nameCase(i.name))} <span class="db-no">${i.n}</span></button>`).join('')}</div>` : ''}`;
    }
    const attSec = sec('Attendance', '', attBody, 'db-s12');

    /* student registers */
    const RG = d.reg || { schools: 0, total: 0, reasons: {}, gap: [] };
    let regBody;
    if (!RG.schools) regBody = empty(single ? 'The student register has not been started.' : 'No school has started its student register yet.', single ? `<button class="btn alt" onclick="go('students')">Open register</button>` : '');
    else {
      const reasons = Object.keys(RG.reasons).map(k => ({ label: k, value: RG.reasons[k], tip: `${k}: ${plural(RG.reasons[k], 'child')}` })).sort((a, b) => b.value - a.value);
      regBody = `<div class="db-mini">
        ${single ? fig(nf(RG.enrolled), 'Children in the register', `${nf(RG.boys)} boys · ${nf(RG.girls)} girls`) : fig(`${nf(RG.schools)} / ${nf(RG.total)}`, 'Registers started', pct(RG.schools, RG.total) + '% of institutions', RG.schools < RG.total ? 'warn' : 'up')}
        ${single ? fig(nf(RG.admitted12), 'Admitted, last 12 months', '') : fig(nf(RG.enrolled), 'Children registered', `${nf(RG.boys)} boys · ${nf(RG.girls)} girls`)}
        ${fig(nf(RG.dropouts12), 'Dropouts, last 12 months', RG.left12 ? `of ${plural(RG.left12, 'leaver')}` : '', RG.dropouts12 ? 'warn' : '')}
        ${fig(RG.enrolled ? pct(RG.withBform, RG.enrolled) + '%' : '–', 'With B-Form', `${nf(RG.orphans)} orphans · ${nf(RG.disabled)} with disability`)}
      </div>
      ${reasons.length ? `<p class="db-p db-small">Why children dropped out</p>` + hbars(reasons, { cls: 'vw' }) : ''}
      ${RG.gap.length ? `<p class="db-p db-small">Register and reported enrolment differ</p><div class="db-nr">${RG.gap.map(g => `<button class="db-chip" onclick="pick('${esc(g.emis)}')" title="register ${g.register}, reported ${g.reported}">${esc(nameCase(g.name))} <span class="db-no">${g.register} / ${g.reported}</span></button>`).join('')}</div>` : ''}`;
    }
    const regSec = sec('Student registers', RG.schools && !single ? plural(RG.schools, 'school') : '', regBody, single ? 'db-s12' : 'db-s6');

    /* retirements */
    const ret = d.retiring.count ? `<ul class="db-ret">${d.retiring.next.map(r => `<li><div><b>${esc(r.name)}</b><span>${esc(r.designation)}${single ? '' : ', ' + esc(r.inst)}</span></div><time>${esc(fmtTime(r.date).replace(', ', ''))}</time></li>`).join('')}</ul>
      ${d.retiring.count > d.retiring.next.length ? `<div class="db-more">and ${nf(d.retiring.count - d.retiring.next.length)} more</div>` : ''}`
      : empty('No employee reaches age 60 in the next 12 months.');
    const retire = sec('Reaching age 60', 'next 12 months', ret, 'db-s4').replace('<section ', '<section id="dbret" ');

    /* breakdown */
    let table = '';
    if (d.units && d.units.length) {
      const halqa = d.role === 'DEO_OFFICE' || d.role === 'ADMIN';
      const maxS = Math.max(1, ...d.units.map(u => u.students));
      table = sec(halqa ? 'By Halqa' : 'By institution', halqa ? '' : plural(d.units.length, 'institution'),
        `<div class="db-tw"><table class="db-t"><thead><tr><th>${halqa ? 'Halqa' : 'Institution'}</th>${halqa ? '<th class="n">Reporting</th>' : '<th>Updated</th>'}
        <th class="db-tsb">Students</th><th class="n">Staff</th><th class="n">Pupils / teacher</th><th class="n">Vacant posts</th><th class="n">Pass rate</th>${halqa ? '<th class="n">Profiles</th>' : ''}</tr></thead><tbody>
        ${d.units.map(u => `<tr ${u.emis ? `onclick="pick('${esc(u.emis)}')" class="db-click"` : ''}><td><b>${esc(nameCase(u.name))}</b><span>${esc(u.sub)}</span></td>
          ${halqa ? `<td class="n">${nf(u.reporting)}/${nf(u.institutions)}</td>` : `<td>${u.lastMonth ? `<span class="db-ok">${monthLabel(u.lastMonth)}</span>` : '<span class="db-no">Not updated</span>'}</td>`}
          <td class="db-tsb"><span class="db-tbar"><i style="width:${u.students * 100 / maxS}%"></i></span>${nf(u.students)}</td>
          <td class="n">${nf(u.staff)}</td><td class="n">${u.ptr == null ? '–' : u.ptr}</td><td class="n">${u.vacant == null ? '–' : nf(u.vacant)}</td>
          <td class="n">${u.pass == null ? '–' : u.pass + '%'}</td>${halqa ? `<td class="n">${nf(u.profiles || 0)}${u.problems ? ` <span class="db-no">(${u.problems})</span>` : ''}</td>` : ''}</tr>`).join('')}</tbody></table></div>`, 'db-s12');
    }

    const rest = `${implSec}${attSec}${staffing}${retire}${results}${students}${fees}${regSec}${infra}${table}`;
    return { hero: `<div class="db">${hero}</div>`, att: `<div class="db db-attw"><div class="db-grid">${attention}</div></div>`, rest: `<div class="db"><div class="db-grid">${rest}</div></div>`,
      grid: `<div class="db"><div class="db-grid">${attention}${rest}</div></div>` };
  }

  /* ---------- tooltip (hover on desktop, tap on phones) ---------- */
  let tip;
  function bindTips(root) {
    if (!tip) { tip = document.createElement('div'); tip.className = 'db-tip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
    const show = el => {
      tip.textContent = el.dataset.tip; tip.style.opacity = 1;
      const r = el.getBoundingClientRect(), tw = tip.offsetWidth;
      tip.style.left = Math.min(window.innerWidth - tw - 8, Math.max(8, r.left + r.width / 2 - tw / 2)) + 'px';
      tip.style.top = (r.top + window.scrollY - tip.offsetHeight - 8) + 'px';
    };
    const hide = () => { tip.style.opacity = 0; };
    root.querySelectorAll('[data-tip]').forEach(el => {
      el.addEventListener('pointerenter', () => show(el)); el.addEventListener('pointerleave', hide);
      el.addEventListener('focus', () => show(el)); el.addEventListener('blur', hide);
      el.addEventListener('click', () => show(el));
    });
    window.addEventListener('scroll', hide, { passive: true });
  }

  /* ---------- loading ---------- */
  let target = null;
  /** hero goes into el; the detail grid into #dash2 when the page has one (school home puts data entry in between) */
  function paint(el, d) {
    if (typeof el === 'function') return el(d);   // v4O: the school home takes the figures and draws them itself
    const r = render(d), el2 = document.getElementById('dash2');
    // school home: what needs attention comes straight after the summary, before data entry (v4L)
    if (el2) { el.innerHTML = r.hero + r.att; el2.innerHTML = r.rest; bindTips(el2); } else { el.innerHTML = r.hero + r.grid; }
    bindTips(el);
  }
  async function load(el, emis, fresh) {
    target = { el, emis };
    const cached = LS.get(key(emis));
    if (cached) paint(el, cached);
    else if (typeof el !== 'function') el.innerHTML = `<div class="db-loading">${navigator.onLine ? 'Loading figures…' : 'Figures appear here after the first connection to the internet.'}</div>`;
    if (!navigator.onLine) return;
    // v4N.3: figures less than a minute old are not asked for again; after a send, fresh figures at most every 3 minutes
    const at = LS.get(key(emis) + '_at', 0), age = Date.now() - at;
    if (cached && !fresh && age < 60e3) return;
    // v4N.8b: a request that got no answer counts as asked: the next try waits 2 minutes (with figures on screen); one request at a time
    if (cached && !fresh && Date.now() - (S.dashTry && S.dashTry[key(emis)] || 0) < 120e3) return;
    if (!fresh && S.dashStale && age < 180e3) S.dashStale = false;
    return once('dash:' + key(emis), async () => {
      (S.dashTry = S.dashTry || {})[key(emis)] = Date.now();
      try {
        const stale = fresh || S.dashStale; S.dashStale = false;
        const j = await api('dashboard', Object.assign({ fresh: stale ? 1 : 0 }, emis ? { emis } : {}), 45000, fresh || !cached ? { now: 1 } : null);
        if (j.ok && j.dash) { LS.set(key(emis), j.dash); LS.set(key(emis) + '_at', Date.now()); const t = target; if (t && (typeof t.el === 'function' || document.body.contains(t.el)) && key(t.emis) === key(emis)) paint(t.el, j.dash); }
      } catch (e) { /* keep cached figures */ }
    });
  }
  /** from a dashboard line to the screen that deals with it; an approvals type or an implementation colour is pre-selected */
  window.DASHGO = (view, x) => {
    if (view === 'approvals') { LS.set('a_kind', x || ''); return go('approvals'); }
    if (view === 'report') return go('report', { id: x });
    if (view === 'impl') { LS.set('iband', x || ''); LS.set('ih', ''); LS.set('il', ''); return go('impl'); }
    go(view);
  };
  const credit = () => `<footer class="db-credit">Conceived and developed by Dr. Muhammad Naeem Khwaja, District Education Officer (Male), Muzaffarabad.<br><a href="#" onclick="go('about');return false">About this app</a></footer>`;
  return {
    load, render, credit,
    refresh() { if (!target) return; if (!navigator.onLine) return toast('Refreshing needs internet'); toast('Refreshing figures'); load(target.el, target.emis, true); }
  };
})();
