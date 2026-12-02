// Offline conversion of an explicitly obtained upstream JSON. No database writes.
import { readFile,writeFile,stat } from 'node:fs/promises';
import { convertSitrak } from '../domain/sitrakDtcAdapter.ts';
async function main(){
  const args=process.argv.slice(2);
  if(args.length!==2||args.some(a=>a.startsWith('-'))||args[0]===args[1])throw Error('Usage: tsx src/ops/convertSitrakDtc.ts upstream.json staging.json');
  if((await stat(args[0])).size>50_000_000)throw Error('Upstream file too large');
  const result=convertSitrak(await readFile(args[0],'utf8'));
  await writeFile(args[1],result.json,{flag:'wx',mode:0o600});
  console.log(JSON.stringify(result.report,null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
