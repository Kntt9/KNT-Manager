import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/renderer.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const bridge = readFileSync(new URL('../src/tauri-bridge.js', import.meta.url), 'utf8');
const webBridge = readFileSync(new URL('../web/bridge.js', import.meta.url), 'utf8');

function loadI18n(name) {
  const file = readFileSync(new URL(`../src/i18n/${name}.js`, import.meta.url), 'utf8');
  const context = vm.createContext({window: {}});
  vm.runInContext(file, context);
  const langs = context.window.I18N;
  return langs[Object.keys(langs)[0]];
}

const clampCode = source.slice(
  source.indexOf('function _layoutClamp('),
  source.indexOf('function layoutCfgLoad(')
);
function clamp(n, lo, hi, fb) {
  const context = vm.createContext({});
  vm.runInContext(clampCode + '\nglobalThis.clamp=_layoutClamp', context);
  return context.clamp(n, lo, hi, fb);
}

test('the toolbar has a layout button and the dialog has every option from the design', () => {
  assert.match(html, /id="layout-btn"[^>]*onclick="openAutoLayout\(\)"/);
  const modal = html.slice(html.indexOf('id="m-layout"'), html.indexOf('</body>'));
  assert.match(modal, /id="lay-w"[^>]*min="160"[^>]*max="1280"/);
  assert.match(modal, /id="lay-h"[^>]*min="90"[^>]*max="720"/);
  for (const v of ['tiny', 'small', 'medium', 'large', 'custom']) {
    assert.match(modal, new RegExp(`data-g="size" data-v="${v}"`), `size preset ${v}`);
  }
  for (const v of ['0', '1', '2', '3']) {
    assert.match(modal, new RegExp(`data-g="corner" data-v="${v}"`), `corner ${v}`);
  }
  for (const v of ['0', '4', '12']) {
    assert.match(modal, new RegExp(`data-g="gap" data-v="${v}"`), `gap ${v}`);
  }
  assert.match(modal, /id="lay-accts"/, 'an account checklist');
  assert.match(modal, /id="lay-fit"/, 'how many fit on this screen');
  assert.match(modal, /id="lay-undo"[^>]*layoutUndo\(\)/, 'undo is offered from the same dialog');
  assert.match(modal, /id="lay-go"[^>]*layoutApply\(\)/);
});

test('the preset sizes are the ones the dialog shows', () => {
  const sizes = source.match(/const LAYOUT_SIZES = \{([^}]*)\}/);
  assert.ok(sizes, 'the size table exists');
  assert.deepEqual(
    [...sizes[1].matchAll(/(\w+):\s*\[(\d+),\s*(\d+)\]/g)].map(m => [m[1], +m[2], +m[3]]),
    [['tiny', 320, 180], ['small', 480, 270], ['medium', 640, 360], ['large', 960, 540]]
  );
  const defaults = source.match(/let _layoutCfg = \{([^}]*)\}/);
  assert.match(defaults[1], /w:\s*320/);
  assert.match(defaults[1], /h:\s*180/);
});

test('custom sizes are held to the range the helper accepts', () => {
  assert.equal(clamp('480', 160, 1280, 320), 480);
  assert.equal(clamp(1, 160, 1280, 320), 160, 'clamped up');
  assert.equal(clamp(99999, 160, 1280, 320), 1280, 'clamped down');
  assert.equal(clamp('', 160, 1280, 320), 320, 'blank falls back');
  assert.equal(clamp('abc', 90, 720, 180), 180);
  assert.equal(clamp('-4', 0, 3, 0), 0);
});

