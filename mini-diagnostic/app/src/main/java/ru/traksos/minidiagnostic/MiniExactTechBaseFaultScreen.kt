package ru.traksos.minidiagnostic

import android.content.Context
import android.content.SharedPreferences
import android.net.ConnectivityManager
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.withContext

@Composable
internal fun MiniExactTechBaseFaultButton(code:MiniImportedFaultCode){
    var open by remember(code){mutableStateOf(false)}
    OutlinedButton(onClick={open=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)
        .testTag("traksos_mini_open_exact_techbase")){
        Text("Точная карточка ТехБазы")
    }
    if(open)MiniExactTechBaseFaultScreen(code){open=false}
}

@Composable
private fun MiniExactTechBaseFaultScreen(code:MiniImportedFaultCode,onClose:()->Unit){
    val context=LocalContext.current
    val cm=remember(context){context.getSystemService(ConnectivityManager::class.java)}
    val preferences=remember(context){context.getSharedPreferences("mini_private_history_v1",Context.MODE_PRIVATE)}
    var accountGeneration by remember{mutableIntStateOf(0)}
    var now by remember{mutableLongStateOf(System.currentTimeMillis())}
    DisposableEffect(preferences){
        val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,name->
            if(name==null||name in setOf("account","key","expiry"))++accountGeneration
        }
        preferences.registerOnSharedPreferenceChangeListener(listener)
        onDispose{preferences.unregisterOnSharedPreferenceChangeListener(listener)}
    }
    LaunchedEffect(context){while(true){now=System.currentTimeMillis();delay(1000)}}
    val allowed=MiniPrivateHistory.linked(context)&&MiniPrivateHistory.expiry(context)>now
    key(accountGeneration,allowed,code){
        var query by remember{mutableStateOf(MiniDtcQuery(bySpn=false,value=code.code,filterVehicle=true))}
        var ecu by remember{mutableStateOf("")}
        var attempt by remember{mutableIntStateOf(0)}
        var pending by remember{mutableStateOf<MiniExactFaultScope?>(null)}
        var card by remember{mutableStateOf<MiniSharedTechBaseMaterial?>(null)}
        var busy by remember{mutableStateOf(false)}
        var cached by remember{mutableStateOf(false)}
        var recheckOnConnect by remember{mutableStateOf(false)}
        var online by remember(cm){mutableStateOf(miniHasServerNetwork(cm))}
        var notice by remember{mutableStateOf("")}
        val scoped=MiniExactFaultScope(query,code.protocol,ecu)
        fun reset(){
            pending=null;card=null;busy=false;cached=false;recheckOnConnect=false;notice=""
        }
        fun update(value:MiniDtcQuery){
            reset();query=value
        }
        LaunchedEffect(cm){miniSharedNetworkChanges(cm).collect{online=it}}
        LaunchedEffect(online,recheckOnConnect,busy){
            if(online&&recheckOnConnect&&!busy&&pending!=null&&allowed){
                recheckOnConnect=false;card=null;cached=false;busy=true;notice="";++attempt
            }
        }
        LaunchedEffect(pending,attempt){
            val lookup=pending ?: return@LaunchedEffect
            if(!allowed)return@LaunchedEffect
            val observedAttempt=attempt
            val network=miniHasServerNetwork(cm)
            try {
                val found=withContext(Dispatchers.IO){MiniPrivateHistory.exactTechBaseFault(context,lookup,network)}
                card=found
                cached=!network&&found!=null
                recheckOnConnect=!network
                if(found==null)notice=if(network)
                    "Для точного сочетания машины, ЭБУ и кода нет одной подтверждённой карточки."
                else "Нет сети и сохранённой карточки для этого сочетания."
            }catch(e:CancellationException){throw e}
            catch(e:Exception){notice=miniSharedFailureText((e as? MiniPrivateHistory.MiniHttpFailure)?.status)}
            finally{if(attempt==observedAttempt&&pending==lookup)busy=false}
        }
        MiniReferenceScreen("Карточка ТехБазы",onClose,Modifier.testTag("traksos_mini_exact_techbase")){
            Text(code.protocol+" · "+code.code,style=MaterialTheme.typography.titleMedium)
            Text("Укажите машину и ЭБУ из записи. Импорт сам не подтверждает, на какой машине сделана запись.")
            if(!allowed)Text("Для закрытых карточек нужна действующая подписка мастера.")
            else{
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    FilterChip(query.kind=="truck",{update(query.copy(kind="truck"))},{Text("Грузовик")})
                    FilterChip(query.kind=="trailer",{update(query.copy(kind="trailer"))},{Text("Прицеп")})
                }
                OutlinedTextField(query.make,{update(query.copy(make=miniDtcRetainInvalidInput(it)))},
                    label={Text("Марка")},singleLine=true,modifier=Modifier.fillMaxWidth())
                OutlinedTextField(query.model,{update(query.copy(model=miniDtcRetainInvalidInput(it)))},
                    label={Text("Точная модель")},singleLine=true,modifier=Modifier.fillMaxWidth())
                OutlinedTextField(query.year,{update(query.copy(year=miniDtcRetainInvalidInput(it)))},
                    label={Text("Год · обязательно")},isError=!query.yearInputValid(),singleLine=true,modifier=Modifier.fillMaxWidth())
                OutlinedTextField(ecu,{reset();ecu=miniDtcRetainInvalidInput(it)},
                    label={Text("ЭБУ · точное обозначение")},singleLine=true,modifier=Modifier.fillMaxWidth())
                OutlinedTextField(query.generation,{update(query.copy(generation=miniDtcRetainInvalidInput(it)))},
                    label={Text("Поколение, если известно")},singleLine=true,modifier=Modifier.fillMaxWidth())
                OutlinedTextField(query.variant,{update(query.copy(variant=miniDtcRetainInvalidInput(it)))},
                    label={Text("Вариант ЭБУ, если известен")},singleLine=true,modifier=Modifier.fillMaxWidth())
                Button(onClick={reset();busy=true;pending=scoped;++attempt},enabled=scoped.valid()&&!busy,
                    modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("traksos_mini_exact_techbase_find")){
                    Text("Открыть карточку")
                }
                if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
                if(cached)Text("Офлайн-копия · актуальность не проверена",style=MaterialTheme.typography.bodySmall)
                card?.let{MiniTechBaseMaterialDetails(it)}
            }
            if(notice.isNotEmpty())Text(notice)
            OutlinedButton(onClick={
                    MiniExactFaultCache.clear(context);reset();notice="Кэш карточек очищен. История и настройки не изменены."
                },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("traksos_mini_exact_techbase_clear")){
                Text("Очистить кэш")
            }
        }
    }
}
