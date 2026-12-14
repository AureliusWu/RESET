
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkContent,checkReview,hashes,sourceFiles,packageFiles} from './final-review.mjs';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const dist=resolve(process.env.RESET_DIST||resolve(root,'dist'));
const content=await checkContent(root);
if(process.argv.includes('--subject')){
  if(process.argv.includes('--stable'))throw Error('--subject is read-only and cannot run as stable acceptance');
  const manifest=JSON.parse(await readFile(resolve(dist,'build-manifest.json'),'utf8'));
  if(manifest.version!=='reset-v1.3.2')throw Error('Expected the v1.3.2 package');
  const sourceCommit=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  process.stdout.write(JSON.stringify({
    version:manifest.version,contentFingerprint:manifest.contentFingerprint,sourceCommit,
    sourceSha256:await hashes(root,sourceFiles),packageSha256:await hashes(dist,packageFiles)
  },null,2)+'\n');
}else{
  const review=process.argv.includes('--stable')?await checkReview(root,dist):'PENDING_INDEPENDENT_REVIEW';
  console.log(JSON.stringify({status:'PASS',content,review},null,2));
}
