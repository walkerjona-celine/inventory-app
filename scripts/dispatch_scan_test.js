/* Photo scan drafts, picker state, and Done photo stripping. Run: node scripts/dispatch_scan_test.js */
const Scan = require('../dispatch-scan.js');
const L = require('../dispatch-logic.js');
const C = require('../dispatch-contacts.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

ok('scan id accepts letters and dashes', Scan.validScanId('scan_12-ab'));
ok('scan id rejects short values', !Scan.validScanId('ab'));
ok('scan id rejects spaces', !Scan.validScanId('scan id'));
eq('scan key prefix', Scan.scanKey('abcd'), 'dsp:scan:abcd');
ok('scan key is not a post', !C.isPostKey(Scan.scanKey('abcd')));
ok('plain post key is still a post', C.isPostKey('dsp:abc123'));

const generated = Scan.newScanId();
ok('generated scan id matches the allowed pattern', Scan.validScanId(generated));

const pending = Scan.pendingScanRecord({
  image_data_url: 'data:image/jpeg;base64,/9j/abc',
  post_id: null,
  created_at: '2026-12-23T18:00:00.000Z',
});
eq('pending scan starts pending', pending.status, 'pending');
eq('pending scan keeps a null post id', pending.post_id, null);

const one = Scan.normalizeDrafts({
  status: 'done',
  drafts: [{
    text: 'Alex Park\n412 Maple Ave\n2 red\n$80',
    matched_customer_name: 'Alex Park',
    matched_by: 'address',
    note: 'Leave at the side door',
  }],
});
eq('one draft stays one draft', one.length, 1);
eq('draft keeps the post text', one[0].text, 'Alex Park\n412 Maple Ave\n2 red\n$80');
eq('address match chip', Scan.matchChipLabel(one[0]), 'Matched by address: Alex Park');
eq('draft note stays short', one[0].note, 'Leave at the side door');

const phone = Scan.coerceDraft({
  text: 'Samira Cole\n2 red\n$80',
  matched_customer_name: 'Samira Cole',
  match_kind: 'phone',
});
eq('phone match chip', Scan.matchChipLabel(phone), 'Matched by phone: Samira Cole');
ok('blank draft is dropped', Scan.coerceDraft({ label: 'Empty' }) == null);

const withContact = Scan.coerceDraft({
  text: 'Riley Chen\n55 Cedar Lane\n2 red\n$80',
  contact: { name: 'Riley Chen', phone: '306-555-0142', address: '55 Cedar Lane' },
});
eq('draft keeps scanned contact name', withContact.contact.name, 'Riley Chen');
eq('draft keeps scanned contact phone', withContact.contact.phone, '306-555-0142');
eq('draft keeps scanned contact address', withContact.contact.address, '55 Cedar Lane');

const parsedContact = Scan.coerceDraft({
  text: 'Riley Chen\n55 Cedar Lane\n306-555-0142\n2 red\n$80',
});
eq('fallback parses name from draft text', parsedContact.contact.name, 'Riley Chen');
eq('fallback parses address from draft text', parsedContact.contact.address, '55 Cedar Lane');
eq('fallback parses phone from draft text', parsedContact.contact.phone, '306-555-0142');

const contactOnly = Scan.normalizeDrafts({
  status: 'done',
  contact: { name: 'Riley Chen', phone: '306-555-0142', address: '55 Cedar Lane' },
});
eq('contact-only scan still makes one draft', contactOnly.length, 1);
eq('contact-only draft text includes the name', contactOnly[0].text.split('\n')[0], 'Riley Chen');
ok('unmatched scanned contact needs Add Contact', Scan.contactNeedsSave(contactOnly[0], []));

const savedRiley = C.coerceCustomer({
  id: 'c-riley',
  name: 'Riley Chen',
  phones: ['306-555-0142'],
  addresses: ['55 Cedar Lane'],
});
ok('fully saved contact hides Add Contact', !Scan.contactNeedsSave(contactOnly[0], [savedRiley]));
const missingPhone = C.coerceCustomer({
  id: 'c-riley',
  name: 'Riley Chen',
  phones: [],
  addresses: ['55 Cedar Lane'],
});
ok('matched customer missing the scanned phone still needs Add Contact', Scan.contactNeedsSave(contactOnly[0], [missingPhone]));
const prefill = Scan.customerDraftFromContact(contactOnly[0].contact, null);
eq('prefill uses the scanned name', prefill.name, 'Riley Chen');
eq('prefill uses the scanned phone', prefill.phones[0].number, '306-555-0142');
eq('saved contact chip', Scan.savedContactLabel('Riley Chen'), 'Saved contact: Riley Chen');

const many = Scan.normalizeDrafts({
  drafts: [
    { label: 'Alex Park', text: 'Alex Park\n412 Maple Ave\n2 red\n$80', matched_customer_name: 'Alex Park', matched_by: 'address' },
    { label: 'Samira Cole', text: 'Samira Cole\n88 Pine St\n2 red\n$80', matched_customer_name: 'Samira Cole', matched_by: 'phone' },
    { label: 'Jordan Hale', text: 'Jordan Hale\n19 Oak Rd\n2 red\n$80' },
    { text: '' },
  ],
});
eq('multi-draft normalize keeps three orders', many.length, 3);
eq('missing label falls back to the first line', many[2].label, 'Jordan Hale');
ok('preview shortens long text', Scan.draftPreview({ text: 'Alex Park 412 Maple Ave 2 red $80 extra words for the preview line' }, 24).indexOf('...') > 0);

let picker = Scan.pickerState(many);
eq('picker starts with three leftover drafts', Scan.remainingDrafts(picker).length, 3);
eq('pick another label counts leftovers', Scan.pickAnotherLabel(picker), 'Pick another (3 left)');
picker = Scan.markDraftUsed(picker, 1);
eq('using one draft leaves two', Scan.remainingDrafts(picker).length, 2);
eq('pick another label after one pick', Scan.pickAnotherLabel(picker), 'Pick another (2 left)');
picker = Scan.markDraftUsed(picker, 1);
eq('using the same draft twice does not drop another', Scan.remainingDrafts(picker).length, 2);
picker = Scan.markDraftUsed(picker, 0);
picker = Scan.markDraftUsed(picker, 2);
eq('using every draft clears the picker', Scan.remainingDrafts(picker).length, 0);
eq('empty picker hides the chip', Scan.pickAnotherLabel(picker), '');

const parsed = Scan.parseScanRecord(JSON.stringify({
  status: 'done',
  image_data_url: 'data:image/jpeg;base64,/9j/abc',
  post_id: 'post1',
  created_at: '2026-12-23T18:00:00.000Z',
  drafts: many,
}));
eq('parsed scan keeps done status', parsed.status, 'done');
eq('parsed scan keeps three drafts', parsed.drafts.length, 3);
eq('parsed scan keeps the post id', parsed.post_id, 'post1');

const openPost = L.applyText({
  id: 'post1',
  text: 'Alex Park\n412 Maple Ave\n2 red\n$80',
  photos: [{ id: 'ph1', w: 100, h: 80 }],
}, '2026-12-23');
eq('open post keeps its photo', openPost.photos[0].id, 'ph1');
eq('keepOpenPhotos keeps photos while open', L.keepOpenPhotos(openPost)[0].id, 'ph1');

const claimed = L.setStatus(openPost, 'circle', '2026-12-23T18:00:00.000Z');
eq('No Answer keeps the photo', claimed.photos[0].id, 'ph1');

const paid = L.setStatus(openPost, 'close', '2026-12-23T18:05:00.000Z', 'Paid');
eq('Paid strips the photo', paid.photos.length, 0);
eq('Paid marks the post done', paid.status, 'done');

const owes = L.setStatus(openPost, 'Delivered / Owes', '2026-12-23T18:06:00.000Z');
eq('Owes strips the photo', owes.photos.length, 0);

const delivered = L.setStatus(openPost, 'Delivered', '2026-12-23T18:07:00.000Z');
eq('Delivered strips the photo', delivered.photos.length, 0);

const doneTap = L.setStatus(openPost, 'Done', '2026-12-23T18:08:00.000Z');
eq('Done strips the photo', doneTap.photos.length, 0);

const paidWording = L.applyText({
  id: 'post2',
  text: 'Paid $80 cash',
  photos: [{ id: 'ph2', w: 90, h: 70 }],
}, '2026-12-23');
eq('paid wording stays open', paidWording.status, 'open');
eq('paid wording keeps the photo', paidWording.photos[0].id, 'ph2');
eq('keepOpenPhotos keeps photos while paid wording stays open', L.keepOpenPhotos(paidWording)[0].id, 'ph2');

const stripped = L.stripDonePhotos({ status: 'done', photos: [{ id: 'ph3', w: 10, h: 10 }] });
eq('stripDonePhotos clears a done post', stripped.photos.length, 0);
const stillOpen = L.stripDonePhotos({ status: 'open', photos: [{ id: 'ph3', w: 10, h: 10 }] });
eq('stripDonePhotos leaves an open post alone', stillOpen.photos[0].id, 'ph3');

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
