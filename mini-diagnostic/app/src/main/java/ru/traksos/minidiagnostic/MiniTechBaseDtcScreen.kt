package ru.traksos.minidiagnostic

import android.content.Context
import android.content.SharedPreferences
import android.net.ConnectivityManager
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.withContext

@OptIn(ExperimentalComposeUiApi::class)
@Composable
internal fun MiniTechBaseDtcScreen(onClose:()->Unit){
    val context=LocalContext.current
    val cm=remember(context){context.getSystemService(ConnectivityManager::class.java)}
    val prefs=remember(context){context.getSharedPreferences("mini_private_history_v1",Context.MODE_PRIVATE)}
    var online by remember(cm){mutableStateOf(miniHasServerNetwork(cm))}
    var accountGeneration by remember{mutableIntStateOf(0)}
    var now by remember{mutableLongStateOf(System.currentTimeMillis())}
    var query by remember{mutableStateOf(MiniDtcQuery())}
    DisposableEffect(prefs){
        val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,key->
            if(key==null||key=="key"||key=="account"||key=="expiry"){++accountGeneration;query=MiniDtcQuery()}
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose{prefs.unregisterOnSharedPreferenceChangeListener(listener)}
    }
    LaunchedEffect(cm){miniSharedNetworkChanges(cm).collect{online=it}}
    LaunchedEffect(cm){while(true){now=System.currentTimeMillis();online=miniHasServerNetwork(cm);delay(1000)}}
    val active=miniSharedCanShow(online,MiniPrivateHistory.linked(context),MiniPrivateHistory.expiry(context),now)
    key(active,accountGeneration){
        var requested by remember{mutableStateOf<MiniDtcQuery?>(null)}
        var page by remember{mutableIntStateOf(1)}
        var count by remember{mutableIntStateOf(0)}
        var results by remember{mutableStateOf<MiniDtcResults?>(null)}
        var detail by remember{mutableStateOf<MiniSharedTechBaseMaterial?>(null)}
        var choice by remember{mutableStateOf<MiniDtcLink?>(null)}
        var error by remember{mutableStateOf("")}
        fun change(value:MiniDtcQuery){query=value;requested=null;results=null;error="";page=1}
        fun search(at:Int){results=null;error="";page=at;requested=query;++count}
        LaunchedEffect(requested,page,count){
            val q=requested
            if(!active||q==null)return@LaunchedEffect
            try{results=withContext(Dispatchers.IO){MiniPrivateHistory.sharedTechBaseCodes(context,q,page)}}
            catch(e:CancellationException){throw e}
            catch(e:Exception){error=miniSharedFailureText((e as? MiniPrivateHistory.MiniHttpFailure)?.status)}
        }
        LaunchedEffect(choice){
            detail=null
            val selected=choice
            if(!active||selected==null)return@LaunchedEffect
            try{detail=withContext(Dispatchers.IO){MiniPrivateHistory.sharedTechBaseCodeMaterial(context,selected.id,selected.version)}}
            catch(e:CancellationException){throw e}
            catch(e:Exception){error=miniSharedFailureText((e as? MiniPrivateHistory.MiniHttpFailure)?.status)}
        }
        MiniReferenceScreen(if(choice==null)"Поиск кодов ТехБазы" else "Карточка ТехБазы",{
            if(choice!=null){choice=null;detail=null;error=""}else onClose()
        },Modifier.testTag("traksos_mini_dtc_catalog").semantics{testTagsAsResourceId=true}){
            if(!online)Text("Нет сети. Краткие расшифровки доступны в офлайн-справочнике.")
            else if(!active)Text("Для поиска по общей ТехБазе нужна действующая подписка мастера.")
            else if(choice!=null){
                if(error.isNotEmpty())Text(error,color=MaterialTheme.colorScheme.error)
                else if(detail?.id==choice?.id)detail?.let{MiniTechBaseMaterialDetails(it)}
                else LinearProgressIndicator(Modifier.fillMaxWidth())
            }else{
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    FilterChip(query.bySpn,{change(query.copy(bySpn=true,value="",fmi=""))},{Text("SPN/FMI")})
                    FilterChip(!query.bySpn,{change(query.copy(bySpn=false,value="",fmi=""))},{Text("Точный код")})
                }
                OutlinedTextField(query.value,{change(query.copy(value=it.take(if(query.bySpn)6 else 120)))},
                    label={Text(if(query.bySpn)"SPN" else "Код как в диагностике")},singleLine=true,
                    keyboardOptions=KeyboardOptions(keyboardType=if(query.bySpn)KeyboardType.Number else KeyboardType.Text),modifier=Modifier.fillMaxWidth().testTag("traksos_mini_dtc_query"))
                if(query.bySpn)OutlinedTextField(query.fmi,{change(query.copy(fmi=it.take(2)))},label={Text("FMI · необязательно")},
                    singleLine=true,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number),modifier=Modifier.fillMaxWidth().testTag("traksos_mini_dtc_fmi"))
                FilterChip(query.filterVehicle,{change(query.copy(filterVehicle=!query.filterVehicle))},{Text("Уточнить по машине")})
                if(query.filterVehicle){
                    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        FilterChip(query.kind=="truck",{change(query.copy(kind="truck"))},{Text("Грузовик")})
                        FilterChip(query.kind=="trailer",{change(query.copy(kind="trailer"))},{Text("Прицеп")})
                    }
                    OutlinedTextField(query.make,{change(query.copy(make=it.take(120)))},label={Text("Марка")},singleLine=true,modifier=Modifier.fillMaxWidth())
                    OutlinedTextField(query.model,{change(query.copy(model=it.take(120)))},label={Text("Точная модель")},singleLine=true,modifier=Modifier.fillMaxWidth())
                    OutlinedTextField(query.year,{change(query.copy(year=it.take(4)))},label={Text("Год · необязательно")},singleLine=true,
                        keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number),modifier=Modifier.fillMaxWidth())
                }
                Button(onClick={search(1)},enabled=query.valid(),modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Найти")}
                if(error.isNotEmpty())Text(error,color=MaterialTheme.colorScheme.error)
                else if(requested!=null&&results==null)LinearProgressIndicator(Modifier.fillMaxWidth())
                results?.let{found->
                    if(found.items.isEmpty())Text("По указанному запросу ничего не найдено.")
                    else{
                        Text("Варианты: "+found.total+". Проверьте протокол и ЭБУ.")
                        found.items.forEach{item->
                            OutlinedCard(Modifier.fillMaxWidth()){
                                Column(Modifier.padding(12.dp)){
                                    Text(item.code+" · "+item.protocol+" · "+item.ecu.ifBlank{"ЭБУ не указан"},style=MaterialTheme.typography.titleMedium)
                                    Text(item.make+" · "+item.title)
                                    if(item.links.isEmpty())Text("Подробная карта не привязана к этому запросу.",style=MaterialTheme.typography.bodySmall)
                                    item.links.forEach{link->
                                        OutlinedButton(onClick={choice=link;detail=null;error=""},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(link.title)}
                                    }
                                }
                            }
                        }
                    }
                    if(page>1||found.hasMore){
                        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                            OutlinedButton(onClick={search(page-1)},enabled=page>1,modifier=Modifier.weight(1f)){Text("Назад")}
                            OutlinedButton(onClick={search(page+1)},enabled=found.hasMore,modifier=Modifier.weight(1f)){Text("Далее")}
                        }
                    }
                }
            }
        }
    }
}
