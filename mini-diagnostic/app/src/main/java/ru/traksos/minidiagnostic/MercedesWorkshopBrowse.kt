package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

// Views over the original Mercedes reference objects; not an additional editable database.
// All families are manual source candidates, never inferred ECU fitment from a model name.
internal enum class MercedesWorkshopSection(val title:String, val systems:Set<TruckSystem>) {
    ENGINE("MCM · OM470/471/473 · датчики",setOf(TruckSystem.ENGINE)),
    PLD("PLD · OM904/906 · давление и обратный поток",setOf(TruckSystem.ENGINE)),
    ECAS("ECAS WABCO · контакты и датчики",setOf(TruckSystem.SUSPENSION)),
    ASAM("ASAM A7 · поколение 5 · контакты",setOf(TruckSystem.BODY,TruckSystem.VEHICLE_CONTROL)),
    PSM("PSM A22 · аппаратные версии",setOf(TruckSystem.BODY,TruckSystem.VEHICLE_CONTROL)),
    EBS("EBS · WABCO / Knorr · варианты схем",setOf(TruckSystem.BRAKES)),
    TCM("PowerShift 3 · WABCO / FESTO · варианты схем",setOf(TruckSystem.TRANSMISSION)),
    ACM("ACM / A58 · насос и дозатор AdBlue",setOf(TruckSystem.AFTERTREATMENT));
    companion object {
        fun options(maker:String?,system:TruckSystem) =
            if(maker!=null && maker!="Mercedes-Benz") emptyList()
            else entries.filter { system==TruckSystem.UNKNOWN || system in it.systems }
    }
}

internal object MercedesWorkshopBrowse {
    private const val ECAS_SENSOR_GROUP="ECAS · характеристики датчиков"
    private const val ACM_SCOPE="SI14.40-W-0030A (2017), только указанные исполнения BM963/964. Сверить VIN, опцию и номер самого узла, не упаковки."
    private const val DIAGRAM_CAUTION="Указатель схем, не распиновка. Подтвердить VIN, дату производства, опцию и поставщика. Не подавать внешнее питание."
    private const val PSM_SCOPE="PSM A22 · историческое описание GF54.21-W-5005H. Сверить точный номер блока и ПО."
    private const val ASAM_GROUP="A7 · BM963/964 · поколение 5"
    private const val PLD_SCOPE="OM904/906 · точное исполнение двигателя и конечный номер. Только низконапорная система PLD. Не применять к Common Rail."

    fun ecasPart(part:String):String? = MercedesEcasComponentReference.diagram(part)?.id

