package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun TruckBulletinDialog(onClose:()->Unit) {
    var family by remember { mutableStateOf<BulletinFamily?>(null) }
    var input by remember { mutableStateOf("") }
    val selected=family
    MiniReferenceScreen("Коды из технических документов",onClose){
            Text("Справочные данные разделены по семейству, рынку и формату кода. Выбор марки не подтверждает применимость.")
            MiniReferenceFamilyPicker(BulletinFamily.entries,selected,{it.title}){option->
                if(family!=option){family=option;input=""}
            }
            if(selected!=null) {
                Text(selected.scope)
                Text("Форматы записей: "+TruckBulletinCatalog.entries.filter { it.family==selected }.joinToString(", ") { it.code })
                OutlinedTextField(input,{if(it.length<=64)input=it},label={Text("Полный код из отчёта")},singleLine=true)
                if(input.isNotBlank()) {
                    val hit=TruckBulletinCatalog.lookup(selected,input)
                    val downloadKey=MiniRepairKey.bulletin(selected,hit?.code?:input.trim())
                    if(hit==null){Text("Точного совпадения во встроенной базе нет.");MiniDownloadedRepairSupplement(downloadKey,null)}
                    else MiniExpandedFaultCard(MiniFaultHelp(hit.code,selected.title,hit.description,
                        "Результат из выбранного справочника; причина поломки ещё не подтверждена.",
                        "Сверьте установленный блок и исходный документ, сохраните отчёт.",
                        hit.source,"Ручной поиск · статус не установлен"),
                        repair=MiniFullRepairCatalog.bulletin(selected,hit.code),downloadedKey=downloadKey)
                }
            }
            Text("Справка не подтверждает причину поломки, совместимость Autocom или необходимость замены детали. Команды не отправляются.")
    }
}
