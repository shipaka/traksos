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
    val data by MiniRepairLocal.current.collectAsState()
    var saved by remember{mutableStateOf(false)}
    var rememberKey by remember{mutableStateOf(false)}
    var token by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    var note by remember{mutableStateOf("")}
    var open by remember{mutableStateOf(false)}
    var options by remember{mutableStateOf(false)}
    val autoPrefs=remember(c){MiniRepairAutoUpdate.prefs(c)}
    var autoRevision by remember{mutableIntStateOf(0)}
    DisposableEffect(autoPrefs){
        val listener=android.content.SharedPreferences.OnSharedPreferenceChangeListener{_,_->autoRevision++}
        autoPrefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose{autoPrefs.unregisterOnSharedPreferenceChangeListener(listener)}
    }
    val auto=remember(autoRevision){MiniRepairAutoUpdate.optedIn(c)}
    val wifi=remember(autoRevision){MiniRepairAutoUpdate.unmetered(c)}
    val autoStatus=remember(autoRevision){autoPrefs.getString("lastStatus","").orEmpty()}
    LaunchedEffect(Unit){withContext(Dispatchers.IO){MiniRepairLocal.refresh(c)};saved=withContext(Dispatchers.IO){MiniRepairCredential.read(c)!=null}}
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Обновление технической базы",style=MaterialTheme.typography.titleMedium,fontWeight=androidx.compose.ui.text.font.FontWeight.SemiBold)
            Text(data?.let{"Пакет "+it.release.version+" · "+it.rows.length()+" записей"}?:"Встроенная база доступна без интернета")
            if(!MiniRepairDownload.enabled())Text("Канал подписанных справочников не настроен в этой сборке.")
            else{
                TextButton(onClick={options=!options},enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                    Text(if(options)"Скрыть настройки загрузки" else "Настройки загрузки и ключ")
                }
                if(options||busy){
                Text("Ключ только для загрузки пилотного справочника. Не активирует приложение и не отправляет историю.")
                OutlinedTextField(token,{if(it.length<=64)token=it},label={Text("Ключ загрузки")},singleLine=true,
                    visualTransformation=PasswordVisualTransformation(),enabled=!busy,modifier=Modifier.fillMaxWidth())
                if(!saved)Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){Checkbox(checked=rememberKey,onCheckedChange={rememberKey=it},enabled=!busy);Text("Запомнить ключ на этом телефоне")}
                else Text("Ключ сохранён в защищённом хранилище.")
                Button(onClick={
                    val entered=token;val persist=rememberKey;token="";busy=true;note=""
                    scope.launch{try{
                        note=withContext(Dispatchers.IO){
                            val key=entered.takeIf{it.isNotBlank()}?:requireNotNull(MiniRepairCredential.read(c))
                            val result=MiniRepairLocal.update(c,key)
                            if(persist&&entered.isNotBlank()&&!MiniRepairCredential.save(c,key))result+" · ключ не сохранён" else result
                        }
                        saved=withContext(Dispatchers.IO){MiniRepairCredential.read(c)!=null}
                    }catch(e:CancellationException){throw e}
                    catch(_:Exception){note="Пакет не установлен. Проверьте ключ, сеть и подпись; прежняя база сохранена."}
                    finally{busy=false}}
                },enabled=enabled&&!busy&&(token.matches(Regex("[a-f0-9]{64}"))||(saved&&token.isEmpty())),modifier=Modifier.fillMaxWidth()){Text("Обновить справочник")}
                if(saved)TextButton(onClick={MiniRepairAutoUpdate.configure(c,false,wifi);busy=true;scope.launch{try{val ok=withContext(Dispatchers.IO){MiniRepairCredential.clear(c)};saved=withContext(Dispatchers.IO){MiniRepairCredential.read(c)!=null};note=if(ok)"Ключ удалён"else"Не удалось удалить ключ"}finally{busy=false}}},enabled=!busy){Text("Забыть ключ")}
                if(saved||auto){
                    HorizontalDivider()
                    Row(Modifier.fillMaxWidth(),verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                        Column(Modifier.weight(1f)){Text("Автоматически обновлять справочник");Text("Проверка примерно каждые 12 часов",style=MaterialTheme.typography.bodySmall)}
                        Switch(checked=auto,onCheckedChange={MiniRepairAutoUpdate.configure(c,it,wifi)},enabled=!busy&&(saved||auto))
                    }
                    if(auto){
                        Row(Modifier.fillMaxWidth(),verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                            Text("Только нетарифицируемая сеть (обычно Wi-Fi)",modifier=Modifier.weight(1f))
                            Switch(checked=wifi,onCheckedChange={MiniRepairAutoUpdate.configure(c,true,it)},enabled=!busy&&saved)
                        }
                        val label=when(autoStatus){
                            "CHECKED"->"Последняя проверка выполнена"
                            "UNAVAILABLE"->"Сервер или пакет недоступен. Справочник сохранён."
                            "KEY_REQUIRED"->"Требуется заново сохранить ключ загрузки."
                            else->"Проверка будет выполнена при подходящих условиях"
                        }
                        Text(label,style=MaterialTheme.typography.bodySmall)
                    }
                }
            }
            }
            if(busy)MiniLoadingLine()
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
    var error by remember{mutableStateOf("")}
    MiniScrollableDialog("Загруженная база · "+data.release.version,onClose,canClose=!busy,spacing=8){
            Text("Исследовательская справка. Точный код и семейство обязательны; не подтверждает неисправность или применимость.")
            OutlinedTextField(family,{if(it.length<=128){family=it;matches=emptyList();searched=false;error=""}},label={Text("Семейство, например trailer:HALDEX_GEN2_INFO1")},singleLine=true,enabled=!busy,modifier=Modifier.fillMaxWidth())
            OutlinedTextField(code,{if(it.length<=64){code=it;matches=emptyList();searched=false;error=""}},label={Text("Точный код")},singleLine=true,enabled=!busy,modifier=Modifier.fillMaxWidth())
            Button(onClick={
                val f=family.trim();val k=code.trim();busy=true;searched=false;matches=emptyList();error=""
                scope.launch{
                    try{matches=withContext(Dispatchers.Default){
                        buildList{for(i in 0 until data.rows.length()){
                            val row=data.rows.getJSONObject(i)
                            if(row.getString("family")==f&&row.getString("code")==k)add(row)
                        }}
                    };searched=true}
                    catch(e:kotlinx.coroutines.CancellationException){throw e}
                    catch(_:Exception){error="Не удалось прочитать загруженный справочник. Повторите поиск."}
                    finally{busy=false}
                }
            },enabled=!busy&&family.isNotBlank()&&code.isNotBlank(),modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(if(busy)"Поиск…" else "Найти")}
            if(busy)MiniLoadingLine()
            if(error.isNotEmpty())Text(error,color=MaterialTheme.colorScheme.error)
            if(searched&&matches.isEmpty())MiniEmptyState("Код не найден","Проверьте точное семейство и обозначение ошибки.")
            matches.take(25).forEach{row->
                val repair=MiniRepairLocal.help(row)
                MiniExpandedFaultCard(MiniFaultHelp(row.getString("code"),row.getString("family"),row.getString("description"),
                    "Справочная запись из подписанного пилотного пакета.","Сверьте установленный ЭБУ и заводское руководство.",
                    row.getString("source"),"Исследовательская справка · "+row.getString("format")),repair=repair)
            }
    }
}
