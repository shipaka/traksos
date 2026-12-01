import {useEffect,useRef,useState} from 'react';
import {getToken,post} from '../api.ts';
import {ShopReceivingUpload,prepareReceivingJpeg} from './shopReceivingUpload.tsx';
import {buildUpload,readUploadAck,confirmUploadChoice,type AttachmentKind,type UploadCommand} from './shopReceivingUploadView.ts';
import {editorScope,readEditorOptions,buildReceivingCommand,randomReceivingId,readReceivingAppend,type EditorDraft,type DraftLine,type AppendCommand,type EvidenceChoice} from './shopReceivingEditorView.ts';
import type {OrderLine,ReceivingView} from './shopReceivingView.ts';

const blankLine=():DraftLine=>({lineId:randomReceivingId(),orderProductId:'',brand:'',article:'',quantity:'1',condition:'unknown',decision:'held'});
const blankDraft=():EditorDraft=>({kind:'batch',lines:[blankLine()],receiptLineId:'',quantity:'1',observedAt:'',references:[],confirmed:false});
export function ShopReceivingEditor({view,expected,actorId,token,live,onSaved,attachmentsEnabled}:{view:ReceivingView;expected:OrderLine[];actorId:string;token:string;live:()=>boolean;onSaved:(v:ReceivingView)=>void;attachmentsEnabled?:boolean}){
  const [choices,setChoices]=useState<EvidenceChoice[]|null>(null),[draft,setDraft]=useState<EditorDraft|null>(null);
  const [pending,setPending]=useState<AppendCommand|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [uploadKind,setUploadKind]=useState<AttachmentKind>('photo'),[prepared,setPrepared]=useState<string|null>(null);
  const [uploadPending,setUploadPending]=useState<UploadCommand|null>(null);
  const alive=useRef(false),lock=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const valid=()=>alive.current&&live()&&getToken()===token;
  const execute=async<T,>(fn:()=>Promise<T>,accept:(v:T)=>void,failed:()=>void)=>{
    if(!valid()||lock.current)return;
    lock.current=true;setBusy(true);setMessage('');
    try{const x=await fn();if(valid())accept(x);}
    catch{if(valid())failed();}
    finally{if(valid()){lock.current=false;setBusy(false);}}
  };
  const open=()=>void execute(async()=>{
    const result=readEditorOptions(await post<unknown>('/api/shop/receiving/editor-options',editorScope(view)),editorScope(view));
    if(!result)throw Error('invalid options');return result;
  },result=>{setChoices(result);setDraft(blankDraft());},()=>setMessage('Оформление недоступно. Проверьте полномочия и обновите сверку.'));
  const change=(patch:Partial<EditorDraft>)=>{if(!pending&&!uploadPending&&!lock.current)setDraft(d=>d?{...d,...patch,confirmed:false}:d);};
  const changeLine=(index:number,patch:Partial<DraftLine>)=>{if(draft)change({lines:draft.lines.map((l,i)=>i===index?{...l,...patch}:l)});};
  const submit=()=>{
    if(!draft||!choices||!valid()||lock.current||uploadPending||prepared)return;
    let cmd=pending;
    if(!cmd){
      try{cmd=buildReceivingCommand(view,draft,choices,randomReceivingId());}
      catch{cmd=null;}
      if(!cmd){setMessage('Проверьте время, количество, данные деталей, вложения и подтверждение.');return;}
      setPending(cmd);
    }
    const saved=cmd;
    void execute(async()=>{
      const next=readReceivingAppend(await post<unknown>('/api/shop/receiving/append',saved),saved,actorId,expected);
      if(!next)throw Error('invalid acknowledgement');return next;
    },next=>{setPending(null);setDraft(null);setChoices(null);onSaved(next);},
    ()=>setMessage('Ответ не подтверждён: запись могла сохраниться. Повторите только тот же запрос либо обновите историю перед новой операцией.'));
  };
  const pick=(file:File)=>{
    if(!attachmentsEnabled||pending||uploadPending||lock.current||!valid())return;
    setPrepared(null);
    void execute(()=>prepareReceivingJpeg(file),value=>setPrepared(value),()=>setMessage('Не удалось подготовить фото или скан. Выберите другой файл.'));
  };
  const uploadFile=()=>{
    if(!attachmentsEnabled||pending||lock.current||!valid()||!choices)return;
    let cmd=uploadPending;
    if(!cmd){
      try{cmd=prepared?buildUpload(editorScope(view),randomReceivingId(),uploadKind,prepared):null;}catch{cmd=null;}
      if(!cmd){setMessage('Подготовьте изображение заново.');return;}
      setUploadPending(cmd);
    }
    const sent=cmd;
    void execute(async()=>{
      const ack=readUploadAck(await post<unknown>('/api/shop/receiving/attachments/upload',sent),sent);
      if(!ack)throw Error('invalid upload acknowledgement');
      if(!valid())throw Error('obsolete upload');
      const scope=editorScope(view);
      const refreshed=readEditorOptions(await post<unknown>('/api/shop/receiving/editor-options',scope),scope);
      if(!refreshed||!confirmUploadChoice(refreshed,ack))throw Error('uploaded attachment unavailable');
      return refreshed;
    },refreshed=>{
      setChoices(refreshed);setUploadPending(null);setPrepared(null);
      setDraft(d=>d?{...d,references:d.references.filter(r=>refreshed.some(c=>c.referenceId===r)),confirmed:false}:d);
      setMessage('Вложение сохранено. Выберите его в списке, если оно относится к наблюдению.');
    },()=>setMessage('Загрузка не подтверждена или список изменился. Повторите только исходный файл либо обновите сверку, прежде чем начать новую операцию.'));
  };
  if(view.version>=200)return <span className="note">Достигнут предел истории. Требуется разбирательство.</span>;
  if(!draft||!choices)return <div className="stack">
    <button type="button" className="btn ghost small" disabled={busy} onClick={open}>Оформить наблюдение</button>
    {message&&<span className="note" role="status">{message}</span>}
  </div>;
  const frozen=busy||!!pending||!!uploadPending;
  const changeKind=(kind:EditorDraft['kind'])=>change({kind,references:[],receiptLineId:'',quantity:'1'});
  return <section className="card stack" aria-label="Оформление приёмки">
    <b>Новое наблюдение · версия {view.version}</b>
    <span className="note">Укажите фактически наблюдавшиеся данные. Приёмка не меняет оплату или остатки.</span>
    <div className="row">
      <button type="button" className="chip" disabled={frozen||view.deliveriesClosed} aria-pressed={draft.kind==='batch'} onClick={()=>changeKind('batch')}>Партия</button>
      <button type="button" className="chip" disabled={frozen||!view.returnChoices.length} aria-pressed={draft.kind==='return'} onClick={()=>changeKind('return')}>Возврат</button>
      <button type="button" className="chip" disabled={frozen||view.deliveriesClosed} aria-pressed={draft.kind==='delivery_closed'} onClick={()=>changeKind('delivery_closed')}>Завершить поставки</button>
    </div>
    <label>Местные дата и время наблюдения
      <input className="field" type="datetime-local" value={draft.observedAt} disabled={frozen} onChange={e=>change({observedAt:e.currentTarget.value})}/>
    </label>
    {draft.kind==='batch'&&draft.lines.map((l,i)=><div className="card stack" key={l.lineId}>
      <b>Позиция {i+1}</b>
      <label>Позиция исходного заказа
        <select className="field" value={l.orderProductId} disabled={frozen} onChange={e=>changeLine(i,{orderProductId:e.currentTarget.value,decision:'held'})}>
          <option value="">Не сопоставлена</option>
          {expected.map(p=><option key={p.productId} value={p.productId}>{p.name} · {p.article??'без артикула'}</option>)}
        </select>
      </label>
      <input className="field" aria-label="Фактический производитель" placeholder="Производитель на детали" maxLength={120} value={l.brand} disabled={frozen} onChange={e=>changeLine(i,{brand:e.currentTarget.value,decision:'held'})}/>
      <input className="field" aria-label="Фактический артикул" placeholder="Артикул на детали" maxLength={120} value={l.article} disabled={frozen} onChange={e=>changeLine(i,{article:e.currentTarget.value,decision:'held'})}/>
      <label>Количество<input className="field" inputMode="numeric" value={l.quantity} maxLength={4} disabled={frozen} onChange={e=>changeLine(i,{quantity:e.currentTarget.value})}/></label>
      <label>Состояние<select className="field" value={l.condition} disabled={frozen} onChange={e=>changeLine(i,{condition:e.currentTarget.value as DraftLine['condition'],decision:'held'})}>
        <option value="unknown">Не проверено</option><option value="intact">Без видимых повреждений</option><option value="damaged">Повреждено</option>
      </select></label>
      <label>Решение<select className="field" value={l.decision} disabled={frozen} onChange={e=>changeLine(i,{decision:e.currentTarget.value as DraftLine['decision']})}>
        <option value="held">На проверку</option><option value="rejected">Не принято</option><option value="accepted">Принято (точное совпадение)</option>
      </select></label>
      <button type="button" className="btn ghost small" disabled={frozen||draft.lines.length===1} onClick={()=>change({lines:draft.lines.filter((_,j)=>j!==i)})}>Убрать строку</button>
    </div>)}
    {draft.kind==='batch'&&<button type="button" className="btn ghost small" disabled={frozen||draft.lines.length>=200||view.deliveriesClosed} onClick={()=>change({lines:[...draft.lines,blankLine()]})}>Добавить позицию</button>}
    {draft.kind==='return'&&<div className="stack">
      <label>Ранее наблюдавшаяся строка<select className="field" value={draft.receiptLineId} disabled={frozen} onChange={e=>change({receiptLineId:e.currentTarget.value})}>
        <option value="">Выберите строку</option>
        {view.returnChoices.map(r=><option key={r.lineId} value={r.lineId}>Партия №{r.sequence} · {r.brand??'неизв. марка'} · {r.article??'неизв. артикул'} · остаток {r.remaining}</option>)}
      </select></label>
      <label>Количество возврата<input className="field" inputMode="numeric" value={draft.quantity} maxLength={4} disabled={frozen} onChange={e=>change({quantity:e.currentTarget.value})}/></label>
    </div>}
    {draft.kind==='delivery_closed'&&<span className="note">После подтверждения новые партии в этой версии не добавляются. Непокрытое количество не означает признание претензии.</span>}
    {attachmentsEnabled&&<ShopReceivingUpload kind={uploadKind} prepared={!!prepared} pending={!!uploadPending}
      busy={busy} disabled={!!pending} onKind={setUploadKind} onPick={pick} onClear={()=>setPrepared(null)} onSubmit={uploadFile}/>}
    <b>Доступные ссылки на документы и фото</b>
    {choices.length===0&&<span className="note">Доступных вложений нет. Для возврата или завершения поставок нужна подтверждённая ссылка.</span>}
    {choices.map(c=><label key={c.referenceId} className="row">
      <input type="checkbox" checked={draft.references.includes(c.referenceId)} disabled={frozen||(!draft.references.includes(c.referenceId)&&draft.references.length>=20)}
        onChange={e=>change({references:e.currentTarget.checked?[...draft.references,c.referenceId]:draft.references.filter(x=>x!==c.referenceId)})}/>
      {c.kind==='photo'?'Фото':'Документ'} · {c.label}
    </label>)}
    <label className="row"><input type="checkbox" checked={draft.confirmed} disabled={frozen} onChange={e=>setDraft({...draft,confirmed:e.currentTarget.checked})}/> Подтверждаю фактическое наблюдение и выбранные данные.</label>
    {message&&<span className="note" role="status">{message}</span>}
    <button type="button" className="btn" disabled={busy||!!uploadPending||!!prepared||(!pending&&!draft.confirmed)} onClick={submit}>{pending?'Повторить тот же запрос':'Сохранить наблюдение'}</button>
    <button type="button" className="btn ghost small" disabled={busy||!!pending||!!uploadPending} onClick={()=>{setDraft(null);setChoices(null);setPrepared(null);setMessage('');}}>Отмена</button>
    {pending&&<span className="note">Для новой операции сначала обновите сверку и проверьте историю. Черновик не сохраняется вне текущего экрана.</span>}
  </section>;
}
