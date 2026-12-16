import {shopSearchTerms} from './shopSearchVocabulary.ts';
// Column lists are fixed by the caller, never supplied by a user.
export function shopSearchFilters(query:string,params:unknown[],includeSpec=false){
 const filters:string[]=[];
 const names=['name','search_terms',...(includeSpec?['spec']:[])];
 const columns=[...names,'brand','article'];
 const normalized=(column:string)=>"replace(lower(coalesce("+column+",'')),'ё','е')";
 const hit=(column:string,p:string)=>'position('+p+' in '+normalized(column)+')>0';
 for(const term of shopSearchTerms(query)){
  if(term.categories){
   params.push([...term.categories]);
   const cat='$'+params.length;
   params.push([term.literal,...(term.names??[])]);
   const aliases='$'+params.length;
   filters.push('(category=any('+cat+'::text[]) and exists(select 1 from unnest('+aliases+'::text[]) as synonyms(word) where '+names.map(c=>hit(c,'synonyms.word')).join(' or ')+'))');
  }else{
   params.push(term.literal);
   const p='$'+params.length;
   filters.push('('+columns.map(c=>hit(c,p)).join(' or ')+')');
  }
 }
 return filters;
}
