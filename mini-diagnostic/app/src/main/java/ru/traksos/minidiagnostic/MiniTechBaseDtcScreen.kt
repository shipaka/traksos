package ru.traksos.minidiagnostic

import android.content.Context
import android.content.SharedPreferences
import android.net.ConnectivityManager
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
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
internal fun MiniTechBaseDtcScreen(historySeed:MiniDtcHistorySeed?=null,onClose:()->Unit){
    val context=LocalContext.current
    val cm=remember(context){context.getSystemService(ConnectivityManager::class.java)}
    val prefs=remember(context){context.getSharedPreferences("mini_private_history_v1",Context.MODE_PRIVATE)}
    var online by remember(cm){mutableStateOf(miniHasServerNetwork(cm))}
    var accountGeneration by remember{mutableIntStateOf(0)}
    var now by remember{mutableLongStateOf(System.currentTimeMillis())}
    var query by remember(historySeed){mutableStateOf(historySeed?.query?:MiniDtcQuery())}
    var profile by remember(historySeed,accountGeneration){mutableStateOf<MiniWabcoProfile?>(null)}
    var historyInvalidated by remember(historySeed){mutableStateOf(false)}
    DisposableEffect(prefs){
        val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,key->
            if(key==null||key=="key"||key=="account"||key=="expiry"){
                ++accountGeneration
                if(historySeed!=null)historyInvalidated=true else query=MiniDtcQuery()
            }
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose{prefs.unregisterOnSharedPreferenceChangeListener(listener)}
    }
    LaunchedEffect(cm){miniSharedNetworkChanges(cm).collect{online=it}}
    LaunchedEffect(cm){while(true){now=System.currentTimeMillis();online=miniHasServerNetwork(cm);delay(1000)}}
    val historyCurrent=miniDtcHistoryScopeCurrent(historySeed,prefs.getString("account",""),historyInvalidated)
    val active=historyCurrent&&miniSharedCanShow(online,MiniPrivateHistory.linked(context),MiniPrivateHistory.expiry(context),now)
    key(active,accountGeneration,profile){
        var requested by remember{mutableStateOf<MiniDtcQuery?>(null)}
        var page by remember{mutableIntStateOf(1)}
        var count by remember{mutableIntStateOf(0)}
        var results by remember{mutableStateOf<MiniDtcResults?>(null)}
        var detail by remember{mutableStateOf<MiniSharedTechBaseMaterial?>(null)}
        var choice by remember{mutableStateOf<MiniDtcLink?>(null)}
        var error by remember{mutableStateOf("")}
        val resultScroll=rememberScrollState()
        fun change(value:MiniDtcQuery){
            if(value==query)return
            query=value;requested=null;results=null;error="";page=1
        }
        fun search(at:Int){results=null;error="";page=at;requested=query;++count}
        LaunchedEffect(requested,page,count){
            val q=requested
            if(!active||q==null)return@LaunchedEffect
            resultScroll.scrollTo(0)
            try{results=withContext(Dispatchers.IO){MiniPrivateHistory.sharedTechBaseCodes(context,q,page)}}
            catch(e:CancellationException){throw e}
            catch(e:Exception){error=miniSharedFailureText((e as? MiniPrivateHistory.MiniHttpFailure)?.status)}
        }
        LaunchedEffect(choice){
            detail=null
            val selected=choice
            if(!active||selected==null||historySeed!=null)return@LaunchedEffect
            try{detail=withContext(Dispatchers.IO){MiniPrivateHistory.sharedTechBaseCodeMaterial(context,selected.id,selected.version)}}
            catch(e:CancellationException){throw e}
            catch(e:Exception){error=miniSharedFailureText((e as? MiniPrivateHistory.MiniHttpFailure)?.status)}
        }
        MiniReferenceScreen(if(choice==null)"Поиск кодов ТехБазы" else "Карточка ТехБазы",{
            if(choice!=null){choice=null;detail=null;error=""}else onClose()
        },Modifier.testTag("traksos_mini_dtc_catalog").semantics{testTagsAsResourceId=true},
            scrollState=resultScroll.takeIf{choice==null}
        ){
            if(!historyCurrent)Text("Исходная запись больше не привязана к текущему доступу. Вернитесь в историю.")
            else if(choice!=null){
                if(error.isNotEmpty())Text(error,color=MaterialTheme.colorScheme.error)
                else if(detail?.id==choice?.id)detail?.let{MiniTechBaseMaterialDetails(it)}
                else LinearProgressIndicator(Modifier.fillMaxWidth())
            }else{
                if(historySeed!=null){
                    Text("SPN "+query.value+" / FMI "+query.fmi,style=MaterialTheme.typography.titleLarge)
                    Text(query.make+" · "+query.model)
                    Text(historySeed.contextLine,style=MaterialTheme.typography.bodySmall)
                    Text("Ручное наблюдение. Контекст ЭБУ не подтверждён; ниже только варианты. Подробная карта по этому наблюдению не открывается.")
                }else{
                MiniIdentityPanel()
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    FilterChip(query.bySpn,{change(query.selectFormat(bySpn=true))},{Text("SPN/FMI")})
                    FilterChip(!query.bySpn,{profile=null;change(query.selectFormat(bySpn=false))},{Text("Точный код")})
                }
                if(query.bySpn){
                    var expanded by remember{mutableStateOf(false)}
                    Box {
                        OutlinedButton(onClick={expanded=true}){
                            Text(profile?.title ?: "J1939 · выбрать справочник")
                        }
                        DropdownMenu(expanded=expanded,onDismissRequest={expanded=false}){
                            DropdownMenuItem(text={Text("Общий J1939 и ТехБаза")},onClick={expanded=false;profile=null})
                            MiniWabcoProfile.values().forEach { option ->
                                DropdownMenuItem(text={Text(option.title)},onClick={
                                    expanded=false
                                    profile=option
                                })
                            }
                        }
                    }
                    if(profile!=null)Text("Только в телефоне. Без FMI показаны все варианты для SPN.")
                }
                OutlinedTextField(query.value,{change(query.copy(value=miniDtcRetainInvalidInput(it)))},
                    label={Text(if(query.bySpn)"SPN" else "Код как в диагностике")},singleLine=true,
                    isError=query.value.isNotEmpty()&&!query.codeInputValid(),
                    supportingText={if(query.value.isNotEmpty()&&!query.codeInputValid())Text(if(query.bySpn)"SPN: от 0 до 524287, до 6 цифр." else "Код: до 120 символов без управляющих знаков.")},
                    keyboardOptions=KeyboardOptions(keyboardType=if(query.bySpn)KeyboardType.Number else KeyboardType.Text),modifier=Modifier.fillMaxWidth().testTag("traksos_mini_dtc_query"))
                if(query.bySpn)OutlinedTextField(query.fmi,{change(query.copy(fmi=miniDtcRetainInvalidInput(it)))},label={Text("FMI · необязательно")},
                    isError=!query.fmiInputValid(),
                    supportingText={if(!query.fmiInputValid())Text("FMI: от 0 до 31, до 2 цифр.")},
                    singleLine=true,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number),modifier=Modifier.fillMaxWidth().testTag("traksos_mini_dtc_fmi"))
                if(!query.bySpn)Text("Примеры ввода — MID 128 PID 100 FMI 1, MID 136 SID 1 FMI 5, GM 9714, MR 0204, COO 520, EMS 4106, 4HK1 P0087, 6HK1 P0087, 6HK1 FLASH 227, Cummins 143, Allison P0713, EC80 2-3, Шакман P0045, MF7 2179, B101 SE1379, HD 100, XD 949, UltraShift PLUS 43.")
                }
                val local=remember(query,profile){if(profile==null)MiniLocalCodes.lookup(query) else profile?.display(query)}
                if(local!=null){
                    Text(profile?.title ?: "В телефоне · без фильтра по машине",style=MaterialTheme.typography.titleMedium)
                    Text(local)
                }
                if(profile==null)MiniFleetMatches(query,showEmpty=local==null)
                if(profile!=null)Text("Для поиска на сервере выберите «Общий J1939 и ТехБаза».")
                else if(!online)Text("Нет сети. Подробные карточки ТехБазы доступны при подключении.")
                else if(!active)Text("Для поиска по общей ТехБазе нужна действующая подписка мастера.")
                if(active && profile==null){
                if(historySeed==null){
                FilterChip(query.filterVehicle,{change(query.copy(filterVehicle=!query.filterVehicle))},{Text("Уточнить по машине")})
                if(query.filterVehicle){
                    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        FilterChip(query.kind=="truck",{change(query.copy(kind="truck"))},{Text("Грузовик")})
                        FilterChip(query.kind=="trailer",{change(query.copy(kind="trailer"))},{Text("Прицеп")})
                    }
                    OutlinedTextField(query.make,{change(query.copy(make=miniDtcRetainInvalidInput(it)))},label={Text("Марка")},singleLine=true,modifier=Modifier.fillMaxWidth())
                    OutlinedTextField(query.model,{change(query.copy(model=miniDtcRetainInvalidInput(it)))},label={Text("Точная модель")},singleLine=true,modifier=Modifier.fillMaxWidth())
                    OutlinedTextField(query.year,{change(query.copy(year=miniDtcRetainInvalidInput(it)))},label={Text("Год · необязательно")},singleLine=true,isError=!query.yearInputValid(),
                        supportingText={if(!query.yearInputValid())Text("Год: 4 цифры от 1900 до 2100.")},
                        keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number),modifier=Modifier.fillMaxWidth())
                }
                }
                Button(onClick={search(1)},enabled=query.valid(),modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("traksos_mini_dtc_submit")){Text("Найти в ТехБазе")}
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
                                    if(historySeed!=null)Text("Справочный вариант. Для точной карты необходима отдельная подтверждённая привязка.",style=MaterialTheme.typography.bodySmall)
                                    else if(item.links.isEmpty())Text("Подробная карта не привязана к этому запросу.",style=MaterialTheme.typography.bodySmall)
                                    miniDtcVisibleLinks(historySeed,item).forEach{link->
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
}
