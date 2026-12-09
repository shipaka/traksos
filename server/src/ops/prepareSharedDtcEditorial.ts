// Prepare exact editorial review inputs, never stage/approve/publish automatically.
import { readFile } from 'node:fs/promises';
import { prepareEditorialPacket } from '../domain/sharedDtcEditorial.ts';
async function main(){
  const [path]=process.argv.slice(2);
  if(!path||process.argv.length!==3)throw Error('Usage: tsx src/ops/prepareSharedDtcEditorial.ts <editorial-packet.json>');
  const raw:unknown=JSON.parse(await readFile(path,'utf8'));
  if(!raw||typeof raw!=='object'||!('cards' in raw)||!Array.isArray(raw.cards)||raw.cards.length>500)throw Error('Invalid packet');
  const names=new Set<string>();
  for(const row of raw.cards){
    if(typeof row?.package!=='string'||! /^[a-z0-9-]+\.json$/.test(row.package))throw Error('Invalid package');
    names.add(row.package);
  }
  const packages=new Map<string,string>();
  for(const name of names)packages.set(name,await readFile(new URL('../../data/dtc-candidates/'+name,import.meta.url),'utf8'));
  const prepared=prepareEditorialPacket(raw,packages);
  console.log(JSON.stringify({count:prepared.length,publication:'none',records:prepared},null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
