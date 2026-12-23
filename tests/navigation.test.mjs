import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const code = readFileSync(new URL('../src/assets/navigation.js',import.meta.url),'utf8');
function harness() {
  const events = [];
  const nodes = new Map();
  const get = id => {
    if (!nodes.has(id)) nodes.set(id,{
      id,dataset:{},classList:{toggle(){},contains(){return false;}},
      addEventListener(type,fn){this[type]=fn;},setAttribute(){},removeAttribute(){},
      querySelectorAll:()=>[],replaceChildren(...rows){this.children=rows;},
      focus(){events.push('focus:'+id);}
    });
    return nodes.get(id);
  };
  const document=get('doc');
  document.getElementById=get;
  document.querySelector=()=>null;
  const context={document,window:get('window'),t:key=>key,localStorage:{getItem:()=>null},
    KntUi:{top:()=>null},openModal:id=>events.push('open:'+id),closeModal:id=>events.push('close:'+id)};
  vm.runInNewContext(code,context);
  return {context,events,open:()=>document.keydown({key:'k',ctrlKey:true,preventDefault(){}})};
}
test('quick navigation immediately focuses search and leaves other dialogs alone',()=>{
  const {context,events,open}=harness();
  context.KntUi.top=()=>({id:'m-edit'});
  open();
  assert.deepEqual(events,[]);
  context.KntUi.top=()=>null;
  open();
  assert.deepEqual(events,['open:m-jump','focus:jump-input']);
});
test('navigation search stays closed while the app is starting',()=>{
  const {context,events,open}=harness();
  context.document.querySelector=()=>({id:'boot-cover'});
  open();
  assert.deepEqual(events,[]);
});
