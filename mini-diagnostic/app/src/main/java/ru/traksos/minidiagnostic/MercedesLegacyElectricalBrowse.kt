package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier

// Scoped read-only views. A selected table is not inferred ECU fitment.
internal enum class MercedesLegacyElectricalSection(val title:String,val systems:Set<TruckSystem>){
    MR("MR-PLD D2.1 · контакты",setOf(TruckSystem.ENGINE)),
    MR_MEASURE("MR-PLD D2.1 · измерения",setOf(TruckSystem.ENGINE)),
    FR("Atego FR · Global Training",setOf(TruckSystem.VEHICLE_CONTROL,TruckSystem.ENGINE)),
    CPC("Ранний CPC / FR · отличия",setOf(TruckSystem.VEHICLE_CONTROL)),
    AXOR("New Axor RUN · зарядка",setOf(TruckSystem.ENGINE,TruckSystem.INSTRUMENTS,TruckSystem.VEHICLE_CONTROL)),
    BM958("BM958 · отдельные схемы FR/CPC",setOf(TruckSystem.VEHICLE_CONTROL)),
    FM("Actros 930–934 · FM A64",setOf(TruckSystem.BODY,TruckSystem.VEHICLE_CONTROL,TruckSystem.SUSPENSION,TruckSystem.BRAKES)),
    HM("Actros 930–934 · HM A65",setOf(TruckSystem.BODY,TruckSystem.VEHICLE_CONTROL,TruckSystem.SUSPENSION,TruckSystem.BRAKES)),
    BTS("Actros 930–934 · BTS (если установлен)",setOf(TruckSystem.BODY,TruckSystem.VEHICLE_CONTROL)),
    START("Actros OM542 · стартер и питание",setOf(TruckSystem.ENGINE,TruckSystem.VEHICLE_CONTROL));
    companion object{
        fun options(maker:String?,system:TruckSystem)=
            if(maker!=null&&maker!="Mercedes-Benz")emptyList()
            else entries.filter{system==TruckSystem.UNKNOWN||system in it.systems}
    }
}
internal object MercedesLegacyElectricalBrowse{
    private const val FR_SCOPE="Atego Global Training FR, 18/18/15/18; только подтверждённая редакция"
    private const val MR_SCOPE="MR-PLD D2.1 · руководство DaimlerChrysler, аппаратная маркировка и версия обязательны"
    private const val TRAINING="https://pdfcoffee.com/manual-kaufmann-electronica-mr-fr-4-pdf-free.html"
    private const val AXOR="https://id.scribd.com/document/617245727/04-01-3-Electrical-Vehicle-MB-New-AXOR-Overview"
    fun cards(section:MercedesLegacyElectricalSection,confirmed:Boolean,voltage:String="",part:String=""):List<PilotWorkshopCard>{
        if(!confirmed)return emptyList()
        return when(section){
            MercedesLegacyElectricalSection.MR->MercedesMrD21Reference.forRevision("D2.1").map{r->
                PilotWorkshopCard(r.socket,MR_SCOPE,r.socket+"/"+r.pin+" · "+r.function,
                    listOf("Назначение по руководству D2.1, не изображение разъёма.",MercedesMrD21Reference.conflict),
                    MercedesMrD21Reference.material(r.page).url)
            }
            MercedesLegacyElectricalSection.MR_MEASURE->MercedesMrD21Reference.measurements.filter{r->
                when(r.id){"supply12"->voltage=="12";"supply24"->voltage=="24";"timing"->part.replace(" ","")=="0001538220";else->true}
            }.map{r->
                PilotWorkshopCard("D2.1 · параметры",MR_SCOPE,r.condition,
                    listOf(r.value,"Условие и тип элемента должны совпасть. Внутренние подтяжки ЭБУ не являются сопротивлением датчика. Не подавать внешний ток или напряжение. Проверять только по штатной процедуре.",MercedesMrD21Reference.conflict),
                    MercedesMrD21Reference.material(r.page).url,r.id)
            }
            MercedesLegacyElectricalSection.FR->{
                val pins=MercedesFrTrainingReference.select("ATEGO_GLOBAL_TRAINING_FR",listOf(18,18,15,18)).map{r->
                    PilotWorkshopCard(r.socket,FR_SCOPE,r.socket+"/"+r.pin+" · "+if(r.disputed)"Спорное назначение" else r.purpose,
                        listOf(if(r.disputed)"Расхождение таблиц: не использовать для измерения до сверки WIS." else "Назначение по учебному тексту.",MercedesFrTrainingReference.conflict),
                        TRAINING)
                }
                pins+MercedesFrTrainingReference.signals.map{r->PilotWorkshopCard("FR · сигналы",FR_SCOPE,r.name,
                    listOf(r.value,"Учебный пример, не универсальная норма; стр. "+r.page,MercedesFrTrainingReference.conflict),TRAINING)}
            }
            MercedesLegacyElectricalSection.CPC->MercedesEarlyCpcReference.editions.map{r->
                PilotWorkshopCard("FR/CPC · аппаратные версии","Global Training 08/05; не универсальная граница выпуска",
                    r.id,listOf(r.description,MercedesEarlyCpcReference.changeNote),TRAINING)
            }
            MercedesLegacyElectricalSection.AXOR->MercedesEarlyCpcReference.charging.map{r->
                PilotWorkshopCard("New Axor RUN · "+r.ecu,"Только учебное исполнение New Axor RUN",r.ecu+" "+r.code+" · "+r.meaning,
                    listOf(r.check,MercedesEarlyCpcReference.chargingNote),AXOR)
            }
            MercedesLegacyElectricalSection.BM958->MercedesEarlyCpcReference.diagrams.flatMap{r->r.documents.map{doc->
                PilotWorkshopCard(r.scope,r.scope,"WIS · "+doc,listOf("Отдельная редакция BM958, не применимость к Axor BM940–944. Сверить номер шасси, опции и оригинальный лист. Не распиновка."),
                    "https://emdi.app/en/documents/"+doc)
            }}
            MercedesLegacyElectricalSection.FM,MercedesLegacyElectricalSection.HM->{
                val r=MercedesFrameModuleReference
                val m=if(section==MercedesLegacyElectricalSection.FM)MercedesFrameModuleReference.Module.FM else MercedesFrameModuleReference.Module.HM
                val src=r.materials[if(m==MercedesFrameModuleReference.Module.FM)0 else 1].url
                r.contacts.filter{it.module==m}.map{c->PilotWorkshopCard(m.ecu+" X"+c.connector,r.scope,c.id+" · "+c.function,
                    listOfNotNull(if(c.vacant)"Свободная позиция источника, не назначать функцию." else "Вторичное назначение, не подтверждённый маршрут.",
                        r.connectorNote(m,c.connector),r.safety),src)}+
                    r.cards.filter{it.module==m}.map{c->PilotWorkshopCard(m.ecu+" · неисправности",r.scope,c.title,
                        listOf("Позиции по таблице: "+c.contacts.joinToString{it.id},c.checks,r.safety),src)}
            }
            MercedesLegacyElectricalSection.BTS->{
                val r=MercedesStartPowerReference
                r.contacts.map{c->PilotWorkshopCard(c.connector,r.scope,c.connector+"/"+c.pin+" · "+
                    when(c.status){MercedesStartPowerReference.Status.CONFLICT->"Расхождение источника";else->c.role},
                    listOf(if(c.status==MercedesStartPowerReference.Status.CONFLICT)"Не назначать конечную роль без оригинальной схемы." else c.role,r.safety),r.materials[0].url)}
            }
            MercedesLegacyElectricalSection.START->{
                val r=MercedesStartPowerReference
                val src=r.materials.slice(2..3).joinToString(" · "){it.url}
                r.elements.map{c->PilotWorkshopCard("OM542 · указатель элементов",r.scope,c.id+" · "+c.role,
                    listOfNotNull("Листы индекса: "+c.sheets.joinToString(),c.note,r.safety),src)}+
                    r.cards.map{c->PilotWorkshopCard("Пуск и питание · неисправности",r.scope,c.title,
                        listOf("Элементы: "+c.refs.joinToString())+c.checks+r.safety,r.materials.joinToString(" · "){it.url})}
            }
        }
    }
}

