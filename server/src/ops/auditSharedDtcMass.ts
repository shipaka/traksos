// Read-only inspection. No DB, migrations, staging, acceptance or publication.
// tsx src/ops/auditSharedDtcMass.ts <candidate-dir> <editorial-dir> [report.json]
import {readFile,readdir,writeFile} from 'node:fs/promises';
import {join,relative,resolve} from 'node:path';
import {auditSharedDtcMass} from '../domain/sharedDtcMassAudit.ts';
async function readPackets(root:string){
  const input=new Map<string,string>();
  async function visit(dir:string){
    for(const entry of await readdir(dir,{withFileTypes:true})){
      const path=join(dir,entry.name);
      if(entry.isDirectory())await visit(path);
      else if(entry.isFile()&&entry.name.endsWith('.json')){
        const name=relative(root,path).split('\\').join('/');
        const raw=await readFile(path,'utf8');input.set(name,raw);
      }
    }
  }
  await visit(root);return input;
}
async function main(){
  const [candidate,editorial,output,...extra]=process.argv.slice(2);
  if(!candidate||!editorial||extra.length)throw Error('Usage: tsx src/ops/auditSharedDtcMass.ts <candidate-dir> <editorial-dir> [report.json]');
  const result=auditSharedDtcMass(await readPackets(resolve(candidate)),await readPackets(resolve(editorial)));
  if(output)await writeFile(output,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify({summary:result.summary,candidateFailures:result.candidateFailures,nonIntakeFiles:result.nonIntakeFiles,editorialFailures:result.editorialFailures,report:output??null},null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
