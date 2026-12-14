import assert from 'node:assert/strict';
import { clickViewControl } from './toolbar-browser.mjs';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const formal = ['neutral','smile','worried','surprised','serious'];
const derivatives = formal;
const src = expression => `assets/4k/runtime/characters/linwan/${expression}.webp`;

// Shared by the extracted Web ZIP and the actual Windows WebView2 process.
// Save imports below are labelled fixtures; the first appearance uses only UI.
export async function verifyLinwanArt({page,project,fixtures,loadFixture,control,out,pass,viewports=true}) {
  const failures=[], requested=[];
  const failed = request => failures.push(request.url());
  const response = response => { if(response.status()>=400)failures.push(`${response.status()} ${response.url()}`); };
  const request = request => { if(/linwan/.test(request.url()))requested.push(request.url()); };
  page.on('requestfailed',failed);page.on('response',response);page.on('request',request);
  const portrait=page.locator('.vn-portrait');
  const ready=async(expression,witness)=>{
    const cg=witness?.cg ?? null;
    const cgPath=cg ? project.assets.find(asset=>asset.id===cg)?.src : null;
    if(cg)assert.ok(cgPath,`Missing production path for story CG ${cg}`);
    const frame=witness ? `${witness.sceneId}/${witness.lineId}` : 'live portrait';
    const state=await page.waitForFunction(({id,path,cg,cgPath,witness})=>{
      const host=document.querySelector('.vn-engine');
      if(witness&&(host?.dataset.scene!==witness.sceneId||host?.dataset.line!==witness.lineId))return false;
      const im=host?.querySelector('.vn-portrait');
      const decoded=(image,asset,source,width)=>image?.dataset.asset===asset&&image.complete&&
        image.naturalWidth===width&&image.currentSrc&&new URL(image.currentSrc).pathname.endsWith('/'+source);
      if(!decoded(im,id,path,1080)||im.naturalHeight!==1920)return false;
      const layer=cg ? host.querySelector('.vn-cg') : null;
      // The renderer decodes the portrait and CG independently. The CG layer
      // activates the CSS that hides the sprite, so sample both after decoding.
      if(cg&&!decoded(layer,cg,cgPath,1920))return false;
      const visible=node=>{
        const box=node.getBoundingClientRect();
        return box.width>0&&box.height>0&&getComputedStyle(node).visibility==='visible';
      };
      return {portraitVisible:visible(im),cgVisible:layer ? visible(layer) : null};
    },{id:`linwan/${expression}`,path:src(expression),cg,cgPath,
      witness:witness ? {sceneId:witness.sceneId,lineId:witness.lineId} : null},{timeout:15000})
      .catch(cause=>{throw new Error(`No decoded Lin Wan ${expression} and expected CG ${cg??'(none)'} at ${frame}`,{cause});});
    try {
      const {portraitVisible,cgVisible}=await state.jsonValue();
      if(cg)assert.equal(cgVisible,true,`Story CG ${cg} is not visible at ${frame}`);
      assert.equal(portraitVisible,!cg,cg ? `Duplicate Lin Wan sprite over ${cg} at ${frame}` :
        `Lin Wan ${expression} is not visible at ${frame}`);
    } finally { await state.dispose(); }
  };
  const advanceUntil=async(predicate,label,max=250)=>{
    for(let count=0;count<max;count++){
      if(await predicate())return count;
      await control('next').click();
    }
    assert.fail(`Could not reach ${label} within ${max} canonical dialogue advances`);
  };
  const frameSaves={};
  // Find genuine expression frames by replaying valid witnessed saves in the
  // packaged engine, never by assigning DOM src or fabricating story scenes.
  const {createProject}=await import(pathToFileURL(resolve(process.env.RESET_DIST||'dist','lib/index.js')));
  for(const save of Object.values(fixtures.witnesses)) {
    const {session}=createProject(project,'https://reset.test/',{settings:{textDelayMs:0,reducedMotion:true}});
    try {
      session.restore(save);const scene=session.getView().frame.sceneId;
      for(let count=0;count<Math.max(100,project.scenes.find(item=>item.id===scene)?.lines?.length??0);count++) {
        const frame=session.getView().frame;
        if(frame.sceneId!==scene)break;
        if(frame.stage.portrait?.startsWith('linwan/')) {
          const previous=frameSaves[frame.stage.portrait];
          if(!previous||(previous.cg&&!frame.stage.cg))frameSaves[frame.stage.portrait]={save:session.save(),cg:frame.stage.cg||null,sceneId:frame.sceneId,lineId:frame.lineId};
        }
        if(!session.next())break;
      }
    } finally { session.dispose(); }
  }
  const originalViewport=page.viewportSize();
  try {
    await clickViewControl(page,'restart');
    await advanceUntil(async()=>await page.locator('[data-action=watch_linwan]').count()>0,'watch_linwan choice');
    await page.locator('[data-action=watch_linwan]').click();
    await advanceUntil(async()=>await portrait.getAttribute('data-asset')==='linwan/neutral','Lin Wan first speaking turn');await ready('neutral');
    await page.screenshot({path:out+'/linwan-first-appearance.png',fullPage:true,animations:'disabled'});
    pass('Lin Wan first appears from New Game through canonical UI choices and decodes the new 1080x1920 WebP');
    for(const expression of formal) {
      assert.ok(frameSaves[`linwan/${expression}`],`missing real story frame for ${expression}`);
      const witness=frameSaves[`linwan/${expression}`];
      await loadFixture(witness.save);await ready(expression,witness);
      await page.screenshot({path:out+`/linwan-${expression}.png`,fullPage:true,animations:'disabled'});
    }
    await writeFile(out+'/linwan-story-frames.json',JSON.stringify(Object.fromEntries(Object.entries(frameSaves).map(([id,{save,...frame}])=>[id,{...frame,portraitVisible:!frame.cg} ])),null,2)+'\n');
    pass('All five stable Lin Wan WebPs decode in canonical story frames; CG-only expressions stay hidden under their visible story CG without old portrait fallback');
    if(viewports) {
      await loadFixture(frameSaves['linwan/neutral'].save);await ready('neutral');
      const sizes=[[390,844],[844,390],[800,600],[1920,1080],[3840,2160]], layout=[];
      for(const [width,height] of sizes) {
        await page.setViewportSize({width,height});
        const metrics=await portrait.evaluate(im=>{
          const p=im.getBoundingClientRect(),s=document.querySelector('.vn-stage').getBoundingClientRect(),r=document.querySelector('.vn-reading').getBoundingClientRect();
          return {portrait:{x:p.x,y:p.y,width:p.width,height:p.height},stage:{x:s.x,y:s.y,width:s.width,height:s.height},reading:{x:r.x,y:r.y,width:r.width,height:r.height},overflow:document.documentElement.scrollWidth>innerWidth};
        });
        assert.equal(metrics.overflow,false);assert.ok(metrics.portrait.width>0&&metrics.portrait.height>0);
        if(width>=2000&&height>=1000)assert.ok(metrics.stage.width>=width*.65,'4K stage must use the desktop width instead of a narrow vertical strip');
        assert.ok(metrics.portrait.x>=metrics.stage.x-1&&metrics.portrait.x+metrics.portrait.width<=metrics.stage.x+metrics.stage.width+1,'portrait outside stage');
        await page.screenshot({path:out+`/linwan-${width}x${height}.png`,fullPage:true,animations:'disabled'});layout.push({width,height,...metrics});
      }
      await writeFile(out+'/linwan-layout.json',JSON.stringify(layout,null,2)+'\n');
      pass('Lin Wan renders in 390x844, 844x390, 800x600, 1920x1080 and 3840x2160 browser viewports without horizontal overflow');
      if(originalViewport)await page.setViewportSize(originalViewport);
    }
    // R7 explicitly keeps portrait geometry stable across dialogue/expression
    // changes. Instrument the real Web Animations API and compare the rendered
    // box while a canonical line changes neutral to worried.
    await control('settings').click();await page.getByLabel('减少动态效果',{exact:true}).uncheck();await page.getByRole('button',{name:'关闭',exact:true}).click();
    await page.evaluate(()=>{
      window.__linwanAnimationCalls=[];window.__linwanAnimate=Element.prototype.animate;
      Element.prototype.animate=function(...args){if(this.matches('.vn-portrait'))window.__linwanAnimationCalls.push(args);return window.__linwanAnimate.apply(this,args);};
    });
    try {
      await loadFixture(fixtures.witnesses.linwan_shadow);
      await advanceUntil(async()=>await portrait.getAttribute('data-asset')==='linwan/neutral','Lin Wan neutral speaking turn');await ready('neutral');
      const before=await portrait.evaluate(im=>{const r=im.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};});
      await advanceUntil(async()=>await portrait.getAttribute('data-asset')==='linwan/worried','Lin Wan worried expression');
      await ready('worried');
      const after=await portrait.evaluate(im=>{const r=im.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};});
      const delta=key=>Math.abs(after[key]-before[key]);
      assert.equal(await page.evaluate(()=>window.__linwanAnimationCalls.length),0,'portrait expression swap must not start a movement animation');
      for(const key of ['x','y','width','height'])assert.ok(delta(key)<=0.5,`portrait ${key} shifted by ${delta(key)}px across one dialogue advance`);
    } finally {
      await page.evaluate(()=>{Element.prototype.animate=window.__linwanAnimate;delete window.__linwanAnimate;delete window.__linwanAnimationCalls;});
    }
    await control('settings').click();await page.getByLabel('减少动态效果',{exact:true}).check();await page.getByRole('button',{name:'关闭',exact:true}).click();
    pass('Canonical Lin Wan expression transition keeps identical portrait geometry and starts no portrait movement animation');
    const decoded=await page.evaluate(async expressions=>{
      const result=[];
      for(const expression of expressions){
        const im=new Image();im.src=`./assets/4k/runtime/characters/linwan/${expression}.webp`;await im.decode();
        const canvas=document.createElement('canvas');canvas.width=im.naturalWidth;canvas.height=im.naturalHeight;const c=canvas.getContext('2d');c.drawImage(im,0,0);
        const pixels=c.getImageData(0,0,canvas.width,canvas.height).data;
        let transparent=0,opaque=0;for(let i=3;i<pixels.length;i+=4){if(pixels[i]===0)transparent++;if(pixels[i]===255)opaque++;}
        result.push({expression,width:im.naturalWidth,height:im.naturalHeight,transparent,opaque});
      }return result;
    },derivatives);
    for(const im of decoded){assert.equal(im.width,1080);assert.equal(im.height,1920);assert.ok(im.transparent>0&&im.opaque>0);}
    const compositing=await page.evaluate(async()=>{
      const im=new Image();im.src='./assets/4k/runtime/characters/linwan/neutral.webp';await im.decode();
      const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1920;const c=canvas.getContext('2d');
      const probes=[[0,0],[1079,1919],[441,1410],[445,1380]];
      c.drawImage(im,0,0);const alpha=probes.map(([x,y])=>c.getImageData(x,y,1,1).data[3]);
      const backgrounds=['#14272e','#dbe3e4'],results=[];
      for(const background of backgrounds){c.fillStyle=background;c.fillRect(0,0,1080,1920);c.drawImage(im,0,0);results.push({background,pixels:probes.map(([x,y])=>Array.from(c.getImageData(x,y,1,1).data))});}
      return {probes,alpha,results};
    });
    assert.deepEqual(compositing.alpha,[0,0,0,0]);
    for(const result of compositing.results){const rgb=[1,3,5].map(i=>parseInt(result.background.slice(i,i+2),16));for(const pixel of result.pixels)assert.deepEqual(pixel,[...rgb,255]);}
    await writeFile(out+'/linwan-alpha-compositing.json',JSON.stringify(compositing,null,2)+'\n');
    pass('Previously suspected white remnants have alpha zero and composite to exact light/dark background pixels in the real decoder');
    if(viewports) {
      // A clearly labelled QA surface, separate from story screenshots: actual
      // installed images at 1:1 scale over light/dark backgrounds, no filtering.
      await page.setViewportSize({width:2160,height:1920});
      try {
        for(const expression of formal) {
          await page.evaluate(async path=>{
            document.getElementById('__linwanAlphaQA')?.remove();
            const root=document.createElement('div');root.id='__linwanAlphaQA';root.style.cssText='position:fixed;inset:0;z-index:2147483647;display:flex;pointer-events:none';
            for(const color of ['#14272e','#dbe3e4']){const panel=document.createElement('div');panel.style.cssText=`width:1080px;height:1920px;flex:none;background:${color}`;const im=new Image(1080,1920);im.src=new URL('./'+path,location.href).href;im.style.cssText='display:block;width:1080px;height:1920px';panel.append(im);root.append(panel);}
            document.body.append(root);await Promise.all([...root.querySelectorAll('img')].map(im=>im.decode()));
          },src(expression));
          await page.screenshot({path:out+`/linwan-alpha-${expression}.png`,animations:'disabled'});
        }
      } finally {
        await page.evaluate(()=>document.getElementById('__linwanAlphaQA')?.remove());
        if(originalViewport)await page.setViewportSize(originalViewport);
      }
      pass('Five canonical Lin Wan sprites captured at natural 1080x1920 size over actual light and dark CSS backgrounds for edge review');
    }
    await writeFile(out+'/linwan-decode.json',JSON.stringify({decoded,requested,failures},null,2)+'\n');
    assert.deepEqual(failures,[]);
    assert.ok(requested.every(url=>!url.includes('generated-portraits/')&&!url.endsWith('.svg')));
    pass('All five canonical Lin Wan WebPs decode with real transparent pixels and no failed image request');
  } finally {
    page.off('requestfailed',failed);page.off('response',response);page.off('request',request);
    if(originalViewport&&viewports)await page.setViewportSize(originalViewport);
  }
}

