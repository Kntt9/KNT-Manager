import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('public edition keeps manual signup without external account providers',()=>{
 const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
 assert.match(read('src/index.html'),/type="password"[^>]*id="man-pass"/);
 for(const f of ['src/index.html','src/renderer.js','src/tauri-bridge.js','src-tauri/src/lib.rs','src-tauri/src/commands.rs','src-tauri/src/roblox_api.rs','web/bridge.js','web/server.mjs'])assert.doesNotMatch(read(f),/altgen|bloxgen|ctxCopyCookie|addByCookie|genhistory_read|genhistory_write/i,f);
});
