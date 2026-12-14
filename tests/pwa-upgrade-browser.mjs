
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {verifySupportingPortraits} from './supporting-portraits-browser.mjs';

const OLD_VERSION='reset-v1.3.1';
const NEW_VERSION='reset-v1.3.2';
const OLD_ZIP_SHA256='b229a7ebe0f8c1796479764fdb3d8de69f9ab488b1659840a487c7b9fa0dc7ec';
const OLD_MANIFEST_SHA256='161af49fca70bcc013b58e81a37627bdc3712cf0707fb9358e348047cb8acce5';
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

async function verifyPublishedPredecessor(previous){
  assert.ok(process.env.RESET_PREVIOUS_WEB_ZIP,'RESET_PREVIOUS_WEB_ZIP must identify the immutable public v1.3.1 asset');
  assert.equal(sha256(await readFile(process.env.RESET_PREVIOUS_WEB_ZIP)),OLD_ZIP_SHA256,'Previous public Web ZIP digest mismatch');
  const manifestText=await readFile(resolve(previous,'build-manifest.json'));
  assert.equal(sha256(manifestText),OLD_MANIFEST_SHA256,'Previous extraction does not come from the verified public ZIP');
  const manifest=JSON.parse(manifestText);
  assert.equal(manifest.game,'reset');assert.equal(manifest.version,OLD_VERSION);
  for(const file of manifest.files){
    const path=resolve(previous,file.name);
    assert.ok(path.startsWith(previous+sep),'Invalid predecessor manifest path: '+file.name);
    const bytes=await readFile(path);
    assert.equal(bytes.length,file.size,file.name);
    assert.equal(sha256(bytes),file.sha256,file.name);
  }
  return manifest;
}

function playExactPublishedPath(createProject,project,base,witness){
  // Use only the validated route choices from the new path witness. The old
  // driver, scenario and stage create the entire old save without aliasing
  // the version on a new-format save.
  const {session}=createProject(project,base,{settings:{textDelayMs:0,reducedMotion:true}});
  const {sceneId,line,decisions}=witness.state;
  let used=0;
  try{
    const budget=project.scenes.reduce((n,scene)=>n+scene.lines.length+2,0);
    for(let i=0;i<budget;i++){
      const frame=session.getView().frame;
      if(frame.sceneId===sceneId&&frame.line===line&&used===decisions.length){
        const save=session.save();
        assert.equal(save.state.storyVersion,OLD_VERSION);
        return save;
      }
      if(frame.actions.length){
        const target=decisions[used];
        if(target?.sceneId===frame.sceneId&&frame.actions.some(a=>a.id===target.choiceId)){
          assert.equal(session.act(target.choiceId),true);used++;
        } else {
          assert.ok(frame.actions.some(a=>a.id==='@continue'),'Disallowed path while creating an old save: '+frame.sceneId);
          assert.equal(session.act('@continue'),true);
        }
      }else if(!session.next())break;
    }
    assert.fail('Cannot reproduce the old-package path: '+sceneId+'/'+line);
  }finally{session.dispose();}
}

