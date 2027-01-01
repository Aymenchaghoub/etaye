/* Local design navigation only. Never treat this as server authorization or persistence. */
(() => {
  const siteRoot = new URL('./', location.href);
  const params = new URLSearchParams(location.search);
  const family = location.pathname.split('/').pop().split('.')[0];
  const state = params.get('state');
  const template = [...document.querySelectorAll('body > template')].find(t=>t.id===state) || document.querySelector('template');
  const slug = template.id;
  const current = family+'/'+slug;
  const route = id => id.replace('/', '.html?state=');
  document.documentElement.dataset.theme = params.get('theme')==='sombre'?'sombre':'clair';
  document.body.dataset.family=family;
  if (template.dataset.safeReturn) document.body.dataset.safeReturn=template.dataset.safeReturn;
  document.body.append(template.content.cloneNode(true));
  document.querySelectorAll('body > template').forEach(t=>t.remove());
  document.addEventListener('submit',e=>e.preventDefault());
  const local = url => url.href.startsWith(siteRoot.href) && /^[SIPM]-\d{2}\.html$/.test(url.pathname.split('/').pop());
  const themed = url => {
    if (params.get('theme')==='sombre') url.searchParams.set('theme','sombre');
    return url;
  };
  document.querySelectorAll('a[href]').forEach(a=>{
    if (a.getAttribute('href').startsWith('#')) return;
    const url=new URL(a.href);
    if(local(url)) a.href=themed(url).href;
  });
  document.querySelectorAll('.etaye-top').forEach(top=>{
    const nav=top.querySelector('nav');
    if(!nav)return;
    const tabs=document.createElement('nav');
    tabs.className='quick';
    tabs.setAttribute('aria-label','Accès rapides');
    const items=[...nav.querySelectorAll('a')];
    const main=items.slice(0,3);
    const active=items.find(a=>a.hasAttribute('aria-current'));
    if(active && !main.includes(active))main[2]=active;
    for(const a of main)tabs.append(a.cloneNode(true));
    top.insertBefore(tabs,nav);
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){
      const menu=document.querySelector('.etaye-nav[data-open="true"]');
      if(menu){menu.dataset.open='false';const button=document.querySelector('[data-menu]');button.setAttribute('aria-expanded','false');button.focus()}
    }
  });
  document.addEventListener('click',e=>{
    if(e.target.closest('.etaye-nav,[data-menu]'))return;
    document.querySelectorAll('.etaye-nav[data-open="true"]').forEach(n=>n.dataset.open='false');
    document.querySelectorAll('[data-menu]').forEach(n=>n.setAttribute('aria-expanded','false'));
  });
  const safeReturn = () => {
    const value = params.get('return');
    if (!value) return null;
    let url;
    try { url = new URL(value, location.href); } catch { return null; }
    return local(url) ? url : null;
  };
  const currentTarget = url => '/'+url.pathname.split('/').pop().split('.')[0]+'/'+url.searchParams.get('state');
  const go = (target) => {
    const url = new URL(target, location.href);
    if (!local(url)) return;
    themed(url);
    if (/\/I-09\/source-|\/S-29\/extrait-/.test(currentTarget(url))) {
      url.searchParams.set('return', location.href);
      if (document.activeElement.id) url.searchParams.set('focus', document.activeElement.id);
    }
    location.assign(url.href);
  };
  if (params.has('journey')) {
    const journey=journeys.find(j=>j.id===params.get('journey'));
    const step=Number(params.get('step'));
    if (journey && Number.isInteger(step) && step>=0 && step<journey.steps.length && journey.steps[step]===current) {
      const nav=document.createElement('nav');nav.className='guided-design';nav.setAttribute('aria-label','Parcours de conception');
      const title=document.createElement('strong');title.textContent=journey.title+' · étape '+(step+1)+' / '+journey.steps.length;nav.append(title);
      const details=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Contexte du scénario';details.append(summary);const description=document.createElement('p');description.textContent=journey.scenario;details.append(description);nav.append(details);
      const links=document.createElement('div');
      for (const [offset,label] of [[-1,'Étape précédente'],[1,'Étape suivante']]) {
        const index=step+offset;if(index<0||index>=journey.steps.length)continue;
        const a=document.createElement('a');a.textContent=label;a.href=route(journey.steps[index])+'&journey='+journey.id+'&step='+index;links.append(a);
      }
      const exit=document.createElement('a');exit.textContent='Tous les parcours';exit.href='../index.html#parcours';links.append(exit);nav.append(links);
      document.body.prepend(nav);
      if (!dialogElementExists()) nav.querySelector('a')?.focus();
    }
  }
  function dialogElementExists() { return Boolean(document.querySelector('[role="dialog"],[role="alertdialog"]')); }
  const notify = (text) => {
    document.querySelector('.prototype-notice')?.remove();
    const box = document.createElement('div'); box.className='prototype-notice'; box.setAttribute('role','status');
    const message=document.createElement('span');message.textContent=text;box.append(message);
    const close=document.createElement('button');close.textContent='Fermer';close.type='button';close.addEventListener('click',()=>box.remove());box.append(close);document.body.append(box);
  };
  const openSource = (button) => {
    const source=document.getElementById(button.dataset.template);
    if(!source)return;
    // Keep the underlying editor alive in memory; no browser storage or fake save occurs.
    const old=document.querySelector('[data-source-preview]');old?.remove();
    const overlay=document.createElement('dialog');overlay.dataset.sourcePreview='';overlay.setAttribute('aria-label','Source datée');
    const close=document.createElement('button');close.type='button';close.textContent='Revenir à la phrase';
    const body=document.createElement('article');body.className='source-preview-body';body.append(source.content.cloneNode(true));
    close.addEventListener('click',()=>overlay.close());overlay.append(close,body);document.body.append(overlay);
    overlay.addEventListener('close',()=>{overlay.remove();button.focus();});overlay.showModal();close.focus();
  };
  const dialog=document.querySelector('[role="dialog"],[role="alertdialog"]');
  const closeDialog = () => {
    // Session recovery must never dismiss back into protected clinical content.
    if (family==='S-38') { go(route('S-02/connexion')); return; }
    const back=safeReturn();
    if (back) { if(params.get('focus'))back.searchParams.set('focus',params.get('focus'));go(back.href); return; }
    if(document.body.dataset.safeReturn){go(document.body.dataset.safeReturn);return;}
    const key=family;
    const fallback={'I-01':'S-31/equipe','I-02':'S-32/membre','I-03':'S-25/accueil','I-09':'S-09/claire','I-10':'S-14/jour','I-11':'S-16/claire','I-12':'S-16/claire','I-19':'S-39/options','I-22':'S-02/connexion','I-25':'S-34/admin'};
    go(route(fallback[key]||'S-23/validation'));
  };
  if (dialog) {
    const safe=dialog.querySelector('[data-close], input, textarea, select, button:not([disabled]), a[href]');
    safe?.focus();
    document.addEventListener('keydown',event=>{
      if(document.querySelector('dialog[data-source-preview][open]'))return;
      if (event.key==='Escape') { event.preventDefault();closeDialog(); }
      if (event.key==='Tab') {
        const nodes=[...dialog.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),textarea:not([disabled]),select:not([disabled])')].filter(x=>x.getClientRects().length);
        const first=nodes[0],last=nodes.at(-1);
        if (event.shiftKey && document.activeElement===first) {event.preventDefault();last?.focus();}
        if (!event.shiftKey && document.activeElement===last) {event.preventDefault();first?.focus();}
      }
    });
  }
  document.querySelectorAll('[data-next]').forEach((button,index)=>{
    button.id ||= 'prototype-action-'+index;
    button.addEventListener('click',()=>{
      if(button.dataset.source){openSource(button);return;}
      if(button.dataset.requiredFields){
        const missing=button.dataset.requiredFields.split(',').map(id=>document.getElementById(id)).find(field=>!field?.value.trim());
        if(missing){missing.setAttribute('aria-invalid','true');missing.focus();notify('Renseignez le motif avant de continuer.');return;}
      }
      if(button.closest('[role="dialog"]') && /I-16\//.test(current) && /Valider/.test(button.textContent)) {
        const attestation=document.querySelector('input[type="checkbox"]');
        if(attestation && !attestation.checked){notify('Relisez la version et ses sources, puis cochez l’attestation avant de valider.');attestation.focus();return;}
      }
      if(/I-18\/retrait/.test(current) && /Retirer/.test(button.textContent)) {
        const reason=document.getElementById('i18-motif');if(reason && !reason.value.trim()){reason.setAttribute('aria-invalid','true');reason.focus();notify('Indiquez le motif du retrait.');return;}
      }
      go(button.dataset.next);
    });
  });
  document.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',event=>{event.preventDefault();closeDialog();}));
  document.querySelectorAll('a[href]').forEach((anchor,index)=>{
    const target=new URL(anchor.href,location.href);
    if(anchor.hasAttribute('data-close') || !target.href.startsWith(siteRoot.href) || !/\/I-\d+\//.test(currentTarget(target))) return;
    anchor.id ||= 'prototype-link-'+index;
    anchor.addEventListener('click',event=>{
      event.preventDefault();target.searchParams.set('return',location.href);target.searchParams.set('focus',anchor.id);go(target.href);
    });
  });
  document.querySelectorAll('[data-menu]').forEach(button=>button.addEventListener('click',()=>{
    const menu=document.querySelector('.etaye-nav');if (!menu) return;
    const open=menu.dataset.open!=='true';menu.dataset.open=String(open);button.setAttribute('aria-expanded',String(open));
    if (open) menu.querySelector('a')?.focus();
  }));
  document.querySelectorAll('button:not([data-next]):not([data-close]):not([data-menu]):not([disabled])').forEach(button=>button.addEventListener('click',()=>{
    notify('Cette action secondaire est spécifiée dans la maquette. Elle ne déclenche aucun enregistrement dans ce prototype.');
  }));
  if(!dialog && params.get('focus'))document.getElementById(params.get('focus'))?.focus();
})();
