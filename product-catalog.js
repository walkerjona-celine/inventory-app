/* Product list helpers: names, short codes, aliases, cartons/box, archive.
   Pure logic, no DOM. Saved aliases live in app_settings under products:aliases
   and, when the column exists, on products.aliases. */
(function (root) {
  const ALIAS_KEY = 'products:aliases';
  const CATEGORIES = ['Regular', 'Real', 'PT', 'Crush', 'Slims'];

  function aliasKey() { return ALIAS_KEY; }

  function norm(s) {
    return String(s || '').toLowerCase().replace(/['']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function compact(s) {
    return norm(s).replace(/\s+/g, '');
  }

  function parseAliasText(text) {
    const seen = {};
    const out = [];
    String(text || '').split(/[,;\n]+/).forEach(part => {
      const t = String(part || '').trim();
      if (!t) return;
      const key = norm(t);
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push(t);
    });
    return out;
  }

  function aliasText(list) {
    return (list || []).map(x => String(x || '').trim()).filter(Boolean).join(', ');
  }

  function parseStore(raw) {
    if (!raw) return {};
    let v = raw;
    if (typeof raw === 'string') {
      try { v = JSON.parse(raw); } catch (e) { return {}; }
    }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const src = (v.byId && typeof v.byId === 'object') ? v.byId : v;
    const out = {};
    Object.keys(src).forEach(id => {
      if (id === 'byId' || id === 'updated_at') return;
      const list = Array.isArray(src[id]) ? src[id] : parseAliasText(src[id]);
      out[String(id)] = parseAliasText(list.join(', '));
    });
    return out;
  }

  function serializeStore(byId, updatedAt) {
    return JSON.stringify({
      byId: byId || {},
      updated_at: updatedAt || new Date().toISOString(),
    });
  }

  function parseColumn(raw) {
    if (raw == null || raw === '') return null;
    if (Array.isArray(raw)) return parseAliasText(raw.join(', '));
    return parseAliasText(raw);
  }

  function serializeColumn(list) {
    return parseAliasText((list || []).join(', ')).join('; ');
  }

  function savedAliasesFor(product, store, columnPresent) {
    if (!product) return null;
    if (columnPresent && product.aliases != null && product.aliases !== '') {
      return parseColumn(product.aliases) || [];
    }
    const id = String(product.id);
    if (store && Object.prototype.hasOwnProperty.call(store, id)) return store[id] || [];
    return null;
  }

  function extraAliases(list, name, code) {
    const skip = {};
    skip[norm(name)] = true;
    skip[norm(code)] = true;
    skip[compact(name)] = true;
    skip[compact(code)] = true;
    return parseAliasText((list || []).join(', ')).filter(a => !skip[norm(a)] && !skip[compact(a)]);
  }

  function validateProduct(draft, existing, editingId) {
    const name = String((draft && draft.display_name) || '').trim();
    const code = String((draft && draft.code) || '').trim();
    const family = String((draft && draft.family) || '').trim();
    const cartons = Number((draft && draft.cartons_per_box));
    if (!name) return 'Type a product name.';
    if (!code) return 'Type a short code.';
    if (!family) return 'Pick a category.';
    if (!isFinite(cartons) || cartons <= 0 || Math.round(cartons) !== cartons) {
      return 'Cartons per box must be a whole number greater than 0.';
    }
    const codeKey = compact(code);
    const nameKey = norm(name);
    const clash = (existing || []).find(p => {
      if (editingId != null && String(p.id) === String(editingId)) return false;
      return compact(p.code) === codeKey;
    });
    if (clash) return 'That short code is already used by ' + (clash.display_name || clash.code) + '.';
    const nameClash = (existing || []).find(p => {
      if (editingId != null && String(p.id) === String(editingId)) return false;
      return norm(p.display_name) === nameKey;
    });
    if (nameClash) return 'That name is already used by ' + (nameClash.code || nameClash.display_name) + '.';
    return '';
  }

  function findByAlias(products, query) {
    const n = norm(query);
    const c = compact(query);
    if (!n) return null;
    const list = products || [];
    return list.find(p => norm(p.display_name) === n || compact(p.display_name) === c)
      || list.find(p => norm(p.code) === n || compact(p.code) === c)
      || list.find(p => (p.aliasList || []).some(a => norm(a) === n || compact(a) === c))
      || null;
  }

  function activeProducts(products) {
    return (products || []).filter(p => p && p.active !== false);
  }

  function archivedProducts(products) {
    return (products || []).filter(p => p && p.active === false);
  }

  function nextSortOrder(products, family) {
    const list = products || [];
    const same = list.filter(p => p.family === family);
    if (same.length) return Math.max.apply(null, same.map(p => Number(p.sort_order) || 0)) + 1;
    if (!list.length) return 1;
    return Math.max.apply(null, list.map(p => Number(p.sort_order) || 0)) + 1;
  }

  function sortBumps(products, family, newOrder) {
    return (products || []).filter(p => (Number(p.sort_order) || 0) >= newOrder && p.family !== family)
      .map(p => ({ id: p.id, sort_order: (Number(p.sort_order) || 0) + 1 }));
  }

  const api = {
    CATEGORIES, aliasKey, norm, compact, parseAliasText, aliasText, parseStore, serializeStore,
    parseColumn, serializeColumn, savedAliasesFor, extraAliases, validateProduct, findByAlias,
    activeProducts, archivedProducts, nextSortOrder, sortBumps,
  };
  root.ProductCatalog = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
