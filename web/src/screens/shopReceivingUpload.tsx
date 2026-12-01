import {useRef} from 'react';
import {validPreparedJpeg,type AttachmentKind} from './shopReceivingUploadView.ts';

// Same canvas re-encode approach as repair photos; independent stricter
// receiving limits. No original file or EXIF is sent. Browser decoder
// availability and WebView camera/chooser still require device verification.
export async function prepareReceivingJpeg(file:File):Promise<string>{
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<1000||file.size>12_000_000)
    throw Error('Выберите JPEG, PNG или WebP до 12 МБ');
  const bitmap=await createImageBitmap(file);
  const canvas=document.createElement('canvas');
  try{
    if(!bitmap.width||!bitmap.height||bitmap.width>9000||bitmap.height>9000||bitmap.width*bitmap.height>40_000_000)
      throw Error('Слишком большое разрешение');
    const ctx=canvas.getContext('2d');
    if(!ctx)throw Error('Не удалось подготовить изображение');
    for(const longest of [2000,1600,1300,1000]){
      const scale=Math.min(1,longest/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      for(const q of [.9,.78,.65]){
        const value=canvas.toDataURL('image/jpeg',q);
        if(validPreparedJpeg(value))return value;
      }
    }
    throw Error('Не удалось уменьшить изображение до 600 КБ');
  }finally{bitmap.close();canvas.width=0;canvas.height=0;}
}
export function ShopReceivingUpload({kind,prepared,pending,busy,disabled,onKind,onPick,onClear,onSubmit}:{
  kind:AttachmentKind;prepared:boolean;pending:boolean;busy:boolean;disabled:boolean;
  onKind:(kind:AttachmentKind)=>void;onPick:(file:File)=>void;onClear:()=>void;onSubmit:()=>void;
}){
  const input=useRef<HTMLInputElement>(null);
  return <section className="card stack" aria-label="Добавить вложение">
    <b>Фото или скан документа</b>
    <span className="note">Изображение уменьшается на устройстве. Проверьте читаемость оригинала. Скан не заменяет бухгалтерский оригинал.</span>
    <label>Тип вложения<select className="field" value={kind} disabled={disabled||busy||pending||prepared}
      onChange={e=>onKind(e.currentTarget.value as AttachmentKind)}>
      <option value="photo">Фото детали</option><option value="document">Скан документа</option>
    </select></label>
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="field" aria-label="Выбрать фотографию или скан"
      disabled={disabled||busy||pending} onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)onPick(f);}}/>
    {prepared&&<span className="note" role="status">Изображение подготовлено. До явной отправки сервер его не получает.</span>}
    {pending&&<span className="note" role="status">Результат загрузки мог сохраниться. Повторяется только исходное вложение.</span>}
    <button type="button" className="btn ghost small" disabled={disabled||busy||(!prepared&&!pending)} onClick={onSubmit}>
      {pending?'Повторить ту же загрузку':'Загрузить вложение'}
    </button>
    {prepared&&!pending&&<button type="button" className="btn ghost small" disabled={disabled||busy} onClick={onClear}>Убрать выбранный файл</button>}
  </section>;
}
