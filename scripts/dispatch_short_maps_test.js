/* Logic checks for short Maps link detection and coordinate extraction. Run: node scripts/dispatch_short_maps_test.js */
const M = require('../dispatch-map.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

ok('maps.app.goo.gl share link is short', M.isShortMapsLink('https://maps.app.goo.gl/abcd1234'));
ok('goo.gl/maps share link is short', M.isShortMapsLink('https://goo.gl/maps/abcd1234'));
ok('apple maps share without coordinates is short', M.isShortMapsLink('https://maps.apple.com/?address=123%20River%20Ave,%20Sample%20Town'));
ok('apple maps ll pin is not short', !M.isShortMapsLink('https://maps.apple.com/?ll=50.123456,-104.654321'));
ok('google maps @ pin is not short', !M.isShortMapsLink('https://www.google.com/maps/@50.123456,-104.654321,17z'));
ok('plain street text is not a short maps link', !M.isShortMapsLink('123 River Ave, Sample Town'));
ok('bare lat lng is not a short maps link', !M.isShortMapsLink('50.123456, -104.654321'));
eq('extract short url from pasted sentence', M.extractShortMapsUrl('Drop https://maps.app.goo.gl/abcd1234 please'), 'https://maps.app.goo.gl/abcd1234');
eq('extract goo.gl maps url', M.extractShortMapsUrl('https://goo.gl/maps/xyz987'), 'https://goo.gl/maps/xyz987');
ok('full google url with coordinates needs no resolve', !M.mapsLinkNeedsResolve('https://www.google.com/maps/@50.123456,-104.654321,17z'));
ok('short share link needs resolve', M.mapsLinkNeedsResolve('https://maps.app.goo.gl/abcd1234'));
ok('google place url without coordinates needs resolve', M.mapsLinkNeedsResolve('https://www.google.com/maps/place/Sample+Town'));

eq('extract @ coordinates', M.extractMapsCoords('https://www.google.com/maps/@50.123456,-104.654321,17z').lat, 50.123456);
eq('extract q coordinates', M.extractMapsCoords('https://maps.google.com/?q=50.123456,-104.654321').lng, -104.654321);
eq('extract apple ll coordinates', M.extractMapsCoords('https://maps.apple.com/?ll=50.123456,-104.654321').lat, 50.123456);
eq('extract destination coordinates', M.extractMapsCoords('https://www.google.com/maps/dir/?api=1&destination=50.123456,-104.654321').lng, -104.654321);
eq('extract !3d !4d coordinates', M.extractMapsCoords('https://www.google.com/maps/place/Sample/@50.1,-104.6,17z/data=!3d50.123456!4d-104.654321').lat, 50.123456);
eq('extract geo coordinates', M.extractMapsCoords('geo:50.123456,-104.654321').lng, -104.654321);
eq('extract encoded comma coordinates', M.extractMapsCoords('https://maps.google.com/?q=50.123456%2C-104.654321').lat, 50.123456);
ok('short share link has no coordinates yet', M.extractMapsCoords('https://maps.app.goo.gl/abcd1234') == null);

eq('parsePin still reads bare lat lng', M.parsePin('50.123456, -104.654321').lat, 50.123456);
eq('parsePin reads !3d !4d', M.parsePin('https://www.google.com/maps/place/River/data=!3d50.123456!4d-104.654321').lng, -104.654321);
eq('place name from google maps path', M.placeNameFromMapsUrl('https://www.google.com/maps/place/123+River+Ave,+Sample+Town/@50.123456,-104.654321,17z'), '123 River Ave, Sample Town');

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all short maps link checks passed');
