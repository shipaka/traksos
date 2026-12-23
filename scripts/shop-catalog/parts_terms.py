"""Conservative bilingual search aliases. Never used as vehicle fitment evidence."""
from functools import lru_cache
import re

# Full names only. Do not assign a generic bracket or valve to a specific system.
GROUPS = {
 'fasteners': 'болт|bolt;винт|screw;гайка|nut;шайба|washer;шпилька|stud;стопорное кольцо|circlip|retaining ring;хомут|hose clamp;заклепка|rivet;шплинт|cotter pin;пружинная шайба|spring washer;контргайка|lock nut;упорная шайба|thrust washer;болт с шестигранной головкой|hexagon bolt;стопорная шайба|lock washer',
 'bearings': 'подшипник|bearing;конический роликоподшипник|tapered roller bearing;игольчатый подшипник|needle bearing;шариковый подшипник|ball bearing;роликовый подшипник|roller bearing;упорный подшипник|thrust bearing;подшипник скольжения|plain bearing;втулка|bushing|bush;резинометаллическая втулка|rubber-metal bush;шарнир|joint',
 'suspension': 'втулка стабилизатора|bushing, stabilizer|stabilizer bushing;сайлентблок стабилизатора|anti-roll bar rubber-metal bush;ремкомплект стабилизатора|repair kit, stabilizer;реактивная тяга|reaction rod|torque rod;амортизатор|shock absorber;листовая рессора|leaf spring;стойка стабилизатора|stabilizer link',
 'seals': 'комплект прокладок|gasket set;уплотнение|seal;сальник|oil seal;уплотнительное кольцо|o-ring;прокладка|gasket;комплект уплотнений|seal kit;манжета|sealing sleeve',
 'transmission': 'выжимной подшипник|release bearing;диск сцепления|clutch disc;комплект сцепления|clutch kit;рукоятка переключения передач|gear shift knob;вилка сцепления|clutch fork;корзина сцепления|clutch pressure plate;шланг ретардера|retarder hose',
 'cooling': 'маслоохладитель|oil cooler|масляный радиатор;расширительный бачок|water expansion tank|expansion tank;водяной насос|water pump;термостат|thermostat;радиатор охлаждения|water radiator;патрубок радиатора|radiator hose;вискомуфта вентилятора|fan clutch',
 'engine': 'маслозаливная трубка|oil filler pipe;масляный насос|oil pump;шатун|connecting rod;масляная форсунка|oil nozzle;впускной клапан|valve (intake)|inlet valve;выпускной клапан|valve (exhaust)|exhaust valve;турбина|турбонагнетатель|turbocharger;патрубок наддува|charge air hose;натяжитель ремня|belt tightener;поршень|piston;распредвал|camshaft;гильза цилиндра|cylinder liner;маховик|flywheel',
 'cabin': 'корпус подножки|step housing;замок кабины|cab lock;козырек солнцезащитный|sun visor;крыло|fender|mudguard;подножка|step;дефлектор кабины|air deflector, driver cab;зеркало|mirror;дверная ручка|door handle;стеклоподъемник|window regulator;щетка стеклоочистителя|wiper blade;бампер|bumper',
 'climate': 'конденсер|ac condenser|конденсатор кондиционера;радиатор отопителя|heater core;вентилятор отопителя|heater fan;шланг отопителя|heating hose|hose, heat exchange heating;компрессор кондиционера|ac compressor|air conditioning compressor;испаритель кондиционера|ac evaporator',
 'air': 'ресивер|air tank;ускорительный клапан|relay valve;ремкомплект ускорительного клапана;осушитель воздуха|air dryer;регулятор давления воздуха|air pressure regulator',
 'brakes': 'кольцо abs|abs ring;регулятор тормозных сил|load sensitive valve;тормозной диск|brake disc;тормозной барабан|brake drum;тормозные колодки|brake pad set;тормозная камера|brake chamber;тормозной суппорт|brake caliper',
 'steer': 'поперечная рулевая тяга|track rod;ремкомплект шкворня|repair kit, kingpin;рулевой насос|power steering pump',
 'fuel': 'перепускной клапан топлива;топливный насос|fuel pump;топливный бак|fuel tank;форсунка топливная|fuel injector',
 'filtration': 'масляный фильтр|oil filter;воздушный фильтр|air filter;топливный фильтр|fuel filter;салонный фильтр|cabin filter',
 'light': 'лампа|bulb;фара|headlight|headlamp;задний фонарь|tail light;указатель поворота|turn signal;световой прибор|lighting unit',
 'electric': 'реле|relay;выключатель|switch;стартер|starter motor;генератор|alternator',
 'cable': 'жгут проводов|cable harness|wiring harness',
 'trailer_body': 'опорная стойка прицепа|landing gear leg',
}
lookup={}
for category,groups in GROUPS.items():
 for group in groups.split(';'):
  names=group.split('|')
  for name in names:
   assert name not in lookup
   lookup[name]=(category,names[0])

@lru_cache(None)
def classify(title):
 name=' '.join(title.lower().replace('ё','е').split())
 name=re.sub(r', (?:left|right|rear|front|upper|lower)(?:, (?:left|right|rear|front|upper|lower))*$', '', name)
 return lookup.get(name,('other',''))
