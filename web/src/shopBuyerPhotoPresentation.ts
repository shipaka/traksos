import {galleryAngles,type GalleryAngle} from './shopGalleryPresentation.ts';
export type BuyerPhotoState='pending'|'accepted'|'rejected'|'withdrawn';
export const buyerPhotoState:Record<BuyerPhotoState,string>={pending:'На проверке',accepted:'Одобрено модератором',rejected:'Отклонено',withdrawn:'Разрешение отозвано'};
export type BuyerPhotoConsent={version:string;text:string;rewardEnabled:boolean};
export type BuyerPhoto={id:string;productId:string;revision:string;angle:GalleryAngle;state:BuyerPhotoState;createdAt:string};
export type BuyerPhotoQueueItem=BuyerPhoto&{name:string;brand:string|null;article:string|null;width:number;height:number};
export function buyerPhotoUploadPath(orderId:string,productId:string){
 return '/api/shop/orders/'+encodeURIComponent(orderId)+'/products/'+encodeURIComponent(productId)+'/photo-submissions';
}
export function buyerPhotoAllowed(consent:BuyerPhotoConsent|null,image:string,angle:string,checks:readonly boolean[],count:number){
 return consent?.version==='buyer-photo-v1'&&!!consent.text.trim()&&consent.rewardEnabled===false&&
  checks.length===3&&checks.every(Boolean)&&Object.hasOwn(galleryAngles,angle)&&
  image.startsWith('data:image/png;base64,')&&image.length<=800000&&count>=0&&count<3;
}
export function buyerPhotoReviewAllowed(decision:'accepted'|'rejected',reason:string,previewReady:boolean,checks:readonly boolean[]){
 return reason.trim().length>=3&&reason.trim().length<=500&&
  (decision==='rejected'||(previewReady&&checks.length===3&&checks.every(Boolean)));
}
