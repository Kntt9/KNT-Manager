// KNT 3.0 — UI extensions. All persistent preferences are local to this device.
(() => {
  'use strict';
  const el=id=>document.getElementById(id);
  const tr=k=>t('v3.'+k);
  const icon=name=>`<span class="material-icons-round" aria-hidden="true">${name}</span>`;
  const label=a=>a.nickname || a.username || '—';
  const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem('knt3-'+key)) ?? fallback}catch{return fallback}};
  function save(key,value){
    try { localStorage.setItem('knt3-'+key,JSON.stringify(value)); return true; }
    catch { toast(tr('local'),'err'); return false; }
  }
  function observe(node,fn,options={childList:true}){
    const observer=new MutationObserver(fn);
    observer.observe(node,options);
    return observer;
  }
  const prefs={glass:0,dense:false,motion:true,...read('prefs',{})};
  function applyPrefs(){
    document.body.classList.toggle('v-dense',!!prefs.dense);
    document.body.classList.toggle('v-still',!prefs.motion);
    document.body.style.setProperty('--v-opacity',(100-Math.min(70,Math.max(0,+prefs.glass||0)))+'%');
  }
  applyPrefs();

  // Load art only when a grid card approaches the viewport. Reuse the group metadata queue.
  const covers=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(!entry.isIntersecting)continue;
      const banner=entry.target;
      covers.unobserve(banner);
      const id=banner.dataset.place;
      if(!id || !banner.isConnected)continue;
      loadPkgCover('v3-preview',id).then(()=>{
        if(!banner.isConnected)return;
        const url=_pkgCoverCache[id];
        if(url){
          const img=new Image();
          img.alt=''; img.loading='lazy'; img.decoding='async';
          img.onerror=()=>img.remove();
          img.src=url;
          banner.prepend(img);
        }
        const game=banner.parentElement.querySelector('.card-game');
        if(game && _pkgPlaceCache[id]?.name) game.textContent=game.title=_pkgPlaceCache[id].name;
      }).catch(()=>{});
    }
  },{rootMargin:'100px'});
  function scene(id){
    const n=Array.from(String(id)).reduce((n,c)=>(n*31+c.charCodeAt(0))%4,0);
    return 'url("assets/scenery-'+n+'.svg")';
  }
  function decorate(){
    if(el('grid').querySelector('.v-art') && !el('grid').querySelector('.card:not(:has(.v-art))'))return;
    covers.disconnect();
    if(_acctView!=='grid')return;
    const lookup=new Map(accounts.map(a=>[String(a.id),a]));
    for(const card of el('grid').querySelectorAll('.card[data-id]')){
      const a=lookup.get(card.dataset.id);
      if(!a || card.querySelector('.v-art'))continue;
      const target=a.gameTarget || '';
      const banner=document.createElement('div');
      banner.className='v-art';
      banner.dataset.place=extractPlaceId(target) || _extractPlaceId(target) || '';

      banner.style.backgroundImage=scene(a.id);
      if(isServerInvite(target)||/[?&](?:privateServerLinkCode|linkCode)=/i.test(target)){
        banner.innerHTML+=`<small>${icon('lock')} ${tr('private')}</small>`;
      }
      card.prepend(banner);
      covers.observe(banner);
    }
  }
  observe(el('grid'),decorate);

  // Dashboard samples are bounded and never written to disk.
  function measure(now,previous,current){
    const rows=current.rows.map(row=>{
      const before=previous?.rows.get(row.id);
      const elapsed=now-previous?.time;
      const valid=before && before.pid===row.pid && elapsed>0 && elapsed<20000 &&
        Number.isFinite(row.ticks) && Number.isFinite(before.ticks) && row.ticks>=before.ticks;
      return {...row,cpu:valid?Math.min(100,(row.ticks-before.ticks)/(elapsed*100*current.cores)):null};
    });
    return {rows,time:now,next:{time:now,rows:new Map(rows.map(r=>[r.id,r]))}};
  }
  const samples=[];
  let prior=null, timer, busy=false, last=null, minutes=60;
  const prettyRam=n=>n==null?'—':n>=1024?(n/1024).toFixed(2)+' GB':n+' MB';
  const prettyCpu=n=>n==null?'—':n.toFixed(1)+'%';
  function sum(rows,key){
    const nums=rows.map(r=>r[key]).filter(Number.isFinite);
    return nums.length?nums.reduce((a,b)=>a+b,0):null;
  }
  function plot(points,key,max){
    const start=points[0]?.time;
    const span=points.at(-1)?.time-start || 1;
    let line='',fill='',prev=null,first;
    function end(){
      if(prev)fill+=' L'+prev.x+' 100 L'+first+' 100 Z';
      prev=null;
    }
    for(const p of points){
      if(p[key]==null){end();continue}
      if(prev && p.time-prev.time>20000)end();
      const x=+(1000*(p.time-start)/span).toFixed(2);
      const y=+(100-100*p[key]/max).toFixed(2);
      let cmd;
      if(!prev){
        first=x;
        cmd='M'+x+' '+y+'h0.01';
      }else{
        const mid=(prev.x+x)/2;
        cmd=`C${mid} ${prev.y} ${mid} ${y} ${x} ${y}`;
      }
      line+=cmd;fill+=cmd;
      prev={x,y,time:p.time};
    }
    end();
    return {line,fill};
  }
  function series(points,key,max,id){
    const {line,fill}=plot(points,key,max);
    return `<g class="metric-${key}"><defs><linearGradient id="${id}" x2="0%" y2="100%"><stop stop-color="currentColor" stop-opacity=".37"/><stop offset="1" stop-color="currentColor" stop-opacity=".025"/></linearGradient></defs>
      <path d="${fill}" style="stroke:none;fill:url(#${id})"/><path d="${line}" style="stroke:currentColor;fill:none;stroke-width:2.5;vector-effect:non-scaling-stroke;stroke-linecap:round"/></g>`;
  }
  function heading(symbol,title,detail){
    return `<div class="monitor-heading">${icon(symbol)}<div><b>${title}</b><small>${detail}</small></div></div>`;
  }
  function identity(a){
    const avatar=_avatarCache[a.userId];
    return `<div class="monitor-user"><i>${avatar?'<img alt="" src="'+esc(avatar)+'">':esc(label(a)[0].toUpperCase())}</i><div><strong>${esc(label(a))}</strong><small>@${esc(a.username||'—')}</small></div></div>`;
  }
  function rankings(rows,status){
    const byId=new Map(accounts.map(a=>[a.id,a]));
    const totalMb=sum(rows,'mb')||1,totalCpu=sum(rows,'cpu')||1;
    function bar(name,n,total,value){
      return `<div class="usage-meter"><span>${name}</span><i><b style="width:${100*(n||0)/total}%"></b></i><strong>${value}</strong></div>`;
    }
    el('monitor-ranking').innerHTML=status?`<p>${tr(status)}</p>`:
      [...rows].filter(r=>byId.has(r.id)).sort((a,b)=>(b.cpu??-1)-(a.cpu??-1)||b.mb-a.mb).map((r,i)=>
        `<div class="ranking-row"><em>${i+1}</em>${identity(byId.get(r.id))}<div>
        ${bar('CPU',r.cpu,totalCpu,prettyCpu(r.cpu))}${bar('RAM',r.mb,totalMb,prettyRam(r.mb))}</div></div>`).join('');
  }
  function metrics(points,rows){
    const cards=[
      ['people',t('nav.accounts'),accounts.length,'accounts'],
      ['sports_esports',t('ui.running'),_launchedIds.size,'running'],
      ['memory','CPU',prettyCpu(sum(rows,'cpu')),'cpu'],
      ['storage','RAM',prettyRam(sum(rows,'mb')),'mb']
    ];
    cards.forEach(([symbol,name,value,key],i)=>{
      const tile=el('monitor-totals').children[i];
      const tail=points.slice(-32);
      const spark=tail.length>1?series(tail,key,Math.max(1,...tail.map(p=>p[key]||0))*1.15,'spark-'+key):'';
      const markup=`${icon(symbol)}<span><strong>${value}</strong>${name}</span><svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">${spark}</svg>`;
      if(tile._markup!==markup){tile.innerHTML=markup;tile._markup=markup}
    });
  }
  function draw(){
    const box=el('v-chart');
    if(!box)return;
    const rows=last?.rows || [];
    const cutoff=Date.now()-minutes*60000;
    const points=samples.filter(p=>p.time>=cutoff);
    const status=last===null?'wait':last.error || (!rows.length?'empty':'');
    el('monitor-state').textContent=status?tr(status):tr('active');
    el('monitor-state').classList.toggle('online',!status);
    metrics(points,rows);
    rankings(rows,status);
    sessions();
    if(status || points.length<2){
      box.innerHTML=`<p>${tr(status||'wait')}</p>`;
      return;
    }
    const start=points[0].time,span=points.at(-1).time-start || 1;
    const peakCpu=Math.max(0,...points.map(p=>p.cpu||0));
    const maxCpu=[10,20,40,60,80,100].find(n=>peakCpu<=n*.95)||100;
    const maxMb=Math.max(1024,Math.ceil(Math.max(...points.map(p=>p.mb||0))/1024*1.1)*1024);
    const clock=time=>new Date(time).toLocaleTimeString(_lang,{hour12:false,hour:'2-digit',minute:'2-digit',...(span<ticks*60000?{second:'2-digit'}:{})});
    const ticks=Math.min(points.length-1,Math.max(1,Math.floor(span/1000)),Math.max(2,Math.floor((box.clientWidth-100)/85)));
    const times=Array.from({length:ticks+1},(_,i)=>`<span style="left:${100*i/ticks}%">${clock(start+span*i/ticks)}</span>`).join('');
    const levels=[100,75,50,25,0].map(n=>`<div class="axis-level" style="bottom:${n}%"><span>${n*maxCpu/100}%</span><span>${prettyRam(maxMb*n/100)}</span></div>`).join('');
    box.innerHTML=`<div class="plot-area" style="--interval:${100/ticks}%">${levels}<div class="axis-time">${times}</div>
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">${series(points,'mb',maxMb,'memory-fill')}${series(points,'cpu',maxCpu,'cpu-fill')}</svg>
    <div class="tracker" hidden><i></i><i></i><output></output></div></div>`;
    const area=box.firstChild,tracker=area.querySelector('.tracker');
    area.onpointermove=e=>{
      const bounds=area.getBoundingClientRect();
      const at=start+(e.clientX-bounds.left)/bounds.width*span;
      const near=points.reduce((a,b)=>Math.abs(a.time-at)<Math.abs(b.time-at)?a:b);
      const x=100*(near.time-start)/span;
      tracker.hidden=false;
      tracker.style.left=x+'%';
      tracker.classList.toggle('flip',x>50);
      [near.cpu==null?null:100*near.cpu/maxCpu,near.mb==null?null:100*near.mb/maxMb].forEach((value,i)=>{
        const dot=tracker.children[i];
        dot.hidden=value==null;
        dot.style.bottom=value+'%';
      });
      tracker.lastChild.innerHTML=`${clock(near.time)}<b>CPU　${prettyCpu(near.cpu)}</b><b>RAM　${prettyRam(near.mb)}</b>`;
    };
    area.onpointerleave=()=>tracker.hidden=true;
  }
  let plotWidth=0;
  const chartResize=new ResizeObserver(([entry])=>{
    const w=entry.contentRect.width;
    if(w && w!==plotWidth && watching()){plotWidth=w;draw()}
  });
  function monitorShell(){
    chartResize.disconnect();
    el('v-monitor').innerHTML=`<section id="v-sessions"></section><section id="monitor-history"><header>${heading('show_chart',tr('monitor'),tr('live'))}
      <div class="monitor-legend"><b>CPU</b><b>RAM</b><select id="v-range" aria-label="${tr('range')}">${[5,15,60].map(n=>`<option ${n===minutes?'selected':''} value="${n}">${n} min</option>`).join('')}</select></div></header><div id="v-chart"></div></section>
      <section id="v-rank">${heading('equalizer',tr('usage'),tr('share'))}<div id="monitor-ranking"></div></section>`;
    chartResize.observe(el('v-chart'));
    el('v-range').onchange=e=>{minutes=+e.target.value;draw()};
    draw();
  }

  const watching=()=>!document.hidden && el('page-dashboard').classList.contains('active') && !el('m-v-stream').classList.contains('open');
  async function sample(){
    clearTimeout(timer);
    if(!watching()){prior=null;clearTimeout(clockTimer);return}
    if(busy)return;
    busy=true;
    try{
      const result=await api.instanceMetrics();
      if(!watching())return;
      if(!result){last={error:'demo'};return}
      last=measure(Date.now(),prior,result); prior=last.next;
      samples.push({time:last.time,accounts:accounts.length,running:_launchedIds.size,cpu:sum(last.rows,'cpu'),mb:sum(last.rows,'mb')});
      while(samples.length>721)samples.shift();
    }catch{last={error:'unavailable'}}
    finally{
      busy=false;
      if(watching()){draw();if(last?.error!=='demo')timer=setTimeout(sample,5000)}
    }
  }
  observe(el('page-dashboard'),sample,{attributes:true,attributeFilter:['class']});
  document.addEventListener('visibilitychange',sample);

  // Shared timeline and unread marker, based on existing local status history.
  let seen=Number(read('seen',0)), onlyUnread=false;
  function notifications(){
    const events=_statusHistory.slice();
    if(settings?.lastBackupAt)events.push({ts:Number(settings.lastBackupAt),to:'backup',name:t('dash.lastBackup')});
    events.sort((a,b)=>a.ts-b.ts);
    const unread=events.filter(e=>e.ts>seen);
    const badge=el('v-bell').querySelector('b');
    badge.hidden=!unread.length;
    badge.textContent=unread.length>99?'99+':String(unread.length);
    if(!el('m-v-alerts').classList.contains('open'))return;
    const entries=(onlyUnread?unread:events).slice().reverse();
    el('v-notes').innerHTML=entries.map(e=>{
      const key=({'cookie-dead':'cookieDead','cookie-blocked':'cookieBlocked','cookie-ok':'cookieOk'})[e.to]||e.to;
      return `<article class="${e.ts>seen?'fresh':''}">${icon(e.to==='backup'?'archive':_HIST_META[e.to]?.[0]||'info')}<div><b>${esc(e.name||e.id)}</b><br>${esc(e.to==='backup'?_fmtBackupTime(e.ts):t('hist.'+key))}</div><small>${esc(_actTime(e.ts))}</small></article>`;
    }).join('')||`<p>${tr('none')}</p>`;
    el('v-read').disabled=!unread.length;
    el('v-show').textContent=onlyUnread?tr('all'):tr('unread')+' ('+unread.length+')';
  }
  el('v-bell').onclick=()=>{
    if(KntUi.top() || el('boot-cover'))return;
    onlyUnread=false;
    el('v-alerts').innerHTML=`<div class="v-bar"><button class="btn btn-ghost" id="v-show"></button><button class="btn btn-primary" id="v-read">${tr('read')}</button></div><div id="v-notes"></div>`;
    el('v-show').onclick=()=>{onlyUnread=!onlyUnread;notifications()};
    el('v-read').onclick=()=>{seen=Date.now();save('seen',seen);notifications()};
    openModal('m-v-alerts');notifications();
  };
  function filterHistory(){
    const needle=el('v-query').value.toLocaleLowerCase().trim();
    const days=+el('v-days').value;
    const start=new Date();start.setHours(0,0,0,0);start.setDate(start.getDate()-days+1);
    let shown=0;
    el('hist-list').querySelectorAll('.dash-feed-row').forEach((row,i)=>{
      const item=_statusHistory[_statusHistory.length-1-i];
      if(!item)return;
      row.hidden=(days>0 && item.ts<start.getTime())||!row.textContent.toLocaleLowerCase().includes(needle);
      if(!row.hidden)shown++;
      const time=row.querySelector('.dash-feed-time');
      if(time)time.textContent=new Date(item.ts).toLocaleString(_lang==='pt'?'pt-BR':'en-US',{dateStyle:'short',timeStyle:'short'});
    });
    el('v-no-results').hidden=!!shown || !_statusHistory.length;
  }
  function historyShell(){
    el('v-filters').innerHTML=`<input id="v-query" class="sr-input" placeholder="${tr('search')}" aria-label="${tr('search')}"><select id="v-days" aria-label="${tr('periodLabel')}"><option value="0">${tr('period')}</option><option value="1">${tr('today')}</option><option value="7">${tr('week')}</option></select><small id="v-no-results" hidden>${t('logs.noMatches')}</small>`;
    el('v-query').oninput=el('v-days').onchange=filterHistory;
    filterHistory();
  }
  observe(el('hist-list'),filterHistory);
  observe(el('dash-stats'),notifications);
  window.addEventListener('knt:history',notifications);
  let clockTimer;
  function updateClocks(){
    clearTimeout(clockTimer);
    if(!watching())return;
    const clocks=el('v-sessions').querySelectorAll('time[data-start]');
    clocks.forEach(clock=>{
      const s=Math.max(0,Math.floor((Date.now()-Number(clock.dataset.start))/1000));
      clock.textContent=[Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':');
    });
    if(clocks.length)clockTimer=setTimeout(updateClocks,1000);
  }
  function sessions(){
    const rows=accounts.filter(a=>_launchedIds.has(a.id));
    const stats=new Map((last?.rows||[]).map(r=>[r.id,r]));
    const markup=`<header>${heading('sports_esports',tr('sessions'),tr('elapsed'))}<b>${rows.length} · ${t('ui.running')}</b></header>`+
      (rows.length?`<table><thead><tr>${[t('layout.account'),t('layout.group'),t('srv.game'),tr('session'),'CPU','RAM',t('layout.status'),''].map(n=>'<th>'+n+'</th>').join('')}</tr></thead><tbody>`+rows.map(a=>{
        const groups=workspaceAccountGroups(a).map(g=>g.name).join(', ')||'—';
        const game=_gameNameCache[a.id]||extractTargetLabel(a.gameTarget)||t('layout.home');
        const statsRow=stats.get(a.id);
        const start=Number(_launchedAt[a.id]);
        return `<tr><td>${identity(a)}</td><td title="${esc(groups)}">${esc(groups)}</td><td title="${esc(game)}">${esc(game)}</td>
          <td>${start?'<time data-start="'+start+'">—</time>':'—'}</td>
          <td><b>${prettyCpu(statsRow?.cpu)}</b></td><td>${prettyRam(statsRow?.mb)}</td>
          <td><span>${t('ui.running')}</span></td><td><button data-session="${esc(a.id)}" aria-label="${esc(t('layout.actions')+' '+label(a))}">${icon('more_vert')}</button></td></tr>`;
      }).join('')+'</tbody></table>':'<p>'+tr('empty')+'</p>');
    const panel=el('v-sessions');
    if(panel._markup!==markup){
      const focus=document.activeElement?.dataset.session;
      panel.innerHTML=markup;
      panel._markup=markup;
      if(focus)Array.from(panel.querySelectorAll('button')).find(b=>b.dataset.session===focus)?.focus({preventScroll:true});
      panel.onclick=e=>{
        const btn=e.target.closest('[data-session]');
        if(!btn)return;
        e.stopPropagation();
        const rect=btn.getBoundingClientRect();
        showCardMenu(btn.dataset.session,rect.right,rect.bottom);
      };
    }
    updateClocks();
  }
  observe(el('dash-stats'),()=>{if(watching()){sessions();metrics(samples.slice(-32),last?.rows||[])}});

  // Streamer view is intentionally read-only; no identifiers or pictures in its markup.
  function anonymousRows(limit){
    return accounts.slice(0,limit).map((a,i)=>`<div class="v-anon">${icon('person')}<b>${tr('anon')} ${String(i+1).padStart(2,'0')}</b><span class="card-state" data-state="${esc(accountUiState(a).state)}">${esc(accountUiState(a).label)}</span></div>`).join('')||esc(t('accounts.emptyTitle'));
  }
  function preview(){
    const cards=el('grid').querySelectorAll('.card .v-art:has(img)');
    const target=el('v-preview');
    target.replaceChildren();
    for(let i=0;i<2;i++){
      const card=document.createElement('div');
      card.className='v-mini-card';
      const art=cards[i]?.cloneNode(true) || document.createElement('div');
      art.className='theme-cover';
      art.querySelector('small')?.remove();
      card.append(art);
      card.insertAdjacentHTML('beforeend',`<strong>${icon('person')} ${tr('anon')} 0${i+1}</strong><span>${i?t('dash.offline'):t('ui.running')}</span><b>${icon('play_arrow')} ${t('common.start')}</b>`);
      target.append(card);
    }
    if(el('m-v-stream').classList.contains('open'))el('v-stream').innerHTML=anonymousRows(accounts.length);
  }
  function appearance(){
    el('v-prefs').innerHTML=`<div class="v-controls">
      <h3>${icon('palette')} ${tr('studio')}</h3>
      <label>${tr('glass')}<input type="range" min="0" max="70" id="v-glass" value="${Number(prefs.glass)||0}"><output id="v-amount"></output></label>
      <label>${tr('density')}<select id="v-density"><option value="normal">${tr('normal')}</option><option value="compact">${tr('compact')}</option></select></label>
      <label>${tr('motion')}<input type="checkbox" id="v-motion"></label>
      </div>
      <section><b>${tr('preview')}</b><div id="v-preview"></div></section>`;
    el('v-density').value=prefs.dense?'compact':'normal';
    el('v-motion').checked=prefs.motion;
    el('v-amount').textContent=el('v-glass').value+'%';
    el('v-glass').oninput=()=>{
      prefs.glass=+el('v-glass').value;
      el('v-amount').textContent=prefs.glass+'%';
      applyPrefs();
    };
    el('v-prefs').onchange=()=>{
      prefs.dense=el('v-density').value==='compact';
      prefs.motion=el('v-motion').checked;
      applyPrefs();save('prefs',prefs);
    };
    el('private-view').innerHTML=`<small>${tr('note')}</small><button class="btn btn-ghost" id="v-protect">${icon('visibility_off')}${tr('stream')}</button>`;
    el('v-protect').onclick=()=>{
      openModal('m-v-stream');
      preview();
    };
    el('m-v-stream').querySelector('header button').textContent=tr('exit');
    preview();
  }
  observe(el('dash-stats'),()=>{
    if(el('m-v-stream').classList.contains('open')||el('stab-panel-themes').getClientRects().length)preview();
  });
  observe(el('stab-panel-themes'),preview,{attributes:true,attributeFilter:['style']});

  // Workspaces store account IDs, ordering and geometry only.
  const blank=()=>({name:'',ids:[],mode:'fit',w:480,h:270,gap:8});
  let spaces=read('spaces',[]);
  if(!Array.isArray(spaces))spaces=[];
  spaces=spaces.filter(s=>s && typeof s.name==='string' && Array.isArray(s.ids));
  let draft=blank(),index=-1,drag=null,dirty=false,applying=false;
  function arrange(ids,id,position){
    const next=ids.filter(key=>key!==id);
    next.splice(Math.max(0,Math.min(next.length,position)),0,id);
    return next;
  }
  function dimensions(options,count,screen){
    const gap=options.gap;
    if(options.mode==='fit')return layoutFitSize(count,screen.w,screen.h,gap);
    const w=options.mode==='tiles'?320:options.w;
    const h=options.mode==='tiles'?180:options.h;
    return {w,h,cols:Math.max(1,Math.floor((screen.w+gap)/(w+gap+2)))};
  }
  function spaceList(){
    el('v-saved').replaceChildren(new Option(tr('new'),'-1'),...spaces.map((s,i)=>new Option(s.name,String(i))));
    el('v-saved').value=String(index);
    el('v-delete').disabled=index<0;
  }
  function loadSpace(i){
    index=i;
    draft=i<0?blank():{...blank(),...spaces[i],ids:[...new Set(spaces[i].ids)].filter(id=>accounts.some(a=>a.id===id))};
    dirty=false;
    spaceList();
    for(const key of ['name','mode','w','h','gap'])el('v-'+key).value=draft[key];
    paintSpace();
  }
  function move(id,n){
    if(!accounts.some(a=>a.id===id))return;
    draft.ids=arrange(draft.ids,id,n);
    dirty=true;paintSpace();
  }
  function paintSpace(){
    const board=el('v-board'), pool=el('v-pool');
    const poolPosition=pool?.parentElement.scrollTop || 0;
    if(!board)return;
    board.replaceChildren();pool.replaceChildren();
    const chosen=new Set(draft.ids);
    const byId=new Map(accounts.map(a=>[a.id,a]));
    const size=dimensions(draft,Math.max(1,chosen.size),_layoutAvailPx());
    board.style.setProperty('--v-cols',Math.min(4,size.cols,Math.max(chosen.size,1)));
    el('v-size').textContent=size.w+' × '+size.h+' px';
    el('v-manual').hidden=draft.mode!=='custom';
    function draggable(node,id){
      node.draggable=true;
      node.ondragstart=e=>{drag=id;e.dataTransfer.setData('text/plain','KNT');e.dataTransfer.effectAllowed='move'};
      node.ondragend=()=>{drag=null;board.classList.remove('over')};
    }
    draft.ids.forEach((id,n)=>{
      const a=byId.get(id);if(!a)return;
      const tile=document.createElement('article');
      const place=extractPlaceId(a.gameTarget);
      const image=place && _pkgCoverCache[place];
      tile.innerHTML=`<strong>${n+1} · ${esc(label(a))}</strong>
       <div class="v-tile">${image?'<img alt="" src="'+esc(image)+'">':icon('desktop_windows')}</div>
       <small>${esc(accountUiState(a).label)}</small><div class="v-tools"></div>`;
      if(!image)tile.querySelector('.v-tile').style.backgroundImage=scene(a.id);
      draggable(tile,id);
      tile.ondrop=e=>{e.preventDefault();e.stopPropagation();move(drag,n);drag=null;board.classList.remove('over')};
      for(const [key,glyph,step] of [['left','chevron_left',-1],['right','chevron_right',1],['remove','close',0]]){
        const btn=document.createElement('button');btn.className='btn btn-ghost';
        btn.title=tr(key);btn.setAttribute('aria-label',btn.title);btn.innerHTML=icon(glyph);
        btn.disabled=step!==0 && (n+step<0||n+step>=draft.ids.length);
        btn.onclick=()=>{
          if(step)move(id,n+step);
          else{draft.ids.splice(n,1);dirty=true;paintSpace()}
          board.children[Math.min(n+step,draft.ids.length-1)]?.querySelector('button:not(:disabled)')?.focus();
        };
        tile.querySelector('.v-tools').append(btn);
      }
      board.append(tile);
    });
    const placeholder=document.createElement('p');placeholder.textContent=tr('drop');board.append(placeholder);
    for(const a of accounts){
      if(chosen.has(a.id)||!label(a).toLowerCase().includes(el('v-find').value.toLowerCase().trim()))continue;
      const btn=document.createElement('button');btn.className='btn btn-ghost';
      btn.innerHTML=icon('drag_indicator')+esc(label(a))+icon('add');
      draggable(btn,a.id);btn.onclick=()=>move(a.id,draft.ids.length);pool.append(btn);
    }
    if(!pool.children.length)pool.textContent=t('logs.noMatches');
    pool.parentElement.scrollTop=Math.min(poolPosition,Math.max(0,pool.parentElement.scrollHeight-pool.parentElement.clientHeight));
    el('v-arrange').disabled=applying || _layoutOn || !draft.ids.length;
    el('v-undo').disabled=applying || !_layoutOn;
  }
  function persist(next,i){
    if(!save('spaces',next))return;
    spaces=next;index=i;dirty=false;
    spaceList();toast(t('common.saved'),'ok');
  }
  async function applySpace(){
    if(applying || _layoutOn)return;
    const ids=draft.ids.filter(id=>_launchedIds.has(id) && !_homeIds.has(id));
    if(!ids.length){toast(t('layoutModal.startFirst'),'err');return}
    const {w,h}=dimensions(draft,ids.length,_layoutAvailPx());
    const opts={ids,w,h,gap:draft.gap,corner:0,ordered:true};
    applying=true;
    const btn=el('v-arrange');btn.disabled=true;btn.textContent=tr('busy');
    try{
      const result=await api.layoutWindows(true,opts);
      if(!result?.ok||!result.count){toast(t(result?.ok?'layoutModal.noWindows':'layoutModal.failed'),'err');return}
      _layoutOn=true;
      _layoutUsed={...opts,mode:'fixed',skip:accounts.filter(a=>!ids.includes(a.id)).map(a=>a.id)};
      _layoutPending.clear();paintLayoutBtn();
      toast(result.simulated?tr('sim'):t('layoutModal.linedUp',{n:result.count}),'ok');
    }catch{toast(t('layoutModal.failed'),'err')}
    finally{applying=false;btn.textContent=tr('apply');paintSpace()}
  }
  function spaceShell(){
    el('v-space').innerHTML=`<div class="v-bar">
      <select id="v-saved" aria-label="${tr('select')}"></select>
      <input class="sr-input" maxlength="44" id="v-name" placeholder="${tr('title')}" aria-label="${tr('title')}">
      <button id="v-save" class="btn btn-primary">${icon('save')}${tr('save')}</button>
      <button id="v-delete" class="btn btn-danger" aria-label="${tr('delete')}" title="${tr('delete')}">${icon('delete')}</button></div>
      <div class="v-bar">
      <select id="v-mode" aria-label="${t('layoutModal.title')}"><option value="fit">${tr('fit')}</option><option value="tiles">${tr('tiles')}</option><option value="custom">${tr('custom')}</option></select>
      <span id="v-manual"><label>${tr('width')} <input type="number" min="160" max="1280" id="v-w"></label> <label>${tr('height')} <input type="number" min="90" max="720" id="v-h"></label></span>
      <label>${tr('gap')} <input type="number" id="v-gap" min="0" max="64"></label><small id="v-size"></small></div>
      <div class="v-builder"><div id="v-board"></div><aside>
        <b>${tr('pool')}</b><input class="sr-input" id="v-find" placeholder="${t('accounts.searchPh')}" aria-label="${t('accounts.searchPh')}">
        <select id="v-group" aria-label="${tr('loadGroup')}"></select><div id="v-pool"></div>
      </aside></div>
      <small>${tr('hint')}</small>
      <div class="v-bar"><button class="btn btn-ghost" id="v-undo">${tr('undo')}</button>
      <button class="btn btn-primary" id="v-arrange">${tr('apply')}</button></div>`;
    el('v-group').replaceChildren(new Option(tr('loadGroup'),''),...packages.map(g=>new Option(g.name,g.id)));
    el('v-group').onchange=e=>{
      const group=packages.find(g=>g.id===e.target.value);
      if(group){draft.ids=[...new Set([...draft.ids,...pkgMembers(group).map(a=>a.id)])];dirty=true;paintSpace()}
      e.target.value='';
    };
    el('v-name').oninput=e=>{draft.name=e.target.value;dirty=true};
    el('v-find').oninput=paintSpace;
    el('v-saved').onchange=e=>{
      const i=Number(e.target.value);e.target.value=String(index);
      if(dirty)confirmAction(tr('discard'),()=>loadSpace(i),{title:tr('space'),confirmLabel:tr('discardButton'),danger:false});else loadSpace(i);
    };
    for(const key of ['w','h','gap','mode'])el('v-'+key).onchange=e=>{
      const control=e.target;
      draft[key]=key==='mode'?control.value:Math.max(+control.min,Math.min(+control.max,Math.round(+control.value)));
      control.value=draft[key];dirty=true;paintSpace();
    };
    el('v-save').onclick=()=>{
      draft.name=draft.name.trim();
      if(!draft.name || !draft.ids.length){toast(tr('pick'),'err');return}
      if(spaces.some((s,i)=>i!==index && s.name.toLowerCase()===draft.name.toLowerCase())){toast(tr('exists'),'err');return}
      const next=spaces.slice(),i=index<0?spaces.length:index;
      next[i]={...draft,ids:[...draft.ids]};persist(next,i);
    };
    el('v-delete').onclick=()=>confirmAction(tr('delete')+'?',()=>{
      const next=spaces.filter((_,i)=>i!==index);
      if(save('spaces',next)){spaces=next;loadSpace(-1)}
    });
    el('v-arrange').onclick=applySpace;
    el('v-undo').onclick=async()=>{if(applying)return;applying=true;paintSpace();try{await layoutUndo()}finally{applying=false;paintSpace()}};
    const board=el('v-board');
    board.ondragover=e=>{if(drag){e.preventDefault();board.classList.add('over')}};
    board.ondragleave=e=>{if(!board.contains(e.relatedTarget))board.classList.remove('over')};
    board.ondrop=e=>{e.preventDefault();board.classList.remove('over');if(drag)move(drag,draft.ids.length);drag=null};
    if(!dirty)loadSpace(index);else{
      spaceList();
      for(const key of ['name','mode','w','h','gap'])el('v-'+key).value=draft[key];
      paintSpace();
    }
    openModal('m-v-space');
    el('v-pool').parentElement.scrollTop=0;
  }
  el('v-spaces').onclick=spaceShell;

  function init(){
    monitorShell();historyShell();appearance();notifications();decorate();
  }
  observe(document.documentElement,init,{attributes:true,attributeFilter:['lang']});
  init();
})();
