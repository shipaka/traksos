/** The host must supply a server-authorized capability, not a local toggle.
 * This is a UI fence only; every server request still needs authorization. */
export type PartFailureCapability={organizationId:string;sessionKey:string;revision:string};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const key=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=512&&v===v.trim();
export function partFailureCapabilityMatches(capability:PartFailureCapability|undefined,
  request:{organizationId:string;audience:'owner'|'mechanic'},sessionKey:string):boolean{
  return request.audience==='owner'&&uuid(request.organizationId)&&key(sessionKey)&&!!capability&&
    capability.organizationId===request.organizationId&&capability.sessionKey===sessionKey&&key(capability.revision);
}
