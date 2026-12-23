import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const hub=read('src/assets/hub.js');
test('room sorting requests the sparse end of the API and resets results on change',()=>{
  const query=vm.runInNewContext(hub.slice(hub.indexOf('function roomQuery'),hub.indexOf('function serverBrowser'))+';roomQuery');
  for(const [sort,order] of [['low','Asc'],['high','Desc']]){
    const params=new URL(query('123',sort,true,'A+=')).searchParams;
    assert.equal(params.get('sortOrder'),order);
    assert.equal(params.get('cursor'),'A+=');
    assert.equal(params.get('excludeFullGames'),'true');
  }
  assert.match(hub,/sort.onchange=refresh/);
});
test('app and website share one Discord invitation',()=>{
  for(const f of ['src/renderer.js','site/index.html']){
    const links=read(f).match(/discord[.]gg[/][A-Za-z0-9]+/g);
    assert.deepEqual([...new Set(links)],['discord.gg/t5xCeydZPN']);
  }
});
