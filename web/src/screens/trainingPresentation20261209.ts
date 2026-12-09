// Read-only education presentation; does not determine real access or mutate accounts.
export type LearningRole='owner'|'driver'|'master'|'tow'|'service'|'insurer'|'inspection'|'courier'|'moderator'|'admin';
export function resolveLearningRole(mode:string,roles:readonly string[]=[],ownerId?:string|null):LearningRole{
  switch(mode){
    case 'admin':case 'moderator':case 'insurer':case 'inspection':case 'courier':case 'service':return mode;
    case 'performer':return roles.includes('tow')&&!roles.includes('master')?'tow':'master';
    default:return ownerId||roles.includes('driver')?'driver':'owner';
  }
}
export function normalizeLearningQuery(value:string):string{
  return value.trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');
}
export function learningTopicMatches<T extends {category:string}>(items:readonly T[],category:string):T[]{
  return items.filter(x=>!category||x.category===category);
}
export function canFinishOverview(index:number,total:number,completed:boolean):boolean{
  return !completed&&total>0&&index>=total-1;
}
export function towingPracticeStage<T extends {explanation:string;why:string}>(stage:T,role:string,index:number):T{
  if(role!=='tow'||index!==0)return stage;
  return {...stage,explanation:'Проверьте массу и габариты грузовика, тип погрузки, возможности эвакуатора, точки подачи и назначения. Это учебная заявка, не настоящая перевозка.',why:'Принимайте перевозку только при подходящей технике и согласованных условиях.'};
}
