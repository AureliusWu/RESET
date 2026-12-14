// Opt-in QA after recording canonical visual witnesses with test:routes.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const dist=resolve(process.env.RESET_DIST||'dist');
const report=resolve(process.env.RESET_VISUAL_WITNESSES||'test-results/final-qa/portrait-witnesses.json');
const root=resolve(process.env.RESET_PORTRAIT_OUT||'test-results/portrait-audit');
const input=JSON.parse(await readFile(report,'utf8'));
const manifest=JSON.parse(await readFile(resolve(dist,'build-manifest.json'),'utf8'));
const projectText=await readFile(resolve(dist,'project.json'));
const digest=createHash('sha256').update(projectText).digest('hex');
const project=JSON.parse(projectText);
assert.equal(input.projectSha256,digest,'Only replay a visual witness on the identical canonical project');
const spaces=JSON.parse(process.env.RESET_PORTRAIT_VIEWPORTS||'[[1600,1050],[390,844],[844,390],[320,568],[3840,2160]]');
const {chromium}=await import(pathToFileURL(resolve(process.env.VN_ENGINE_PATH||'../VN-Engine-v2','node_modules/playwright/index.mjs')));
const subset=new Set((process.env.RESET_PORTRAIT_SCENES||'').split(',').filter(Boolean));
const picked=input.witnesses.filter(w=>!subset.size||subset.has(w.sceneId));
const assets=project.assets.filter(a=>a.kind==='portrait');
const pngs=process.env.RESET_PORTRAIT_SHOTS!=='0';
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.wav':'audio/wav','.webmanifest':'application/manifest+json','.svg':'image/svg+xml'};
const snippet=`import { RuntimeSession } from './lib/runtime/session.js';
const original=RuntimeSession.prototype.subscribe;
let active;
RuntimeSession.prototype.subscribe=function(...args){active=this;return original.apply(this,args);};
await import('./app.mjs');
RuntimeSession.prototype.subscribe=original;
if(!active)throw Error('The shipped package did not create a session');
window.auditReplay=(save)=>{
  // Test-only replay enters the exact runtime witness in this disposable profile.
  // Irreversible controls are asserted below; normal player safety is unchanged.
  RuntimeSession.prototype.restore.call(active,save);
  const {frame,settings,paused}=active.getView();
  return {lineId:frame.lineId,paused,opacity:settings.opacity};
};`;
const server=createServer(async (req,res)=>{
  try{const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(!path.startsWith('/play/'))throw Error('route');
    const name=path.slice(6)||'index.html';
    if(name==='_visual_replay.mjs'){res.writeHead(200,{'content-type':'text/javascript'});res.end(snippet);return;}
    const file=resolve(dist,name);if(!file.startsWith(dist+sep))throw Error('path');
    const body=await readFile(file);
    if(name==='index.html'){
      res.writeHead(200,{'content-type':'text/html'});
      const html=body.toString('utf8'),next=html.replace('src="./app.mjs"','src="./_visual_replay.mjs"');
      if(next===html)throw Error('package entry not recognized');
      res.end(next);return;
    }
    res.writeHead(200,{'content-type':mime[extname(file)]||'application/octet-stream'});res.end(body);
  }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port+'/play/';
const round=n=>Math.round(n*10)/10;
const errors=[],rowsets=[];
const browser=await chromium.launch({headless:true});
try {
  await mkdir(root,{recursive:true});
  const slices=await Promise.allSettled(spaces.map(async([width,height])=>{
    const label=width+'x'+height, touch=(width<=500)||(width<=900&& height<=480);
    const out=resolve(root,label);await mkdir(out,{recursive:true});
    const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,deviceScaleFactor:.65,serviceWorkers:'block'});
    try {
      await context.addInitScript(()=>localStorage.setItem('vn-engine:reset:settings',JSON.stringify({textDelayMs:0,reducedMotion:true,soundEffects:false,music:false,voiceEnabled:false})));
      const page=await context.newPage();page.setDefaultTimeout(10000);
      page.on('pageerror',e=>errors.push(label+': '+e.message));
      await page.goto(base);
      await page.locator('[data-reset-new-game]').click();await page.locator('.reset-title-gate').waitFor({state:'detached'});
      const alpha=await page.evaluate(async assets=>{
        const canvas=document.createElement('canvas');canvas.width=270;canvas.height=480;
        const ctx=canvas.getContext('2d',{willReadFrequently:true}), bounds={};
        for(const {id,src} of assets){
          const im=new Image();im.src=src;await im.decode();
          ctx.clearRect(0,0,270,480);ctx.drawImage(im,0,0,270,480);
          const pixels=ctx.getImageData(0,0,270,480).data;
          const rows=Array(480).fill(0);let left=270,right=0;
          for(let y=0;y<480;y++)for(let x=0;x<270;x++)if(pixels[(y*270+x)*4+3]>=80){rows[y]++;left=Math.min(left,x);right=Math.max(right,x);}
          const meaningful=rows.map((n,i)=>n>=3?i:-1).filter(i=>i>=0);
          if(!meaningful.length)throw Error(id+' has no opaque sampled rows');
          bounds[id]={left:left/270,right:right/270,top:meaningful[0]/480,bottom:meaningful.at(-1)/480,width:im.naturalWidth,height:im.naturalHeight};
        }
        return bounds;
      },assets.map(({id,src})=>({id,src})));
      const rows=[];
      for(let i=0;i<picked.length;i++){
        const {save,...w}=picked[i];
        const witness=await page.evaluate(save=>window.auditReplay(save),save);
        assert.equal(witness.lineId,w.lineId,label+' '+w.sceneId);
        const data=await page.evaluate(async({w,alpha})=>{
          const q=s=>document.querySelector(s), nodes={background:q('.vn-background'),portrait:q('.vn-portrait'),cg:q('.vn-cg')};
          const ready=async(img,id)=>{
            if(!id){if(!img.hidden||img.getAttribute('src'))throw Error('stale image '+img.className);return;}
            const start=performance.now();
            while(img.hidden||img.dataset.asset!==id||!img.complete||!img.naturalWidth) {
              if(performance.now()-start>4000)throw Error('image not live: '+id+' ('+img.dataset.asset+')');
              await new Promise(r=>requestAnimationFrame(r));
            }
            await img.decode();
          };
          await Promise.all(Object.entries(nodes).map(([k,img])=>ready(img,w[k])));
          await document.fonts.ready;
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          const b=node=>node.getBoundingClientRect(), pos=r=>[r.x,r.y,r.width,r.height], shown=node=>Boolean(node?.getClientRects().length);
          const host=q('.vn-engine'), stage=b(q('.vn-stage')), reading=b(q('.vn-reading')), byName={};
          for(const s of ['chat','call','document','hotspots'])byName[s]=shown(q('.vn-'+s));
          const paint=nodes.portrait, visible=shown(paint), style=getComputedStyle(paint), bounds=b(paint);
          if(w.portrait&&w.cg&&visible)throw Error('CG reveals duplicate portrait '+w.portrait);
          if(w.portrait&&!w.cg&&!visible)throw Error('Actual portrait hidden: '+w.portrait);
          let content=null;
          if(visible){
            const trim=alpha[w.portrait], width=trim.width,height=trim.height;
            const scale=(style.objectFit==='cover'?Math.max:Math.min)(bounds.width/width,bounds.height/height);
            const fitW=width*scale,fitH=height*scale;
            const [nx,ny]=style.objectPosition.split(' ').map(x=>parseFloat(x)/100);
            const origin=[bounds.left+(bounds.width-fitW)*nx,bounds.top+(bounds.height-fitH)*ny];
            const top=origin[1]+trim.top*fitH,bottom=origin[1]+trim.bottom*fitH;
            const left=origin[0]+trim.left*fitW,right=origin[0]+trim.right*fitW;
            const visibleStart=Math.max(bounds.top,stage.top,top);
            const visibleStop=Math.min(bounds.bottom,stage.bottom,reading.top,bottom);
            content={alpha:[left,top,right,bottom],frame:pos(bounds),visible:[visibleStart,visibleStop],
              opaqueGap:reading.top-visibleStop,headClipped:top<visibleStart-.5,
              lowerBodyVisible:bottom<=visibleStop+.5,
              horizontalCrop:left<Math.max(bounds.left,stage.left)-.5||right>Math.min(bounds.right,stage.right)+.5,
              objectFit:style.objectFit,apparentHeight:visibleStop-visibleStart,readingOverlap:Math.max(0,Math.min(bounds.bottom,bottom)-reading.top)};
          }
          const combat=shown(q('.reset-combat'));
          if(combat!==w.combat)throw Error('combat overlay mismatch '+w.sceneId+': '+combat);
          const irreversible=host.dataset.irreversible==='true';
          if(irreversible){
            for(const s of ['[data-control=save]','[data-control=load]','[data-reset-control=slots]']){
              if(shown(q(s)))throw Error('no-save control became reachable '+s);
            }
          }
          if(w.mode==='call'&&!byName.call || w.mode==='chat'&&!byName.chat || w.document&&!byName.document)throw Error('story mode panel missing '+w.mode);
          if(host.dataset.line!==w.lineId||host.dataset.scene!==w.sceneId||host.dataset.mode!==w.mode||q('#error').textContent)throw Error('mismatched live frame');
          const article=q('.vn-reading'), rail=q('.reset-toolbar-controls');
          const expectedActions=w.actions.split(',').filter(Boolean).sort();
          const actions=[...article.querySelectorAll('[data-action]')].map(x=>({id:x.dataset.action,box:pos(b(x))}));
          if (JSON.stringify(actions.map(a=>a.id).sort())!==JSON.stringify(expectedActions)) throw Error('authored choices mismatch '+w.sceneId+'/'+w.lineId);
          const toolboxes=[...document.querySelectorAll('.vn-toolbar button')].filter(shown).map(b);
          const toolsFit=toolboxes.every(box=>box.width>=44&&box.height>=44&&box.left>=0&&box.right<=innerWidth+1&&box.bottom<=innerHeight+1);
          const prop=q('.reset-story-prop svg'), props=prop?{box:pos(b(prop)),covered:Math.max(0,b(prop).bottom-reading.top)}:null;
          return {stage:pos(stage),reading:pos(reading),props,content,visible,modeElements:byName,combat,irreversible,
            userError:q('#error').textContent||null,
            panelScroll:article.scrollHeight-article.clientHeight,
            pageOverflow:document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight,
            toolbarOverflow:rail.scrollWidth>rail.clientWidth,
            choices:actions,toolsFit};
        },{w,alpha});
        assert.ok(!data.pageOverflow&&!data.toolbarOverflow,label+' shell overflow '+w.sceneId+'/'+w.lineId);
        if (process.env.RESET_ASSERT_COMPOSITION==='1') assert.ok(data.toolsFit,label+' toolbar not reachable '+w.sceneId+'/'+w.lineId);
        const file=String(i).padStart(3,'0')+'-'+w.sceneId+'-'+w.lineId+'.jpg';
        // All three reading postures get contact-sheet source frames. For 4K
        // and 320px keep early, first-per-cast and high-risk frames from the gate.
        let capture=pngs&&(width>=380&&width<2000 || i%8===0 || w.combat||w.cg||w.mode!=='vn'||data.content?.horizontalCrop||(data.content?.opaqueGap>20));
        if(capture)await page.screenshot({path:resolve(out,file),type:'jpeg',quality:76,scale:'device',animations:'disabled'});
        rows.push({...w,...data,image:capture?file:null});
        if(process.env.RESET_ASSERT_COMPOSITION==='1'&&data.visible&&!data.combat){
          assert.ok(!data.content.headClipped&&!data.content.horizontalCrop,label+': clipped portrait '+w.lineId);
          if(!['faceless/neutral','echochen/neutral'].includes(w.portrait)){
            assert.equal(data.content.objectFit,'cover',label+': ordinary speaker still uses a floating full-length box');
            assert.ok(!data.content.lowerBodyVisible && data.content.opaqueGap<=5,label+': ordinary speaker is detached from the dialogue edge '+w.lineId+' '+JSON.stringify(data.content));
          } else {
            assert.equal(data.content.objectFit,'contain',label+': lost full anomaly silhouette');
            assert.ok(data.content.lowerBodyVisible,label+': cropped anomaly '+w.lineId);
          }
        }
        if(process.env.RESET_ASSERT_COMPOSITION==='1'&&data.props&&!data.combat){
          assert.ok(data.props.covered<=1,label+': story clue occluded by dialogue '+w.lineId+' '+JSON.stringify(data.props));
        }
        if((i+1)%40===0)console.log(label,i+1+'/'+picked.length);
      }
      await writeFile(resolve(out,'rendered.json'),JSON.stringify({viewport:{width,height,touch},rows,alpha},null,2)+'\n');
      rowsets.push({label,total:rows.length,screenshots:rows.filter(row=>row.image).length,visible:rows.filter(row=>row.visible).length,combat:rows.filter(row=>row.combat).length,
        flags:rows.filter(row=>row.content&&(row.content.opaqueGap>20||row.content.headClipped||row.content.horizontalCrop)).map(row=>({sceneId:row.sceneId,lineId:row.lineId,portrait:row.portrait,gap:round(row.content.opaqueGap),headClipped:row.content.headClipped,horizontalCrop:row.content.horizontalCrop,image:row.image}))});
    }finally{await context.close();}
  }));
  const failed=slices.filter(r=>r.status==='rejected').map(r=>String(r.reason?.stack??r.reason));
  if(failed.length)for(const error of failed)console.error(error);
  const summary={status:failed.length||errors.length?'FAIL':'PASS',browser:browser.version(),contentFingerprint:manifest.contentFingerprint,projectSha256:digest,
    entry:'Shipped HTML/app/assets through loopback; only QA bootstraps a captured session for unattended canonical replay. No stage assets or script content replaced.',
    visualLimit:'Alpha ≥ 80 in 270×480 browser canvas, mapping through object-fit/position into real bounds. Geometry produces triage flags, not physical grounding or aesthetic approval.',
    templateCount:picked.length,rows:rowsets,errors,failed,physicalDevices:'NOT_RUN'};
  await writeFile(resolve(root,'summary.json'),JSON.stringify(summary,null,2)+'\n');
  console.log(JSON.stringify({...summary,rows:rowsets.map(({flags,...r})=>({...r,flags:flags.length}))},null,2));
  assert.equal(summary.status,'PASS');
} finally {await browser.close();await new Promise(r=>server.close(r));}
