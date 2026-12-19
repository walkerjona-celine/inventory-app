/* Box Count Tiers view (v20261219a). Plain JS, read-only. */
// Groups daily sales into three order-size tiers:
//   Retail: cartons & orders <= 10 boxes
//   Wholesale: orders of 11 to 20 boxes
//   Bulk Wholesale: orders of 21+ boxes
// Tracks running Boxes Left from each complete physical count (morning count),
// subtracting daily sales and adding reloads and net trade adjustments.

async function loadAllMovements(fromDate) {
  const pageSize = 1000;
  let from = 0;
  const all = [];
  while (true) {
    let query = sb.from('movements')
      .select('id, move_date, move_type, quantity_boxes, stock_delta, customer_id, delivery_group, note, source_note')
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

function computeBoxTiers(compDates, countTotalsRows, movements, currentExp) {
  const compSet = new Set(compDates);
  const countByDate = {};
  countTotalsRows.forEach(r => {
    countByDate[r.count_date] = r2((countByDate[r.count_date] || 0) + Number(r.total_boxes || 0));
  });

  const salesDates = movements
    .filter(m => m.move_type === 'retail_out' || m.move_type === 'wholesale_out')
    .map(m => m.move_date)
    .sort();
  const firstSales = salesDates[0] || compDates[compDates.length - 1] || null;
  if (!firstSales) return { anchorDate: null, anchorTotal: 0, daily: [], weekly: [], monthly: [], currentLeft: currentExp ? Number(currentExp.expected_now || 0) : 0 };

  const eligibleCounts = compDates.filter(d => d <= firstSales).sort();
  const anchorDate = eligibleCounts.length ? eligibleCounts[eligibleCounts.length - 1] : firstSales;
  const anchorTotal = countByDate[anchorDate] != null ? countByDate[anchorDate] : 0;

  const byDay = {};
  let lastDate = anchorDate;
  movements.forEach(m => {
    if (m.move_date < anchorDate) return;
    if (!byDay[m.move_date]) byDay[m.move_date] = [];
    byDay[m.move_date].push(m);
    if (m.move_date > lastDate) lastDate = m.move_date;
  });
  compDates.forEach(d => { if (d >= anchorDate && d > lastDate) lastDate = d; });

  // Build every calendar date from anchorDate through lastDate
  const daily = [];
  let bal = anchorTotal;
  let cur = anchorDate;
  while (cur <= lastDate) {
    let countReset = null;
    if (compSet.has(cur) && countByDate[cur] != null) {
      bal = countByDate[cur];
      countReset = bal;
    }
    const ms = byDay[cur] || [];
    let retail = 0;
    let wholesale = 0;
    let bulk = 0;

    // retail_out lines are cartons & <=10 box retail orders
    const wsGroups = {};
    ms.forEach(m => {
      const qty = Number(m.quantity_boxes || 0);
      if (m.move_type === 'retail_out') {
        retail += qty;
      } else if (m.move_type === 'wholesale_out') {
        const gk = m.delivery_group
          ? 'dg:' + m.delivery_group
          : (m.customer_id != null ? 'c:' + m.customer_id : 'n:' + (m.note || m.id));
        wsGroups[gk] = (wsGroups[gk] || 0) + qty;
      }
    });

    Object.values(wsGroups).forEach(qBox => {
      const qRounded = r2(qBox);
      if (qRounded <= 10) retail += qRounded;
      else if (qRounded <= 20) wholesale += qRounded;
      else bulk += qRounded;
    });

    retail = r2(retail);
    wholesale = r2(wholesale);
    bulk = r2(bulk);
    const totalOut = r2(retail + wholesale + bulk);
    const stockIn = r2(ms.filter(m => m.move_type === 'restock_in').reduce((a, m) => a + Number(m.quantity_boxes || 0), 0));
    const tradeNet = r2(ms.filter(m => m.move_type === 'trade_in' || m.move_type === 'trade_out').reduce((a, m) => a + Number(m.stock_delta || 0), 0));
    const delta = ms.reduce((a, m) => a + Number(m.stock_delta || 0), 0);
    bal = r2(bal + delta);

    daily.push({
      date: cur,
      countReset,
      retail,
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
      weekMap[ws] = {
        weekStart: ws,
        weekEnd: addDays(ws, 6),
        firstDay: d.date,
        lastDay: d.date,
        days: 0,
        retail: 0,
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
    w.retail = r2(w.retail + d.retail);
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
        retail: 0,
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
    m.retail = r2(m.retail + d.retail);
    m.wholesale = r2(m.wholesale + d.wholesale);
    m.bulk = r2(m.bulk + d.bulk);
    m.totalOut = r2(m.totalOut + d.totalOut);
    m.stockIn = r2(m.stockIn + d.stockIn);
    m.tradeNet = r2(m.tradeNet + d.tradeNet);
    m.boxesLeft = d.boxesLeft;
  });
  const monthly = monthOrder.map(k => monthMap[k]);

  const latestLeft = daily.length ? daily[daily.length - 1].boxesLeft : anchorTotal;
  const currentLeft = (currentExp && currentExp.expected_now != null) ? r2(Number(currentExp.expected_now)) : latestLeft;

  return { anchorDate, anchorTotal, daily, weekly, monthly, currentLeft };
}

function btTotalsRow(rows, endLeft) {
  const ret = r2(rows.reduce((a, r) => a + r.retail, 0));
  const ws = r2(rows.reduce((a, r) => a + r.wholesale, 0));
  const bulk = r2(rows.reduce((a, r) => a + r.bulk, 0));
  const out = r2(rows.reduce((a, r) => a + r.totalOut, 0));
  const sIn = r2(rows.reduce((a, r) => a + r.stockIn, 0));
  const trd = r2(rows.reduce((a, r) => a + r.tradeNet, 0));
  return '<tr class="total">'
    + '<td class="pin">Total</td>'
    + '<td class="num">' + f2(ret) + '</td>'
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

  const [compRows, countTotalsRows, currentExpRows] = await Promise.all([
    q(sb.from('complete_count_dates').select('count_date')),
    q(sb.from('count_totals').select('count_date, total_boxes')),
    q(sb.from('current_expected').select('*')).catch(() => []),
  ]);
  const compDates = compRows.map(r => r.count_date).sort();
  const currentExp = currentExpRows[0] || null;

  // Load movements from the earliest complete count (or all if none)
  const movements = await loadAllMovements(null);
  const data = computeBoxTiers(compDates, countTotalsRows, movements, currentExp);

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
      <div class="muted">Anchored to ${esc(shortDate(data.anchorDate))} full count (${f2(data.anchorTotal)} boxes)</div>
      <div class="bt-stats">
        <div class="bt-stat">
          <div class="muted">Latest Day (${esc(btShortDay(latestDay.date))})</div>
          <div class="bt-val">${f2(latestDay.totalOut)} sold</div>
        </div>
        <div class="bt-stat">
          <div class="muted">Week (${esc(btShortRange(latestWeek.weekStart, latestWeek.weekEnd))})</div>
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
    const bodyRows = data.daily.map(d => {
      const anchorRow = d.countReset != null
        ? '<tr class="start">'
          + '<td class="pin">' + esc(btShortDay(d.date)) + ' <small class="muted ldays">Full count</small></td>'
          + '<td class="num muted">—</td><td class="num muted">—</td><td class="num muted">—</td>'
          + '<td class="num muted">—</td><td class="num muted">—</td>'
          + '<td class="num bt-left">' + f2(d.countReset) + '</td>'
          + '</tr>'
        : '';
      return anchorRow + '<tr>'
        + '<td class="pin">' + esc(btShortDay(d.date)) + '</td>'
        + '<td class="num">' + f2(d.retail) + '</td>'
        + '<td class="num">' + f2(d.wholesale) + '</td>'
        + '<td class="num">' + f2(d.bulk) + '</td>'
        + '<td class="num">' + f2(d.totalOut) + '</td>'
        + '<td class="num">' + btAdjHtml(d.stockIn, d.tradeNet) + '</td>'
        + '<td class="num bt-left">' + f2(d.boxesLeft) + '</td>'
        + '</tr>';
    }).join('');
    tableHtml = `
      <div class="tscroll freeze">
        <table class="grid sheet bt-table">
          <tr>
            <th class="pin">Date</th>
            <th class="num">Retail (&le;10)</th>
            <th class="num">Wholesale (11&ndash;20)</th>
            <th class="num">Bulk (21+)</th>
            <th class="num">Total Out</th>
            <th class="num">Stock In / Adj</th>
            <th class="num">Boxes Left</th>
          </tr>
          ${bodyRows}
          ${btTotalsRow(data.daily, latestDay.boxesLeft)}
        </table>
      </div>`;
  } else if (tab === 'weekly') {
    const bodyRows = data.weekly.map(w => '<tr>'
      + '<td class="pin">' + esc(btShortRange(w.weekStart, w.weekEnd)) + '<small class="muted ldays">' + w.days + ' day' + (w.days === 1 ? '' : 's') + '</small></td>'
      + '<td class="num">' + f2(w.retail) + '</td>'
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
            <th class="num">Retail (&le;10)</th>
            <th class="num">Wholesale (11&ndash;20)</th>
            <th class="num">Bulk (21+)</th>
            <th class="num">Total Out</th>
            <th class="num">Stock In / Adj</th>
            <th class="num">End Boxes Left</th>
          </tr>
          ${bodyRows}
          ${btTotalsRow(data.weekly, latestWeek.boxesLeft)}
        </table>
      </div>`;
  } else {
    const bodyRows = data.monthly.map(m => '<tr>'
      + '<td class="pin">' + esc(m.label) + '<small class="muted ldays">' + m.days + ' day' + (m.days === 1 ? '' : 's') + ' (' + esc(btShortRange(m.firstDay, m.lastDay)) + ')</small></td>'
      + '<td class="num">' + f2(m.retail) + '</td>'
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
            <th class="num">Retail (&le;10)</th>
            <th class="num">Wholesale (11&ndash;20)</th>
            <th class="num">Bulk (21+)</th>
            <th class="num">Total Out</th>
            <th class="num">Stock In / Adj</th>
            <th class="num">End Boxes Left</th>
          </tr>
          ${bodyRows}
          ${btTotalsRow(data.monthly, latestMonth.boxesLeft)}
        </table>
      </div>`;
  }

  const noteHtml = `
    <div class="card muted bt-note">
      <strong>How tiers work:</strong> Orders are grouped into <strong>Retail</strong> (cartons &amp; orders &le;10 boxes),
      <strong>Wholesale</strong> (orders of 11&ndash;20 boxes), and <strong>Bulk Wholesale</strong> (orders of 21+ boxes).
      <strong>Boxes Left</strong> starts from the latest complete morning physical count (${esc(shortDate(data.anchorDate))}: ${f2(data.anchorTotal)}),
      subtracts daily sales, and adds reloads and net trade adjustments.
    </div>`;

  $app.innerHTML = summaryHtml + tabsHtml + tableHtml + noteHtml;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}
