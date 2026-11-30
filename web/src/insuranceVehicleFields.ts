export const VEHICLE_FIELDS=[
  ['brand','Марка *'],['model','Модель *'],['year','Год выпуска *'],
  ['plate','Государственный номер *'],['vin','VIN / номер рамы *'],
  ['category','Категория ТС'],['bodyType','Тип кузова / назначение'],
  ['chassisNumber','Номер шасси'],['engineNumber','Номер двигателя'],
  ['enginePower','Мощность двигателя (л. с.)'],
  ['maximumMass','Разрешённая максимальная масса (кг)'],
  ['emptyMass','Масса без нагрузки (кг)'],
  ['registrationCertificate','Серия и номер СТС'],
  ['registrationRegion','Регион регистрации'],
  ['trailerPlate','Номер прицепа / полуприцепа'],
  ['usage','Использование транспорта'],
] as const;
export type VehicleKey=typeof VEHICLE_FIELDS[number][0];
export const emptyVehicle=()=>Object.fromEntries(VEHICLE_FIELDS.map(([name])=>[name,''])) as Record<VehicleKey,string>;
export function prefillInsuranceVehicle(vehicle:Record<string,unknown>|null|undefined){
  if(!vehicle)return emptyVehicle();
  return {...emptyVehicle(),
      brand:String(vehicle.brand??''),model:String(vehicle.model??''),
      year:String(vehicle.year??''),plate:String(vehicle.plate??''),
      vin:String(vehicle.vin??vehicle.vin_code??''),
      trailerPlate:String(vehicle.trailer_plate??'')};
}
