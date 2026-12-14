// Enumerate decision paths, not just scene/line witnesses. Retry loops have an
// explicit finite bound; no claim is made about infinitely repeated deaths.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const dist=resolve(process.env.RESET_DIST||'dist');
const projectBytes=await readFile(resolve(dist,'project.json'));
const project=JSON.parse(projectBytes);
const manifest=JSON.parse(await readFile(resolve(dist,'build-manifest.json'),'utf8'));
const {createProject}=await import(pathToFileURL(resolve(dist,'lib/index.js')));
const create=()=>createProject(project,'https://route-matrix.test/',{settings:{textDelayMs:0,reducedMotion:true}}).session;
const initial=create();
const snapshot=session=>{const save=session.save();save.state.history=[];return save;};

// Optional visual witnesses are collected inside the real route enumeration;
// an authored asset or a fabricated snapshot cannot count as a live witness.
const visualOutput=process.env.RESET_VISUAL_WITNESSES;
const visuals=new Map(), seenVisualLines=new Set();
const noteVisual=(frame,source,session)=>{
  if(!visualOutput)return;
  const text=frame.text??'';
  const lineKey=frame.lineId+'\u0000'+text;
  seenVisualLines.add(lineKey);
  const actions=frame.actions.map(action=>action.id).join(',');
  const combat=frame.actions.length>0&&['faceless_first','faceless_second','c5_echo_fail'].includes(frame.sceneId);
  const stage=frame.stage??{};
  const key=JSON.stringify([frame.sceneId,frame.mode,stage.portrait??null,stage.background??null,stage.cg??null,
    Boolean(stage.document),Boolean(frame.hotspots?.length),combat,actions,Boolean(frame.ending&&!frame.canAdvance)]);
  const previous=visuals.get(key);
  if(previous&&text.length<=previous.textLength)return;
  visuals.set(key,{
    key,sceneId:frame.sceneId,chapter:source.chapter,lineId:frame.lineId,
    mode:frame.mode,speaker:frame.speaker,textLength:text.length,title:frame.title,location:source.location,
    portrait:stage.portrait??null,background:stage.background??null,cg:stage.cg??null,
    document:Boolean(stage.document),hotspots:Boolean(frame.hotspots?.length),ending:frame.ending??null,combat,actions,
    save:snapshot(session)
  });
};

