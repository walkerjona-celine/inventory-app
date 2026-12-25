/* SMS URI formatting, default quick texts, and Call / Text sheet HTML. Run: node scripts/dispatch_sms_templates_test.js */
const C = require('../dispatch-contacts.js');
const M = require('../dispatch-map.js');
const D = require('../dispatch-directory.js');
const S = require('../dispatch-sync.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const mem = {};
global.localStorage = {
  getItem(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
  setItem(k, v) { mem[k] = String(v); },
  removeItem(k) { delete mem[k]; },
};

eq('sms templates key', M.smsTemplatesKey(), 'dsp:sms_templates');
ok('sms templates key is not a post', !C.isPostKey(M.smsTemplatesKey()));
eq('seven default presets', M.defaultSmsTemplates().length, 7);
eq('default 1', M.defaultSmsTemplates()[0], "I'm on my way!");
eq('default 2', M.defaultSmsTemplates()[1], 'In 5 minutes');
eq('default 3', M.defaultSmsTemplates()[2], '10 minutes');
eq('default 4', M.defaultSmsTemplates()[3], '15 minutes');
eq('default 5', M.defaultSmsTemplates()[4], 'Just pulled up / outside now');
eq('default 6', M.defaultSmsTemplates()[5], "I'm at the meet spot");
eq('default 7', M.defaultSmsTemplates()[6], 'White Pick Up');

eq('blank text stays sms without a body', M.smsHref('306-555-0100'), 'sms:3065550100');
eq('ios preset uses ampersand body', M.smsHref('3065550100', "I'm on my way!", 'iPhone'), "sms:3065550100&body=I'm%20on%20my%20way!");
eq('ipad preset uses ampersand body', M.smsHref('3065550100', 'In 5 minutes', 'iPad'), 'sms:3065550100&body=In%205%20minutes');
eq('android preset uses question body', M.smsHref('3065550100', "I'm on my way!", 'Android'), "sms:3065550100?body=I'm%20on%20my%20way!");
eq('desktop preset uses question body', M.smsHref('3065550100', '10 minutes', 'Linux'), 'sms:3065550100?body=10%20minutes');
ok('preset body is uri encoded', /body=Just%20pulled%20up%20%2F%20outside%20now/.test(M.smsHref('3065550100', 'Just pulled up / outside now', 'Android')));
eq('formatted phone display', M.formatPhoneDisplay('3065550100'), '306-555-0100');
eq('call href stays digits', M.telHref('306-555-0100'), 'tel:3065550100');

eq('unset templates fall back to defaults', M.coerceSmsTemplates(null).join('|'), M.defaultSmsTemplates().join('|'));
eq('invalid templates fall back to defaults', M.coerceSmsTemplates({ text: 'nope' }).join('|'), M.defaultSmsTemplates().join('|'));
eq('saved empty list can stay empty', M.coerceSmsTemplates([], { allowEmpty: true }).length, 0);
eq('blank rows are dropped', M.coerceSmsTemplates(['  ', "I'm on my way!", "I'm on my way!"]).join('|'), "I'm on my way!");

ok('cache starts empty', S.readSmsTemplatesCache() == null);
S.writeSmsTemplatesCache(['On the curb']);
eq('cache stores edited templates', S.readSmsTemplatesCache().join('|'), 'On the curb');

const sheet = D.callTextSheetHtml('555-010-1234', M.defaultSmsTemplates(), { ua: 'iPhone' });
ok('sheet shows formatted phone', /id="dsp-call-phone">555-010-1234</.test(sheet));
ok('sheet has Call', /id="dsp-call-go"[^>]*href="tel:5550101234"/.test(sheet) && />Call</.test(sheet));
ok('sheet has Custom text', /id="dsp-blank-text"[^>]*href="sms:5550101234"/.test(sheet) && />Custom text</.test(sheet));
ok('sheet lists all 7 default presets', M.defaultSmsTemplates().every(text => sheet.indexOf('>' + text.replace(/'/g, '&#39;') + '</a>') >= 0));
ok('ios sheet presets use ampersand body', /sms:5550101234&amp;body=I/.test(sheet) || /sms:5550101234&body=I/.test(sheet));
ok('sheet has Edit templates', /id="dsp-sms-edit"/.test(sheet) && />Edit templates</.test(sheet));
ok('sheet has a close button', /id="sheet-close"/.test(sheet));
ok('sheet has a Close fallback', /id="sheet-cancel"/.test(sheet) && />Close</.test(sheet));

const androidSheet = D.callTextSheetHtml('5550101234', M.defaultSmsTemplates(), { ua: 'Android' });
ok('android sheet presets use question body', /sms:5550101234\?body=/.test(androidSheet));

const editor = D.smsTemplatesEditorHtml(M.defaultSmsTemplates(), {});
ok('editor can add a preset', /id="dsp-sms-new"/.test(editor) && /id="dsp-sms-add"/.test(editor));
ok('editor can reset defaults', /id="dsp-sms-reset"/.test(editor));
ok('editor lists edit and delete', /data-sms-edit="0"/.test(editor) && /data-sms-del="0"/.test(editor));
const editing = D.smsTemplatesEditorHtml(['On the curb'], { editIndex: 0 });
ok('editor can edit an existing preset', /id="dsp-sms-edit-input"/.test(editing) && /value="On the curb"/.test(editing));
ok('editor has a close button', /id="sheet-close"/.test(editor));

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
