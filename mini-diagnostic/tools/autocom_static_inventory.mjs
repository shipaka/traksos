// Offline-only independent diagnostic interoperability inventory. No device I/O.
import {readFileSync,statSync} from "node:fs";
import {createHash} from "node:crypto";
import {basename} from "node:path";
function parseHex(input) {
  if(typeof input!=="string"||input.length>16*1024*1024)throw Error("HEX input limit");
  let base=0,eof=false,total=0; const records=[];
  for(const [i,raw] of input.split(/\r?\n/).entries()){
    const s=raw.trim(); if(!s)continue;
    const err=m=>{throw Error("HEX line "+(i+1)+": "+m)};
    if(eof)err("data after EOF");
    if(!/^:[0-9a-fA-F]+$/.test(s)||s.length<11||s.length%2!==1)err("invalid record");
    const a=Uint8Array.from(s.slice(1).match(/../g),x=>parseInt(x,16));
    if(a.length!==a[0]+5||a.reduce((x,y)=>x+y,0)%256!==0)err("length/checksum");
    const n=a[0],off=a[1]*256+a[2],type=a[3],data=a.slice(4,-1);
    if(type===0){
      if(off+n>65536||base+off+n>0x100000000)err("address overflow");
      total+=n;if(total>4*1024*1024)err("data limit");
      if(n)records.push({address:base+off,data});
    }else{
      const expected={1:0,2:2,3:4,4:2,5:4}[type];
      if(expected===undefined||off!==0||n!==expected)err("unsupported/malformed record");
      if(type===1)eof=true;
      if(type===2||type===4)base=(data[0]*256+data[1])*(type===2?16:65536);
    }
  }
  if(!eof||!records.length)throw Error("missing EOF or data");
  records.sort((a,b)=>a.address-b.address);
  const groups=[];
  for(const r of records){
    let g=groups[groups.length-1];
    if(g&&r.address<g.end)throw Error("overlapping records");
    if(!g||r.address!==g.end){g={address:r.address,end:r.address,parts:[]};groups.push(g)}
    g.parts.push(r.data);g.end+=r.data.length;
  }
  return groups.map(g=>{const data=new Uint8Array(g.end-g.address);let pos=0;for(const p of g.parts){data.set(p,pos);pos+=p.length}return {address:g.address,data}});
}
function scan(segments,mapped=true){
  const found=[];let truncated=false;
  const re=/\*(?:66[8a]|60[5689abc]|65[0-2b]|6d[abc]|1939)(?:[A-Za-z0-9_&+# .%-]{0,156})|(?:J1939|J1587|J1708|ISO27145|ISO11992|LEOBD29|ArbId error|Wrong cable|Invalid argument|Invalid command|No response to ECU init)/gi;
  const add=(s,address,step,encoding)=>{
    for(const m of s.matchAll(re)){
      if(found.length>=1024){truncated=true;break}
      found.push({address:address+m.index*step,encoding,text:m[0].trimEnd(),literalPointers:[]});
    }
  };
  for(const seg of segments){
    for(const step of [1,2])for(let phase=0;phase<step;phase++){
      const parts=[];let part="";
      for(let i=phase;i+step<=seg.data.length;i+=step){
        const b=seg.data[i];part+=b>=32&&b<=126&&(step===1||seg.data[i+1]===0)?String.fromCharCode(b):"\0";
        if(part.length>=8192){parts.push(part);part=""}
      }
      parts.push(part);add(parts.join(""),seg.address+phase,step,step===1?"ASCII":"UTF16LE");
    }
  }
  if(mapped){
    const byAddress=new Map();
    for(const x of found){if(!byAddress.has(x.address))byAddress.set(x.address,[]);byAddress.get(x.address).push(x)}
    for(const seg of segments){
      const dv=new DataView(seg.data.buffer,seg.data.byteOffset,seg.data.byteLength);
      for(let i=(4-seg.address%4)%4;i+4<=seg.data.length;i+=4){
        for(const x of byAddress.get(dv.getUint32(i,true))||[]){
          if(x.literalPointers.length<32)x.literalPointers.push(seg.address+i);
          else x.pointerListTruncated=true;
        }
      }
    }
  }
  return {addressKind:mapped?"Intel HEX load address":"raw file offset",segments:segments.length,bytes:segments.reduce((n,x)=>n+x.data.length,0),truncated,findings:found,warning:"Static string/literal candidates only; not instruction references, verified commands, routing, or authorization to transmit."};
}
// A separate aggregate comparison: raw files never acquire a fabricated load address.
// A shared mapped address or even byte-identical image does not authenticate installed firmware.
function imageMap(bytes, name) {
  if(bytes.length===0||bytes.length>16*1024*1024)throw Error("image size limit");
  // Detect text records after leading ASCII whitespace or UTF-8 BOM, as parseHex already accepts.
  let start=bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf?3:0;
  while(start<bytes.length&&[9,10,13,32].includes(bytes[start]))start++;
  const segments=bytes[start]===58?parseHex(bytes.toString("utf8")):null;
  if(segments&&segments.length>65536)throw Error("image range limit");
  const sha256=createHash("sha256").update(bytes).digest("hex");
  return {segments, report:{name,sha256,fileBytes:bytes.length,
    format:segments?"intel-hex":"unmapped-binary",
    mappedBytes:segments?segments.reduce((n,x)=>n+x.data.length,0):null,
    ranges:segments?segments.map(x=>({start:x.address,endExclusive:x.address+x.data.length})):null}};
}
function compareImageMaps(a,b) {
  const result={first:a.report.name,second:b.report.name,
    fileIdentical:a.report.sha256===b.report.sha256,
    sharedMappedBytes:null,equalSharedMappedBytes:null,conflictingSharedMappedBytes:null};
  if(!a.segments||!b.segments)return result;
  let i=0,j=0,shared=0,equal=0;
  while(i<a.segments.length&&j<b.segments.length){
    const x=a.segments[i],y=b.segments[j];
    const xe=x.address+x.data.length,ye=y.address+y.data.length;
    const start=Math.max(x.address,y.address),end=Math.min(xe,ye);
    if(start<end){
      shared+=end-start;
      for(let k=start;k<end;k++)if(x.data[k-x.address]===y.data[k-y.address])equal++;
    }
    if(xe<=ye)i++;
    if(ye<=xe)j++;
  }
  return {...result,sharedMappedBytes:shared,equalSharedMappedBytes:equal,
    conflictingSharedMappedBytes:shared-equal};
}
function summarizeImageMaps(images) {
  if(images.length<2||images.length>12)throw Error("compare 2–12 images");
  if(new Set(images.map(x=>x.report.name)).size!==images.length)throw Error("duplicate image name");
  const pairs=[];
  for(let i=0;i<images.length;i++)for(let j=i+1;j<images.length;j++)
    pairs.push(compareImageMaps(images[i],images[j]));
  return {images:images.map(x=>x.report),pairs,installedFirmwareVerified:false,
    vehicleRouteVerified:false,warning:"Offline file identity and load-map comparison only. Neither compatibility nor hardware/firmware identity is established. No image bytes exported."};
}
function selfTest(){
  const rec=(t,off,data)=>{const a=[data.length,off>>8,off&255,t,...data];a.push((-a.reduce((x,y)=>x+y,0))&255);return ":"+a.map(x=>x.toString(16).padStart(2,"0")).join("")};
  const eof=rec(1,0,[]),ext=rec(4,0,[8,0]),seg=rec(2,0,[0x12,0x34]);
  const asc=s=>Array.from(s,x=>x.charCodeAt(0));
  const check=(v,m)=>{if(!v)throw Error(m)};
  const bad=(f,m)=>{let ok=false;try{f()}catch{ok=true}check(ok,m)};
  const lines=[ext,rec(0,0x100,asc("*66A_1_250")),rec(0,0x10a,asc("_EXAMPLE\0")),rec(0,0x200,[0,1,0,8]),eof];
  let p=parseHex(lines.join("\n"));let out=scan(p);
  check(p.length===2,"sparse and adjacent merge");
  check(out.findings.some(x=>x.text==="*66A_1_250_EXAMPLE"&&x.address===0x08000100&&x.literalPointers.includes(0x08000200)),"string and pointer");
  check(parseHex([seg,rec(0,1,[3]),eof].join("\n"))[0].address===0x12341,"segment address");
  bad(()=>parseHex(lines.slice(0,-1).join("\n")),"EOF");
  bad(()=>parseHex([...lines,rec(0,0,[1])].join("\n")),"after EOF");
  bad(()=>parseHex([ext,rec(0,0,[1]),rec(0,0,[1]),eof].join("\n")),"overlap");
  bad(()=>parseHex([ext,":010000000100",eof].join("\n")),"checksum");
  bad(()=>parseHex([ext,rec(6,0,[]),eof].join("\n")),"record type");
  bad(()=>parseHex([ext,rec(0,65535,[1,2]),eof].join("\n")),"overflow");
  const raw=Uint8Array.from([255,...asc("J1939").flatMap(x=>[x,0]),0]);
  out=scan([{address:0,data:raw}],false);
  check(out.findings.some(x=>x.encoding==="UTF16LE"&&x.address===1&&x.text==="J1939"&&x.literalPointers.length===0),"UTF16LE odd offset");
  check(!scan(parseHex([ext,rec(0,0,asc("J19")),rec(0,5,asc("39")),eof].join("\n"))).findings.length,"no string across hole");
  check(scan([{address:0,data:Uint8Array.from(asc("J1939\0".repeat(1025)))}],false).truncated,"bounded findings");
  // Independent image-map tests: no address invention, no gap filling, no raw export.
  const mapped=(name,records)=>imageMap(Buffer.from([...records,eof].join("\n")),name);
  const a=mapped("a",[ext,rec(0,0x100,[1,2,3]),rec(0,0x105,[4])]);
  const b=mapped("b",[ext,rec(0,0x101,[2,9,8,7,4])]);
  const c=mapped("c",[ext,rec(0,0x200,[1,2])]);
  const r=imageMap(Buffer.from([0,255,1]),"raw.hex");
  check(a.report.mappedBytes===4&&a.report.ranges.length===2,"map sparse ranges");
  check(a.report.ranges[0].endExclusive===0x08000103,"end exclusive");
  const ab=compareImageMaps(a,b);
  check(ab.sharedMappedBytes===3&&ab.equalSharedMappedBytes===2&&ab.conflictingSharedMappedBytes===1,"compare sparse intersection");
  check(compareImageMaps(a,c).sharedMappedBytes===0,"disjoint");
  check(compareImageMaps(a,a).fileIdentical&&compareImageMaps(a,a).equalSharedMappedBytes===4,"identical mapped");
  check(r.report.format==="unmapped-binary"&&r.report.ranges===null&&compareImageMaps(a,r).sharedMappedBytes===null,"raw has no address");
  check(compareImageMaps(r,r).fileIdentical&&compareImageMaps(r,r).equalSharedMappedBytes===null,"raw identity only");
  bad(()=>imageMap(Buffer.from(" :not-hex"),"bad"),"malformed hex not silently binary");
  check(imageMap(Buffer.from("\r\n"+rec(0,0,[1])+"\n"+eof),"leading").report.format==="intel-hex","leading whitespace");
  bad(()=>imageMap(Buffer.alloc(0),"empty"),"empty input");
  bad(()=>summarizeImageMaps([a,a]),"duplicate name");
  const map=summarizeImageMaps([a,b,c,r]);
  check(map.pairs.length===6&&!map.installedFirmwareVerified&&!map.vehicleRouteVerified&&!JSON.stringify(map).includes('"data"'),"output aggregate and fail closed");
  return 24;
}
try {
 const [mode,path,...rest]=process.argv.slice(2);
 if(mode==="--self-test"&&!path){console.log("PASS: "+selfTest()+" synthetic checks");}
 else if(mode==="--image-map"){
  const paths=path?[path,...rest]:[];
  if(paths.length<2||paths.length>12)throw Error("usage: --image-map FILE FILE [FILE...]");
  const images=paths.map(p=>{
    const st=statSync(p);if(!st.isFile()||st.size>16*1024*1024)throw Error("invalid file or size limit");
    return imageMap(readFileSync(p),basename(p));
  });
  console.log(JSON.stringify(summarizeImageMaps(images),null,2));
 }
 else {
  if(!["--hex","--raw"].includes(mode)||!path||rest.length)throw Error("usage: node autocom_static_inventory.mjs --hex FILE.hex | --raw FILE.dll | --self-test");
  const limit=mode==="--hex"?16*1024*1024:4*1024*1024;
  const st=statSync(path);if(!st.isFile()||st.size>limit)throw Error("invalid file or size limit");
  const bytes=readFileSync(path);if(bytes.length>limit)throw Error("size limit");
  const segments=mode==="--hex"?parseHex(bytes.toString("utf8")):[{address:0,data:bytes}];
  const result=scan(segments,mode==="--hex");result.sha256=createHash("sha256").update(bytes).digest("hex");
  console.log(JSON.stringify(result,null,2));
 }
} catch(e){console.error(e.message);process.exitCode=1;}

