package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun MiniRepairDownloadPanel(enabled:Boolean){
    if(!BuildConfig.MINI_PILOT_BUILD)return
    val c=LocalContext.current
    val scope=rememberCoroutineScope()
    var data by remember{mutableStateOf<MiniRepairDownloaded?>(null)}
    var token by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    var note by remember{mutableStateOf("")}
    var open by remember{mutableStateOf(false)}
    LaunchedEffect(Unit){data=withContext(Dispatchers.IO){MiniRepairDownload.read(c)}}
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Обновление технической базы",style=MaterialTheme.typography.titleMedium)
            Text(data?.let{"Пакет "+it.release.version+" · "+it.rows.length()+" записей"}?:"Встроенная база доступна без интернета")
            if(!MiniRepairDownload.enabled())Text("Канал подписанных справочников не настроен в этой сборке.")
            else{
                Text("Ключ только для загрузки пилотного справочника. Не активирует приложение и не отправляет историю.")
                OutlinedTextField(token,{if(it.length<=64)token=it},label={Text("Ключ загрузки")},singleLine=true,
                    visualTransformation=PasswordVisualTransformation(),enabled=!busy,modifier=Modifier.fillMaxWidth())
                Button(onClick={
                    val key=token;token="";busy=true;note=""
                    scope.launch{try{
                        note=withContext(Dispatchers.IO){MiniRepairDownload.update(c,key)}
                        data=withContext(Dispatchers.IO){MiniRepairDownload.read(c)}
                    }catch(e:CancellationException){throw e}
                    catch(_:Exception){note="Пакет не установлен. Проверьте ключ, сеть и подпись; прежняя база сохранена."}
                    finally{busy=false}}
                },enabled=enabled&&!busy&&token.matches(Regex("[a-f0-9]{64}")),modifier=Modifier.fillMaxWidth()){Text("Обновить справочник")}
            }
            if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
            if(note.isNotEmpty())Text(note)
            if(data!=null)OutlinedButton(onClick={open=true},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Открыть загруженную базу")}
        }
    }
    if(open)data?.let{DownloadedRepairLookup(it){open=false}}
}
@Composable
private fun DownloadedRepairLookup(data:MiniRepairDownloaded,onClose:()->Unit){
    var family by remember{mutableStateOf("")}
    var code by remember{mutableStateOf("")}
    var matches by remember{mutableStateOf<List<org.json.JSONObject>>(emptyList())}
    var searched by remember{mutableStateOf(false)}
    var busy by remember{mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    AlertDialog(onDismissRequest=onClose,title={Text("Загруженная база · "+data.release.version)},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Исследовательская справка. Точный код и семейство обязательны; не подтверждает неисправность или применимость.")
            OutlinedTextField(family,{if(it.length<=128)family=it},label={Text("Семейство, например trailer:HALDEX_GEN2_INFO1")},singleLine=true)
            OutlinedTextField(code,{if(it.length<=64)code=it},label={Text("Точный код")},singleLine=true)
            Button(onClick={
                val f=family.trim();val k=code.trim();busy=true;searched=false
                scope.launch{
                    try{matches=withContext(Dispatchers.Default){
                        buildList{for(i in 0 until data.rows.length()){
                            val row=data.rows.getJSONObject(i)
                            if(row.getString("family")==f&&row.getString("code")==k)add(row)
                        }}
                    };searched=true}finally{busy=false}
                }
            },enabled=!busy&&family.isNotBlank()&&code.isNotBlank()){Text("Найти")}
            if(searched&&matches.isEmpty())Text("Нет точного совпадения.")
            matches.take(25).forEach{row->
                val h=row.optJSONObject("repair")
                val repair=h?.let{
                    fun strings(field:String)=it.getJSONArray(field).let{a->List(a.length()){i->a.getString(i)}}
                    MiniRepairReference(it.getString("scope"),it.getString("location"),strings("checks"),strings("measurements"),
                        if(it.isNull("wiring"))null else it.getString("wiring"),emptyList(),it.getBoolean("originalPageReviewed"))
                }
                MiniExpandedFaultCard(MiniFaultHelp(row.getString("code"),row.getString("family"),row.getString("description"),
                    "Справочная запись из подписанного пилотного пакета.","Сверьте установленный ЭБУ и заводское руководство.",
                    row.getString("source"),"Исследовательская справка · "+row.getString("format")),repair=repair)
            }
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
