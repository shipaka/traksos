package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/** Separate from both the OEM and SAE J1939 results. Never auto-start after pairing. */
internal class MiniObdScreen {
    var visible by mutableStateOf(false)
    var source by mutableStateOf<MiniSelectedRead?>(null)
    var profile by mutableStateOf<MiniObdVehicle?>(null)
    var report by mutableStateOf("")
    fun open(vehicle:MiniSelectedRead?) {
        source=vehicle
        profile=vehicle?.let{MiniObdVehicle.offer(it)}
        report=""
        visible=true
    }
    fun close(){visible=false}
    fun accepts(value:MiniObdVehicle)=visible && value==profile &&
        (source==null || source?.let{MiniObdVehicle.offer(it)}==value)
}

@Composable
internal fun MiniObdCanDialog(screen:MiniObdScreen,available:Boolean,ready:Boolean,adapterKey:String?,
                              running:Boolean,connect:()->Unit,cancel:()->Unit,read:(MiniObdVehicle)->Unit) {
    val profile=screen.profile
    var confirmed by remember(profile,available,ready,adapterKey){mutableStateOf(false)}
    fun back(){
        if(profile!=null && screen.source==null){screen.profile=null;screen.report=""}
        else screen.close()
    }
    MiniScrollableDialog("OBD · двигатель и выбросы",{back()},canClose=!running,showConnection=false){
        if(profile==null){
            Text("Проверка по CAN 6/14",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            Text("Выберите исполнение. Это пробное чтение общих кодов двигателя. ABS, коробка и другие блоки отдельно не опрашиваются.")
            MiniObdVehicle.entries.filterNot{it==MiniObdVehicle.CA_PERMANENT || it==MiniObdVehicle.YMZ_AUTO || it==MiniObdVehicle.EU_HD_AUTO || it==MiniObdVehicle.EU_HD_250 || it==MiniObdVehicle.US_DIESEL || it==MiniObdVehicle.FIELD_AUTO || it==MiniObdVehicle.DIAGRAM_11_500 || it==MiniObdVehicle.DIAGRAM_250 || it==MiniObdVehicle.DIAGRAM_500}.forEach{item->
                MiniGuidedChoiceRow(item.title,available){screen.profile=item}
            }
        }else{
            Text(profile.title,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            screen.source?.let{Text(it.label,style=MaterialTheme.typography.bodyMedium)}
            if(screen.report.isNotEmpty()){
                Surface(color=MaterialTheme.colorScheme.surfaceVariant,shape=MaterialTheme.shapes.medium,
                    modifier=Modifier.fillMaxWidth()){
                    SelectionContainer{Text(screen.report,Modifier.padding(14.dp))}
                }
            }
            if(running){
                LinearProgressIndicator(Modifier.fillMaxWidth())
                OutlinedButton(onClick=cancel,modifier=Modifier.fillMaxWidth()){Text("Остановить чтение")}
            }else{
                Text(screen.source?.let{MiniObdApplications.find(it)}?.equipment ?: profile.check)
                profile.expected?.let{Text("Ожидается "+it.substringBefore('-')+" бит, "+it.substringAfter('-')+" кбит/с.",style=MaterialTheme.typography.bodySmall)}
                Text("Только прямая 16-контактная колодка и совместимый CDP+. Адаптер сам ищет протокол. Для чтения нужен ответ ISO 15765-4. Стирания ошибок нет.")
                Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
                if(!ready || adapterKey==null){
                    Button(onClick=connect,enabled=available,modifier=Modifier.fillMaxWidth()){
                        Text("Выбрать адаптер")
                    }
                }else{
                    Row(Modifier.fillMaxWidth()){
                        Checkbox(checked=confirmed,onCheckedChange={confirmed=it},enabled=available)
                        Text("Проверил исполнение, питание и кабель. На 6/14 есть OBD CAN. Разрешаю автопоиск CDP+.",Modifier.weight(1f).padding(top=8.dp))
                    }
                    Button(onClick={
                        if(confirmed && screen.accepts(profile)){confirmed=false;read(profile)}
                    },enabled=available && confirmed,modifier=Modifier.fillMaxWidth().heightIn(min=54.dp)){
                        Text(if(screen.report.isEmpty())"Прочитать ошибки OBD" else "Повторить чтение OBD")
                    }
                }
            }
        }
    }
}
