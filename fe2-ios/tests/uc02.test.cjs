const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const Module = require('node:module');
const originalLoad = Module._load;
Module._load = function(id, parent, main) {
  if (id === 'react-native') return { View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView', ActivityIndicator: 'ActivityIndicator', StyleSheet: { create: x => x }, AppState: { addEventListener: () => ({ remove() {} }) } };
  if (id === 'react-native-safe-area-context') return { SafeAreaView: 'SafeAreaView' };
  return originalLoad.call(this, id, parent, main);
};
for (const ext of ['.ts', '.tsx']) require.extensions[ext] = (m, path) => m._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, path);
const React = require('react');
const { act, create } = require('react-test-renderer');
global.IS_REACT_ACT_ENVIRONMENT = true;
const { ProfileConsentScreen } = require('../03-vi-tai-khoan/screens/ProfileConsentScreen.tsx');
const { createMockProfileConsent, createProfileConsentApi, DEMO_POLICIES, mayBorrow, mayPrint, canAcceptPolicy, parseProfile, ConsentError, errorCode } = require('../03-vi-tai-khoan/services/profileConsent.ts');
const { avatarInitials } = require('../03-vi-tai-khoan/utils/avatar.ts');
const wait = () => new Promise(r => setTimeout(r, 180));
async function mount(mock, extras = {}) {
  let renderer;
  await act(async () => { renderer = create(React.createElement(ProfileConsentScreen, { service: mock.service, mode: 'mock', getPolicy: v => DEMO_POLICIES[v], ...extras })); });
  await act(wait);
  return renderer;
}
const button = (r, title) => r.root.findAllByType('Pressable').find(x => x.findAllByType('Text').some(t => t.props.children === title));
async function press(r, title) { await act(async () => { button(r, title).props.onPress(); await new Promise(r => setTimeout(r, 350)); }); }
async function check(r) { await act(async () => r.root.findAllByType('Pressable').find(x => x.props.accessibilityRole === 'checkbox').props.onPress()); }
async function close(r) { await act(async () => r.unmount()); }

test('FR1/FR3: defer keeps profile visible and permissions restricted; never POST', async () => {
  const m = createMockProfileConsent(); let posts = 0;
  m.service.acceptConsent = async () => { posts++; };
  const r = await mount(m);
  assert.equal(button(r, 'Tôi đồng ý').props.disabled, true);
  await press(r, 'Để sau');
  assert.ok(JSON.stringify(r.toJSON()).includes('Mã bạn đọc:'));
  assert.equal(mayBorrow(m.getProfileSnapshot()), false);
  assert.equal(mayPrint(m.getProfileSnapshot()), false);
  assert.equal(posts, 0); await close(r);
});
test('FR2: accept re-fetches permissions and suppresses rapid duplicate taps', async () => {
  const m = createMockProfileConsent(); let posts = 0; const accept = m.service.acceptConsent;
  m.service.acceptConsent = async v => { posts++; return accept(v); };
  const r = await mount(m); await check(r);
  const handler = button(r, 'Tôi đồng ý').props.onPress;
  await act(async () => { const first = handler(); const second = handler(); await Promise.all([first, second]); await new Promise(r => setTimeout(r, 350)); });
  assert.equal(posts, 1); assert.equal(mayBorrow(m.getProfileSnapshot()), true);
  assert.equal(mayPrint(m.getProfileSnapshot()), true); await close(r);
});
test('FR2/FR3: policy changes during acceptance require fresh confirmation', async () => {
  const m = createMockProfileConsent(); const r = await mount(m); await check(r);
  m.setVersion('DEMO-2'); await press(r, 'Tôi đồng ý');
  assert.equal(button(r, 'Tôi đồng ý').props.disabled, true);
  assert.ok(JSON.stringify(r.toJSON()).includes('DEMO-2'));
  assert.equal(mayBorrow(m.getProfileSnapshot()), false); await close(r);
});
test('overdue restricts borrowing after consent, printing stays available', async () => {
  const m = createMockProfileConsent(); m.setOverdue(true); await m.service.acceptConsent('DEMO-1');
  const p = await m.service.getProfile(); assert.equal(mayBorrow(p), false); assert.equal(mayPrint(p), true);
  for (const status of ['LOCKED', 'INACTIVE']) { const q = { ...p, user: { ...p.user, status } }; assert.equal(mayPrint(q), false); assert.equal(mayBorrow(q), false); }
});
test('network failure on GET offers retry; POST failure stays restricted', async () => {
  const m = createMockProfileConsent(); m.failNext(); const r = await mount(m);
  assert.ok(button(r, 'Tải lại hồ sơ')); await press(r, 'Tải lại hồ sơ'); await check(r);
  m.failNext(); await press(r, 'Tôi đồng ý');
  assert.equal(mayBorrow(m.getProfileSnapshot()), false); assert.equal(button(r, 'Tôi đồng ý').props.disabled, true); await close(r);
});
test('session expiry on POST clears published profile and invokes callback', async () => {
  const m = createMockProfileConsent(); let last; let expired = 0;
  const r = await mount(m, { onProfileChange: p => { last = p; }, onSessionExpired: () => { expired++; } });
  await check(r); m.setSessionExpired(true); await press(r, 'Tôi đồng ý');
  assert.equal(last, null); assert.equal(expired, 1); assert.ok(button(r, 'Tải lại hồ sơ')); await close(r);
});
test('POST success followed by failed GET never publishes unlocked permissions', async () => {
  const m = createMockProfileConsent(); const accept = m.service.acceptConsent; let last;
  m.service.acceptConsent = async v => { const result = await accept(v); m.failNext(); return result; };
  const r = await mount(m, { onProfileChange: p => { last = p; } }); await check(r); await press(r, 'Tôi đồng ý');
  assert.equal(last, null); assert.ok(button(r, 'Tải lại hồ sơ')); await close(r);
});
test('contract: GET /me and POST /me/consents with exact version; malformed data rejected', async () => {
  const m = createMockProfileConsent(); const calls = [];
  const api = createProfileConsentApi(async (path, init) => { calls.push([path, init]); return path === '/me' ? { ...m.getProfileSnapshot(), cards: [], campus_ids: [] } : { accepted: true, consent_version: init.body.consent_version }; });
  await api.getProfile(); await api.acceptConsent('DEMO-1');
  assert.deepEqual(calls, [['/me', { method: 'GET' }], ['/me/consents', { method: 'POST', body: { consent_version: 'DEMO-1' } }]]);
  assert.throws(() => parseProfile({}));
  await assert.rejects(createProfileConsentApi(async () => ({ accepted: true, consent_version: 'OLD' })).acceptConsent('DEMO-1'));
  assert.equal(canAcceptPolicy(m.getProfileSnapshot(), DEMO_POLICIES['DEMO-1'], 'api'), false);
  assert.equal(errorCode({ response: { status: 401 } }), '401');
  assert.equal(errorCode(new ConsentError('TOKEN_EXPIRED', 'expired')), 'TOKEN_EXPIRED');
});
test('mock duplicate acceptance preserves timestamp; avatar ignores demo suffix and blanks', async () => {
  const m = createMockProfileConsent(); await m.service.acceptConsent('DEMO-1'); const at = m.getRecordedAt();
  await m.service.acceptConsent('DEMO-1'); assert.equal(m.getRecordedAt(), at);
  assert.equal(avatarInitials('Nguyễn Minh An (mẫu)'), 'MA'); assert.equal(avatarInitials('  '), '?');
  assert.equal(avatarInitials('Ánh'.normalize('NFD')), 'Á'); assert.equal(avatarInitials('  Lê   An  '), 'LA');
});
