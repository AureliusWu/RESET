// Work-level stage polish; story identity and the independent engine stay intact.
export function mountExperienceBridge(game, project) {
  const host=game.renderer.element, session=game.session;
  const doc=host.ownerDocument??globalThis.document;
  const disposeTools=mountReadingTools(host);
  const heading=host.querySelector(".vn-scene-title");
  const scenes=new Map(project.scenes.map(scene=>[scene.id,scene]));
  const animations=new Set();let disposed=false, previous, observedVisit;
  function cancelAnimations() { for(const animation of animations)animation.cancel();animations.clear(); }
  function animate(selector, frames, duration) {
    const element=host.querySelector(selector);if(!element?.animate)return;
    const animation=element.animate(frames,{duration,easing:'ease-out'});animations.add(animation);
    animation.onfinish=animation.oncancel=()=>animations.delete(animation);
  }
  const visible = node => Boolean(node && !node.hidden && !node.disabled && (!node.getClientRects || node.getClientRects().length));
  const interactive = target => Boolean(target?.closest?.('button,a,input,textarea,select,label,[contenteditable="true"],[role="button"]'));
  function advanceDialogue() {
    if(disposed || host.querySelector('.reset-title-gate') || session.getView().paused)return false;
    const choice=[...(host.querySelectorAll?.('.vn-actions [data-action]')??[])].find(visible);
    if(choice)return false;
    const next=host.querySelector('[data-control="next"]');
    if(!next || next.disabled || typeof next.click!=='function')return false;
    next.click();return true;
  }
  function clickReading(event) {
    if(event.defaultPrevented || event.button>0 || interactive(event.target))return;
    advanceDialogue();
  }
  function keyAdvance(event) {
    if(event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey)return;
    if(event.key!=='Enter' && event.key!==' ' && event.code!=='Space')return;
    if(interactive(event.target))return;
    if(advanceDialogue()){event.preventDefault();event.stopPropagation();}
  }
  function sync() {
    if(disposed)return;
    const current=session.getView(), frame=current.frame, scene=scenes.get(frame.sceneId);
    const next={visit:current.visit,scene:frame.sceneId,portrait:frame.stage?.portrait,cg:frame.stage?.cg,background:frame.stage?.background};
    // A restore can enter a new visit while an archive/settings panel is still
    // paused. Retire effects from the old visit now, and retain the new visuals
    // until the panel closes and the typewriter is ready.
    if(observedVisit!==current.visit){cancelAnimations();observedVisit=current.visit;}
    if(['death-fifth','death-sixth'].includes(frame.ending)){const retry=host.querySelector('.vn-actions [data-action="@continue"]');if(retry)retry.textContent='重新尝试';}
    if (heading?.dataset && previous?.scene !== frame.sceneId) heading.dataset.time=scene?.time ?? '';
    host.dataset.story=String(frame.mode==='vn');
    host.dataset.world=String(scene?.location??'').startsWith('夜梧城')?'anomaly':'normal';
    host.dataset.reducedMotion=String(current.settings.reducedMotion);
    host.dataset.dialogAdvance=String(Boolean(host.querySelector('[data-control="next"]')) && !current.paused);
    if(current.settings.reducedMotion)cancelAnimations();
    else {
      for(const animation of animations){
        if(current.paused && animation.playState==='running')animation.pause();
        else if(!current.paused && animation.playState==='paused')animation.play();
      }
    }
    if(!current.settings.reducedMotion && previous && current.ready && !current.paused){
      // Portraits stay spatially stable between dialogue lines. A previous 6px
      // slide-in on every expression swap made the sprite visibly jump.
      if(host.dataset.direction!=='r1' && previous.background!==next.background)animate('.vn-background',[{opacity:.8},{opacity:1}],240);
      if(host.dataset.direction!=='r1' && previous.cg!==next.cg && next.cg)animate('.vn-cg',[{opacity:.65},{opacity:1}],260);
      if(previous.visit!==next.visit && current.reason==='restore')animate('.vn-reading',[{boxShadow:'inset 0 2px #9accc5'},{boxShadow:'inset 0 2px transparent'}],340);
    }
    // Don't consume a visual change during a typewriter's incomplete first frame.
    if((current.ready && !current.paused) || !previous)previous=next;
  }
  const unsubscribe=session.subscribe(sync);
  const reading=host.querySelector('.vn-reading');
  reading?.addEventListener?.('click',clickReading);
  doc?.addEventListener?.('keydown',keyAdvance,true);
  sync();
  return{dispose(){
    disposed=true;unsubscribe();cancelAnimations();disposeTools?.();
    if(heading?.dataset)delete heading.dataset.time;
    delete host.dataset.story;
    reading?.removeEventListener?.('click',clickReading);
    doc?.removeEventListener?.('keydown',keyAdvance,true);
    delete host.dataset.world;delete host.dataset.reducedMotion;delete host.dataset.dialogAdvance;
  }};
}

