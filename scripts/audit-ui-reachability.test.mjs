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

test('inactive CSS must be explicitly pinned and cannot hide a reachable or changed style',()=>{
 const root=mkdtempSync(join(tmpdir(),'traksos-ui-css-'));
 try{
   mkdirSync(join(root,'web/src'),{recursive:true});mkdirSync(join(root,'docs'));
   const write=(p,s)=>writeFileSync(join(root,p),s);
   const css='.candidate { color: red; }\n';
   write('web/src/main.tsx','export {};\n');write('web/src/candidate.css',css);
   write('docs/REVIEW.md','Not mounted; requires real authority and acceptance.\n');
   const entry={path:'candidate.css',blob:hash(css),group:'fixture',evidence:'docs/REVIEW.md',blockedBy:'Current authority and acceptance required'};
   const manifest=e=>write('docs/inventory.json',JSON.stringify({version:1,entries:e}));
   const run=()=>spawnSync(process.execPath,[script,'--strict','--staged-manifest','docs/inventory.json'],{cwd:root,encoding:'utf8'});
   const check=(status,pattern)=>{const r=run();assert.equal(r.status,status,r.stdout+r.stderr);assert.match(r.stdout,pattern);};
   manifest([]);check(1,/candidate\.css/);
   manifest([entry]);check(0,/"candidateStyles": \[\]/);
   write('web/src/candidate.css',css+'/* changed */');check(1,/Staged content changed/);
   write('web/src/candidate.css',css);write('web/src/main.tsx',"import './candidate.css';\n");check(1,/now reachable/);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('active shop import accepts only the approved existing dependency-free shared leaf',()=>{
 const root=mkdtempSync(join(tmpdir(),'traksos-ui-shared-shop-'));
 try{
   mkdirSync(join(root,'web/src'),{recursive:true});
   mkdirSync(join(root,'server/src/domain'),{recursive:true});
   const write=(p,s)=>writeFileSync(join(root,p),s);
   const name='server/src/domain/shopSearchTerms.ts';
   const entry='web/src/main.tsx';
   const main=(p)=>write(entry,`import { candidate } from '../../${p}';\nexport { candidate };\n`);
   const check=(expected)=>{const r=spawnSync(process.execPath,[script,'--strict'],{cwd:root,encoding:'utf8'});assert.equal(r.status,expected,r.stdout+r.stderr);};
   main(name);
   check(1);
   write(name,body);
   check(0);
   write(name,"export { candidate } from './other.ts';\n");
   check(1);
   const other='server/src/domain/other.ts';
   write(other,body);
   main(other);
   check(1);
 }finally{rmSync(root,{recursive:true,force:true});}
});
