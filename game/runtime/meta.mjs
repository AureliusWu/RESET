import { CGS } from './archive-data.mjs';
const META_KEY = 'reset:meta:v1';
const STORY_VERSION = 'reset-v1.3.2';
// 1.3.2 keeps the same canonical scenes and save shape as the immutable 1.3.1
// release. Persist the compatible story identity so a verified Pages rollback
// can still read new quick saves, manual slots and exported backups.
const SAVE_STORY_VERSION = 'reset-v1.3.1';
const LEGACY_VERSIONS = new Set(['reset-v1.0.0','reset-v1.0.1','reset-v1.1.0','reset-v1.2.0-dev','reset-v1.2.0-rc.1','reset-v1.2.0-rc.2','reset-v1.2.0','reset-v1.2.1-dev','reset-v1.2.1','reset-v1.2.2','reset-v1.2.3','reset-v1.3.0',SAVE_STORY_VERSION]);
const CG_IDS = new Set(CGS.map(cg => cg.id));
export const IRREVERSIBLE_SCENES = Object.freeze(['c6_no_save','c6_walk_forward','c6_escape','c6_echo_goodbye','c6_last_door','c7_morning','c7_after','c7_linwan','c7_credits']);
const IRREVERSIBLE = new Set(IRREVERSIBLE_SCENES);
function readMeta(){try{const v=JSON.parse(localStorage.getItem(META_KEY)||'{}');return v&&typeof v==='object'?v:{}}catch{return{}}}
function writeMeta(v){try{localStorage.setItem(META_KEY,JSON.stringify(v))}catch{}}
export function mountMetaBridge(game){
  const session=game.session, meta=readMeta();
  meta.loads=Number(meta.loads)||0; meta.endings=Array.isArray(meta.endings)?meta.endings:[];
  meta.cgs=Array.isArray(meta.cgs)?meta.cgs.filter(id=>CG_IDS.has(id)):[];
  let disposed=false,lastVisit=-1,lastEnding='';
  const locked=()=>IRREVERSIBLE.has(session.getView().frame.sceneId);
  const finished=()=>{const v=session.getView();return v.ready&&v.frame.ending==='true-end'};
  const message='这一段时间不可逆，无法保存或回退。';
  const originals=new Map();
  for(const name of ['save','restore','restart','reread']){
    const original=session[name], own=Object.getOwnPropertyDescriptor(session,name);
    const guarded=function(...args){
      if(locked()&&!(name==='restart'&&finished())){
        const status=document.querySelector('.vn-status');if(status)status.textContent=message;
        if(name==='save'||name==='restore')throw new Error(message);
        return false;
      }
      if(name==='restore'&&args[0]?.schema===1&&args[0]?.game==='reset'&&LEGACY_VERSIONS.has(args[0]?.state?.storyVersion)){
        args[0]={...args[0],state:{...args[0].state,storyVersion:STORY_VERSION}};
      }
      const result=original.apply(session,args);
      if(name==='save'&&result?.schema===1&&result.game==='reset'&&result.state?.storyVersion===STORY_VERSION){
        return {...result,state:{...result.state,storyVersion:SAVE_STORY_VERSION}};
      }
      return result;
    };
    originals.set(name,{own,guarded});session[name]=guarded;
  }
  const style=document.createElement('style');
  style.textContent='.vn-engine[data-irreversible="true"] .vn-backup{display:none}.vn-engine[data-irreversible="true"] .vn-record{cursor:default}';
  document.head.appendChild(style);
  function sync(){
    if(disposed)return;
    const view=session.getView(), frame=view.frame;
    if(view.visit!==lastVisit){
      lastVisit=view.visit;
      if(view.reason==='restore'){meta.loads++;writeMeta(meta)}
    }
    if(view.ready&&frame.ending&&frame.ending!==lastEnding){
      lastEnding=frame.ending;
      if(!meta.endings.includes(frame.ending)){meta.endings.push(frame.ending);writeMeta(meta)}
      if(frame.ending==='true-end'){meta.trueEnd=true;writeMeta(meta)}
    }
    const cg=frame.stage?.cg;
    if(view.ready&&CG_IDS.has(cg)&&!meta.cgs.includes(cg)){meta.cgs.push(cg);writeMeta(meta)}
    const irreversible=locked();
    const host=document.querySelector('.vn-engine');
    if(host)host.dataset.irreversible=String(irreversible);
    for(const id of ['save','load','restart']){
      const button=document.querySelector(`.vn-toolbar [data-control="${id}"]`);
      const blocked=irreversible&&!(id==='restart'&&finished());
      if(button){button.disabled=blocked||view.paused;button.hidden=blocked;button.setAttribute('aria-hidden',String(blocked));}
    }
    if(irreversible){
      const status=document.querySelector('.vn-status');
      if(status&&!status.textContent)status.textContent='这一段时间不会再被保存。历史记录仍可阅读，无法回退。';
    }
    document.title=meta.trueEnd?'回留 · 明天见':meta.loads>0?`回留 · 读取 ${meta.loads}`:'回留 / RESET';
  }
  const unsubscribe=session.subscribe(sync);sync();
  return{meta,dispose(){
    disposed=true;unsubscribe();style.remove();
    for(const [name,{own,guarded}] of originals)if(session[name]===guarded){if(own)Object.defineProperty(session,name,own);else delete session[name]}
  }};
}
