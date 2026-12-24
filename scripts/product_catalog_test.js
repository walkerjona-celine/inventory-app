/* Logic checks for the product list editor. Run: node scripts/product_catalog_test.js */
const P = require('../product-catalog.js');
const C = require('../dispatch-contacts.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const sample = [
  { id: 1, code: 'AP', display_name: 'Alpha Pack', family: 'Regular', cartons_per_box: 50, sort_order: 1, active: true, aliasList: ['alpha pack box', 'ap carton'] },
  { id: 2, code: 'RS', display_name: 'River Slim', family: 'Slims', cartons_per_box: 30, sort_order: 2, active: true, aliasList: ['river'] },
  { id: 3, code: 'OLD', display_name: 'Old Sample', family: 'Regular', cartons_per_box: 25, sort_order: 3, active: false, aliasList: ['retired sample'] },
];

eq('alias key stays on products:aliases', P.aliasKey(), 'products:aliases');
eq('parse commas and semicolons', P.parseAliasText('alpha pack box, ap carton; AP Box').join('|'), 'alpha pack box|ap carton|AP Box');
eq('blank aliases drop out', P.parseAliasText('  , ; ').length, 0);
eq('alias text joins with commas', P.aliasText(['river', 'rs box']), 'river, rs box');

eq('blank name is rejected', P.validateProduct({ display_name: ' ', code: 'NP', family: 'Regular', cartons_per_box: 50 }, sample), 'Type a product name.');
eq('blank code is rejected', P.validateProduct({ display_name: 'New Pack', code: '', family: 'Regular', cartons_per_box: 50 }, sample), 'Type a short code.');
eq('blank category is rejected', P.validateProduct({ display_name: 'New Pack', code: 'NP', family: '', cartons_per_box: 50 }, sample), 'Pick a category.');
eq('zero cartons are rejected', P.validateProduct({ display_name: 'New Pack', code: 'NP', family: 'Regular', cartons_per_box: 0 }, sample), 'Cartons per box must be a whole number greater than 0.');
eq('fraction cartons are rejected', P.validateProduct({ display_name: 'New Pack', code: 'NP', family: 'Regular', cartons_per_box: 12.5 }, sample), 'Cartons per box must be a whole number greater than 0.');
ok('duplicate short code is rejected', /already used/.test(P.validateProduct({ display_name: 'New Pack', code: 'ap', family: 'Regular', cartons_per_box: 50 }, sample)));
ok('duplicate name is rejected', /already used/.test(P.validateProduct({ display_name: 'River Slim', code: 'NP', family: 'Slims', cartons_per_box: 30 }, sample)));
eq('editing a product can keep its own code', P.validateProduct({ display_name: 'Alpha Pack', code: 'AP', family: 'Regular', cartons_per_box: 50 }, sample, 1), '');
eq('a valid new product passes', P.validateProduct({ display_name: 'North Pack', code: 'NP', family: 'Regular', cartons_per_box: 25 }, sample), '');

eq('lookup by alias', P.findByAlias(sample, 'ap carton').code, 'AP');
eq('lookup by short code', P.findByAlias(sample, 'rs').code, 'RS');
eq('lookup by name', P.findByAlias(sample, 'River Slim').code, 'RS');
eq('unknown alias misses', P.findByAlias(sample, 'missing pack'), null);

eq('active list hides archived products', P.activeProducts(sample).map(p => p.code).join(','), 'AP,RS');
eq('archived list keeps the archived product', P.archivedProducts(sample).map(p => p.code).join(','), 'OLD');

const store = P.parseStore(P.serializeStore({ 1: ['alpha pack box', 'ap carton'] }));
eq('store round-trips aliases', store['1'].join('|'), 'alpha pack box|ap carton');
eq('saved aliases win over defaults', P.savedAliasesFor({ id: 1 }, store, false).join('|'), 'alpha pack box|ap carton');
eq('column aliases parse from semicolons', P.parseColumn('river; rs box').join('|'), 'river|rs box');
eq('unsaved product has no stored aliases', P.savedAliasesFor({ id: 9 }, store, false), null);

eq('next sort sits after the same category', P.nextSortOrder(sample, 'Regular'), 4);
eq('next sort for a new category goes to the end', P.nextSortOrder(sample, 'PT'), 4);

const live = [
  { code: 'AP', display_name: 'Alpha Pack', active: true, aliasList: ['alpha pack box', 'zz alias'], aliasesSaved: true },
  { code: 'RS', display_name: 'River Slim', active: true, aliasList: ['river'], aliasesSaved: true },
  { code: 'OLD', display_name: 'Old Sample', active: false, aliasList: ['retired sample'], aliasesSaved: true },
];
const catalog = C.productCatalog(live);
eq('dispatch catalog keeps active products only', catalog.map(p => p.code).join(','), 'AP,RS');
ok('saved alias is on the dispatch catalog', catalog[0].aliases.indexOf('zz alias') >= 0);
ok('archived product is absent from dispatch bubbles', !catalog.some(p => p.code === 'OLD'));
const hits = C.suggestComposer('Sam Lee\n2 zz', [], [], 'Sam Lee\n2 zz'.length, live);
ok('dispatch suggestion matches a saved alias', hits.some(h => h.abbrev === 'Alpha Pack'));
const archivedHits = C.suggestComposer('Sam Lee\n2 retired', [], [], 'Sam Lee\n2 retired'.length, live);
ok('archived alias does not open a dispatch bubble', !archivedHits.some(h => h.abbrev === 'Old Sample'));
const riverHits = C.suggestComposer('Sam Lee\n1 river', [], [], 'Sam Lee\n1 river'.length, live);
ok('dispatch suggestion matches river alias', riverHits.some(h => h.abbrev === 'River Slim'));

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
