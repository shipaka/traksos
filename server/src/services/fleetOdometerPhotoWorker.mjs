// Dedicated child process, never imported into the HTTP process. Only stdin
// bytes and a fixed MIME argument, no path or external fetch. No user data logs.
import sharp from 'sharp';
const limits={bytes:1400000,pixels:8000000,edge:4096};
const mime=process.argv[2];
const formats={'image/jpeg':'jpeg','image/png':'png','image/webp':'webp'};
try{
  if(!Object.hasOwn(formats,mime))process.exit(2);
  // Restrict libvips loaders in this isolated worker, not globally in API.
  sharp.block({operation:['VipsForeignLoad']});
  sharp.unblock({operation:['VipsForeignLoadJpeg','VipsForeignLoadPng','VipsForeignLoadWebp']});
  sharp.cache(false);sharp.concurrency(1);
  let length=0;const chunks=[];
  for await(const chunk of process.stdin){
    length+=chunk.length;if(length>limits.bytes)process.exit(2);
    chunks.push(chunk);
  }
  if(length<1000)process.exit(2);
  const bytes=Buffer.concat(chunks,length);
  const image=sharp(bytes,{failOn:'warning',limitInputPixels:limits.pixels,
    limitInputChannels:4,sequentialRead:true,animated:false,unlimited:false});
  const m=await image.metadata();
  if(m.format!==formats[mime]||!Number.isInteger(m.width)||!Number.isInteger(m.height)||
    m.width<1||m.height<1||m.width>limits.edge||m.height>limits.edge||
    m.width*m.height>limits.pixels||(m.pages??1)!==1||
    m.exif||m.xmp||m.iptc)process.exit(2);
  // Force the entire image to decode; header-only checks are insufficient.
  const {data,info}=await image.removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
  if(info.width!==m.width||info.height!==m.height||info.channels!==3||
    data.length!==m.width*m.height*3)process.exit(2);
  process.exit(0);
}catch{process.exit(2);}
