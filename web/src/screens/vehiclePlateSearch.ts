// A complete Russian vehicle plate only. Never translate ordinary text fields.
const plateLetters:Record<string,string>={A:'А',B:'В',E:'Е',K:'К',M:'М',H:'Н',O:'О',P:'Р',C:'С',T:'Т',Y:'У',X:'Х'};
export function vehiclePlateSearchKey(value:unknown){
  const compact=String(value??'').replace(/\s+/g,'').toUpperCase().replace(/[ABEKMHOPCTYX]/g,c=>plateLetters[c]);
  return /^[АВЕКМНОРСТУХ]\d{3}[АВЕКМНОРСТУХ]{2}\d{2,3}$/.test(compact)?compact:null;
}
