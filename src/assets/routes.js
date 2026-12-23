/* Routing policy shared by Groups, Games and the saved invite library.
   Keep private targets intact. Never derive public matchmaking from an invite. */
const routeModes = ['same','quiet','random','ping','individual'];
const groupFailures = new Map();
const groupRooms = new Map();

function destination(raw) {
  const value = String(raw || '').trim();
  const invalid = { kind:'invalid' };
  if (!value) return {kind:'personal'};
  if (/^[1-9]\d*$/.test(value)) return {kind:'public', place:value};
  const job = value.match(/^([1-9]\d*)[:,]([a-z0-9-]+)$/i);
  if (job) return {kind:'job',place:job[1],job:job[2]};
  if (!/^(?:https:\/\/)?(?:www\.)?roblox\.com\//.test(value) || /[\s\\#]/.test(value)) return invalid;
  let url;
  try { url=new URL(value.startsWith('https://') ? value : 'https://'+value); }
  catch { return invalid; }
  const q=url.searchParams;
  const keys=[...q.keys()];
  if (new Set(keys).size!==keys.length) return invalid;
  const valid=s=>/^[\w-]+$/.test(s||'');
  const only=names=>keys.every(k=>names.includes(k));
  if (url.pathname==='/share' && only(['code','type']) && valid(q.get('code')) &&
      (!q.has('type') || q.get('type').toLowerCase()==='server')) {
    return {kind:'private',key:'share:'+q.get('code')};
  }
  const place=url.pathname.match(/^\/games\/([1-9]\d*)(?:\/|$)/)?.[1] ||
    (url.pathname==='/games/start' && q.get('placeId'));
  if (!/^[1-9]\d*$/.test(place) || (q.has('placeId') && q.get('placeId')!==place)) return invalid;
  if (only(['placeId','privateServerLinkCode']) && valid(q.get('privateServerLinkCode'))) {
    return {kind:'private',place,key:place+':'+q.get('privateServerLinkCode')};
  }
  for(const field of ['jobId','gameInstanceId','serverJobId']){
    if(only(['placeId',field]) && valid(q.get(field))) return {kind:'job',place,job:q.get(field)};
  }
  return only(['placeId','refPageId','refPageType','isAd','nativeAdData','gameSetTypeId','gameSetTargetId','gameSetType','sortPos','page','position']) ?
    {kind:'public',place} : invalid;
}
function pendingMembers(p) {
  return pkgMembers(p).filter(m=>!_launchedIds.has(m.id) && !_homeIds.has(m.id));
}
function individualInvite(p,id) {
  const saved=(settings.savedServers||[]).find(s=>s.id===p.memberServers?.[id]);
  if(!saved)return null;
  const route=destination(saved.link);
  return route.kind==='private' && (route.place||saved.placeId)===_pkgPublicPlace(p.link) ? saved : null;
}
function routeSignature(p) {
  return JSON.stringify([p.link,p.serverMode,p.launchOrder,p.accountIds,p.memberServers,p.launchDelay]);
}
function chooseRooms(pool,mode){
  const list=pool.slice();
  if(mode==='random'){
    for(let i=list.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [list[i],list[j]]=[list[j],list[i]];
    }
  } else if(mode==='ping'){
    const latency=s=>Number.isFinite(s.ping)&&s.ping>=0?s.ping:Infinity;
    list.sort((a,b)=>latency(a)-latency(b));
  }
  return list;
}
function reserveRoom(job,key){
  if(_pkgReservedServers.has(key))throw new Error(t('pkg.launchBusy'));
  _pkgReservedServers.set(key,job);
  job.reserved.push(key);
}
function approvePartial(ready,total) {
  return new Promise(resolve=>{
    const dialog=document.getElementById('m-confirm-delete');
    if(!dialog){resolve(false);return}
    confirmAction(t('hub.short',{ready,total}),()=>resolve(true),{danger:false,title:t('hub.shortTitle'),confirmLabel:t('common.start')});
    dialog.addEventListener('knt:dialog-closed',()=>queueMicrotask(()=>resolve(false)),{once:true});
  });
}
async function groupRoute(p,mode=p.serverMode||'same',only=null){
  if(!routeModes.includes(mode))return toast(t('hub.invalid'),'err');
  if(typeof _workspaceGroupSaving!=='undefined' && _workspaceGroupSaving)return toast(t('pkg.launchBusy'),'err');
  const members=pendingMembers(p).filter(a=>!only||only.includes(a.id));
  if(!members.length)return toast(t('hub.nonePending'),'err');
  if(settings.multiInstance===false && (!p.transient || members.length>1))return toast(t('settings.multiInstanceGroupBlocked'),'err');
  const link=String(p.link||'').trim();
  const route=destination(link);
  const place=route.place;
  if(route.kind==='invalid'||(mode!=='same'&&route.kind!=='public'))return toast(t('hub.invalid'),'err');
  const signature=routeSignature(p);
  const job=_pkgBeginLaunch(p,members);
  if(!job)return;
  try {
    let entries=[];
    if(mode==='individual'){
      const used=new Set();
      for(const account of pkgMembers(p)){
        const saved=individualInvite(p,account.id);
        const key=destination(saved?.link).key;
        if(key && used.has(key))return toast(t('hub.distinct'),'err');
        if(key)used.add(key);
        if(!members.includes(account))continue;
        if(!saved)return toast(t('hub.missing',{name:account.nickname||account.username}),'err');
        entries.push({account,target:saved.link});
      }
    }else if(mode!=='same'){
      const pool=await _srvFetchCandidates(place,{needed:members.length,minPlayers:mode==='quiet'?1:0,
        exclude:_srvDistributionExclusions(place),cancelled:()=>job.cancelled});
      if(job.cancelled)return;
      const excluded=_srvDistributionExclusions(place);
      const rooms=chooseRooms(pool.filter(s=>!excluded.has(s.id)),mode).slice(0,members.length);
      if(!rooms.length)return toast(t('pkg.noLivelyServers'),'err');
      entries=rooms.map((s,i)=>({account:members[i],target:place+':'+s.id}));
      entries.forEach(e=>reserveRoom(job,e.target));
      if(entries.length<members.length && !await approvePartial(entries.length,members.length))return;
    }else{
      let target=link;
      if(route.kind==='public'){
        const previous=groupRooms.get(p.id);
        const active=pkgMembers(p).filter(a=>_launchedIds.has(a.id));
        const reuse=previous?.place===place && active.some(a=>previous.ids.has(a.id)&&(_srvPresence[previous.id]||[]).includes(a.id));
        if(reuse){
          const check=await _srvValidateServer(place,previous.id,members.length);
          if(job.cancelled||_srvValidationFailed(check))return;
          target=place+':'+previous.id;
        }else{
          const rooms=await _srvFetchCandidates(place,{needed:1,slots:members.length,exclude:_srvDistributionExclusions(place),cancelled:()=>job.cancelled});
          if(job.cancelled)return;
          const blocked=_srvDistributionExclusions(place);
          const room=rooms.find(s=>!blocked.has(s.id));
          if(!room)return toast(t('pkg.noGoodServers'),'err');
          target=place+':'+room.id;
          if(!p.transient)groupRooms.set(p.id,{place,id:room.id,ids:new Set()});
        }
        reserveRoom(job,target);
      }else if(route.kind==='job'){
        const check=await _srvValidateServer(place,route.job,members.length);
        if(job.cancelled||_srvValidationFailed(check))return;
      }
      entries=members.map(account=>({account,target:target || account.gameTarget || null}));
      if(entries.some(e=>destination(e.target).kind==='invalid'))return toast(t('hub.invalid'),'err');
    }
    if(job.cancelled)return;
    if(signature!==routeSignature(p)||(!p.transient && !packages.includes(p)))return toast(t('hub.changed'),'err');
    if(mode==='individual' && entries.some(e=>individualInvite(p,e.account.id)?.link!==e.target))return toast(t('hub.changed'),'err');
    const result=await _pkgExecuteLaunches(job,entries,Math.max(0,Math.min(60000,Number(p.launchDelay)||0)));
    if(!p.transient){
      const failed=entries.filter(e=>result.failed.includes(e.account.id)).map(e=>e.account.id);
      if(failed.length)groupFailures.set(p.id,{signature,failed,mode});
      else groupFailures.delete(p.id);
      const room=groupRooms.get(p.id);
      if(room && mode==='same' && route.kind==='public')for(const a of members)if(_launchedIds.has(a.id))room.ids.add(a.id);
    }
    _pkgReportLaunch(job,p,result,members.length,mode!=='same');
    return result;
  }catch(e){
    if(!job.cancelled)toast(e?.message || t('hub.invalid'),'err');
  }finally{_pkgFinishLaunch(job)}
}
