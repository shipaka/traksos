import { build } from 'esbuild';
import { mkdir,mkdtemp,rm,writeFile } from 'node:fs/promises';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { join } from 'node:path';

export async function buildMiniTechBaseIllustrations(){
 const dir=await mkdtemp(fileURLToPath(new URL('./.mini-figure-build-',import.meta.url)));
 const bundled=join(dir,'render.mjs');
 try{
  await build({entryPoints:[fileURLToPath(new URL('./src/ops/exportMiniTechBaseIllustrations.tsx',import.meta.url))],
   outfile:bundled,bundle:true,platform:'node',format:'esm',target:'node22',jsx:'automatic',
   packages:'external',logLevel:'warning'});
  const {generateMiniTechBaseIllustrations}=await import(pathToFileURL(bundled).href);
  const target=new URL('../server/generated/',import.meta.url);
  await mkdir(target,{recursive:true});
  await writeFile(new URL('mini-techbase-illustrations.json',target),JSON.stringify(generateMiniTechBaseIllustrations()));
 }finally{await rm(dir,{recursive:true,force:true});}
}
