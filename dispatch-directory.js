/* Customer cards, meet spots, import preview, and quick sheets. DOM helpers for Dispatch. */
(function (root) {
  const C = root.DspContacts;
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }

  function tabsHtml(tab) {
    const items = [['feed', 'Feed'], ['customers', 'Customers'], ['meets', 'Meet Spots']];
    const active = tab === 'import' ? 'customers' : tab;
    return `<div class="dsp-tabs" id="dsp-tabs">${items.map(([id, label]) =>
      `<button type="button" class="chip${active === id ? ' on' : ''}" data-tab="${id}">${label}</button>`
    ).join('')}</div>`;
  }

  function addressLine(card) {
    const first = (card.addresses || [])[0];
    if (!first) return '';
    if (first.text) return first.text;
    if (first.lat != null && first.lng != null) return first.lat + ', ' + first.lng;
    return '';
  }
  function meetPlaceLine(meet) {
    if (meet.address) return meet.address;
    if (meet.lat != null && meet.lng != null) return meet.lat + ', ' + meet.lng;
    return 'No pin or address yet';
  }

  function customerCardHtml(card, meets) {
    const miss = C.customerMissing(card);
    const usual = C.usualMeetFor(card, meets);
    const phones = (card.phones || []).map(p => `<a class="dsp-tel" href="tel:${esc(p)}">${esc(p)}</a>`).join(' · ');
    return `<article class="card dsp-cust" data-cust="${esc(card.id)}">
      <h2>${esc(card.name || 'Customer')}</h2>
      ${(card.aliases || []).length ? `<p class="muted">Also ${esc(card.aliases.join(', '))}</p>` : ''}
      <p>${phones || '<span class="muted">No phone yet</span>'}</p>
      <p>${esc(addressLine(card) || 'No delivery address yet')}</p>
      <p class="muted">Referred by ${esc(card.referred_by || '—')}</p>
      <p class="muted">Usual meet ${esc(usual ? usual.name : (card.usual_meet || '—'))}</p>
      ${card.notes ? `<p class="dsp-note">${esc(card.notes)}</p>` : ''}
      ${miss.length ? `<p class="dsp-miss">Missing ${esc(miss.map(x => x === 'referred_by' ? 'referrer' : x).join(', '))}</p>` : ''}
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
      <input type="text" id="dsp-cust-q" value="${esc(state.custQuery || '')}" placeholder="Name, phone, alias, address" autocomplete="off">
      <button type="button" class="big" id="dsp-cust-add">Add customer</button>
      <p class="muted">${rows.length} customer${rows.length === 1 ? '' : 's'}</p>
      ${rows.length ? rows.map(c => customerCardHtml(c, state.meets)).join('') : '<p class="card">No customers match that search.</p>'}
      <div class="dsp-dir-actions dsp-cust-io" id="dsp-cust-io">
        <button type="button" class="chip" id="dsp-cust-import">Import contacts</button>
        <button type="button" class="chip" id="dsp-cust-vcf-all">Export all .vcf</button>
        <button type="button" class="chip" id="dsp-cust-csv-all">Export CSV</button>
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

  function importHtml(state) {
    const preview = state.importPreview || [];
    const rows = preview.map((row, i) => {
      const title = esc(row.incoming.name || (row.incoming.phones || [])[0] || 'Contact');
      const why = row.match ? `Looks like ${esc(row.match.name)} (${esc((row.reasons || []).join(', '))})` : 'New customer';
      return `<article class="card dsp-import-row" data-imp="${i}">
        <h2>${title}</h2>
        <p class="muted">${why}</p>
        <p>${esc((row.incoming.phones || []).join(', ') || 'No phone')}</p>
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

  function customerSheetHtml(draft, meets) {
    const meetOpts = ['<option value="">Usual meet spot</option>'].concat((meets || []).map(m =>
      `<option value="${esc(m.id)}"${draft.usual_meet === m.id ? ' selected' : ''}>${esc(m.name)}</option>`
    )).join('');
    const addr = ((draft.addresses || [])[0] || {}).text || '';
    return `<div class="dsp-sheet-wrap" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Customer card">
        ${sheetTop(draft.id ? 'Edit customer' : 'Add contact')}
        ${field('sheet-name', 'Name', draft.name)}
        ${field('sheet-aliases', 'Aliases / nicknames', (draft.aliases || []).join(', '))}
        ${field('sheet-phones', 'Phone number(s)', (draft.phones || []).join(', '), 'inputmode="tel"')}
        ${field('sheet-address', 'Delivery address or pin', addr)}
        ${field('sheet-referred', 'Referred by', draft.referred_by)}
        <label for="sheet-usual">Usual meet spot</label>
        <select id="sheet-usual">${meetOpts}</select>
        <label for="sheet-notes">Notes</label>
        <textarea id="sheet-notes" rows="3">${esc(draft.notes || '')}</textarea>
        <button type="button" class="big" id="sheet-save">Save</button>
        <button type="button" class="big alt" id="sheet-cancel">Not now</button>
      </div>
    </div>`;
  }

  function meetSheetHtml(draft) {
    const exact = draft.pin_exact !== false;
    return `<div class="dsp-sheet-wrap" id="dsp-sheet">
      <div class="dsp-sheet" role="dialog" aria-label="Meet spot">
        ${sheetTop(draft.id ? 'Edit meet spot' : 'Add meet spot')}
        ${field('sheet-meet-name', 'Display name', draft.name)}
        ${field('sheet-meet-aliases', 'Aliases', (draft.aliases || []).join(', '))}
        ${field('sheet-meet-address', 'Street address', draft.address)}
        ${field('sheet-meet-lat', 'Latitude', draft.lat == null ? '' : draft.lat, 'inputmode="decimal"')}
        ${field('sheet-meet-lng', 'Longitude', draft.lng == null ? '' : draft.lng, 'inputmode="decimal"')}
        <div class="chips" id="sheet-pin-kind">
          <button type="button" class="chip${exact ? ' on' : ''}" data-pin="exact">Exact pin</button>
          <button type="button" class="chip${exact ? '' : ' on'}" data-pin="approx">Nearby / approximate</button>
        </div>
        <button type="button" class="big alt" id="sheet-meet-here">Use current location as pin</button>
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
    return `<div class="dsp-sheet-wrap" id="dsp-sheet">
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
    tabsHtml, customersHtml, meetsHtml, importHtml, customerCardHtml, meetCardHtml,
    customerSheetHtml, meetSheetHtml, parkSheetHtml, nudgesHtml, shareFile,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
