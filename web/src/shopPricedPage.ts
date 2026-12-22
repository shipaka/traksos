type Card={id:string;price:number;inStock?:boolean};
type Availability={id:string;stock:string};
export function pricedPage<T extends Card>(rows:T[], enabled:boolean, offers?:Availability[]){
  const priced=rows.filter(p=>Number.isSafeInteger(p.price)&&p.price>0);
  const remote=enabled?priced.filter(p=>!p.inStock).slice(0,24):[];
  const byId=new Map(offers?.map(o=>[o.id,o.stock]));
  return {
    ids:remote.map(p=>p.id).join(','),
    pending:remote.length>0&&!offers,
    uncertain:remote.some(p=>byId.get(p.id)==='unknown'),
    visible:priced.filter(p=>!enabled||p.inStock||byId.get(p.id)==='available')
  };
}
