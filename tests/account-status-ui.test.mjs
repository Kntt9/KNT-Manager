import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../src/renderer.js',import.meta.url),'utf8');
const code=source.slice(source.indexOf('function accountUiState('),source.indexOf('function refreshAccountStatuses('));
function harness(){
 const context=vm.createContext({_launchedIds:new Set(),_homeIds:new Set(),_cookieStatus:{},_launchingId:null,_pkgLaunchJobs:new Map(),t:key=>key});
 vm.runInContext(code+'\nglobalThis.stateFor=accountUiState',context);
 return context;
}
test('idle, active, home and unavailable states use actual local state',()=>{
 const h=harness(),account={id:'a'};
 assert.equal(h.stateFor(account).state,'stopped');
 h._launchedIds.add('a');assert.equal(h.stateFor(account).state,'running');
 h._launchedIds.clear();h._homeIds.add('a');assert.equal(h.stateFor(account).state,'home');
 h._homeIds.clear();h._cookieStatus.a='dead';assert.equal(h.stateFor(account).state,'invalid');
});
test('a blocked account is shown as blocked, not as an unavailable session',()=>{
 const h=harness(),account={id:'a'};
 h._cookieStatus.a='blocked';assert.equal(h.stateFor(account).state,'blocked');
 h._cookieStatus.a='dead';assert.equal(h.stateFor(account).state,'invalid');
 h._cookieStatus.a='unknown';assert.equal(h.stateFor(account).state,'stopped');
});
test('waiting means an actual pending member, not an attempted or cancelled launch',()=>{
 const h=harness(),account={id:'a'};
 const job={members:[account,{id:'b'}],completed:new Set(),currentAccount:'b',cancelled:false};
 h._pkgLaunchJobs.set('g',job);
 assert.equal(h.stateFor(account).state,'waiting');
 job.currentAccount='a';assert.equal(h.stateFor(account).state,'starting');
 job.currentAccount=null;job.completed.add('a');assert.equal(h.stateFor(account).state,'stopped');
 job.completed.clear();job.cancelled=true;assert.equal(h.stateFor(account).state,'stopped');
 h._pkgLaunchJobs.clear();assert.equal(h.stateFor(account).state,'stopped');
});
test('a confirmed process is never displayed as still waiting and the state read is pure',()=>{
 const h=harness(),account={id:'a',username:'Example'};
 const job={members:[account],completed:new Set(),currentAccount:null,cancelled:false};
 h._pkgLaunchJobs.set('g',job);h._launchedIds.add('a');
 assert.equal(h.stateFor(account).state,'running');
 assert.equal(job.completed.size,0);assert.equal(job.currentAccount,null);
 assert.deepEqual(account,{id:'a',username:'Example'});
});

// The 3s reconciler must not undo a launch that is still settling: the
// backend announces "started" the moment the process exists, and one poll
// landing before the watched set is updated used to clear the green card.
const transitionCode=source.slice(source.indexOf('function liveTransition('),source.indexOf('// Reconciles card state'));
function liveHarness(){
 const context=vm.createContext({});
 vm.runInContext(transitionCode+'\nglobalThis.transition=liveTransition',context);
 return context;
}
test('one missing poll never clears a live card, two in a row do',()=>{
 const h=liveHarness(),misses=new Map();
 assert.deepEqual({...h.transition(misses,'a',true,false)},{goLive:true,goIdle:false});
 // Backend already had it running: nothing to do.
 assert.deepEqual({...h.transition(misses,'a',true,true)},{goLive:false,goIdle:false});
 // A single omitted poll is tolerated (launch bookkeeping still settling).
 assert.deepEqual({...h.transition(misses,'a',false,true)},{goLive:false,goIdle:false});
 assert.equal(misses.get('a'),1);
 // The account shows up again before the second miss: counter resets.
 assert.deepEqual({...h.transition(misses,'a',true,true)},{goLive:false,goIdle:false});
 assert.equal(misses.has('a'),false);
 // Two consecutive misses mean the instance is really gone.
 assert.deepEqual({...h.transition(misses,'a',false,true)},{goLive:false,goIdle:false});
 assert.deepEqual({...h.transition(misses,'a',false,true)},{goLive:false,goIdle:true});
 assert.equal(misses.has('a'),false);
});
test('an idle card is never turned on by the absence of a watched entry',()=>{
 const h=liveHarness(),misses=new Map();
 assert.deepEqual({...h.transition(misses,'a',false,false)},{goLive:false,goIdle:false});
 assert.equal(misses.has('a'),false);
});
