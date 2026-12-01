import { api, get, authedImage, compressImage } from '../api.ts';
import { sheetRoot, type SheetPage, type HistoryPage, type PhotoPage,
  type MutationResult, type WriteRequest } from './fleetDefectSheetModel.ts';

export const defectTransport = {
  list: (vehicleId:string,after:string|null) => get<SheetPage>(sheetRoot(vehicleId)+
    (after?'?after='+encodeURIComponent(after):'')),
  history: (vehicleId:string,sheetId:string,before:number|null) =>
    get<HistoryPage>(sheetRoot(vehicleId)+'/'+encodeURIComponent(sheetId)+(before?'?before='+before:'')),
  photos: (vehicleId:string,sheetId:string) => get<PhotoPage>(sheetRoot(vehicleId)+'/'+encodeURIComponent(sheetId)+'/photos'),
  write: (request:WriteRequest) => api<MutationResult>(request.method,request.path,JSON.parse(request.body)),
  upload: (vehicleId:string,sheetId:string,expectedRevision:number,dataUrl:string) =>
    api<{id:string;duplicate:boolean}>('POST',sheetRoot(vehicleId)+'/'+encodeURIComponent(sheetId)+'/photos',
      {expectedRevision,dataUrl}),
  image: (vehicleId:string,sheetId:string,photoId:string,signal:AbortSignal) =>
    authedImage(sheetRoot(vehicleId)+'/'+encodeURIComponent(sheetId)+'/photos/'+encodeURIComponent(photoId),
      {signal,allowedMimeTypes:['image/jpeg','image/png','image/webp']}),
};
export async function prepareDefectPhoto(file:File) {
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>18_000_000||file.size<32)
    throw new Error('Выберите JPEG, PNG или WebP до 18 МБ');
  // Existing canvas re-encoding strips original metadata and targets <800k
  // base64 characters, below the new backend's 700000 byte raw limit.
  const dataUrl=await compressImage(file,1400,.82);
  if(!dataUrl.startsWith('data:image/jpeg;base64,')||dataUrl.length>800000)
    throw new Error('Не удалось подготовить фотографию');
  return dataUrl;
}
