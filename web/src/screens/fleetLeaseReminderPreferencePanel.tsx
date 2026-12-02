import {useState} from 'react';
import type {PreferenceDraft,PreferenceEditorView} from './fleetLeaseReminderPreferenceEditor.ts';

type Props={view:PreferenceEditorView;onReload:()=>void;onEdit:(draft:PreferenceDraft)=>void;onConfirmSave:()=>void};
const common=[0,1,3,7,14,30,60,90];
const label=(n:number)=>n===0?'В день окончания':'За '+n+' дн.';
/** Passive candidate in the existing fleet settings/calendar. Parent passes
 * only the sanitized live editor view and wires explicit user actions.
 * No intent, raw scope, independent navigation or network calls here.
 */
export function FleetLeaseReminderPreferencePanel({view,onReload,onEdit,onConfirmSave}:Props){
  const [custom,setCustom]=useState('');
  if(view.status==='hidden')return null;
  return <section className="card stack" aria-label="Напоминания об аренде и лизинге">
    <h3>Напоминания об аренде и лизинге</h3>
    <p className="note">Только по подтверждённым датам договоров. Настройки ТО и техосмотра не меняются.</p>
    {view.status==='ready'?(()=>{
      const {value,draft,canEdit,canSave}=view;
      const options=[...new Set([...common,...draft.leadDays])].sort((a,b)=>a-b);
      const n=/^\d{1,3}$/.test(custom)?Number(custom):-1;
      const addAllowed=canEdit&&draft.enabled&&n>=0&&n<=366&&draft.leadDays.length<12&&!draft.leadDays.includes(n);
      const setDay=(day:number,checked:boolean)=>{
        if(!canEdit||!draft.enabled)return;
        if(checked&&draft.leadDays.length>=12)return;
        onEdit({enabled:true,leadDays:checked?[...draft.leadDays,day]:draft.leadDays.filter(v=>v!==day)});
      };
      return <>
        <p className="note">Сейчас сохранено: {value.enabled?value.leadDays.map(label).join(', '):'выключено'}.</p>
        <label className="row" style={{gap:8}}>
          <input type="checkbox" checked={draft.enabled} disabled={!canEdit}
            onChange={e=>onEdit({enabled:e.target.checked,leadDays:[]})}/>
          <span>Получать напоминания</span>
        </label>
        {draft.enabled&&<>
          <div className="stack" role="group" aria-label="Сроки напоминаний">
            {options.map(day=><label className="row" key={day} style={{gap:8}}>
              <input type="checkbox" checked={draft.leadDays.includes(day)}
                disabled={!canEdit||(!draft.leadDays.includes(day)&&draft.leadDays.length>=12)}
                onChange={e=>setDay(day,e.target.checked)}/><span>{label(day)}</span>
            </label>)}
          </div>
          <label className="stack"><span className="label">Другой срок (0–366 дней)</span>
            <input inputMode="numeric" value={custom} disabled={!canEdit} maxLength={3}
              onChange={e=>setCustom(e.target.value)}/>
          </label>
          <button type="button" className="btn ghost small" disabled={!addAllowed}
            onClick={()=>{if(addAllowed){setDay(n,true);setCustom('');}}}>Добавить срок</button>
          <span className="note">Выбрано {draft.leadDays.length} из 12. Для включения выберите хотя бы один срок.</span>
        </>}
        {canEdit&&<button type="button" className="btn" disabled={!canSave} onClick={onConfirmSave}>
          Подтвердить и сохранить
        </button>}
      </>;
    })():<>
      {view.status==='loading'?<p role="status">Загрузка настроек…</p>:
        view.status==='saving'?<p role="status">Сохранение… Не отправляйте настройки повторно.</p>:
        <p role="status" className="note">{view.notice==='saved'?'Сервер подтвердил сохранение. Загрузите актуальные настройки.':
          view.notice==='conflict'?'Настройки уже изменились. Загрузите их перед новым редактированием.':
          view.notice==='unconfirmed'?'Результат сохранения не подтверждён. Проверьте текущие настройки; не повторяйте отправку автоматически.':
          view.notice==='draft_lost'?'Несохранённые изменения больше недоступны. Загрузите настройки и выберите сроки заново.':
          'Настройки недоступны или устарели. Загрузите их снова.'}</p>}
      {view.status!=='loading'&&view.status!=='saving'&&<button type="button" className="btn ghost small" onClick={onReload}>Загрузить настройки</button>}
    </>}
  </section>;
}
