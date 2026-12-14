import { readFile, rm, writeFile, readdir, copyFile, mkdir } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';
import process from 'node:process';
import { pngIcon } from './pwa-assets.mjs';
import { loadContentPacks } from './content-packs.mjs';
import { loadAssetManifest } from './assets.mjs';
import { compilePortraitCues } from './portrait-cues.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const lock = JSON.parse(await readFile(resolve(root, 'ENGINE.lock.json'), 'utf8'));
const engine = resolve(process.env.VN_ENGINE_PATH || resolve(root, '..', 'VN-Engine-v2'));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const projectFile = resolve(root, 'game/project.json');
const audioFile = resolve(root, 'game/audio.json');
const buildProjectFile = resolve(root, 'game/.project.build.json');
const output = resolve(root, 'dist');

function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    encoding: 'utf8',
    shell: process.platform === 'win32' && /\.cmd$/i.test(command)
  });
  if (result.error) {
    console.error(`Failed to run ${command}:`, result.error);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function mergeStage(left = {}, right = {}) {
  return {
    ...left,
    ...right,
    defaults: { ...(left.defaults ?? {}), ...(right.defaults ?? {}) },
    speakers: { ...(left.speakers ?? {}), ...(right.speakers ?? {}) },
    scenes: { ...(left.scenes ?? {}), ...(right.scenes ?? {}) },
    lines: { ...(left.lines ?? {}), ...(right.lines ?? {}) }
  };
}

function applyPack(project, pack) {
  if (!pack?.id) throw new Error('Content pack is missing id');
  if ((pack.assets?.length ?? 0) > 0 || (pack.replaceAssets?.length ?? 0) > 0) {
    throw new Error(`R2 content pack ${pack.id} must not own assets; use game/assets/manifest.json`);
  }
  const scenes = new Map(project.scenes.map(scene => [scene.id, scene]));
  for (const scene of pack.scenes ?? []) {
    if (scenes.has(scene.id)) throw new Error(`Content pack ${pack.id} duplicates scene ${scene.id}`);
    scenes.set(scene.id, scene);
  }

  return {
    ...project,
    ...(pack.version ? { version: pack.version } : {}),
    stats: { ...(project.stats ?? {}), ...(pack.stats ?? {}) },
    scenes: [...scenes.values()],
    stage: mergeStage(project.stage, pack.stage)
  };
}

async function walkFiles(directory) {
  const result = [];
  async function visit(path) {
    for (const entry of (await readdir(path, { withFileTypes: true })).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)) {
      const absolute = resolve(path, entry.name);
      if (entry.isDirectory()) await visit(absolute);
      else result.push({ name: relative(directory, absolute).split(sep).join('/'), bytes: await readFile(absolute) });
    }
  }
  await visit(directory);
  return result;
}

