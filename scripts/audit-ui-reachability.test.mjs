import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const script=fileURLToPath(new URL('./audit-ui-reachability.mjs',import.meta.url));
const body='export const candidate = 1;\n';
const hash=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
test('strict inventory recognizes only explicitly pinned inactive candidates',()=>{
 const root=mkdtempSync(join(tmpdir(),'traksos-ui-inventory-'));
 try{
   mkdirSync(join(root,'web/src'),{recursive:true});mkdirSync(join(root,'docs'));
   const write=(p,s)=>writeFileSync(join(root,p),s);
   write('web/src/main.tsx','export {};\n');write('web/src/candidate.ts',body);
   write('docs/REVIEW.md','Not mounted; requires real authority and acceptance.\n');
   const entry={path:'candidate.ts',blob:hash(body),group:'fixture',evidence:'docs/REVIEW.md',blockedBy:'Current authority and acceptance required'};
   const manifest=e=>write('docs/inventory.json',JSON.stringify({version:1,entries:e}));
   const run=(staged=true)=>spawnSync(process.execPath,[script,'--strict',...(staged?['--staged-manifest','docs/inventory.json']:[])],{cwd:root,encoding:'utf8'});
   const check=(status,pattern,staged=true)=>{const r=run(staged);assert.equal(r.status,status,r.stdout+r.stderr);assert.match(r.stdout,pattern);};
   manifest([entry]);
   check(1,/candidateModules/,false);check(0,/stagedModules/);
   write('web/src/unknown.ts','export {};\n');check(1,/unknown\.ts/);rmSync(join(root,'web/src/unknown.ts'));
   write('web/src/candidate.ts',body+'// changed\n');check(1,/Staged content changed/);
   write('web/src/candidate.ts',body);manifest([entry,entry]);check(1,/Duplicate staged entry/);
   manifest([entry]);write('web/src/main.tsx',"import './candidate.ts';\n");check(1,/now reachable/);
   write('web/src/main.tsx','export {};\n');
   const broken="import './absent.ts';\n";write('web/src/candidate.ts',broken);manifest([{...entry,blob:hash(broken)}]);check(1,/candidate\.ts -> \.\/absent\.ts/);
   write('web/src/candidate.ts',body);manifest([entry]);rmSync(join(root,'docs/REVIEW.md'));check(1,/Staged evidence missing/);
 }finally{rmSync(root,{recursive:true,force:true});}
});