const queue=[{save:snapshot(initial),trace:[],visits:{[project.entry]:1}}];initial.dispose();
const scenes=new Map(project.scenes.map(s=>[s.id,s]));
const reached=new Set(),lines=new Set(),actions=new Set(),terminals=[],recoveries=new Set(),variants=new Set();
const session=create(),branch=create(),replay=create();
let processed=0,boundedEdges=0,transitions=0;
while(queue.length){
  assert.ok(++processed<20000,'Route frontier exceeded the documented finite bound');
  if(processed%1000===0)console.log(`Route frontier ${processed}; pending ${queue.length}; endings ${terminals.length}`);
  const node=queue.pop();session.restore(node.save);
  try{
    let previous=session.getView().frame.sceneId;
    for(let budget=0;budget<5000;budget++){
      const frame=session.getView().frame,source=scenes.get(frame.sceneId);
      if(frame.sceneId!==previous){node.visits[frame.sceneId]=(node.visits[frame.sceneId]||0)+1;previous=frame.sceneId;}
      assert.ok(source,frame.sceneId);reached.add(source.id);
      assert.equal(frame.lineId,source.lines[frame.line].id,source.id);
      const original=source.lines[frame.line],variant=original.variant;
      const stats=node.save.state.stats;
      const alternate=variant&&(stats[variant.stat]||0)>=variant.min;
      assert.equal(frame.text,alternate?variant.text:original.text,frame.lineId);
      if(variant)variants.add(frame.lineId+'/'+Boolean(alternate));
      lines.add(frame.lineId);noteVisual(frame,source,session);
      if(frame.ending&&!frame.canAdvance){
        terminals.push({ending:frame.ending,trace:node.trace,stats:session.save().state.stats});
        replay.restore(session.save());assert.equal(replay.getView().frame.ending,frame.ending);
      }
      if(frame.actions.length){
        for(const action of frame.actions){
          try{
            branch.restore(snapshot(session));assert.equal(branch.act(action.id),true);
            actions.add(source.id+'/'+action.id);
            const target=branch.getView().frame.sceneId,count=(node.visits[target]||0)+1;
            if(count>2){boundedEdges++;continue;}
            if(['death-fifth','death-sixth'].includes(frame.ending))recoveries.add(frame.ending);
            const visits={...node.visits,[target]:count};
            queue.push({save:snapshot(branch),visits,trace:[...node.trace,{scene:source.id,action:action.id}]});transitions++;
          }finally{/* reusable isolated branch runtime */}
        }
        break;
      }
      if(!session.next()){assert.ok(frame.ending,'Unmarked terminal '+source.id);break;}
      assert.ok(budget<4999,'Narrative path failed to terminate');
    }
  }finally{/* reusable primary runtime; every frontier restores its own snapshot */}
}
session.dispose();branch.dispose();replay.dispose();
const reserved=['focus_linwan_open','focus_xiaoman_open','focus_xuqi_open'];
assert.deepEqual(project.scenes.filter(s=>!reached.has(s.id)).map(s=>s.id).sort(),reserved);
const expected=['normal-linwan','normal-xiaoman','normal-xuqi','normal-tinglan','normal-tangli','normal-nanxing','bad-home','bad-station','death-fifth','death-sixth','bad-no-checkpoint','bad-permanent-save','true-end'];
const counts=Object.fromEntries(expected.map(id=>[id,terminals.filter(t=>t.ending===id).length]));
assert.ok(Object.values(counts).every(Boolean),JSON.stringify(counts));
assert.deepEqual([...recoveries].sort(),['death-fifth','death-sixth']);
for(const scene of project.scenes.filter(s=>reached.has(s.id)))for(const choice of scene.choices||[])assert.ok(actions.has(scene.id+'/'+choice.id),'Uncovered authored choice '+scene.id+'/'+choice.id);
const methods=['trust_memory','trust_feeling','trust_night'],routes=['linwan','xiaoman','xuqi','tinglan','tangli','nanxing'];
for(const method of methods)for(const route of routes){
  const matching=terminals.filter(t=>t.trace.some(a=>a.action===method)&&t.trace.some(a=>a.action==='route_'+route));
  assert.ok(matching.some(t=>t.ending==='normal-'+route),method+'/'+route+'/normal');
  assert.ok(matching.some(t=>t.ending==='true-end'),method+'/'+route+'/true');
}
assert.ok(terminals.some(t=>t.ending==='bad-permanent-save'&&t.trace.some(a=>a.action==='create_permanent_save')));
assert.ok(terminals.some(t=>t.ending==='bad-permanent-save'&&t.trace.some(a=>a.action==='fear_and_save')));
const variantCoverage=project.scenes.filter(s=>reached.has(s.id)).flatMap(s=>s.lines.filter(l=>l.variant).map(l=>({line:l.id,base:variants.has(l.id+'/false'),alternate:variants.has(l.id+'/true')})));
assert.ok(variantCoverage.every(v=>v.base||v.alternate),'Unvisited authored variant');
const replayChoices=project.scenes.filter(s=>reached.has(s.id)).flatMap(s=>(s.choices||[]).map(c=>({scene:s.id,action:c.id,next:c.next})));
await mkdir('test-results/final-qa',{recursive:true});
const report={schema:1,status:'PASS',version:project.version,contentFingerprint:manifest.contentFingerprint,reachableScenes:reached.size,canonicalScenes:project.scenes.length,reachableLines:lines.size,authoredChoicesCovered:replayChoices.length,processedFrontiers:processed,transitions,terminalPaths:terminals.length,endings:counts,methodRoutePairs:18,pairsCheckedFor:['normal-end','true-end'],retryPolicy:'At most two entries per scene per path; both repeatable deaths and their recoveries covered. Infinite retry sequences are not enumerated.',boundedEdges,reservedScenes:reserved,reservedPolicy:'Retained legacy route-open nodes have no canonical incoming edge; reviewed as source, not claimed playable.',variantCoverage,choices:replayChoices,paths:terminals};
await writeFile('test-results/final-qa/route-matrix.json',JSON.stringify(report,null,2)+'\n');
if(visualOutput) {
  const declaredPortraits=project.assets.filter(asset=>asset.kind==='portrait').map(asset=>asset.id);
  const usedPortraits=new Set([...visuals.values()].filter(record=>record.portrait).map(record=>record.portrait));
  await writeFile(resolve(visualOutput),JSON.stringify({
    ...report,paths:undefined,witnessMethod:'Bounded real session traversal; declared/seen portrait IDs differ from visible portrait IDs when a CG overlays them',
    projectSha256:createHash('sha256').update(projectBytes).digest('hex'),uniqueSpokenVariants:seenVisualLines.size,declaredPortraits,unvisitedPortraits:declaredPortraits.filter(id=>!usedPortraits.has(id)),
    witnesses:[...visuals.values()].toSorted((a,b)=>a.chapter-b.chapter||a.sceneId.localeCompare(b.sceneId)||a.lineId.localeCompare(b.lineId))
  },null,2)+'\n');
}
console.log(JSON.stringify({...report,paths:undefined},null,2));
