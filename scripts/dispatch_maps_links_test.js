/* Logic checks for tappable Google Maps driving-direction links. Run: node scripts/dispatch_maps_links_test.js */
const C = require('../dispatch-contacts.js');
const M = require('../dispatch-map.js');
const D = require('../dispatch-directory.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const meets = [
  C.coerceMeet({ id: 'm-cheese', name: 'Cheesetoast Restaurant', aliases: ['Cheese Toast', 'Cheesetoast'], address: '2410 22nd St W, Saskatoon, SK', lat: 52.129867, lng: -106.708511 }),
  C.coerceMeet({ id: 'm-empty', name: 'Club West Bingo', aliases: ['Bingo'], address: '', lat: null, lng: null }),
  C.coerceMeet({ id: 'm-addr', name: 'Saskatoon Inn', aliases: ['Sask Inn'], address: '2002 Airport Dr, Saskatoon, SK' }),
];
const customers = [
  C.coerceCustomer({
    id: 'c-riley',
    first_name: 'Riley',
    last_name: 'Cho',
    phones: [{ number: '3065550199', type: 'Mobile' }],
    addresses: [
      { label: 'Home', text: '18 River', lat: 52.13, lng: -106.67 },
      { label: 'Work', text: '101 Centennial Dr', lat: null, lng: null },
    ],
    usual_meet_id: 'm-cheese',
  }),
  C.coerceCustomer({
    id: 'c-pat',
    name: 'Pat',
    phones: [{ number: '3065550101', type: 'Mobile' }],
    addresses: [{ label: 'Home', text: '44 Pine', lat: 52.14, lng: -106.66 }],
  }),
];

ok('street pattern matches 2410 22nd St W', M.looksLikeStreetAddress('2410 22nd St W'));
ok('street pattern matches 101 Centennial Dr', M.looksLikeStreetAddress('101 Centennial Dr'));
ok('price line is not a street address', !M.looksLikeStreetAddress('$60') && !M.looksLikeStreetAddress('$120'));
ok('product line is not a street address', !M.looksLikeStreetAddress('2 co') && !M.looksLikeStreetAddress('1 r') && !M.looksLikeStreetAddress('3 cf'));
ok('phone line is not a street address', !M.looksLikeStreetAddress('306-555-0199'));
eq('bare street is biased to Saskatoon, SK', M.mapsQueryAddress('2410 22nd St W'), '2410 22nd St W, Saskatoon, SK');
eq('city already written stays exact', M.mapsQueryAddress('2410 22nd St W, Saskatoon, SK'), '2410 22nd St W, Saskatoon, SK');
eq('nearby town stays exact', M.mapsQueryAddress('201 Central St, Warman, SK'), '201 Central St, Warman, SK');
eq('Canada-only contact address gets Saskatoon SK', M.mapsQueryAddress('413 ave k n, Canada'), '413 Avenue K North, Saskatoon, SK');
ok('Canada-only street is a maps street line', M.looksLikeStreetAddress('413 ave k n, Canada'));
ok('google nav for Canada-only address includes Saskatoon SK', /Saskatoon/.test(decodeURIComponent(M.googleNavUrl({ address: '413 ave k n, Canada' }))) && /Avenue%20K%20North/.test(M.googleNavUrl({ address: '413 ave k n, Canada' })));
ok('apple nav for Canada-only address includes Saskatoon SK', /Saskatoon/.test(decodeURIComponent(M.appleNavUrl({ address: '413 ave k n, Canada' }))));
ok('google nav prefers saved pin', /destination=52\.13,-106\.67/.test(M.googleNavUrl({ lat: 52.13, lng: -106.67, address: '18 River' })));
ok('google nav falls back to encoded address', /destination=18%20River/.test(M.googleNavUrl({ address: '18 River' })));

const cardHtml = D.customerCardHtml(customers[0], meets);
ok('customer card home address is a maps link', /class="dsp-addr-link"[^>]*href="https:\/\/www\.google\.com\/maps\/dir\/\?api=1&amp;destination=52\.13,-106\.67&amp;travelmode=driving"/.test(cardHtml) && /18 River/.test(cardHtml));
ok('customer card work address without pin uses biased text', /destination=101%20Centennial%20Dr%2C%20Saskatoon%2C%20SK/.test(cardHtml));
ok('customer card keeps Home and Work labels', /Home · /.test(cardHtml) && /Work · /.test(cardHtml));
ok('customer card usual meet spot name is a maps link', /Usual Meet Spot <a class="dsp-addr-link"[^>]*destination=52\.129867,-106\.708511/.test(cardHtml) && /Cheesetoast Restaurant/.test(cardHtml));
ok('customer card links open in a new tab', /target="_blank" rel="noopener"/.test(cardHtml));

