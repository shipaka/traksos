export type FolderCodeEntry={
 id:string;illustratedRef?:{id:string;version:string};materialDiagnosticKey?:{code:string};
};

// The caller already restricted these rows to the audience, route and year.
// Do not match incidental codes in a title or borrow a key from another revision.
export function filterFolderCodes<T extends {ref:{id:string;version:string}}>(
 rows:T[],documents:readonly FolderCodeEntry[],query:string
):T[]{
 const prefix=query.replace(/\s+/g,'').toUpperCase();
 if(!prefix||!rows.length)return rows;
 const matches=new Set<string>();
 for(const d of documents){
  const ref=d.illustratedRef,code=d.materialDiagnosticKey?.code;
  if(ref?.id===d.id&&typeof code==='string'&&code.toUpperCase().startsWith(prefix))
   matches.add(ref.id+'/'+ref.version);
 }
 return rows.filter(p=>matches.has(p.ref.id+'/'+p.ref.version));
}