    fun cards(section:MercedesWorkshopSection,ecasPart:String=""):List<PilotWorkshopCard> = when(section) {
        MercedesWorkshopSection.ENGINE -> MercedesEngineComponentReference.entries.map { c ->
            PilotWorkshopCard(c.scope,c.scope,c.id+" · "+c.name,
                listOf("Расположение: "+c.location,"Устройство: "+c.technology,c.check,c.measurement),
                c.material.url+" · "+c.figure,c.id)
        }
        MercedesWorkshopSection.PLD -> emptyList() // exact-input selector below, not guessed by model
        MercedesWorkshopSection.ECAS -> {
            val r=MercedesEcasComponentReference
            val sensors=r.heightValues.mapIndexed { i,v ->
                PilotWorkshopCard(ECAS_SENSOR_GROUP,"WABCO ECAS, 002/06.07(en), только соответствующий датчик.",
                    "Датчик высоты · "+(i+1),listOf(v),r.PDF+"#page=24")
            }+r.pressureValues.mapIndexed { i,v ->
                PilotWorkshopCard(ECAS_SENSOR_GROUP,"WABCO ECAS, 002/06.07(en), сверить артикул датчика.",
                    "Датчик давления · "+(i+1),listOf(v),r.PDF+"#page=26")
            }
            val diagram=r.diagram(ecasPart)
            sensors+diagram?.let { d -> d.pins.map { pin ->
                val scope=d.title+"; "+d.parts.sorted().joinToString()+". Сверить полный артикул, разъём, сторону контактов и VIN."
                PilotWorkshopCard(d.id+" · "+d.title,scope,pin.connector+"/"+pin.pin+" · "+pin.purpose,
                    listOf("Назначение по рисунку производителя, не подтверждение установленной проводки.",
                        "X у 25/35-контактных вариантов — условное обозначение. Для CAN1 возможен иной корпус X1. Не считать непоказанные контакты свободными. Не подключать питание."),
                    d.source,pin.connector+"/"+pin.pin)
            }}.orEmpty()
        }
        MercedesWorkshopSection.ASAM -> MercedesAsamReference.pins.map { p ->
            PilotWorkshopCard(ASAM_GROUP,MercedesAsamReference.scope,p.connector+"/"+p.pin+" · "+p.purpose,
                listOf("Разъём: "+p.cavities+" контактов","Расположение A7: электронный отсек со стороны пассажира.",
                    MercedesAsamReference.caution,"Не считать неуказанные контакты свободными."),
                MercedesAsamReference.source,p.connector+"."+p.cavities+"/"+p.pin)
        }
        MercedesWorkshopSection.PSM -> MercedesPsmHardwareReference.entries.map { h ->
            PilotWorkshopCard("PSM · A22",PSM_SCOPE,h.part,
                listOf("ПО: "+h.software,"Версия диагностики: "+h.diagnosisVersion,
                    "Кузовная сеть: "+h.bodyCan,"Аппаратно сокращённая версия: "+if(h.reduced)"да" else "нет")+
                    MercedesPsmHardwareReference.guidance+MercedesPsmHardwareReference.measurements,
                MercedesPsmHardwareReference.materials.first().url+" · "+MercedesPsmHardwareReference.materials.last().url,h.software)
        }
        MercedesWorkshopSection.EBS -> MercedesEbsComponentReference.circuits.map { c ->
            PilotWorkshopCard("EBS · "+c.edition,c.scope,c.supplier.name+" · "+c.document,
                listOf(DIAGRAM_CAUTION,"Не путать CAN 3 рамы, CAN 6 тормозов, CAN 6c резервирования и CAN 11 прицепа."),
                c.material.url,c.document)
        }
        MercedesWorkshopSection.TCM -> MercedesPowershiftComponentReference.circuits.map { c ->
            PilotWorkshopCard("PowerShift 3 · поколение "+c.generation,c.scope,c.supplier.name+" · "+c.document,
                listOf("Только КПП 715.xxx, опция G5G.",DIAGRAM_CAUTION),c.material.url,c.document)
        }
        MercedesWorkshopSection.ACM -> {
            val r=MercedesAcmServiceReference
            val metering=(r.previousMetering+r.modifiedMetering).sorted().map { part ->
                val record=requireNotNull(r.expectedRecord(part))
                PilotWorkshopCard("AdBlue · дозаторы",ACM_SCOPE,part,
                    listOf("Историческая версия: "+record.version.name,"ПО: "+record.software,"Набор данных: "+record.data)+
                        r.partGuidance,"https://emdi.app/en/documents/si1440w0030a",record.software+" "+record.data)
            }
            val pumps=(r.previousPumps+r.modifiedPump).sorted().map { part ->
                PilotWorkshopCard("AdBlue · насосы",ACM_SCOPE,part,listOf(r.pressureGuidance)+r.partGuidance,
                    "https://emdi.app/en/documents/si1440w0030a")
            }
            metering+pumps
        }
    }

    fun pld(engine:String,endNumber:Int?):List<PilotWorkshopCard> {
        val n=engine.trim()
        if(!n.matches(Regex("90[46]\\.[0-9]{3}")) || endNumber==null || endNumber<=0)return emptyList()
        val p=MercedesPldFuelReference.pressure(n,endNumber)
        val f=MercedesPldFuelReference.returnFlow(n,endNumber)
        val group="PLD · "+n+" · № "+endNumber
        return listOfNotNull(
            p?.let { PilotWorkshopCard(group,PLD_SCOPE,"Давление за топливным фильтром",
                listOf("600–650 об/мин: "+it.idleBar+" бар","2500 об/мин: "+it.governedMin+"–"+it.governedMax+" бар",
                    "Точка и условия измерения строго по WIS; только специалистом."),it.source) },
            f?.let { PilotWorkshopCard(group,PLD_SCOPE,"Обратный поток через перепускной клапан",
                listOf("600–650 об/мин: "+it.idleMin+"–"+it.idleMax+" л/мин",
                    "2500 об/мин: "+it.governedMin+"–"+it.governedMax+" л/мин","Точка и условия измерения строго по WIS."),it.source) }
        )
    }
}

