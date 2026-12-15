import type { TechDocument } from './techbase.ts';
const cards: ReadonlyArray<[string,string,[string,string,string],string,string,string]> = [
  [
    "variants",
    "A18 EAPU · как различить B1C, B1D и B1E",
    [
      "Actros 963 · карта комплектации",
      "B1C low / B1D mid / B1E high",
      "Сверка маркировки блока"
    ],
    "EAPU готовит и осушает сжатый воздух. A18 обозначает электронный блок управления, 6.16/6.17/6.18 — узел целиком в разных исполнениях.",
    "Это карта идентификации по комплектации; общего места для всех вариантов не установлено.",
    "В издании 09/2011: B1C low (6.16) Haldex; B1D mid (6.17) Haldex или Knorr; B1E high (6.18) Haldex. B1D сам по себе не определяет производителя."
  ],
  [
    "b1d-knorr-location",
    "B1D Knorr · место EAPU 6.17 на 963.4",
    [
      "963.4 · зона топливного бака",
      "Левый лонжерон изнутри",
      "6.17 · EAPU mid Knorr"
    ],
    "В отличие от A26, который относится к положению рамы, EAPU осушает и подготавливает воздух. A18 в документации обозначает электронную часть, а 6.17 — сборочный узел.",
    "На заводском примере 963.4 B1D mid Knorr: с внутренней стороны левого лонжерона, в районе топливного бака.",
    "Ориентир только для показанной машины. Место B1D Haldex, B1C и B1E здесь не подтверждено."
  ]
];
export const ACTROS_MP4_EAPU: readonly TechDocument[] = cards.map(([id,title,path,purpose,placement,signal])=>({
 id:'mercedes-actros-mp4-eapu-'+id,title:'Actros MP4 · '+title,kind:'truck',audience:'master',
 vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,componentMake:null,system:'Пневмосистема · подготовка воздуха',
 type:'diagnostics',language:'RU',source:'Документация производителя',access:'open',applicability:'model',reviewedOn:'2026-12-15',
 warning:'Actros MP4, модель 963, только описанные заводские исполнения EAPU B1C/B1D/B1E. Год выпуска не подтверждает комплектацию.',
 illustratedMaterial:{status:'approved',version:'r1',...(id==='b1d-knorr-location'?{placementSketch:'actros-9634-eapu-knorr' as const}:{}),caption:'Авторская карта идентификации TrakSOS. Не схема пневмолиний или инструкция проверки.',path,notes:{purpose,placement,signal,checks:'Сверьте код комплектации и маркировку. Не разъединяйте линии по этой карте.'}},
}));