test('laying out sends the size, corner and gap, and ticking everyone means all running', () => {
  const apply = source.slice(source.indexOf('async function layoutApply('), source.indexOf('async function layoutUndo('));
  assert.match(apply, /api\.layoutWindows\(true, opts\)/);
  assert.match(apply, /ids: all \? \[\] : ids/, 'unticking nobody covers accounts started later');
  assert.match(apply, /settings\.layoutConfig = /, 'the choice is remembered');
  assert.match(apply, /api\.saveSettings\(\{ layoutConfig/, 'and saved');
  assert.match(apply, /if \(!r\.count\)/, 'a layout that placed nothing is reported, not assumed');
  assert.match(apply, /closeModal\('m-layout'\)/);
});

test('the undo path asks the helper to put the windows back', () => {
  const undo = source.slice(source.indexOf('async function layoutUndo('), source.indexOf('function relayoutSoon('));
  assert.match(undo, /api\.layoutWindows\(false\)/);
  assert.match(undo, /_layoutOn = false/);
  assert.match(undo, /paintLayoutBtn\(\)/);
});

test('a client that opens while the layout is on takes a free cell by itself', () => {
  assert.match(source, /function relayoutSoon\(id\)/);
  const soon = source.slice(source.indexOf('function relayoutSoon('), source.indexOf('function layoutCheckEmpty('));
  assert.match(soon, /append\s*[:=]\s*true/, 'already placed windows stay where they are (fixed mode default)');
  assert.match(soon, /skip\.includes\(id\)/, 'windows the user left out stay out');
  assert.match(soon, /tries < 10/, 'looking again is bounded');
  // The launch paths call it, and no clients means the layout is off again.
  assert.ok(source.indexOf('relayoutSoon(id);', source.indexOf('function markLaunched(')) > 0, 'markLaunched lines a new window up');
  assert.match(source, /layoutCheckEmpty\(\);/);
});

test('both bridges expose the layout call; the demo is honest about simulating it', () => {
  assert.match(bridge, /layoutWindows: \(on, options\) => invoke\('roblox_layout', \{ on, options: options \|\| null \}\)/);
  const demo = webBridge.slice(webBridge.indexOf('layoutWindows:'), webBridge.indexOf('trimRobloxMemory:'));
  assert.match(demo, /simulated: true/);
  assert.match(demo, /options\.ids\.length/, 'it counts the ticked accounts');
});

test('the dialog is translated in both languages, with the same keys', () => {
  const pt = loadI18n('pt');
  const en = loadI18n('en');
  const keys = Object.keys(en).filter(k => k.startsWith('layoutModal.'));
  assert.ok(keys.length >= 30, `expected the full set, got ${keys.length}`);
  assert.deepEqual(
    Object.keys(pt).filter(k => k.startsWith('layoutModal.')).sort(),
    keys.sort(),
    'PT and EN carry the same dialog keys'
  );
  for (const k of keys) assert.ok(pt[k] && en[k], `${k} is not empty in one language`);
  assert.equal(en['layoutModal.apply'], 'Line up');
  assert.equal(pt['layoutModal.apply'], 'Organizar');
});

test('the toolbar button toggles the layout off when it is already on', () => {
  const open = source.slice(source.indexOf('function openAutoLayout('), source.indexOf('function layoutApply('));
  assert.match(open, /if \(_layoutOn\)/, 'checks the active state first');
  assert.match(open, /void layoutUndo\(\)/, 'turns the layout off instead of opening the dialog again');
  assert.match(open, /openModal\('m-layout'\)/, 'still opens the dialog when the layout is off');
});

test('when no clients are left the layout turns off and tells the helper to untile', () => {
  const empty = source.slice(source.indexOf('function layoutCheckEmpty('), source.indexOf('// Releasing/re-acquiring'));
  assert.match(empty, /_layoutOn = false/);
  assert.match(empty, /_layoutUsed = null/);
  assert.match(empty, /_layoutPending\.clear\(\)/);
  assert.match(empty, /paintLayoutBtn\(\)/);
  assert.match(empty, /api\.layoutWindows\(false\)/, 'helper must be told to untile too');
});

test('a maximized or fullscreen window is skipped by the keeper but keeps its cell (A2)', () => {
  const cs = readFileSync(new URL('../src-tauri/resources/RobloxNative.cs', import.meta.url), 'utf8');
  assert.match(cs, /IsZoomed/, 'detects a maximized window');
  assert.match(cs, /IsFullscreenLike/, 'detects a fullscreen/maximized window');
  const keep = cs.slice(cs.indexOf('static void Keep()'), cs.indexOf('internal static class HiddenWindows'));
  assert.match(keep, /IsFullscreenLike\(h\)\)\s*continue;/, 'keeper skips fullscreen/maximized but does not drop it');
  assert.doesNotMatch(keep, /IsFullscreenLike\(h\)\)\s*\{\s*_kept\.Remove\(h\);/, 'keeper must NOT remove a fullscreen window from _kept');
  assert.match(keep, /IsBeingDragged\(h\)\)\s*continue;/, 'keeper skips a window being dragged (GUI_INMOVESIZE)');
  assert.match(cs, /GUI_INMOVESIZE/, 'detects user move/size loop');
  assert.match(cs, /GetGUIThreadInfo/, 'uses GetGUIThreadInfo for drag detection');
  // Must correct position AND size (not only size).
  assert.match(keep, /wantX/, 'keeper compares target X position');
  assert.match(keep, /wantY/, 'keeper compares target Y position');
  assert.match(keep, /posOff/, 'keeper detects position drift');
  assert.match(keep, /FreeResize\(h,\s*wantX,\s*wantY,/, 'keeper snaps back to the target cell position');
  // Stored target keeps the full rect.
  assert.match(cs, /new int\[\] \{ cw, ch, x, y, outerW, outerH \}/, 'tile stores full target rect');
  // Automatic append and fit reflow must not touch a fullscreen/maximized window or desmaximize it.
  assert.match(cs, /if \(\(append \|\| reflow\) && IsFullscreenLike\(h\)\) continue;/,
    'automatic append/reflow relayout must not pull a fullscreen/maximized window back in');
  assert.match(cs, /if \(!append && !reflow && \(StyleOf\(h\) & WS_MAXIMIZE\) != 0\) ShowWindow\(h, SW_SHOWNOACTIVATE\);/,
    'only a manual (non-append, non-reflow) layout may desmaximize');
});

test('fit mode recalculates size on relayout and sends reflow (whole set)', () => {
  const soon = source.slice(source.indexOf('function relayoutSoon('), source.indexOf('function layoutCheckEmpty('));
  assert.match(soon, /u\.mode === 'fit'/, 'fit mode branch exists');
  assert.match(soon, /layoutFitSize\(/, 'fit mode recalculates size');
  assert.match(soon, /reflow\s*[:=]\s*true/, 'fit relayout uses reflow');
  assert.match(soon, /append\s*[:=]\s*false/, 'fit relayout does not append');
  assert.match(soon, /_layoutUsed\.mode === 'fit'.*_layoutPending\.clear\(\)/s, 'fit reflow clears the whole pending set');
  const apply = source.slice(source.indexOf('async function layoutApply('), source.indexOf('async function layoutUndo('));
  assert.match(apply, /mode/, 'apply persists mode');
  assert.match(apply, /layoutFitSize\(/, 'apply computes fit size');
});