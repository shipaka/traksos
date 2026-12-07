package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

// Keep exact legacy table identity, including separate non-stored GS II messages.
internal object MercedesLegacyWorkshopBrowse {
    private val familiesBySystem = mapOf(
        TruckSystem.ENGINE to listOf(BulletinFamily.MB_LEGACY_MR,BulletinFamily.MB_PLD_SKN_1996,BulletinFamily.MB_LEGACY_FLA),
        TruckSystem.VEHICLE_CONTROL to listOf(BulletinFamily.MB_LEGACY_FR),
        TruckSystem.TRANSMISSION to listOf(BulletinFamily.MB_LEGACY_GS,BulletinFamily.MB_GSII_TEACH_930_934),
        TruckSystem.BRAKES to listOf(BulletinFamily.MB_LEGACY_BS,BulletinFamily.MB_BS_ATEGO2_REFERENCE,BulletinFamily.MB_LEGACY_ABS),
        TruckSystem.SUSPENSION to listOf(BulletinFamily.MB_LEGACY_NR),
        TruckSystem.INSTRUMENTS to listOf(BulletinFamily.MB_LEGACY_INS,BulletinFamily.MB_LEGACY_FTCO,BulletinFamily.MB_LEGACY_WS),
        TruckSystem.BODY to listOf(BulletinFamily.MB_LEGACY_PSM,BulletinFamily.MB_LEGACY_HZR,BulletinFamily.MB_LEGACY_ZHE)
    )
    private val allFamilies=familiesBySystem.values.flatten().distinct()
    fun families(maker:String?,system:TruckSystem):List<BulletinFamily> =
        if(maker!=null && maker!="Mercedes-Benz")emptyList()
        else if(system==TruckSystem.UNKNOWN)allFamilies
        else familiesBySystem[system].orEmpty()

    fun gmAvailable(maker:String?,system:TruckSystem):Boolean =
        (maker==null || maker=="Mercedes-Benz") && system in setOf(TruckSystem.UNKNOWN,TruckSystem.BODY,
            TruckSystem.VEHICLE_CONTROL,TruckSystem.BRAKES)

    fun rows(family:BulletinFamily,query:String):List<TruckBulletinCode> {
        if(family !in allFamilies)return emptyList()
        val q=query.trim()
        if(q.length>100||q.any{it.isISOControl()})return emptyList()
        return TruckBulletinCatalog.entries.filter { it.family==family &&
            (q.isEmpty() || it.code.contains(q,true) || it.description.contains(q,true)) }.sortedBy{it.code}
    }

    fun repair(family:BulletinFamily,code:String):MiniRepairReference? {
        if(family !in allFamilies)return null
        val row=TruckBulletinCatalog.lookup(family,code)?:return null
        return MiniFullRepairCatalog.bulletin(family,row.code)
    }

    fun gmCards():List<PilotWorkshopCard> {
        val r=MercedesGmElectricalReference
        val contacts=r.contacts.map { c ->
            val isTrailer=c.connector=="X11.15"
            val details=mutableListOf("Назначение: "+c.function)
            c.destination?.let{details+="Сопоставление по функции: "+it+" (не подтверждённый непрерывный маршрут провода)."}
            c.fuse?.let{details+="Защита по исторической таблице: "+it+". Сверить наклейку и схему исполнения."}
            c.historicalLoadA?.let{details+="Историческая учебная нагрузка: "+it+" А; не номинал защиты и не допуск проверки."}
            details+=r.safety
            PilotWorkshopCard(c.connector,r.scope,c.connector+"/"+c.pin+" · "+c.function,details,
                r.materials[if(isTrailer)1 else 0].url,c.connector+"/"+c.pin)
        }
        val symptoms=r.cards.map{c->PilotWorkshopCard("Неисправности · GM и прицеп",r.scope,c.title,c.checks+listOf(r.safety),
            r.materials.take(3).joinToString(" · "){it.url})}
        return contacts+symptoms
    }
}

