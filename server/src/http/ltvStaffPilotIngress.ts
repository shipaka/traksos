import type {IncomingMessage} from "node:http";
import {bad,forbidden,HttpError} from "./router.ts";
export const LTV_STAFF_PILOT_BODY_LIMIT=1024;
const prefix=/^\/api\/platform-staff\/cabinet\/[^/]+\/observed-ltv(?:\/capability)?\/?$/;
const uuid="[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const exact=new RegExp("^/api/platform-staff/cabinet/"+uuid+"/observed-ltv(/capability)?$");
const auth=/^Bearer [A-Za-z0-9._~+\/=:-]{1,2048}$/;
export function isLtvStaffPilotPath(path:string):boolean{return prefix.test(path);}
export function ltvPilotLoopback(req:Pick<IncomingMessage,"socket">):boolean{
 return ["127.0.0.1","::1","::ffff:127.0.0.1"].includes(req.socket.remoteAddress??"");
}
/** Before generic parsing. Only canonical local fixture routes, no query,
 * duplicate framing/credential headers, transfer encodings or GET bodies. */
export function checkLtvStaffPilotIngress(req:IncomingMessage,url:URL):void{
 if(!ltvPilotLoopback(req))throw forbidden();
 if(!exact.test(url.pathname)||url.search||req.url!==url.pathname)throw bad("ltv_path");
 const get=url.pathname.endsWith("/capability");
 if(req.method!==(get?"GET":"POST"))throw bad("ltv_method");
 const counts=new Map<string,number>();
 for(let i=0;i<req.rawHeaders.length;i+=2){
  const n=req.rawHeaders[i].toLowerCase();counts.set(n,(counts.get(n)??0)+1);
 }
 for(const n of ["authorization","content-length","content-type","transfer-encoding","content-encoding"])
  if((counts.get(n)??0)>1)throw bad("ltv_headers");
 const h=req.headers;
 if(typeof h.authorization!=="string"||!auth.test(h.authorization))throw forbidden();
 if(h["transfer-encoding"]!==undefined||h["content-encoding"]!==undefined)throw bad("ltv_framing");
 const len=h["content-length"];
 if(get){if(len!==undefined&&len!=="0")throw bad("ltv_body");return;}
 if(typeof len!=="string"||! /^(0|[1-9][0-9]{0,8})$/.test(len)||Number(len)===0)throw bad("ltv_body");
 if(Number(len)>LTV_STAFF_PILOT_BODY_LIMIT)throw new HttpError(413,"too_large");
 if(typeof h["content-type"]!=="string"||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(h["content-type"]))
  throw bad("ltv_content_type");
}
// The only accepted raw JSON is the exact two literal digest keys, either
// order. Escaped names, duplicate decoded keys, extras and trailing values
// are denied before JSON.parse, avoiding last-key-wins ambiguity.
const field=(name:string)=>'"'+name+'"[ \\t\\r\\n]*:[ \\t\\r\\n]*"[0-9a-f]{64}"';
const ws="[ \\t\\r\\n]*";
const grammar=new RegExp("^"+ws+"\\{"+ws+"(?:"+field("scopeKey")+ws+","+ws+field("generation")+"|"+
 field("generation")+ws+","+ws+field("scopeKey")+")"+ws+"\\}"+ws+"$");
export function checkLtvStaffPilotBody(raw:string):void{
 if(Buffer.byteLength(raw,"utf8")>LTV_STAFF_PILOT_BODY_LIMIT)throw new HttpError(413,"too_large");
 if(!grammar.test(raw))throw bad("ltv_binding");
}
