/* Box Count Tiers view (v20261219c). Plain JS, read-only. Rows shown newest first; Boxes Left is still worked out oldest to newest. */
// Starts from December 1, 2026 (Dec 1 complete morning physical count).
// Four sales columns:
//   Carton Retail: Retail Night End sales (daily product/category totals; carton & retail orders)
//   Box Retail (1-10): tracked 1 to 10 box orders
//   Wholesale (11-20): tracked 11 to 20 box orders
//   Bulk Wholesale (21+): tracked 21+ box orders
// Tracks running Boxes Left from each complete morning physical count (Dec 1, Dec 6, and any future full count),
// subtracting daily sales and adding reloads and net trade adjustments.

const BT_START_DATE = '2026-12-01';
const BT_FOUND_RELOAD = /^found product (reload|delivery)/i;

async function btLoadAllMovements(fromDate) {
  const pageSize = 1000;
  let from = 0;
  const all = [];
  while (true) {
    let query = sb.from('movements')
      .select('id, move_date, move_type, quantity_boxes, stock_delta, customer_id, delivery_group, note, source_note, source')
      .order('move_date', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (fromDate) query = query.gte('move_date', fromDate);
    const rows = await q(query);
    all.push(...rows);
    if (rows.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

async function btLoadNightEnds(fromDate) {
  try {
    return await q(
      sb.from('retail_night_ends')
        .select('business_date, retail_boxes_out, wholesale_boxes_out')
        .gte('business_date', fromDate)
        .order('business_date', { ascending: true })
    );
  } catch (e) {
    if (/retail_night_ends|schema cache|does not exist|PGRST205/i.test(e.message || '')) return [];
    throw e;
  }
}

async function btLoadAcctEntries() {
  try {
    return await q(
      sb.from('app_settings')
        .select('key, value')
        .like('key', 'acctentry:%')
    );
  } catch (e) {
    return [];
  }
}

function btWeekStart(iso) {
  // Sunday-to-Saturday week
  const d = new Date(iso + 'T12:00:00Z');
  const dow = d.getUTCDay(); // 0 = Sun .. 6 = Sat
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

function btMonthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function btShortDay(iso) {
  return new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function btShortRange(startIso, endIso) {
  const s = new Date(startIso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const e = new Date(endIso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return s + ' – ' + e;
}

function btAdjHtml(stockIn, tradeNet) {
  const parts = [];
  if (stockIn) parts.push('<span class="pos">+' + f2(stockIn) + '</span>');
  if (tradeNet) {
    const cls = tradeNet > 0 ? 'pos' : 'neg';
    parts.push('<span class="' + cls + '">' + sgn(tradeNet) + ' trd</span>');
  }
  return parts.length ? parts.join(' <span class="muted">/</span> ') : '<span class="muted">—</span>';
}

function btIsFoundOnCount(m, compSet) {
  if (m.move_type !== 'restock_in' || !compSet.has(m.move_date)) return false;
  return BT_FOUND_RELOAD.test((m.note || '').trim()) || /^found product/i.test((m.source_note || '').trim());
}

function btIsReturn(m) {
  if (!m) return false;
  if (m.source === 'return') return true;
  return m.move_type === 'adjustment' && /\[\[return(?: |\])/i.test(String(m.note || ''));
}

function computeBoxTiers(compDates, countTotalsRows, movements, nightEndRows, acctEntryRows, currentExp) {
  const compSet = new Set(compDates);
  const countByDate = {};
  countTotalsRows.forEach(r => {
    countByDate[r.count_date] = r2((countByDate[r.count_date] || 0) + Number(r.total_boxes || 0));
  });

  const movByDay = {};
  let lastDate = BT_START_DATE;
  movements.forEach(m => {
    if (m.move_date < BT_START_DATE) return;
    if (!movByDay[m.move_date]) movByDay[m.move_date] = [];
    movByDay[m.move_date].push(m);
    if (m.move_date > lastDate) lastDate = m.move_date;
  });

  const rneByDay = {};
  (nightEndRows || []).forEach(r => {
    if (r.business_date < BT_START_DATE) return;
    rneByDay[r.business_date] = r;
    if (r.business_date > lastDate) lastDate = r.business_date;
  });

  compDates.forEach(d => { if (d >= BT_START_DATE && d > lastDate) lastDate = d; });

  // Pre-group account delivery entries by date (used for days like Dec 1-5 that have retail_night_ends without movements)
  const aeByDay = {};
  (acctEntryRows || []).forEach(row => {
    let v = row.value;
    if (typeof v === 'string') {
      try { v = JSON.parse(v); } catch (e) { return; }
    }
    if (!v || !v.date || v.date < BT_START_DATE) return;
    const lines = Array.isArray(v.lines) ? v.lines : [];
    const boxes = r2(lines.reduce((a, l) => a + Number(l.boxes || 0), 0));
    if (boxes > 0) {
      if (!aeByDay[v.date]) aeByDay[v.date] = [];
      aeByDay[v.date].push(boxes);
    }
  });

  const eligibleCounts = compDates.filter(d => d <= BT_START_DATE).sort();
  const startAnchorDate = eligibleCounts.length ? eligibleCounts[eligibleCounts.length - 1] : BT_START_DATE;
  const startAnchorTotal = countByDate[startAnchorDate] != null ? countByDate[startAnchorDate] : 0;

  const latestCountDate = compDates.length ? compDates[compDates.length - 1] : startAnchorDate;
  const latestCountTotal = countByDate[latestCountDate] != null ? countByDate[latestCountDate] : startAnchorTotal;

  const daily = [];
  let bal = startAnchorTotal;
  let cur = BT_START_DATE;
  while (cur <= lastDate) {
    let countReset = null;
    if (compSet.has(cur) && countByDate[cur] != null) {
      bal = countByDate[cur];
      countReset = bal;
    }

    const ms = movByDay[cur] || [];
    const hasSalesMov = ms.some(m => m.move_type === 'retail_out' || m.move_type === 'wholesale_out');

    let cartonRetail = 0;
    let boxRetail = 0;
    let wholesale = 0;
    let bulk = 0;

    if (hasSalesMov) {
      const wsGroups = {};
      ms.forEach(m => {
        const qty = Number(m.quantity_boxes || 0);
        if (m.move_type === 'retail_out') {
          cartonRetail += qty;
        } else if (m.move_type === 'wholesale_out') {
          const gk = m.delivery_group
            ? 'dg:' + m.delivery_group
            : (m.customer_id != null ? 'c:' + m.customer_id : 'n:' + (m.note || m.id));
          wsGroups[gk] = (wsGroups[gk] || 0) + qty;
        }
      });
      Object.values(wsGroups).forEach(qBox => {
        const qRounded = r2(qBox);
        if (qRounded <= 10) boxRetail += qRounded;
        else if (qRounded <= 20) wholesale += qRounded;
        else bulk += qRounded;
      });
    } else if (rneByDay[cur]) {
      const rne = rneByDay[cur];
      cartonRetail = Number(rne.retail_boxes_out || 0);
      const wsExpected = r2(Number(rne.wholesale_boxes_out || 0));
      const orders = aeByDay[cur] || [];
      let classifiedSum = 0;
      orders.forEach(qBox => {
        const qRounded = r2(qBox);
        classifiedSum = r2(classifiedSum + qRounded);
        if (qRounded <= 10) boxRetail += qRounded;
        else if (qRounded <= 20) wholesale += qRounded;
        else bulk += qRounded;
      });
      const rem = r2(wsExpected - classifiedSum);
      if (rem > 0) {
        if (rem <= 10) boxRetail += rem;
        else if (rem <= 20) wholesale += rem;
        else bulk += rem;
      }
    }

    cartonRetail = r2(cartonRetail);
    boxRetail = r2(boxRetail);
    wholesale = r2(wholesale);
    bulk = r2(bulk);
    const totalOut = r2(cartonRetail + boxRetail + wholesale + bulk);

    const stockIn = r2(
      ms.filter(m => m.move_type === 'restock_in' && !btIsFoundOnCount(m, compSet))
        .reduce((a, m) => a + Number(m.quantity_boxes || 0), 0)
    );
    const stockReturn = r2(
      ms.filter(m => btIsReturn(m))
        .reduce((a, m) => a + Number(m.quantity_boxes || 0), 0)
    );
    const tradeNet = r2(
      ms.filter(m => m.move_type === 'trade_in' || m.move_type === 'trade_out')
        .reduce((a, m) => a + Number(m.stock_delta || 0), 0)
    );

    if (hasSalesMov) {
      const delta = ms
        .filter(m => !btIsFoundOnCount(m, compSet))
        .reduce((a, m) => a + Number(m.stock_delta || 0), 0);
      bal = r2(bal + delta);
    } else {
      bal = r2(bal + stockIn + tradeNet - totalOut - stockReturn);
    }

    daily.push({
      date: cur,
      countReset,
      cartonRetail,
      boxRetail,
      wholesale,
      bulk,
      totalOut,
      stockIn,
      tradeNet,
      boxesLeft: bal,
    });
    cur = addDays(cur, 1);
  }

  // Weekly rollups (Sunday - Saturday)
  const weekMap = {};
  const weekOrder = [];
  daily.forEach(d => {
    const ws = btWeekStart(d.date);
    if (!weekMap[ws]) {
      const dispStart = ws < BT_START_DATE ? BT_START_DATE : ws;
      weekMap[ws] = {
        weekStart: ws,
        dispStart,
        weekEnd: addDays(ws, 6),
        firstDay: d.date,
        lastDay: d.date,
        days: 0,
        cartonRetail: 0,
        boxRetail: 0,
        wholesale: 0,
        bulk: 0,
        totalOut: 0,
        stockIn: 0,
        tradeNet: 0,
        boxesLeft: d.boxesLeft,
      };
      weekOrder.push(ws);
    }
    const w = weekMap[ws];
    w.lastDay = d.date;
    w.days += 1;
    w.cartonRetail = r2(w.cartonRetail + d.cartonRetail);
    w.boxRetail = r2(w.boxRetail + d.boxRetail);
    w.wholesale = r2(w.wholesale + d.wholesale);
    w.bulk = r2(w.bulk + d.bulk);
    w.totalOut = r2(w.totalOut + d.totalOut);
    w.stockIn = r2(w.stockIn + d.stockIn);
    w.tradeNet = r2(w.tradeNet + d.tradeNet);
    w.boxesLeft = d.boxesLeft;
  });
  const weekly = weekOrder.map(k => weekMap[k]);

  // Monthly rollups
  const monthMap = {};
  const monthOrder = [];
  daily.forEach(d => {
    const ym = d.date.slice(0, 7);
    if (!monthMap[ym]) {
      monthMap[ym] = {
        ym,
        label: btMonthLabel(ym),
        firstDay: d.date,
        lastDay: d.date,
        days: 0,
        cartonRetail: 0,
        boxRetail: 0,
        wholesale: 0,
        bulk: 0,
        totalOut: 0,
        stockIn: 0,
        tradeNet: 0,
        boxesLeft: d.boxesLeft,
      };
      monthOrder.push(ym);
    }
    const m = monthMap[ym];
    m.lastDay = d.date;
    m.days += 1;
    m.cartonRetail = r2(m.cartonRetail + d.cartonRetail);
    m.boxRetail = r2(m.boxRetail + d.boxRetail);
    m.wholesale = r2(m.wholesale + d.wholesale);
    m.bulk = r2(m.bulk + d.bulk);
    m.totalOut = r2(m.totalOut + d.totalOut);
    m.stockIn = r2(m.stockIn + d.stockIn);
    m.tradeNet = r2(m.tradeNet + d.tradeNet);
    m.boxesLeft = d.boxesLeft;
  });
  const monthly = monthOrder.map(k => monthMap[k]);

  const latestLeft = daily.length ? daily[daily.length - 1].boxesLeft : latestCountTotal;
  const currentLeft = (currentExp && currentExp.expected_now != null) ? r2(Number(currentExp.expected_now)) : latestLeft;

  return {
    startAnchorDate,
    startAnchorTotal,
    latestCountDate,
    latestCountTotal,
    daily,
    weekly,
    monthly,
    currentLeft,
  };
}

function btTotalsRow(rows, endLeft) {
  const cr = r2(rows.reduce((a, r) => a + r.cartonRetail, 0));
  const br = r2(rows.reduce((a, r) => a + r.boxRetail, 0));
  const ws = r2(rows.reduce((a, r) => a + r.wholesale, 0));
  const bulk = r2(rows.reduce((a, r) => a + r.bulk, 0));
  const out = r2(rows.reduce((a, r) => a + r.totalOut, 0));
  const sIn = r2(rows.reduce((a, r) => a + r.stockIn, 0));
  const trd = r2(rows.reduce((a, r) => a + r.tradeNet, 0));
  return '<tr class="total">'
    + '<td class="pin">Total</td>'
    + '<td class="num">' + f2(cr) + '</td>'
    + '<td class="num">' + f2(br) + '</td>'
    + '<td class="num">' + f2(ws) + '</td>'
    + '<td class="num">' + f2(bulk) + '</td>'
    + '<td class="num">' + f2(out) + '</td>'
    + '<td class="num">' + btAdjHtml(sIn, trd) + '</td>'
    + '<td class="num bt-left">' + f2(endLeft) + '</td>'
    + '</tr>';
}

async function viewBoxTiers(sub) {
  const tab = (sub === 'weekly' || sub === 'monthly') ? sub : 'daily';
  setHead('Box Count Tiers');
  $app.innerHTML = '<p class="muted">Loading box counts&hellip;</p>';

  const [compRows, countTotalsRows, currentExpRows, movements, nightEndRows, acctEntryRows] = await Promise.all([
    q(sb.from('complete_count_dates').select('count_date')),
    q(sb.from('count_totals').select('count_date, total_boxes')),
    q(sb.from('current_expected').select('*')).catch(() => []),
    btLoadAllMovements(BT_START_DATE),
    btLoadNightEnds(BT_START_DATE),
    btLoadAcctEntries(),
  ]);
  const compDates = compRows.map(r => r.count_date).sort();
  const currentExp = currentExpRows[0] || null;
  const data = computeBoxTiers(compDates, countTotalsRows, movements, nightEndRows, acctEntryRows, currentExp);

  if (!data.daily.length) {
    $app.innerHTML = '<p class="card">No box movement data yet.</p>';
    return;
  }

  const latestDay = data.daily[data.daily.length - 1];
  const latestWeek = data.weekly[data.weekly.length - 1];
  const latestMonth = data.monthly[data.monthly.length - 1];

  const summaryHtml = `
    <div class="card bt-summary">
      <div class="muted">Current Boxes Remaining</div>
      <div class="bt-big">${f2(data.currentLeft)} <span class="bt-unit">boxes</span></div>
      <div class="muted">From ${esc(shortDate(data.startAnchorDate))} (${f2(data.startAnchorTotal)}) &middot; Latest full count ${esc(shortDate(data.latestCountDate))} (${f2(data.latestCountTotal)})</div>
      <div class="bt-stats">
        <div class="bt-stat">
          <div class="muted">Latest Day (${esc(btShortDay(latestDay.date))})</div>
          <div class="bt-val">${f2(latestDay.totalOut)} sold</div>
        </div>
        <div class="bt-stat">
          <div class="muted">Week (${esc(btShortRange(latestWeek.dispStart, latestWeek.weekEnd))})</div>
          <div class="bt-val">${f2(latestWeek.totalOut)} sold</div>
        </div>
        <div class="bt-stat">
          <div class="muted">${esc(latestMonth.label)}</div>
          <div class="bt-val">${f2(latestMonth.totalOut)} sold</div>
        </div>
      </div>
    </div>`;

  const tabsHtml = `
    <div class="chips bt-tabs">
      <button class="chip ${tab === 'daily' ? 'on' : ''}" data-h="#/boxtiers/daily">Daily</button>
      <button class="chip ${tab === 'weekly' ? 'on' : ''}" data-h="#/boxtiers/weekly">Weekly</button>
      <button class="chip ${tab === 'monthly' ? 'on' : ''}" data-h="#/boxtiers/monthly">Monthly</button>
    </div>`;

  let tableHtml = '';
  if (tab === 'daily') {
    // Boxes Left was computed oldest to newest above; only the display order is reversed (newest at top).
    const bodyRows = data.daily.slice().reverse().map(d => {
      const anchorRow = d.countReset != null
        ? '<tr class="start">'
          + '<td class="pin">' + esc(btShortDay(d.date)) + ' <small class="muted ldays">Full count</small></td>'
          + '<td class="num muted">—</td><td class="num muted">—</td><td class="num muted">—</td>'
          + '<td class="num muted">—</td><td class="num muted">—</td><td class="num muted">—</td>'
          + '<td class="num bt-left">' + f2(d.countReset) + '</td>'
          + '</tr>'
        : '';
      return '<tr>'
        + '<td class="pin">' + esc(btShortDay(d.date)) + '</td>'
        + '<td class="num">' + f2(d.cartonRetail) + '</td>'
        + '<td class="num">' + f2(d.boxRetail) + '</td>'
        + '<td class="num">' + f2(d.wholesale) + '</td>'
        + '<td class="num">' + f2(d.bulk) + '</td>'
        + '<td class="num">' + f2(d.totalOut) + '</td>'
        + '<td class="num">' + btAdjHtml(d.stockIn, d.tradeNet) + '</td>'
        + '<td class="num bt-left">' + f2(d.boxesLeft) + '</td>'
        + '</tr>' + anchorRow;
    }).join('');
    tableHtml = `
      <div class="tscroll freeze">
        <table class="grid sheet bt-table">
          <tr>
            <th class="pin">Date</th>
            <th class="num">Carton Retail</th>
            <th class="num">Box Retail (1&ndash;10)</th>
            <th class="num">Wholesale (11&ndash;20)</th>
            <th class="num">Bulk (21+)</th>
            <th class="num">Total Out</th>
            <th class="num">Stock In / Adj</th>
            <th class="num">Boxes Left</th>
          </tr>
          ${btTotalsRow(data.daily, latestDay.boxesLeft)}
${bodyRows}
        </table>
      </div>`;
  } else if (tab === 'weekly') {
    const bodyRows = data.weekly.slice().reverse().map(w => '<tr>'
      + '<td class="pin">' + esc(btShortRange(w.dispStart, w.weekEnd)) + '<small class="muted ldays">' + w.days + ' day' + (w.days === 1 ? '' : 's') + '</small></td>'
      + '<td class="num">' + f2(w.cartonRetail) + '</td>'
      + '<td class="num">' + f2(w.boxRetail) + '</td>'
      + '<td class="num">' + f2(w.wholesale) + '</td>'
      + '<td class="num">' + f2(w.bulk) + '</td>'
      + '<td class="num">' + f2(w.totalOut) + '</td>'
      + '<td class="num">' + btAdjHtml(w.stockIn, w.tradeNet) + '</td>'
      + '<td class="num bt-left">' + f2(w.boxesLeft) + '</td>'
      + '</tr>').join('');
    tableHtml = `
      <div class="tscroll freeze">
        <table class="grid sheet bt-table">
          <tr>
            <th class="pin">Week (Sun&ndash;Sat)</th>
            <th class="num">Carton Retail</th>
            <th class="num">Box Retail (1&ndash;10)</th>
            <th class="num">Wholesale (11&ndash;20)</th>
            <th class="num">Bulk (21+)</th>
            <th class="num">Total Out</th>
            <th class="num">Stock In / Adj</th>
            <th class="num">End Boxes Left</th>
          </tr>
          ${btTotalsRow(data.weekly, latestWeek.boxesLeft)}
${bodyRows}
        </table>
      </div>`;
  } else {
    const bodyRows = data.monthly.slice().reverse().map(m => '<tr>'
      + '<td class="pin">' + esc(m.label) + '<small class="muted ldays">' + m.days + ' day' + (m.days === 1 ? '' : 's') + ' (' + esc(btShortRange(m.firstDay, m.lastDay)) + ')</small></td>'
      + '<td class="num">' + f2(m.cartonRetail) + '</td>'
      + '<td class="num">' + f2(m.boxRetail) + '</td>'
      + '<td class="num">' + f2(m.wholesale) + '</td>'
      + '<td class="num">' + f2(m.bulk) + '</td>'
      + '<td class="num">' + f2(m.totalOut) + '</td>'
      + '<td class="num">' + btAdjHtml(m.stockIn, m.tradeNet) + '</td>'
      + '<td class="num bt-left">' + f2(m.boxesLeft) + '</td>'
      + '</tr>').join('');
    tableHtml = `
      <div class="tscroll freeze">
        <table class="grid sheet bt-table">
          <tr>
            <th class="pin">Month</th>
            <th class="num">Carton Retail</th>
            <th class="num">Box Retail (1&ndash;10)</th>
            <th class="num">Wholesale (11&ndash;20)</th>
            <th class="num">Bulk (21+)</th>
            <th class="num">Total Out</th>
            <th class="num">Stock In / Adj</th>
            <th class="num">End Boxes Left</th>
          </tr>
          ${btTotalsRow(data.monthly, latestMonth.boxesLeft)}
${bodyRows}
        </table>
      </div>`;
  }

  const noteHtml = `
    <div class="card muted bt-note">
      <strong>How tiers work (from Dec 1, 2026):</strong>
      <strong>Carton Retail</strong> shows daily Retail Night End sales (saved as daily product/category totals rather than per-order, so retail carton and retail whole-box sales are combined here until per-order tagging is added).
      <strong>Box Retail (1&ndash;10)</strong> shows tracked 1&ndash;10 box account deliveries.
      <strong>Wholesale (11&ndash;20)</strong> shows tracked 11&ndash;20 box deliveries, and <strong>Bulk (21+)</strong> shows tracked 21+ box deliveries.
      <strong>Boxes Left</strong> starts at the Dec 1 full morning count (${f2(data.startAnchorTotal)}), re-anchors at each subsequent full morning count (such as Dec 6: ${f2(data.latestCountTotal)}), subtracts daily sales, and adds reloads and net trade adjustments.
    </div>`;

  $app.innerHTML = summaryHtml + tabsHtml + tableHtml + noteHtml;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}
