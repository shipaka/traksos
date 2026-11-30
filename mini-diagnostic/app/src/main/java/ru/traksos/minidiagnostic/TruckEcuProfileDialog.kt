package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun TruckEcuProfileDialog(maker: String, family: String, onClose: () -> Unit) {
    var year by remember { mutableStateOf("") }
    var generation by remember { mutableStateOf("") }
    var system by remember { mutableStateOf(TruckSystem.UNKNOWN) }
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
    AlertDialog(onDismissRequest=onClose,title={ Text("Профиль ЭБУ грузовика") },text={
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
            ProfileField("Артикул ЭБУ",part,{part=it})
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
            Text("Только локальная проверка заполненности. Ввод не сохраняется. Не вводите VIN, серийный номер VCI или персональные данные. Чтение ЭБУ выключено.")
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}

@Composable
private fun ProfileField(label: String, value: String, onChange: (String)->Unit) {
    OutlinedTextField(value,{if(it.length<=96) onChange(it)},label={Text(label)},
        singleLine=true,modifier=Modifier.fillMaxWidth())
}