export async function verifyPwaUpgrade({browser,dist,previous,fixtures,out,pass}) {
  const oldRoot=resolve(previous),newRoot=resolve(dist);
  const previousManifest=await verifyPublishedPredecessor(oldRoot);
  const previousProject=JSON.parse(await readFile(resolve(oldRoot,'project.json'),'utf8'));
  const nextManifest=JSON.parse(await readFile(resolve(newRoot,'build-manifest.json'),'utf8'));
  const nextProject=JSON.parse(await readFile(resolve(newRoot,'project.json'),'utf8'));
  assert.equal(nextProject.version,NEW_VERSION);assert.equal(nextManifest.version,NEW_VERSION);
  assert.equal(previousProject.version,OLD_VERSION);
  assert.notEqual(nextManifest.contentFingerprint,previousManifest.contentFingerprint,'updated content must use a new cache identity');
  assert.notDeepEqual(await readFile(resolve(newRoot,'sw.js')),await readFile(resolve(oldRoot,'sw.js')),'updated worker bytes must differ');
  const {createProject}=await import(pathToFileURL(resolve(oldRoot,'lib/index.js')).href);
  let root=oldRoot;
  const server=createServer(async(req,res)=>{
    try{
      const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
      if(!pathname.startsWith('/candidate/'))throw Error();
      const file=resolve(root,pathname.slice(11)||'index.html');if(!file.startsWith(root+sep))throw Error();
      const body=await readFile(file);res.writeHead(200,{'Cache-Control':'no-cache','Content-Type':{'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.webmanifest':'application/manifest+json','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.wav':'audio/wav'}[extname(file)]||'application/octet-stream'});res.end(body);
    }catch{res.writeHead(404);res.end();}
  });await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port+'/candidate/';
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});let page;
  const visible=(selector)=>page.locator(selector);
  const storyVersion=()=>page.evaluate(async()=> (await(await fetch('./project.json')).json()).version);
  const scene=()=>visible('.vn-engine').getAttribute('data-scene');
  const fromUi=async save=>{
    await visible('[data-control=settings]').click();
    await visible('input[type=file]').setInputFiles({name:'canonical-route.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(save))});
    await visible('.vn-modal').waitFor({state:'hidden'});
    assert.equal(await scene(),save.state.sceneId);
  };
  const enterTitle=async()=>{
    const title=visible('.reset-title-gate');
    await title.waitFor({state:'visible',timeout:10000});
    const enter=visible('[data-reset-enter]');
    assert.equal(await enter.isEnabled(),true,'upgraded title enter must be interactable');
    await enter.tap();await title.waitFor({state:'detached'});
  };
  const expectWorker=()=>page.waitForFunction(()=>document.getElementById('status').textContent.includes('可离线游玩')&&navigator.serviceWorker.controller);
  const switchPackage=async(path,liveVersion,newVersion)=>{
    await expectWorker();
    const future=context.waitForEvent('serviceworker');
    root=path;
    await page.evaluate(async()=>{const owner=await navigator.serviceWorker.getRegistration();await owner.update();});
    await page.waitForFunction(async()=>Boolean((await navigator.serviceWorker.getRegistration()).waiting),null,{timeout:90000});
    assert.equal(await storyVersion(),liveVersion,'an active client must not switch package mid-story');
    const worker=await future;
    await worker.evaluate(()=>{self.__qaActivated=new Promise(resolve=>self.addEventListener('activate',()=>resolve(true),{once:true}));});
    await page.close();await worker.evaluate(()=>self.__qaActivated);
    await worker.evaluate(()=>new Promise((resolve,reject)=>{
      const deadline=Date.now()+30000;
      const check=()=>{if(!self.registration.waiting&&self.registration.active?.state==='activated')resolve(true);else if(Date.now()>deadline)reject(Error('Package worker activation timed out'));else setTimeout(check,25);};check();
    }));
    page=await context.newPage();await page.goto(base);await visible('.vn-engine').waitFor();
    await page.waitForFunction(async version=> (await(await fetch('./project.json')).json()).version===version,newVersion,{timeout:90000});
    await enterTitle();
  };
  const book=()=>page.evaluate(async()=>({quick:localStorage.getItem('vn-engine:reset:save:1'),slots:localStorage.getItem('reset:slots:v1'),settings:localStorage.getItem('vn-engine:reset:settings'),meta:localStorage.getItem('reset:meta:v1'),caches:await caches.keys()}));
  const verifyAllSaves=async(saved,project)=>{
    const locate=s=>project.scenes.find(x=>x.id===s.sceneId).lines[s.line].id;
    await visible('[data-control=load]').click();
    const quick=JSON.parse(saved.quick).state;
    assert.equal(await scene(),quick.sceneId);
    assert.equal(await visible('.vn-engine').getAttribute('data-line'),locate(quick),'quick-save paragraph must survive');
    for(const slot of JSON.parse(saved.slots).slots){
      await visible('[data-reset-control=slots]').click();
      await visible('[data-slot="'+slot.id+'"] [data-slot-action=load]').click();await visible('[data-reset-confirm]').click();
      assert.equal(await scene(),slot.save.state.sceneId,'manual slot '+slot.id);
      assert.equal(await visible('.vn-engine').getAttribute('data-line'),locate(slot.save.state),'preserved paragraph in slot '+slot.id);
    }
    const actual=await book();
    assert.equal(actual.quick,saved.quick);
    assert.equal(actual.slots,saved.slots,'Loading must not rewrite the six-slot archive');
    assert.equal(actual.settings,saved.settings);
    const meta=JSON.parse(actual.meta),old=JSON.parse(saved.meta);
    assert.ok(old.endings.every(id=>meta.endings.includes(id)));assert.ok(old.cgs.every(id=>meta.cgs.includes(id)));
  };
  const writeSlot=async id=>{
    await visible('[data-reset-control=slots]').click();
    await visible('[data-slot="'+id+'"] [data-slot-action=save]').click();
    if(await visible('[data-reset-confirm]').isVisible())await visible('[data-reset-confirm]').click();
    await page.keyboard.press('Escape');
  };
  await context.addInitScript(()=>{if(!localStorage.getItem('vn-engine:reset:settings'))localStorage.setItem('vn-engine:reset:settings',JSON.stringify({textDelayMs:0,reducedMotion:true,music:false,soundEffects:false}));});
  try{
    page=await context.newPage();await page.goto(base);await visible('.vn-engine').waitFor();
    assert.equal(await storyVersion(),OLD_VERSION);
    await enterTitle();await visible('[data-control=save]').click();
    const points=['prologue_1842','linwan_shadow','archive_room','route_focus_choice','chapter5_gate','c5_request'];
    for(let i=0;i<points.length;i++){
      await fromUi(playExactPublishedPath(createProject,previousProject,base,fixtures.witnesses[points[i]]));
      await writeSlot(i+1);
    }
    await fromUi(playExactPublishedPath(createProject,previousProject,base,fixtures.endings['normal-linwan']));
    await expectWorker();
    const saved=await book();
    assert.equal(JSON.parse(saved.slots).slots.length,6);
    assert.ok(JSON.parse(saved.meta).cgs.length>0,'Old PWA fixture must really unlock a CG');
    await page.screenshot({path:out+'/v131-before-upgrade.png',fullPage:true});
    await page.evaluate(async()=>{const c=await caches.open('qa-unrelated-cache');await c.put('./unrelated',new Response('keep'));});
    await switchPackage(newRoot,OLD_VERSION,NEW_VERSION);
    await page.reload();await visible('.vn-engine').waitFor();await enterTitle();
    const upgraded=await book();
    for(const key of ['quick','slots','settings','meta'])assert.equal(upgraded[key],saved[key],'the upgrade must not rewrite '+key);
    await verifyAllSaves(saved,previousProject);
    await visible('[data-reset-control=collection]').click();
    assert.equal(await visible('[data-ending=normal-linwan]').getAttribute('data-unlocked'),'true');await page.keyboard.press('Escape');
    const keys=await page.evaluate(()=>caches.keys());assert.ok(keys.includes('qa-unrelated-cache'));
    assert.ok(saved.caches.filter(k=>k.startsWith('vn-self-reset-v2:')).every(k=>!keys.includes(k)));
    pass('Published v1.3.1 PWA upgrades after old clients close; quick-save, six distinct manual slots, settings, ending and CG Meta are byte-preserved and load correctly');
    const npcReset=async()=>{await page.reload();await visible('.vn-engine').waitFor();await enterTitle();};
    await verifySupportingPortraits({page,project:nextProject,loadFixture:fromUi,reset:npcReset,out:out+'/upgrade-npc-online',pass,dist:newRoot,viewports:[[390,844]],sequences:false});
    await expectWorker();await context.setOffline(true);await npcReset();
    await verifyAllSaves(saved,previousProject);
    await verifySupportingPortraits({page,project:nextProject,loadFixture:fromUi,reset:npcReset,out:out+'/upgrade-npc-offline',pass,dist:newRoot,viewports:[[390,844]],sequences:false});
    await visible('.vn-background').waitFor({state:'visible'});assert.equal(await visible('#error').innerText(),'');
    await page.screenshot({path:out+'/v132-upgraded-offline.png',fullPage:true});
    pass('Offline v1.3.2 reload repeats quick and all six v1.3.1 manual loads with original archives and unrelated caches intact');

    // Write new saves inside the candidate's real UI in this disposable
    // profile, then switch the same origin back to the unchanged old worker.
    await context.setOffline(false);
    for(let i=0;i<points.length;i++){
      await fromUi(fixtures.witnesses[points[points.length-1-i]]);
      await writeSlot(i+1);
    }
    await fromUi(fixtures.witnesses.linwan_shadow);await visible('[data-control=save]').click();
    const fresh=await book();
    assert.notEqual(fresh.quick,saved.quick);assert.notEqual(fresh.slots,saved.slots);
    assert.equal(JSON.parse(fresh.quick).state.storyVersion,OLD_VERSION,'New quick save must preserve old story identity');
    assert.equal(JSON.parse(fresh.slots).slots.length,6);
    for(const slot of JSON.parse(fresh.slots).slots)assert.equal(slot.save.state.storyVersion,OLD_VERSION);
    await visible('[data-control=settings]').click();
    const exported=page.waitForEvent('download');
    await page.getByRole('button',{name:'导出存档',exact:true}).click();
    const download=await exported;
    const exportBytes=await readFile(await download.path());
    assert.equal(JSON.parse(exportBytes).state.storyVersion,OLD_VERSION,'New exported backup must preserve old story identity');
    await page.getByRole('button',{name:'关闭',exact:true}).click();
    await switchPackage(oldRoot,NEW_VERSION,OLD_VERSION);
    await verifyAllSaves(fresh,previousProject);
    await fromUi(JSON.parse(exportBytes));
    assert.ok((await book()).caches.includes('qa-unrelated-cache'));
    await expectWorker();await context.setOffline(true);await npcReset();
    await verifyAllSaves(fresh,previousProject);
    await page.screenshot({path:out+'/v131-rolled-back-offline.png',fullPage:true});
    pass('Verified v1.3.1 rollback reads a new v1.3.2 quick save, all six new manual slots and exported backup. Existing settings, archive, Meta and unrelated cache survive; quick and manual loads work offline.');
    await mkdir('test-results/final-qa',{recursive:true});
    await writeFile('test-results/final-qa/pwa-upgrade.json',JSON.stringify({
      status:'PASS',from:OLD_VERSION,to:NEW_VERSION,oldPackageSha256:OLD_ZIP_SHA256,previousContentFingerprint:previousManifest.contentFingerprint,contentFingerprint:nextManifest.contentFingerprint,
      workerChanged:true,npcOnline:12,npcOffline:12,manualSlots:6,distinctScenes:points,onlineLoads:7,offlineLoads:7,originalBackups:'UNCHANGED',settings:'PRESERVED',endingAndCgMeta:'PRESERVED',
      activeClientSwitch:'DEFERRED_UNTIL_CLOSED',unrelatedCaches:'PRESERVED',
      rollback:{to:OLD_VERSION,newWritesUseCompatibleSaveIdentity:OLD_VERSION,onlineLoads:7,offlineLoads:7,exportedBackup:'READ_BY_PREDECESSOR'},
      fixturePolicy:'Replay real choices on the immutable published v1.3.1 engine; write actual saves by UI on both builds. No edited backend snapshots or human participation claimed.'
    },null,2)+'\n');
  }catch(error){
    await page?.screenshot({path:out+'/upgrade-failure.png',fullPage:true}).catch(()=>{});
    const state=await page?.evaluate(async()=>({error:document.querySelector('#error')?.textContent,html:document.body.innerText,cacheKeys:await caches.keys(),cacheProjects:await Promise.all((await caches.keys()).filter(k=>k.startsWith('vn-self-reset-v2:')).map(async key=>{const cache=await caches.open(key),response=await cache.match(new URL('./project.json',location.href));return {key,version:response?(await response.json()).version:null};})),controller:navigator.serviceWorker.controller?.state,waiting:(await navigator.serviceWorker.getRegistration())?.waiting?.state})).catch(()=>null);
    await writeFile(out+'/upgrade-failure.json',JSON.stringify({error:error.stack,state},null,2));throw error;
  }finally{await context.close();await new Promise(r=>server.close(r));}
}
