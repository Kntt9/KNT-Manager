import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';

const src = new URL('../src/',import.meta.url);
const html = readFileSync(new URL('index.html',src),'utf8');

test('every desktop workspace keeps a labelled navigation button and target',()=>{
  const names = ['dashboard','accounts','packages','charts','mixer','history','settings',
    'logs','tools','generator','tracking','exploits'];
  assert.doesNotMatch(html, /id="(?:nav|page)-credits"/);
  const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
  for (const name of names) {
    const matches = buttons.filter(([,attrs])=>attrs.includes('id="nav-'+name+'"'));
    assert.equal(matches.length,1,name);
    const [,attrs,body] = matches[0];
    assert.ok(attrs.includes("goTo('"+name+"')"),name);
    assert.match(body,/data-i18n="/,name);
    assert.equal(html.split('id="page-'+name+'"').length,2,name);
  }
});

test('the desktop stylesheet ships all visual resources offline',()=>{
  const sheet = new URL('assets/studio.css',src);
  const css = readFileSync(sheet,'utf8');
  assert.ok(html.includes('href="assets/studio.css"'));
  const assets = [...css.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)];
  assert.ok(assets.length>0);
  for (const [,name] of assets) {
    const asset = new URL(name,sheet);
    assert.ok(asset.href.startsWith(src.href),name);
    assert.ok(statSync(asset).size>0,name);
  }
});
