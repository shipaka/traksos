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

    private val modernBySystem = mapOf(
        TruckSystem.ENGINE to listOf(BulletinFamily.MB_MP4_MCM),
        TruckSystem.AFTERTREATMENT to listOf(BulletinFamily.MB_MP4_ACM,BulletinFamily.MB_WIS_ACM_BM963_964),
        TruckSystem.TRANSMISSION to listOf(BulletinFamily.MB_WIS_TCM_2012),
        TruckSystem.BRAKES to listOf(BulletinFamily.MB_MP4_EBS,BulletinFamily.MB_WIS_EBS_WABCO_BM963_964,BulletinFamily.MB_WIS_EBS_KNORR_BM963_964,BulletinFamily.MB_WIS_EAPU_HALDEX_2020,BulletinFamily.MB_WIS_EAPU_KNORR_2020,BulletinFamily.MB_WIS_TPM_BM963_964),
        TruckSystem.SUSPENSION to listOf(BulletinFamily.MB_MP4_CLCS,BulletinFamily.MB_WIS_CLCS_BM963_964,BulletinFamily.MB_WIS_ASA_BM963_964),
        TruckSystem.RETARDER to listOf(BulletinFamily.MB_WIS_RCM_BM963_964),
        TruckSystem.INSTRUMENTS to listOf(BulletinFamily.MB_WIS_ICUC_BM963_964,BulletinFamily.MB_WIS_TCO_BM963_964,BulletinFamily.MB_WIS_MS_BM963_964,BulletinFamily.MB_WIS_TCC_BM963_964),
        TruckSystem.VEHICLE_CONTROL to listOf(BulletinFamily.MB_MP4_CGW,BulletinFamily.MB_WIS_CGW_BM963_964,BulletinFamily.MB_WIS_CPC_2012,BulletinFamily.MB_WIS_PPC_BM963_964,BulletinFamily.MB_WIS_VRDU_BM963_964,BulletinFamily.MB_WIS_RDF_BM963_964,BulletinFamily.MB_WIS_SAS_BM963_964),
        TruckSystem.BODY to listOf(BulletinFamily.MB_WIS_IAC_BM963_964,BulletinFamily.MB_WIS_ITH_BM963_964,BulletinFamily.MB_WIS_MSF_BM963_964,BulletinFamily.MB_WIS_DCMD_BM963_964,BulletinFamily.MB_WIS_HVAC_BM963_964,BulletinFamily.MB_WIS_SCA_BM963_964,BulletinFamily.MB_WIS_SRS_BM963_964,BulletinFamily.MB_WIS_SCH_BM963_964,BulletinFamily.MB_WIS_DCMP_BM963_964,BulletinFamily.MB_WIS_EIS_BM963_964,BulletinFamily.MB_WIS_ATA_BM963_964,BulletinFamily.MB_WIS_TP_BM963_964,BulletinFamily.MB_WIS_COM_BM963_964,BulletinFamily.MB_WIS_PSM_BM963_964,BulletinFamily.MB_WIS_BESO_BM963_964)
    )
    private val modernFamilies=modernBySystem.values.flatten().distinct()
    private val supportedFamilies=allFamilies+modernFamilies
    fun modernFamilies(maker:String?,system:TruckSystem):List<BulletinFamily> =
        if(maker!=null && maker!="Mercedes-Benz")emptyList()
        else if(system==TruckSystem.UNKNOWN)modernFamilies
        else modernBySystem[system].orEmpty()

    fun gmAvailable(maker:String?,system:TruckSystem):Boolean =
        (maker==null || maker=="Mercedes-Benz") && system in setOf(TruckSystem.UNKNOWN,TruckSystem.BODY,
            TruckSystem.VEHICLE_CONTROL,TruckSystem.BRAKES)

    fun rows(family:BulletinFamily,query:String):List<TruckBulletinCode> {
        if(family !in supportedFamilies)return emptyList()
        val q=query.trim()
        if(q.length>100||q.any{it.isISOControl()})return emptyList()
        return TruckBulletinCatalog.entries.filter { it.family==family &&
            (q.isEmpty() || it.code.contains(q,true) || it.description.contains(q,true)) }.sortedBy{it.code}
    }

    fun repair(family:BulletinFamily,code:String):MiniRepairReference? {
        if(family !in supportedFamilies)return null
        val row=TruckBulletinCatalog.lookup(family,code)?:return null
        return MiniFullRepairCatalog.bulletin(family,row.code)
    }

    fun gmCards():List<PilotWorkshopCard> {
        val r=MercedesGmElectricalReference
        val contacts=r.contacts.map { c ->
            val isTrailer=c.connector=="X11.15"
            val details=mutableListOf("Назначение: "+c.function)
            c.destination?.let{details+="Сопоставление по функции: "+it+" (не подтверждённый непрерывный маршрут провода)."}
            // Fuse amperage is withheld here pending source-specific fuse reconciliation.
            c.historicalLoadA?.let{details+="Историческая учебная нагрузка: "+it+" А; не номинал защиты и не допуск проверки."}
            if(isTrailer)details+=r.trailerScope else details+=r.layout
            details+=r.safety
            PilotWorkshopCard(c.connector,if(isTrailer)r.scope+"; "+r.trailerScope else r.scope,c.connector+"/"+c.pin+" · "+c.function,details,
                if(isTrailer)r.materials[3].url+" · "+r.materials[1].url else r.materials[0].url,c.connector+"/"+c.pin)
        }
        val symptoms=r.allCards.map{c->PilotWorkshopCard("Неисправности · GM и прицеп",r.scope,c.title,c.checks+listOf(r.safety),
            r.materials.take(3).joinToString(" · "){it.url})}

        val f=MercedesGmFuseReference
        val sources=f.materials.take(3).joinToString(" · "){it.url}
        val fuses=f.fuses.map{row->
            PilotWorkshopCard("Предохранители · "+row.block,f.scope,row.id+" · "+row.consumer,
                listOfNotNull(row.terminal?.let{"Клемма: "+it},row.ratingNote,f.safety),sources,row.id)
        }
        val relays=f.relays.map{row->
            PilotWorkshopCard("Реле · "+row.block,f.scope,row.block+"/K"+row.number+" · "+row.function,
                listOf(row.locationNote,f.safety),f.materials.take(4).joinToString(" · "){it.url})
        }
        val triage=f.triage.map{row->
            PilotWorkshopCard("Неисправности · питание",f.scope,row.title,
                listOf("Цепи по справочнику: "+row.refs.joinToString(),row.action,f.safety),sources)
        }
        return contacts+symptoms+fuses+relays+triage
    }
}

