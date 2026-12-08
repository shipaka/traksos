package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import java.time.LocalDate

// Reuse source-specific legends. Grid coordinates are never physical ECU pin assignments.
internal object MercedesPldWiringBrowse {
    fun available(maker:String?,system:TruckSystem)=
        (maker==null||maker=="Mercedes-Benz")&&system in setOf(TruckSystem.UNKNOWN,TruckSystem.ENGINE,TruckSystem.VEHICLE_CONTROL)

    fun atego(series:String,engine:String,date:String,system:MercedesAtegoMrFrWiringReference.System):List<PilotWorkshopCard> {
        val built=runCatching{LocalDate.parse(date.trim())}.getOrNull()?:return emptyList()
        return MercedesAtegoMrFrWiringReference.candidates(series.trim().toIntOrNull(),engine.trim().toIntOrNull(),built,system)
            .flatMap { e ->
                val scope="Atego BM"+series+" · OM"+engine+" · "+system.name+" · лист "+e.sheet+
                    " · "+(e.from?.toString()?:"начало редакции не указано")+" — "+(e.until?.toString()?:"конец редакции не указан")
                e.coordinates.map { (id,point) ->
                    PilotWorkshopCard(e.id+" · лист "+e.sheet,scope,id+" · "+point,
                        listOf("Координата элемента на листе WIS: "+point,
                            "Это не номер контакта, не номер провода и не подтверждённое физическое расположение.",
                            "Подтвердить редакцию по VIN и оригинальной схеме."),
                        e.material.url,id)
                }
            }
    }

    fun heavy(series:String,engine:String,body:String,code:String):List<PilotWorkshopCard> {
        val e=MercedesHeavyPldReference.select(series.trim().toIntOrNull(),engine.trim().toIntOrNull(),
            body.trim().takeIf{it.isNotBlank()},setOf(code))?:return emptyList()
        val group=e.scope
        val components=e.components.map { c ->
            PilotWorkshopCard(group,e.scope,c.id+" · "+c.name,
                listOf("Координата на листе: "+c.coordinate,
                    "Это координата легенды WIS, не физический контакт. Не выводить распиновку по координате."),
                e.materials.first().url,c.coordinate)
        }
        // BlueTec sources are links to separate diagrams, not inferred pin or coordinate records.
        val links=e.sheets.map { id ->
            PilotWorkshopCard(group,e.scope,"Схема WIS · "+id,
                listOf("Ссылка на редакцию схемы. Изображение и физические контакты не подтверждены.",
                    "Сверить VIN, двигатель, комплектацию и экологический код."),
                e.materials.first{it.url.endsWith("/"+id)}.url)
        }
        return components+links
    }
}

@Composable
internal fun MercedesPldWiringBrowseContent(maker:String?,system:TruckSystem){
    if(!MercedesPldWiringBrowse.available(maker,system))return
    var expanded by remember(maker,system){mutableStateOf(false)}
    var mode by remember(maker,system){mutableIntStateOf(0)}
    OutlinedButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()){
        Text(if(expanded)"Скрыть схемы MR/FR" else "Mercedes · MR/FR · схемы по BM и двигателю")
    }
    if(!expanded)return
    Text("Выбор по заводским данным, не по названию модели. Координаты легенды не являются распиновкой.",style=MaterialTheme.typography.bodySmall)
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
        TextButton(onClick={mode=0},enabled=mode!=0){Text("Atego OM904/906")}
        TextButton(onClick={mode=1},enabled=mode!=1){Text("Actros / Axor PLD")}
    }
    var series by remember(mode){mutableStateOf("")}
    var engine by remember(mode){mutableStateOf("")}
    var body by remember(mode){mutableStateOf("")}
    var date by remember(mode){mutableStateOf("")}
    var eco by remember(mode){mutableStateOf("")}
    var mrfr by remember(mode,system){mutableStateOf(
        if(system==TruckSystem.VEHICLE_CONTROL)MercedesAtegoMrFrWiringReference.System.FR else MercedesAtegoMrFrWiringReference.System.MR)}
    OutlinedTextField(series,{series=it.filter(Char::isDigit).take(3)},label={Text("BM, первые 3 цифры")},singleLine=true,modifier=Modifier.fillMaxWidth())
    OutlinedTextField(engine,{engine=it.filter(Char::isDigit).take(3)},label={Text("Семейство двигателя, 3 цифры")},singleLine=true,modifier=Modifier.fillMaxWidth())
    if(mode==0){
        OutlinedTextField(date,{date=it.take(10)},label={Text("Дата выпуска ГГГГ-ММ-ДД")},singleLine=true,modifier=Modifier.fillMaxWidth())
        Row{
            MercedesAtegoMrFrWiringReference.System.entries.forEach{ s->
                TextButton(onClick={mrfr=s},enabled=mrfr!=s){Text(s.name)}
            }
        }
    }else{
        OutlinedTextField(body,{body=it.take(7)},label={Text("Код BODY (для Axor обязателен)")},singleLine=true,modifier=Modifier.fillMaxWidth())
        Row{
            listOf("MS3","MS4","MS5").forEach{ code->
                TextButton(onClick={eco=code},enabled=eco!=code){Text(code)}
            }
        }
    }
    val cards=remember(mode,series,engine,body,date,eco,mrfr){
        if(mode==0)MercedesPldWiringBrowse.atego(series,engine,date,mrfr)
        else MercedesPldWiringBrowse.heavy(series,engine,body,eco)
    }
    if(cards.isEmpty()){
        Text("Нет точного соответствия исходной легенде. Не использовать схему другого исполнения.")
        return
    }
    var group by remember(mode,series,engine,body,date,eco,mrfr){mutableStateOf<String?>(null)}
    cards.groupBy{it.group}.forEach{(key,rows)->
        TextButton(onClick={group=key},modifier=Modifier.fillMaxWidth()){Text(key+" ("+rows.size+")")}
    }
    val selected=group?:return
    var confirmed by remember(mode,series,engine,body,date,eco,mrfr,selected){mutableStateOf(false)}
    var query by remember(mode,series,engine,body,date,eco,mrfr,selected){mutableStateOf("")}
    var page by remember(mode,series,engine,body,date,eco,mrfr,selected){mutableIntStateOf(0)}
    Text(cards.first{it.group==selected}.scope,style=MaterialTheme.typography.bodySmall)
    Row{
        Checkbox(checked=confirmed,onCheckedChange={confirmed=it;page=0})
        Text("Сверены VIN, двигатель и редакция схемы")
    }
    if(!confirmed)return
    OutlinedTextField(query,{query=it.take(100);page=0},label={Text("Компонент, обозначение или координата")},singleLine=true,modifier=Modifier.fillMaxWidth())
    val matches=remember(cards,selected,query){MiniPilotWorkshopResearch.matching(cards,selected,query)}
    Text("Записей: "+matches.size)
    MiniPilotWorkshopResearch.page(matches,page).forEach{ c->
        Text(c.title,style=MaterialTheme.typography.titleSmall)
        c.details.forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
        Text("Источник: "+c.source,style=MaterialTheme.typography.bodySmall)
        HorizontalDivider()
    }
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
        TextButton(onClick={page--},enabled=page>0){Text("Назад")}
        TextButton(onClick={page++},enabled=(page+1)*MiniPilotWorkshopResearch.PAGE_SIZE<matches.size){Text("Далее")}
    }
}
