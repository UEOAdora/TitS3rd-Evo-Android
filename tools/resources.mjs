import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import validator from 'gltf-validator';
import {openArchiveSource} from './plain-source.mjs';
import {generateAtlas} from './atlas-plan.mjs';

const repo=fileURLToPath(new URL('../',import.meta.url));
const input=path.resolve(process.argv[2] || path.join(repo,'resources'));
process.chdir(repo);
const generated=!fs.existsSync(path.join(input,'runtime-manifest.json'));
const target=path.resolve('build/readable-assets');
const data=path.join(input,'data.psarc'), media=path.join(input,'data0.psarc');
fs.mkdirSync('build',{recursive:true});
if(generated){
  for(const file of [data,media]) openArchiveSource(file).close();
  if(fs.existsSync(target)) throw Error('Move the existing build/readable-assets aside before rebuilding');
}
const root=generated?fs.mkdtempSync('build/export-'):input;
const out=path.resolve(root);
const scene=path.join(out,'test-scene');
const read=rel=>JSON.parse(fs.readFileSync(path.join(out,rel),'utf8'));
function run(...args){
  const r=spawnSync(process.execPath,args,{stdio:'inherit',env:{...process.env,BROOK_ASSETS:out}});
  if(r.error)throw r.error;
  if(r.status!==0)throw Error('Failed: '+args.join(' '));
}
if(generated){
  run('tools/build-readable-catalog.mjs',input,out);
  run('tools/p0-scene-runtime.mjs',data);
  run('tools/p1-semantics-battle.mjs',data);
}
const digest=createHash('sha256');
const results=[];
for(const name of fs.readdirSync(scene,{recursive:true}).sort()){
  if(!/\.(glb|png)$/i.test(name))continue;
  const bytes=fs.readFileSync(path.join(scene,name));
  const relPath=name.replaceAll('\\','/');
  digest.update(relPath+'\0').update(createHash('sha256').update(bytes).digest());
  if(!/\.glb$/i.test(name)) continue;
  const {validatorVersion,issues}=await validator.validateBytes(new Uint8Array(bytes),{uri:relPath,maxIssues:0});
  results.push({file:path.basename(name),relPath,validatorVersion,...issues});
}
const summary={validatorVersion:validator.version(),totalGlbFiles:results.length,
  zeroErrorCount:results.filter(r=>!r.numErrors).length,results};
for(const k of ['Errors','Warnings','Infos','Hints'])summary['total'+k]=results.reduce((n,r)=>n+r['num'+k],0);
const reportPath='gltf-audit/gltf-validation-report.json';
const report=read(reportPath);
if(generated){
  report.khronosOfficialValidator=summary;
  fs.writeFileSync(path.join(out,reportPath),JSON.stringify(report,null,2));
  run('tools/p2-media-coverage.mjs',data,media);
}
const failures=results.filter(r=>r.numErrors).map(r=>r.file).sort();
console.log('GLB errors in', failures,'total errors',summary.totalErrors);
if(results.length!==22 || failures.join(',')!=='ch30900a.glb,ef_bird.glb' ||
   summary.totalErrors!==report.khronosOfficialValidator.totalErrors) throw Error('GLB baseline mismatch');
for(const file of Object.values(read('test-scene/t3100/scene-bundle.json').assets))
  if(!fs.statSync(path.join(scene,'t3100',file)).size)throw Error('Empty asset: '+file);
generateAtlas(fs.mkdtempSync('build/atlas-'),path.join(scene,'t3100/characters/ch00060'));
run('--test','tools/*.test.mjs');
const hash=digest.digest('hex');
console.log('Scene PNG/GLB SHA-256:',hash);
if(generated)fs.renameSync(out,target);
console.log('Verified V2:',generated?target:out);
