import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {bad,HttpError} from '../http/router.ts';
import type {OdometerPhotoValidator} from './fleetOdometerEvidence.ts';
const worker=fileURLToPath(new URL('./fleetOdometerPhotoWorker.mjs',import.meta.url));
const busy=()=>new HttpError(503,'odometer_decoder_busy','Проверка фото занята. Повторите позже.');
const invalid=()=>bad('bad_image','Нужна читаемая фотография JPEG, PNG или WebP без персональных метаданных');
function matches(mime:string,b:Buffer){
  if(mime==='image/jpeg')return b[0]===255&&b[1]===216&&b[2]===255&&b[b.length-2]===255&&b[b.length-1]===217;
  if(mime==='image/png')return b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
  return mime==='image/webp'&&b.length>=12&&b.toString('ascii',0,4)==='RIFF'&&
    b.toString('ascii',8,12)==='WEBP'&&b.readUInt32LE(4)+8===b.length;
}
// Process-local concurrency is a resource bound, not an authorization or
// durable rate limit. Keep the reservation until the child actually exits.
let active=0;
export const validateFleetOdometerPhoto:OdometerPhotoValidator=async(mime,body)=>{
  if(!Buffer.isBuffer(body)||body.length<1000||body.length>1400000||!matches(mime,body))throw invalid();
  if(active>=2)throw busy();
  active++;
  try{
    await new Promise<void>((resolve,reject)=>{
      // No shell, no request-supplied paths or arguments other than whitelisted
      // MIME. Do not pass server secrets or DB connection variables to decoder.
      const child=spawn(process.execPath,['--max-old-space-size=64',worker,mime],{
        stdio:['pipe','ignore','ignore'],env:{PATH:process.env.PATH??'',NODE_ENV:'production',
          UV_THREADPOOL_SIZE:'1'},windowsHide:true
      });
      let timedOut=false,failed=false;
      const timer=setTimeout(()=>{timedOut=true;child.kill('SIGKILL');},8000);
      child.on('error',()=>{failed=true;});
      child.stdin.on('error',()=>{/* close reports decoder outcome */});
      child.once('close',(code,signal)=>{
        clearTimeout(timer);
        if(timedOut||failed||signal||code!==0&&code!==2)reject(busy());
        else if(code===2)reject(invalid());
        else resolve();
      });
      child.stdin.end(body);
    });
  }finally{active--;}
};
