export const galleryAngles={
 front:'Внешний вид',rear:'Задняя сторона',connector:'Разъём',marking:'Маркировка',
 mounting:'Крепления',package:'Комплектация',other:'Другой ракурс',
} as const;
export type GalleryAngle=keyof typeof galleryAngles;
export type GalleryImage={id:string;angle:GalleryAngle;width:number;height:number};
export type AdminGalleryImage=GalleryImage&{revision:string;state:'pending'|'published'|'withdrawn';sourceNote:string;rightsNote:string;createdAt:string};
export const galleryState={pending:'На проверке',published:'Опубликовано',withdrawn:'Отозвано'};
export function galleryImagePath(productId:string,imageId:string,admin=false){
 return '/api/'+(admin?'admin/':'')+'shop/products/'+encodeURIComponent(productId)+'/gallery/'+encodeURIComponent(imageId);
}
export function galleryUploadAllowed(image:string,angle:string,source:string,rights:string,confirmed:boolean){
 return confirmed&&Object.hasOwn(galleryAngles,angle)&&image.startsWith('data:image/png;base64,')&&image.length<=800000&&source.trim().length>=3&&source.trim().length<=500&&rights.trim().length>=3&&rights.trim().length<=500;
}
export function galleryScale(width:number,height:number,max=1600){
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width*height>40000000||!Number.isFinite(max)||max<1)throw new Error('Недопустимый размер фотографии');
 const factor=Math.min(1,max/Math.max(width,height));
 return {width:Math.max(1,Math.round(width*factor)),height:Math.max(1,Math.round(height*factor))};
}
export async function prepareGalleryImage(file:File):Promise<string>{
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10000000)throw new Error('Выберите JPEG, PNG или WEBP до 10 МБ');
 const url=URL.createObjectURL(file);
 try{
  const img=await new Promise<HTMLImageElement>((resolve,reject)=>{
   const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error('Не удалось открыть фотографию'));image.src=url;
  });
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:true});
  if(!ctx)throw new Error('Устройство не поддерживает обработку фото');
  let max=1600;
  for(let i=0;i<10;i++){
   const size=galleryScale(img.naturalWidth,img.naturalHeight,max);
   canvas.width=size.width;canvas.height=size.height;
   ctx.drawImage(img,0,0,size.width,size.height);
   const encoded=canvas.toDataURL('image/png');
   if(encoded.startsWith('data:image/png;base64,')&&encoded.length<=800000)return encoded;
   max=Math.floor(max*0.8);
  }
  throw new Error('Не удалось уменьшить фото. Выберите другой снимок.');
 }finally{URL.revokeObjectURL(url);}
}
