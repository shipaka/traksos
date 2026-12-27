// Catalog ingestion is separate from sellable products: never invent prices.
import { useEffect, useRef, useState } from 'react';
import { get, post, getToken } from '../api.ts';
import { useLoad, useAction, useMe, Loading } from '../ui.tsx';
import { parseCatalogCsv, type CatalogCsvRow } from '../catalogCsv.ts';
import { verifyCatalogBatch, lastCatalogPage, catalogCategoryHint } from '../shopCatalogPresentation20261209.ts';

type CatalogPreview = { newRows: number; existingRows: number; processed: number; revision: number; actorId: string; token: string };
export function AdminShopCatalog() {
  const { me } = useMe();
  const config = useLoad(() => get('/api/shop?light=1'), [me?.id]);
  const stats = useLoad(() => get('/api/admin/shop/catalog/stats'), [me?.id]);
  const [sourceNote, setSourceNote] = useState('');
  const [rights, setRights] = useState(false);
  const [rows, setRows] = useState<CatalogCsvRow[]>([]);
  const [sourceLines,setSourceLines]=useState<number[]>([]);
  const [previewPage,setPreviewPage]=useState(0);
  const previewSize=20;
  const [fileError, setFileError] = useState('');
  const [preview, setPreview] = useState<CatalogPreview | null>(null);
  const [progress, setProgress] = useState('');
  const [receipt, setReceipt] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [configRetry, setConfigRetry] = useState(false);
  const [statsRetry, setStatsRetry] = useState(false);
  const [revision, setRevision] = useState(0);
  const { busy, run } = useAction();
  const fileReadId = useRef(0);
  const formRevision = useRef(0);
  const requestBusy = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const currentUserId = useRef(me?.id);
  currentUserId.current = me?.id;
  const invalidate = () => {
    ++formRevision.current;
    setPreview(null);
    setProgress('');
  };
  const sameSession = (actor: string, token: string, rev: number) =>
    currentUserId.current === actor && getToken() === token && formRevision.current === rev;
  useEffect(() => {
    // Do not reuse another administrator's CSV, provenance or approval.
    ++fileReadId.current;
    invalidate();
    setRows([]); setRights(false); setSourceNote(''); setFileError(''); setReceipt(''); setUncertain(false);
    if (inputRef.current) inputRef.current.value = '';
  }, [me?.id]);
  useEffect(() => {
    const reset = () => {
      ++fileReadId.current;
      invalidate();
      setRows([]); setRights(false); setSourceNote(''); setFileError(''); setReceipt(''); setUncertain(false);
      if (inputRef.current) inputRef.current.value = '';
    };
    window.addEventListener('traksos-auth-external-change', reset);
    window.addEventListener('traksos-auth-expired', reset);
    return () => {
      window.removeEventListener('traksos-auth-external-change', reset);
      window.removeEventListener('traksos-auth-expired', reset);
    };
  }, []);

  const [state, setState] = useState('pending');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => { setDebounced(query); setPage(0); }, 320);
    return () => clearTimeout(t);
  }, [query]);
  // A late GET for an old account or search filter may never repopulate
  // the current moderator view with stale products or approval actions.
  const listKey=JSON.stringify([me?.id,getToken(),state,debounced,page,revision]);
  type ListData={items:any[];total:number;page:number;limit:number};
  const [listResult,setListResult]=useState<{
    key:string;data:ListData|null;error:string|null
  }>({key:'',data:null,error:null});
  useEffect(()=>{
    let active=true;
    const actor=me?.id,token=getToken();
    setListResult({key:listKey,data:null,error:null});
    if(!actor || !token)return ()=>{active=false;};
    void get<ListData>('/api/admin/shop/catalog?state='+encodeURIComponent(state)+
      '&q='+encodeURIComponent(debounced)+'&page='+page).then(data=>{
      if(active&&currentUserId.current===actor&&getToken()===token) {
        const last=lastCatalogPage(data.total,data.limit);
        if(page>last) { setPage(last); return; }
        setListResult({key:listKey,data,error:null});
      }
    }).catch(()=>{
      if(active&&currentUserId.current===actor&&getToken()===token)
        setListResult({key:listKey,data:null,error:'Не удалось получить список артикулов'});
    });
    return ()=>{active=false};
  },[listKey]);
  const list={
    data:listResult.key===listKey?listResult.data:null,
    error:listResult.key===listKey?listResult.error:null,
    reload:()=>setRevision(n=>n+1),
  };
  async function loadFile(file: File | undefined) {
    const readId = ++fileReadId.current;
    invalidate(); setFileError(''); setRows([]); setSourceLines([]); setPreviewPage(0);
    if (!file) return;
    const actor=me?.id, token=getToken(), rev=formRevision.current;
    try {
      if (!actor || !token) throw new Error('Войдите заново перед загрузкой справочника');
      if (file.size > 2_000_000) throw new Error('Выберите CSV меньше 2 МБ.');
      let source: string;
      try { source=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()); }
      catch { throw new Error('Не удалось прочитать UTF-8. Пересохраните CSV в кодировке UTF-8 (не Windows-1251).'); }
      if (readId!==fileReadId.current || !sameSession(actor,token,rev)) return;
      const lines:number[]=[];
      const parsed=parseCatalogCsv(source,config.data?.categories ?? {},lines);
      if (readId!==fileReadId.current || !sameSession(actor,token,rev)) return;
      setRows(parsed); setSourceLines(lines);
    } catch (error) {
      if (readId===fileReadId.current && formRevision.current===rev)
        setFileError((error instanceof Error ? error.message : 'Не удалось прочитать CSV') +
          (/неизвестная категория/i.test(String(error)) ? ' Допустимые категории: '+catalogCategoryHint(config.data?.categories ?? {}) : ''));
    }
  }

  const valid = !!me?.id && !!rows.length && rights && sourceNote.trim().length >= 3 && !uncertain;
  const approvedPreview=!!preview && valid && preview.revision===formRevision.current &&
    preview.actorId===me?.id && preview.token===getToken() &&
    preview.processed===rows.length;

  async function check() {
    if(requestBusy.current || !valid || !me?.id || !getToken()) return;
    requestBusy.current=true;
    const actor=me.id, token=getToken()!, revision=formRevision.current;
    const snapshot=rows.map(row=>({...row}));
    const provenance=sourceNote.trim();
    setPreview(null);
    setProgress('');
    try {
      const result=await run(async()=>{
        let newRows=0, existingRows=0;
        for(let i=0;i<snapshot.length;i+=150){
          if(!sameSession(actor,token,revision))
            throw new Error('Аккаунт или файл изменён. Проверьте сведения заново.');
          const chunk=snapshot.slice(i,i+150);
          const answer=await post('/api/admin/shop/catalog/import',{
            rows:chunk,sourceNote:provenance,rightsConfirmed:true,dryRun:true,
          });
          if(!sameSession(actor,token,revision))
            throw new Error('Аккаунт или файл изменён. Проверьте сведения заново.');
          if (!verifyCatalogBatch(answer,chunk.length,true)) {
            setProgress('Предпроверка остановлена: несогласованный ответ партии. Повторите только предпроверку.');
            throw new Error('Несогласованный ответ предпроверки');
          }
          newRows+=answer.newRows;
          existingRows+=answer.existingRows;
          setProgress('Проверено '+Math.min(i+chunk.length,snapshot.length)+
            ' из '+snapshot.length);
        }
        return {newRows,existingRows,processed:snapshot.length};
      },null);
      if(result && sameSession(actor,token,revision))
        setPreview({...result,revision,actorId:actor,token});
    } finally {
      requestBusy.current=false;
    }
  }

  async function importAll() {
    if(requestBusy.current || !approvedPreview || !me?.id || !getToken()) return;
    requestBusy.current=true;
    const actor=me.id, token=getToken()!, revision=formRevision.current;
    const provenance=sourceNote.trim(),snapshot=rows.map(row=>({...row}));
    let confirmed=0, newRows=0, existingRows=0, attempted=0;
    setReceipt('');
    setProgress('Начинаем загрузку. Не закрывайте раздел до подтверждения последней партии.');
    try {
      const success=await run(async()=>{
        for(let i=0;i<snapshot.length;i+=150){
          if(!sameSession(actor,token,revision))
            throw new Error('Аккаунт или файл изменён. Загрузка остановлена.');
          const chunk=snapshot.slice(i,i+150);
          // Each batch is an atomic server transaction. Unknown network
          // outcomes must NEVER be represented as completed imports.
          attempted=chunk.length;
          const answer=await post('/api/admin/shop/catalog/import',{
            rows:chunk,sourceNote:provenance,rightsConfirmed:true,dryRun:false,
          });
          if(!sameSession(actor,token,revision))
            throw new Error('Аккаунт или файл изменён. Загрузка остановлена.');
          if(!verifyCatalogBatch(answer,chunk.length,false)) throw new Error('Несогласованный ответ загрузки');
          confirmed+=answer.processed;
          newRows+=answer.newRows; existingRows+=answer.existingRows; attempted=0;
          setProgress('Сервер подтвердил '+confirmed+' из '+snapshot.length+
            '. Импорт не публикует справочные записи и не выставляет товары на продажу.');
        }
        if(confirmed!==snapshot.length) throw new Error('Неполное подтверждение загрузки');
        return true;
      },null);
      if(!sameSession(actor,token,revision))return;
      if(success){
        setReceipt('Подтверждено сервером: '+confirmed+' позиций. Новых: '+newRows+'; уже известных: '+existingRows+'. Новые и изменённые записи требуют ручной проверки; неизменённые сохраняют прежний статус. Импорт ничего не выставляет на продажу.');
        setPreview(null);setRows([]);setProgress('');
        ++formRevision.current;
        if(inputRef.current)inputRef.current.value='';
      }else{
        setPreview(null);
        setProgress(''); setUncertain(true);
        setReceipt('Подтверждено: '+confirmed+' из '+snapshot.length+
          (attempted ? '. Неопределённая партия: позиции '+(confirmed+1)+'–'+(confirmed+attempted) : '. Нет неподтверждённой отправленной партии')+
          '. Не отправлялось: '+(snapshot.length-confirmed-attempted)+'. Сверьте артикулы этой партии в справочнике. Не повторяйте загрузку до сверки.');
      }
      // A partial/uncertain result can have committed rows; refresh reads, never retry writes.
      stats.reload();setRevision(n=>n+1);
    } finally {
      requestBusy.current=false;
    }
  }

  const reviewEntry=async(item:any, reviewed:boolean)=>{
    if(requestBusy.current || busy || !me?.id || query!==debounced || !list.data?.items.some(p=>p.id===item.id))return;
    if(reviewed && !window.confirm('Вы проверили номер детали и право использовать его описание? Подтвердить публикацию справочной записи?'))return;
    requestBusy.current=true;
    const actor=me.id,token=getToken();
    try {
      const done=await run(()=>post('/api/admin/shop/catalog/'+encodeURIComponent(item.id)+'/review',{
        reviewed,expectedUpdatedAt:item.updatedAt,
        expectedName:item.name,expectedSourceNote:item.sourceNote,
        expectedBrand:item.brand,expectedArticle:item.article,
        expectedCategory:item.category,expectedSearchTerms:item.searchTerms,
      }),reviewed?'Позиция проверена':'Позиция возвращена на проверку');
      if(actor===currentUserId.current && token===getToken()){
        // Also on a version-conflict refresh the actual row before retrying.
        await Promise.all([stats.reload(),list.reload()]);
      }
      return done;
    } finally {
      requestBusy.current=false;
    }
  };

  if (!config.data) return <div className="stack"><Loading error={configRetry?null:config.error} />
    {config.error && <button className="btn ghost" disabled={configRetry} onClick={async()=>{setConfigRetry(true);try{await config.reload();}finally{setConfigRetry(false);}}}>Повторить загрузку справочника</button>}</div>;
  return <div className="stack">
    <div className="card stack">
      <b>Массовая загрузка справочника запчастей</b>
      <span className="note">Здесь готовим названия, бренды, номера и категории грузовиков и прицепов. Это не товары для продажи: без цен и наличия. Магазин остаётся закрытым.</span>
      {stats.error && !statsRetry ? <div className="stack" role="alert"><span>Не удалось обновить счётчики.</span><button className="btn ghost" onClick={async()=>{setStatsRetry(true);try{await stats.reload();}finally{setStatsRetry(false);}}}>Повторить загрузку счётчиков</button></div> : <div className="row">
        <span className="pill">Всего: {statsRetry?'…':stats.data?.total ?? '…'}</span>
        <span className="pill">На проверке: {statsRetry?'…':stats.data?.pending ?? '…'}</span>
        <span className="pill good">Проверено: {statsRetry?'…':stats.data?.approved ?? '…'}</span>
      </div>}
      <span className="note">Формат CSV (разделитель «;», запятая или табуляция). Колонки: <b>бренд;артикул;название;категория;синонимы</b>. Категория — код или название раздела TrakSOS. Поддерживаются русские заголовки и кавычки. Кодировка UTF-8.</span>
      <span className="note">Допустимые категории: {catalogCategoryHint(config.data.categories ?? {})}</span>
      {Object.keys(config.data.categories ?? {}).length>0 && <button type="button" className="btn ghost" onClick={()=>{
        const category=Object.keys(config.data.categories)[0];
        const url=URL.createObjectURL(new Blob(['\uFEFFбренд;артикул;название;категория;синонимы\r\nПример;TEST-001;Пример детали;'+category+';пример\r\n'],{type:'text/csv;charset=utf-8'}));
        const a=document.createElement('a');a.href=url;a.download='traksos-catalog-example.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      }}>Скачать пример CSV (условные данные)</button>}
      <label className="field" style={{ display: 'block' }}>
        Выберите файл CSV (UTF-8)
        <input aria-invalid={!!fileError} aria-describedby={fileError?'catalog-file-error':undefined} ref={inputRef} type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values,text/plain"
          disabled={busy} onChange={(e) => void loadFile(e.target.files?.[0])}
          style={{ display: 'block', marginTop: 8, maxWidth: '100%' }} />
      </label>
      <label className="stack" style={{ gap: 5 }}>
        <b>Откуда получены данные?</b>
        <span className="note">Минимум 3 символа. Укажите источник и разрешение.</span>
        <input className="field" maxLength={300} disabled={busy} value={sourceNote} onChange={(e) => { invalidate(); setSourceNote(e.target.value); }}
          placeholder="Название каталога, источник и разрешение на использование" />
      </label>
      <label className="agree">
        <input type="checkbox" disabled={busy} checked={rights} onChange={(e) => { invalidate(); setRights(e.target.checked); }}/>
        <span>Подтверждаю, что имею право использовать и импортировать эти данные в TrakSOS.</span>
      </label>
      {fileError && <div id="catalog-file-error" role="alert" className="banner warn">{fileError}</div>}
      {!!rows.length && <>
        <span className="note" role="status">Прочитано {rows.length} позиций. Показаны {previewPage*previewSize+1}–{Math.min(rows.length,(previewPage+1)*previewSize)}.</span>
        {rows.slice(previewPage*previewSize,(previewPage+1)*previewSize).map((r, i) => <div key={previewPage*previewSize+i} className="card" style={{ padding: 10 }}>
          <span className="note">Строка CSV: {sourceLines[previewPage*previewSize+i]}</span>
          <b>{r.brand} · {r.article}</b>
          <span className="note">{r.name} · {config.data.categories[r.category]}</span>
          <span className="note">Синонимы: {r.searchTerms||'не указаны'}</span>
        </div>)}
        <nav className="row" aria-label="Страницы локального предпросмотра CSV">
          <button type="button" className="btn ghost" disabled={previewPage===0} onClick={()=>setPreviewPage(p=>Math.max(0,p-1))}>Предыдущие позиции</button>
          <button type="button" className="btn ghost" disabled={(previewPage+1)*previewSize>=rows.length} onClick={()=>setPreviewPage(p=>p+1)}>Следующие позиции</button>
        </nav>
      </>}
      {receipt && <div className="banner" role="status">{receipt}</div>}
      {uncertain && <button className="btn ghost" disabled={busy} onClick={()=>{if(window.confirm('Вы сверили неопределённую партию по артикулам? Для новой загрузки потребуется новая предпроверка.')){setUncertain(false);setReceipt('Сверка подтверждена администратором. Выполните новую предпроверку.');}}}>Подтвердить ручную сверку</button>}
      {!valid && <span className="note">{uncertain?'Сначала завершите сверку.':!rows.length?'Выберите корректный CSV.':!rights?'Подтвердите права на данные.':sourceNote.trim().length<3?'Укажите источник (не менее 3 символов).':'Войдите в аккаунт.'}</span>}
      {progress && <span className="note" role="status">{progress}</span>}
      {approvedPreview && preview && <div className="banner">
        Предварительная проверка: {preview.processed} позиций · новых: {preview.newRows} · уже известных: {preview.existingRows}. Ничего не опубликовано. Если другой администратор изменит каталог, итоговые числа могут отличаться.
      </div>}
      <div className="row">
        <button className="btn ghost" disabled={busy || !valid} onClick={() => void check()}>
          {busy ? 'Обрабатываем…' : 'Проверить перед загрузкой'}
        </button>
        <button className="btn" disabled={busy || !approvedPreview}
          onClick={() => void importAll()}>Загрузить на проверку</button>
      </div>
      <span className="note">За один запрос передаётся максимум 150 деталей. При обрыве связи прогресс показывает только подтверждённые сервером партии; сначала вручную сверьте неопределённую партию, затем выполните новую предпроверку. Новые и изменённые записи остаются на ручной модерации, неизменённые сохраняют прежний статус. Импорт не создаёт предложения о продаже.</span>
    </div>
    <div className="card stack">
      <b>Проверка импортированных артикулов</b>
      <div className="scroll-x">
        {([['pending', 'На проверке'], ['approved', 'Подтверждены'], ['all', 'Все']] as const).map(([k, label]) =>
          <button key={k} className="chip" aria-pressed={state === k} onClick={() => { setState(k); setPage(0); }}>{label}</button>)}
      </div>
      <label className="stack">Поиск по бренду, номеру или названию<input className="field" placeholder="Искать бренд, номер или название" value={query} onChange={(e) => setQuery(e.target.value)}/></label>
      {query!==debounced && <span className="note" role="status">Применяем новый поиск; действия временно недоступны.</span>}
      {list.error ? <div className="card stack" role="alert">
        <span>Не удалось обновить список артикулов. Не подтверждайте устаревшие сведения.</span>
        <button type="button" className="btn ghost" disabled={busy}
          onClick={() => void list.reload()}>Повторить загрузку</button>
      </div> : !list.data ? <Loading error={list.error} /> : <>
        <span className="note">На странице: {list.data.items.length} из {list.data.total}{debounced?' · запрос: '+debounced:''}</span>
        {!list.data.items.length && <div className="empty">{debounced?'Нет совпадений по запросу «'+debounced+'».':state==='all'?'Справочник пуст.':'В выбранной очереди нет записей.'}
          {query && <button className="btn ghost" onClick={()=>setQuery('')}>Очистить поиск</button>}{state!=='all' && <button className="btn ghost" onClick={()=>{setState('all');setPage(0);}}>Показать все</button>}</div>}
        {list.data.items.map((p: any) => <div key={p.id} className="card stack" style={{ gap: 8 }}>
          <b>{p.name}</b>
          <span className="note">{p.brand} · {p.article} · {config.data.categories[p.category]}</span>
          <span className="note">Источник: {p.sourceNote}</span>
          <span className="note">Синонимы: {p.searchTerms || 'не указаны'}</span>
          <div className="row">
            <span className={p.reviewed ? 'pill good' : 'pill'}>{p.reviewed ? 'Подтверждена' : 'Требует проверки'}</span>
            <button className="btn ghost small" disabled={busy || query!==debounced}
              onClick={() => void reviewEntry(p, !p.reviewed)}>
              {p.reviewed ? 'Отозвать проверку' : 'Подтвердить запись'}
            </button>
          </div>
        </div>)}
        {list.data.total > list.data.limit && <div className="between">
          <button className="btn ghost small" disabled={page === 0} onClick={() => setPage((n) => n - 1)}>Назад</button>
          <span className="note">{page + 1} из {Math.ceil(list.data.total / list.data.limit)}</span>
          <button className="btn ghost small" disabled={(page + 1) * list.data.limit >= list.data.total}
            onClick={() => setPage((n) => n + 1)}>Дальше</button>
        </div>}
      </>}
    </div>
  </div>;
}
