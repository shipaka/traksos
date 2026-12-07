import {readdirSync,statSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export function inventory(directory){
  return readdirSync(directory).filter(name=>name.endsWith('.test.ts'))
    .filter(name=>statSync(join(directory,name)).isFile()).sort();
}
export function partition(names,count){
  if(!Number.isSafeInteger(count)||count<1||count>names.length||new Set(names).size!==names.length)
    throw Error('Invalid test shard count or inventory');
  const shards=Array.from({length:count},()=>[]);
  [...names].sort().forEach((name,index)=>shards[index%count].push(name));
  const flat=shards.flat();
  if(flat.length!==names.length||new Set(flat).size!==names.length||shards.some(s=>!s.length))
    throw Error('Incomplete or duplicate test inventory');
  return shards;
}
export function parseIndex(index,count){
  if(!/^\d+$/.test(index??'')||!/^\d+$/.test(count??''))throw Error('Missing numeric shard arguments');
  const i=Number(index),n=Number(count);
  if(!Number.isSafeInteger(i)||!Number.isSafeInteger(n)||i<0||n<1||i>=n)throw Error('Invalid shard index');
  return [i,n];
}
function main(){
  const [i,n]=parseIndex(process.argv[2],process.argv[3]);
  const all=inventory(join(root,'server','test'));
  const files=partition(all,n)[i];
  console.log('Server shard '+(i+1)+'/'+n+': '+files.length+' of '+all.length+' test files');
  for(const name of files)console.log('  '+name);
  const run=spawnSync(process.execPath,['--import','tsx','--test','--test-concurrency=1',...files.map(name=>'test/'+name)],
    {cwd:join(root,'server'),stdio:'inherit',env:process.env});
  if(run.error)throw run.error;
  if(run.signal||run.status===null)throw Error('Server shard terminated without exit status: '+run.signal);
  process.exitCode=run.status;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)main();
