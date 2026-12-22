/* Linkify and URL safety for Dispatch post text. Run: node scripts/dispatch_links_test.js */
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

eq('strip trailing period', D.stripUrlTail('https://example.test/a.'), 'https://example.test/a');
eq('strip trailing comma', D.stripUrlTail('https://example.test/a,'), 'https://example.test/a');
eq('strip trailing paren', D.stripUrlTail('https://example.test/a)'), 'https://example.test/a');

ok('https href is safe', D.safeActiveHref('https://example.test/path') === 'https://example.test/path');
ok('http href is safe', D.safeActiveHref('http://example.test') === 'http://example.test');
ok('geo href is safe', D.safeActiveHref('geo:52.13,-106.67') === 'geo:52.13,-106.67');
ok('javascript href is rejected', D.safeActiveHref('javascript:alert(1)') === '');
ok('data href is rejected', D.safeActiveHref('data:text/html,hi') === '');
eq('bare maps short link gets https', D.safeActiveHref('maps.app.goo.gl/abcd'), 'https://maps.app.goo.gl/abcd');
eq('bare apple maps link gets https', D.safeActiveHref('maps.apple.com/?ll=52.13,-106.67'), 'https://maps.apple.com/?ll=52.13,-106.67');

const found = D.findActiveLinks('See https://example.test/a. Then geo:52.13,-106.67, thanks');
eq('finds two active links', found.length, 2);
eq('first link drops the period', found[0].label, 'https://example.test/a');
eq('second link is geo', found[1].href, 'geo:52.13,-106.67');

const html = D.urlLinkHtml('https://example.test/?q=<x>', 'https://example.test/?q=x');
ok('link html is escaped', html.indexOf('&lt;x&gt;') >= 0 && html.indexOf('<x>') < 0);
ok('link opens in a new tab', /target="_blank"/.test(html) && /rel="noopener noreferrer"/.test(html));
ok('unsafe href stays plain text', D.urlLinkHtml('javascript:alert(1)', 'javascript:alert(1)').indexOf('<a ') < 0);

const post = D.postTextHtml({ text: 'Drop https://maps.app.goo.gl/abcd.\ngeo:52.1300,-106.6700\nhttps://maps.apple.com/?ll=52.13,-106.67' }, [], []);
ok('google short maps link is tappable', /class="dsp-url-link"[^>]*href="https:\/\/maps\.app\.goo\.gl\/abcd"/.test(post));
ok('geo link is tappable', /class="dsp-url-link"[^>]*href="geo:52\.1300,-106\.6700"/.test(post));
ok('apple maps link is tappable', /maps\.apple\.com\/\?ll=52\.13,-106\.67/.test(post) && /dsp-url-link/.test(post));
ok('javascript in post text is not a link', D.postTextHtml({ text: 'javascript:alert(1)' }, [], []).indexOf('<a ') < 0);
ok('html in a url label is escaped', D.postTextHtml({ text: 'https://example.test/?q=<b>' }, [], []).indexOf('<b>') < 0);

const street = D.postTextHtml({ text: 'Pat\n101 Centennial Dr\n2 co' }, [
  C.coerceCustomer({ id: 'c-pat', name: 'Pat', phones: [], addresses: [{ label: 'Home', text: '101 Centennial Dr', lat: 52.14, lng: -106.66 }] }),
], []);
ok('street address maps parsing still works', /dsp-addr-link/.test(street) && /destination=52\.14,-106\.66/.test(street));
ok('maps short link still parses as a maps link', M.mapsLinkIn('https://maps.app.goo.gl/abcd'));
ok('geo text still yields a pin', !!M.parsePin('geo:52.1300,-106.6700'));
ok('goo.gl maps short link is detected', M.mapsLinkIn('https://goo.gl/maps/abcd'));

const mixed = D.postTextHtml({ text: 'See (https://example.test/path).' }, [], []);
ok('paren and period stay outside the link', /href="https:\/\/example\.test\/path"/.test(mixed) && />https:\/\/example\.test\/path<\/a>\)\./.test(mixed));

