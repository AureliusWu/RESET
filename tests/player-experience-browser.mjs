import assert from 'node:assert/strict';

export async function verifyPlayerExperience({browser,page,base,fixtures,project,out,pass}) {
  const line=()=>page.locator('.vn-engine').getAttribute('data-line');
  const loads=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('reset:meta:v1')).loads);
  const before={line:await line(),loads:await loads()};
  await page.locator('[data-reset-control=slots]').click();
  await page.locator('[data-slot="1"] [data-slot-action=load]').click();
  await page.getByRole('button',{name:'取消',exact:true}).click();
  assert.equal(await line(),before.line);assert.equal(await loads(),before.loads);
  await page.locator('[data-slot="1"] [data-slot-action=load]').click();
  const original=await page.evaluate(()=>{
    const raw=localStorage.getItem('reset:slots:v1'), book=JSON.parse(raw);
    book.slots.find(s=>s.id===1).title='A concurrent window changed this slot';
    localStorage.setItem('reset:slots:v1',JSON.stringify(book));return raw;
  });
  await page.locator('[data-reset-confirm]').click();
  assert.match(await page.locator('.reset-note').innerText(),/其他窗口/);
  assert.equal(await line(),before.line);assert.equal(await loads(),before.loads);
  await page.evaluate(raw=>localStorage.setItem('reset:slots:v1',raw),original);
  await page.keyboard.press('Escape');
  pass('Manual-load cancellation and stale confirmation preserve the active paragraph and Meta');

  const longest=project.scenes.filter(s=>fixtures.witnesses[s.id]).flatMap(scene=>scene.lines.map((line,index)=>({scene,index,length:line.text.length}))).sort((a,b)=>b.length-a.length)[0];
  for(const [width,height] of [[320,568],[360,640],[390,844],[844,390]]){
    const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:3,isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'});
    await context.addInitScript(()=>localStorage.setItem('vn-engine:reset:settings',JSON.stringify({textDelayMs:0,reducedMotion:true,music:false,soundEffects:false})));
    const mobile=await context.newPage();const errors=[];mobile.on('pageerror',e=>errors.push(e.message));
    try{
      await mobile.goto(base);await mobile.locator('.vn-engine').waitFor();
      const title=mobile.locator('.reset-title-gate');await title.waitFor({state:'visible'});
      const enter=mobile.locator('[data-reset-enter]'), titleLoad=mobile.locator('[data-reset-load-game]');
      for(const button of [enter,titleLoad]){
        const rect=await button.boundingBox();
        assert.ok(rect&&rect.height>=44&&rect.x>=0&&rect.x+rect.width<=width,'Title action must be a visible mobile touch target');
      }
      assert.equal(await enter.innerText(),'新游戏');assert.equal(await titleLoad.innerText(),'读取存档');
      await mobile.screenshot({path:`${out}/android-${width}x${height}-title.png`,fullPage:true});
      await enter.tap();await title.waitFor({state:'detached'});
      const load=async save=>{
        await mobile.locator('[data-control=settings]').click();
        await mobile.locator('input[type=file]').setInputFiles({name:'route.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(save))});
        await mobile.locator('.vn-modal').waitFor({state:'hidden'});
      };
      const advanceUntil=async(predicate,label,max=300)=>{
        for(let n=0;n<max;n++){
          if(await predicate())return n;
          await mobile.locator('[data-control=next]').click();
        }
        assert.fail(`Could not reach ${label} within ${max} dialogue advances`);
      };
      if(width===390){
        await load(fixtures.witnesses.prologue_1842);
        const reader=mobile.locator('.vn-reading');
        assert.equal(await reader.evaluate(node=>getComputedStyle(node).touchAction),'manipulation',
          'dialogue must allow scroll and pinch without treating consecutive taps as double-tap zoom');
        const startScale=await mobile.evaluate(()=>visualViewport.scale);
        const anchor=await reader.boundingBox();
        assert.ok(anchor,'dialogue is touchable');
        const x=anchor.x+anchor.width*.58, y=anchor.y+anchor.height*.61;
        await mobile.touchscreen.tap(x,y);
        await mobile.waitForTimeout(80);
        await mobile.touchscreen.tap(x,y);
        await mobile.waitForFunction(()=>document.querySelector('.vn-engine').dataset.line==='r1_prologue_1842_pre03_01');
        assert.equal(await mobile.evaluate(()=>visualViewport.scale),startScale);
        pass('Two rapid touch taps advance two real opening lines without a browser zoom');
        await load(fixtures.witnesses.linwan_shadow);
        const legacyNext=mobile.locator('[data-control=next]');
        const nextStyle=await legacyNext.evaluate(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return{opacity:s.opacity,width:r.width,height:r.height};});
        assert.equal(nextStyle.opacity,'0');assert.ok(nextStyle.width<=1.1&&nextStyle.height<=1.1,'legacy next control must not occupy player-facing layout');
        const current=()=>mobile.locator('.vn-engine').getAttribute('data-line');
        const changed=async before=>mobile.waitForFunction(before=>document.querySelector('.vn-engine')?.dataset.line!==before,before);
        let start=await current();await mobile.locator('.vn-text').tap();await changed(start);
        start=await current();await mobile.keyboard.press('Enter');await changed(start);
        start=await current();await mobile.keyboard.press('Space');await changed(start);
        pass('R7 mobile dialogue advances by reading-box tap, Enter and Space while the legacy next control stays out of layout');

        await load(fixtures.witnesses.archive_erased_map);
        const map=mobile.locator('.reset-story-prop-map');await map.waitFor({state:'visible'});
        const mapScene=project.scenes.find(s=>s.id==='archive_erased_map');
        const mapSpeaker=mapScene.lines.find(l=>project.stage.lines[l.id]?.portrait);
        assert.ok(mapSpeaker,'Map layering needs a canonical in-person speaking witness');
        await advanceUntil(async()=>await mobile.locator('.vn-engine').getAttribute('data-line')===mapSpeaker.id,'map speaking turn');
        await mobile.locator('.vn-portrait').waitFor({state:'visible'});
        const layering=await mobile.evaluate(()=>{
          const map=document.querySelector('.reset-story-prop-map'), portrait=document.querySelector('.vn-portrait'), stage=document.querySelector('.vn-stage');
          const m=map.getBoundingClientRect(),p=portrait.getBoundingClientRect(),s=stage.getBoundingClientRect();
          return{mapZ:Number(getComputedStyle(map).zIndex),portraitZ:Number(getComputedStyle(portrait).zIndex),map:{x:m.x,y:m.y,width:m.width,height:m.height,right:m.right},portrait:{x:p.x,y:p.y,width:p.width,height:p.height},stage:{x:s.x,y:s.y,width:s.width,height:s.height}};
        });
        assert.ok(layering.mapZ<layering.portraitZ,'map SVG must render below the character portrait');
        assert.ok(layering.map.width<=layering.stage.width*.39+1,'mobile map must remain within the 38% safe-side width');
        assert.ok(layering.map.right<=layering.stage.x+layering.stage.width*.48,'mobile map must stay on the left side instead of covering the speaker focus area');
        await mobile.screenshot({path:`${out}/android-390x844-map-layer.png`,fullPage:true});
        pass('R7 erased-map SVG stays in the mobile safe-side area and renders below the character portrait');
      }
      await load(fixtures.witnesses[longest.scene.id]);
      for(let n=0;n<longest.index;n++)await mobile.locator('[data-control=next]').click();
      assert.equal(await mobile.locator('.vn-text').innerText(),longest.scene.lines[longest.index].text);
      assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && document.documentElement.scrollHeight<=innerHeight));
      const sizes=await mobile.locator('.reset-toolbar-controls button').evaluateAll(nodes=>nodes.filter(n=>!n.hidden).map(n=>n.getBoundingClientRect().height));
      assert.ok(sizes.every(size=>size>=44),'Every touch toolbar target must be at least 44px tall');
      await load(fixtures.witnesses.route_focus_choice);
      await advanceUntil(async()=>await mobile.locator('.vn-actions [data-action]').count()===6,'six route choices');
      const options=mobile.locator('.vn-actions [data-action]');assert.equal(await options.count(),6);
      for(const option of await options.all()){
        await option.scrollIntoViewIfNeeded();
        const rect=await option.boundingBox();assert.ok(rect.height>=44&&rect.x>=0&&rect.x+rect.width<=width);
      }
      await mobile.screenshot({path:`${out}/android-${width}x${height}-choices.png`,fullPage:true});
      await mobile.locator('[data-reset-control=slots]').click();await mobile.locator('[data-slot="6"]').scrollIntoViewIfNeeded();
      const close=mobile.getByRole('button',{name:'关闭',exact:true});
      const closeRect=await close.boundingBox();assert.ok(closeRect.y>=0&&closeRect.y+closeRect.height<=height);
      assert.match(await mobile.locator('.reset-current-position').innerText(),/第 4 章/);
      await mobile.screenshot({path:`${out}/android-${width}x${height}-slots.png`,fullPage:true});await close.tap();
      const cgScene=project.scenes.find(s=>s.cg==='letter-1842-cg');await load(fixtures.witnesses[cgScene.id]);
      await advanceUntil(async()=>await mobile.locator('.vn-cg').getAttribute('data-asset')==='letter-1842-cg','letter 18:42 CG');
      await mobile.locator('[data-reset-control=collection]').tap();await mobile.locator('[data-cg=letter-1842-cg]').tap();
      await mobile.locator('.reset-cg-full').waitFor({state:'visible'});
      await mobile.getByRole('button',{name:'返回图鉴',exact:true}).tap();
      assert.equal(await mobile.locator('[data-cg=true-end-riverside-cg]').isDisabled(),true);
      await mobile.getByRole('button',{name:'关闭',exact:true}).tap();
      if(width===360||width===844){
        await load(fixtures.combat.faceless_first);await mobile.locator('.reset-combat canvas').waitFor();
        if(await mobile.locator('[data-combat-resume]').isVisible())await mobile.locator('[data-combat-resume]').click();
        const canvas=mobile.locator('.reset-combat canvas');
        const center=()=>canvas.evaluate(canvas=>{
          const {data,width}=canvas.getContext('2d').getImageData(0,0,960,540);let x=0,count=0;
          for(let row=100;row<450;row++)for(let col=25;col<935;col++){const i=(row*width+col)*4;if(data[i]===159&&data[i+1]===198&&data[i+2]===220){x+=col;count++;}}
          return count?x/count:null;
        });
        await mobile.waitForTimeout(50);const start=await center();assert.ok(start!==null);
        const movement=await mobile.locator('.reset-combat [data-key=ArrowRight]').boundingBox();
        const cdp=await context.newCDPSession(mobile), point={x:movement.x+movement.width/2,y:movement.y+movement.height/2,id:1};
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});await mobile.waitForTimeout(300);
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});const moved=await center();assert.ok(moved>start+20);
        await mobile.waitForTimeout(120);assert.ok(Math.abs(await center()-moved)<5,'touch release must stop movement');
        const controls=await mobile.locator('.reset-combat [data-key]').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return{height:r.height,left:r.left,right:r.right,bottom:r.bottom}}));
        assert.ok(controls.every(r=>r.height>=48&&r.left>=0&&r.right<=width&&r.bottom<=height));
        await mobile.locator('.reset-combat [data-key=KeyJ]').tap();
        await mobile.waitForFunction(()=>Number(/体力 (\d+)/.exec(document.querySelector('.reset-combat__state').textContent)?.[1])<100);
        await mobile.waitForTimeout(650);await mobile.locator('.reset-combat [data-key=KeyK]').tap();
        await mobile.locator('.reset-combat [data-key=Space]').tap();await mobile.waitForTimeout(50);assert.ok(await center()<moved-60);
        const rect=await canvas.boundingBox();assert.ok(rect.x>=0&&rect.y>=0&&rect.x+rect.width<=width&&rect.y+rect.height<=height);
        await mobile.screenshot({path:`${out}/android-${width}x${height}-combat.png`,fullPage:true});await cdp.detach();
        pass(`Android touch combat ${width}×${height}: native touch hold/release, light/heavy taps, dodge and 48px controls`);
      }
      assert.deepEqual(errors,[]);
      pass(`Android emulation ${width}×${height}: title actions, longest dialogue, six choices, 44px targets, sticky close, slots and touch gallery`);
    }finally{await context.close();}
  }
}
