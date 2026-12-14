package ru.traksos.minidiagnostic

import android.content.SharedPreferences
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*

@Composable
internal fun MiniServerMaterialScreen(onBack:()->Unit){
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var material by remember{mutableStateOf<MiniServerMaterial?>(null)}
    var busy by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf("")}
    var generation by remember{mutableIntStateOf(0)}
    var accountChanged by remember{mutableStateOf(false)}
    var job by remember{mutableStateOf<Job?>(null)}
    val prefs=remember(context){context.getSharedPreferences("mini_private_history_v1",android.content.Context.MODE_PRIVATE)}
    // No remembered/saveable or disk copy of the technical material. Account changes invalidate in-flight reads.
    DisposableEffect(prefs){
        val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,key->
            if(key==null||key=="key"||key=="account"||key=="expiry"){
                generation++;material=null;job?.cancel();busy=false;accountChanged=true
            }
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose{prefs.unregisterOnSharedPreferenceChangeListener(listener);job?.cancel()}
    }
    LaunchedEffect(accountChanged){if(accountChanged)onBack()}
    LaunchedEffect(Unit){
        while(true){
            if(MiniPrivateHistory.expiry(context)<=System.currentTimeMillis()&&material!=null){
                generation++;material=null;error="Срок подписки истёк. Проверьте кабинет."
            }
            delay(1000)
        }
    }
    MiniReferenceScreen("ДЧ8167-1 · ТехБаза",onBack){
        Text("Серверный пилот · материал без кода ошибки",style=MaterialTheme.typography.titleMedium)
        Text("Не подтверждает комплектацию автомобиля. Для получения требуется подключение к интернету и профессиональный доступ.")
        val linked=MiniPrivateHistory.linked(context)
        val active=linked&&MiniPrivateHistory.expiry(context)>System.currentTimeMillis()
        if(!active)Text(if(linked)"Проверьте срок подписки в кабинете." else "Подключите кабинет по ключу подписки.")
        Button(enabled=active&&!busy&&!accountChanged,onClick={
            material=null;error="";busy=true
            val ticket=++generation
            job=scope.launch{
                try{
                    val received=withContext(Dispatchers.IO){MiniPrivateHistory.mazPressureMaterial(context)}
                    if(generation==ticket&&!accountChanged)material=received
                }catch(e:CancellationException){throw e}
                catch(_:Exception){if(generation==ticket)error="Не удалось получить материал. Проверьте сеть, подписку и профессиональный доступ. Локальная копия не используется."}
                finally{if(generation==ticket)busy=false}
            }
        },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
            Text(if(busy)"Получаем с сервера…" else if(material!=null)"Проверить и загрузить снова" else "Получить карточку с сервера")
        }
        if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
        if(error.isNotEmpty())Text(error,color=MaterialTheme.colorScheme.error)
        material?.let{m->
            Text(m.title,style=MaterialTheme.typography.titleLarge)
            Text("Версия "+m.version,style=MaterialTheme.typography.labelMedium)
            Text(m.warning)
            OutlinedCard(Modifier.fillMaxWidth()){
                Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    m.path.forEachIndexed{i,label->
                        Text((i+1).toString()+". "+label,style=MaterialTheme.typography.titleMedium)
                        if(i<2)HorizontalDivider()
                    }
                    Text(m.caption,style=MaterialTheme.typography.bodySmall)
                }
            }
            listOf("Назначение","Где искать","Сигналы","Что проверить").zip(m.notes).forEach{(label,value)->
                Text(label,style=MaterialTheme.typography.titleMedium)
                Text(value)
            }
        }
    }
}
