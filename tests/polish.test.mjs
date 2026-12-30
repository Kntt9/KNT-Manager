import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const js=read('renderer.js'),html=read('index.html'),css=read('assets/polish.css'),ui=read('assets/v3.js');
function area(source,start,end){
  const i=source.indexOf(start),j=source.indexOf(end,i+start.length);
  assert(i>=0 && j>i);
  return source.slice(i,j);
}

test('sync never overwrites the translated label or the icon, including failures',async()=>{
  const btn={disabled:false,style:{},setAttribute(){this.busy=true},removeAttribute(){this.busy=false},
    set textContent(_){throw Error('wrote text over icon')}};
  let calls=0;
  const context=vm.createContext({_syncInFlight:false,document:{getElementById:id=>id==='acct-sync-btn'?btn:null},
    api:{syncInstances(){assert(btn.busy);if(++calls===2)throw Error('offline')}},
    recheckAllCookies(force,blockedOnly){assert(force && blockedOnly);},pollRunningCount(){},pollWatchedIds(){},renderDashboard(){},render(){},logEntry(){}});
  vm.runInContext(area(js,'async function syncInstances(','async function mixRefreshRunning'),context);
  for(let n=0;n<3;n++){
    await context.syncInstances('accounts');
    assert.equal(btn.disabled,false);
    assert.equal(btn.busy,false);
  }
  assert.equal(calls,3);
});
test('the compact rail exposes countdown digits without shortening the confirmation window',()=>{
  const context=vm.createContext({esc:x=>x});
  vm.runInContext(area(js,'function _setKillLabel','function _resetKillConfirm'),context);
  const btn={lastElementChild:{dataset:{}}};
  context._setKillLabel(btn,'Confirmar (3)');
  assert.equal(btn.lastElementChild.dataset.count,'3');
  context._setKillLabel(btn,'Confirmar');
  assert.match(btn.innerHTML,/Confirmar/);
  assert.match(css,/kill-confirming:disabled span:last-child:after/);
});
test('list is opt-in and obsolete compact preferences fall back to covers',()=>{
  const expr=area(js,'_acctView = (() =>','})();')+'})();';
  for(const value of [null,'compact','grid','list']){
    const ctx={localStorage:{getItem:()=>value}};
    vm.runInNewContext(expr,ctx);
    assert.equal(ctx._acctView,value==='list'?'list':'grid');
  }
  assert.doesNotMatch(html+js,/vt-compact/);
});
test('the lock field has a fixed icon track and clears an obsolete error when edited',()=>{
  assert.match(css,/\.enc-field\{[^}]*20px minmax\(0,1fr\)/);
  assert.match(html,/id="enc-input"[^>]*oninput="[^"]*enc-err/);
  assert.match(area(js,'function showEncModal','function _encErr'),/applyI18n\(/);
});
test('category creation uses the visible palette and rejects invalid HEX values',async()=>{
  let valid=false;
  const palette={value:'#abcdef',reportValidity:()=>valid};
  const ctx=vm.createContext({document:{querySelector:()=>palette,getElementById:()=>({value:'New'})},
    crypto:{randomUUID:()=>1},categories:[],api:{saveSettings(){}},renderCategories(){},renderFilterCategories(){},render(){},t:k=>k,toast(){}});
  vm.runInContext(area(js,'async function catAdd','function catStartRename'),ctx);
  await ctx.catAdd();
  assert.equal(ctx.categories.length,0);
  valid=true;
  await ctx.catAdd();
  assert.equal(ctx.categories[0].color,palette.value);
  assert.doesNotMatch(area(js,'function catStartRename','function catDelete'),/const t =/);
});
test('chart uses available elapsed time and breaks across gaps and missing metrics',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(area(ui,'function plot(','function series('),ctx);
  const data=[0,5000,35000,40000].map(time=>({time,cpu:20}));
  const {line}=ctx.plot(data,'cpu',100);
  assert.match(line,/^M0 80/);
  assert.match(line,/1000 80$/);
  assert.equal(line.split('M').length,3);
  assert.equal(ctx.plot([{time:0,cpu:null}],'cpu',100).line,'');
});
test('theme controls, checkbox states and native pickers stay separate from private view',()=>{
  assert.match(html,/id="stab-panel-privacy"[^>]*>\s*<div class="sc" id="private-view"/);
  assert.match(ui,/el\('private-view'\).innerHTML/);
  assert.match(css,/select::picker\(select\)/);
  assert.match(css,/:not\(\.toggle input\):indeterminate/);
});
