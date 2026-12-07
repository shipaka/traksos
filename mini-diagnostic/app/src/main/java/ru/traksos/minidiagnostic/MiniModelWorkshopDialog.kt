package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniModelWorkshopDialog(kind:VehicleKind,maker:String?,model:String?,initialSystem:TruckSystem,onClose:()->Unit){
    val families=remember(kind){MiniModelWorkshopIndex.forKind(kind)}
    val linked=remember(kind,maker,model){if(kind==VehicleKind.TRUCK&&maker!=null&&model!=null)
        MiniModelWorkshopIndex.modelLinked(maker,model,families) else emptySet()}
    val modelRefs=remember(kind,maker,model){if(kind==VehicleKind.TRUCK&&maker!=null&&model!=null)
        MiniModelCoverageIndex.forTruck(maker,model) else null}
    var system by remember(initialSystem){mutableStateOf(initialSystem)}
    var showParameters by remember{mutableStateOf(false)}
    var showModelSources by remember(kind,maker,model){mutableStateOf(false)}
    var showAsam by remember{mutableStateOf(false)}
    var asamQuery by remember{mutableStateOf("")}
    var asamPage by remember{mutableIntStateOf(0)}
    var importParameters by remember{mutableStateOf(false)}
    var query by remember{mutableStateOf("")}
    var onlyLinked by remember{mutableStateOf(false)}
    var chosen by remember{mutableStateOf<MiniWorkshopFamily?>(null)}
    var selected by remember{mutableStateOf<TruckReferenceExportRow?>(null)}
    var codeQuery by remember{mutableStateOf("")}
    var page by remember{mutableIntStateOf(0)}
    var familyPage by remember{mutableIntStateOf(0)}
    fun resetFamily(){chosen=null;selected=null;codeQuery="";page=0;familyPage=0}
    fun backToFamilies(){chosen=null;selected=null;codeQuery="";page=0}
    if(importParameters){
        MiniJ1939ParameterDialog{importParameters=false}
        return
    }
    val current=chosen
    val currentRow=selected
    val back:()->Unit={
        when{
            currentRow!=null -> selected=null
            current!=null -> backToFamilies()
            showAsam -> showAsam=false
            showParameters -> showParameters=false
            else -> onClose()
        }
    }
    MiniReferenceScreen(if(showAsam)"Mercedes ASAM · контакты" else if(showParameters)"Параметры и источники" else if(currentRow!=null)"Карточка кода" else if(current!=null)current.title else "Техническая база модели",back){
        Text(listOfNotNull(maker,model).joinToString(" · ").ifBlank{kind.title},style=MaterialTheme.typography.titleMedium)
        if(showAsam){
            Text(MercedesAsamReference.scope)
            Text("Расположение: электронный отсек со стороны пассажира.")
            Text(MercedesAsamReference.caution)
            Text("WIS: "+MercedesAsamReference.source,style=MaterialTheme.typography.bodySmall)
            Text("Расположение и функции: "+MercedesAsamReference.locationSource,style=MaterialTheme.typography.bodySmall)
            OutlinedTextField(asamQuery,{asamQuery=it.take(100);asamPage=0},label={Text("Разъём, контакт или компонент")},singleLine=true,modifier=Modifier.fillMaxWidth())
            val matches=remember(asamQuery){MercedesAsamReference.search(asamQuery)}
            Text("Найдено: "+matches.size+" из "+MercedesAsamReference.pins.size)
            if(matches.isEmpty())Text("Нет подтверждённого назначения в выборке. Сверьте WIS.")
            matches.drop(asamPage*15).take(15).groupBy{it.connector}.forEach{(connector,pins)->
                Text("A7 "+connector+" · "+pins.first().cavities+" контактов",style=MaterialTheme.typography.titleSmall)
                pins.forEach{pin->Text(pin.pin.toString()+" — "+pin.purpose,style=MaterialTheme.typography.bodySmall)}
                HorizontalDivider()
            }
            MiniWorkshopPages(asamPage,matches.size,15,{asamPage--},{asamPage++})
            MercedesAsamReference.guidance.forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
        }else if(showParameters){
            Text("Система: "+system.title)
            Text("Стандартные параметры из сохранённой J1939-записи. Нормы, наличие на конкретном ЭБУ и связь через Autocom не установлены.")
            val rows=remember(system){MiniModelWorkshopIndex.parameters(system)}
            Text("Каналы: "+rows.size+" · декодеры записи J1939: "+rows.count{it.signal!=null})
            if(rows.isEmpty())Text("Для этой системы каталог каналов ещё не заполнен.")
            rows.forEach{p->
                Text(p.title+" · "+p.unit,style=MaterialTheme.typography.titleSmall)
                val s=p.signal
                if(s==null)Text("Нет подтверждённого декодера в текущем J1939-импорте.",style=MaterialTheme.typography.bodySmall)
                else Text("SPN "+s.spn+" · PGN "+s.pgn+" · стандартное поле записи; не PID конкретного ЭБУ.",style=MaterialTheme.typography.bodySmall)
                HorizontalDivider()
            }
            OutlinedButton(onClick={importParameters=true},modifier=Modifier.fillMaxWidth()){Text("Разобрать параметры из CAN-записи")}
        }else if(currentRow!=null){
            Text(currentRow.code,style=MaterialTheme.typography.titleLarge)
            Text(currentRow.description)
            Text(currentRow.scope)
            Text("Формат: "+currentRow.format)
            Text("Источник: "+currentRow.source,style=MaterialTheme.typography.bodySmall)
            val key=remember(currentRow){MiniLinkedReferenceIndex.repairKey(currentRow)}
            val repair=remember(currentRow){if(key==null)null else MiniRepairSnapshotBridge.forRow(currentRow)}
            if(key==null)Text("Наблюдательная или частичная запись: точный диагноз не установлен.")
            else{
                MiniRepairDetails(repair)
                MiniDownloadedRepairSupplement(key,repair)
            }
        }else if(current!=null){
            Text("Записей в справочнике: "+current.rows.size)
            Text("Ручной выбор справочника не подтверждает модель ЭБУ. Сверьте его номер, ПО и редакцию документа.")
            current.rows.firstOrNull()?.let{Text(it.scope)}
            OutlinedTextField(codeQuery,{codeQuery=it.take(100);page=0},label={Text("Поиск по коду или описанию")},singleLine=true,modifier=Modifier.fillMaxWidth())
            val rows=remember(current,codeQuery){MiniModelWorkshopIndex.searchRows(current,codeQuery)}
            Text("Найдено: "+rows.size)
            if(rows.isEmpty())MiniEmptyState("Код не найден","Проверьте код или измените поиск.")
            rows.drop(page*15).take(15).forEach{row->
                OutlinedCard(onClick={selected=row},modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.padding(12.dp)){
                        Text(row.code,style=MaterialTheme.typography.titleSmall)
                        Text(row.description,style=MaterialTheme.typography.bodySmall)
                    }
                }
            }
            MiniWorkshopPages(page,rows.size,15,{page--},{page++})
        }else{
            Text("Офлайн-справочник. Подключение к ЭБУ не требуется. Никаких команд или очистки ошибок.")
            if(kind==VehicleKind.TRUCK){
                TextButton(onClick={showModelSources=!showModelSources},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                    Text(if(showModelSources)"Скрыть сведения и источники модели" else "Сведения и источники модели")
                }
                if(showModelSources){
                modelRefs?.let{row->
                    Text("Модельные сведения: "+row.blockNames+" блоков · "+row.powertrainNames+" агрегатов · "+linked.size+" связанных справочников")
                    val refs=row.named.filter{system==TruckSystem.UNKNOWN||it.system==system}
                    refs.forEach{ref->
                        Text(ref.name+" · "+ref.scope,style=MaterialTheme.typography.bodySmall)
                    }
                    if(system==TruckSystem.UNKNOWN||system==TruckSystem.ENGINE){
                        if(row.kamazNamed.isNotEmpty())Text("Дополнительные кандидаты КАМАЗ: "+row.kamazNamed.joinToString())
                    }
                }
                if(maker!=null)TruckOemSourceIndex.find(maker)?.let{ref->
                    Text("Документация изготовителя: "+ref.title)
                    Text(ref.url,style=MaterialTheme.typography.bodySmall)
                }
                if(MercedesEngineComponentReference.candidate(maker,model)&&(system==TruckSystem.ENGINE||system==TruckSystem.UNKNOWN)){
                    Text("Датчики OM470/471/473 · справочные компоненты",style=MaterialTheme.typography.titleSmall)
                    Text("Не подтверждение установки. Для OM471 важен конечный номер двигателя; для B611 — Euro VI.",style=MaterialTheme.typography.bodySmall)
                    MercedesEngineComponentReference.entries.groupBy{it.id}.forEach{(id,variants)->
                        Text(id+" · "+variants.first().name.substringBefore(" ("),style=MaterialTheme.typography.bodySmall)
                        variants.forEach{v->Text(v.scope+" · "+v.material.url,style=MaterialTheme.typography.bodySmall)}
                    }
                }
                if(MercedesEngineComponentReference.networkCandidate(maker,model)&&(system in setOf(TruckSystem.ENGINE,TruckSystem.TRANSMISSION,TruckSystem.VEHICLE_CONTROL,TruckSystem.UNKNOWN))){
                    Text("Поколение 5 · документы по сетям и CPC",style=MaterialTheme.typography.titleSmall)
                    Text("BM963 V2B/V2F, BM964 V2J/V3L. Схемы A3 и A3a различать; изображения и распиновки CPC5 пока не проверены.",style=MaterialTheme.typography.bodySmall)
                    MercedesEngineComponentReference.networkMaterials.forEach{v->Text(v.title+" · "+v.url,style=MaterialTheme.typography.bodySmall)}
                }
                }
                if(MercedesAsamReference.candidate(maker,model))OutlinedButton(onClick={asamQuery="";asamPage=0;showAsam=true},modifier=Modifier.fillMaxWidth()){Text("ASAM поколение 5 · справочник контактов")}
                MiniReferenceFamilyPicker(TruckSystem.entries,system,{it.title}){system=it;resetFamily()}
                if(system!=TruckSystem.UNKNOWN)OutlinedButton(onClick={showParameters=true},modifier=Modifier.fillMaxWidth()){Text("Параметры выбранной системы")}
                Row{Checkbox(onlyLinked,{onlyLinked=it;resetFamily()});Text("Только справочники, связанные с моделью")}
            }else Text("Прицеп: справочник выбирается по маркировке ABS/EBS или вспомогательного блока, а не по марке прицепа.")
            OutlinedTextField(query,{query=it.take(100);familyPage=0},label={Text("Поиск справочника / блока")},singleLine=true,modifier=Modifier.fillMaxWidth())
            val filtered=remember(families,system,query,onlyLinked,linked){
                families.filter{f->
                    (kind==VehicleKind.TRAILER||system==TruckSystem.UNKNOWN||f.system==system)&&
                    (!onlyLinked||f.key in linked)&&miniReferenceTitleMatches(f.title,query)
                }.sortedWith(compareByDescending<MiniWorkshopFamily>{it.key in linked}.thenBy{it.title})
            }
            Text("Справочников: "+filtered.size+" · записей: "+filtered.sumOf{it.rows.size})
            if(filtered.isEmpty())Text("Нет совпадений. Для поиска всех семейств снимите фильтр модели или системы.")
            filtered.drop(familyPage*12).take(12).forEach{f->
                OutlinedCard(onClick={chosen=f;selected=null;codeQuery="";page=0},modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                        Text(f.title,style=MaterialTheme.typography.titleSmall)
                        Text(f.rows.size.toString()+" записей · "+if(f.key in linked)"Есть модельная ссылка" else "Отдельный справочник, применимость проверить",style=MaterialTheme.typography.bodySmall)
                    }
                }
            }
            MiniWorkshopPages(familyPage,filtered.size,12,{familyPage--},{familyPage++})
        }
    }
}
@Composable
private fun MiniWorkshopPages(page:Int,count:Int,size:Int,onPrev:()->Unit,onNext:()->Unit){
    MiniReferencePager(page,count,size){next->
        if(next<page)onPrev() else if(next>page)onNext()
    }
}
