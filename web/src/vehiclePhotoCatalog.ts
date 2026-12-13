/** Locally stored, license-checked truck model photographs.
 *
 * The source/author/license, generation and photographed year are recorded in
 * scripts/vehiclePhotoSources.json and visible under /vehicle-photo-credits.html.
 * No VIN, plate or user data ever leaves the app to look up a photograph.
 * IMPORTANT: NEVER infer a photo from a brand alone or choose a nearby model.
 */
export type VehiclePhoto = {
  src: string;
  description: string;
  author: string;
  license: string;
  sourcePage: string;
  generation: string;
};
type ModelRecord = VehiclePhoto & {
  brand: string;
  modelPattern: RegExp;
  yearMin: number;
  yearMax: number;
  yearRequired: boolean;
};

const DIR='/vehicles/models/';
const records: ReadonlyArray<ModelRecord> = [
  {
    brand:"scania",modelPattern:/^r440(?:a4x2)?$/,yearMin:2009,yearMax:2013,yearRequired:true,
    generation:"Scania R440 (2009–2013)",src:DIR+"scania-r440-2010.webp",
    description:"Scania R440 (2009–2013) (фото модели, не конкретной машины)",
    author:"Alf van Beem",license:"CC0 1.0",
    sourcePage:"https://commons.wikimedia.org/wiki/File:SCANIA_R_440_A_4X2,_De_Koeijer.JPG",
  },
  {
    brand:"daf",modelPattern:/^xf106(?:[0-9]{3})?$/,yearMin:2018,yearMax:2020,yearRequired:true,
    generation:"DAF XF106 (2018–2020)",src:DIR+"daf-xf106-2018.webp",
    description:"DAF XF106 (2018–2020) (фото модели, не конкретной машины)",
    author:"Lav Ulv",license:"CC BY 2.0",
    sourcePage:"https://commons.wikimedia.org/wiki/File:DAF_XF_Euro6_460_4X2_(XF_106).jpg",
  },
  {
    brand:"mercedes-benz",modelPattern:/^(?:actrosmp3|actros1841mp3|actrosmp31841)$/,yearMin:2008,yearMax:2013,yearRequired:true,
    generation:"Mercedes-Benz Actros MP3 (2008–2013)",src:DIR+"mercedes-actros-mp3.webp",
    description:"Mercedes-Benz Actros MP3 (2008–2013) (фото модели, не конкретной машины)",
    author:"NotrucksNolife",license:"CC BY 2.0",
    sourcePage:"https://commons.wikimedia.org/wiki/File:Sertrans_Mercedes-Benz_Actros.jpg",
  },
  {
    brand:"man",modelPattern:/^tgs18360(?:4x2(?:bls(?:eev)?)?)?$/,yearMin:2008,yearMax:2016,yearRequired:true,
    generation:"MAN TGS 18.360 (2008–2016; первое поколение)",src:DIR+"man-tgs-18360.webp",
    description:"MAN TGS 18.360 (2008–2016; первое поколение) (фото модели, не конкретной машины)",
    author:"Alf van Beem",license:"CC0 1.0",
    sourcePage:"https://commons.wikimedia.org/wiki/File:MAN_TGS_18.360_4X2_BLS_EEV,_Compaxo.JPG",
  },
  {
    brand:"kamaz",modelPattern:/^(?:54901|54901к5|54901k5)$/,yearMin:2022,yearMax:2026,yearRequired:true,
    generation:"КАМАЗ-54901 К5 (2022–2026)",src:DIR+"kamaz-54901-k5.webp",
    description:"КАМАЗ-54901 К5 (2022–2026) (фото модели, не конкретной машины)",
    author:"Artem Svetlov",license:"CC BY 4.0",
    sourcePage:"https://commons.wikimedia.org/wiki/File:Auto_KAMAZ-54901_Roshal_Fridricha_Engelsa_Street_18_803%D0%9E%D0%9C797_2024-10_1729357345.tif",
  },
  {
    brand:"renault",modelPattern:/^(?:magnum440|magnum440etech|magnumetech440|magnummack440)$/,yearMin:2001,yearMax:2004,yearRequired:true,
    generation:"Renault Magnum 440 E-Tech (2001–2004)",src:DIR+"renault-magnum-440-etech.webp",
    description:"Renault Magnum 440 E-Tech (2001–2004) (фото модели, не конкретной машины)",
    author:"Joost J. Bakker",license:"CC BY 2.0",
    sourcePage:"https://commons.wikimedia.org/wiki/File:Renault_Magnum_Mack_440.jpg",
  },
  {
    brand:'renault',modelPattern:/^premium(?:\w*)$/,yearMin:2006,yearMax:2013,yearRequired:false,
    generation:'Premium (2006–2013)',src:DIR+'renault-premium-2006.webp',
    description:'Renault Premium (модель 2010 года; фото модели, не конкретной машины)',
    author:'selbst / Elkawe',license:'Public domain',
    sourcePage:'https://commons.wikimedia.org/wiki/File:Renault_Premium_(2010).JPG',
  },
  {
    brand:'daf',modelPattern:/^xf105(?:[0-9a-z]*)$/,yearMin:2005,yearMax:2015,yearRequired:false,
    generation:'XF105 (2005–2015)',src:DIR+'daf-xf105.webp',
    description:'DAF XF105 (фото модели, не конкретной машины)',
    author:'Alf van Beem',license:'CC0 1.0',
    sourcePage:'https://commons.wikimedia.org/wiki/File:DAF_FT_XF_105,_CTS_Group.JPG',
  },
  {
    brand:'man',modelPattern:/^tgx(?:[0-9a-z]*)$/,yearMin:2007,yearMax:2019,yearRequired:true,
    generation:'TGX (2007–2019)',src:DIR+'man-tgx-2007.webp',
    description:'MAN TGX поколения 2007–2019 (фото модели, не конкретной машины)',
    author:'Alf van Beem',license:'CC0 1.0',
    sourcePage:'https://commons.wikimedia.org/wiki/File:MAN_TGX,_Gunco,_HZ_Transport.JPG',
  },
  {
    // An explicit MP3 designation must not silently match this later generation
    // when an unverified trim falls outside the exact MP3 catalogue above.
    brand:'mercedes-benz',modelPattern:/^actros(?![0-9a-z]*mp3)[0-9a-z]*$/,yearMin:2017,yearMax:2021,yearRequired:true,
    generation:'Actros (2017–2021; фото грузовика с фургонным кузовом)',
    src:DIR+'mercedes-actros-2019.webp',
    description:'Mercedes-Benz Actros с фургонным кузовом (фото модели, не конкретной машины)',
    author:'dickinsonjohn02',license:'CC0 1.0',
    sourcePage:'https://commons.wikimedia.org/wiki/File:165-365_Mercedes_Actros.jpg',
  },
  {
    brand:'volvo',modelPattern:/^fh(?:(?!16)[0-9a-z]*)$/,yearMin:2013,yearMax:2020,yearRequired:true,
    generation:'FH (2013–2020)',src:DIR+'volvo-fh-2013.webp',
    description:'Volvo FH поколения 2013–2020 (фото модели, не конкретной машины)',
    author:'Raymondo166',license:'CC BY 2.5',
    sourcePage:'https://commons.wikimedia.org/wiki/File:New_Volvo_FH.jpg',
  },
  {
    brand:'scania',modelPattern:/^r520(?:[0-9a-z]*)$/,yearMin:2016,yearMax:2025,yearRequired:true,
    generation:'R520 Next Gen (2016–2025)',src:DIR+'scania-r520-2016.webp',
    description:'Scania R520 нового поколения (фото модели, не конкретной машины)',
    author:'Lav Ulv',license:'CC BY 2.0',
    sourcePage:'https://commons.wikimedia.org/wiki/File:Scania_Next_Gen_R_520_1.jpg',
  },
];

