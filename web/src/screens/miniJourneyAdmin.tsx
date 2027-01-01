import {useEffect,useRef,useState} from 'react';
import {api,getSessionEpoch} from '../api.ts';

type Profile={profile:string,paused:boolean,sessions:number,latest:string|null};
type Overview={enabled:boolean,items:Profile[]};
type Page={schema:number,until:string,items:unknown[],next:string|null};
const endpoint='/api/admin/mini-research/journal';

export function MiniJourneyAdmin(){
  const [data,setData]=useState<Overview|null>(null);
  const [filter,setFilter]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const lock=useRef(false),alive=useRef(false);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  const refresh=async()=>setData(await api<Overview>('GET',endpoint));
  async function run(work:()=>Promise<void>){
    if(lock.current)return;
    lock.current=true;setBusy(true);setMessage('');
    try{await work();}
    catch{setData(null);setMessage('Операция не подтверждена. Обновите список профилей.');}
    finally{lock.current=false;setBusy(false);}
  }
  async function download(profile?:string){
    const epoch=getSessionEpoch(),chunks:BlobPart[]=['{"schema":1,"items":['];
    let after='',until='',count=0,bytes=0;
    for(;;){
      const params=new URLSearchParams();
      if(profile)params.set('profile',profile);
      if(after){params.set('after',after);params.set('until',until);}
      const page:Page=await api<Page>('GET',endpoint+'/export?'+params);
      if(!alive.current||getSessionEpoch()!==epoch)return;
      if(page.schema!==1||(until&&page.until!==until)||page.next===after)throw Error('journal page');
      until=page.until;
      const segment=new Blob([page.items.map(row=>(count++?',':'')+JSON.stringify(row)).join('')]);
      bytes+=segment.size;
      if(bytes>128*1024*1024){
        setMessage('Архив больше 128 МБ. Выберите отдельный профиль. Неполный файл не создан.');return;
      }
      chunks.push(segment);
      if(!page.next)break;
      after=page.next;
      setMessage('Собираем сеансы · '+count);
    }
    if(!count){setMessage('Для выгрузки пока нет сеансов.');return;}
    chunks.push(']}');
    const url=URL.createObjectURL(new Blob(chunks,{type:'application/json'}));
    const a=document.createElement('a');
    a.href=url;a.download='traksos-mini-'+new Date().toISOString().slice(0,10)+'.json';
    a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    setMessage('Сеансов в файле · '+count);
  }
  const rows=data?.items.filter(row=>row.profile.toLowerCase().includes(filter.trim().toLowerCase()));
  return <section className="card stack" aria-labelledby="mini-journey-title" style={{minWidth:0,overflowWrap:'anywhere'}}>
    <h2 id="mini-journey-title">Технические журналы Mini</h2>
    <p>Действия, команды и ход опроса с разрешения пользователя. Остановка действует для всех машин выбранного профиля независимо от года. Личная история сохраняется.</p>
    <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      <button className="btn ghost" disabled={busy} onClick={()=>void run(refresh)}>{data?'Обновить профили':'Открыть профили'}</button>
      <button className="btn" disabled={busy} onClick={()=>void run(()=>download())}>Скачать все одним файлом</button>
    </div>
    {message&&<p role="status">{message}</p>}
    {data&&<>
      <p>{data.enabled?'Приём включён':'Приём на сервере выключен'} · профилей {data.items.length}</p>
      <label className="stack">Поиск по профилям<input className="field" style={{minWidth:0,width:'100%',boxSizing:'border-box'}} value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Марка, модель или система"/></label>
      {!rows?.length&&<p>{data.items.length?'Совпадений нет':'Пока нет полученных журналов.'}</p>}
      {rows?.map(row=><article key={row.profile} style={{paddingBlock:12,borderTop:'1px solid #8796a650'}}>
        <strong>{row.profile}</strong>
        <p>{row.paused?'Сбор остановлен':'Профиль открыт'} · сеансов {row.sessions}
          {row.latest&&' · '+new Date(row.latest).toLocaleString('ru-RU')}</p>
        <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
          <button className="btn ghost" disabled={busy} onClick={()=>void run(async()=>{
            await api('POST',endpoint+'/policy',{profile:row.profile,paused:!row.paused});
            await refresh();
            setMessage(row.profile+(row.paused?' · сбор возобновлён':' · сбор остановлен'));
          })}>{row.paused?'Возобновить сбор':'Остановить сбор'}</button>
          <button className="btn ghost" disabled={busy||!row.sessions} onClick={()=>void run(()=>download(row.profile))}>Скачать профиль</button>
        </div>
      </article>)}
    </>}
  </section>;
}
