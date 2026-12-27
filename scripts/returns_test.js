/* Return to Main helpers, inventory math, and cache-buster.
   Run: node scripts/returns_test.js */
const fs = require('fs');
const path = require('path');
const R = require('../returns.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

const classic = { id: 1, cartons_per_box: 50, family: 'Regular' };
const slims = { id: 2, cartons_per_box: 30, family: 'Slims' };

eq('whole boxes stay whole', R.lineBoxes(2, 0, classic), 2);
eq('partial box from loose cartons', R.lineBoxes(1, 10, classic), 1.2);
eq('loose cartons only', R.lineBoxes(0, 25, classic), 0.5);
eq('slims use 30 cartons per box', R.lineBoxes(0, 15, slims), 0.5);
eq('missing cartons on a partial box', R.lineBoxes(3, 5, classic), 3.1);

eq('return stock delta is negative', R.returnStockDelta(1.2), -1.2);
eq('current box count subtracts the return', R.currentAfterReturn(10, 1.2), 8.8);
eq('stock value uses category cost', R.stockValue({ Regular: 8.8, Slims: 2 }, { Regular: 10, Slims: 20 }), 128);
eq('boxes moved subtracts returns', R.movedBoxes(10, 4, 1.2, 8.8), 4);

const built = R.buildReturnRows(
  { date: '2026-12-20', note: 'Damaged cartons' },
  [{ product_id: 1, boxes: 1.2, whole_boxes: 1, loose_cartons: 10 }],
  { group: 'rtest1', deliveryCols: true }
);
eq('one stored line per product', built.length, 1);
eq('stored type stays on the live check list', built[0].move_type, 'adjustment');
eq('stored source marks a return', built[0].source, 'return');
eq('quantity stays positive', built[0].quantity_boxes, 1.2);
eq('stock delta subtracts', built[0].stock_delta, -1.2);
eq('typed boxes are kept', built[0].whole_boxes, 1);
eq('typed loose cartons are kept', built[0].loose_cartons, 10);
eq('group is stored on the delivery column', built[0].delivery_group, 'rtest1');
eq('cost stays empty for later credits', built[0].cost, null);
eq('amount paid stays empty for later credits', built[0].amount_paid, null);
ok('return row is recognized', R.isReturnRow(built[0]));
ok('a delivery is not a return', !R.isReturnRow({ move_type: 'restock_in', source: 'delivery', quantity_boxes: 2 }));

const fallback = R.buildReturnRows(
  { date: '2026-12-20', note: 'Short pack' },
  [{ product_id: 1, boxes: 2, whole_boxes: 2, loose_cartons: 0 }],
  { group: 'rfall', deliveryCols: false }
);
ok('fallback note keeps the group marker', /\[\[return g=rfall\]\]/.test(fallback[0].note));
eq('fallback still stores a return source', fallback[0].source, 'return');

const grouped = R.groupReturns([
  { id: 1, date: '2026-12-20', product_id: 1, boxes: 1.2, group: 'rtest1', note: 'Damaged cartons' },
  { id: 2, date: '2026-12-20', product_id: 2, boxes: 0.5, group: 'rtest1', note: 'Damaged cartons' },
  { id: 3, date: '2026-12-18', product_id: 1, boxes: 2, group: 'rold', note: '' },
]);
eq('same group becomes one return', grouped.length, 2);
eq('newest return is first', grouped[0].date, '2026-12-20');
eq('grouped total adds partial boxes', grouped[0].total, 1.7);

const hist = R.historyItems(
  [{ key: 'id9', date: '2026-12-21', total: 4, sourceNote: 'Sample dock' }],
  grouped
);
eq('history lists deliveries and returns together', hist.length, 3);
eq('newest history row is the delivery', hist[0].kind, 'delivery');
eq('return history row is marked', hist[1].kind, 'return');

const schema = read('supabase/migrations/001_schema.sql');
ok('live move_type check has no return type', /'restock_in'/.test(schema) && !/'return/.test(schema));
ok('adjustment is already allowed', /'adjustment'/.test(schema));
ok('quantity_boxes has no positivity check', /quantity_boxes numeric\(10,2\) not null/.test(schema) && !/quantity_boxes[^,\n]*check/.test(schema));

const app = read('app.js');
ok('inventory other menu has one deliveries button', /data-h="#\/deliveries">Deliveries &amp; Returns/.test(app));
ok('old separate new delivery menu button is gone', !/data-h="#\/restock">New Delivery/.test(app));
ok('old separate delivery history menu button is gone', !/data-h="#\/deliveries">Delivery History/.test(app));
ok('hub has New Delivery and Return to Main', /data-h="#\/deliveries\/new">New Delivery/.test(app) && /data-h="#\/deliveries\/return">Return to Main/.test(app));
ok('old restock route still opens a delivery', /page === 'restock'\) await viewRestock/.test(app));
ok('returns stay off retail night end types', /DAY_RETAIL_TYPES = \['retail_out', 'promo_out'\]/.test(app));
ok('pending current count includes returns', /PENDING_TYPES = \['restock_in', 'trade_in', 'trade_out', 'adjustment'\]/.test(app));
ok('boxes moved subtracts returns', /opening complete count \+ deliveries \\u2212 returns/.test(app) || /deliveries \\u2212 returns/.test(app));

const night = read('scripts/nightly_import.py');
ok('nightly import never writes a return type', !/return_out/.test(night) && /restock_in/.test(night));

eq('app cache-buster', app.match(/const APP_VERSION = '([^']+)'/)[1], 'v20261227b');
eq('version.json cache-buster', JSON.parse(read('version.json')).v, 'v20261227b');
ok('index.html loads returns.js with the new cache-buster', /returns\.js\?v=v20261227b/.test(read('index.html')));
ok('index.html cache-buster is v20261227b', /style\.css\?v=v20261227b/.test(read('index.html')) && /app\.js\?v=v20261227b/.test(read('index.html')));

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
