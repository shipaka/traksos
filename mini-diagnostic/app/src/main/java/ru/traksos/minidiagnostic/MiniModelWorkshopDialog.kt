package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
internal fun MiniModelWorkshopDialog(kind:VehicleKind,maker:String?,model:String?,initialSystem:TruckSystem,onClose:()->Unit){
    val families=remember(kind){MiniModelWorkshopIndex.forKind(kind)}
    val linked=remember(kind,maker,model){if(kind==VehicleKind.TRUCK&&maker!=null&&model!=null)
        MiniModelWorkshopIndex.modelLinked(maker,model,families) else emptySet()}
    val brandCandidates=remember(kind,maker,families){if(kind==VehicleKind.TRUCK)MiniModelWorkshopIndex.brandCandidates(maker,families) else emptySet()}
    val modelRefs=remember(kind,maker,model){if(kind==VehicleKind.TRUCK&&maker!=null&&model!=null)
        MiniModelCoverageIndex.forTruck(maker,model) else null}
    var system by remember(initialSystem){mutableStateOf(initialSystem)}
    var showParameters by remember{mutableStateOf(false)}
    var showMazServerMaterial by remember(kind,maker,model){mutableStateOf(false)}
    var showSharedTechBase by remember(kind,maker,model){mutableStateOf(false)}
    var sharedCode by remember(kind,maker,model){mutableStateOf<String?>(null)}
    var showModelSources by remember(kind,maker,model){mutableStateOf(false)}
    var serviceManualGroup by remember(maker,model,system){mutableStateOf<String?>(null)}
    var wp12Engine by remember(maker,model){mutableStateOf<String?>(null)}
    var wp12DiagramConfirmed by remember(maker,model,wp12Engine){mutableStateOf(false)}
    var showAsam by remember{mutableStateOf(false)}
    var asamQuery by remember{mutableStateOf("")}
    var asamPage by remember{mutableIntStateOf(0)}
    var importParameters by remember{mutableStateOf(false)}
    var query by remember{mutableStateOf("")}
    var onlyLinked by remember(kind,maker,model){mutableStateOf(false)}
    val modelBrowsing=kind==VehicleKind.TRUCK&&maker!=null&&model!=null
    var showAllFamilies by remember(kind,maker,model){mutableStateOf(false)}
    var onlyBrand by remember(kind,maker,model){mutableStateOf(false)}
    val isScania = kind==VehicleKind.TRUCK && maker=="Scania"
    var scaniaOnly by remember(kind,maker,model){mutableStateOf(isScania)}
    var ecuPart by remember(kind,maker,model){mutableStateOf("")}
    var exactCode by remember(kind,maker,model){mutableStateOf("")}
    val volvoBrowsing=kind==VehicleKind.TRUCK&&maker=="Volvo"
    var volvoOnly by remember(kind,maker){mutableStateOf(volvoBrowsing)}
    var chosen by remember{mutableStateOf<MiniWorkshopFamily?>(null)}
    var selected by remember{mutableStateOf<TruckReferenceExportRow?>(null)}
    var codeQuery by remember{mutableStateOf("")}
    var page by remember{mutableIntStateOf(0)}
    var familyPage by remember{mutableIntStateOf(0)}
    var technicalSection by remember{mutableStateOf<MiniTechnicalSection?>(null)}
    fun resetFamily(){chosen=null;selected=null;technicalSection=null;codeQuery="";page=0;familyPage=0}
    fun backToFamilies(){chosen=null;selected=null;technicalSection=null;codeQuery="";page=0}
    if(showSharedTechBase && kind==VehicleKind.TRUCK && maker!=null && model!=null){
        MiniSharedTechBaseScreen(maker,model,sharedCode){showSharedTechBase=false;sharedCode=null}
        return
    }
    if(showMazServerMaterial){
        MiniServerMaterialScreen{showMazServerMaterial=false}
        return
    }
    if(importParameters){
        MiniJ1939ParameterDialog{importParameters=false}
        return
    }
    val current=chosen
    val currentRow=selected
    val professionalAccess=rememberMiniProfessionalAccess()
    val technicalAllowed=professionalAccess.allowed()
    val back:()->Unit={
        when{
            currentRow!=null -> selected=null
            technicalSection!=null -> technicalSection=null
            current!=null -> backToFamilies()
            showAsam -> showAsam=false
            showParameters -> showParameters=false
            else -> onClose()
        }
    }
    MiniReferenceScreen(if(showAsam)"Mercedes ASAM · контакты" else if(showParameters)"Параметры и источники" else if(currentRow!=null)"Карточка кода" else if(technicalSection!=null&&technicalAllowed)technicalSection!!.title else if(current!=null)current.title else if(maker==null) "Энциклопедия · блоки ЭБУ" else "Техническая база модели",back){
        val contextPath=listOfNotNull(kind.title,maker,model,system.takeIf{it!=TruckSystem.UNKNOWN}?.title)
        Text(contextPath.joinToString(" › "),style=MaterialTheme.typography.titleSmall)
        if(maker!=null&&model!=null){
            Text("Год и исполнение сверяйте по карточке блока.",style=MaterialTheme.typography.bodySmall,
                color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if(showAsam){
            if(!technicalAllowed){
                MiniProfessionalRepairLocked(professionalAccess)
                return@MiniReferenceScreen
            }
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
            if(kind==VehicleKind.TRUCK&&ShacmanWp12Manual.available(maker,system)){
                HorizontalDivider()
                Text("Заводские данные Weichai WP12 E40",style=MaterialTheme.typography.titleMedium)
                Text("Выберите только двигатель, маркировку которого сверили на машине. Модель грузовика не подтверждает двигатель.")
                ShacmanWp12Manual.variants.forEach{variant->
                    Row{
                        RadioButton(selected=wp12Engine==variant.model,onClick={wp12DiagramConfirmed=false;wp12Engine=variant.model})
                        Text(variant.model)
                    }
                }
                ShacmanWp12Manual.find(wp12Engine)?.let{variant->
                    Text(ShacmanWp12Manual.SCOPE)
                    Text("Мощность: "+variant.powerKw+" кВт · момент: "+variant.torqueNm+" Н·м (стр. 12)")
                    ShacmanWp12Manual.specs.forEach{fact->
                        Text(fact.label+" — "+fact.value+" · стр. "+fact.page,style=MaterialTheme.typography.bodySmall)
                    }
                    Text("Контакты ЭБУ — только после сверки схемы",style=MaterialTheme.typography.titleSmall)
                    Text("Не подключать питание к форсункам или выходам ЭБУ. Измерения по заводской процедуре специалистом.")
                    Row{
                        Checkbox(wp12DiagramConfirmed,{wp12DiagramConfirmed=it})
                        Text("Сверены маркировка ЭБУ и схема разъёма A на стр. 41")
                    }
                    val circuitFacts=ShacmanWp12Manual.circuitsFor(wp12Engine,wp12DiagramConfirmed)
                    if(circuitFacts.isEmpty())Text("Контакты скрыты до подтверждения схемы.",style=MaterialTheme.typography.bodySmall)
                    else circuitFacts.forEach{fact->
                        Text(fact.label+" — "+fact.value,style=MaterialTheme.typography.bodySmall)
                    }
                    Text("Технические параметры: "+ShacmanWp12Manual.pageUrl(11),style=MaterialTheme.typography.bodySmall)
                    Text("Схема: "+ShacmanWp12Manual.pageUrl(41),style=MaterialTheme.typography.bodySmall)
                    TextButton(onClick={wp12DiagramConfirmed=false;wp12Engine=null}){Text("Сбросить выбор двигателя")}
                }
                HorizontalDivider()
            }
            if(kind==VehicleKind.TRUCK){
                val manualGroups=remember(maker,model,system){ShacmanServiceManualFacts.available(maker,model,system)}
                if(manualGroups.isNotEmpty()){
                    HorizontalDivider()
                    Text("Справочные данные из руководств",style=MaterialTheme.typography.titleMedium)
                    Text("Открывайте раздел только после сверки агрегата и исполнения.")
                    manualGroups.forEach{group->
                        OutlinedButton(onClick={serviceManualGroup=if(serviceManualGroup==group.id)null else group.id},modifier=Modifier.fillMaxWidth()){Text(group.title)}
                        if(serviceManualGroup==group.id){
                            Text(group.scope,style=MaterialTheme.typography.bodySmall)
                            group.facts.forEach{fact->
                                Text(fact.label+" — "+fact.value)
                                Text(fact.source,style=MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                    HorizontalDivider()
                }
            }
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
            val raw=MiniSharedTechBaseMaterialRules.capturedCode(currentRow.code)
            val sharedMode=modelBrowsing&&raw!=null&&BuildConfig.MINI_PILOT_BUILD&&BuildConfig.MINI_API_URL.startsWith("https://")
            if(sharedMode){
                OutlinedButton(onClick={sharedCode=raw;showSharedTechBase=true},
                    modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Подробности этого кода из ТехБазы")}
            }
            Text(currentRow.description)
            if(sharedMode){
                Text("Это краткая офлайн-расшифровка. Схемы, параметры и проверки доступны в общей ТехБазе.",
                    style=MaterialTheme.typography.bodySmall)
            }else{
                Text(currentRow.scope)
                Text("Формат: "+currentRow.format)
                Text("Источник: "+currentRow.source,style=MaterialTheme.typography.bodySmall)
                val key=remember(currentRow){MiniLinkedReferenceIndex.repairKey(currentRow)}
                val repair=remember(currentRow){if(key==null)null else MiniRepairSnapshotBridge.forRow(currentRow)}
                if(key==null)Text("Наблюдательная или частичная запись: точный диагноз не установлен.")
                else{
                    if(kind==VehicleKind.TRUCK&&maker.equals("Shacman",ignoreCase=true)){
                        val notes=ShacmanRepairAudit.notes(currentRow,repair)
                        if(notes.isNotEmpty()){
                            Text("Полнота данных",style=MaterialTheme.typography.titleSmall)
                            notes.forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
                        }
                    }
                    MiniRepairDetails(repair)
                    MiniDownloadedRepairSupplement(key,repair)
                }
            }
        }else if(current!=null&&technicalSection!=null&&technicalAllowed){
            val section=technicalSection!!
            key(current.key,section){
                MiniWorkshopTechnicalContent(current,section){selected=it}
            }
        }else if(current!=null){
            Text("Записей в справочнике: "+current.rows.size)
            if(technicalAllowed){
                Text("Технические сведения блока",style=MaterialTheme.typography.titleMedium)
                Text("Выберите раздел, код ошибки не нужен.",style=MaterialTheme.typography.bodySmall)
                MiniTechnicalSection.entries.forEach{section->
                    OutlinedButton(onClick={technicalSection=section},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text(section.title)
                    }
                }
                HorizontalDivider()
            }else{
                Text("Подробные технические разделы ограничены текущим режимом доступа. Доступные коды можно открыть ниже без подключения.",style=MaterialTheme.typography.bodySmall)
            }
            Text("Ручной выбор справочника не подтверждает модель ЭБУ. Сверьте его номер, ПО и редакцию документа.")
            current.rows.firstOrNull()?.let{Text(it.scope)}
            if(maker.equals("Shacman",ignoreCase=true))Text("Для поиска по SPN/FMI или заводскому DTC во всех справочниках используйте поиск в карточке считанной ошибки. Здесь поиск ограничен выбранным справочником.",style=MaterialTheme.typography.bodySmall)
            OutlinedTextField(codeQuery,{codeQuery=it.take(100);page=0},label={Text("Поиск по коду или описанию")},singleLine=true,modifier=Modifier.fillMaxWidth())
            val exactEntryQuery=exactCode.takeIf{volvoBrowsing&&it.isNotBlank()}
            val rows=remember(current,codeQuery,exactEntryQuery){MiniModelWorkshopIndex.openedFamilyRows(current,codeQuery,exactEntryQuery)}
            Text("Найдено: "+rows.size)
            if(rows.isEmpty()){
                if(current.rows.isEmpty())MiniEmptyState("Справочник пока не наполнен","Выберите другой блок по маркировке.")
                else MiniEmptyState("Код не найден","Проверьте код или измените поиск.")
            }
            rows.drop(page*15).take(15).forEach{row->
                OutlinedCard(onClick={selected=row},modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.padding(12.dp)){
                        Text(row.code,style=MaterialTheme.typography.titleSmall)
                        Text(row.description,style=MaterialTheme.typography.bodySmall)
                        if(exactEntryQuery!=null&&codeQuery==exactEntryQuery)Text(row.scope,style=MaterialTheme.typography.bodySmall)
                    }
                }
            }
            MiniWorkshopPages(page,rows.size,15,{page--},{page++})
        }else{
            Text("Офлайн-справочник. Подключение к ЭБУ не требуется. Никаких команд или очистки ошибок.")
            if(modelBrowsing&&BuildConfig.MINI_PILOT_BUILD&&BuildConfig.MINI_API_URL.startsWith("https://")){
                Button(onClick={showSharedTechBase=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                    Text("Подробности кода из ТехБазы")
                }
            }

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
                    val scopedFamilies=families.filter{f->f.key in linked&&(system==TruckSystem.UNKNOWN||f.system==system)}
                    if(scopedFamilies.isEmpty())Text("Карточки блока с подтверждённой связью пока нет.",style=MaterialTheme.typography.bodySmall)
                    scopedFamilies.forEach{f->
                        OutlinedButton(onClick={chosen=f;selected=null;technicalSection=null;codeQuery="";page=0},modifier=Modifier.fillMaxWidth()){Text(f.title)}
                    }
                    if(system==TruckSystem.UNKNOWN||system==TruckSystem.ENGINE){
                        if(row.kamazNamed.isNotEmpty())Text("Дополнительные кандидаты КАМАЗ: "+row.kamazNamed.joinToString())
                    }
                }
                ShacmanModelProfiles.find(maker,model)?.let{profile->
                    val facts=profile.facts.filter{system==TruckSystem.UNKNOWN||it.system==system}
                    if(facts.isNotEmpty()){
                        HorizontalDivider()
                        Text("Каталожные сведения о комплектации",style=MaterialTheme.typography.titleSmall)
                        Text(ShacmanModelProfiles.SCOPE,style=MaterialTheme.typography.bodySmall)
                        facts.forEach{Text(it.label+" — "+it.value,style=MaterialTheme.typography.bodySmall)}
                        Text(profile.source,style=MaterialTheme.typography.bodySmall)
                    }
                }
                if(system==TruckSystem.UNKNOWN||system==TruckSystem.ENGINE){
                    val engineCandidates=ShacmanCumminsMReference.candidates(maker,model)
                    if(engineCandidates.isNotEmpty()){
                        Text("Варианты Cummins M",style=MaterialTheme.typography.titleSmall)
                        Text(ShacmanCumminsMReference.SCOPE,style=MaterialTheme.typography.bodySmall)
                        engineCandidates.forEach{engine->
                            Text("Cummins "+engine.id)
                            engine.facts.forEach{(label,value)->Text(label+" — "+value,style=MaterialTheme.typography.bodySmall)}
                        }
                        Text(ShacmanCumminsMReference.SOURCE,style=MaterialTheme.typography.bodySmall)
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
                if(MercedesAsamReference.candidate(maker,model)){
                    if(technicalAllowed)OutlinedButton(onClick={asamQuery="";asamPage=0;showAsam=true},modifier=Modifier.fillMaxWidth()){Text("ASAM поколение 5 · справочник контактов")}
                    else Text("Справочник контактов ASAM доступен только после подтверждения профессионального доступа.",style=MaterialTheme.typography.bodySmall)
                }
                MiniReferenceFamilyPicker(TruckSystem.entries,system,{it.title}){system=it;resetFamily()}
                if(kind==VehicleKind.TRUCK && technicalAllowed){
                    MiniPilotWorkshopResearchContent(maker, system)
                    MercedesWorkshopBrowseContent(maker, system)
                    MercedesLegacyWorkshopBrowseContent(maker, system)
                    MercedesPldWiringBrowseContent(maker, system)
                    MercedesGen5WorkshopContent(maker, system)
                    MercedesLegacyElectricalBrowseContent(maker, system)
                    MercedesEngineWorkshopContent(maker, system)
                    MercedesAirAftertreatmentContent(maker, system)
                    MercedesTransmissionWorkshopContent(maker, system)
                    MercedesBrakeWorkshopContent(maker, system)
                }
                if(maker=="МАЗ"&&model!=null&&system!=TruckSystem.UNKNOWN){
                    MazCandidateLookupContent(maker,model,system)
                }
                if(BuildConfig.MINI_PILOT_BUILD && kind==VehicleKind.TRUCK && maker=="МАЗ"){
                    OutlinedButton(onClick={showMazServerMaterial=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text("ДЧ8167-1 · давление контуров · без кода")
                    }
                    Text("Серверная карточка · пилот · требуется подписка и профессиональный доступ. Применимость проверяется по установленному блоку.",style=MaterialTheme.typography.bodySmall)
                }
                if(system!=TruckSystem.UNKNOWN)OutlinedButton(onClick={showParameters=true},modifier=Modifier.fillMaxWidth()){Text("Параметры выбранной системы")}
                if(modelBrowsing){
                    Text("Сведения по модели: "+linked.size+" справочников · по марке/агрегатам: "+brandCandidates.size,
                        style=MaterialTheme.typography.titleSmall)
                    if(linked.isEmpty()){
                        Text("Для выбранной модели пока нет привязанных справочников. Справочники марки — только кандидаты; сверяйте маркировку ЭБУ.")
                        if(brandCandidates.isEmpty())TextButton(onClick={showAllFamilies=true;onlyLinked=false;onlyBrand=false;scaniaOnly=false;volvoOnly=false;system=TruckSystem.UNKNOWN;query="";ecuPart="";exactCode="";resetFamily()}){Text("Найти блок по маркировке в общем справочнике")}
                    }
                    Row{
                        Checkbox(showAllFamilies,{all->
                            showAllFamilies=all;onlyLinked=false;onlyBrand=false
                            scaniaOnly=isScania&&!all;volvoOnly=volvoBrowsing&&!all
                            ecuPart="";exactCode="";resetFamily()
                        })
                        Text("Показать также справочники других марок и общих блоков")
                    }
                }
                if(modelBrowsing&&linked.isNotEmpty())Row{Checkbox(onlyLinked,{onlyLinked=it;if(it)onlyBrand=false;resetFamily()});Text("Только справочники, связанные с моделью")}
                if(brandCandidates.isNotEmpty()){
                    Text("Справочники марки и возможных агрегатов: "+brandCandidates.size+". Не подтверждают установленный блок.")
                    Row{Checkbox(onlyBrand,{onlyBrand=it;if(it)onlyLinked=false;resetFamily()});Text("Только кандидаты марки")}
                }
                if(isScania){
                    Row{Checkbox(scaniaOnly,{scaniaOnly=it;ecuPart="";exactCode="";resetFamily()});Text("Только справочники Scania")}
                    if(scaniaOnly){
                        Text("Укажите номер ЭБУ с маркировки или отчёта. Это фильтр справочников, не подтверждение установленного блока.")
                        OutlinedTextField(ecuPart,{ecuPart=it.take(24);onlyLinked=false;onlyBrand=false;resetFamily()},label={Text("Номер ЭБУ (7 цифр)")},singleLine=true,modifier=Modifier.fillMaxWidth())
                        if(ecuPart.isNotBlank()&&ScaniaWorkshopScope.normalizePart(ecuPart)==null)Text("Введите полный семизначный номер.")
                        OutlinedTextField(exactCode,{exactCode=it.take(64);onlyLinked=false;onlyBrand=false;resetFamily()},label={Text("Точный код: EMS 135, E004, 3/2")},singleLine=true,modifier=Modifier.fillMaxWidth())
                        if(exactCode.isNotBlank()){
                            val hits=remember(exactCode,ecuPart,system,families){ScaniaWorkshopScope.candidates(exactCode,ecuPart,system,families)}
                            Text("Точных совпадений по номеру, коду и системе (до дополнительных фильтров): "+hits.size)
                            if(hits.size>1)Text("Несколько вариантов. Выберите семейство только после сверки ЭБУ и ПО.")
                        }
                        if(ecuPart.isNotBlank()||exactCode.isNotBlank())TextButton(onClick={ecuPart="";exactCode="";resetFamily()}){Text("Сбросить номер и код")}
                    }
                }
                if(volvoBrowsing){
                    Row{Checkbox(volvoOnly,{volvoOnly=it;resetFamily()});Text("Только справочники Volvo")}
                    Text("Справочники без модельной ссылки — кандидаты для ручного выбора по маркировке ЭБУ. Дизельные, электрические и региональные версии не взаимозаменяемы.",style=MaterialTheme.typography.bodySmall)
                    OutlinedTextField(exactCode,{exactCode=it.take(100);familyPage=0},label={Text("Полный код во всех справочниках")},singleLine=true,modifier=Modifier.fillMaxWidth())
                    if(exactCode.isNotBlank())Text("Поиск точного кода с подтипом; совпадения разных блоков показываются отдельно. Код не подтверждает применимость.",style=MaterialTheme.typography.bodySmall)
                }
            }else Text("Прицеп: "+listOfNotNull(maker,model).joinToString(" · ").ifBlank{"модель не выбрана"}+". Точной привязки нет. Выберите справочник по маркировке ABS/EBS или вспомогательного блока, не по марке прицепа.")
            OutlinedTextField(query,{query=it.take(100);familyPage=0},label={Text("Блок, код или описание (необязательно)")},singleLine=true,modifier=Modifier.fillMaxWidth())
            val filtered=remember(families,system,query,onlyLinked,linked,onlyBrand,brandCandidates,scaniaOnly,ecuPart,exactCode,volvoBrowsing,volvoOnly,modelBrowsing,showAllFamilies){
                val pool=if(volvoBrowsing&&volvoOnly)MiniModelWorkshopIndex.volvoFamilies(families) else families
                pool.filter{f->
                    (kind==VehicleKind.TRAILER||system==TruckSystem.UNKNOWN||f.system==system)&&
                    (!modelBrowsing||MiniModelWorkshopIndex.inVehicleScope(f,linked,brandCandidates,showAllFamilies))&&
                    (!onlyLinked||f.key in linked)&&(!onlyBrand||f.key in brandCandidates)&&(miniReferenceTitleMatches(f.title,query)||MiniModelWorkshopIndex.searchRows(f,query).isNotEmpty())&&
                    (!scaniaOnly||ScaniaWorkshopScope.isScania(f))&&
                    (!scaniaOnly||ecuPart.isBlank()||ScaniaWorkshopScope.matchesPart(f,ecuPart))&&
                    (!scaniaOnly||exactCode.isBlank()||ScaniaWorkshopScope.exactRows(f,exactCode).isNotEmpty())&&
                    (!volvoBrowsing||exactCode.isBlank()||MiniModelWorkshopIndex.exactCodeRows(f,exactCode).isNotEmpty())
                }.sortedWith(compareByDescending<MiniWorkshopFamily>{it.key in linked}.thenByDescending{it.key in brandCandidates}.thenBy{it.title})
            }
            Text("Справочников: "+filtered.size+" · записей: "+filtered.sumOf{it.rows.size})
            if(filtered.isEmpty()){
                if(families.isEmpty())MiniEmptyState("Справочник пока не наполнен","Для этого типа техники нет встроенных справочников.")
                else {
                    Text("Нет совпадений. Отсутствие записи не означает отсутствие неисправности.")
                    TextButton(onClick={query="";system=TruckSystem.UNKNOWN;onlyLinked=false;onlyBrand=false;ecuPart="";exactCode="";scaniaOnly=false;volvoOnly=false;showAllFamilies=true;resetFamily()}){Text("Сбросить фильтры и показать все справочники")}
                }
            }
            filtered.drop(familyPage*12).take(12).forEach{f->
                OutlinedCard(onClick={
                    chosen=f
                    technicalSection=null
                    selected=when {
                        volvoBrowsing -> MiniModelWorkshopIndex.exactCodeRows(f,exactCode).singleOrNull()
                        scaniaOnly&&exactCode.isNotBlank() -> ScaniaWorkshopScope.exactRows(f,exactCode).singleOrNull()
                        else -> null
                    }
                    codeQuery=if(volvoBrowsing&&exactCode.isNotBlank())exactCode else if(query.isNotBlank()&&!miniReferenceTitleMatches(f.title,query))query else "";page=0
                },modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                        Text(f.title,style=MaterialTheme.typography.titleSmall)
                        Text(f.rows.size.toString()+" записей · "+if(f.key in linked)"Есть модельная ссылка" else if(f.key in brandCandidates)"Кандидат марки/агрегата — сверить ЭБУ" else "Отдельный справочник, применимость проверить",style=MaterialTheme.typography.bodySmall)
                        if(scaniaOnly&&ecuPart.isNotBlank()&&ScaniaWorkshopScope.matchesPart(f,ecuPart))Text("Совпадает номер в источнике; ПО не проверено",style=MaterialTheme.typography.bodySmall)
                        if(scaniaOnly&&exactCode.isNotBlank())ScaniaWorkshopScope.exactRows(f,exactCode).forEach{row->Text(row.code+" · "+row.description,style=MaterialTheme.typography.bodySmall)}
                        if(volvoBrowsing&&exactCode.isNotBlank()){
                            MiniModelWorkshopIndex.exactCodeRows(f,exactCode).forEach{hit->
                                Text(hit.code+" · "+hit.description,style=MaterialTheme.typography.bodySmall)
                                Text(hit.scope,style=MaterialTheme.typography.bodySmall)
                            }
                        }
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

@Composable
private fun MiniWorkshopTechnicalContent(family:MiniWorkshopFamily,section:MiniTechnicalSection,onSelect:(TruckReferenceExportRow)->Unit){
    var query by remember{mutableStateOf("")}
    var page by remember(query){mutableIntStateOf(0)}
    val entries by produceState<List<MiniTechnicalEntry>?>(null,family,section){
        value=withContext(Dispatchers.Default){MiniWorkshopTechnicalIndex.build(family.rows,section)}
    }
    Text(family.title,style=MaterialTheme.typography.titleMedium)
    Text("Сведения из существующих ремонтных карточек. Сверьте исполнение ЭБУ и исходную схему; наличие записи не означает проверенную распиновку.",style=MaterialTheme.typography.bodySmall)
    val loaded=entries
    if(loaded==null){
        MiniLoadingLine()
        return
    }
    OutlinedTextField(query,{query=it.take(100)},label={Text("Датчик, контакт, провод или описание")},singleLine=true,modifier=Modifier.fillMaxWidth())
    val visible=remember(loaded,query){MiniWorkshopTechnicalIndex.search(loaded,query)}
    Text("Записей: "+visible.size+" из "+loaded.size)
    if(loaded.isEmpty())MiniEmptyState("Раздел пока не наполнен","Выберите другой раздел. Неизвестные значения не подставляются.")
    else if(visible.isEmpty()){
        MiniEmptyState("Сведения не найдены","Измените запрос или выберите другой раздел.")
        TextButton(onClick={query=""}){Text("Очистить поиск")}
    }
    visible.drop(page*12).take(12).forEach{entry->
        OutlinedCard(onClick={onSelect(entry.row)},modifier=Modifier.fillMaxWidth()){
            Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                Text(entry.row.description,style=MaterialTheme.typography.titleSmall)
                Text(entry.facts.joinToString("\n"),style=MaterialTheme.typography.bodySmall)
                Text(entry.row.code,style=MaterialTheme.typography.labelSmall)
            }
        }
    }
    MiniReferencePager(page,visible.size,12){page=it}
}