@Composable
internal fun MercedesLegacyElectricalBrowseContent(maker:String?,system:TruckSystem){
    val sections=MercedesLegacyElectricalSection.options(maker,system)
    if(sections.isEmpty())return
    var expanded by remember(maker,system){mutableStateOf(false)}
    OutlinedButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()){
        Text(if(expanded)"Скрыть электрику и измерения" else "Mercedes · MR D2.1 / FR / FM / HM · электрика")
    }
    if(!expanded)return
    var section by remember(maker,system){mutableStateOf<MercedesLegacyElectricalSection?>(null)}
    sections.forEach{s->TextButton(onClick={section=s},modifier=Modifier.fillMaxWidth()){Text(s.title)}}
    val chosen=section?:return
    var confirmed by remember(chosen){mutableStateOf(false)}
    var voltage by remember(chosen){mutableStateOf("")}
    var part by remember(chosen){mutableStateOf("")}
    Text("Выбрана конкретная таблица: "+chosen.title+". Нужны совпадение маркировки, исполнения, VIN и заводского документа.",style=MaterialTheme.typography.bodySmall)
    Row{Checkbox(checked=confirmed,onCheckedChange={confirmed=it});Text("Исполнение и редакция подтверждены")}
    if(!confirmed)return
    if(chosen==MercedesLegacyElectricalSection.MR_MEASURE){
        Row{listOf("12","24").forEach{v->TextButton(onClick={voltage=v},enabled=voltage!=v){Text(v+" В")}}}
        OutlinedTextField(part,{part=it.take(14)},label={Text("Номер индуктивного датчика для нормы")},singleLine=true,modifier=Modifier.fillMaxWidth())
    }
    val cards=remember(chosen,confirmed,voltage,part){MercedesLegacyElectricalBrowse.cards(chosen,confirmed,voltage,part)}
    var group by remember(chosen,confirmed,voltage,part){mutableStateOf<String?>(null)}
    cards.groupBy{it.group}.forEach{(key,rows)->TextButton(onClick={group=key},modifier=Modifier.fillMaxWidth()){Text(key+" ("+rows.size+")")}}
    val selected=group?:return
    var query by remember(chosen,confirmed,voltage,part,selected){mutableStateOf("")}
    var page by remember(chosen,confirmed,voltage,part,selected){mutableIntStateOf(0)}
    OutlinedTextField(query,{query=it.take(100);page=0},label={Text("Контакт, компонент или симптом")},singleLine=true,modifier=Modifier.fillMaxWidth())
    val matches=remember(cards,selected,query){MiniPilotWorkshopResearch.matching(cards,selected,query)}
    Text("Записей: "+matches.size)
    MiniPilotWorkshopResearch.page(matches,page).forEach{c->
        Text(c.title,style=MaterialTheme.typography.titleSmall)
        Text(c.scope,style=MaterialTheme.typography.bodySmall)
        c.details.forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
        Text("Источник: "+c.source,style=MaterialTheme.typography.bodySmall)
        HorizontalDivider()
    }
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
        TextButton(onClick={page--},enabled=page>0){Text("Назад")}
        TextButton(onClick={page++},enabled=(page+1)*MiniPilotWorkshopResearch.PAGE_SIZE<matches.size){Text("Далее")}
    }
}
