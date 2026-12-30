import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const renderer = readFileSync('src/renderer.js', 'utf8');
const names = vm.runInNewContext(renderer.slice(renderer.indexOf('const MAN_ADJ'), renderer.indexOf('function manSuggestions')) + '\nnameBatch', { crypto });
const defaults = { style:'mix', language:'mix', prefix:'', suffix:'', min:6, max:16, digits:true, underscore:false };

test('suggestions respect length, affixes, symbols and existing names', () => {
  const options = { ...defaults, style:'invent', prefix:'K', suffix:'Z', min:12, max:12, underscore:true };
  const batch = names(options, []);
  assert.equal(batch.length, 6);
  for (const name of batch) {
    assert.equal(name.length, 12);
    assert.match(name, /^K(?=.*\d)[a-z0-9]+_[a-z0-9]+Z$/i);
  }
  assert.equal(names({...options, max:7}, []).length, 0);
  assert.equal(names({...options, prefix:'<'}, []).length, 0);
  assert.equal(names({...options, style:'short'}, []).length, 0);
  const existing = new Set();
  for (let i = 0; i < 400; i++) {
    const list = names(defaults, [...existing]);
    for (const name of list) {
      assert.equal(existing.has(name.toLowerCase()), false);
      existing.add(name.toLowerCase());
    }
  }
  assert.equal(existing.size, 2400);
});

test('short and two-word styles can omit digits', () => {
  for (const style of ['short','pair']) {
    for (const language of ['pt','en']) {
      const batch = names({...defaults, style, language, digits:false}, []);
      assert.equal(batch.length, 6);
      for (const name of batch) {
        assert.match(name, /^[a-z]+$/i);
        if (style === 'short') assert.ok(name.length <= 8);
      }
    }
  }
});

const template = readFileSync('src-tauri/src/signup.rs','utf8').split('AUTOFILL_TEMPLATE: &str = r#"')[1].split('"#;')[0];
for (const stepped of [false, true]) {
  test('signup fills ' + (stepped ? 'two steps once' : 'the original form'), () => {
    const values = {MONTH_INDEX:10, MONTH:'Oct', MONTH_FULL:'October', DAY:9, DAY_PADDED:'09', DAY_INDEX:9, YEAR:2006};
    const script = template.replace(/@@(\w+)@@/g, (_, key) => values[key] ?? key);
    class Field {
      value = '';
      getClientRects() { return [1]; }
      dispatchEvent() {}
      closest() { return null; }
      getAttribute() { return null; }
    }
    const user = new Field();
    const password = new Field();
    const controls = ['Year','Month','Day'].map((name,i) => Object.assign(new Field(), {
      name, id: stepped ? name : name+'Dropdown', tagName:'SELECT',
      options:[{text:['2006','Outubro','09'][i], index:1}],
      setIndex(index) { this.options[0].selected = index === 1; }
    }));
    for (const el of controls) Object.defineProperty(el,'selectedIndex',{set:el.setIndex});
    let clicks = 0;
    const next = Object.assign(new Field(), {textContent:'Continuar',click(){clicks++;}});
    let tick;
    const document = {
      querySelector: () => null,
      querySelectorAll(selector) {
        if (selector.startsWith('select')) return controls;
        if (selector.startsWith('#signup')) return clicks ? [] : [user];
        if (selector === 'button') return [next];
        return !stepped || clicks ? [password] : [];
      }
    };
    vm.runInNewContext(script, {document, window:{}, location:{origin:'https://www.roblox.com',pathname:'/pt/CreateAccount'},
      HTMLInputElement:Field, Event, setInterval(fn){tick=fn;},clearInterval(){tick=null;}});
    for (let i=0; i<12 && tick; i++) tick();
    assert.equal(tick,null);
    assert.equal(clicks,Number(stepped));
    assert.equal(user.value,'USER');
    assert.equal(password.value,'PASS');
    assert.ok(controls.every(el => el.options[0].selected));
  });
}
