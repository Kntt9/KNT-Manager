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

test('username is trimmed and only leading whitespace is removed from password', () => {
  const h = harness();
  assert.deepEqual({...h.creds('  PlayerOne  ', ' pa ss ')}, {username: 'PlayerOne', password: 'pa ss '});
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

test('password validation blocks empty launches and browser mode ignores hidden input', async () => {
  const fields = {}, calls = [], statuses = [];
  let focused;
  const get = id => fields[id] ??= {
    value:'', style:{}, classList:{contains:()=>true}, focus(){focused=id;}
  };
  const h = vm.createContext({
    document:{getElementById:get,querySelector:()=>null,querySelectorAll:()=>[]},
    api:{openLogin:async data=>{ calls.push(data); throw new Error(); }},
    setStatus:(_,type,msg)=>statuses.push([type,msg]), t:k=>k,esc:v=>v
  });
  vm.runInContext(source.slice(source.indexOf('let loginAttempt ='),source.indexOf('async function finishLogin(')),h);
  get('login-user-input').value='Example';
  await h.startBrowserLogin();
  assert.equal(focused,'login-pass-input');
  assert.equal(calls.length,0);
  const pass=get('login-pass-input');
  pass.value='x'.repeat(3);
  h.loginTab('browser');
  await h.startBrowserLogin();
  assert.deepEqual(calls,[null]);
  assert.equal(pass.value,'');
  assert.match(statuses.at(-1)[1],/login.openFailed/);
  h.loginTab('password');
  pass.value=' \u00a0'+'x'.repeat(3);
  await Promise.all([h.startBrowserLogin(),h.startBrowserLogin()]);
  assert.equal(calls.length,2);
  assert.equal(calls[1].username,'Example');
  assert.equal(calls[1].password.length,3);
  assert.equal(pass.value,'');
});

// Execute the very same template as the native window, with synthetic fields.
const rust = readFileSync(new URL('../src-tauri/src/login.rs',import.meta.url),'utf8');
const parts = Array.from(rust.matchAll(/const PREFILL_\w+: &str = r#"([\s\S]*?)"#;/g),m=>m[1]);
const script = parts[0]+JSON.stringify('Example')+parts[1]+JSON.stringify('x'.repeat(3))+parts[2];
function page(origin='https://www.roblox.com',pathname='/pt-BR/login') {
  let tick;
  const inputs = [], handlers = {};
  const window = {
    addEventListener:(name,fn)=>handlers[name]=fn,
    removeEventListener:name=>delete handlers[name]
  };
  window.top=window;
  class Input {
    constructor(type,shown=true){ this.type=type; this.shown=shown; this.isConnected=true; this.events=[]; }
    get value(){return this.data || '';}
    set value(v){this.data=v;}
    getClientRects(){return this.shown?[{}]:[];}
    matches(){return false;}
    dispatchEvent(e){this.events.push(e.type);}
  }
  const h = vm.createContext({
    document:{...window,querySelectorAll:()=>inputs},window,location:{origin,pathname},
    Event,HTMLInputElement:Input,getComputedStyle:()=>({visibility:'visible'}),
    setInterval(fn){tick=fn;return 1;},clearInterval(){tick=null;}
  });
  vm.runInContext(script,h);
  return {inputs,handlers,Input,step:()=>tick?.(),active:()=>!!tick};
}

test('login waits for visible fields, survives a remount and stops after stabilization',()=>{
  const p=page();
  const hidden=new p.Input('password',false);
  p.inputs.push(hidden,new p.Input('text'),new p.Input('password'));
  p.step();
  assert.equal(hidden.value,'');
  assert.equal(p.inputs[1].value,'Example');
  assert.equal(p.inputs[2].value.length,3);
  p.inputs.splice(1,2,new p.Input('email'),new p.Input('password'));
  for(let i=0;i<9;i++) p.step();
  assert.equal(p.inputs[1].value,'Example');
  assert.deepEqual(p.inputs[2].events,['input','change']);
  assert.equal(p.active(),false);
});

test('prefill corrects a leading space added by the page without replacing different text',()=>{
  const p=page();
  const user=new p.Input('text'), pass=new p.Input('password');
  p.inputs.push(user,pass);
  p.step();
  const expected=pass.value;
  pass.value=' '+expected;
  p.step();
  assert.equal(pass.value,expected);
  pass.value=' '+expected+' ';
  p.step();
  assert.equal(pass.value,' '+expected+' ');
});

test('login leaves user edits alone and ignores other origins and routes',()=>{
  for(const p of [page('https://example.org'),page(undefined,'/signup'),page('http://www.roblox.com')]){
    assert.equal(p.active(),false);
  }
  const p=page();
  const user=new p.Input('text');
  p.inputs.push(user,new p.Input('password'));
  p.step();
  user.value='';
  p.handlers.input({isTrusted:true,target:user});
  p.step();
  assert.equal(user.value,'');
  assert.equal(p.active(),false);
  const typed=page();
  const existing=new typed.Input('text');
  existing.value='Different';
  typed.inputs.push(existing,new typed.Input('password'));
  typed.step();
  assert.equal(typed.inputs[1].value,'');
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
  for (const key of ['login.invalidFields', 'login.openFailed', 'login.subtitle', 'login.tabPassword', 'login.passwordSub', 'login.browserSub', 'login.userPh', 'login.passPh', 'login.signIn', 'login.prefilledWaitingHtml']) {
    assert.ok(pt[key], `pt ${key}`);
    assert.ok(en[key], `en ${key}`);
  }
});
