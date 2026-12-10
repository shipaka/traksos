import {useLayoutEffect,useRef,useState} from 'react';
import {get,post,getToken,ApiError} from '../api.ts';
import {native} from '../native.ts';
import {makeSupportDiagnosticDraft,type SupportDiagnosticDraft} from './supportDiagnosticDraft.ts';
import {SupportDiagnosticPreview,SupportDiagnosticDetails} from './supportDiagnosticPreview.tsx';
import {SupportDiagnosticSubmission,SupportDiagnosticRejected} from './supportDiagnosticSubmission.ts';

declare const __TRAKSOS_BUILD_REV__:string;
type Category=SupportDiagnosticDraft['category'];
const categories:[Category,string][]=[
  ['navigation','Переход между экранами'],['network','Связь'],
  ['timeout','Время ожидания'],['server_error','Ошибка сервера'],
  ['display','Отображение'],['other','Другая проблема'],
];
type ReadState={kind:'unloaded'|'empty'|'error'}|{kind:'attached';draft:SupportDiagnosticDraft};
function parseRead(value:unknown):ReadState {
  if(!value||typeof value!=='object')return {kind:'error'};
  const {context}=value as {context?:unknown};
  if(context===null)return {kind:'empty'};
  if(!context||typeof context!=='object'||Array.isArray(context))return {kind:'error'};
  const {provenance,...raw}=context as Record<string,unknown>;
  const draft=provenance==='user_reported'?makeSupportDiagnosticDraft(raw):null;
  return draft?{kind:'attached',draft}:{kind:'error'};
}

/** Existing ticket only. Capability is advisory; HTTP still authorizes every
 * read/write. No eager request, global capture, automatic retry or storage. */
export function SupportDiagnosticThreadPanel({id,canAttach,origin='support'}:{id:string;canAttach:boolean;origin?:SupportDiagnosticDraft['screen']}){
  const active=useRef<{key:object;token:string;submission:SupportDiagnosticSubmission}|null>(null);
  const inFlight=useRef(false);
  const [read,setRead]=useState<ReadState>({kind:'unloaded'});
  const [draft,setDraft]=useState<SupportDiagnosticDraft|null>(null);
  const [approved,setApproved]=useState<SupportDiagnosticDraft|null>(null);
  const [category,setCategory]=useState<Category>('other');
  const [busy,setBusy]=useState(false);
  const [uncertain,setUncertain]=useState(false);
  const [notice,setNotice]=useState('');
  useLayoutEffect(()=>{
    const token=getToken();
    if(!token||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/).test(id))return;
    const key={};
    const current=()=>active.current?.key===key&&getToken()===token?key:null;
    const submission=new SupportDiagnosticSubmission(id,key,current,(path,payload)=>{
      // post() captures the current bearer synchronously at invocation.
      if(current()!==key)return Promise.reject(new Error('session_changed'));
      return post(path,payload).catch(error=>{if(error instanceof ApiError&&error.status===400)throw new SupportDiagnosticRejected(error.message);throw error;});
    });
    active.current={key,token,submission};
    return ()=>{submission.dispose();active.current=null;inFlight.current=false;};
  },[id,origin]);
  const valid=(session:NonNullable<typeof active.current>)=>active.current===session&&getToken()===session.token;
  const readNow=async()=>{
    const session=active.current;
    if(!session||!valid(session)||inFlight.current)return;
    inFlight.current=true;setBusy(true);setNotice('');
    try{
      const result=parseRead(await get('/api/support/'+id+'/diagnostic'));
      if(!valid(session))return;
      setRead(result);
      if(result.kind==='attached'){setDraft(null);setApproved(null);setUncertain(false);}
      if(result.kind==='error')setNotice('Не удалось проверить технические сведения.');
    }catch{
      if(valid(session)){setRead({kind:'error'});setNotice('Технические сведения недоступны. Повторите загрузку.');}
    }finally{
      if(valid(session)){inFlight.current=false;setBusy(false);}
    }
  };
  const capture=()=>{
    if(!canAttach||busy||uncertain||read.kind!=='empty'||!active.current||!valid(active.current))return;
    setApproved(null);setNotice('');
    const next=makeSupportDiagnosticDraft({screen:origin,platform:native.isApp?'android':'web',
      buildSha:typeof __TRAKSOS_BUILD_REV__==='string'?__TRAKSOS_BUILD_REV__:'',
      capturedAt:new Date().toISOString(),category});
    setDraft(next);
    if(!next)setNotice('Версия сборки неизвестна. Обращение остаётся доступным без технических сведений.');
  };
  const send=async()=>{
    const session=active.current;
    if(!canAttach||!session||!valid(session)||inFlight.current||read.kind!=='empty'||!draft||approved!==draft)return;
    inFlight.current=true;setBusy(true);setNotice('');
    try{
      const result=await (uncertain?session.submission.retry(draft,approved):session.submission.submit(draft,approved));
      if(!valid(session))return;
      if(result==='sent'||result==='already_sent'){
        // This exact submitted snapshot is confirmed by the attachment API.
        setRead({kind:'attached',draft});setDraft(null);setApproved(null);setUncertain(false);
      }else if(result==='rejected'){
        setUncertain(false);setApproved(null);setNotice('Сервер отклонил сведения. Исправьте тип проблемы, подготовьте новый снимок и подтвердите его заново.');
      }else if(result==='retry_required'){
        setUncertain(true);setNotice('Отправка не подтверждена. Проверьте сведения или повторите отправку тех же данных.');
      }else if(result!=='stale')setNotice('Не удалось отправить технические сведения.');
    }finally{
      if(valid(session)){inFlight.current=false;setBusy(false);}
    }
  };
  if(active.current&&getToken()!==active.current.token)return null;
  return <section className="card flat">
    <b>Технические сведения обращения</b>
    <button type="button" className="btn ghost small" disabled={busy} onClick={()=>void readNow()}>
      {read.kind==='unloaded'?'Проверить технические сведения':'Обновить технические сведения'}
    </button>
    {read.kind==='attached'&&<><span className="note">Сведения прикреплены пользователем. Причина сбоя не подтверждена.</span><SupportDiagnosticDetails draft={read.draft}/></>}
    {read.kind==='empty'&&<span className="note">Технические сведения не прикреплены.</span>}
    {(read.kind==='empty'||read.kind==='error'&&!!draft)&&canAttach&&<>
      <label>Тип проблемы
        <select className="field" disabled={busy||uncertain||read.kind!=='empty'} value={category} onChange={e=>{
          setCategory(e.target.value as Category);setDraft(null);setApproved(null);
        }}>{categories.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
      </label>
      <button type="button" className="btn ghost small" disabled={busy||uncertain||read.kind!=='empty'} onClick={capture}>Подготовить технические сведения</button>
      {draft&&<SupportDiagnosticPreview draft={draft} approved={approved} onApprovalChange={setApproved} disabled={busy||read.kind!=='empty'}/>}
      {draft&&<button type="button" className="btn small" disabled={busy||read.kind!=='empty'||approved!==draft} onClick={()=>void send()}>
        {uncertain?'Повторить отправку сведений':'Отправить технические сведения'}
      </button>}
      {read.kind==='error'&&draft&&<p className="note">Локальный предпросмотр сохранён; отправка недоступна до успешной проверки сервера.</p>}
      {uncertain&&<span className="note">При повторной отправке используются только ранее показанные сведения. Новое обращение не создаётся.</span>}
    </>}
    {notice&&<p className="note" role="alert">{notice}</p>}
  </section>;
}
