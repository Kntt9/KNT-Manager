import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/renderer.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');

const credsCode = source.slice(
  source.indexOf('function normalizeLoginCreds('),
  source.indexOf('async function startBrowserLogin(')
);
function harness() {
  const context = vm.createContext({});
  vm.runInContext(credsCode + '\nglobalThis.creds=normalizeLoginCreds', context);
  return context;
}

test('credentials are only sent when both fields are usable', () => {
  const h = harness();
  assert.equal(h.creds('', ''), null);
  assert.equal(h.creds('   ', 'secret'), null);
  assert.equal(h.creds('Player', ''), null);
  assert.equal(h.creds('Player', '   '), null, 'a blank password is still blank');
});

test('username is trimmed, password is passed through untouched', () => {
  const h = harness();
  assert.deepEqual({...h.creds('  PlayerOne  ', ' pa ss ')}, {username: 'PlayerOne', password: ' pa ss '});
  assert.deepEqual({...h.creds('PlayerOne', 'x'.repeat(256))}, {username: 'PlayerOne', password: 'x'.repeat(256)});
  assert.equal(h.creds('PlayerOne', 'x'.repeat(257)), null);
  assert.equal(h.creds('u'.repeat(129), 'pass'), null);
});

test('the login dialog never logs the password and drops it before waiting', () => {
  const launch = source.slice(
    source.indexOf('async function startBrowserLogin('),
    source.indexOf('function cancelLogin(')
  );
  assert.match(launch, /api\.openLogin\(creds\)/, 'the typed credentials reach the backend');
  assert.doesNotMatch(launch, /console\.|logEntry\(|toast\(/, 'no credential may reach a log or toast');
  const wiped = launch.indexOf("passEl.value = ''");
  const waited = launch.indexOf('await pending');
  assert.ok(wiped > 0, 'the password field is cleared');
  assert.ok(waited > wiped, 'the password is gone before the up-to-5-minute wait');
});

test('the add-account dialog supports Roblox login without session import', () => {
  assert.ok(!html.includes('data-login-tab="cookie"'));
  for (const tab of ['browser', 'password']) {
    assert.ok(html.includes(`data-login-tab="${tab}"`), `tab ${tab}`);
    assert.ok(html.includes(`id="login-panel-${tab}"`), `panel ${tab}`);
  }
  assert.ok(html.includes('id="login-panel-waiting"'), 'waiting panel');
  assert.ok(!html.includes('login-panel-choose'), 'the old step chooser is gone');
  assert.ok(html.includes('id="login-user-input"') && html.includes('id="login-pass-input"'));
  assert.ok(html.includes("onclick=\"startBrowserLogin()\""), 'password tab launches the prefilled window');
});

test('every login string exists in both languages', () => {
  const load = rel => {
    const context = vm.createContext({window: {}});
    vm.runInContext(readFileSync(new URL(rel, import.meta.url), 'utf8'), context);
    const i18n = context.window.I18N;
    return i18n[Object.keys(i18n)[0]];
  };
  const pt = load('../src/i18n/pt.js');
  const en = load('../src/i18n/en.js');
  assert.deepEqual(Object.keys(pt).filter(k => !(k in en)), []);
  assert.deepEqual(Object.keys(en).filter(k => !(k in pt)), []);
  for (const key of ['login.subtitle', 'login.tabPassword', 'login.passwordSub', 'login.browserSub', 'login.userPh', 'login.passPh', 'login.signIn', 'login.prefilledWaitingHtml']) {
    assert.ok(pt[key], `pt ${key}`);
    assert.ok(en[key], `en ${key}`);
  }
});
