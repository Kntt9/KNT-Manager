import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const source=read('src/assets/v3.js');
const part=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)+a.length));
function model(){
  const ctx=vm.createContext({});
  vm.runInContext(part('function measure(','  const samples=')+part('function sum(','function plot(')+part('function arrange(','function paintSpace('),ctx);
  return ctx;
}
test('v3 uses the same release number throughout',()=>{
  for(const file of ['package.json','package-lock.json','src-tauri/tauri.conf.json'])assert.equal(JSON.parse(read(file)).version,'3.0.0');
  for(const file of ['src-tauri/Cargo.toml','src-tauri/Cargo.lock'])assert.match(read(file),/name = "mr_tauri"\s+version = "3\.0\.0"/);
});
test('monitor normalizes CPU by core count and discards stale samples and PID changes',()=>{
  const {measure,sum}=model();
  const sample=(pid,ticks)=>({cores:4,rows:[{id:'a',pid,ticks,mb:128}]});
  const first=measure(1000,null,sample(1,0));
  assert.equal(first.rows[0].cpu,null);
  assert.equal(measure(2000,first.next,sample(1,10000000)).rows[0].cpu,25);
  assert.equal(measure(2000,first.next,sample(2,10000000)).rows[0].cpu,null);
  assert.equal(measure(60000,first.next,sample(1,10000000)).rows[0].cpu,null);
  assert.equal(sum(first.rows,'mb'),128);
  assert.equal(sum(first.rows,'cpu'),null);
});
test('workspace drag, swap and append do not duplicate accounts',()=>{
  const {arrange}=model();
  const ids=['a','b','c'];
  assert.deepEqual([...arrange(ids,'c',0)],['c','a','b']);
  assert.deepEqual([...arrange(ids,'a',3)],['b','c','a']);
  assert.deepEqual([...arrange(ids,'d',1)],['a','d','b','c']);
  assert.deepEqual(ids,['a','b','c']);
});
test('streamer markup excludes identity, destination, avatar and contact data',()=>{
  const ctx=vm.createContext({accounts:[{username:'PRIVATE',id:'PRIVATE',nickname:'PRIVATE',gameTarget:'PRIVATE'}],tr:k=>k,icon:()=>'',esc:x=>x,accountUiState:()=>({state:'running',label:'Online'})});
  vm.runInContext(part('function anonymousRows(','function preview('),ctx);
  const html=ctx.anonymousRows(1);
  assert(!html.includes('PRIVATE'));
  assert.match(html,/01/);assert.match(html,/Online/);
});
test('v3 strings and embedded artwork exist for both languages',()=>{
  for(const lang of ['pt','en']){
    const ctx=vm.createContext({window:{}});
    vm.runInContext(read('src/i18n/'+lang+'.js'),ctx);
    const dict=ctx.window.I18N[lang];
    for(const [,key] of source.matchAll(/\btr\('([\w]+)'\)/g))assert.ok(dict['v3.'+key],key);
  }
  for(let i=0;i<4;i++)assert.match(read('src/assets/scenery-'+i+'.svg'),/<svg/);
});
