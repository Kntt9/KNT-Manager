import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const renderer = readFileSync(new URL('../src/renderer.js', import.meta.url),'utf8');
const source = renderer.slice(renderer.indexOf('const _gameNameCache ='),renderer.indexOf('\n',renderer.indexOf('function truncate(s, n)')));
const invite = 'https://www.roblox.com/share?code=example&type=Server';
function setup(getGameName,gameTarget=invite) {
  const label = {}, saved = [];
  const account = { id:'one',gameTarget,cookie:true };
  const ctx = vm.createContext({
    URL, accounts:[account], api:{getGameName}, t:()=> 'Servidor privado',
    document:{getElementById:()=>label},
    localStorage:{getItem:()=>null,setItem:(_,value)=>saved.push(value)}
  });
  vm.runInContext(source,ctx);
  return {ctx,label,saved,account,fetch:()=>ctx.fetchGameName(account.id,account.gameTarget)};
}
test('a share invitation gets the game name without changing or persisting the invitation',async()=>{
  let calls=0;
  const h=setup(async target=>{calls++;assert.equal(target,invite);return 'Jogo de exemplo'});
  assert.equal(h.ctx.extractTargetLabel(invite),'Servidor privado');
  await Promise.all([h.fetch(),h.fetch()]);
  assert.equal(calls,1);
  assert.equal(h.label.textContent,'Jogo de exemplo');
  assert.equal(h.account.gameTarget,invite);
  assert.deepEqual(h.saved,[]);
});
test('unavailable invites do not cache the domain or loop on rerender',async()=>{
  for(const result of [null,'www.roblox.com',new Error('offline')]){
    let calls=0;
    const h=setup(async()=>{calls++;if(result instanceof Error)throw result;return result});
    await h.fetch();await h.fetch();
    assert.equal(calls,1);
    assert.equal(h.label.textContent,undefined);
    assert.equal(h.ctx.extractTargetLabel(invite),'Servidor privado');
  }
});
test('a late result never replaces the name of a newly selected game',async()=>{
  let finish;
  const h=setup(target=>target===invite?new Promise(resolve=>{finish=resolve}):Promise.resolve('Novo jogo'));
  const old=h.fetch();
  h.account.gameTarget='123456';
  await h.fetch();
  finish('Anterior');await old;
  assert.equal(h.label.textContent,'Novo jogo');
});
test('direct IDs and legacy private game links reuse the public place metadata',async()=>{
  let calls=0;
  const h=setup(async id=>{calls++;assert.equal(id,'123456');return 'Exemplo'},'https://www.roblox.com/games/123456/Example?privateServerLinkCode=example');
  await h.fetch();
  h.account.gameTarget='123456';
  await h.fetch();
  assert.equal(calls,1);
  assert.equal(h.label.textContent,'Exemplo');
  assert.deepEqual(JSON.parse(h.saved[0]),{'123456':'Exemplo'});
});