@Composable
internal fun MercedesLegacyWorkshopBrowseContent(maker:String?,system:TruckSystem) {
    val families=MercedesLegacyWorkshopBrowse.families(maker,system)
    val gmAvailable=MercedesLegacyWorkshopBrowse.gmAvailable(maker,system)
    val modern=MercedesLegacyWorkshopBrowse.modernFamilies(maker,system)
    if(families.isEmpty()&&modern.isEmpty()&&!gmAvailable)return
    var expanded by remember(maker,system){mutableStateOf(false)}
    var family by remember(maker,system){mutableStateOf<BulletinFamily?>(null)}
    var gm by remember(maker,system){mutableStateOf(false)}
    var generation by remember(maker,system){mutableStateOf(if(families.isEmpty()&&!gmAvailable)1 else 0)}
    OutlinedButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()){
        Text(if(expanded)"Скрыть таблицы Mercedes" else "Mercedes · блоки и ремонт по поколениям")
    }
    if(!expanded)return
    Text("Выберите именно установленный блок и редакцию таблицы. Название модели не гарантирует применимость.",style=MaterialTheme.typography.bodySmall)
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
        TextButton(onClick={generation=0;family=null;gm=false},enabled=(families.isNotEmpty()||gmAvailable)&&generation!=0){Text("MP1–MP3 / Axor / Atego")}
        TextButton(onClick={generation=1;family=null;gm=false},enabled=modern.isNotEmpty()&&generation!=1){Text("BM963/964 · MP4 и др.")}
    }
    if(generation==1)Text("Редакции MP4/WIS не являются полной таблицей MP5, Actros L или всех Antos/Arocs.",style=MaterialTheme.typography.bodySmall)
    val displayed=if(generation==0)families else modern
    displayed.forEach { f ->
        TextButton(onClick={family=f;gm=false},modifier=Modifier.fillMaxWidth()){
            Text(f.title+" ("+TruckBulletinCatalog.count(f)+")")
        }
    }
    if(generation==0&&gmAvailable)TextButton(onClick={gm=true;family=null},modifier=Modifier.fillMaxWidth()){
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
            if(!card.originalPageReviewed)Text("Оригинальная страница ремонтной процедуры не подтверждена; ориентир для проверки.",style=MaterialTheme.typography.bodySmall)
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