@Composable
internal fun MercedesLegacyWorkshopBrowseContent(maker:String?,system:TruckSystem) {
    val families=MercedesLegacyWorkshopBrowse.families(maker,system)
    val gmAvailable=MercedesLegacyWorkshopBrowse.gmAvailable(maker,system)
    if(families.isEmpty()&&!gmAvailable)return
    var expanded by remember(maker,system){mutableStateOf(false)}
    var family by remember(maker,system){mutableStateOf<BulletinFamily?>(null)}
    var gm by remember(maker,system){mutableStateOf(false)}
    OutlinedButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()){
        Text(if(expanded)"Скрыть старые Mercedes" else "Mercedes · Actros MP1–MP3 / Axor / Atego")
    }
    if(!expanded)return
    Text("Выберите именно установленный блок и редакцию таблицы. Название модели не гарантирует применимость.",style=MaterialTheme.typography.bodySmall)
    families.forEach { f ->
        TextButton(onClick={family=f;gm=false},modifier=Modifier.fillMaxWidth()){
            Text(f.title+" ("+TruckBulletinCatalog.count(f)+")")
        }
    }
    if(gmAvailable)TextButton(onClick={gm=true;family=null},modifier=Modifier.fillMaxWidth()){
        Text("Actros MP2/MP3 930–934 · GM, свет прицепа и питание")
    }
    if(gm){
        MercedesLegacyGmCardsContent()
        return
    }
    val chosen=family?:return
    Text(chosen.scope,style=MaterialTheme.typography.bodySmall)
    var confirmed by remember(chosen){mutableStateOf(false)}
    var query by remember(chosen){mutableStateOf("")}
    var page by remember(chosen){mutableIntStateOf(0)}
    var selected by remember(chosen){mutableStateOf<TruckBulletinCode?>(null)}
    Row{
        Checkbox(checked=confirmed,onCheckedChange={confirmed=it;selected=null;page=0})
        Text("Сверены маркировка блока, VIN и редакция таблицы")
    }
    if(!confirmed)return
    selected?.let { row ->
        TextButton(onClick={selected=null}){Text("К списку блока")}
        Text(row.code+" · "+row.description,style=MaterialTheme.typography.titleSmall)
        Text(row.family.scope,style=MaterialTheme.typography.bodySmall)
        val card=remember(row){MercedesLegacyWorkshopBrowse.repair(row.family,row.code)}
        if(card==null)Text("Отдельная ремонтная карточка не найдена. Не выводить распиновку по описанию кода.")
        else{
            Text(card.scope,style=MaterialTheme.typography.bodySmall)
            Text("Компонент: "+card.location)
            Text("Проверки",style=MaterialTheme.typography.titleSmall)
            card.checks.forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
            if(card.measurements.isNotEmpty()){
                Text("Измерения и параметры",style=MaterialTheme.typography.titleSmall)
                card.measurements.forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
            }
            card.wiring?.let{Text("Проводка: "+it,style=MaterialTheme.typography.bodySmall)}
            card.materials.forEach{Text(it.title+" · "+it.url,style=MaterialTheme.typography.bodySmall)}
        }
        Text("Источник кода: "+row.source,style=MaterialTheme.typography.bodySmall)
        return
    }
    OutlinedTextField(query,{query=it.take(100);page=0},label={Text("Необязательно: код или компонент")},
        singleLine=true,modifier=Modifier.fillMaxWidth())
    val matches=remember(chosen,query){MercedesLegacyWorkshopBrowse.rows(chosen,query)}
    Text("Записей: "+matches.size)
    matches.drop(page*12).take(12).forEach{row->
        TextButton(onClick={selected=row},modifier=Modifier.fillMaxWidth()){Text(row.code+" · "+row.description)}
    }
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
        TextButton(onClick={page--},enabled=page>0){Text("Назад")}
        TextButton(onClick={page++},enabled=(page+1)*12<matches.size){Text("Далее")}
    }
}

@Composable
private fun MercedesLegacyGmCardsContent(){
    val cards=remember{MercedesLegacyWorkshopBrowse.gmCards()}
    var group by remember{mutableStateOf<String?>(null)}
    Text(MercedesGmElectricalReference.scope,style=MaterialTheme.typography.bodySmall)
    cards.groupBy{it.group}.forEach{(key,rows)->
        TextButton(onClick={group=key},modifier=Modifier.fillMaxWidth()){Text(key+" ("+rows.size+")")}
    }
    val selected=group?:return
    var confirmed by remember(selected){mutableStateOf(false)}
    var query by remember(selected){mutableStateOf("")}
    var page by remember(selected){mutableIntStateOf(0)}
    Row{
        Checkbox(checked=confirmed,onCheckedChange={confirmed=it;page=0})
        Text("Сверены исполнение 930–934, разъём и схема")
    }
    if(!confirmed)return
    OutlinedTextField(query,{query=it.take(100);page=0},label={Text("Контакт, проводка или симптом")},singleLine=true,modifier=Modifier.fillMaxWidth())
    val matches=remember(cards,selected,query){MiniPilotWorkshopResearch.matching(cards,selected,query)}
    Text("Записей: "+matches.size)
    MiniPilotWorkshopResearch.page(matches,page).forEach{c->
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
