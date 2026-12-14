import assert from 'node:assert/strict';
import { clickViewControl } from './toolbar-browser.mjs';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifySupportingPortraits } from './supporting-portraits-browser.mjs';
const dist = resolve(process.env.RESET_DIST || 'dist'), out = resolve('test-results/supporting-runtime');
await mkdir(out, { recursive: true });
const { chromium } = await import(pathToFileURL(resolve(process.env.VN_ENGINE_PATH || '../VN-Engine-v2', 'node_modules/playwright/index.mjs')));
const project = JSON.parse(await readFile(resolve(dist, 'project.json'), 'utf8'));
const server = createServer(async (req,res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (!path.startsWith('/play/')) throw Error('route');
    const file = resolve(dist, path.slice(6) || 'index.html'); if (!file.startsWith(dist + sep)) throw Error('path');
    const mime = {'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.wav':'audio/wav','.webmanifest':'application/manifest+json'};
    res.writeHead(200, {'Content-Type': mime[extname(file)] || 'application/octet-stream'}); res.end(await readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
let browser;
try {
  browser = await chromium.launch({ headless: true, ...(process.env.RESET_CHROMIUM_EXECUTABLE ? {executablePath:process.env.RESET_CHROMIUM_EXECUTABLE} : {}), args: ['--no-sandbox','--disable-dev-shm-usage'] });
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: {width:1280,height:900} });
  await context.addInitScript(() => localStorage.setItem('vn-engine:reset:settings', JSON.stringify({textDelayMs:0,reducedMotion:true,music:false,soundEffects:false,voiceEnabled:false})));
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/play/`);
  const enter = async () => { await page.locator('[data-reset-enter]').click(); await page.locator('.reset-title-gate').waitFor({state:'detached'}); };
  await enter();
  const reset = async () => { await page.reload(); await enter(); };
  await verifyRainyClassroom(page);
  await reset();
  const loadFixture = async save => {
    await page.locator('[data-control=settings]').click();
    await page.locator('input[type=file]').setInputFiles({name:'canonical-npc-witness.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(save))});
    await page.locator('.vn-modal').waitFor({state:'hidden'});
  };
  const report = await verifySupportingPortraits({page,project,loadFixture,reset,out,dist,checkComposition:verifyEnsembleComposition});
  assert.deepEqual(errors, []); console.log(JSON.stringify({status:report.status,runtimeVisible:report.runtimeVisible,domVisible:report.domVisible,viewportChecks:report.records.length,sequentialLines:report.sequences.length}));
} finally { await browser?.close(); await new Promise(r => server.close(r)); }

// Reproduce the reported frame via the title and keyboard. A decoded image
// alone can pass the cast gate even if its shoes float high above the text.
async function verifyRainyClassroom(page) {
  const original = page.viewportSize();
  const current = () => page.locator('.vn-engine').getAttribute('data-line');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  const expected = 'r1_prologue_1842_pre03_01';
  assert.equal(await current(), expected);
  await page.locator('.vn-portrait[data-asset="xujiashu/neutral"]').waitFor();
  for (const [width,height] of [[1600,1050],[390,844],[320,568],[844,390],[568,320],[3840,2160]]) {
    await page.setViewportSize({width,height});
    const layout = await page.evaluate(async () => {
      const image = document.querySelector('.vn-portrait');
      await image.decode();
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const portrait = image.getBoundingClientRect();
      const reading = document.querySelector('.vn-reading');
      const rail = document.querySelector('.reset-toolbar-controls');
      const controls = [...document.querySelectorAll('.vn-toolbar button')]
        .filter(b => b.getClientRects().length).map(b => b.getBoundingClientRect());
      return {
        gap: reading.getBoundingClientRect().top - portrait.bottom,
        // Source is 9:16. A wider frame with cover must crop from the top,
        // not contain the full floating sprite or clip the speaker's face.
        framed: getComputedStyle(image).objectFit === 'cover' &&
          getComputedStyle(image).objectPosition.endsWith(' 0%') && portrait.width / portrait.height > .65,
        clipped: reading.scrollHeight > reading.clientHeight + 1 || rail.scrollWidth > rail.clientWidth + 1,
        touch: controls.every(r => r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight)
      };
    });
    assert.ok(Math.abs(layout.gap) <= 1 && layout.framed, width + ': wrong speaking frame');
    assert.ok(!layout.clipped && layout.touch, width + ': clipped dialogue or unreachable controls');
  }
  // The previous check leaves the viewport at 4K. Wait for the compact
  // matchMedia change (which dismisses stale menus) to paint before opening it
  // by keyboard; Locator.press alone can focus while that resize is pending.
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(() => innerWidth===390 && innerHeight===844);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const more = page.getByRole('button',{name:'更多操作',exact:true});
  const hide = page.locator('[data-control=hide]');
  await more.waitFor({state:'visible'});
  assert.equal(await hide.isHidden(),true,'compact actions start collapsed');
  await more.focus();
  assert.equal(await more.evaluate(b=>b===document.activeElement),true,'keyboard focus must be on More');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('[data-reset-control=more]').getAttribute('aria-expanded')==='true');
  await hide.waitFor({state:'visible'});
  await page.keyboard.press('Escape');
  assert.equal(await more.evaluate(b => b === document.activeElement && b.getAttribute('aria-expanded') === 'false'),true);
  await more.click();
  await page.locator('.vn-reading').click();
  assert.equal(await current(),expected,'dismissing tools must not advance the line');
  assert.equal(await more.getAttribute('aria-expanded'),'false');
  await more.click();
  await page.locator('[data-control=hide]').click();
  await page.locator('.vn-restore').click();
  await page.locator('.vn-reading').waitFor();
  assert.equal(await current(),expected);
  await page.setViewportSize({width:800,height:600});
  assert.equal(await more.isVisible(),true,'compact native-size window must expose More');
  assert.equal(await page.locator('[data-control=restart]').isVisible(),false,'New Game is grouped under More at this size');
  await clickViewControl(page,'restart');
  assert.equal(await current(),'r1_prologue_1842_pre01_01','visible More → New Game must truly restart');
  assert.equal(await more.getAttribute('aria-expanded'),'false');
  await page.setViewportSize(original);
  console.log('PASS Rainy classroom: 6 speaking frames, 44px tools, menu focus/dismissal/hide, and an 800x600 New Game through More');
}

async function verifyEnsembleComposition({page,project,sceneEntries,loadFixture,out,dist}) {
  const view = page.viewportSize();
  const { createProject } = await import(pathToFileURL(resolve(dist,'lib/index.js')).href);
  const { session } = createProject(project,'https://reset.test/',{settings:{textDelayMs:0,reducedMotion:true}});
  const cases = [
    {scene:'linwan_shadow',line:'l004',portrait:'linwan/worried'},
    {scene:'linwan_shadow',line:'r1_linwan_shadow_pre03_01',portrait:'lincheng/neutral'},
    {scene:'underpass_warning',line:'c2u002',portrait:'xuqi/serious',clue:'phone'},
    {scene:'archive_erased_map',line:'r1_archive_erased_map_pre04_01',portrait:'shenyanqiu/neutral',clue:'map'},
    {scene:'c5_echo_fail',line:'c5f002',portrait:'echochen/neutral',distance:true}
  ];
  try {
    for (const [width,height] of [[390,844],[844,390]]) {
      await page.setViewportSize({width,height});
      const readingShots=[];
      for (const item of cases) {
        session.restore(sceneEntries[item.scene]);
        while (session.getView().frame.lineId!==item.line) {
          assert.equal(session.getView().frame.sceneId,item.scene);
          assert.equal(session.next(),true,'authored line unreachable: '+item.line);
        }
        const save=session.save();save.state.history=[];
        await loadFixture(save);
        const portrait=page.locator('.vn-portrait[data-asset="'+item.portrait+'"]');
        await portrait.waitFor();
        const geometry=await portrait.evaluate(async (img,clue)=>{
          await img.decode();
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          const stage=document.querySelector('.vn-stage').getBoundingClientRect();
          const reading=document.querySelector('.vn-reading').getBoundingClientRect();
          const box=img.getBoundingClientRect();
          const css=getComputedStyle(img);
          const clueBox=clue?document.querySelector('.reset-story-prop-'+clue+' svg').getBoundingClientRect():null;
          return { x:box.x, y:box.y, height:box.height, width:box.width, fit:css.objectFit,
            top:stage.top, gap:reading.top-box.bottom, reading:reading.top,
            clue:clueBox?{top:clueBox.top,bottom:clueBox.bottom,width:clueBox.width}:null };
        },item.clue??null);
        assert.ok(geometry.y>=geometry.top-1 && Math.abs(geometry.gap)<=1,item.line+': no float or overflow');
        if(item.distance)assert.equal(geometry.fit,'contain','anomalies retain their whole silhouette');
        else {
          assert.equal(geometry.fit,'cover',item.line+': ordinary speakers use the conversation crop');
          assert.ok(geometry.height/geometry.width<=1.34,item.line+': feet should stay beyond the stage crop');
        }
        if(item.clue) {
          assert.ok(geometry.clue.width>=60,item.line+': evidence is legible');
          assert.ok(geometry.clue.top>=geometry.top && geometry.clue.bottom<=geometry.reading-2,item.line+': full SVG remains above dialogue');
        }
        if(item.scene==='linwan_shadow') readingShots.push(geometry);
        await page.screenshot({path:resolve(out,'composition-'+width+'x'+height+'-'+item.line+'.png'),animations:'disabled'});
      }
      const [lead,support]=readingShots;
      assert.ok(Math.abs(lead.height-support.height)<=2 && Math.abs(lead.x-support.x)<=2 && Math.abs(lead.y-support.y)<=2,
        'same scene must not reframe when a lead hands the conversation to a supporting character');
    }
  } finally {
    session.dispose();
    await page.setViewportSize(view);
  }
  console.log('PASS Canonical dialogue framing: same-room lead and support, two full clues, and full anomaly silhouette across two mobile postures');
}