export async function verifyLinwanOffline({page,loadFixture,fixtures,out,pass}) {
  const paths=derivatives.map(src);
  const cachePaths=await page.evaluate(async()=>{
    await navigator.serviceWorker.ready;
    const keys=(await caches.keys()).filter(key=>key.startsWith('vn-self-reset-v2:'));
    const found=[];for(const key of keys){const cache=await caches.open(key);for(const request of await cache.keys())found.push(new URL(request.url).pathname);}
    return found;
  });
  for(const path of paths)assert.ok(cachePaths.some(url=>url.endsWith('/'+path)),`${path} not in actual service worker cache`);
  for(const path of paths)assert.equal(await page.evaluate(async path=>(await fetch('./'+path)).ok,path),true);
  await loadFixture(fixtures.witnesses.linwan_shadow);
  for(let n=0;n<100&&await page.locator('.vn-portrait').getAttribute('data-asset')!=='linwan/neutral';n++) await page.locator('[data-control=next]').click();
  await page.waitForFunction(()=>{const im=document.querySelector('.vn-portrait');return im?.dataset.asset==='linwan/neutral'&&im.complete&&im.naturalWidth===1080;});
  await page.screenshot({path:out+'/linwan-offline.png',fullPage:true,animations:'disabled'});
  pass('Offline real service-worker cache contains all five canonical Lin Wan production sprites and displays neutral without network');
}
