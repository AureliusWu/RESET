import assert from 'node:assert/strict';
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
  const report = await verifySupportingPortraits({page,project,loadFixture,reset,out,dist});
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
  await page.setViewportSize({width:390,height:844});
  const more = page.locator('[data-reset-control=more]');
  await more.press('Enter');
  await page.locator('[data-control=hide]').waitFor();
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
  await page.setViewportSize(original);
  console.log('PASS Rainy classroom: 6 speaking frames, 44px tools, escape/focus, tap dismissal and hide/restore');
}