async function injectGameRuntime(project) {
  await copyFile(resolve(root, 'game/assets/generated/music-manifest.json'), resolve(output, 'music-manifest.json'));
  await copyFile(resolve(root, 'game/assets/generated/sfx-manifest.json'), resolve(output, 'sfx-manifest.json'));
  const directionData=JSON.parse(await readFile(resolve(root,'game/direction/cues.json'),'utf8'));
  await writeFile(resolve(output,'direction-data.mjs'),'export default '+JSON.stringify(directionData)+';\n');
  const uiRuntimeDir = resolve(root, 'game/assets/4k/runtime/ui'), uiOutputDir = resolve(output, 'assets/4k/runtime/ui');
  await mkdir(uiOutputDir, { recursive: true });
  for (const file of ['title-key-visual.webp','save-anomaly.webp','ending-collection-header.webp','cg-gallery-header.webp','combat-hud-key-visual.webp']) {
    await copyFile(resolve(uiRuntimeDir, file), resolve(uiOutputDir, file));
  }
  for (const file of ['README.md', 'LICENSE.md', 'CHANGELOG_v1.3.2.md']) {
    await copyFile(resolve(root, file), resolve(output, file));
  }
  for (const file of ['direction.mjs','direction.css','sfx.mjs','combat.mjs','meta.mjs','archive.mjs','archive-data.mjs','experience.css','experience.mjs','ui.mjs','pwa.mjs']) {
    await copyFile(resolve(root, 'game/runtime', file), resolve(output, file));
  }
  const htmlPath=resolve(output,'index.html');
  await writeFile(htmlPath,(await readFile(htmlPath,'utf8')).replace('width=device-width,initial-scale=1','width=device-width,initial-scale=1,viewport-fit=cover').replace('</head>','<link rel="stylesheet" href="./experience.css"><link rel="stylesheet" href="./direction.css"><meta name="theme-color" content="#1d393e"><link rel="apple-touch-icon" href="./icon-192.png"></head>'));
  const appPath = resolve(output, 'app.mjs');
  let app = await readFile(appPath, 'utf8');
  const pagehide = "window.addEventListener('pagehide',event=>{if(!event.persisted)game.dispose();});";
  if (!app.includes(pagehide)) throw new Error('VN Engine packaged app entry changed; RESET runtime injection needs review');
  app = app.replace(pagehide, "const [{mountCombatBridge},{mountMetaBridge},{mountArchiveBridge},{mountExperienceBridge},{mountUiBridge},{mountSfxBridge},{mountDirectionBridge},{default:directionData}]=await Promise.all([import('./combat.mjs'),import('./meta.mjs'),import('./archive.mjs'),import('./experience.mjs'),import('./ui.mjs'),import('./sfx.mjs'),import('./direction.mjs'),import('./direction-data.mjs')]);const direction=mountDirectionBridge(game,project,directionData),sfx=mountSfxBridge(game,project),combat=mountCombatBridge(game,{playSfx:sfx.play,stopSfx:sfx.stop}),meta=mountMetaBridge(game),archive=mountArchiveBridge(game,project,meta),experience=mountExperienceBridge(game,project),ui=mountUiBridge(game,project);window.addEventListener('pagehide',event=>{if(!event.persisted){ui.dispose();experience.dispose();archive.dispose();meta.dispose();combat.dispose();sfx.dispose();direction.dispose();game.dispose();}});");
  const workerStart=app.indexOf("if('serviceWorker' in navigator)"), catchStart=app.indexOf('\ncatch(failure)',workerStart);
  if(workerStart<0||catchStart<0)throw new Error('Packaged PWA entry changed; review work-level registration');
  app=app.slice(0,workerStart)+"await (await import('./pwa.mjs')).registerGamePwa();}\n"+app.slice(catchStart);
  await writeFile(appPath, app);
  for(const size of [192,512])await writeFile(resolve(output,`icon-${size}.png`),pngIcon(size));
  const manifestPath=resolve(output,'manifest.webmanifest'), webmanifest=JSON.parse(await readFile(manifestPath,'utf8'));
  webmanifest.lang='zh-CN';webmanifest.orientation='any';
  webmanifest.icons.push(...[192,512].map(size=>({src:`icon-${size}.png`,sizes:`${size}x${size}`,type:'image/png',purpose:'any'})));
  await writeFile(manifestPath,JSON.stringify(webmanifest));

  const { fingerprintFiles, renderWorker } = await import(pathToFileURL(resolve(engine, 'tools/pwa.mjs')).href);
  const packagedManifest = JSON.parse(await readFile(resolve(output, 'build-manifest.json'), 'utf8'));
  const core = (await walkFiles(output)).filter(file => !['sw.js', 'build-manifest.json'].includes(file.name));
  const fingerprint = fingerprintFiles(core);
  const worker = Buffer.from(renderWorker({ namespace: 'vn-self-' + project.game, version: fingerprint, urls: core.map(file => file.name) }));
  await writeFile(resolve(output, 'sw.js'), worker);
  const finalFiles = [...core, { name: 'sw.js', bytes: worker }];
  const metadata = {
    schema: 1,
    game: project.game,
    version: project.version,
    engine: packagedManifest.engine,
    contentFingerprint: fingerprint,
    extensions: ['reset-combat-v1', 'reset-meta-v1', 'reset-portrait-set-v1', 'reset-scene-art-v1', 'reset-archive-v1', 'reset-responsive-v1', 'reset-ui-key-visual-v1', 'reset-art-completeness-v1', 'reset-art-visual-gate-v1', 'reset-asset-schema-v1', 'reset-music-r1', 'reset-sfx-r1', 'reset-direction-r1'],
    files: finalFiles.map(file => ({ name: file.name, size: file.bytes.length, sha256: createHash('sha256').update(file.bytes).digest('hex') }))
  };
  await writeFile(resolve(output, 'build-manifest.json'), JSON.stringify(metadata, null, 2) + '\n');
}

if (process.env.ALLOW_ENGINE_DRIFT !== '1') {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: engine, encoding: 'utf8' });
  if (head.status !== 0) throw new Error('VN Engine v2 repository is unavailable; set VN_ENGINE_PATH.');
  if (head.stdout.trim() !== lock.commit) throw new Error(`VN Engine v2 must be at ${lock.commit}; set ALLOW_ENGINE_DRIFT=1 only for deliberate engine development.`);
}

run(process.execPath, [resolve(root, 'scripts/generate-audio.mjs')], root);
let project = JSON.parse(await readFile(projectFile, 'utf8'));
if ((project.assets?.length ?? 0) !== 0) throw new Error('R2 asset schema requires game/project.json assets to stay empty');
for (const { pack } of (await loadContentPacks(root)).packs) project = applyPack(project, pack);
const assetManifest = await loadAssetManifest(root);
project = { ...project, assets: assetManifest.production };
const audio = JSON.parse(await readFile(audioFile, 'utf8'));
// R1 owns transitions; retire inherited full-stage flashes and shakes.
const stage = mergeStage(project.stage,audio.stage);
for (const group of ['defaults','scenes','lines']) {
  if(group==='defaults')delete stage.defaults.effect;
  else for(const [id,value] of Object.entries(stage[group])){stage[group][id]={...value};delete stage[group][id].effect;}
}
const buildProject = compilePortraitCues({
  ...project,
  stage,
  assets: [...project.assets, ...(audio.assets ?? [])]
}, JSON.parse(await readFile(resolve(root, 'game/visual/r5-speaker-policy.json'), 'utf8')));
await writeFile(buildProjectFile, JSON.stringify(buildProject, null, 2) + '\n');

try {
  run(npm, ['run', 'build'], engine);
  await rm(output, { recursive: true, force: true });
  run(process.execPath, [resolve(engine, 'tools/package-game.mjs'), buildProjectFile, output], root);
  await injectGameRuntime(buildProject);
  console.log(`回留 ${buildProject.version} build completed with VN Engine v2 ${lock.version} @ ${lock.commit.slice(0, 12)} + RESET combat/meta/canonical-asset runtime`);
} finally {
  await rm(buildProjectFile, { force: true });
}
