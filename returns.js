/* Return to Main helpers. Pure logic, no DOM.
   Live movements.move_type only allows the original types, including adjustment.
   Returns are stored as adjustment rows with source "return", a positive
   quantity_boxes, and a negative stock_delta, so they fit the live table
   without a schema change. Optional cost / amount_paid columns stay unused
   until credits are added later. */
(function (root) {
  const RETURN_SOURCE = 'return';
  const RETURN_TYPE = 'adjustment';
  const RETURN_META_RE = /\s*\[\[return(?: ([^\]]*))?\]\]\s*$/;

  function r2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function cartonsPerBox(product) {
    const n = Number(product && product.cartons_per_box);
    return n > 0 ? n : 50;
  }

  function lineBoxes(boxes, looseCartons, product) {
    const b = Number(boxes) || 0;
    const c = Number(looseCartons) || 0;
    return r2(b + c / cartonsPerBox(product));
  }

  function isReturnRow(row) {
    if (!row) return false;
    if (row.source === RETURN_SOURCE) return true;
    if (row.move_type === RETURN_TYPE && RETURN_META_RE.test(String(row.note || ''))) return true;
    return false;
  }

  function parseReturnMeta(note) {
    const s = String(note || '');
    const m = s.match(RETURN_META_RE);
    const meta = {};
    if (m && m[1]) {
      m[1].split('|').forEach(part => {
        const i = part.indexOf('=');
        if (i < 0) return;
        const k = part.slice(0, i).trim();
        try { meta[k] = decodeURIComponent(part.slice(i + 1).trim()); }
        catch (e) { meta[k] = part.slice(i + 1).trim(); }
      });
    }
    return { note: m ? s.slice(0, m.index).replace(/\s+$/, '') : s, meta };
  }

  function buildReturnNote(note, meta) {
    const parts = Object.keys(meta || {}).filter(k => meta[k] !== '' && meta[k] !== null && meta[k] !== undefined)
      .map(k => k + '=' + encodeURIComponent(String(meta[k])));
    const base = String(note || '').trim();
    return parts.length ? (base ? base + '\n' : '') + '[[return ' + parts.join(' | ') + ']]' : (base || null);
  }

  function returnStockDelta(boxes) {
    return r2(-Math.abs(Number(boxes) || 0));
  }

  function currentAfterReturn(currentBoxes, returnedBoxes) {
    return r2(Number(currentBoxes || 0) - Number(returnedBoxes || 0));
  }

  function stockValue(boxesByFamily, costs) {
    let total = 0;
    Object.keys(boxesByFamily || {}).forEach(fam => {
      const cost = costs && costs[fam];
      if (cost == null || cost === '') return;
      total = r2(total + Number(boxesByFamily[fam] || 0) * Number(cost));
    });
    return total;
  }

  function movedBoxes(opening, deliveries, returns, closing) {
    return r2(Number(opening || 0) + Number(deliveries || 0) - Number(returns || 0) - Number(closing || 0));
  }

  function groupKey(row) {
    if (row.group) return 'g:' + row.group;
    return 'n:' + row.date + '|' + (row.note || '');
  }

  function groupReturns(rows) {
    const map = new Map();
    (rows || []).forEach(r => {
      const key = groupKey(r);
      if (!map.has(key)) {
        map.set(key, {
          key: 'id' + r.id,
          group: r.group || '',
          date: r.date,
          note: r.note || '',
          lines: [],
        });
      }
      const g = map.get(key);
      g.lines.push(r);
    });
    const list = [...map.values()];
    list.forEach(g => {
      g.total = r2(g.lines.reduce((a, l) => a + Number(l.boxes || 0), 0));
    });
    list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    return list;
  }

  function historyItems(deliveries, returns) {
    const items = [];
    (deliveries || []).forEach(d => {
      items.push({ kind: 'delivery', date: d.date, total: Number(d.total || 0), key: d.key, sourceNote: d.sourceNote || '', note: d.note || '' });
    });
    (returns || []).forEach(r => {
      items.push({ kind: 'return', date: r.date, total: Number(r.total || 0), key: r.key, sourceNote: '', note: r.note || '' });
    });
    items.sort((a, b) => {
      if (a.date < b.date) return 1;
      if (a.date > b.date) return -1;
      if (a.kind === b.kind) return 0;
      return a.kind === 'return' ? -1 : 1;
    });
    return items;
  }

  function newReturnGroup() {
    return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function buildReturnRows(head, lines, opts) {
    const group = (opts && opts.group) || newReturnGroup();
    const useCols = !opts || opts.deliveryCols !== false;
    const meta = {};
    if (!useCols) meta.g = group;
    return (lines || []).map(l => {
      const boxes = r2(l.boxes);
      const row = {
        move_date: head.date,
        product_id: l.product_id,
        move_type: RETURN_TYPE,
        quantity_boxes: boxes,
        stock_delta: returnStockDelta(boxes),
        whole_boxes: l.whole_boxes != null ? Number(l.whole_boxes) : boxes,
        loose_cartons: l.loose_cartons != null ? Number(l.loose_cartons) : 0,
        location_id: null,
        source: RETURN_SOURCE,
        note: buildReturnNote(head.note, meta),
      };
      if (useCols) {
        row.delivery_group = group;
        row.source_note = null;
        row.cost = l.keepCost !== undefined ? l.keepCost : null;
        row.amount_paid = l.keepPaid !== undefined ? l.keepPaid : null;
      }
      return row;
    });
  }

  const api = {
    RETURN_SOURCE, RETURN_TYPE, RETURN_META_RE,
    r2, cartonsPerBox, lineBoxes, isReturnRow, parseReturnMeta, buildReturnNote,
    returnStockDelta, currentAfterReturn, stockValue, movedBoxes, groupReturns,
    historyItems, newReturnGroup, buildReturnRows,
  };
  root.DepotReturns = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
