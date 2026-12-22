// Build an index from this checkout, including local changes. No credentials or DB.
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const files=execFileSync('git',['ls-files','-z'],{encoding:'utf8',maxBuffer:32*1024*1024}).split('\0').filter(Boolean);
const read=file=>ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
const at=(src,node)=>src.fileName+':'+(src.getLineAndCharacterOfPosition(node.getStart()).line+1);
const index=[];
function walk(node,fn){fn(node);ts.forEachChild(node,n=>walk(n,fn));}
const web=read('web/src/main.tsx');
const imports=new Map();
for(const decl of web.statements){
  if(!ts.isImportDeclaration(decl)) continue;
  const bindings=decl.importClause?.namedBindings;
  if(bindings && ts.isNamedImports(bindings))
    for(const id of bindings.elements) imports.set(id.name.text,decl.moduleSpecifier.text.replace(/^\.\//,'web/src/'));
}
walk(web,node=>{
  if(!ts.isCaseClause(node)||node.parent.parent.expression.getText()!=='a')return;
  const screens=new Set();
  walk(node,tag=>{
    if(ts.isJsxSelfClosingElement(tag)||ts.isJsxOpeningElement(tag)){
      const name=tag.tagName.getText();
      if(imports.has(name))screens.add(name+'@'+imports.get(name));
    }
  });
  index.push(['web','#/'+(node.expression.text==='undefined'?'':node.expression.text),at(web,node),...screens]);
});
for(const file of files.filter(f=>/^server\/src\/.*\.ts$/.test(f))){
  const code=readFileSync(file,'utf8');
  if(!code.includes('/api/'))continue;
  const src=read(file);
  walk(src,node=>{
    if(!ts.isCallExpression(node)||!ts.isPropertyAccessExpression(node.expression))return;
    const verb=node.expression.name.text;
    const [url,acl]=node.arguments;
    if(!/^(get|post|put|delete|patch)$/.test(verb)||!url||!ts.isStringLiteralLike(url)||!url.text.startsWith('/api/'))return;
    index.push(['api',verb.toUpperCase(),url.text,at(src,node),acl?.getText().replace(/\s+/g,' ').slice(0,100)]);
  });
}
for(const path of files){
  if(/^(android|mini-diagnostic)\/app\/src\/main\/.*\.(kt|java)$/.test(path))index.push(['android',path]);
  else if(/^(server\/test|web\/test|e2e|(?:android|mini-diagnostic)\/app\/src\/(?:test|androidTest))\//.test(path)) index.push(['test',path]);
  else if(/^(server\/(src\/(domain|services|providers|payments)|migrations)|web\/src\/screens)\//.test(path))index.push(['source',path]);
}
const query=process.argv.slice(2).map(s=>s.toLowerCase());
const lines=index.map(row=>row.join('\t')).filter(line=>query.every(s=>line.toLowerCase().includes(s)));
if(!lines.length){console.error('Нет совпадений');process.exitCode=1;}
else console.log(lines.join('\n'));
