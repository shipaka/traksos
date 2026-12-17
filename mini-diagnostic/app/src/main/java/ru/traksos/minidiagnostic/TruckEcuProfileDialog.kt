package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp

@Composable
fun TruckEcuProfileDialog(maker: String, family: String, initialSystem: TruckSystem = TruckSystem.UNKNOWN, onClose: () -> Unit) {
    val context=LocalContext.current
    val store=remember(context){TruckResearchStore(context)}
    var gaps by remember { mutableStateOf(store.read()) }
    var reason by remember { mutableStateOf(TruckResearchReason.NO_PROFILE) }
    var saved by remember { mutableStateOf("") }
    var history by remember { mutableStateOf(false) }
    var year by remember { mutableStateOf("") }
    var generation by remember { mutableStateOf("") }
    var system by remember(initialSystem) { mutableStateOf(initialSystem) }
    var protocol by remember { mutableStateOf(TruckProtocolFamily.UNKNOWN) }
    var part by remember { mutableStateOf("") }
    var hardware by remember { mutableStateOf("") }
    var software by remember { mutableStateOf("") }
    var adapter by remember { mutableStateOf("") }
    var firmware by remember { mutableStateOf("") }
    var cable by remember { mutableStateOf("") }
    val key = TruckEcuProfileKey(TruckConfiguration(maker,family,year.toIntOrNull(),generation,system),
        part,hardware,software,adapter,firmware,cable,protocol)
    val status = TruckEcuProfiles().status(key)
    AlertDialog(onDismissRequest=onClose,title={MiniConnectionDialogTitle("Профиль ЭБУ грузовика")},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),
            verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text("$maker · $family")
            Text("Заполняйте по документации и маркировке. Год и поколение не определяют протокол автоматически.")
            TruckOemSourceIndex.find(maker)?.let { ref ->
                Text("Заводская документация: "+ref.title)
                Text(ref.url,style=MaterialTheme.typography.bodySmall)
                Text(ref.note,style=MaterialTheme.typography.bodySmall)
            }
            ProfileField("Год выпуска",year,{ if(it.length<=4 && it.all { c -> c in '0'..'9' }) year=it })
            ProfileField("Поколение / модификация",generation,{generation=it})
            Text("Система")
            TruckSystem.entries.forEach { s ->
                TextButton(onClick={system=s}) { Text((if(system==s) "✓ " else "")+s.title) }
            }
            val modelRefs = TruckFamilyReferenceCatalog.modelReferences(maker,family,system)
            val generalRefs = TruckFamilyReferenceCatalog.manufacturerReferences(maker,system)
            if (system != TruckSystem.UNKNOWN) {
                Text("Справочные семейства / наименования (не подтверждённые профили)")
                if (modelRefs.isEmpty() && generalRefs.isEmpty()) Text("Для выбранной системы пока нет справочных записей.")
                modelRefs.forEach { ref ->
                    Text(ref.name + " · " + ref.scope)
                    Text(ref.source,style=MaterialTheme.typography.bodySmall)
                }
                if (generalRefs.isNotEmpty()) Text("Сведения по производителю, без привязки к выбранной модели:")
                generalRefs.forEach { ref ->
                    Text(ref.name + " · " + ref.scope)
                    Text(ref.source,style=MaterialTheme.typography.bodySmall)
                }
            }
            val historic = TruckHistoricalScannerScope.find(maker,family,year.toIntOrNull(),system)
            if(historic.isNotEmpty()){
                Text("Исторический справочник Autocom · модельный год ${historic.first().modelYear}")
                historic.forEach { ref ->
                    Text(ref.displayLabel()+" · "+ref.connector,style=MaterialTheme.typography.bodySmall)
                    Text(ref.sourceUrl(),style=MaterialTheme.typography.bodySmall)
                }
                Text("Год выпуска не подтверждает модельный год. MID/обозначение системы — справка, не определение установленного ЭБУ, протокола или линии.",style=MaterialTheme.typography.bodySmall)
            }
            MazCandidateLookupContent(maker,family,system)
            ProfileField("Артикул ЭБУ",part,{part=it})
            if(part.isNotBlank()) {
                val matches=MiniPartCatalog.lookup(VehicleKind.TRUCK,part)
                if(matches.isEmpty())Text("Артикул не найден в справочнике.")
                else matches.forEach{PartReferenceContent(it)}
            }
            if(maker=="Scania"&&part.isNotBlank()){
                val candidates=remember(part,system){ScaniaWorkshopScope.familiesForPart(part).filter{system==TruckSystem.UNKNOWN||it.system==system}}
                Text("Справочники Scania по номеру ЭБУ: "+candidates.size)
                candidates.forEach{candidate->
                    Text(candidate.title+" · "+candidate.rows.size+" записей",style=MaterialTheme.typography.bodySmall)
                    candidate.rows.firstOrNull()?.let{Text(it.scope,style=MaterialTheme.typography.bodySmall)}
                }
                Text("Совпадение номера не подтверждает ПО, модель или возможность живой диагностики.")
            }
            ProfileField("Аппаратная ревизия ЭБУ",hardware,{hardware=it})
            ProfileField("Версия ПО ЭБУ",software,{software=it})
            ProfileField("Модель VCI",adapter,{adapter=it})
            ProfileField("Прошивка VCI",firmware,{firmware=it})
            ProfileField("Идентификатор проверяемого кабеля",cable,{cable=it})
            Text("Протокол по документации / записи")
            TruckProtocolFamily.entries.forEach { p ->
                TextButton(onClick={protocol=p}) { Text((if(protocol==p) "✓ " else "")+p.title) }
            }
            Text(when(status) {
                TruckProfileStatus.INCOMPLETE -> "Профиль неполный или неизвестны параметры."
                TruckProfileStatus.NOT_IN_CATALOG -> "Марка / семейство не найдены в каталоге."
                TruckProfileStatus.NO_EXACT_EVIDENCE -> "Нет подтверждённого профиля этой конфигурации."
                TruckProfileStatus.REFERENCE_MATCH -> "Найдена справочная запись; допуск к диагностике не выдан."
            })
            Text("Не вводите VIN, серийный номер VCI или персональные данные. Чтение ЭБУ выключено.")
            if(maker=="КамАЗ") Text("Справка по блинк-кодам Bosch EDC7UC31 Евро-3 доступна в разделе кодов из технических документов.")
            if(maker in setOf("Shacman","FAW","HOWO","SITRAK","Foton"))
                Text("Если двигатель действительно Weichai: каталог руководств WP10/WP12/WP13 — https://weichai.com.vn/en/maintenance-support. Не определяйте двигатель по марке автомобиля.")
            HorizontalDivider()
            Text("Журнал неизвестных конфигураций · ручная запись")
            TruckResearchReason.entries.forEach { item ->
                TextButton(onClick={reason=item;saved=""}) { Text((if(reason==item)"✓ " else "")+item.title) }
            }
            OutlinedButton(onClick={
                saved=runCatching { if(store.save(key,reason)) "Добавлено в локальный журнал" else "Лимит хранения" }
                    .getOrDefault("Некорректные поля")
                gaps=store.read()
            },enabled=status!=TruckProfileStatus.REFERENCE_MATCH,modifier=Modifier.fillMaxWidth()) { Text("Сохранить для исследования") }
            if(saved.isNotEmpty()) Text(saved)
            TextButton(onClick={history=!history}) { Text("Журнал ("+gaps.size+")") }
            if(history) {
                gaps.forEach { row ->
                    val k=row.key
                    Text(listOf(k.configuration.maker,k.configuration.family,k.configuration.system.title,k.ecuPart,
                        k.ecuHardware,k.ecuSoftware,k.adapterModel,k.adapterFirmware,k.cableId,k.protocol.title).filter { it.isNotBlank() }.joinToString(" · "))
                    Text(row.reason.title+" · записей: "+row.occurrences)
                }
                OutlinedButton(onClick={store.clear();gaps=emptyList();saved=""}) { Text("Очистить локальный журнал") }
            }
            Text("До 50 записей на телефоне. Не отправляются на сервер, не подтверждают фактический обмен с ЭБУ.")
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}

@Composable
private fun ProfileField(label: String, value: String, onChange: (String)->Unit) {
    OutlinedTextField(value,{if(it.length<=96) onChange(it)},label={Text(label)},
        singleLine=true,modifier=Modifier.fillMaxWidth())
}

