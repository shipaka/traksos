package ru.traksos.minidiagnostic

import android.content.Context
import android.content.SharedPreferences
import android.webkit.WebView
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.*

@Composable
internal fun MiniSharedTechBaseScreen(maker:String,selectedModel:String,onBack:()->Unit){
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var model by remember{mutableStateOf(selectedModel)}
    var ecu by remember{mutableStateOf("")}
    var code by remember{mutableStateOf("")}
    var result by remember{mutableStateOf<MiniSharedTechBaseMaterial?>(null)}
    var pending by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf("")}
    var generation by remember{mutableIntStateOf(0)}
    var job by remember{mutableStateOf<Job?>(null)}
    fun invalidate(){generation++;job?.cancel();result=null;pending=false;error=""}
    val prefs=remember(context){context.getSharedPreferences("mini_private_history_v1",Context.MODE_PRIVATE)}
    DisposableEffect(prefs){
        val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,key->
            if(key==null||key=="key"||key=="account"||key=="expiry")invalidate()
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose{prefs.unregisterOnSharedPreferenceChangeListener(listener);job?.cancel()}
    }
    LaunchedEffect(Unit){
        while(true){
            if(result!=null&&MiniPrivateHistory.expiry(context)<=System.currentTimeMillis())invalidate()
            delay(1000)
        }
    }
    MiniReferenceScreen("Код в общей ТехБазе",onBack){
        Text(maker,style=MaterialTheme.typography.titleLarge)
        Text("Требуются точная модель из каталога, обозначение ЭБУ и исходный код. Без сети воспользуйтесь кратким офлайн-справочником.")
        OutlinedTextField(model,{invalidate();model=it.take(64)},label={Text("Модель из ТехБазы")},singleLine=true,modifier=Modifier.fillMaxWidth())
        OutlinedTextField(ecu,{invalidate();ecu=it.take(12)},label={Text("ЭБУ, например A16")},singleLine=true,modifier=Modifier.fillMaxWidth())
        OutlinedTextField(code,{invalidate();code=it.take(12)},label={Text("Точный код")},singleLine=true,modifier=Modifier.fillMaxWidth())
        val active=MiniPrivateHistory.linked(context)&&MiniPrivateHistory.expiry(context)>System.currentTimeMillis()
        if(!active)Text("Для подробностей нужна действующая подписка мастера.")
        Button(enabled=active&&!pending&&model.isNotBlank()&&MiniSharedTechBaseMaterialRules.ecu.matches(ecu.trim())&&MiniSharedTechBaseMaterialRules.code.matches(code.trim()),
            onClick={
                invalidate();pending=true
                val ticket=generation
                val vehicle=model.trim()
                val block=ecu.trim()
                val dtc=code.trim()
                job=scope.launch{
                    try{
                        val item=withContext(Dispatchers.IO){MiniPrivateHistory.sharedTechBaseFault(context,maker,vehicle,block,dtc)}
                        if(ticket==generation)result=item
                    }catch(e:CancellationException){throw e}
                    catch(_:Exception){if(ticket==generation)error="Подробности не получены. Сверьте модель, ЭБУ и код, проверьте сеть и подписку."}
                    finally{if(ticket==generation)pending=false}
                }
            },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Загрузить из ТехБазы")}
        if(pending)LinearProgressIndicator(Modifier.fillMaxWidth())
        if(error.isNotEmpty())Text(error,color=MaterialTheme.colorScheme.error)
        result?.let{item->
            Text(item.title,style=MaterialTheme.typography.titleLarge)
            Text("Версия "+item.version,style=MaterialTheme.typography.labelMedium)
            Text(item.warning)
            if(item.svg.isEmpty())Text("Рисунок этой версии недоступен. Ниже только ориентиры и проверки.")
            else item.svg.forEachIndexed{index,vector->key(item.id,index){SharedServerVector(vector)}}
            item.labels.forEach{Text(it,style=MaterialTheme.typography.bodyMedium)}
            Text(item.caption,style=MaterialTheme.typography.bodySmall)
            listOf("Назначение","Где искать","Сигналы","Что проверить").zip(item.notes).forEach{(label,value)->
                Text(label,style=MaterialTheme.typography.titleMedium)
                Text(value)
            }
        }
    }
}

@Suppress("SetJavaScriptEnabled")
@Composable
private fun SharedServerVector(svg:String){
    val context=LocalContext.current
    val view=remember(context,svg){
        WebView(context).apply{
            settings.javaScriptEnabled=false
            settings.allowFileAccess=false
            settings.allowContentAccess=false
            settings.blockNetworkLoads=true
            settings.domStorageEnabled=false
            settings.builtInZoomControls=true
            settings.displayZoomControls=false
            contentDescription="Иллюстрация из ТехБазы"
            loadDataWithBaseURL(null,"""<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>body{margin:0;background:#101d2e}svg{display:block;width:100%;height:auto}</style>$svg""","text/html","UTF-8",null)
        }
    }
    DisposableEffect(view){onDispose{view.stopLoading();view.destroy()}}
    AndroidView(factory={view},modifier=Modifier.fillMaxWidth().height(226.dp))
}
