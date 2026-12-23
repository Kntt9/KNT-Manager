/* KNT library and group controls. No background polling. */
const Hub = (()=>{
  const $=id=>document.getElementById(id);
  const L=(key,args)=>t('hub.'+key,args);
  const icon=s=>`<span class="material-icons-round" aria-hidden="true">${s}</span>`;
  const name=a=>a.nickname||a.username||a.name||'—';
  const option=(id,caption)=>`<option value="${esc(String(id))}">${esc(caption)}</option>`;
  const action=(key,glyph,caption,klass='btn-ghost')=>`<button type="button" class="btn ${klass}" data-do="${key}" title="${esc(caption)}" aria-label="${esc(caption)}">${icon(glyph)}</button>`;
  const image=url=>typeof url==='string' && /^https:\/\/(?:[\w-]+\.)*(?:rbxcdn\.com|roblox\.com)\//i.test(url)?url:'';
  const picture=(url,cls='')=>image(url)?`<img class="${cls}" src="${esc(url)}" loading="lazy" alt="" onerror="this.remove()">`:'';
  const face=a=>`<span class="hub-face" title="${esc(name(a))}">${picture(_avatarCache[a.userId])||esc(name(a)[0])}</span>`;
  const setBusy=(button,busy)=>{button.disabled=busy;button.setAttribute('aria-busy',String(busy))};
  const pending=a=>!_launchedIds.has(a.id)&&!_homeIds.has(a.id);
  const savedFor=target=>{
    const d=destination(target);
    return d.key && _savedServers().find(s=>destination(s.link).key===d.key);
  };
  const placeFor=target=>destination(target).place||savedFor(target)?.placeId||'';
  function gameLabel(target) {
    const d=destination(target),id=placeFor(target);
    const account=accounts.find(a=>target&&a.gameTarget===target&&_gameNameCache[a.id]);
    return _pkgPlaceCache[id]?.name || (account && _gameNameCache[account.id]) ||
      savedFor(target)?.name || (id?'Place ID · '+id:d.kind==='private'?t('accounts.privateServer'):t('layout.memberDestinations'));
  }
  async function media(uid) {
    if(!/^\d+$/.test(uid))return [];
    try{
      return await cachedGameRequest('media:'+uid,async()=>{
        const reply=await api.robloxGet('https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds='+uid+'&countPerUniverse=5&size=768x432&format=Png&isCircular=false');
        if(!reply?.ok)throw Error();
        return (reply.data?.data?.[0]?.thumbnails||[]).map(p=>image(p.imageUrl)).filter(Boolean);
      });
    }catch{return []}
  }
  async function artwork(el,target,wide=false) {
    const id=placeFor(target);
    if(!id||!/^\d+$/.test(id))return;
    await loadPkgCover('hub',id);
    if(!el.isConnected)return;
    const title=el.querySelector('.hub-game');
    if(title)title.textContent=gameLabel(target);
    const slot=el.querySelector('.hub-art');
    if(!slot)return;
    const cover=picture(_pkgCoverCache[id]);
    if(cover)slot.innerHTML=cover;
    if(wide && !el.closest('[hidden]')){
      const pics=await media(_pkgPlaceCache[id]?.universeId);
      if(el.isConnected&&pics.length)slot.innerHTML=picture(pics[0]);
    }
  }
  function modal(id,heading,markup) {
    let wrap=$(id);
    if(!wrap){
      wrap=document.createElement('div');
      wrap.id=id;wrap.className='overlay';wrap.dataset.backdropClose='true';
      document.body.append(wrap);
    }
    wrap.innerHTML=`<section class="modal hub-modal"><header><h2 class="modal-title">${esc(heading)}</h2>${action('close','close',t('common.close'))}</header>${markup}</section>`;
    wrap.querySelector('[data-do=close]').onclick=()=>closeModal(id);
    openModal(id);
    return wrap;
  }
  function savedSelect(input) {
    const valid=_savedServers().filter(s=>destination(s.link).kind==='private');
    const parent=input.parentElement;
    (parent.tagName==='LABEL'?parent.parentElement:parent).querySelector('.saved-choice')?.remove();
    if(!valid.length)return;
    const select=document.createElement('select');
    select.className='saved-choice';
    select.setAttribute('aria-label',L('useSaved'));
    select.innerHTML=option('',L('useSaved'))+valid.map(s=>option(s.id,s.name)).join('');
    select.onchange=()=>{
      const entry=valid.find(s=>s.id===select.value);
      if(entry){
        input.value=entry.link;
        input.dispatchEvent(new Event('input',{bubbles:true}));
        select.value='';
      }
    };
    if(parent.tagName==='LABEL')parent.after(select);
    else input.after(select);
  }
  function mountGroup(card,p,editor,rows,busy){
    const top=card.querySelector('.pkg-card-top'),status=card.querySelector('.pkg-status');
    const hero=document.createElement('section');
    hero.className='hub-hero';
    hero.innerHTML=`<div class="hub-art"></div><div class="hub-hero-content"></div>`;
    const text=hero.lastChild;
    top.before(hero);
    text.append(top);
    text.insertAdjacentHTML('beforeend',`<div class="hub-title-game">${icon('sports_esports')}<span class="hub-game">${esc(gameLabel(p.link))}</span></div>`);
    text.append(status);
    artwork(hero,p.link,true);
    const settingsBox=document.createElement('details');
    settingsBox.className='hub-settings';
    settingsBox.innerHTML=`<summary>${icon('tune')}${t('rework.groupSettings')}<i></i><span>${Number(p.launchDelay)||0} ms</span>${icon('expand_more')}</summary>`;
    const actions=card.querySelector('.group-secondary-actions');
    card.insertBefore(settingsBox,actions);
    settingsBox.append(editor);
    const color=editor.elements.color;
    const colors=document.createElement('div');
    colors.className='hub-colors';
    for(const c of ['#ff7959','#f8c34d','#58d69f','#54baf5','#9c83ff','#ff77ad']){
      const b=document.createElement('button');
      b.type='button';b.title=c;b.style.background=c;b.disabled=busy;
      b.onclick=()=>{color.value=c;color.dispatchEvent(new Event('input'))};
      colors.append(b);
    }
    color.oninput=()=>settingsBox.querySelector('i').style.background=color.value;
    color.oninput();color.before(colors);colors.append(color);
    const controls=card.querySelector('.pkg-link-row');
    const bar=document.createElement('div');
    bar.className='hub-route';
    const d=destination(p.link),mode=p.serverMode||'same';
    const available=d.kind==='public'?routeModes:['same'];
    bar.innerHTML=`<div class="route-kind">${icon(d.kind==='private'?'lock':'alt_route')}<div><small>${L('mode')}</small><strong>${L(mode)}</strong></div>${icon('expand_more')}</div><span class="route-summary">${esc(d.kind==='personal'?L('personal'):d.kind==='private'?(savedFor(p.link)?.name||t('accounts.privateServer')):d.kind==='job'?L('specific'):L(mode+'Hint'))}</span>`;
    const trigger=document.createElement('button');
    trigger.className='route-trigger';
    trigger.disabled=busy;
    trigger.append(bar.firstChild);
    bar.prepend(trigger);
    trigger.onclick=()=>{
      const panel=modal('hub-mode',L('mode'),`<div class="route-list">${routeModes.map((m,i)=>`<button data-mode="${m}" ${available.includes(m)?'':'disabled'} aria-pressed="${m===mode}">${icon(['groups','person_outline','shuffle','network_check','lock'][i])}<span><strong>${L(m)}</strong><small>${L(m+'Hint')}</small></span>${m===mode?icon('check'):''}</button>`).join('')}</div>${available.length===1?'<p>'+L('publicOnly')+'</p>':''}`);
      panel.querySelectorAll('[data-mode]').forEach(btn=>btn.onclick=async()=>{
        const next=btn.dataset.mode;
        if(next===mode||await workspaceSaveGroup(p.id,{serverMode:next})){
          closeModal(panel.id);
          if(next==='individual')assignIndividual(p);
        }
      });
    };
    if(mode==='individual'){
      bar.insertAdjacentHTML('beforeend',`<button class="btn btn-ghost" data-map>${L('assign')}</button>`);
      bar.lastChild.disabled=busy;bar.lastChild.onclick=()=>assignIndividual(p);
    }
    const targetBox=document.createElement('details');
    targetBox.className='hub-target';
    targetBox.innerHTML=`<summary>${icon('edit')}${L('destination')}</summary>`;
    targetBox.append(controls.querySelector('.pkg-link-field'));
    const field=targetBox.querySelector('input');
    field.ariaLabel=L('destination');
    field.type=d.kind==='private'?'password':'text';
    field.onchange=null;
    field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();save.click()}};
    const save=document.createElement('button');
    save.className='btn btn-primary';save.textContent=t('common.save');save.disabled=busy;
    save.onclick=()=>setPackageLink(p.id,field.value);
    field.parentElement.append(save);
    const edit=document.createElement('button');
    edit.className='btn btn-ghost';edit.disabled=busy;
    edit.innerHTML=icon('edit')+L('destination');
    edit.onclick=()=>{targetBox.open=!targetBox.open;if(targetBox.open)field.focus()};
    bar.append(edit);
    if(_savedServers().length){
      savedSelect(field);
      const select=targetBox.querySelector('select');if(select)select.disabled=busy;
    }
    controls.before(bar,targetBox);
    if(!p.link||d.kind==='invalid')targetBox.open=true;
    const dist=controls.querySelector('.pkg-distribute-btn');
    if(dist && mode!=='same')dist.remove();
    if(dist)dist.title=L('quietHint');
    const server=controls.querySelector('.pkg-srv-btn:not(.pkg-distribute-btn)');
    if(server && mode!=='same')server.remove();
    const kill=controls.querySelector('.pkg-kill-btn');
    kill.title=t('layout.killInstance');kill.ariaLabel=kill.title;
    const again=controls.querySelector('.pkg-relaunch-btn');
    again.ariaLabel=again.title;
    again.insertAdjacentHTML('beforeend','<span>'+L('reopen')+'</span>');
    kill.insertAdjacentHTML('beforeend','<span>'+L('stop')+'</span>');
    const previous=groupFailures.get(p.id);
    if(previous?.signature===routeSignature(p)&&previous.failed.length&&!busy){
      const retry=document.createElement('button');
      retry.className='btn btn-ghost';retry.textContent=L('retry',{n:previous.failed.length});
      retry.onclick=()=>groupRoute(p,previous.mode,previous.failed);
      controls.append(retry);
    }
    const job=_pkgLaunchJobs.get(p.id);
    if(job)controls.insertAdjacentHTML('beforeend','<strong class="hub-progress"></strong>');
    const list=card.querySelector('.pkg-members');
    let drag=null;
    list.querySelectorAll('[data-acc-id]').forEach((row,i)=>{
      const member=rows[i];if(!member)return;
      row.insertAdjacentHTML('afterbegin',`<span class="hub-handle" title="${t('groups.launchOrder')}">${icon('drag_indicator')}${String(i+1).padStart(2,'0')}</span>`);
      const tools=row.querySelector('.member-order-controls');
      tools.insertAdjacentHTML('beforeend',action('start','play_arrow',t('common.start'))+action('more','more_horiz',t('layout.actions')));
      const start=tools.querySelector('[data-do=start]');
      start.disabled=busy||!pending(member);
      start.onclick=()=>groupRoute(p,mode,[member.id]);
      tools.lastChild.onclick=e=>{
        e.stopPropagation();
        const rect=e.currentTarget.getBoundingClientRect();
        showCardMenu(member.id,rect.right,rect.bottom);
      };
      if(mode==='individual'){
        const hint=document.createElement('small');
        hint.textContent=individualInvite(p,member.id)?.name||L('notAssigned');
        row.querySelector('.pkg-member-st').before(hint);
      }
      row.draggable=!busy;
      row.ondragstart=e=>{drag=i;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(i))};
      row.ondragover=e=>{if(drag!==null){e.preventDefault();row.dataset.over='1'}};
      row.ondragleave=()=>delete row.dataset.over;
      row.ondragend=()=>{drag=null;list.querySelectorAll('[data-over]').forEach(node=>delete node.dataset.over)};
      row.ondrop=e=>{
        e.preventDefault();delete row.dataset.over;
        if(drag===null||drag===i||busy)return;
        const ids=rows.map(a=>a.id);
        ids.splice(i,0,ids.splice(drag,1)[0]);drag=null;
        workspaceSaveGroup(p.id,{launchOrder:ids});
      };
    });
    updateProgress();
  }
  function updateProgress(){
    for(const [id,job] of _pkgLaunchJobs){
      const card=$('pkg-cover-'+id)?.parentElement;
      const el=card?.querySelector('.hub-progress');
      if(el)el.textContent=L('sent',{n:job.completed.size,total:job.members.length});
      card?.querySelectorAll('.pkg-member').forEach(row=>{
        const id=row.dataset.accId;
        if(id===job.currentAccount)row.querySelector('.pkg-member-st').textContent=t('ui.starting');
      });
    }
  }
  function catalog(){
    const byId=new Map(packages.map(p=>[p.id,p]));
    for(const el of $('group-catalog').querySelectorAll('[data-group-id]')){
      const p=byId.get(el.dataset.groupId);
      if(!p)continue;
      const title=el.querySelector('.catalog-top');
      if(p.pinned)title.lastElementChild.textContent='star';
      const game=el.querySelector('.catalog-destination');
      const label=document.createElement('span');
      label.className='hub-game';label.textContent=gameLabel(p.link);
      const art=document.createElement('div');
      art.className='hub-art';art.innerHTML=icon('sports_esports');
      el.prepend(art);
      game.firstElementChild.replaceWith(label);
      game.append(el.querySelector('.catalog-avatars'),game.querySelector('b'));
      artwork(el,p.link);
    }
  }
  function assignIndividual(p){
    const members=pkgMembers(p);
    const choices=_savedServers().filter(s=>{const d=destination(s.link);return d.kind==='private' && (d.place||s.placeId)===_pkgPublicPlace(p.link)});
    const wrap=modal('hub-assign',L('individual'),`<p>${L('assignInfo')}</p>${members.map(a=>`<label class="hub-option">${face(a)}<strong>${esc(name(a))}</strong><select aria-label="${esc(name(a))}">${option('',L('notAssigned'))+choices.map(s=>option(s.id,s.name)).join('')}</select></label>`).join('')}<footer><button class="btn btn-ghost">${t('charts.private')}</button><button class="btn btn-primary">${t('common.save')}</button></footer>`);
    const fields=[...wrap.querySelectorAll('select')];
    fields.forEach((s,i)=>s.value=p.memberServers?.[members[i].id]||'');
    wrap.querySelector('footer button').onclick=()=>{closeModal(wrap.id);goTo('charts');switchChartTab('private')};
    wrap.querySelector('.btn-primary').onclick=async()=>{
      const pairs=fields.map((s,i)=>[members[i].id,s.value]).filter(([,value])=>value);
      if(new Set(pairs.map(pair=>pair[1])).size!==pairs.length)return toast(L('distinct'),'err');
      if(await workspaceSaveGroup(p.id,{memberServers:Object.fromEntries(pairs)}))closeModal(wrap.id);
    };
  }

  let libraryBusy=false, filter='', starred=false;
  const linked=(s,p)=>savedFor(p.link)?.id===s.id || pkgMembers(p).some(a=>p.memberServers?.[a.id]===s.id);
  const related=s=>packages.filter(p=>linked(s,p));
  async function saveLibrary(next){
    if(libraryBusy || _pkgLaunchJobs.size){toast(t('pkg.launchBusy'),'err');return false}
    libraryBusy=true;
    try{
      const result=await api.saveSettings({savedServers:next});
      if(!result||result.ok===false)throw Error();
      settings.savedServers=next;
    }catch{toast(t('rework.saveError'),'err');return false}
    finally{libraryBusy=false}
    renderLibrary();
    renderPackages();
    return true;
  }
  function editInvite(entry=null,place='',seed=''){
    const wrap=modal('hub-invite',entry?L('editServer'):L('newServer'),`<form>
      <label>${t('groups.name')}<input class="sr-input" name="title" maxlength="60" required placeholder="${t('priv.namePh')}"></label>
      <label>${t('priv.linkPh')}<input class="sr-input" name="invite" type="password" autocomplete="off" required placeholder="https://www.roblox.com/share?…"></label>
      <label>${L('place')}<input class="sr-input" name="game" inputmode="numeric" pattern="[1-9][0-9]*" placeholder="Place ID"></label>
      <p>${L('placeHint')}</p><footer><button type="button" class="btn btn-ghost">${t('common.cancel')}</button><button class="btn btn-primary">${t('common.save')}</button></footer></form>`);
    const form=wrap.querySelector('form'),fields=form.elements,button=form.querySelector('.btn-primary');
    fields.title.value=entry?.name||seed;
    fields.invite.value=entry?.link||'';
    fields.game.value=entry?.placeId||destination(entry?.link).place||place;
    fields.invite.oninput=()=>{
      const d=destination(fields.invite.value);
      if(d.place)fields.game.value=d.place;
      else if(entry && entry.link!==fields.invite.value)fields.game.value='';
    };
    form.querySelector('.btn-ghost').onclick=()=>closeModal(wrap.id);
    form.onsubmit=event=>{
      event.preventDefault();
      const link=fields.invite.value.trim(),d=destination(link),title=fields.title.value.trim();
      if(!title||d.kind!=='private'||(d.place&&fields.game.value&&fields.game.value!==d.place))return toast(L('badInvite'),'err');
      if(_savedServers().some(s=>s!==entry && destination(s.link).key===d.key))return toast(L('duplicate'),'err');
      const next={...entry,id:entry?.id||crypto.randomUUID(),name:title,link,placeId:d.place||fields.game.value};
      const apply=async()=>{
        setBusy(button,true);
        const ok=await saveLibrary(entry?_savedServers().map(s=>s===entry?next:s):[next,..._savedServers()]);
        if(ok){closeModal(wrap.id);toast(t('common.saved'),'ok')}
        setBusy(button,false);
      };
      if(entry && (entry.link!==link||entry.placeId!==next.placeId)){
        const groups=related(entry).map(g=>g.name);
        const count=accounts.filter(a=>savedFor(a.gameTarget)?.id===entry.id).length;
        if(groups.length||count)return confirmAction(L('impact',{groups:groups.join(', ')||'—',n:count}),apply,{title:L('editServer'),confirmLabel:t('common.save'),danger:false});
      }
      apply();
    };
  }
  function importInvites(){
    const used=new Set(_savedServers().map(s=>destination(s.link).key)),next=[];
    for(const item of [...accounts,...packages]){
      const link=String(item.gameTarget||item.link||'').trim(),d=destination(link);
      if(d.kind!=='private'||used.has(d.key))continue;
      used.add(d.key);
      next.push({id:crypto.randomUUID(),name:name(item),link,placeId:d.place||''});
    }
    if(!next.length)return toast(L('noImports'),'');
    confirmAction(L('importAsk',{n:next.length}),()=>saveLibrary([...next,..._savedServers()]),{title:L('import'),confirmLabel:L('import'),danger:false});
  }
  function renderLibrary(){
    const box=$('charts-private');
    box.innerHTML=`<div class="hub-tools"><input class="sr-input" type="search" aria-label="${L('searchInvite')}" placeholder="${L('searchInvite')}">
      <button class="btn btn-ghost" aria-pressed="${starred}">${icon('star')}${L('stars')}</button>
      <button class="btn btn-ghost">${icon('download')}${L('import')}</button>
      <button class="btn btn-primary">${icon('add')}${L('newServer')}</button></div>
      <div id="priv-list"></div>`;
    const [star,importBtn,create]=box.querySelectorAll('button');
    const input=box.querySelector('input');
    input.value=filter;
    input.oninput=()=>{filter=input.value;cards()};
    star.onclick=()=>{starred=!starred;star.setAttribute('aria-pressed',String(starred));cards()};
    importBtn.onclick=importInvites;
    create.onclick=()=>editInvite();
    function cards(){
      const list=$('priv-list');
      const entries=_savedServers().filter(s=>(!starred||s.favorite)&&[s.name,gameLabel(s.link),s.placeId].join(' ').toLowerCase().includes(filter.trim().toLowerCase())).sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite));
      list.innerHTML=entries.length?'':`<div class="hub-empty">${icon('lock')}<strong>${L(_savedServers().length?'notFound':'empty')}</strong><p>${L('emptyHelp')}</p></div>`;
      for(const s of entries){
        const card=document.createElement('article');
        card.className='invite-card';
        const valid=destination(s.link).kind==='private';
        const groups=related(s);
        const members=accounts.filter(a=>savedFor(a.gameTarget)?.id===s.id||groups.some(g=>g.memberServers?.[a.id]===s.id&&g.accountIds.includes(a.id)));
        card.innerHTML=`<div class="hub-art">${icon('lock')}</div><header><span>${icon('lock')}${t('v3.private')}</span>${action('pin',s.favorite?'star':'star_border',L('stars'))}</header>
          <h3>${esc(s.name)}</h3><span class="hub-game">${esc(valid?gameLabel(s.link):L('badInvite'))}</span>
          <div class="hub-ties">${members.slice(0,4).map(face).join('')}<span>${esc(groups.map(p=>p.name).join(' · ')||L('ties',{n:members.length}))}</span></div>
          <footer><button class="btn btn-primary" data-do="join" ${valid?'':'disabled'}>${icon('play_arrow')}${L('enter')}</button>${action('bind','link',L('bind'))}${action('edit','edit',L('editServer'))}${action('copy','content_copy',t('priv.copyLink'))}${action('remove','delete_outline',t('priv.remove'))}</footer>`;
        card.onclick=e=>{
          const key=e.target.closest('[data-do]')?.dataset.do;
          if(key==='pin')saveLibrary(_savedServers().map(item=>item===s?{...s,favorite:!s.favorite}:item));
          if(key==='edit')editInvite(s);
          if(key==='join'&&valid)join(s.link,s.name);
          if(key==='bind'&&valid)join(s.link,s.name,true);
          if(key==='copy')copy(s.link);
          if(key==='remove')confirmAction(L('remove',{name:s.name,groups:groups.map(p=>p.name).join(', ')||'—'}),()=>saveLibrary(_savedServers().filter(item=>item!==s)));
        };
        list.append(card);
        if(valid)artwork(card,s.link,true);
      }
    }
    cards();
  }
  async function copy(value){
    try{await navigator.clipboard.writeText(String(value));toast(L('copied'),'ok')}
    catch{toast(L('copyFail'),'err')}
  }
  function join(target,title,bind=false,selected=''){
    const d=destination(target);
    if(['invalid','personal'].includes(d.kind))return toast(L('invalid'),'err');
    const wrap=modal('hub-join',title,`<p>${L(bind?'bindHint':'oneTime')}</p>
      <select aria-label="${t('layout.group')}">${option('',L('pickAccounts'))}${packages.map(p=>option(p.id,p.name)).join('')}</select>
      <div class="join-list">${accounts.map(a=>`<label class="hub-option">${face(a)}<strong>${esc(name(a))}</strong><small>${esc(accountUiState(a).label)}</small><input type="checkbox" value="${esc(a.id)}" ${!bind&&!pending(a)?'disabled':''}></label>`).join('')}</div>
      <footer><button class="btn btn-ghost">${t('common.cancel')}</button><button class="btn btn-primary">${L(bind?'bind':'play')}</button></footer>`);
    const group=wrap.querySelector('select'),fields=[...wrap.querySelectorAll('input')],button=wrap.querySelector('.btn-primary');
    const ids=()=>fields.filter(f=>f.checked&&!f.disabled).map(f=>f.value);
    function validate(){button.disabled=!ids().length;button.textContent=L(bind?'bind':'play')+' · '+ids().length}
    group.onchange=()=>{
      const p=packages.find(g=>g.id===group.value);
      for(const field of fields)field.checked=!field.disabled&&!!p?.accountIds.includes(field.value);
      validate();
    };
    for(const field of fields){
      field.checked=!field.disabled&&field.value===selected;
      field.onchange=()=>{group.value='';validate()};
    }
    validate();
    wrap.querySelector('footer .btn-ghost').onclick=()=>closeModal(wrap.id);
    button.onclick=async()=>{
      const groupChoice=packages.find(g=>g.id===group.value);
      const chosen=ids();
      if(!chosen.length)return;
      if(bind){
        setBusy(button,true);
        if(groupChoice){
          if(await workspaceSaveGroup(groupChoice.id,{link:target,serverMode:'same'}))toast(t('common.saved'),'ok');
        }else{
          const result=await saveGameDestinations(chosen,target);
          render();
          toast(t('batch.gameSet',{ok:result.ok,total:chosen.length}),result.failed.length?'err':'ok');
        }
        closeModal(wrap.id);renderLibrary();
      }else{
        closeModal(wrap.id);
        const plan={id:groupChoice?.id||'library-'+crypto.randomUUID(),name:title,accountIds:chosen,launchOrder:groupChoice?.launchOrder,launchDelay:groupChoice?.launchDelay,link:target,transient:true};
        await groupRoute(plan);
      }
    };
  }

  const categoriesByTab={popular:'top-playing-now',trending:'top-rated',favorited:'top-earning'};
  const fmt=n=>Number.isFinite(n)?n.toLocaleString(_lang==='pt'?'pt-BR':'en-US',{notation:'compact',maximumFractionDigits:1}):'—';
  const gameKey=g=>String(_gameKey(g));
  const starredGame=g=>_favGames.has(_gameKey(g))||_favGames.has(gameKey(g));
  const like=(up,down)=>up+down>0?Math.round(100*up/(up+down))+'%':'—';
  const view=()=>$('game-view');
  const active=()=>$('page-charts').classList.contains('active');
  let request=0,detail=0,debounce,games=[],lastQuery='',savedPosition=0;
  function listRead(key){
    try{const data=JSON.parse(localStorage.getItem('knt-'+key)||'[]');return Array.isArray(data)?data:[]}catch{return []}
  }
  function remember(key,g){
    const {placeId,universeId,name,playerCount,thumbUrl,likes}=g;
    const others=listRead(key).filter(item=>gameKey(item)!==gameKey(g));
    if(key==='recent'||starredGame(g))others.unshift({placeId,universeId,name,playerCount,thumbUrl,likes});
    try{localStorage.setItem('knt-'+key,JSON.stringify(key==='recent'?others.slice(0,30):others))}catch{}
  }
  function feature(grid,g){
    const banner=grid.firstElementChild;
    media(g.universeId).then(urls=>{
      if(!banner.isConnected||!urls.length)return;
      banner.querySelector('.hub-art').innerHTML=picture(urls[0]);
    });
  }
  function paintGames(){
    const grid=$('charts-grid');
    const ranked=!!categoriesByTab[chartTab]&&!lastQuery;
    $('charts-loading').style.display='none';
    $('charts-empty').style.display='none';
    grid.style.display='grid';
    grid.innerHTML=games.map((g,i)=>{
      const hero=ranked&&!i;
      return `<article class="game-tile ${hero?'game-feature':''}">
        <button class="open-game" data-index="${i}" title="${esc(g.name)}"><div class="hub-art">${picture(g.thumbUrl)||icon('sports_esports')}</div>
        <div class="tile-copy">${ranked?`<small>#${i+1} ${hero?esc($('ctab-'+chartTab).textContent):''}</small>`:''}
        <strong>${esc(g.name||'—')}</strong><div class="hub-counts">${icon('people')}${fmt(g.playerCount)} ${icon('thumb_up')}${g.likes||'—'}</div>
        ${hero?`<b>${L('view')}${icon('arrow_forward')}</b>`:''}</div></button>
        <button class="hub-star" data-star="${i}" aria-pressed="${starredGame(g)}" aria-label="${L('stars')}">${icon('star')}</button></article>`;
    }).join('')||`<div class="hub-empty">${icon('search')}${L('notFound')}</div>`;
    if(ranked&&games.length)feature(grid,games[0]);
    grid.onclick=e=>{
      const btn=e.target.closest('button');
      if(!btn)return;
      if(btn.dataset.index!=null)return showGame(games[btn.dataset.index]);
      const g=games[btn.dataset.star];
      if(!g)return;
      if(starredGame(g)){_favGames.delete(_gameKey(g));_favGames.delete(gameKey(g))}
      else _favGames.add(_gameKey(g));
      saveFavGames();remember('stars',g);
      if(chartTab==='stars'&&!lastQuery){games=games.filter(starredGame);paintGames()}
      else btn.setAttribute('aria-pressed',String(starredGame(g)));
    };
  }
  async function browse(tab=chartTab,query='',refresh=false){
    clearTimeout(debounce);
    const seq=++request;
    chartTab=tab;lastQuery=query.trim();
    hideGame();
    const button=$('ctab-'+tab);
    for(const b of $('page-charts').querySelectorAll('.tab-btn'))b.classList.toggle('active',b===button);
    positionTabSlider(button.closest('.tab-bar'));
    $('chart-search').value=query;
    $('page-charts').querySelector('.chart-search-wrap').style.display=tab==='private'?'none':'';
    $('charts-private').style.display=tab==='private'?'':'none';
    $('charts-grid').style.display=$('charts-empty').style.display=$('charts-loading').style.display='none';
    $('page-charts').querySelector('.charts-scroll').scrollTop=0;
    if(tab==='private')return renderLibrary();
    $('charts-loading').style.display='flex';
    try{
      let result;
      if(lastQuery){
        if(/^[1-9]\d*$/.test(lastQuery)){
          const id=lastQuery;
          await loadPkgCover('hub',id);
          const meta=_pkgPlaceCache[id];
          result=meta?.name?[{placeId:id,universeId:meta.universeId,name:meta.name,thumbUrl:_pkgCoverCache[id]}]:[];
        }else result=await searchRobloxGames(lastQuery);
      }else if(tab==='recent')result=listRead('recent');
      else if(tab==='stars'){
        const pool=[...listRead('stars'),...listRead('recent'),...Object.values(allCharts).flat()];
        result=Array.from(new Map(pool.filter(starredGame).map(g=>[gameKey(g),g])).values());
      }else{
        const sort=categoriesByTab[tab];
        if(refresh)_gameRequestCache.delete('sort:'+sort);
        result=await fetchRobloxGames(sort);
        allCharts[tab]=result;
      }
      if(seq!==request||!active())return;
      games=result.filter(g=>/^[1-9]\d*$/.test(g.placeId));
      paintGames();
    }catch{
      if(seq!==request)return;
      $('charts-loading').style.display='none';$('charts-empty').style.display='flex';
    }
  }
  function search(value){
    clearTimeout(debounce);++request;
    debounce=setTimeout(()=>browse(chartTab,value),value?360:0);
  }
  function hideGame(){
    ++detail;
    if(!view()||view().hidden)return;
    view().hidden=true;view().replaceChildren();
    $('page-charts').classList.remove('with-game');
    $('page-charts').querySelector('.charts-scroll').scrollTop=savedPosition;
  }
  function leave(){
    ++request;clearTimeout(debounce);hideGame();
    $('charts-grid').replaceChildren();
    $('charts-private').replaceChildren();
  }
  async function showGame(g){
    if(!g)return;
    const seq=++detail;
    savedPosition=$('page-charts').querySelector('.charts-scroll').scrollTop;
    remember('recent',g);
    const place=String(g.placeId),uid=g.universeId;
    const linkedAccounts=accounts.filter(a=>String(placeFor(a.gameTarget))===place);
    const groups=packages.filter(p=>String(placeFor(p.link))===place);
    $('page-charts').classList.add('with-game');
    const panel=view();
    panel.hidden=false;
    panel.innerHTML=`<div class="game-inner"><button class="btn btn-ghost" id="gv-back">${icon('arrow_back')}${t('charts.title')}</button>
      <div class="game-main"><div><div class="game-image">${picture(g.thumbUrl)||icon('sports_esports')}</div><div class="gallery"></div></div>
      <div class="game-copy"><small>${L('experience')}</small><h1>${esc(g.name)}</h1><p id="gv-creator"></p>
        <div class="game-play"><button class="btn btn-primary">${icon('play_arrow')}${L('play')}</button><select aria-label="${t('layout.account')}">${option('',L('choose'))+accounts.filter(pending).map(a=>option(a.id,name(a))).join('')}</select></div>
        <div id="gv-rating">${icon('thumb_up')} ${g.likes||'—'}</div>
        <div class="game-links"><button class="btn btn-ghost" id="gv-copy">${icon('content_copy')}${L('copyId')}</button>
        <button class="btn btn-ghost" id="gv-external">${icon('open_in_new')}Roblox</button>
        <button class="btn btn-ghost" id="gv-servers">${icon('dns')}${L('servers')}</button></div>
        <div class="game-related"><strong>${L('linked')}</strong><div>${linkedAccounts.map(a=>face(a)).join('')}${esc(linkedAccounts.map(a=>name(a)+(_launchedIds.has(a.id)?' • '+t('accounts.launched'):'')).join(', ')||'—')}</div>
        <div>${groups.map(p=>`<button class="btn btn-ghost" data-group="${esc(p.id)}">${icon('groups')}${esc(p.name)}</button>`).join('')}</div></div>
      </div></div>
      <div class="game-stats"></div><details id="gv-about"><summary>${L('about')}</summary><p>—</p></details>
      <section id="gv-browser"></section></div>`;
    panel.scrollTop=0;
    $('gv-back').onclick=hideGame;
    $('gv-copy').onclick=()=>copy(place);
    $('gv-external').onclick=()=>api.openExternal('https://www.roblox.com/games/'+place);
    $('gv-servers').onclick=()=>$('gv-browser').scrollIntoView({block:'start'});
    panel.querySelector('.game-play button').onclick=()=>join(place,g.name,false,panel.querySelector('.game-play select').value);
    panel.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>{_workspaceGroup=b.dataset.group;_pkgQuery='';_pkgFilter='all';goTo('packages')});
    const current=()=>seq===detail&&active();
    function stats(data){
      const date=s=>s&&Number.isFinite(Date.parse(s))?new Date(s).toLocaleDateString(_lang):'—';
      const fields=[['online',fmt(data.playing??g.playerCount)],['stars',fmt(data.favoritedCount??data.favoritesCount)],['visits',fmt(data.visits)],['capacity',data.maxPlayers],['genre',data.genre_l1||data.genre],['created',date(data.created)],['updated',date(data.updated)]];
      panel.querySelector('.game-stats').innerHTML=fields.map(([key,value])=>`<div><small>${L(key)}</small><strong>${esc(value??'—')}</strong></div>`).join('');
    }
    stats({});
    serverBrowser(g,current);
    if(!/^\d+$/.test(uid))return;
    media(uid).then(images=>{
      if(!current()||!images.length)return;
      const gallery=panel.querySelector('.gallery');
      gallery.innerHTML=images.map((url,i)=>`<button aria-label="${i+1}">${picture(url)}</button>`).join('');
      [...gallery.children].forEach((btn,i)=>btn.onclick=()=>{
        panel.querySelector('.game-image').innerHTML=picture(images[i]);
        for(const b of gallery.children)b.classList.toggle('active',b===btn);
      });
      gallery.firstChild.click();
    });
    const info=path=>cachedGameRequest(path+uid,async()=>{
      const r=await api.robloxGet('https://games.roblox.com/v1/games'+path+'?universeIds='+uid);
      if(!r?.ok)throw Error();
      return r.data.data.find(item=>String(item.id)===String(uid));
    });
    info('').then(data=>{
      if(!data||!current())return;
      stats(data);$('gv-creator').textContent=data.creator?.name||'';
      $('gv-about').querySelector('p').textContent=data.description||'—';
    }).catch(()=>{});
    info('/votes').then(data=>{
      if(!data||!current())return;
      const ratio=like(data.upVotes,data.downVotes);
      $('gv-rating').innerHTML=`${icon('thumb_up')}${fmt(data.upVotes)}<meter value="${parseInt(ratio)||0}" max="100"></meter>${ratio}　${fmt(data.downVotes)}${icon('thumb_down')}`;
    }).catch(()=>{});
  }
  function roomQuery(place,sort,hide,cursor){
    const order=sort==='high'?'Desc':'Asc';
    return 'https://games.roblox.com/v1/games/'+place+'/servers/Public?limit=100&sortOrder='+order+
      '&excludeFullGames='+hide+(cursor?'&cursor='+encodeURIComponent(cursor):'');
  }
  function serverBrowser(game,current){
    const place=String(game.placeId),browser=$('gv-browser');
    let mode='public',revision=0,offset=0,servers=null;
    browser.innerHTML=`<div class="server-bar"><h2>${L('servers')}</h2>
      <button class="btn btn-ghost" data-tab="public">${L('public')}</button>
      <button class="btn btn-ghost" data-tab="private">${t('charts.private')}</button>
      <select aria-label="${t('srv.sortBy')}">${option('high',t('srv.sortMost'))+option('low',t('srv.sortLeast'))+option('ping',t('srv.sortPing'))}</select>
      <label><input type="checkbox" checked>${t('srv.hideFull')}</label>${action('refresh','refresh',t('srv.refresh'))}</div><div class="room-list"></div>`;
    const list=browser.lastChild,sort=browser.querySelector('select'),hide=browser.querySelector('input');
    async function load(force=false){
      const rev=++revision;
      const valid=()=>rev===revision&&current();
      browser.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===mode)));
      browser.dataset.mode=mode;
      if(mode==='private'){
        const saved=_savedServers().filter(s=>destination(s.link).kind==='private'&&placeFor(s.link)===place);
        list.innerHTML=`<div class="private-intro">${L('linkedInvites')}<button class="btn btn-ghost">${icon('add')}${L('newServer')}</button></div>`+
          saved.map(s=>`<div class="hub-option">${icon('lock')}<strong>${esc(s.name)}</strong><button class="btn btn-primary">${L('enter')}</button></div>`).join('');
        list.querySelector('button').onclick=()=>{editInvite(null,place,game.name);$('hub-invite').addEventListener('knt:dialog-closed',()=>{if(valid())load()},{once:true})};
        list.querySelectorAll('.hub-option button').forEach((b,i)=>b.onclick=()=>join(saved[i].link,saved[i].name));
        return;
      }
      if(force || !servers)servers={cursor:'',rows:new Map(),seen:new Set()};
      const batch=servers;
      if(batch.rows.size<offset+10 && !batch.seen.has(batch.cursor)){
        list.innerHTML='<p>'+t('charts.loading')+'</p>';
        try{
          while(!batch.seen.has(batch.cursor) && batch.seen.size<12){
            const cursor=batch.cursor;
            const reply=await api.robloxGet(roomQuery(place,sort.value,hide.checked,cursor));
            if(!valid())return;
            if(!reply?.ok||!Array.isArray(reply.data?.data))throw Error();
            batch.seen.add(cursor);
            for(const item of reply.data.data){
              if(_srvHasSlots(item,hide.checked?1:0))batch.rows.set(item.id,item);
            }
            batch.cursor=reply.data.nextPageCursor||'';
            if(batch.rows.size>=offset+10 || !batch.cursor)break;
          }
        }catch{if(valid())list.textContent=t('srv.refreshFail');return}
      }
      const sorted=[...batch.rows.values()];
      if(sort.value==='ping')sorted.sort((a,b)=>(a.ping??Infinity)-(b.ping??Infinity));
      else sorted.sort((a,b)=>(a.playing-b.playing)*(sort.value==='high'?-1:1));
      const more=sort.value!=='ping' && batch.cursor && !batch.seen.has(batch.cursor) && batch.seen.size<12;
      if(!sorted.length){list.textContent=L('noServers');return}
      if(offset>=sorted.length)offset=Math.floor((sorted.length-1)/10)*10;
      const page=sorted.slice(offset,offset+10);
      const requests=[];
      list.innerHTML=`<div class="room-row room-head"><span>Job ID</span><span>${t('srv.players')}</span><span>Ping</span><span>FPS</span></div>`+
        page.map((s,index)=>{
          const faces=(s.playerTokens||[]).slice(0,3).map(ref=>`<i data-face="${requests.push(ref)-1}"></i>`).join('');
          return `<div class="room-row"><strong title="${esc(s.id)}">${esc(s.id.slice(0,8))}…${esc(s.id.slice(-4))}</strong>
            <div class="occupancy"><div>${faces}</div><progress max="${s.maxPlayers}" value="${s.playing}"></progress>${s.playing}/${s.maxPlayers}</div>
            <span>${Number.isFinite(s.ping)?s.ping+' ms':'—'}</span><span>${Number.isFinite(s.fps)?s.fps.toFixed(1):'—'}</span>
            <div>${action('copy','content_copy',L('copyJob'))}<button class="btn btn-primary" data-room="${index}" ${s.playing>=s.maxPlayers?'disabled':''}>${L('enter')}</button></div></div>`;
        }).join('')+`<footer>${action('prev','chevron_left',L('prev'))}${offset+1}–${offset+page.length} / ${sorted.length}${action('next','chevron_right',L('next'))}</footer>`;
      list.querySelectorAll('[data-room]').forEach((b,i)=>{
        b.onclick=()=>join(place+':'+page[i].id,game.name+' · '+page[i].id.slice(0,8));
        b.previousElementSibling.onclick=()=>copy(page[i].id);
      });
      const [prev,next]=list.querySelectorAll('footer button');
      prev.disabled=!offset;next.disabled=!more&&offset+10>=sorted.length;
      prev.onclick=()=>{offset-=10;load()};next.onclick=()=>{offset+=10;load()};
      if(requests.length)try{
        const urls=await api.serverPortraits(requests);
        if(valid())list.querySelectorAll('[data-face]').forEach(el=>el.innerHTML=picture(urls[el.dataset.face]));
      }catch{}
    }
    const refresh=()=>{offset=0;load(true)};
    browser.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{mode=b.dataset.tab;refresh()});
    browser.querySelector('[data-do=refresh]').onclick=refresh;
    sort.onchange=refresh;hide.onchange=refresh;
    refresh();
  }


  return {mountGroup,catalog,updateProgress,renderLibrary,savedSelect,browse,leave,search,like,refresh:()=>browse(chartTab,lastQuery,true)};
})();
