import { build } from 'esbuild';
import { mkdir,mkdtemp,rm,writeFile } from 'node:fs/promises';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { join } from 'node:path';

export async function buildMiniTechBaseIllustrations(){
 const dir=await mkdtemp(fileURLToPath(new URL('./.mini-figure-build-',import.meta.url)));
 const bundled=join(dir,'render.mjs');
 try{
  await build({stdin:{
    contents:"export {generateMiniTechBaseIllustrations} from './ops/exportMiniTechBaseIllustrations.tsx';"+
     "\nexport {parseMiniTechBaseIllustrations} from '../server/src/domain/miniSharedTechBaseIllustration.ts';",
    resolveDir:fileURLToPath(new URL('.',import.meta.url)),sourcefile:'mini-figure-entry.mjs',
   },outfile:bundled,bundle:true,platform:'node',format:'esm',target:'node22',jsx:'automatic',
   packages:'external',logLevel:'warning'});
  const {generateMiniTechBaseIllustrations,parseMiniTechBaseIllustrations}=await import(pathToFileURL(bundled).href);
  const raw=JSON.stringify(generateMiniTechBaseIllustrations());
  // Reject a package the live reader would reject, before replacing the last output.
  try{parseMiniTechBaseIllustrations(raw);}
  catch(error){throw new Error('Mini illustration manifest failed the server read contract', {cause:error});}
  const target=new URL('../server/generated/',import.meta.url);
  await mkdir(target,{recursive:true});
  await writeFile(new URL('mini-techbase-illustrations.json',target),raw);
 }finally{await rm(dir,{recursive:true,force:true});}
}
