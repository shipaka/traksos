import type { TechDocument } from './techbase.ts';

const applicability = 'Только Actros MP4, модель 963, с описанной системой EBS: Z1H Wabco или Z1G Knorr. Один год выпуска не подтверждает исполнение. При неисправности тормозов не выезжайте до их проверки специалистом.';
const cards: ReadonlyArray<{key: string; title: string; path: [string, string, string]; notes: {purpose: string; placement: string; signal: string; checks: string}}> = [
  {
    "key": "front-wheel-speed",
    "title": "B13/B14 · датчики скорости передних колёс",
    "path": [
      "Передняя ось",
      "Поворотные кулаки",
      "Слева B13 · справа B14"
    ],
    "notes": {
      "purpose": "Датчики определяют скорость вращения передних колёс для системы EBS.",
      "placement": "B13 расположен на левом, B14 — на правом поворотном кулаке передней оси. В книге показан пример с дисковым тормозом.",
      "signal": "Обозначения указывают сторону по ходу движения. Это карта ориентиров, не вид разъёма и не маршрут проводки.",
      "checks": "Сверьте модель 963, производителя системы EBS, сторону и тип оси. Ошибка по колесу сама по себе не подтверждает неисправность датчика."
    }
  },
  {
    "key": "rear-wheel-speed",
    "title": "B15/B16 · датчики скорости задних колёс",
    "path": [
      "Задняя ось",
      "Корпус моста у колёс",
      "Слева B15 · справа B16"
    ],
    "notes": {
      "purpose": "Датчики определяют скорость вращения задних колёс для системы EBS.",
      "placement": "B15 расположен слева, B16 — справа на корпусе задней оси. В книге показан пример с дисковым тормозом.",
      "signal": "Это обозначения датчиков описанной задней оси, не схема для дополнительных осей и не распиновка разъёма.",
      "checks": "Сверьте обозначение оси и сторону до подбора материала. Не переносите схему передней оси или другого шасси."
    }
  },
  {
    "key": "front-axle-modulator",
    "title": "A20/A20a · модулятор передней оси",
    "path": [
      "Рама · район топливного бака",
      "Центр поперечины · кронштейн",
      "A20 Wabco / A20a Knorr"
    ],
    "notes": {
      "purpose": "Модулятор передней оси управляет её тормозным давлением в составе EBS.",
      "placement": "В показанных конфигурациях 963.0 Wabco и 963.4 Knorr узел установлен по центру на кронштейне поперечины рамы в районе топливного бака.",
      "signal": "A20 и A20a — обозначения узлов из двух заводских примеров, а не указание на взаимозаменяемость.",
      "checks": "Перед идентификацией сверьте табличку шасси и производителя EBS. Не открывайте пневмолинии по этой карточке."
    }
  },
  {
    "key": "rear-axle-modulator",
    "title": "A21/A21a · модулятор задней оси",
    "path": [
      "Рама · трубчатая поперечина",
      "Центральный кронштейн",
      "A21 Wabco / A21a Knorr"
    ],
    "notes": {
      "purpose": "Модулятор задней оси управляет её тормозным давлением в составе EBS.",
      "placement": "Завод показывает A21 Wabco на 963.0 в зоне над ведущей осью и A21a Knorr на 963.4 под седельно-сцепным устройством. Оба расположены по центру, на кронштейне трубчатой поперечины.",
      "signal": "Указаны только два показанных исполнения. Суффикс шасси или марка модуля не гарантируют то же положение на другом автомобиле.",
      "checks": "Сверьте конфигурацию рамы и маркировку. Карта не указывает, как отсоединять линии или проверять давление."
    }
  }
];

export const ACTROS_MP4_EBS_LOCATION: readonly TechDocument[] = cards.map(({key, title, path, notes}) => ({
  id: 'mercedes-actros-mp4-ebs-' + key,
  title: 'Actros MP4 · ' + title,
  kind: 'truck', audience: 'master', vehicleMake: 'Mercedes-Benz', models: ['Actros MP4'], modelYearFrom: 2011,
  componentMake: null, system: 'Тормозная система · ABS/EBS', type: 'diagnostics', language: 'RU',
  source: 'Документация производителя', access: 'open', applicability: 'model', reviewedOn: '2026-12-15',
  warning: applicability,
  illustratedMaterial: {status: 'approved', version: 'r1', ...(key==='front-wheel-speed'?{placementSketch:'actros-963-ebs-front' as const}:key==='rear-wheel-speed'?{placementSketch:'actros-963-ebs-rear' as const}:key==='front-axle-modulator'?{placementSketch:'actros-963-ebs-front-modulator' as const}:key==='rear-axle-modulator'?{placementSketch:'actros-963-ebs-rear-modulator' as const}:{}), caption: 'Авторская карта расположения TrakSOS. Не схема проводки или пневматики, не инструкция ремонта.', path, notes},
}));
