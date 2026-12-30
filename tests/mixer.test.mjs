import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const js = readFileSync(new URL('../src/renderer.js', import.meta.url), 'utf8');
function section(start, end) {
  const i = js.indexOf(start), j = js.indexOf(end, i);
  assert(i >= 0 && j > i);
  return js.slice(i, j);
}

function mixer(api) {
  const fields = {}, messages = [];
  const ctx = vm.createContext({
    api, settings: {}, clearTimeout, updateSliderFill() {}, mixRefreshRunning() {},
    t: key => key, toast: (key, status) => messages.push([key, status]),
    document: {getElementById(id) {
      return fields[id] ??= {
        validity: {valid: true}, reportValidity() { return this.validity.valid; },
        get valueAsNumber() { return Number(this.value); }
      };
    }}
  });
  vm.runInContext(section('let _fflagWriteLock', '// ── Rendering engine') +
    section('const FF_GFX', 'function clampInt') +
    section('function clampInt', '\n}') + '\n}\n' +
    section('async function mixApply()', 'async function mixTrimMemory'), ctx);
  return {ctx, fields, messages};
}

test('FPS preserves exact integers, validates input and recognizes the desktop unlimited value', async () => {
  const writes = [];
  const {ctx, fields} = mixer({
    readFFlags: () => ({}), readFpsCap: () => 9999,
    writeFpsCap: cap => { writes.push(cap); return {ok:true}; }
  });
  await ctx.mixInit();
  const field = fields['mix-fps-val'];
  assert(field.disabled && fields['mix-fps'].disabled);
  await ctx.mixToggle('fps', false);
  field.value = '144';
  ctx.mixType('fps');
  assert.equal(fields['mix-fps'].value, 144);
  await ctx.mixCommit('fps');
  field.validity.valid = false;
  await ctx.mixCommit('fps');
  assert.deepEqual(writes, [60,144]);
});

test('graphics updates merge, avoid writing after a failed read, and recover', async () => {
  let stored = {other:1};
  const {ctx} = mixer({
    readFFlags: () => ({...stored}),
    writeFFlags: async flags => { await Promise.resolve(); stored = flags; return true; }
  });
  await Promise.all(['quality','engine','texture'].map(key =>
    ctx.updateGraphicsFlags(flags => { flags[key] = 1; })));
  assert.deepEqual(stored, {other:1, quality:1, engine:1, texture:1});
  ctx.api.readFFlags = () => null;
  assert.equal(await ctx.updateGraphicsFlags(() => assert.fail()), false);
  ctx.api.readFFlags = () => ({...stored});
  assert.equal(await ctx.updateGraphicsFlags(flags => { delete flags.engine; }), true);
  assert.deepEqual(stored, {other:1, quality:1, texture:1});
});

test('Apply reports each failure and unlocks its button', async () => {
  const {ctx, fields, messages} = mixer({
    readFFlags: () => ({}), readFpsCap: () => 144, writeFFlags: () => false,
    writeFpsCap: () => ({ok:false}), saveSettings: () => true,
    setRobloxVolume: async () => { throw Error(); }
  });
  await ctx.mixInit();
  fields['mix-gfx-val'].disabled = false;
  await ctx.mixApply();
  assert.deepEqual(messages.map(([key]) => key).sort(), ['mixer.fpsError','mixer.graphicsError','mixer.volumeFail']);
  assert.equal(fields['mix-relaunch-btn'].disabled, false);
});

test('account cards show category labels in a single grid, reordering preserves categories', () => {
  assert.match(section('function render()', '// ── Multi-select'), /list\.map\(cardHtml\)/);
  assert.match(section('function cardHtml', 'function render()'), /_catTagHtml\(a\)/);
  assert.doesNotMatch(js, /toggleFolder|folderHtml|_dragFromCat/);
});
