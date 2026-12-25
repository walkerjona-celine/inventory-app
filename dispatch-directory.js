/* Customer cards, meet spots, live map, import preview, and quick sheets. DOM helpers for Dispatch. */
(function (root) {
  const C = root.DspContacts;
  const M = root.DspMap;
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }

  function tabsHtml(tab) {
    const items = [['feed', 'Feed'], ['map', 'Map'], ['customers', 'Customers'], ['meets', 'Meet Spots']];
    const active = tab === 'import' ? 'customers' : tab;
    return `<div class="dsp-tabs" id="dsp-tabs">${items.map(([id, label]) =>
      `<button type="button" class="chip${active === id ? ' on' : ''}" data-tab="${id}">${label}</button>`
    ).join('')}</div>`;
  }

  function addressLine(card) {
    const rows = (card.addresses || []).map(addr => {
      const place = C.addressPlaceLine ? C.addressPlaceLine(addr) : ((addr && addr.text) || '');
      if (!place) return '';
      return ((addr && addr.label) || 'Home') + ' · ' + place;
    }).filter(Boolean);
    return rows.join(' · ');
  }
  function navStopFromAddress(addr) {
    if (!addr) return null;
    const text = (addr.text || (C.addressPlaceLine ? C.addressPlaceLine(addr) : '') || '').trim();
    if (addr.lat != null && addr.lng != null) return { lat: addr.lat, lng: addr.lng, address: text };
    if (text) return { address: M.mapsQueryAddress ? M.mapsQueryAddress(text) : text };
    return null;
  }
  function navStopFromMeet(meet) {
    if (!meet) return null;
    const m = C.coerceMeet ? C.coerceMeet(meet) : meet;
    if (m.lat != null && m.lng != null) return { lat: m.lat, lng: m.lng, address: m.address || '' };
    if (m.address) return { address: M.mapsQueryAddress ? M.mapsQueryAddress(m.address) : m.address };
    return null;
  }
  function addrLinkHtml(label, stop) {
    const text = String(label || '');
    if (!text) return '';
    const href = M && M.googleNavUrl ? M.googleNavUrl(stop) : '';
    if (!href) return esc(text);
    return `<a class="dsp-addr-link" href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`;
  }
  function addressRowsPreview(card) {
    return (card.addresses || []).map(addr => {
      const place = C.addressPlaceLine ? C.addressPlaceLine(addr) : ((addr && addr.text) || '');
      if (!place) return '';
      return `<p>${esc(addr.label || 'Home')} · ${addrLinkHtml(place, navStopFromAddress(addr))}</p>`;
    }).join('');
  }
  function meetPlaceLine(meet) {
    if (meet.address) return meet.address;
    if (meet.lat != null && meet.lng != null) return meet.lat + ', ' + meet.lng;
    return 'No pin or address yet';
  }
  function usualMeetPreviewHtml(card, meets) {
    const usual = C.usualMeetFor(card, meets);
    const fallback = card.usual_meet_id || card.usual_meet || '';
    if (!usual && !fallback) return '';
    const name = usual ? usual.name : fallback;
    const stop = usual && C.meetHasPlace(usual) ? navStopFromMeet(usual) : null;
    const shown = stop ? addrLinkHtml(name, stop) : esc(name);
    return `<p class="muted">Usual Meet Spot ${shown}</p>`;
  }
  function phoneLine(card) {
    return (card.phones || []).map(p => {
      const num = C.phoneNumber(p);
      const type = (p && p.type) || 'Mobile';
      return `<a class="dsp-tel" href="tel:${esc(C.digits(num) || num)}">${esc(num)}</a> <span class="muted">${esc(type)}</span>`;
    }).join(' · ');
  }

  function customerCardHtml(card, meets) {
    const miss = C.customerMissing(card);
    const pin = (card.addresses || []).find(a => a && a.lat != null && a.lng != null);
    return `<article class="card dsp-cust" data-cust="${esc(card.id)}">
      <h2>${esc(card.name || 'Customer')}</h2>
      ${card.company ? `<p class="muted">${esc(card.company)}</p>` : ''}
      <p>${phoneLine(card) || '<span class="muted">No phone yet</span>'}</p>
      ${card.email ? `<p><a class="dsp-tel" href="mailto:${esc(card.email)}">${esc(card.email)}</a></p>` : ''}
      ${addressRowsPreview(card) || '<p>No delivery address yet</p>'}
      ${pin ? `<p class="muted">Pin ${esc(pin.lat)}, ${esc(pin.lng)}</p>` : ''}
      ${card.referred_by ? `<p class="muted">Referred by ${esc(card.referred_by)}</p>` : ''}
      ${usualMeetPreviewHtml(card, meets)}
      ${card.notes ? `<p class="dsp-note">${esc(card.notes)}</p>` : ''}
      ${miss.length ? `<p class="dsp-miss">Missing ${esc(miss.join(', '))}</p>` : ''}
      <div class="dsp-dir-actions">
        <button type="button" class="chip" data-cust-act="edit">Edit</button>
        <button type="button" class="chip" data-cust-act="vcf">Save to Phone Contacts</button>
        <button type="button" class="chip" data-cust-act="del">Delete</button>
      </div>
    </article>`;
  }

  function customersHtml(state) {
    const rows = C.searchCustomers(state.customers, state.custQuery);
    return `<div class="dsp-dir" id="dsp-customers">
      <label for="dsp-cust-q">Search customers</label>
      <input type="text" id="dsp-cust-q" value="${esc(state.custQuery || '')}" placeholder="Name, phone, company, address" autocomplete="off">
      <button type="button" class="big" id="dsp-cust-add">Add customer</button>
      <p class="muted">${rows.length} customer${rows.length === 1 ? '' : 's'}</p>
      ${rows.length ? rows.map(c => customerCardHtml(c, state.meets)).join('') : '<p class="card">No customers match that search.</p>'}
      <div class="dsp-dir-actions dsp-cust-io" id="dsp-cust-io">
        <button type="button" class="chip" id="dsp-cust-import">Import Contacts</button>
        <p class="muted dsp-io-help">Phone files (.vcf) or Google &amp; spreadsheet files (.csv) — merges without duplicates</p>
        <button type="button" class="chip" id="dsp-cust-vcf-all">Export for Phone (.vcf)</button>
        <p class="muted dsp-io-help">Best for iPhone &amp; Android Contacts</p>
        <button type="button" class="chip" id="dsp-cust-csv-all">Export for Google / Sheets (.csv)</button>
        <p class="muted dsp-io-help">Best for Google Contacts, Excel &amp; spreadsheets</p>
        <button type="button" class="chip" id="dsp-cust-google">Google Contacts</button>
      </div>
    </div>`;
  }

  function meetCardHtml(meet) {
    const kind = meetHasPlaceSafe(meet) ? (meet.pin_exact ? 'Exact pin' : 'Nearby / approximate') : 'Pin needed';
    const place = meetPlaceLine(meet);
    const placeHtml = place === 'No pin or address yet'
      ? `<p class="muted">${esc(place)}</p>`
      : `<p>${addrLinkHtml(place, navStopFromMeet(meet))}</p>`;
    return `<article class="card dsp-meet" data-meet="${esc(meet.id)}">
      <h2>${esc(meet.name || 'Meet spot')}</h2>
      ${(meet.aliases || []).length ? `<p class="muted">Also ${esc(meet.aliases.join(', '))}</p>` : ''}
      ${placeHtml}
      <p class="dsp-pin-kind">${esc(kind)}</p>
      ${meet.lat != null && meet.lng != null ? `<p class="muted">Pin ${esc(meet.lat)}, ${esc(meet.lng)}</p>` : ''}
      ${meet.notes ? `<p class="dsp-note">${esc(meet.notes)}</p>` : ''}
      <div class="dsp-dir-actions">
        <button type="button" class="chip" data-meet-act="edit">Edit</button>
        <button type="button" class="chip" data-meet-act="pin">Edit pin / address</button>
        <button type="button" class="chip" data-meet-act="del">Delete</button>
      </div>
    </article>`;
  }
  function meetHasPlaceSafe(meet) { return C.meetHasPlace(meet); }

  function meetsHtml(state) {
    const rows = C.searchMeets(state.meets, state.meetQuery);
    return `<div class="dsp-dir" id="dsp-meets">
      <label for="dsp-meet-q">Search meet spots</label>
      <input type="text" id="dsp-meet-q" value="${esc(state.meetQuery || '')}" placeholder="Name, alias, address" autocomplete="off">
      <button type="button" class="big" id="dsp-meet-add">Add meet spot</button>
      <p class="muted">${rows.length} meet spot${rows.length === 1 ? '' : 's'}. Pins stay on the saved spot. Nothing here keeps a trail of stops.</p>
      ${rows.length ? rows.map(meetCardHtml).join('') : '<p class="card">No meet spots match that search.</p>'}
      ${meetPlaceBoxHtml('dsp-meet-map')}
    </div>`;
  }

  function navButtons(stop) {
    const g = M.googleNavUrl(stop);
    const a = M.appleNavUrl(stop);
    if (!g && !a) return '';
    return `${g ? `<a class="chip dsp-nav" href="${esc(g)}" target="_blank" rel="noopener">Google Maps</a>` : ''}
      ${a ? `<a class="chip dsp-nav" href="${esc(a)}" target="_blank" rel="noopener">Apple Maps</a>` : ''}`;
  }
  function etaPresetRow(stop) {
    if (!stop || !stop.phone) return '';
    const chips = M.ETA_TEMPLATES.map(label =>
      `<a class="chip dsp-eta-chip" href="${esc(M.smsHref(stop.phone, label))}">${esc(label)}</a>`
    ).join('');
    return `<div class="dsp-eta-row">${chips}</div>`;
  }
  function callTextButtons(stop) {
    if (!stop.phone) return '';
    const tel = M.telHref(stop.phone);
    const sms = M.smsHref(stop.phone);
    return `<div class="dsp-road">
      ${tel ? `<a class="chip" href="${esc(tel)}">Call</a>` : ''}
      ${sms ? `<a class="chip" href="${esc(sms)}">Text</a>` : ''}
    </div>${etaPresetRow(stop)}`;
  }
  function stopToolsHtml(stop, eta, opts) {
    if (!stop) return '';
    const sheet = !!(opts && opts.sheet);
    const badge = eta ? `<span class="dsp-eta">${esc(M.etaLabel(eta))}</span>` : '';
    return `<div class="dsp-stop-tools">
      ${badge}
      <div class="dsp-road">${navButtons(stop)}</div>
      ${sheet ? etaPresetRow(stop) : callTextButtons(stop)}
    </div>`;
  }

  function mapHtml(state) {
    const stops = M.openStops(state.posts, state.customers, state.meets, { future: !!state.mapFuture });
    const ordered = state.mapNearest && state.driverFix ? M.sortNearest(stops, state.driverFix) : stops;
    const pinned = ordered.filter(s => s.hasPin);
    const missing = ordered.filter(s => !s.hasPin);
    const Sync = root.DspSync;
    const styleId = state.mapStyle || (Sync ? Sync.resolveMapStyle(!!state.night) : 'classic');
    const styles = Sync ? Sync.MAP_STYLES : {};
    const drivers = Sync ? Sync.claimedDrivers(state.posts) : [];
    const legend = drivers.length >= 2
      ? `<div class="dsp-claim-legend" id="dsp-claim-legend">${drivers.map(name =>
        `<span class="dsp-claim-chip"><i style="background:${esc(Sync.claimColor(name))}"></i>${esc(name)}</span>`
      ).join('')}</div>`
      : '';
    const list = ordered.map(stop => {
      const eta = state.etas && state.etas[stop.id];
      const title = stop.customerName || (stop.text || '').split('\n')[0] || 'Active stop';
      const claimed = stop.post && stop.post.claimed_by ? `<p class="dsp-claimed">${esc(Sync ? Sync.claimLabel(stop.post.claimed_by) : ('Claimed · ' + stop.post.claimed_by))}</p>` : '';
      return `<article class="card dsp-map-stop" data-stop="${esc(stop.id)}">
        <h2>${esc(title)}</h2>
        ${claimed}
        <p class="dsp-note">${esc(stop.text)}</p>
        ${stop.hasPin ? `<p class="muted">Pin ${esc(stop.lat)}, ${esc(stop.lng)}</p>` : '<p class="dsp-miss">Needs a pin</p>'}
        ${stop.address ? `<p>${esc(stop.address)}</p>` : ''}
        ${stopToolsHtml(stop, eta)}
        ${stop.needsPin ? `<button type="button" class="chip" data-map-act="add-pin" data-stop="${esc(stop.id)}">Add pin</button>` : ''}
      </article>`;
    }).join('');
    return `<div class="dsp-dir dsp-map" id="dsp-map">
      <div class="dsp-map-tools">
        <button type="button" class="chip${state.liveEtas ? ' on' : ''}" id="dsp-live-eta">${state.liveEtas ? 'GPS / Live ETAs: On' : 'GPS / Live ETAs: Off'}</button>
        <button type="button" class="chip${state.mapNearest ? ' on' : ''}" id="dsp-nearest">Nearest first</button>
        <button type="button" class="chip${state.mapFuture ? ' on' : ''}" id="dsp-map-future">Future Posts</button>
        <label class="dsp-map-style-label" for="dsp-map-style">Map Style</label>
        <select id="dsp-map-style" aria-label="Map Style">
          ${Object.keys(styles).map(id => `<option value="${esc(id)}"${styleId === id ? ' selected' : ''}>${esc(styles[id].label)}</option>`).join('')}
        </select>
        <button type="button" class="big" id="dsp-multi-route">Launch multi-stop route</button>
      </div>
      ${state.liveEtas ? '<p class="muted dsp-eta-note" id="dsp-eta-note">Updates drive times on this phone only — never saved</p>' : ''}
      ${legend}
      <div class="dsp-map-box" id="dsp-map-box">
        <div id="dsp-map-canvas" class="dsp-map-canvas" role="img" aria-label="Active stops map"></div>
      </div>
      <p class="muted" id="dsp-map-fallback">${typeof root.L === 'function' || (root.L && root.L.map) ? 'Map shows only active stops. Finished stops leave the map right away.' : 'Map tiles are unavailable. Active stops are listed below.'}</p>
      <div id="dsp-map-stops">
        <p class="muted" id="dsp-map-stop-count">${pinned.length} pinned active stop${pinned.length === 1 ? '' : 's'}. Live location stays on this phone and is never saved.</p>
        ${list || '<p class="card">No active stops right now.</p>'}
        ${missing.length ? `<h2>Need a pin</h2>${missing.map(s => `<p class="muted">${esc(s.customerName || s.text)}</p>`).join('')}` : ''}
      </div>
    </div>`;
  }

  function mapStopsHtml(state) {
    const stops = M.openStops(state.posts, state.customers, state.meets, { future: !!state.mapFuture });
    const ordered = state.mapNearest && state.driverFix ? M.sortNearest(stops, state.driverFix) : stops;
    const pinned = ordered.filter(s => s.hasPin);
    const missing = ordered.filter(s => !s.hasPin);
    const Sync = root.DspSync;
    const list = ordered.map(stop => {
      const eta = state.etas && state.etas[stop.id];
      const title = stop.customerName || (stop.text || '').split('\n')[0] || 'Active stop';
      const claimed = stop.post && stop.post.claimed_by ? `<p class="dsp-claimed">${esc(Sync ? Sync.claimLabel(stop.post.claimed_by) : ('Claimed · ' + stop.post.claimed_by))}</p>` : '';
      return `<article class="card dsp-map-stop" data-stop="${esc(stop.id)}">
        <h2>${esc(title)}</h2>
        ${claimed}
        <p class="dsp-note">${esc(stop.text)}</p>
        ${stop.hasPin ? `<p class="muted">Pin ${esc(stop.lat)}, ${esc(stop.lng)}</p>` : '<p class="dsp-miss">Needs a pin</p>'}
        ${stop.address ? `<p>${esc(stop.address)}</p>` : ''}
        ${stopToolsHtml(stop, eta)}
        ${stop.needsPin ? `<button type="button" class="chip" data-map-act="add-pin" data-stop="${esc(stop.id)}">Add pin</button>` : ''}
      </article>`;
    }).join('');
    return `<p class="muted" id="dsp-map-stop-count">${pinned.length} pinned active stop${pinned.length === 1 ? '' : 's'}. Live location stays on this phone and is never saved.</p>
      ${list || '<p class="card">No active stops right now.</p>'}
      ${missing.length ? `<h2>Need a pin</h2>${missing.map(s => `<p class="muted">${esc(s.customerName || s.text)}</p>`).join('')}` : ''}`;
  }

  function importHtml(state) {
    const preview = state.importPreview || [];
    const importing = !!state.importing;
    const counts = C.importPreviewCounts ? C.importPreviewCounts(preview) : { total: preview.length, created: preview.length, merged: 0, skipped: 0, ready: preview.length };
    const ordered = C.sortImportPreview ? C.sortImportPreview(preview) : preview.map((row, index) => ({ row: row, index: index }));
    const lock = importing ? ' disabled' : '';
    const rows = ordered.map(item => {
      const row = item.row;
      const i = item.index;
      const title = esc(row.incoming.name || C.phoneNumber((row.incoming.phones || [])[0]) || 'Contact');
      const why = row.match ? `Looks like ${esc(row.match.name)} (${esc((row.reasons || []).join(', '))})` : 'New customer';
      return `<article class="card dsp-import-row" data-imp="${i}">
        <h2>${title}</h2>
        <p class="muted">${why}</p>
        <p>${esc((row.incoming.phones || []).map(C.phoneNumber).join(', ') || 'No phone')}</p>
        <div class="chips">
          <button type="button" class="chip${row.action === 'create' ? ' on' : ''}" data-imp-act="create"${lock}>Create</button>
          <button type="button" class="chip${row.action === 'merge' ? ' on' : ''}" data-imp-act="merge" ${row.match && !importing ? '' : 'disabled'}>Merge</button>
          <button type="button" class="chip${row.action === 'skip' ? ' on' : ''}" data-imp-act="skip"${lock}>Skip</button>
        </div>
      </article>`;
    }).join('');
    const applyDisabled = importing || !counts.ready;
    const applyLabel = importing ? 'Importing…' : ('Import all (' + counts.ready + ')');
    const bar = preview.length ? `<div class="dsp-import-bar" id="dsp-import-bar">
        <p class="dsp-import-summary" id="dsp-import-summary">${counts.total} contact${counts.total === 1 ? '' : 's'} · ${counts.created} new · ${counts.merged} merged · ${counts.skipped} skipped</p>
        ${importing ? '<p class="dsp-import-status" id="dsp-import-status">Saving contacts…</p>' : ''}
        <div class="dsp-import-acts">
          <button type="button" class="big" id="dsp-import-apply"${applyDisabled ? ' disabled' : ''}>${applyLabel}</button>
          <button type="button" class="big alt" id="dsp-import-clear"${importing ? ' disabled' : ''}>Clear</button>
        </div>
      </div>` : '';
    return `<div class="dsp-dir" id="dsp-import">
      <button type="button" class="big alt" id="dsp-import-back"${importing ? ' disabled' : ''}>← Back to Customers</button>
      <p class="dsp-hint">Import a .vcf or .csv from the phone. Duplicates are previewed so you can merge or skip.</p>
      <label for="dsp-import-file">Choose file</label>
      <input type="file" id="dsp-import-file" accept=".vcf,.csv,text/vcard,text/x-vcard,text/csv"${importing ? ' disabled' : ''}>
      ${preview.length ? `${bar}${rows}` : (importing ? '<p class="card" id="dsp-import-status">Saving contacts…</p>' : '<p class="card">No file loaded yet.</p>')}
    </div>`;
  }

  function field(id, label, value, extra) {
    return `<label for="${id}">${label}</label><input type="text" id="${id}" value="${esc(value || '')}" ${extra || ''} autocomplete="off">`;
  }

  function sheetTop(title) {
    return `<div class="dsp-sheet-top"><h2>${title}</h2><button type="button" class="dsp-sheet-close" id="sheet-close" aria-label="Close">✕</button></div>`;
  }

  function phoneRowsHtml(phones) {
    const rows = (phones && phones.length ? phones : [{ number: '', type: 'Mobile' }]);
    return `<div id="sheet-phones">${rows.map((p, i) => phoneRowHtml(p, i)).join('')}</div>
      <button type="button" class="chip" id="sheet-phone-add">+ Add Phone</button>`;
  }
  function phoneRowHtml(phone, i) {
    const row = C.coercePhone(phone) || { number: '', type: 'Mobile' };
    const opts = C.PHONE_TYPES.map(t => `<option value="${t}"${row.type === t ? ' selected' : ''}>${t}</option>`).join('');
    return `<div class="dsp-phone-row" data-phone-row="${i}">
      <input type="text" class="sheet-phone-num" inputmode="tel" value="${esc(row.number)}" placeholder="Phone number" autocomplete="off">
      <select class="sheet-phone-type" aria-label="Phone type">${opts}</select>
      <button type="button" class="chip dsp-row-remove sheet-phone-remove" aria-label="Remove phone">✕</button>
    </div>`;
  }
  function addressRowsHtml(addresses) {
    const rows = (addresses && addresses.length ? addresses : [{ text: '', label: 'Home', lat: null, lng: null }]);
    return `<div id="sheet-addresses">${rows.map((a, i) => addressRowHtml(a, i)).join('')}</div>
      <button type="button" class="chip" id="sheet-address-add">+ Add Address</button>`;
  }
  function addressLookupHtml(opts) {
    const o = opts || {};
    const id = o.id ? ` id="${esc(o.id)}"` : '';
    const cls = o.className ? ` class="${esc(o.className)}"` : '';
    return `<div class="dsp-addr-lookup">
      <input type="text"${id}${cls} value="${esc(o.value || '')}" placeholder="${esc(o.placeholder || 'Street address')}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-autocomplete="list">
      <div class="dsp-addr-suggest" hidden role="listbox"></div>
      <p class="muted dsp-addr-status" hidden></p>
    </div>`;
  }
  function placeResultsHtml(results) {
    return (results || []).map((hit, i) => {
      const street = hit.streetLine || hit.name || hit.address || 'Place';
      const region = hit.regionLine || [hit.city, 'SK'].filter(Boolean).join(', ');
      return `<button type="button" class="dsp-place-hit" data-place-hit="${i}" role="option">
        <strong>${esc(street)}</strong>
        <span class="muted">${esc(region)}</span>
      </button>`;
    }).join('');
  }
  function meetPlaceResultsHtml(results) {
    return (results || []).map((hit, i) => {
      const name = hit.name || hit.streetLine || hit.address || 'Place';
      const street = hit.address || hit.streetLine || '';
      const pin = hit.lat != null && hit.lng != null ? (hit.lat + ', ' + hit.lng) : '';
      return `<button type="button" class="dsp-place-hit" data-meet-place-hit="${i}" role="option">
        <strong>${esc(name)}</strong>
        ${street && street !== name ? `<span class="muted">${esc(street)}</span>` : ''}
        ${pin ? `<span class="muted">${esc(pin)}</span>` : ''}
      </button>`;
    }).join('');
  }
  function meetPlaceBoxHtml(id) {
    return `<div class="dsp-meet-map" id="${esc(id)}" hidden>
      <h3>Map results</h3>
      <p class="muted dsp-meet-map-status" hidden></p>
      <div class="dsp-addr-suggest dsp-meet-map-list" role="listbox"></div>
    </div>`;
  }
  function addressRowHtml(addr, i) {
    const row = C.coerceAddress(addr) || C.blankAddress('', 'Home');
    const opts = (C.ADDRESS_TYPES || ['Home', 'Work', 'Other']).map(t => `<option value="${t}"${row.label === t ? ' selected' : ''}>${t}</option>`).join('');
    const pin = row.lat != null && row.lng != null ? (row.lat + ', ' + row.lng) : '';
    const addrId = i === 0 ? 'sheet-address' : '';
    const pinId = i === 0 ? ' id="sheet-pin"' : '';
    const hereId = i === 0 ? ' id="sheet-cust-here"' : '';
    return `<div class="dsp-addr-row" data-addr-row="${i}">
      <select class="sheet-addr-label" aria-label="Address label">${opts}</select>
      ${addressLookupHtml({ id: addrId, className: 'sheet-addr-text', value: row.text || '', placeholder: 'Street address' })}
      <div class="dsp-pin-row">
        <input type="text" class="sheet-addr-pin"${pinId} value="${esc(pin)}" placeholder="Paste pin: lat, lng or maps link" autocomplete="off">
        <div class="dsp-addr-acts">
          <button type="button" class="chip sheet-addr-here"${hereId}>Use current location</button>
          <button type="button" class="chip dsp-row-remove sheet-addr-remove" aria-label="Remove address">✕</button>
        </div>
      </div>
      <p class="muted dsp-maps-status" hidden></p>
    </div>`;
  }

  function customerSheetHtml(draft, meets) {
    const meetId = C.usualMeetIdOf ? C.usualMeetIdOf(draft) : (draft.usual_meet_id || draft.usual_meet || '');
    const meetOpts = ['<option value="">Usual Meet Spot</option>'].concat((meets || []).map(m =>
      `<option value="${esc(m.id)}"${meetId === m.id ? ' selected' : ''}>${esc(m.name)}</option>`
    )).join('');
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Customer card">
        ${sheetTop(draft.id ? 'Edit customer' : 'Add contact')}
        ${field('sheet-first', 'First Name', draft.first_name)}
        ${field('sheet-last', 'Last Name', draft.last_name)}
        ${field('sheet-company', 'Company', draft.company)}
        <label>Phone</label>
        ${phoneRowsHtml(draft.phones)}
        ${field('sheet-email', 'Email', draft.email, 'inputmode="email"')}
        <label>Address</label>
        ${addressRowsHtml(draft.addresses)}
        <label for="sheet-notes">Notes</label>
        <textarea id="sheet-notes" rows="3">${esc(draft.notes || '')}</textarea>
        <div class="dsp-sheet-extra">
          ${field('sheet-referred', 'Referred by', draft.referred_by)}
          <label for="sheet-usual">Usual Meet Spot</label>
          <select id="sheet-usual">${meetOpts}</select>
        </div>
        <button type="button" class="big" id="sheet-save">Save</button>
        <button type="button" class="big alt" id="sheet-cancel">Not now</button>
      </div>
    </div>`;
  }

  function meetSheetHtml(draft) {
    const exact = draft.pin_exact !== false;
    const pin = draft.lat != null && draft.lng != null ? (draft.lat + ', ' + draft.lng) : '';
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Meet spot">
        ${sheetTop(draft.id ? 'Edit meet spot' : 'Add meet spot')}
        ${field('sheet-meet-name', 'Display name', draft.name)}
        ${field('sheet-meet-aliases', 'Aliases', (draft.aliases || []).join(', '))}
        <label for="sheet-meet-address">Street address</label>
        ${addressLookupHtml({ id: 'sheet-meet-address', value: draft.address || '', placeholder: 'Street address' })}
        ${field('sheet-meet-lat', 'Latitude', draft.lat == null ? '' : draft.lat, 'inputmode="decimal"')}
        ${field('sheet-meet-lng', 'Longitude', draft.lng == null ? '' : draft.lng, 'inputmode="decimal"')}
        <div class="dsp-pin-row">
          ${field('sheet-meet-pin', 'Paste pin', pin, 'placeholder="lat, lng or maps link"')}
          <button type="button" class="big alt" id="sheet-meet-here">Use current location</button>
        </div>
        <p class="muted dsp-maps-status" id="sheet-meet-maps-status" hidden></p>
        <div class="chips" id="sheet-pin-kind">
          <button type="button" class="chip${exact ? ' on' : ''}" data-pin="exact">Exact pin</button>
          <button type="button" class="chip${exact ? '' : ' on'}" data-pin="approx">Nearby / approximate</button>
        </div>
        <label for="sheet-meet-notes">Notes</label>
        <textarea id="sheet-meet-notes" rows="3">${esc(draft.notes || '')}</textarea>
        <button type="button" class="big" id="sheet-save">Save</button>
        <button type="button" class="big alt" id="sheet-cancel">Not now</button>
      </div>
    </div>`;
  }

  function parkSheetHtml(opts) {
    const today = opts.today;
    const selected = opts.selected || '';
    const L = root.DspLogic;
    let pills = '';
    for (let i = 1; i <= 7; i++) {
      const iso = L.addDays(today, i);
      const label = i === 1 ? 'Tomorrow' : L.dayLabel(iso, today);
      pills += `<button type="button" class="chip${selected === iso ? ' on' : ''}" data-park="${iso}">${esc(label)}</button>`;
    }
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Schedule Future Post">
        ${sheetTop('Schedule Future Post')}
        <div class="dsp-parkbox" id="dsp-parkbox">${pills}
          <input type="date" id="dsp-date" value="${esc(selected)}" aria-label="Future Post date">
          <button type="button" class="chip" id="dsp-park-clear">Today's queue</button>
        </div>
        <button type="button" class="big alt" id="sheet-cancel">Cancel</button>
      </div>
    </div>`;
  }

  function nudgesHtml(post, customers, meets) {
    const info = C.postNudges(post, customers, meets);
    if (!info.nudges.length) return '';
    return `<div class="dsp-nudges">${info.nudges.map(n => {
      if (n.type === 'contact') return `<button type="button" class="dsp-nudge" data-act="nudge-contact" data-name="${esc(n.name)}" data-cust="${esc(n.customerId || '')}">${esc(n.label)}</button>`;
      if (n.type === 'meet-place') return `<button type="button" class="dsp-nudge" data-act="nudge-meet" data-meet="${esc(n.meetId)}">${esc(n.label)} · ${esc(n.meetName)}</button>`;
      if (n.type === 'meet-ok') return `<button type="button" class="dsp-nudge quiet" data-act="nudge-meet" data-meet="${esc(n.meetId)}">${esc(n.meetName)} · ${esc(n.label)}</button>`;
      if (n.type === 'branch') {
        const hint = n.suggestName ? ` · usual ${esc(n.suggestName)}` : '';
        return `<button type="button" class="dsp-nudge" data-act="nudge-branch" data-suggest="${esc(n.suggestId || '')}">Branch needed${hint}</button>`;
      }
      if (n.type === 'meet-save') return `<button type="button" class="dsp-nudge" data-act="nudge-meet-new">${esc(n.label)}</button>`;
      return '';
    }).join('')}</div>`;
  }

  function savePinHtml(post, customers, meets) {
    if (!M) return '';
    const pin = M.parsePin(post && post.text);
    if (!pin && !M.mapsLinkIn(post && post.text)) return '';
    if (!pin) return '';
    const resolved = C.resolvePostCustomer(post.text, customers);
    const meetHit = C.matchMeet(post.text, meets, customers, resolved);
    const bits = [];
    if (resolved.saved && resolved.customer) {
      bits.push(`<button type="button" class="chip" data-act="save-pin-cust" data-cust="${esc(resolved.customer.id)}">Save pin to Customer</button>`);
    } else if (resolved.name) {
      bits.push(`<button type="button" class="chip" data-act="save-pin-cust" data-name="${esc(resolved.name)}">Save pin to Customer</button>`);
    }
    if (meetHit.kind === 'match' && meetHit.meet) {
      bits.push(`<button type="button" class="chip" data-act="save-pin-meet" data-meet="${esc(meetHit.meet.id)}">Save pin to Meet Spot</button>`);
    } else {
      bits.push(`<button type="button" class="chip" data-act="save-pin-meet">Save pin to Meet Spot</button>`);
    }
    return bits.length ? `<div class="dsp-save-pin">${bits.join('')}</div>` : '';
  }

  function googleSheetHtml(clientId) {
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Google Contacts">
        ${sheetTop('Google Contacts')}
        <p class="muted">Export a Google Contacts CSV, then import it at Google Contacts. Import a Google CSV or vCard back into the same preview.</p>
        <button type="button" class="big" id="dsp-google-export">Export for Google Contacts (.csv)</button>
        <p><a class="chip dsp-nav" id="dsp-google-open" href="https://contacts.google.com/" target="_blank" rel="noopener">Open Google Contacts</a></p>
        <label for="dsp-google-file">Import Google Contacts (.csv / .vcf)</label>
        <input type="file" id="dsp-google-file" accept=".vcf,.csv,text/vcard,text/x-vcard,text/csv">
        <div class="dsp-sheet-extra">
          <p class="muted">Google Contacts API Auto-Sync is optional and never required.</p>
          <label for="dsp-google-client">Google OAuth Client ID (optional)</label>
          <input type="text" id="dsp-google-client" value="${esc(clientId || '')}" placeholder="Optional Client ID" autocomplete="off">
          <button type="button" class="chip" id="dsp-google-client-save">Save optional Client ID</button>
        </div>
        <button type="button" class="big alt" id="sheet-cancel">Close</button>
      </div>
    </div>`;
  }

  function undoSheetHtml() {
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Send back to Active">
        ${sheetTop('Send back to Active')}
        <p class="dsp-undo-copy">Are you sure you want to send this post back to Active?</p>
        <button type="button" class="big" id="undo-confirm">Send to Active</button>
        <button type="button" class="big alt" id="undo-cancel">Cancel</button>
      </div>
    </div>`;
  }

  function callTextSheetHtml(phone, templates, opts) {
    const o = opts || {};
    const digits = C && C.digits ? C.digits(phone) : String(phone || '').replace(/\D+/g, '');
    const shown = (M && M.formatPhoneDisplay ? M.formatPhoneDisplay(digits || phone) : '') || String(phone || '');
    const tel = M && M.telHref ? M.telHref(digits) : (digits ? 'tel:' + digits : '');
    const blank = M && M.smsHref ? M.smsHref(digits) : (digits ? 'sms:' + digits : '');
    const list = M && M.coerceSmsTemplates ? M.coerceSmsTemplates(templates, { allowEmpty: true }) : (templates || []);
    const ua = o.ua;
    const presets = list.map((text, i) => {
      const href = M && M.smsHref ? M.smsHref(digits, text, ua) : '';
      return `<a class="chip dsp-sms-preset" data-sms-preset="${i}" href="${esc(href)}">${esc(text)}</a>`;
    }).join('');
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet dsp-call-sheet" role="dialog" aria-modal="true" aria-label="Call or Text">
        ${sheetTop('Call / Text')}
        <p class="dsp-call-phone" id="dsp-call-phone">${esc(shown)}</p>
        ${tel ? `<a class="big dsp-call-btn" id="dsp-call-go" href="${esc(tel)}">Call</a>` : ''}
        ${blank ? `<a class="big alt dsp-blank-text" id="dsp-blank-text" href="${esc(blank)}">Custom text</a>` : ''}
        <div class="dsp-sms-presets" id="dsp-sms-presets">${presets}</div>
        <button type="button" class="big alt" id="dsp-sms-edit">Edit templates</button>
        <button type="button" class="big alt" id="sheet-cancel">Close</button>
      </div>
    </div>`;
  }
  function smsTemplatesEditorHtml(templates, opts) {
    const o = opts || {};
    const list = M && M.coerceSmsTemplates ? M.coerceSmsTemplates(templates, { allowEmpty: true }) : (templates || []);
    const editIndex = o.editIndex == null ? -1 : Number(o.editIndex);
    const rows = list.map((text, i) => {
      if (i === editIndex) {
        return `<div class="dsp-sms-edit-row" data-sms-row="${i}">
          <input type="text" class="dsp-sms-edit-input" id="dsp-sms-edit-input" value="${esc(text)}" maxlength="160" autocomplete="off">
          <button type="button" class="chip" data-sms-save="${i}">Save</button>
          <button type="button" class="chip" data-sms-cancel="${i}">Cancel</button>
        </div>`;
      }
      return `<div class="dsp-sms-edit-row" data-sms-row="${i}">
        <p class="dsp-sms-edit-text">${esc(text)}</p>
        <button type="button" class="chip" data-sms-edit="${i}">Edit</button>
        <button type="button" class="chip danger" data-sms-del="${i}">Delete</button>
      </div>`;
    }).join('');
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet dsp-call-sheet dsp-sms-editor" role="dialog" aria-modal="true" aria-label="Edit templates">
        ${sheetTop('Edit templates')}
        <div class="dsp-sms-edit-list" id="dsp-sms-edit-list">${rows || '<p class="muted">No quick-text presets yet.</p>'}</div>
        <label for="dsp-sms-new">Add a preset</label>
        <input type="text" id="dsp-sms-new" maxlength="160" placeholder="Quick text" autocomplete="off" value="${esc(o.draft || '')}">
        <button type="button" class="big" id="dsp-sms-add">Add preset</button>
        <button type="button" class="big alt" id="dsp-sms-reset">Reset to defaults</button>
        <button type="button" class="big alt" id="dsp-sms-done">Done</button>
      </div>
    </div>`;
  }

  function postActionsSheetHtml(post, opts) {
    const o = opts || {};
    const band = o.band || 'active';
    const mine = !!o.mine;
    const rows = [];
    if (post && (post.is_note || post.kind === 'note')) {
      rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="edit">Edit</button>`);
      rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="insert-above">Insert post above</button>`);
      rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="insert-below">Insert post below</button>`);
      rows.push(`<button type="button" class="chip dsp-sheet-act danger" data-act="del">Delete</button>`);
      return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Post actions">
        ${sheetTop('Post actions')}
        <div class="dsp-post-sheet" data-id="${esc(post.id)}">${rows.join('')}</div>
        <button type="button" class="big alt" id="sheet-cancel">Close</button>
      </div>
    </div>`;
    }
    if (o.stopTools) rows.push(o.stopTools);
    rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="edit">Edit</button>`);
    rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="insert-above">Insert post above</button>`);
    rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="insert-below">Insert post below</button>`);
    if (band !== 'done') {
      rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="meet-change">${o.hasMeet ? 'Change Meet Spot' : 'Set Meet Spot'}</button>`);
      if (o.hasMeet) rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="meet-clear">Clear Meet Spot</button>`);
    }
    if (band !== 'done') {
      if (band === 'circle') rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="resume">Resume</button>`);
      else rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="circle">No Answer</button>`);
      if (band === 'scheduled') {
        rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="unpark">Today's queue</button>`);
        rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="park">Change Future Post</button>`);
      } else {
        rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="park">Future Post</button>`);
      }
      rows.push(`<button type="button" class="chip dsp-sheet-act${post.claimed_by ? ' on' : ''}" data-act="claim">${mine ? 'Unclaim' : 'Claim'}</button>`);
      rows.push(`<button type="button" class="chip dsp-sheet-act${post.first_time ? ' on' : ''}" data-act="first">New Customer</button>`);
    }
    if (o.savePin) rows.push(o.savePin);
    rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="copy">Copy</button>`);
    rows.push(`<button type="button" class="chip dsp-sheet-act danger" data-act="del">Delete</button>`);
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Post actions">
        ${sheetTop('Post actions')}
        <div class="dsp-post-sheet" data-id="${esc(post.id)}">${rows.join('')}</div>
        <button type="button" class="big alt" id="sheet-cancel">Close</button>
      </div>
    </div>`;
  }

  function suggestHtml(items, id) {
    if (!items || !items.length) return '';
    const sid = id || 'dsp-suggest';
    return `<div class="dsp-suggest" id="${esc(sid)}">${items.map((item, i) => {
      if (item.kind === 'product') {
        const code = item.abbrev || item.label || item.insert;
        const name = item.label && item.label !== code ? `<span class="muted">${esc(item.label)}</span>` : '';
        return `<button type="button" class="chip dsp-suggest-chip dsp-suggest-product" data-sug="${i}" data-kind="product" data-insert="${esc(item.insert).replace(/\n/g, '&#10;')}"><strong>${esc(code)}</strong>${name}</button>`;
      }
      return `<button type="button" class="chip dsp-suggest-chip" data-sug="${i}" data-kind="${esc(item.kind)}" data-insert="${esc(item.insert).replace(/\n/g, '&#10;')}">${esc(item.kind === 'meet' ? 'Meet · ' : '')}${esc(item.label)}</button>`;
    }).join('')}</div>`;
  }

  function pickMeetSheetHtml(state) {
    const query = (state && state.meetPickQuery) || '';
    const rows = C.searchMeets((state && state.meets) || [], query);
    const list = rows.map(meet => {
      const place = meet.address || ((meet.aliases || []).length ? ('Also ' + meet.aliases.join(', ')) : '');
      return `<article class="card dsp-pick-row dsp-meet-pick-row" data-meet-id="${esc(meet.id)}">
        <button type="button" class="dsp-pick-main dsp-meet-pick" data-meet-id="${esc(meet.id)}" data-insert="${esc(C.meetSpotInsertText(meet)).replace(/\n/g, '&#10;')}">
          <strong>${esc(meet.name || 'Meet spot')}</strong>
          ${place ? `<span class="muted">${esc(place)}</span>` : '<span class="muted">Saved Meet Spot</span>'}
        </button>
      </article>`;
    }).join('');
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet dsp-meet-pick-sheet" role="dialog" aria-label="Meet Spot">
        ${sheetTop('Meet Spot')}
        <label for="dsp-meet-pick-q">Search meet spots</label>
        <input type="text" id="dsp-meet-pick-q" value="${esc(query)}" placeholder="Name, alias, address" autocomplete="off">
        <button type="button" class="big" id="dsp-meet-pick-add">Add meet spot</button>
        <div id="dsp-meet-pick-list">${list || '<p class="card">No meet spots match that search.</p>'}</div>
        <button type="button" class="big alt" id="sheet-cancel">Close</button>
      </div>
    </div>`;
  }

  function pickCustomerSheetHtml(state) {
    const query = (state && state.pickQuery) || '';
    const rows = C.searchCustomers((state && state.customers) || [], query);
    const list = rows.map(card => {
      const preview = C.customerPreviewLine(card, (state && state.meets) || []);
      const needs = C.customerNeedsChoice(card, (state && state.meets) || []);
      const pills = needs
        ? `<div class="dsp-pick-pills">${C.customerInsertChoices(card, (state && state.meets) || []).map(choice =>
          `<button type="button" class="chip dsp-pick-choice" data-pick-id="${esc(card.id)}" data-insert="${esc(choice.insert).replace(/\n/g, '&#10;')}">${esc(choice.label)}</button>`
        ).join('')}</div>`
        : '';
      return `<article class="card dsp-pick-row" data-pick-id="${esc(card.id)}" data-needs-choice="${needs ? '1' : '0'}">
        <button type="button" class="dsp-pick-main" data-pick-id="${esc(card.id)}">
          <strong>${esc(card.name || 'Customer')}</strong>
          ${preview ? `<span class="muted">${esc(preview)}</span>` : '<span class="muted">Name only</span>'}
        </button>
        ${pills}
      </article>`;
    }).join('');
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Pick Customer">
        ${sheetTop('Pick Customer')}
        <label for="dsp-pick-q">Search customers</label>
        <input type="text" id="dsp-pick-q" value="${esc(query)}" placeholder="Name, address, meet spot" autocomplete="off">
        <div id="dsp-pick-list">${list || '<p class="card">No customers match that search.</p>'}</div>
        <button type="button" class="big alt" id="sheet-cancel">Close</button>
      </div>
    </div>`;
  }

  function contactMapsButtons(addr) {
    const text = (addr && addr.text) || '';
    const stop = {
      lat: addr && addr.lat,
      lng: addr && addr.lng,
      address: text && M.mapsQueryAddress ? M.mapsQueryAddress(text) : text,
    };
    return navButtons(stop);
  }
  function contactSheetHtml(card, meets) {
    const c = C.coerceCustomer(card);
    const usual = C.usualMeetFor(c, meets);
    const phones = (c.phones || []).map(p => {
      const num = C.phoneNumber(p);
      const tel = M.telHref(num);
      const sms = M.smsHref(num);
      return `<div class="dsp-contact-phone">
        <p>${esc(num)} <span class="muted">${esc(p.type || 'Mobile')}</span></p>
        <div class="dsp-road">
          ${tel ? `<a class="chip" href="${esc(tel)}">Call</a>` : ''}
          ${sms ? `<a class="chip" href="${esc(sms)}">Text</a>` : ''}
        </div>
      </div>`;
    }).join('');
    const addrs = (c.addresses || []).map(addr => {
      const place = C.addressPlaceLine(addr);
      const shown = place ? addrLinkHtml(place, navStopFromAddress(addr)) : '';
      return `<div class="dsp-contact-addr">
        <p>${esc(addr.label || 'Home')}${shown ? ' · ' + shown : ''}</p>
        <div class="dsp-road">${contactMapsButtons(addr)}</div>
      </div>`;
    }).join('');
    const usualStop = usual && C.meetHasPlace(usual) ? navStopFromMeet(usual) : null;
    const usualName = usual ? (usualStop ? addrLinkHtml(usual.name, usualStop) : esc(usual.name)) : '';
    const usualAddr = usual && usual.address
      ? ' · ' + (usualStop ? addrLinkHtml(usual.address, usualStop) : esc(usual.address))
      : '';
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Customer contact">
        ${sheetTop(c.name || 'Customer')}
        ${c.company ? `<p class="muted">${esc(c.company)}</p>` : ''}
        ${phones || '<p class="muted">No phone yet</p>'}
        ${addrs || '<p class="muted">No delivery address yet</p>'}
        ${usual ? `<p>Usual Meet Spot · ${usualName}${usualAddr}</p>` : ''}
        ${c.notes ? `<p class="dsp-note">${esc(c.notes)}</p>` : ''}
        <button type="button" class="big" id="dsp-contact-edit">Edit / Add Address</button>
        <button type="button" class="big alt" id="sheet-cancel">Close</button>
      </div>
    </div>`;
  }

  function matchedFeedCustomer(post, customers) {
    const text = String((post && post.text) || '');
    const first = text.split('\n')[0].trim();
    const list = (customers || []).map(c => (C.coerceCustomer ? C.coerceCustomer(c) : c));
    const byFirst = list.find(c => C.customerNamesMatch ? C.customerNamesMatch(c.name, first) : C.normText(c.name) === C.normText(first));
    if (byFirst) return byFirst;
    const byAlias = list.find(c => (c.aliases || []).some(alias => C.customerNamesMatch ? C.customerNamesMatch(alias, first) : C.normText(alias) === C.normText(first)));
    if (byAlias) return byAlias;
    const resolved = C.resolvePostCustomer(text, customers);
    return resolved && resolved.saved ? resolved.customer : null;
  }
  function isPlainFeedLine(line, customerName) {
    const t = String(line || '').trim();
    if (!t) return true;
    if (/^\$\s*\d/.test(t) || /^\$/.test(t)) return true;
    if (/^\d+(?:\.\d+)?\s*(?:co|r|cf|boxes?|cartons?|pcs?)?$/i.test(t)) return true;
    if (C.phoneKey(t) && C.digits(t).length >= 7 && !/[A-Za-z]/.test(t)) return true;
    if (customerName && (C.customerNamesMatch ? C.customerNamesMatch(t, customerName) : C.normText(t) === C.normText(customerName))) return true;
    return false;
  }
  function customerNameSpan(line, customer, linkName) {
    if (customer && C.findCustomerNameInLine) {
      const hit = C.findCustomerNameInLine(line, customer);
      if (hit) return hit;
    }
    const raw = String(line || '');
    const name = String(linkName || (customer && customer.name) || '');
    if (!name) return null;
    const idx = raw.toLowerCase().indexOf(name.toLowerCase());
    if (idx < 0) return null;
    return { start: idx, end: idx + name.length, text: raw.slice(idx, idx + name.length) };
  }
  function indexOfPhrase(hay, phrase) {
    const h = String(hay || '').toLowerCase();
    const p = String(phrase || '').toLowerCase();
    if (!p) return -1;
    let from = 0;
    while (from <= h.length) {
      const i = h.indexOf(p, from);
      if (i < 0) return -1;
      const before = i === 0 || !/[a-z0-9]/i.test(hay.charAt(i - 1));
      const after = i + p.length === hay.length || !/[a-z0-9]/i.test(hay.charAt(i + p.length));
      if (before && after) return i;
      from = i + 1;
    }
    return -1;
  }
  function addressTextsMatch(line, saved) {
    const a = C.normText(line);
    const b = C.normText(saved);
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.indexOf(b) === 0 || b.indexOf(a) === 0) return true;
    return false;
  }
  function meetHitInLine(line, meets) {
    const raw = String(line || '');
    let best = null;
    (meets || []).forEach(item => {
      const meet = C.coerceMeet(item);
      C.uniq([meet.name].concat(meet.aliases || [])).forEach(label => {
        const idx = indexOfPhrase(raw, label);
        if (idx < 0) return;
        if (!best || label.length > best.label.length) best = { meet: meet, label: raw.slice(idx, idx + label.length), start: idx, end: idx + label.length };
      });
    });
    return best;
  }
  function meetForAddressLine(line, meets) {
    let hit = null;
    (meets || []).forEach(item => {
      if (hit) return;
      const meet = C.coerceMeet(item);
      if (meet.address && addressTextsMatch(line, meet.address)) hit = meet;
    });
    return hit;
  }
  function savedAddressForLine(line, customer) {
    if (!customer) return null;
    const list = C.savedAddresses ? C.savedAddresses(customer) : (customer.addresses || []);
    return list.find(addr => addressTextsMatch(line, C.addressPlaceLine(addr) || addr.text || '')) || null;
  }
  function navStopForFeedLine(line, customer, meets) {
    const meetName = meetHitInLine(line, meets);
    if (meetName && C.meetHasPlace(meetName.meet)) return { stop: navStopFromMeet(meetName.meet), hit: meetName };
    const meetAddr = meetForAddressLine(line, meets);
    if (meetAddr && C.meetHasPlace(meetAddr)) {
      const label = String(line || '').trim();
      return { stop: navStopFromMeet(meetAddr), hit: { start: String(line).indexOf(label), end: String(line).indexOf(label) + label.length, label: label } };
    }
    const saved = savedAddressForLine(String(line || '').trim(), customer);
    if (saved) {
      const label = String(line || '').trim();
      const start = String(line).indexOf(label);
      return { stop: navStopFromAddress(saved), hit: { start: start, end: start + label.length, label: label } };
    }
    const street = (M.looksLikeStreetAddress && M.looksLikeStreetAddress(line))
      ? String(line || '').trim()
      : ((M.streetAddressInLine && M.streetAddressInLine(line)) || '');
    if (street) {
      const start = String(line).toLowerCase().indexOf(street.toLowerCase());
      const savedStreet = savedAddressForLine(street, customer);
      const meetStreet = meetForAddressLine(street, meets);
      const stop = savedStreet ? navStopFromAddress(savedStreet)
        : (meetStreet ? navStopFromMeet(meetStreet) : { address: M.mapsQueryAddress(street) });
      return { stop: stop, hit: { start: start < 0 ? 0 : start, end: (start < 0 ? 0 : start) + street.length, label: street } };
    }
    return null;
  }
  function stripUrlTail(url) {
    let s = String(url || '');
    while (s.length && /[.,);:\]]$/.test(s.charAt(s.length - 1))) s = s.slice(0, -1);
    return s;
  }
  function mapsHostUrl(text) {
    return /^(?:maps\.app\.goo\.gl\/|goo\.gl\/maps\/|maps\.apple\.com\/|maps\.google\.[^/\s]+\/|(?:www\.)?google\.[^/\s]+\/maps)/i.test(String(text || ''));
  }
  function safeActiveHref(raw) {
    const u = String(raw || '').trim();
    if (!u || /[\s<>"'`]/.test(u)) return '';
    if (/^https?:\/\//i.test(u) || /^geo:/i.test(u)) return u;
    if (mapsHostUrl(u)) return 'https://' + u.replace(/^\/\//, '');
    return '';
  }
  function findActiveLinks(text) {
    const raw = String(text || '');
    const re = /(?:https?:\/\/|geo:)[^\s<>"']+|(?:maps\.app\.goo\.gl\/|goo\.gl\/maps\/|maps\.apple\.com\/|maps\.google\.[^\s/]+\/|(?:www\.)?google\.[^\s/]+\/maps\/)[^\s<>"']+/gi;
    const out = [];
    let m;
    while ((m = re.exec(raw))) {
      const trimmed = stripUrlTail(m[0]);
      if (!trimmed) continue;
      const href = safeActiveHref(trimmed);
      if (!href) continue;
      out.push({
        start: m.index,
        end: m.index + trimmed.length,
        label: trimmed,
        href: href,
      });
    }
    return out;
  }
  function urlLinkHtml(label, href) {
    const text = String(label || '');
    const safe = safeActiveHref(href);
    if (!text || !safe) return esc(text);
    return `<a class="dsp-url-link" href="${esc(safe)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;
  }
  function phoneDigitCount(raw) {
    return String(raw || '').replace(/\D+/g, '').length;
  }
  function phoneDigitsOk(raw) {
    const d = String(raw || '').replace(/\D+/g, '');
    return d.length === 10 || (d.length === 11 && d.charAt(0) === '1');
  }
  function safeTelHref(phone) {
    if (!phoneDigitsOk(phone)) return '';
    const n = C && C.digits ? C.digits(phone) : String(phone || '').replace(/\D+/g, '').replace(/^1(\d{10})$/, '$1');
    return n && n.length === 10 ? 'tel:' + n : '';
  }
  function looksLikeDateToken(label) {
    const t = String(label || '').trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(t) || /^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}$/.test(t);
  }
  function overlapsCoordinate(text, start, end) {
    const raw = String(text || '');
    const re = /-?\d{1,3}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}/g;
    let m;
    while ((m = re.exec(raw))) {
      if (start < m.index + m[0].length && end > m.index) return true;
    }
    return false;
  }
  function findActivePhones(text) {
    const raw = String(text || '');
    const urlRanges = findActiveLinks(raw);
    const re = /(?:\+?1[\s.\-]?)?(?:\(?\d{3}\)?[\s.\-]?)\d{3}[\s.\-]?\d{4}/g;
    const out = [];
    let m;
    while ((m = re.exec(raw))) {
      const label = m[0];
      const start = m.index;
      const end = start + label.length;
      if (start > 0 && /\d/.test(raw.charAt(start - 1))) continue;
      if (end < raw.length && /\d/.test(raw.charAt(end))) continue;
      if (start > 0 && /[/?=&#]/.test(raw.charAt(start - 1))) continue;
      if (/\$\s*$/.test(raw.slice(0, start))) continue;
      if (/:/.test(label) || looksLikeDateToken(label)) continue;
      if (!phoneDigitsOk(label)) continue;
      if (urlRanges.some(u => start < u.end && end > u.start)) continue;
      if (overlapsCoordinate(raw, start, end)) continue;
      if (M && M.looksLikeStreetAddress && M.looksLikeStreetAddress(raw) && phoneDigitCount(label) === label.length && raw.trim() !== label.trim()) continue;
      const href = safeTelHref(label);
      if (!href) continue;
      out.push({ start: start, end: end, label: label, href: href });
    }
    return out;
  }
  function telLinkHtml(label, href) {
    const text = String(label || '');
    const safe = /^tel:\d{10}$/.test(String(href || '')) ? String(href) : safeTelHref(href);
    if (!text || !safe) return esc(text);
    return `<a class="dsp-tel" href="${esc(safe)}">${esc(text)}</a>`;
  }
  function feedLineHtml(line, ctx) {
    const raw = String(line || '');
    const ranges = [];
    if (ctx.isFirst && (ctx.linkName || ctx.customer)) {
      const span = customerNameSpan(raw, ctx.customer, ctx.linkName);
      if (span) {
        ranges.push({
          start: span.start,
          end: span.end,
          html: `<a href="#" class="dsp-cust-link" data-cust="${esc(ctx.customerId)}">${esc(raw.slice(span.start, span.end))}</a>`,
        });
      }
    }
    findActiveLinks(raw).forEach(link => {
      const overlap = ranges.some(r => link.start < r.end && link.end > r.start);
      if (overlap) return;
      ranges.push({
        start: link.start,
        end: link.end,
        html: urlLinkHtml(link.label, link.href),
      });
    });
    if (!ctx.hidePhones) {
      findActivePhones(raw).forEach(link => {
        const overlap = ranges.some(r => link.start < r.end && link.end > r.start);
        if (overlap) return;
        ranges.push({
          start: link.start,
          end: link.end,
          html: telLinkHtml(link.label, link.href),
        });
      });
    }
    if (!isPlainFeedLine(raw, ctx.linkName || (ctx.customer && ctx.customer.name) || '')) {
      const nav = navStopForFeedLine(raw, ctx.customer, ctx.meets);
      if (nav && nav.hit && nav.stop) {
        const overlap = ranges.some(r => nav.hit.start < r.end && nav.hit.end > r.start);
        if (!overlap) {
          ranges.push({
            start: nav.hit.start,
            end: nav.hit.end,
            html: addrLinkHtml(raw.slice(nav.hit.start, nav.hit.end), nav.stop),
          });
        }
      }
    }
    ranges.sort((a, b) => a.start - b.start);
    let out = '';
    let cursor = 0;
    ranges.forEach(range => {
      if (range.start < cursor) return;
      out += esc(raw.slice(cursor, range.start)) + range.html;
      cursor = range.end;
    });
    out += esc(raw.slice(cursor));
    return out;
  }
  function lineIsPhoneOnly(line) {
    const t = String(line || '').trim();
    if (!t) return false;
    const phones = findActivePhones(t);
    if (!phones.length) return false;
    let rest = t;
    phones.slice().reverse().forEach(p => { rest = rest.slice(0, p.start) + rest.slice(p.end); });
    return !/[A-Za-z0-9]/.test(rest);
  }
  function stripPhonesFromLine(line) {
    const raw = String(line || '');
    const phones = findActivePhones(raw);
    if (!phones.length) return raw;
    let out = raw;
    phones.slice().reverse().forEach(p => { out = out.slice(0, p.start) + out.slice(p.end); });
    return out.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/g, '');
  }
  function cardDisplayLines(post, customers, meets) {
    const raw = String((post && post.text) || '');
    const customer = matchedFeedCustomer(post, customers);
    const meet = C.postMeetSpot(post, meets, customers);
    return raw.split('\n').map((line, idx) => {
      if (idx > 0 && lineIsPhoneOnly(line)) return null;
      let next = idx > 0 ? stripPhonesFromLine(line) : line;
      if (meet && idx > 0 && !(C.isMoneyOrAmountLine && C.isMoneyOrAmountLine(next)) && !(C.isPriceLine && C.isPriceLine(next))) {
        if (C.customerAddressLineMatch && C.customerAddressLineMatch(next, customer)) return null;
        if (C.meetLineMatch && C.meetLineMatch(next, [meet])) return null;
      }
      if (!String(next || '').trim() && idx > 0) return null;
      return next;
    }).filter(line => line != null);
  }
  function postTextHtml(post, customers, meets, opts) {
    const card = !!(opts && opts.card);
    const rawLines = card ? cardDisplayLines(post, customers, meets) : String((post && post.text) || '').split('\n');
    const customer = matchedFeedCustomer(post, customers);
    const linkName = customer && customer.name ? customer.name : '';
    const first = rawLines[0] || '';
    const nameOnFirst = !!(customer && customerNameSpan(first, customer, linkName));
    return rawLines.map((line, i) => {
      const html = feedLineHtml(line, {
        customer: customer,
        meets: meets || [],
        isFirst: i === 0,
        linkName: nameOnFirst ? linkName : '',
        customerId: customer && customer.id,
        hidePhones: card,
      });
      if (card && /dsp-addr-link/.test(html)) return '<span class="dsp-space-row dsp-addr-row">' + html + '</span>';
      return html;
    }).join('\n');
  }
  function cardDestHtml(post, customers, meets) {
    const meet = C.postMeetSpot(post, meets, customers);
    if (!meet || !(meet.name || meet.address)) return '';
    const name = meet.name || 'Meet Spot';
    const addr = meet.address || '';
    const stop = {
      lat: meet.lat,
      lng: meet.lng,
      address: addr || name,
    };
    const nameHtml = C.meetHasPlace(meet)
      ? addrLinkHtml(name, { lat: meet.lat, lng: meet.lng, address: addr || name })
      : esc(name);
    const addrHtml = addr
      ? `<div class="dsp-dest-addr">${C.meetHasPlace(meet) ? addrLinkHtml(addr, stop) : esc(addr)}</div>`
      : '';
    return `<div class="dsp-dest dsp-space-row"><div class="dsp-dest-name">${nameHtml}</div>${addrHtml}</div>`;
  }
  function cardLineHtml(line, ctx, card) {
    const html = feedLineHtml(line, ctx);
    if (card && /dsp-addr-link/.test(html)) return '<span class="dsp-space-row dsp-addr-row">' + html + '</span>';
    return html;
  }
  function cardBodyHtml(post, customers, meets, bannerHtml) {
    const dest = cardDestHtml(post, customers, meets);
    const banner = bannerHtml || '';
    if (!dest) {
      return banner + `<pre class="dsp-text">${postTextHtml(post, customers, meets, { card: true })}</pre>`;
    }
    const rawLines = cardDisplayLines(post, customers, meets);
    const customer = matchedFeedCustomer(post, customers);
    const linkName = customer && customer.name ? customer.name : '';
    const first = rawLines[0] || '';
    const nameOnFirst = !!(customer && customerNameSpan(first, customer, linkName));
    const nameHtml = cardLineHtml(first, {
      customer: customer,
      meets: meets || [],
      isFirst: true,
      linkName: nameOnFirst ? linkName : '',
      customerId: customer && customer.id,
      hidePhones: true,
    }, true);
    const restHtml = rawLines.slice(1).map(line => cardLineHtml(line, {
      customer: customer,
      meets: meets || [],
      isFirst: false,
      linkName: '',
      customerId: customer && customer.id,
      hidePhones: true,
    }, true)).join('\n');
    return `<div class="dsp-card-copy"><pre class="dsp-text dsp-text-name">${nameHtml}</pre>${banner}${dest}${restHtml ? `<pre class="dsp-text dsp-text-rest">${restHtml}</pre>` : ''}</div>`;
  }
  function collectPostPhones(post, customers) {
    const seen = {};
    const out = [];
    const add = (raw, source) => {
      const digits = C.digits(raw);
      const key = digits.length === 11 && digits.charAt(0) === '1' ? digits.slice(1) : digits;
      if (key.length !== 10 || seen[key]) return;
      seen[key] = true;
      out.push({ digits: key, display: (M.formatPhoneDisplay ? M.formatPhoneDisplay(key) : key), source: source });
    };
    findActivePhones(String((post && post.text) || '')).forEach(p => add(p.label, 'post'));
    if (!out.length) {
      const customer = matchedFeedCustomer(post, customers);
      ((customer && customer.phones) || []).forEach(ph => add(C.phoneNumber(ph), 'profile'));
    }
    return out;
  }
  function cardPhoneIconsHtml(post, customers) {
    const phones = collectPostPhones(post, customers);
    if (!phones.length) return '';
    const payload = esc(JSON.stringify(phones.map(p => p.digits)));
    return `<div class="dsp-phone-icons" data-phones="${payload}">
      <button type="button" class="dsp-phone-ico dsp-phone-text" data-phone-act="text" aria-label="Text">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="#2563eb" stroke-width="2" d="M5 6.5h14a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 19 16.5H9l-4 3v-3H5A1.5 1.5 0 0 1 3.5 15V8A1.5 1.5 0 0 1 5 6.5z"/></svg>
      </button>
      <button type="button" class="dsp-phone-ico dsp-phone-call" data-phone-act="call" aria-label="Call">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="#fff" d="M7.2 3.8c.4-.4 1-.5 1.5-.3l2.2 1c.5.2.8.7.8 1.2v2.1c0 .4-.2.8-.6 1L9.8 10c.8 1.6 2.1 2.9 3.7 3.7l1.2-1.3c.3-.3.7-.5 1.1-.5h2.1c.5 0 1 .3 1.2.8l1 2.2c.2.5.1 1.1-.3 1.5l-1.3 1.3c-.4.4-1 .6-1.6.5C11.4 17.4 6.6 12.6 5.4 7.1c-.1-.6.1-1.2.5-1.6L7.2 3.8z"/></svg>
      </button>
    </div>`;
  }
  function phonePickSheetHtml(phones, act) {
    const rows = (phones || []).map(digits => {
      const display = M.formatPhoneDisplay ? M.formatPhoneDisplay(digits) : digits;
      return `<button type="button" class="chip dsp-sheet-act" data-phone-pick="${esc(digits)}" data-phone-act="${esc(act)}">${esc(display)}</button>`;
    }).join('');
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="${act === 'call' ? 'Call' : 'Text'}">
        ${sheetTop(act === 'call' ? 'Call' : 'Text')}
        <div class="dsp-post-sheet">${rows}</div>
        <button type="button" class="big alt" id="sheet-cancel">Close</button>
      </div>
    </div>`;
  }
  function paidMissingSheetHtml(missing) {
    const bits = (missing || []).map(item => item === 'product' ? 'product' : 'price or total');
    const label = bits.length === 2 ? 'product and price or total' : (bits[0] || 'details');
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Missing ${esc(label)}">
        ${sheetTop('Missing ' + label)}
        <p class="dsp-undo-copy">This Paid post is missing the ${esc(label)}.</p>
        <button type="button" class="big" id="dsp-paid-edit">Edit post</button>
        <button type="button" class="big alt" id="dsp-paid-anyway">Mark Paid anyway</button>
      </div>
    </div>`;
  }
  function countItCardHtml(tally, opts) {
    const t = tally || {};
    const counting = !!(opts && opts.counting);
    if (counting) {
      return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
        <div class="dsp-sheet dsp-count-card" role="dialog" aria-label="Count It">
          ${sheetTop('Count It')}
          <p class="dsp-count-wait">Counting…</p>
        </div>
      </div>`;
    }
    const money = n => '$' + (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);
    const questions = t.questions || [];
    const qHtml = questions.length
      ? `<button type="button" class="big" id="dsp-celine-q">Celine has a question</button>
         <div id="dsp-celine-list" hidden>${questions.map((q, i) => `<article class="card dsp-celine-item" data-q="${esc(q.id)}">
           <p>${esc(q.prompt || 'Proposed edit')}</p>
           <pre class="dsp-text">${esc(q.proposedText)}</pre>
           <button type="button" class="chip" data-celine-approve="${i}">Approve edit</button>
           <button type="button" class="chip" data-celine-reply="${i}">Edit / Reply</button>
           <div class="dsp-celine-reply" data-reply-box="${i}" hidden>
             <textarea class="dsp-celine-edit" data-reply-text="${i}" rows="4">${esc(q.proposedText)}</textarea>
             <button type="button" class="chip" data-celine-save="${i}">Save and recount</button>
           </div>
         </article>`).join('')}</div>`
      : '';
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet dsp-count-card" role="dialog" aria-label="Count It">
        ${sheetTop('Count It')}
        <p class="dsp-count-total">${esc(money(t.total))}</p>
        <ul class="dsp-count-break">
          <li>Cash ${esc(money(t.cash))}</li>
          <li>E-transfer ${esc(money(t.etransfer))}</li>
          <li>Pickups ${esc(money(t.pickups))}</li>
          <li>Expenses ${esc(money(t.expenses))}</li>
          <li>Boxes ${esc(String(t.boxes || 0))}</li>
        </ul>
        <p class="muted">${esc(t.updatedAt || '')}</p>
        ${qHtml}
        <button type="button" class="big alt" id="sheet-cancel">Close</button>
      </div>
    </div>`;
  }

  async function shareFile(filename, text, mime) {
    const blob = new Blob([text], { type: mime });
    const file = typeof File === 'function' ? new File([blob], filename, { type: mime }) : null;
    if (file && navigator.canShare && navigator.share) {
      try {
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: filename });
          return 'shared';
        }
      } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    return 'download';
  }

  root.DspDir = {
    tabsHtml, customersHtml, meetsHtml, mapHtml, mapStopsHtml, importHtml, customerCardHtml, meetCardHtml,
    customerSheetHtml, meetSheetHtml, parkSheetHtml, googleSheetHtml, postActionsSheetHtml, undoSheetHtml, callTextSheetHtml, smsTemplatesEditorHtml, nudgesHtml, savePinHtml, stopToolsHtml,
    suggestHtml, phoneRowHtml, addressRowHtml, addressLookupHtml, placeResultsHtml, meetPlaceResultsHtml, pickCustomerSheetHtml, pickMeetSheetHtml, contactSheetHtml, shareFile,
    postTextHtml, cardDestHtml, cardBodyHtml, cardPhoneIconsHtml, collectPostPhones, phonePickSheetHtml, paidMissingSheetHtml, countItCardHtml, addressRowsPreview, addrLinkHtml, findActiveLinks, findActivePhones, urlLinkHtml, telLinkHtml, safeActiveHref, safeTelHref, stripUrlTail,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.DspDir;
})(typeof globalThis !== 'undefined' ? globalThis : this);