@Composable
internal fun MercedesWorkshopBrowseContent(maker:String?,system:TruckSystem) {
    val options=MercedesWorkshopSection.options(maker,system)
    if(options.isEmpty())return
    var expanded by remember(maker,system){mutableStateOf(false)}
    var section by remember(maker,system){mutableStateOf<MercedesWorkshopSection?>(null)}
    OutlinedButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()){
        Text(if(expanded)"Скрыть справочник Mercedes" else "Mercedes · датчики, контакты, блоки и измерения")
    }
    if(!expanded)return
    Text("Выберите семейство вручную. Даже совпадающий автомобиль не подтверждает установленный блок.",style=MaterialTheme.typography.bodySmall)
    options.forEach { s ->
        TextButton(onClick={section=s},modifier=Modifier.fillMaxWidth()){Text(s.title)}
    }
    val chosen=section?:return
    var part by remember(chosen){mutableStateOf("")}
    var engine by remember(chosen){mutableStateOf("")}
    var number by remember(chosen){mutableStateOf("")}
    if(chosen==MercedesWorkshopSection.ECAS){
        Text("Для контактов нужен полный артикул WABCO. Без артикула доступны только справочные характеристики датчиков.")
        OutlinedTextField(part,{part=it.take(20)},label={Text("Артикул ЭБУ ECAS")},singleLine=true,modifier=Modifier.fillMaxWidth())
        if(part.isNotBlank()&&MercedesWorkshopBrowse.ecasPart(part)==null)Text("Точное соответствие рисунку не найдено.")
    }
    if(chosen==MercedesWorkshopSection.PLD){
        OutlinedTextField(engine,{engine=it.take(7)},label={Text("Полный тип двигателя, например 904.904")},singleLine=true,modifier=Modifier.fillMaxWidth())
        OutlinedTextField(number,{number=it.filter(Char::isDigit).take(9)},label={Text("Конечный номер двигателя")},singleLine=true,modifier=Modifier.fillMaxWidth())
    }
    val cards=remember(chosen,part,engine,number){
        if(chosen==MercedesWorkshopSection.PLD) MercedesWorkshopBrowse.pld(engine,number.toIntOrNull())
        else MercedesWorkshopBrowse.cards(chosen,part)
    }
    if(cards.isEmpty()){
        Text("Точное исполнение не подтверждено; значения не отображаются.")
        return
    }
    var group by remember(chosen,part,engine,number){mutableStateOf<String?>(null)}
    var confirmed by remember(chosen,group,part,engine,number){mutableStateOf(false)}
    var query by remember(chosen,group,part,engine,number){mutableStateOf("")}
    var page by remember(chosen,group,part,engine,number){mutableIntStateOf(0)}
    cards.groupBy{it.group}.forEach{(key,rows)->
        TextButton(onClick={group=key},modifier=Modifier.fillMaxWidth()){Text(key+" ("+rows.size+")")}
    }
    val selected=group?:return
    Row{
        Checkbox(checked=confirmed,onCheckedChange={confirmed=it;page=0})
        Text("Сверены VIN, маркировка и редакция источника")
    }
    if(!confirmed)return
    OutlinedTextField(query,{query=it.take(100);page=0},label={Text("Датчик, контакт, артикул или назначение")},singleLine=true,modifier=Modifier.fillMaxWidth())
    val matches=remember(cards,selected,query){MiniPilotWorkshopResearch.matching(cards,selected,query)}
    Text("Найдено: "+matches.size)
    MiniPilotWorkshopResearch.page(matches,page).forEach { card ->
        Text(card.title,style=MaterialTheme.typography.titleSmall)
        Text(card.scope,style=MaterialTheme.typography.bodySmall)
        card.details.forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
        Text("Источник: "+card.source,style=MaterialTheme.typography.bodySmall)
        HorizontalDivider()
    }
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
        TextButton(onClick={page--},enabled=page>0){Text("Назад")}
        TextButton(onClick={page++},enabled=(page+1)*MiniPilotWorkshopResearch.PAGE_SIZE<matches.size){Text("Далее")}
    }
}