function telPost(text) { return D.postTextHtml({ text: text }, [], []); }
function hasTel(html, shown, digits) {
  const href = 'tel:' + digits;
  return html.indexOf('href="' + href + '"') >= 0 && html.indexOf('>' + shown + '</a>') >= 0 && /class="dsp-tel"/.test(html);
}

ok('hyphen phone is a tel link', hasTel(telPost('Call 306-555-0123'), '306-555-0123', '3065550123'));
ok('paren phone is a tel link', hasTel(telPost('Call (306) 555-0123'), '(306) 555-0123', '3065550123'));
ok('spaced phone is a tel link', hasTel(telPost('Call 306 555 0123'), '306 555 0123', '3065550123'));
ok('dotted phone is a tel link', hasTel(telPost('Call 306.555.0123'), '306.555.0123', '3065550123'));
ok('plus-one phone is a tel link', hasTel(telPost('Call +1 306-555-0123'), '+1 306-555-0123', '3065550123'));
ok('bare 10-digit phone is a tel link', hasTel(telPost('Call 3065550123'), '3065550123', '3065550123'));
ok('bare 11-digit phone is a tel link', hasTel(telPost('Call 13065550123'), '13065550123', '3065550123'));
ok('line 3 phone on a post is a tel link', hasTel(telPost('Pat\n18 River\n306-555-0123\n2 co'), '306-555-0123', '3065550123'));
ok('tel href stays digits only', D.safeTelHref('306-555-0123') === 'tel:3065550123' && D.safeTelHref('javascript:alert(1)') === '');
ok('unsafe tel html stays plain', D.telLinkHtml('306-555-0123', 'javascript:alert(1)').indexOf('<a ') < 0);
ok('phone html is escaped', D.telLinkHtml('306-555-0123<script>', 'tel:3065550123').indexOf('<script>') < 0);

ok('url digits are not a phone link', telPost('See https://example.test/order/3065550123').indexOf('tel:') < 0);
ok('geo coordinates are not a phone link', telPost('geo:52.1300,-106.6700').indexOf('tel:') < 0);
ok('bare coordinates are not a phone link', telPost('52.1300,-106.6700').indexOf('tel:') < 0);
ok('iso date is not a phone link', telPost('hold until 2026-12-25').indexOf('tel:') < 0);
ok('slash date is not a phone link', telPost('12/25/2026 Sam').indexOf('tel:') < 0);
ok('time is not a phone link', telPost('by 3:30pm').indexOf('tel:') < 0 && telPost('after 5:30').indexOf('tel:') < 0);
ok('dollar amount is not a phone link', telPost('$60 cash').indexOf('tel:') < 0 && telPost('Paid $1,460.00').indexOf('tel:') < 0);
ok('quantity is not a phone link', telPost('2 co\n1.5 boxes').indexOf('tel:') < 0);
ok('street address is not a phone link', telPost('101 Centennial Dr').indexOf('tel:') < 0 && telPost('2410 22nd St W').indexOf('tel:') < 0);
ok('phone finder skips a maps url', D.findActivePhones('https://maps.apple.com/?ll=52.13,-106.67').length === 0);

const phoneAndStreet = D.postTextHtml({ text: 'Pat\n101 Centennial Dr\n306-555-0123\n2 co' }, [
  C.coerceCustomer({ id: 'c-pat', name: 'Pat', phones: [], addresses: [{ label: 'Home', text: '101 Centennial Dr', lat: 52.14, lng: -106.66 }] }),
], []);
ok('street maps parsing still works beside a phone line', /dsp-addr-link/.test(phoneAndStreet) && /destination=52\.14,-106\.66/.test(phoneAndStreet));
ok('phone line beside a street is a tel link', hasTel(phoneAndStreet, '306-555-0123', '3065550123'));
ok('phone line is still not a maps address', !/dsp-addr-link[^>]*>306-555-0123/.test(phoneAndStreet));

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