const key=(value:string|null|undefined)=>
  (value??'').normalize('NFKC').toLocaleLowerCase('ru-RU').replace(/ё/g,'е').replace(/[^a-zа-я0-9]/g,'');
export function canonicalVehicleBrand(brand:string|null|undefined):string {
  const k=key(brand);
  if(['mercedes','mercedesbenz','mercedesbenztrucks','мерседес','мерседесбенц'].includes(k)) return 'mercedes-benz';
  if(['рено','renaulttrucks'].includes(k))return 'renault';
  if(['скания'].includes(k))return 'scania';
  if(['ман'].includes(k))return 'man';
  if(['даф'].includes(k))return 'daf';
  if(['вольво'].includes(k))return 'volvo';
  if(k==='камаз')return 'kamaz';
  return k;
}
export function vehicleReferencePhoto(
  brand?:string|null, model?:string|null, year?:number|string|null
):VehiclePhoto|null {
  const b=canonicalVehicleBrand(brand);
  const m=key(model);
  if(!b||!m)return null;
  const match=records.find(x=>x.brand===b&&x.modelPattern.test(m));
  if(!match)return null;
  // Only an actually absent year may use the explicitly year-optional models.
  // Invalid supplied years are not equivalent to unknown model years.
  const missing=year==null||(typeof year==='string'&&year.trim()==='');
  if(missing){
    if(match.yearRequired)return null;
  }else{
    if(typeof year==='string'&&!/^\d{4}$/.test(year.trim()))return null;
    const y=Number(year);
    if(!Number.isInteger(y)||y<match.yearMin||y>match.yearMax)return null;
  }
  return {src:match.src,description:match.description,author:match.author,
    license:match.license,sourcePage:match.sourcePage,generation:match.generation};
}
/** An explicitly generic family may show a clearly labelled example of the
 * same documented generation. Never fall back for a specified variant. */
export function vehicleFamilyReferencePhoto(
  brand?:string|null,model?:string|null,year?:number|string|null
):VehiclePhoto|null {
  if(typeof year==='string'&&!/^\d{4}$/.test(year.trim()))return null;
  const y=(typeof year==='number'||typeof year==='string')?Number(year):NaN;
  if(canonicalVehicleBrand(brand)!=='scania'||key(model)!=='r'||!Number.isInteger(y)||y<2016||y>2025)
    return null;
  const example=vehicleReferencePhoto('Scania','R520',y);
  return example ? {...example,description:'Scania R нового поколения (пример семейства: R520, не точная модификация)'} : null;
}
export const vehiclePhotoCoverage=records.map(x=>({brand:x.brand,generation:x.generation,
  src:x.src,license:x.license,author:x.author,sourcePage:x.sourcePage,
  yearMin:x.yearMin,yearMax:x.yearMax}));