// Keep the engine's original buttons and listeners. Only the presentation and
// grouping belong to RESET; Meta still owns hidden/disabled/irreversible state.
const toolGlyphs = {
  auto: 'M8 5v14l12-7z M4 5v14',
  skip: 'M3 6v12l8-6z M12 6v12l8-6z M22 6v12',
  history: 'M3 5v5h5 M3.5 10a8.5 8.5 0 1 1 1 7 M12 7v5l3 2',
  save: 'M5 3h11l4 4v13H4V3z M8 3v6h8V3 M8 20v-7h8v7',
  load: 'M4 12V4h6l2 3h8v5 M3 11h18l-2 9H5z',
  slots: 'M4 4h16v6H4z M4 14h16v6H4z M10 7h4 M10 17h4',
  collection: 'M12 6C9 4 6 4 2 5v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14',
  sound: 'M4 9h4l5-5v16l-5-5H4z M16 8q4 4 0 8 M19 5q7 7 0 14',
  settings: 'M3 7h3m5 0h10M3 17h10m5 0h3 M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  hide: 'M3 3l18 18 M9 5.5Q16 3 22 12q-1 2-3 4 M6 7q-2 1.5-4 5 6 9 14 6 M9 10a3 3 0 0 0 5 4',
  fullscreen: 'M4 10V4h6 M14 4h6v6 M4 14v6h6 M14 20h6v-6',
  restart: 'M4 4v6h6 M4 10a8.5 8.5 0 1 1 1 7',
  more: 'M5 12h.2 M12 12h.2 M19 12h.2'
};

function mountReadingTools(host) {
  const doc = host.ownerDocument, rail = host.querySelector('.reset-toolbar-controls');
  if (!doc?.createElement || !rail) return;
  const toolbar = rail.parentElement, originals = [...rail.children];
  const compact = doc.defaultView.matchMedia('(max-width: 1100px), (max-height: 600px)');
  const utilities = doc.createElement('div'), extra = doc.createElement('div');
  const more = doc.createElement('button');
  utilities.className = 'reset-view-tools';
  extra.className = 'reset-more-tools';
  more.type = 'button';
  more.dataset.resetControl = 'more';
  more.textContent = '更多操作';
  more.setAttribute('aria-expanded', 'false');
  const short = {skip:'快进',save:'快存',load:'快读',slots:'存档',collection:'图鉴'};
  for (const button of [...originals, more]) {
    const id = button.dataset.control ?? button.dataset.resetControl;
    if (!toolGlyphs[id]) continue;
    const label = doc.createElement('span');
    label.textContent = button.textContent;
    button.setAttribute('aria-label', label.textContent);
    button.title = label.textContent;
    button.dataset.caption = short[id] ?? label.textContent;
    const svg = doc.createElementNS('http://www.w3.org/2000/svg','svg');
    const path = doc.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    path.setAttribute('d', toolGlyphs[id]);
    svg.append(path);
    button.replaceChildren(svg, label);
    if (['sound','settings'].includes(id)) utilities.append(button);
    if (['hide','fullscreen','restart'].includes(id)) extra.append(button);
  }
  rail.insertBefore(rail.querySelector('[data-control="history"]'), rail.querySelector('[data-control="save"]'));
  utilities.append(more, extra);
  toolbar.append(utilities);

  const isOpen = () => more.getAttribute('aria-expanded') === 'true';
  const close = () => more.setAttribute('aria-expanded', 'false');
  const toggle = () => more.setAttribute('aria-expanded', String(!isOpen()));
  const onPointer = event => {
    // Keep a pointer press from focusing the reading panel before click.
    if (isOpen() && event.target.closest('.vn-reading')) event.preventDefault();
  };
  const onClick = event => {
    if (!isOpen() || more.contains(event.target)) return;
    // A click on the reading surface dismisses the menu without losing a line.
    if (event.target.closest('.vn-reading')) {
      event.preventDefault();
      event.stopPropagation();
      more.focus({preventScroll:true});
    }
    close();
  };
  const onKey = event => {
    if (isOpen() && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      more.focus({preventScroll:true});
    }
  };
  const onFocus = event => {
    if (isOpen() && !utilities.contains(event.target)) close();
  };
  more.addEventListener('click',toggle);
  doc.addEventListener('pointerdown',onPointer,true);
  doc.addEventListener('click',onClick,true);
  doc.addEventListener('keydown',onKey,true);
  doc.addEventListener('focusin',onFocus);
  compact.addEventListener('change',close);
  return () => {
    doc.removeEventListener('pointerdown',onPointer,true);
    doc.removeEventListener('click',onClick,true);
    doc.removeEventListener('keydown',onKey,true);
    doc.removeEventListener('focusin',onFocus);
    compact.removeEventListener('change',close);
    for (const button of originals) {
      if (button.dataset.caption) {
        button.textContent = button.title;
        button.removeAttribute('title');
        button.removeAttribute('aria-label');
        delete button.dataset.caption;
      }
      rail.append(button);
    }
    utilities.remove();
  };
}
