import {inflateSync,deflateSync} from 'node:zlib';
// Deliberately narrow PNG subset; no SVG, animation, profiles or metadata.
// Preserve only CRC-checked IHDR/IDAT/IEND for noninterlaced 8-bit RGB/RGBA.
const signature=Buffer.from([137,80,78,71,13,10,26,10]);
const maxBytes=1500000;
const crcTable=Array.from({length:256},(_,i)=>{
 let c=i;
 for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);
 return c>>>0;
});
function crc(b:Buffer){
 let c=0xffffffff;
 for(const n of b)c=crcTable[(c^n)&255]^(c>>>8);
 return (c^0xffffffff)>>>0;
}
export function normalizeGalleryPng(dataUrl:string){
 const match=/^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
 if(!match||match[1].length>2000000)throw new Error('Требуется PNG до 1,5 МБ');
 const input=Buffer.from(match[1],'base64');
 if(input.length>maxBytes||!input.subarray(0,8).equals(signature))throw new Error('Некорректный PNG');
 let pos=8,width=0,height=0,channels=0,ended=false,seenData=false,dataEnded=false;
 let header:Buffer|null=null;
 const compressed:Buffer[]=[];
 while(pos+12<=input.length){
  const n=input.readUInt32BE(pos),end=pos+12+n;
  if(end>input.length)throw new Error('Повреждён PNG');
  const type=input.toString('ascii',pos+4,pos+8);
  if(!/^[A-Za-z]{4}$/.test(type)||crc(input.subarray(pos+4,end-4))!==input.readUInt32BE(end-4))throw new Error('Повреждён блок PNG');
  const data=input.subarray(pos+8,end-4);
  if(!width&&type!=='IHDR')throw new Error('Отсутствует заголовок PNG');
  if(type==='IHDR'){
   if(pos!==8||n!==13)throw new Error('Некорректный заголовок');
   width=data.readUInt32BE(0);height=data.readUInt32BE(4);
   channels=data[9]===2?3:data[9]===6?4:0;
   if(!width||!height||width>1600||height>1600||data[8]!==8||!channels||data[10]||data[11]||data[12])throw new Error('Нужен RGB/RGBA PNG до 1600×1600');
   header=Buffer.from(data);
  }else if(type==='IDAT'){
   if(dataEnded)throw new Error('Некорректный порядок PNG');
   seenData=true;compressed.push(data);
  }else if(type==='IEND'){
   if(!seenData||n!==0||end!==input.length)throw new Error('Некорректное завершение PNG');
   ended=true;break;
  }else{
   if(seenData)dataEnded=true;
   // Refuse unknown critical chunks, transparency and APNG rather than
   // altering visible content. Drop textual/EXIF and other ancillary chunks.
   if(type[0]===type[0].toUpperCase()||['tRNS','acTL','fcTL','fdAT'].includes(type))throw new Error('Неподдерживаемый тип PNG');
  }
  pos=end;
 }
 if(!ended)throw new Error('Незавершённый PNG');
 const stride=1+width*channels,expected=stride*height;
 let raw:Buffer;
 try{raw=inflateSync(Buffer.concat(compressed),{maxOutputLength:expected});}
 catch{throw new Error('Повреждены данные PNG');}
 if(raw.length!==expected)throw new Error('Некорректный размер PNG');
 for(let y=0;y<height;y++)if(raw[y*stride]>4)throw new Error('Некорректный фильтр PNG');
 const chunk=(type:string,data:Buffer)=>{
  const out=Buffer.alloc(12+data.length);
  out.writeUInt32BE(data.length,0);out.write(type,4,'ascii');data.copy(out,8);
  out.writeUInt32BE(crc(out.subarray(4,out.length-4)),out.length-4);
  return out;
 };
 const body=Buffer.concat([signature,chunk('IHDR',header!),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
 if(body.length>maxBytes)throw new Error('PNG после обработки больше 1,5 МБ');
 return {body,width,height};
}