const noPlaceMeetCard = D.customerCardHtml(C.coerceCustomer({ id: 'c-x', name: 'Maya', usual_meet_id: 'm-empty', addresses: [] }), meets);
ok('usual meet without address or pin stays plain', /Usual Meet Spot Club West Bingo/.test(noPlaceMeetCard) && !/dsp-addr-link/.test(noPlaceMeetCard));

const meetHtml = D.meetCardHtml(meets[0]);
ok('meet card address is a driving-direction link', /class="dsp-addr-link"/.test(meetHtml) && /destination=52\.129867,-106\.708511/.test(meetHtml) && /2410 22nd St W/.test(meetHtml));
const emptyMeetHtml = D.meetCardHtml(meets[1]);
ok('meet card without pin or address stays muted plain text', /class="muted">No pin or address yet/.test(emptyMeetHtml) && !/dsp-addr-link/.test(emptyMeetHtml));
const addrMeetHtml = D.meetCardHtml(meets[2]);
ok('meet card with address and no pin uses the address text', /dsp-addr-link/.test(addrMeetHtml) && /destination=2002%20Airport%20Dr%2C%20Saskatoon%2C%20SK/.test(addrMeetHtml));

const sheet = D.contactSheetHtml(customers[0], meets);
ok('contact sheet address lines are tappable', /dsp-addr-link/.test(sheet) && /18 River/.test(sheet) && /101 Centennial Dr/.test(sheet));
ok('contact sheet usual meet spot is tappable', /Usual Meet Spot · <a class="dsp-addr-link"/.test(sheet) && /Cheesetoast Restaurant/.test(sheet));
ok('contact sheet keeps Call Text and Maps buttons', /Call/.test(sheet) && /Text/.test(sheet) && /Google Maps/.test(sheet) && /Apple Maps/.test(sheet));

const streetPost = D.postTextHtml({ text: 'Riley Cho\n101 Centennial Dr\n2 co\n$60' }, customers, meets);
ok('feed keeps multi-line text', streetPost.split('\n').length === 4 && streetPost.split('\n')[1].indexOf('101 Centennial Dr') >= 0);
ok('feed customer name still opens the contact sheet', /class="dsp-cust-link"[^>]*data-cust="c-riley"/.test(streetPost) && />Riley Cho</.test(streetPost));
ok('feed street address line is a maps link', /dsp-addr-link[^>]*>101 Centennial Dr</.test(streetPost) && /destination=101%20Centennial%20Dr/.test(streetPost));
ok('feed product and price lines stay plain', />2 co</.test('>' + streetPost.replace(/\n/g, '<') ) || (streetPost.indexOf('2 co') >= 0 && !/dsp-addr-link[^>]*>2 co/.test(streetPost) && !/dsp-addr-link[^>]*>\$60/.test(streetPost)));
ok('feed saved home address uses the saved pin', /destination=52\.14,-106\.66/.test(D.postTextHtml({ text: 'Pat\n44 Pine\n1 r\n$120' }, customers, meets)));

const meetPost = D.postTextHtml({ text: 'Riley Cho\nCheese Toast\n3 cf\n306-555-0199' }, customers, meets);
ok('feed meet spot alias uses the meet pin', /dsp-addr-link[^>]*>Cheese Toast</.test(meetPost) && /destination=52\.129867,-106\.708511/.test(meetPost));
const meetAfterProduct = D.postTextHtml({ text: 'Riley Cho\n3 cf\nCheese Toast\n$40' }, customers, meets);
ok('feed Meet Spot after the product line still uses the meet pin', /dsp-addr-link[^>]*>Cheese Toast</.test(meetAfterProduct) && /destination=52\.129867,-106\.708511/.test(meetAfterProduct));
const meetAfterPrice = D.postTextHtml({ text: 'Riley Cho\n3 cf\n$40\nCheese Toast' }, customers, meets);
ok('feed Meet Spot after a $ price line still uses the meet pin', /dsp-addr-link[^>]*>Cheese Toast</.test(meetAfterPrice) && /destination=52\.129867,-106\.708511/.test(meetAfterPrice));
ok('feed phone line stays off the maps address links', meetPost.indexOf('306-555-0199') >= 0 && !/dsp-addr-link[^>]*>306-555-0199/.test(meetPost));
ok('feed phone line is a tel link', /class="dsp-tel"[^>]*href="tel:3065550199"/.test(meetPost) && />306-555-0199</.test(meetPost));
ok('feed does not turn the customer name into a maps link', !/dsp-addr-link[^>]*>Riley Cho/.test(meetPost));

