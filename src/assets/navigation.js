// Local view preferences and page search. Use the existing buttons for navigation.
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const rail = byId('sidebar');
  const toggle = byId('rail-toggle');
  const trigger = byId('jump-open');
  const tip = byId('rail-tip');
  const dialog = byId('m-jump');
  const input = byId('jump-input');
  const list = byId('jump-list');
  const preference = 'knt_sidebar_compact';

  function compactMode(compact) {
    rail.classList.toggle('rail-compact',compact);
    toggle.setAttribute('aria-expanded',String(!compact));
    const key = compact ? 'nav.expand' : 'nav.collapse';
    toggle.dataset.i18nTitle = toggle.dataset.i18nAria = key;
    toggle.title = t(key);
    toggle.setAttribute('aria-label',toggle.title);
    tip.hidden = true;
  }
  let compact = false;
  try { compact = localStorage.getItem(preference) === '1'; } catch {}
  compactMode(compact);
  toggle.addEventListener('click',()=>{
    const next = !rail.classList.contains('rail-compact');
    compactMode(next);
    try { localStorage.setItem(preference,next ? '1' : '0'); } catch {}
  });

  // A single floating label avoids clipping inside the scrolling rail.
  const hideTip = () => { tip.hidden = true; };
  for (const item of rail.querySelectorAll('.nav-item,#jump-open,#nav-kill,.sb-saved,.sb-afk')) {
    const showTip = () => {
      if (!rail.classList.contains('rail-compact')) return;
      const box = item.getBoundingClientRect();
      const saved = item.querySelector('.sb-saved-text');
      tip.textContent = saved ? [...saved.children].map(el=>el.textContent).join(' · ')
        : item === trigger ? t('nav.find')+' · Ctrl K' : item.querySelector('[data-i18n]')?.textContent;
      tip.style.left = rail.getBoundingClientRect().right+6+'px';
      tip.style.top = Math.max(24,Math.min(innerHeight-24,box.top+box.height/2))+'px';
      tip.hidden = false;
    };
    item.addEventListener('pointerenter',showTip);
    item.addEventListener('focusin',showTip);
    for (const event of ['pointerleave','focusout','click']) item.addEventListener(event,hideTip);
  }
  rail.addEventListener('scroll',hideTip,{passive:true});
  window.addEventListener('resize',hideTip);

  function normalize(text) {
    return text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  }
  function destinations() {
    const nodes = document.querySelectorAll('#rail-links .nav-item,.tools-workspace .tool-link,.settings-navigation .tab-btn');
    return [...nodes].map(button=>{
      const setting = button.id.startsWith('stab-');
      const tool = button.classList.contains('tool-link');
      const label = setting ? button.textContent.trim() : button.querySelector('[data-i18n]').textContent;
      const section = setting ? t('nav.settings') : tool ? t('layout.tools') : '';
      const icon = setting ? byId('nav-settings').querySelector('svg') : button.querySelector('svg,.material-icons-round');
      return {button,label,section,icon,search:normalize(label+' '+section)};
    });
  }
  let pages = [], matches = [], selected = -1;
  function highlight(index) {
    list.children[selected]?.setAttribute('aria-selected','false');
    selected = index;
    const row = list.children[index];
    if (!row) { input.removeAttribute('aria-activedescendant'); return; }
    row.setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',row.id);
    row.scrollIntoView({block:'nearest'});
  }
  function renderMatches() {
    const query = normalize(input.value);
    matches = pages.filter(page=>query.split(/\s+/).every(word=>page.search.includes(word)));
    if (query) matches.sort((a,b)=>Number(normalize(b.label).startsWith(query))-Number(normalize(a.label).startsWith(query)));
    const rows = matches.map((page,i)=>{
      const row = document.createElement('div');
      row.setAttribute('role','option');
      row.setAttribute('aria-selected','false');
      row.id = 'jump-option-'+i;
      const section = document.createElement('small');
      section.textContent = page.section;
      row.append(page.icon.cloneNode(true),document.createTextNode(page.label),section);
      row.addEventListener('click',()=>visit(page));
      return row;
    });
    list.replaceChildren(...rows);
    byId('jump-empty').hidden = matches.length > 0;
    list.scrollTop = 0;
    highlight(matches.length ? 0 : -1);
  }
  function visit(page) {
    if (!page) return;
    closeModal(dialog.id);
    if (page.button.id.startsWith('stab-')) byId('nav-settings').click();
    page.button.click();
    hideTip();
  }
  function openSearch() {
    if (KntUi.top() || document.querySelector('.overlay.open,#boot-cover:not(.hide)')) return;
    hideTip();
    pages = destinations();
    input.value = '';
    openModal(dialog.id);
    renderMatches();
    input.focus({preventScroll:true});
  }
  trigger.addEventListener('click',openSearch);
  input.addEventListener('input',renderMatches);
  input.addEventListener('keydown',event=>{
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      visit(matches[selected]);
    } else if (['ArrowDown','ArrowUp'].includes(event.key) && matches.length) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      highlight((selected+step+matches.length)%matches.length);
    }
  });
  dialog.addEventListener('keydown',event=>{
    if (event.key === 'Escape') {
      event.stopPropagation();
      closeModal(dialog.id);
    }
  });
  document.addEventListener('keydown',event=>{
    if (event.key === 'Escape') hideTip();
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return;
    event.preventDefault();
    if (!event.repeat) openSearch();
  });
})();
