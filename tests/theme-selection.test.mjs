import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/renderer.js', import.meta.url), 'utf8');
const code = source.slice(source.indexOf('function applyTheme('), source.indexOf('function currentTheme('));

function harness(unavailableStorage = false) {
  const selected = [], applied = [], events = [];
  const context = vm.createContext({
    localStorage: {setItem(key, value) {
      if (unavailableStorage) throw new Error('Storage unavailable');
      selected.push([key, value]); events.push('save');
    }},
    document: {body: {classList: {add() {}, remove() {}}}},
    setTimeout: fn => fn(),
    _reapplyActiveTheme: name => {applied.push(name); events.push('apply');},
    _syncUiPrefsToSettings() {}, renderThemePage() { assert.fail('Changing colors should preserve the gallery'); },
  });
  vm.runInContext(code, context);
  return {context, selected, applied, events};
}

test('selecting a theme applies that theme immediately and saves it before preference sync', () => {
  const h = harness();
  h.context.setTheme('light');
  assert.deepEqual(h.selected, [['ui-theme', 'light']]);
  assert.deepEqual(h.applied, ['light']);
  assert.deepEqual(h.events, ['save', 'apply']);
});

test('a theme remains usable for the current window if browser preference storage fails', () => {
  const h = harness(true);
  h.context.setTheme('graphite');
  assert.deepEqual(h.applied, ['graphite']);
});

test('background controls restore the image, fit and opacity and preserve a valid file on error', async () => {
  const nodes = {};
  function element(id) {
    return nodes[id] ??= {
      dataset: {},
      classList: {toggle(name, on) { this[name] = on; }},
      style: {setProperty(name, value) { this[name] = value; }},
    };
  }
  const prefs = new Map();
  const dataUrl = 'data:image/png;base64,AA==';
  const settings = {};
  const api = {
    backgroundPick: async () => ({ok: true, file: 'background.png', dataUrl}),
    backgroundRead: async () => ({ok: true, dataUrl: settings.backgroundImage ? dataUrl : ''}),
    backgroundClear: async () => ({ok: true}),
    saveSettings: async patch => Object.assign(settings, patch),
  };
  const context = vm.createContext({
    document: {body: element('body'), getElementById: element},
    api, settings, t: key => key, toast() {},
    Image: class { async decode() { if (this.src !== dataUrl) throw Error(); } },
    _lsSet: (key, value) => prefs.set(key, value),
    _lsGet: key => prefs.get(key),
  });
  vm.runInContext(source.slice(source.indexOf('function paintAppBackground('), source.indexOf('// ── High contrast')), context);
  await context.updateAppBackground('pick');
  assert.equal(settings.backgroundImage, 'background.png');
  context.setAppBgFit('contain');
  context.setAppBgOpacity(72);
  context.paintAppBackground('');
  await context.updateAppBackground('restore');
  assert.equal(nodes['app-bg-photo'].style.backgroundImage, 'url("' + dataUrl + '")');
  assert.equal(nodes['app-bg'].classList['fit-contain'], true);
  assert.equal(nodes['app-bg'].style['--app-bg-opacity'], '0.72');
  api.backgroundPick = async () => ({ok: true, file: 'background-next.gif', dataUrl: 'bad'});
  await context.updateAppBackground('pick');
  assert.equal(settings.backgroundImage, 'background.png');
  assert.equal(nodes['btn-bg-pick'].disabled, false);
  await context.updateAppBackground('clear');
  assert.equal(settings.backgroundImage, '');
  assert.equal(nodes.body.classList['has-app-bg'], false);
});

test('custom banner ink keeps at least 4.5:1 contrast even around mid-gray', () => {
  const helpers = source.slice(source.indexOf('function _srgbToLinear'), source.indexOf('function _reapplyActiveTheme'));
  const context = vm.createContext({});
  vm.runInContext(helpers, context);
  for (const bg of ['#000000','#757575','#767676','#777777','#abcdef','#ffffff','#b321df']) {
    const vars = context.generateThemeVars(bg, bg, bg, true);
    const luminance = color => context._luminance(...context._hexToRgb(color));
    assert.ok(context._contrastRatio(luminance(bg), luminance(vars['--header-ink'])) >= 4.5);
  }
});
