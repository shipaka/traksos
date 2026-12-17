import {techBaseDirectoryForRoles} from './techbase.ts';

// Keep editorial source URLs in the repository. The reader needs real internal
// cards and vehicle names for filters, not a list of exits to external sites.
const inlineText=(s:string)=>s.replace(/(?:https?:\/\/|(?<!\S)\/\/|\bwww\.)[^\s<>]+/giu,'').trim();
export function techBaseReaderDirectory(roles:readonly string[],audience?:string){
  return techBaseDirectoryForRoles(roles,audience).map(entry=>{
    const {url:_url,illustratedMaterial:_legacyFigure,...metadata}=entry as typeof entry&{illustratedMaterial?:unknown};
    const hasCard='illustratedRef' in metadata&&metadata.illustratedRef?.id===metadata.id;
    if(hasCard)return {...metadata,title:inlineText(metadata.title),source:inlineText(metadata.source),warning:inlineText(metadata.warning)};
    // Keep typed names available to the model/DTC selectors. No catalog
    // placeholder is counted as a readable material or given editorial prose.
    return {
      id:metadata.id,title:inlineText(metadata.title),audience:metadata.audience,kind:metadata.kind,
      vehicleMake:metadata.vehicleMake,models:metadata.models,modelYearFrom:metadata.modelYearFrom,modelYearTo:metadata.modelYearTo,
      componentMake:metadata.componentMake,system:metadata.system,type:metadata.type,language:metadata.language,
      source:'',access:'open' as const,warning:'',reviewedOn:metadata.reviewedOn,applicability:metadata.applicability,catalogOnly:true as const,
    };
  });
}
