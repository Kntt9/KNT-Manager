import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const html = read('site/index.html');

test('all gallery screens, local page assets and README images exist', () => {
  const assets = new Set();
  for (const [, path] of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
    if (!path.startsWith('https://')) assets.add('site/' + path);
  }
  for (const [, path] of read('site/site.css').matchAll(/url\(([^)]+)\)/g)) {
    assets.add('site/' + path);
  }
  const screens = [...html.matchAll(/data-image="([\w-]+)"/g)];
  assert.ok(screens.length > 0);
  for (const [, name] of screens) assets.add('site/screenshots/' + name + '.png');
  for (const [, path] of read('README.md').matchAll(/!\[[^\]]*\]\((site\/[^)]+)\)/g)) {
    assets.add(path);
  }
  for (const path of assets) assert.ok(existsSync(new URL(path, root)), path);
});

test('the demo and standalone workflow use the current application version and portable filename', () => {
  const version = JSON.parse(read('package.json')).version;
  assert.ok(read('web/bridge.js').includes("'" + version + "-web'"));
  const portable = 'KNT-Manager.exe';
  assert.ok(read('.github/workflows/standalone.yml').includes('dist\\' + portable));
  for (const filename of [portable, 'KNT-Manager-setup.exe']) {
    const url = 'https://github.com/Kntt9/KNT-Manager/releases/latest/download/' + filename;
    assert.ok(html.includes(url));
    assert.ok(read('README.md').includes(url));
  }
});
