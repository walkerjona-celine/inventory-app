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
  function addressRowsPreview(card) {
    return (card.addresses || []).map(addr => {
      const place = C.addressPlaceLine ? C.addressPlaceLine(addr) : ((addr && addr.text) || '');
      if (!place) return '';
      return `<p>${esc((addr.label || 'Home') + ' · ' + place)}</p>`;
    }).join('');
  }
  function meetPlaceLine(meet) {
    if (meet.address) return meet.address;
    if (meet.lat != null && meet.lng != null) return meet.lat + ', ' + meet.lng;
    return 'No pin or address yet';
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
    const usual = C.usualMeetFor(card, meets);
    const pin = (card.addresses || []).find(a => a && a.lat != null && a.lng != null);
    return `<article class="card dsp-cust" data-cust="${esc(card.id)}">
      <h2>${esc(card.name || 'Customer')}</h2>
      ${card.company ? `<p class="muted">${esc(card.company)}</p>` : ''}
      <p>${phoneLine(card) || '<span class="muted">No phone yet</span>'}</p>
      ${card.email ? `<p><a class="dsp-tel" href="mailto:${esc(card.email)}">${esc(card.email)}</a></p>` : ''}
      ${addressRowsPreview(card) || '<p>No delivery address yet</p>'}
      ${pin ? `<p class="muted">Pin ${esc(pin.lat)}, ${esc(pin.lng)}</p>` : ''}
      ${card.referred_by ? `<p class="muted">Referred by ${esc(card.referred_by)}</p>` : ''}
      ${usual || card.usual_meet_id || card.usual_meet ? `<p class="muted">Usual Meet Spot ${esc(usual ? usual.name : (card.usual_meet_id || card.usual_meet))}</p>` : ''}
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
    return `<article class="card dsp-meet" data-meet="${esc(meet.id)}">
      <h2>${esc(meet.name || 'Meet spot')}</h2>
      ${(meet.aliases || []).length ? `<p class="muted">Also ${esc(meet.aliases.join(', '))}</p>` : ''}
      <p>${esc(meetPlaceLine(meet))}</p>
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
    </div>`;
  }

  function navButtons(stop) {
    const g = M.googleNavUrl(stop);
    const a = M.appleNavUrl(stop);
    if (!g && !a) return '';
    return `${g ? `<a class="chip dsp-nav" href="${esc(g)}" target="_blank" rel="noopener">Google Maps</a>` : ''}
      ${a ? `<a class="chip dsp-nav" href="${esc(a)}" target="_blank" rel="noopener">Apple Maps</a>` : ''}`;
  }
  function callTextButtons(stop) {
    if (!stop.phone) return '';
    const tel = M.telHref(stop.phone);
    const sms = M.smsHref(stop.phone);
    const chips = M.ETA_TEMPLATES.map(label =>
      `<a class="chip dsp-eta-chip" href="${esc(M.smsHref(stop.phone, label))}">${esc(label)}</a>`
    ).join('');
    return `<div class="dsp-road">
      ${tel ? `<a class="chip" href="${esc(tel)}">Call</a>` : ''}
      ${sms ? `<a class="chip" href="${esc(sms)}">Text</a>` : ''}
      ${chips}
    </div>`;
  }
  function stopToolsHtml(stop, eta) {
    if (!stop) return '';
    const badge = eta ? `<span class="dsp-eta">${esc(M.etaLabel(eta))}</span>` : '';
    return `<div class="dsp-stop-tools">
      ${badge}
      <div class="dsp-road">${navButtons(stop)}</div>
      ${callTextButtons(stop)}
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
      const title = stop.customerName || (stop.text || '').split('\n')[0] || 'Open stop';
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
        <button type="button" class="chip${state.liveEtas ? ' on' : ''}" id="dsp-live-eta">${state.liveEtas ? 'Live ETAs: On' : 'Live ETAs: Off'}</button>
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
        <div id="dsp-map-canvas" class="dsp-map-canvas" role="img" aria-label="Open stops map"></div>
      </div>
      <p class="muted" id="dsp-map-fallback">${typeof root.L === 'function' || (root.L && root.L.map) ? 'Map shows only open stops. Finished stops leave the map right away.' : 'Map tiles are unavailable. Open stops are listed below.'}</p>
      <div id="dsp-map-stops">
        <p class="muted" id="dsp-map-stop-count">${pinned.length} pinned open stop${pinned.length === 1 ? '' : 's'}. Live location stays on this phone and is never saved.</p>
        ${list || '<p class="card">No open stops right now.</p>'}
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
      const title = stop.customerName || (stop.text || '').split('\n')[0] || 'Open stop';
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
    return `<p class="muted" id="dsp-map-stop-count">${pinned.length} pinned open stop${pinned.length === 1 ? '' : 's'}. Live location stays on this phone and is never saved.</p>
      ${list || '<p class="card">No open stops right now.</p>'}
      ${missing.length ? `<h2>Need a pin</h2>${missing.map(s => `<p class="muted">${esc(s.customerName || s.text)}</p>`).join('')}` : ''}`;
  }

  function importHtml(state) {
    const preview = state.importPreview || [];
    const rows = preview.map((row, i) => {
      const title = esc(row.incoming.name || C.phoneNumber((row.incoming.phones || [])[0]) || 'Contact');
      const why = row.match ? `Looks like ${esc(row.match.name)} (${esc((row.reasons || []).join(', '))})` : 'New customer';
      return `<article class="card dsp-import-row" data-imp="${i}">
        <h2>${title}</h2>
        <p class="muted">${why}</p>
        <p>${esc((row.incoming.phones || []).map(C.phoneNumber).join(', ') || 'No phone')}</p>
        <div class="chips">
          <button type="button" class="chip${row.action === 'create' ? ' on' : ''}" data-imp-act="create">Create</button>
          <button type="button" class="chip${row.action === 'merge' ? ' on' : ''}" data-imp-act="merge" ${row.match ? '' : 'disabled'}>Merge</button>
          <button type="button" class="chip${row.action === 'skip' ? ' on' : ''}" data-imp-act="skip">Skip</button>
        </div>
      </article>`;
    }).join('');
    return `<div class="dsp-dir" id="dsp-import">
      <button type="button" class="big alt" id="dsp-import-back">← Back to Customers</button>
      <p class="dsp-hint">Import a .vcf or .csv from the phone. Duplicates are previewed so you can merge or skip.</p>
      <label for="dsp-import-file">Choose file</label>
      <input type="file" id="dsp-import-file" accept=".vcf,.csv,text/vcard,text/x-vcard,text/csv">
      ${preview.length ? `<p class="muted">${preview.length} contact${preview.length === 1 ? '' : 's'} ready</p>${rows}
        <button type="button" class="big" id="dsp-import-apply">Save preview</button>` : '<p class="card">No file loaded yet.</p>'}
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

  function cashSheetHtml(tally, alertsMuted) {
    const t = tally || { pocket: 0, etransfer: 0, cash: 0, expense: 0 };
    const money = n => {
      const v = Math.round((Number(n) + Number.EPSILON) * 100) / 100;
      const sign = v < 0 ? '-' : '';
      return sign + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    };
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Cash details">
        ${sheetTop('Cash details')}
        <div class="dsp-cash-grid">
          <div><span>Pocket</span><strong>${money(t.pocket)}</strong></div>
          <div><span>E-transfer</span><strong>${money(t.etransfer)}</strong></div>
          <div><span>Cash</span><strong>${money(t.cash)}</strong></div>
          <div><span>Expenses</span><strong>${money(t.expense)}</strong></div>
        </div>
        <p class="muted">Cash − expenses ${money(t.cash)} − ${money(t.expense)}</p>
        <button type="button" class="chip${alertsMuted ? '' : ' on'}" id="dsp-alerts-toggle">${alertsMuted ? 'Alerts: Muted' : 'Alerts: On'}</button>
        <button type="button" class="big alt" id="sheet-cancel">Close</button>
      </div>
    </div>`;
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

  function postActionsSheetHtml(post, opts) {
    const o = opts || {};
    const band = o.band || 'active';
    const mine = !!o.mine;
    const rows = [];
    rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="edit">Edit</button>`);
    if (post && (post.is_note || post.kind === 'note')) {
      rows.push(`<button type="button" class="chip dsp-sheet-act danger" data-act="del">Delete</button>`);
      return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Post actions">
        ${sheetTop('Post actions')}
        <div class="dsp-post-sheet" data-id="${esc(post.id)}">${rows.join('')}</div>
        <button type="button" class="big alt" id="sheet-cancel">Close</button>
      </div>
    </div>`;
    }
    if (band !== 'done') {
      rows.push(`<button type="button" class="chip dsp-sheet-act${post.status === 'progress' ? ' on' : ''}" data-act="progress">In progress</button>`);
      if (band === 'circle') rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="resume">Resume</button>`);
      else rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="circle">No answer</button>`);
      if (band === 'scheduled') {
        rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="unpark">Today's queue</button>`);
        rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="park">Change Future Post</button>`);
      } else {
        rows.push(`<button type="button" class="chip dsp-sheet-act" data-act="park">Future Post</button>`);
      }
      rows.push(`<button type="button" class="chip dsp-sheet-act${post.claimed_by ? ' on' : ''}" data-act="claim">${mine ? 'Unclaim' : 'Claim'}</button>`);
      rows.push(`<button type="button" class="chip dsp-sheet-act${post.first_time ? ' on' : ''}" data-act="first">New Customer</button>`);
    }
    if (o.stopTools) rows.push(o.stopTools);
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

  function suggestHtml(items) {
    if (!items || !items.length) return '';
    return `<div class="dsp-suggest" id="dsp-suggest">${items.map((item, i) =>
      `<button type="button" class="chip dsp-suggest-chip" data-sug="${i}" data-kind="${esc(item.kind)}" data-insert="${esc(item.insert).replace(/\n/g, '&#10;')}">${esc(item.kind === 'meet' ? 'Meet · ' : '')}${esc(item.label)}</button>`
    ).join('')}</div>`;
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
    const stop = {
      lat: addr && addr.lat,
      lng: addr && addr.lng,
      address: (addr && addr.text) || '',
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
      return `<div class="dsp-contact-addr">
        <p>${esc((addr.label || 'Home') + (place ? ' · ' + place : ''))}</p>
        <div class="dsp-road">${contactMapsButtons(addr)}</div>
      </div>`;
    }).join('');
    return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Customer contact">
        ${sheetTop(c.name || 'Customer')}
        ${c.company ? `<p class="muted">${esc(c.company)}</p>` : ''}
        ${phones || '<p class="muted">No phone yet</p>'}
        ${addrs || '<p class="muted">No delivery address yet</p>'}
        ${usual ? `<p>Usual Meet Spot · ${esc(usual.name)}${usual.address ? ' · ' + esc(usual.address) : ''}</p>` : ''}
        ${c.notes ? `<p class="dsp-note">${esc(c.notes)}</p>` : ''}
        <button type="button" class="big" id="dsp-contact-edit">Edit / Add Address</button>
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
    customerSheetHtml, meetSheetHtml, parkSheetHtml, cashSheetHtml, googleSheetHtml, postActionsSheetHtml, nudgesHtml, savePinHtml, stopToolsHtml,
    suggestHtml, phoneRowHtml, addressRowHtml, addressLookupHtml, placeResultsHtml, pickCustomerSheetHtml, contactSheetHtml, shareFile,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
