import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/renderer.js', import.meta.url), 'utf8');
function section(start, end) {
  return source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
}

function controls(saveSettings) {
  const ram = { value: '200', max: 16384 };
  const priority = { checked: false };
  const context = vm.createContext({
    settings: { ramLimitMb: 1024 },
    document: { getElementById: id => id === 'set-ramlimit' ? ram : priority },
    api: { saveSettings }, t: key => key, toast() {}, logEntry() {},
  });
  vm.runInContext(section('function perfPaintRamLimit()', '// ── Bandwidth') +
    section('async function toggleLowPriority()', 'function toggleLockChannel()'), context);
  return { context, ram, priority };
}

test('RAM and CPU priority revert when saving fails', async () => {
  const { context, ram, priority } = controls(async () => false);
  await context.ramLimitCommit();
  await context.toggleLowPriority();
  assert.equal(ram.value, 1024);
  assert.equal(context.settings.ramLimitMb, 1024);
  assert.equal(priority.checked, true);
  assert.equal(priority.disabled, false);
  assert.equal(ram.disabled, false);
});

test('RAM accepts a cap, clamps to its bounds and clears with an empty field', async () => {
  const saved = [];
  const { context, ram } = controls(async data => saved.push(data.ramLimitMb));
  for (const input of ['200', '2048', '25000', '']) {
    ram.value = input;
    await context.ramLimitCommit();
  }
  assert.deepEqual(saved, [512, 2048, 16384, 0]);
});

test('periodic trims identify themselves so manual trims remain available', async () => {
  const calls = [];
  const context = vm.createContext({ _mixRunning: 1, api: { trimRobloxMemory: value => calls.push(value) } });
  vm.runInContext(section('async function _autoTrimTick()', 'function startAutoTrimLoop()'), context);
  await context._autoTrimTick();
  assert.deepEqual(calls, [true]);
});
