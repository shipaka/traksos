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
    var importParameters by remember{mutableStateOf(false)}
    var query by remember{mutableStateOf("")}
    var onlyLinked by remember{mutableStateOf(false)}
    val isScania = kind==VehicleKind.TRUCK && maker=="Scania"
    var scaniaOnly by remember(kind,maker,model){mutableStateOf(isScania)}
    var ecuPart by remember(kind,maker,model){mutableStateOf("")}
    var exactCode by remember(kind,maker,model){mutableStateOf("")}
    var chosen by remember{mutableStateOf<MiniWorkshopFamily?>(null)}
    var selected by remember{mutableStateOf<TruckReferenceExportRow?>(null)}
    var codeQuery by remember{mutableStateOf("")}
    var page by remember{mutableIntStateOf(0)}
    var familyPage by remember{mutableIntStateOf(0)}
    fun resetFamily(){chosen=null;selected=null;codeQuery="";page=0;familyPage=0}
    if(importParameters){
        MiniJ1939ParameterDialog{importParameters=false}
        return
    }
    val current=chosen
    val currentRow=selected
    val back:()->Unit={
        when{
            currentRow!=null -> selected=null
            current!=null -> resetFamily()
            showParameters -> showParameters=false
            else -> onClose()
        }
    }
    MiniReferenceScreen(if(showParameters)"Параметры и источники" else if(currentRow!=null)"Карточка кода" else if(current!=null)current.title else "Техническая база модели",back){
        Text(listOfNotNull(maker,model).joinToString(" · ").ifBlank{kind.title},style=MaterialTheme.typography.titleMedium)
        if(showParameters){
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
                MiniReferenceFamilyPicker(TruckSystem.entries,system,{it.title}){system=it;resetFamily()}
                if(system!=TruckSystem.UNKNOWN)OutlinedButton(onClick={showParameters=true},modifier=Modifier.fillMaxWidth()){Text("Параметры выбранной системы")}
                Row{Checkbox(onlyLinked,{onlyLinked=it;resetFamily()});Text("Только справочники, связанные с моделью")}
                if(isScania){
                    Row{Checkbox(scaniaOnly,{scaniaOnly=it;ecuPart="";exactCode="";resetFamily()});Text("Только справочники Scania")}
                    if(scaniaOnly){
                        Text("Укажите номер ЭБУ с маркировки или отчёта. Это фильтр справочников, не подтверждение установленного блока.")
                        OutlinedTextField(ecuPart,{ecuPart=it.take(24);onlyLinked=false;resetFamily()},label={Text("Номер ЭБУ (7 цифр)")},singleLine=true,modifier=Modifier.fillMaxWidth())
                        if(ecuPart.isNotBlank()&&ScaniaWorkshopScope.normalizePart(ecuPart)==null)Text("Введите полный семизначный номер.")
                        OutlinedTextField(exactCode,{exactCode=it.take(64);onlyLinked=false;resetFamily()},label={Text("Точный код: EMS 135, E004, 3/2")},singleLine=true,modifier=Modifier.fillMaxWidth())
                        if(exactCode.isNotBlank()){
                            val hits=remember(exactCode,ecuPart,system,families){ScaniaWorkshopScope.candidates(exactCode,ecuPart,system,families)}
                            Text("Точных совпадений по номеру, коду и системе (до дополнительных фильтров): "+hits.size)
                            if(hits.size>1)Text("Несколько вариантов. Выберите семейство только после сверки ЭБУ и ПО.")
                        }
                        if(ecuPart.isNotBlank()||exactCode.isNotBlank())TextButton(onClick={ecuPart="";exactCode="";resetFamily()}){Text("Сбросить номер и код")}
                    }
                }
            }else Text("Прицеп: справочник выбирается по маркировке ABS/EBS или вспомогательного блока, а не по марке прицепа.")
            OutlinedTextField(query,{query=it.take(100);familyPage=0},label={Text("Поиск справочника / блока")},singleLine=true,modifier=Modifier.fillMaxWidth())
            val filtered=remember(families,system,query,onlyLinked,linked,scaniaOnly,ecuPart,exactCode){
                families.filter{f->
                    (kind==VehicleKind.TRAILER||system==TruckSystem.UNKNOWN||f.system==system)&&
                    (!onlyLinked||f.key in linked)&&miniReferenceTitleMatches(f.title,query)&&
                    (!scaniaOnly||ScaniaWorkshopScope.isScania(f))&&
                    (!scaniaOnly||ecuPart.isBlank()||ScaniaWorkshopScope.matchesPart(f,ecuPart))&&
                    (!scaniaOnly||exactCode.isBlank()||ScaniaWorkshopScope.exactRows(f,exactCode).isNotEmpty())
                }.sortedWith(compareByDescending<MiniWorkshopFamily>{it.key in linked}.thenBy{it.title})
            }
            Text("Справочников: "+filtered.size+" · записей: "+filtered.sumOf{it.rows.size})
            if(filtered.isEmpty())Text("Нет совпадений. Проверьте код, номер ЭБУ, систему и фильтры. Отсутствие записи не означает отсутствие неисправности.")
            filtered.drop(familyPage*12).take(12).forEach{f->
                OutlinedCard(onClick={chosen=f;selected=if(scaniaOnly&&exactCode.isNotBlank())ScaniaWorkshopScope.exactRows(f,exactCode).singleOrNull() else null;codeQuery="";page=0},modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                        Text(f.title,style=MaterialTheme.typography.titleSmall)
                        Text(f.rows.size.toString()+" записей · "+if(f.key in linked)"Есть модельная ссылка" else "Отдельный справочник, применимость проверить",style=MaterialTheme.typography.bodySmall)
                        if(scaniaOnly&&ecuPart.isNotBlank()&&ScaniaWorkshopScope.matchesPart(f,ecuPart))Text("Совпадает номер в источнике; ПО не проверено",style=MaterialTheme.typography.bodySmall)
                        if(scaniaOnly&&exactCode.isNotBlank())ScaniaWorkshopScope.exactRows(f,exactCode).forEach{row->Text(row.code+" · "+row.description,style=MaterialTheme.typography.bodySmall)}
                    }
                }
            }
            MiniWorkshopPages(familyPage,filtered.size,12,{familyPage--},{familyPage++})
        }
    }
}
@Composable
private fun MiniWorkshopPages(page:Int,count:Int,size:Int,onPrev:()->Unit,onNext:()->Unit){
    if(count<=size)return
    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
        OutlinedButton(onClick=onPrev,enabled=page>0){Text("Назад")}
        OutlinedButton(onClick=onNext,enabled=(page+1)*size<count){Text("Далее")}
    }
    Text("Страница "+(page+1)+" / "+((count+size-1)/size))
}