const mixed = D.postTextHtml({ text: 'Pat\n101 Centennial Dr\n2 co\n$60' }, customers, meets);
ok('unpinned street address is biased to Saskatoon SK', /destination=101%20Centennial%20Dr%2C%20Saskatoon%2C%20SK/.test(mixed));
ok('feed Canada-only contact address opens Saskatoon SK directions', /destination=413%20Avenue%20K%20North%2C%20Saskatoon%2C%20SK/.test(D.postTextHtml({ text: 'Riley Cho\n413 ave k n, Canada\n2 boxes\n$40' }, customers, meets)));
ok('city already on the line is kept exact', /destination=101%20Centennial%20Dr%2C%20Martensville%2C%20SK/.test(D.postTextHtml({ text: 'Drop\n101 Centennial Dr, Martensville, SK' }, customers, meets)));
ok('street that matches a meet address uses the meet pin', /destination=52\.129867,-106\.708511/.test(D.postTextHtml({ text: 'Pat\n2410 22nd St W' }, customers, meets)));

const roadStop = { lat: 52.13, lng: -106.67, address: '18 River', phone: '3065550199' };
const sheetHtml = D.postActionsSheetHtml(
  { id: 'p-road', text: 'Riley Cho\n18 River\n306-555-0199' },
  { band: 'active', stopTools: D.stopToolsHtml(roadStop, null, { sheet: true }), savePin: '' }
);
const sheetLabels = [...sheetHtml.matchAll(/<(?:a|button)[^>]*class="[^"]*chip[^"]*"[^>]*>([^<]+)<\/(?:a|button)>/g)].map(m => m[1]);
const mapsAt = sheetLabels.indexOf('Google Maps');
const editAt = sheetLabels.indexOf('Edit');
ok('Post actions lists Maps and ETAs before Edit', mapsAt >= 0 && editAt > mapsAt && sheetLabels.indexOf('Apple Maps') < editAt && sheetLabels.indexOf('Call') < 0 && sheetLabels.indexOf('Text') < 0 && sheetLabels.indexOf('5 mins away') < editAt && sheetLabels.indexOf('10 mins away') < editAt && sheetLabels.indexOf('Here') < editAt && sheetLabels.indexOf('White Pick Up') < editAt, sheetLabels.join('|'));
ok('Post actions keeps Edit, No Answer, Future Post, Claim, and New Customer after the road tools', ['Edit', 'No Answer', 'Future Post', 'Claim', 'New Customer'].every((label, i, all) => sheetLabels.indexOf(label) > sheetLabels.indexOf('White Pick Up') && (i === 0 || sheetLabels.indexOf(label) > sheetLabels.indexOf(all[i - 1]))), sheetLabels.join('|'));
ok('Post actions keeps Copy and Delete after New Customer', sheetLabels.indexOf('Copy') > sheetLabels.indexOf('New Customer') && sheetLabels.indexOf('Delete') > sheetLabels.indexOf('Copy'), sheetLabels.join('|'));
ok('Post actions keeps Google Maps, Apple Maps, and sms ETA links', /google\.com\/maps/.test(sheetHtml) && /maps\.apple\.com/.test(sheetHtml) && /href="sms:/.test(sheetHtml));
const noPhoneHtml = D.postActionsSheetHtml(
  { id: 'p-nophone', text: 'Riley Cho\n18 River' },
  { band: 'active', stopTools: D.stopToolsHtml({ lat: 52.13, lng: -106.67, address: '18 River' }, null, { sheet: true }), savePin: '' }
);
ok('Post actions hides Call, Text, and ETAs when the post has no phone', /Google Maps/.test(noPhoneHtml) && !/>Call</.test(noPhoneHtml) && !/>Text</.test(noPhoneHtml) && !/5 mins away/.test(noPhoneHtml));
const noteHtml = D.postActionsSheetHtml({ id: 'p-note', kind: 'note', is_note: true, text: 'Yard note' }, { band: 'active' });
ok('note Post actions stay Edit then Delete', />Edit</.test(noteHtml) && />Delete</.test(noteHtml) && !/Google Maps/.test(noteHtml) && noteHtml.indexOf('>Edit<') < noteHtml.indexOf('>Delete<'));

const riverMeet = C.coerceMeet({ id: 'm-river', name: 'Riverfront Hotel', aliases: ['Riverfront'], address: '200 River Rd', lat: 52.13, lng: -106.67 });
const alex = C.coerceCustomer({
  id: 'c-alex',
  first_name: 'Alex',
  last_name: 'Park',
  phones: [{ number: '3065550100', type: 'Mobile' }],
  addresses: [{ label: 'Home', text: '2401 River Rd' }],
});
ok('a $240 line is not treated as a saved home address', !C.customerAddressLineMatch('$240', alex));
ok('a 240$ line is not treated as a saved home address', !C.customerAddressLineMatch('240$', alex));
ok('a bare 240 line is not treated as a saved home address', !C.customerAddressLineMatch('240', alex));
ok('a $240 line is not treated as a Meet Spot line', !C.meetLineMatch('$240', [riverMeet]));
ok('a 240$ line is not treated as a Meet Spot line', !C.meetLineMatch('240$', [riverMeet]));
ok('the saved home street still matches', C.customerAddressLineMatch('2401 River Rd', alex));
ok('a partial street still matches the saved home address', C.customerAddressLineMatch('2401 River', alex));
const paidMeetPost = { text: 'Alex Park\nRiverfront Hotel\n4 CO\n4 CL\n\n$240\nLeave at the desk', meet_spot_id: 'm-river', status: 'done', outcome: 'Paid' };
const paidCard = D.postTextHtml(paidMeetPost, [alex], [riverMeet], { card: true });
ok('Meet Spot card keeps the $240 line after a blank line', /\$240/.test(paidCard) && /4 CO/.test(paidCard) && /4 CL/.test(paidCard) && /Leave at the desk/.test(paidCard));
const trailingPaidCard = D.postTextHtml({ text: 'Alex Park\nRiverfront Hotel\n4 CO\n4 CL\n240$', meet_spot_id: 'm-river' }, [alex], [riverMeet], { card: true });
ok('Meet Spot card keeps a 240$ money line', /240\$/.test(trailingPaidCard));
const paidBody = D.cardBodyHtml(paidMeetPost, [alex], [riverMeet], '');
ok('Meet Spot card body puts the customer name above the Meet Spot', paidBody.indexOf('dsp-text-name') >= 0 && paidBody.indexOf('Alex Park') < paidBody.indexOf('dsp-dest') && paidBody.indexOf('dsp-dest') < paidBody.indexOf('4 CO'));
ok('Meet Spot card body keeps products, $240, and notes under the address', paidBody.indexOf('200 River Rd') < paidBody.indexOf('4 CO') && paidBody.indexOf('4 CO') < paidBody.indexOf('$240') && paidBody.indexOf('$240') < paidBody.indexOf('Leave at the desk'));
eq('Meet Spot replace keeps a $240 line', C.replaceMeetSpotInText('Alex Park\nRiverfront Hotel\n4 CO\n4 CL\n$240', { name: 'Riverfront Hotel' }, [riverMeet], alex).text, 'Alex Park\nRiverfront Hotel\n4 CO\n4 CL\n$240');

const pairCustomers = [
  C.coerceCustomer({ id: 'c-pair', name: 'Alex and Sam 30$', phones: ['(555) 123-4567'] }),
  C.coerceCustomer({ id: 'c-sam', name: 'Sam', phones: ['(555) 000-1111'] }),
];
const pairPost = D.postTextHtml({ text: 'Alex & Sam\n2 boxes\n$40' }, pairCustomers, []);
ok('Alex & Sam highlights the full typed name against Alex and Sam 30$', /class="dsp-cust-link"[^>]*data-cust="c-pair"/.test(pairPost) && />Alex &amp; Sam</.test(pairPost));
ok('Alex & Sam does not highlight only Sam', !/>Sam<\/a>/.test(pairPost));
eq('Alex & Sam resolves the pair phone, not the separate Sam phone', D.collectPostPhones({ text: 'Alex & Sam\n2 boxes' }, pairCustomers).map(p => p.digits).join(','), '5551234567');
const pairAndPost = D.postTextHtml({ text: 'Alex and Sam\n2 boxes\n$40' }, pairCustomers, []);
ok('Alex and Sam still links the fuller saved contact', /data-cust="c-pair"/.test(pairAndPost) && />Alex and Sam</.test(pairAndPost));

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all maps link checks passed');
