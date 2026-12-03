package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun TruckVendorDtcDialog(onClose:()->Unit) {
    var family by remember { mutableStateOf<TruckVendorFamily?>(null) }
    var bulletinOpen by remember { mutableStateOf(false) }
    var spn by remember { mutableStateOf("") }
    var fmi by remember { mutableStateOf("") }
    var sid by remember { mutableStateOf("") }
    val selected=family
    val needsSid=selected==TruckVendorFamily.WABCO_OPTIRIDE_12V
    val n=spn.toIntOrNull()?.takeIf { it in 0..524287 }
    val m=fmi.toIntOrNull()?.takeIf { it in 0..31 }
    val s=sid.toIntOrNull()?.takeIf { it in 0..255 }
    val ready=selected!=null && n!=null && m!=null && (!needsSid || s!=null)
    if(bulletinOpen) {
        TruckBulletinDialog { bulletinOpen=false }
        return
    }
    AlertDialog(onDismissRequest=onClose,title={Text("Справочник конкретного блока")},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),
            verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text("Выбирайте семейство только по маркировке и документации. Справочник не устанавливает личность ЭБУ.")
            OutlinedButton(onClick={bulletinOpen=true},modifier=Modifier.fillMaxWidth()) { Text("Коды из сервисных бюллетеней") }
            TruckVendorFamily.entries.forEach { option ->
                OutlinedButton(onClick={family=option;spn="";fmi="";sid=""},modifier=Modifier.fillMaxWidth()) {
                    Text((if(selected==option) "✓ " else "")+option.title)
                }
            }
            if(selected!=null) {
                Text(selected.scope)
                OutlinedTextField(spn,{if(it.length<=6 && it.all { c->c in '0'..'9' })spn=it},label={Text("SPN")},singleLine=true)
                OutlinedTextField(fmi,{if(it.length<=2 && it.all { c->c in '0'..'9' })fmi=it},label={Text("FMI")},singleLine=true)
                if(needsSid) OutlinedTextField(sid,{if(it.length<=3 && it.all { c->c in '0'..'9' })sid=it},
                    label={Text("SID из исходного отчёта")},singleLine=true)
                if(ready) {
                    val hit=TruckVendorDtcCatalog.lookup(selected,n!!,m!!,if(needsSid)s else null)
                    val downloadKey=MiniRepairKey.truck(selected,n!!,m!!,if(needsSid)s else null)
                    if(hit==null){Text("Точного сочетания нет во встроенном справочнике.");MiniDownloadedRepairSupplement(downloadKey,null)}
                    else {
                        val base=MiniFaultPresentation.j1939(n!!,m!!)
                        MiniExpandedFaultCard(base.copy(title=selected.title,meaning=hit.description,
                            plain="Это описание из выбранного справочника. Проверьте точную модель и ревизию блока; код не доказывает причину поломки.",
                            source=selected.scope+" Источник: "+selected.source,status="Ручной поиск · статус не установлен"),
                            repair=MiniFullRepairCatalog.truck(selected,n!!,m!!,if(needsSid)s else null),downloadedKey=downloadKey)
                    }
                } else Text("Введите полный код; не угадывайте недостающие поля.")
                Text("Источник: "+selected.source,style=MaterialTheme.typography.bodySmall)
            }
            Text("Для тормозов и пневмоподвески требуется проверка специалистом. Никаких команд ЭБУ, очистки или активации.")
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
