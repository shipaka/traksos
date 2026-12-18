package ru.traksos.minidiagnostic

import android.content.Context
import android.content.SharedPreferences
import android.net.ConnectivityManager
import android.webkit.WebView
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collect

@OptIn(ExperimentalComposeUiApi::class, ExperimentalFoundationApi::class)
@Composable
internal fun MiniSharedTechBaseScreen(maker:String,selectedModel:String,initialCode:String?=null,onBack:()->Unit){
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    val connectivity=remember(context){context.getSystemService(ConnectivityManager::class.java)}
    var online by remember(connectivity){mutableStateOf(miniHasServerNetwork(connectivity))}
    var now by remember{mutableLongStateOf(System.currentTimeMillis())}
    var exactMake by remember{mutableStateOf(maker)}
    var model by remember{mutableStateOf(selectedModel)}
    var ecu by remember{mutableStateOf("")}
    var code by remember(initialCode){mutableStateOf(initialCode?.let(MiniSharedTechBaseMaterialRules::capturedCode).orEmpty())}
    var confirmed715 by remember{mutableStateOf(false)}
    var result by remember{mutableStateOf<MiniSharedTechBaseMaterial?>(null)}
    var orientations by remember{mutableStateOf<List<MiniSharedOrientation>?>(null)}
    var orientationSystem by remember{mutableStateOf<String?>(null)}
    var pending by remember{mutableStateOf(false)}
    var orientationAction by remember{mutableStateOf(false)}
    var powerShiftNode by remember{mutableStateOf<MiniSharedPowerShiftNode?>(null)}
    var error by remember{mutableStateOf("")}
    var generation by remember{mutableIntStateOf(0)}
    var job by remember{mutableStateOf<Job?>(null)}
    fun invalidate(clearChoices:Boolean=true){
        generation++;job?.cancel();result=null;pending=false;error="";orientationAction=false;powerShiftNode=null
        if(clearChoices){orientations=null;orientationSystem=null}
    }
    val prefs=remember(context){context.getSharedPreferences("mini_private_history_v1",Context.MODE_PRIVATE)}
    DisposableEffect(prefs){
        val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,key->
            if(key==null||key=="key"||key=="account"||key=="expiry")invalidate()
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose{prefs.unregisterOnSharedPreferenceChangeListener(listener);job?.cancel()}
    }
    LaunchedEffect(connectivity){
        miniSharedNetworkChanges(connectivity).collect{connected->
            online=connected
            if(!connected)invalidate()
        }
    }
    LaunchedEffect(Unit){
        while(true){
            val current=System.currentTimeMillis()
            // A callback invalidates eagerly, but its last sample can lag the actual default.
            // Reconcile on every tick, including after a prior callback has cleared the card.
            val access=miniSharedReadAccess({ miniHasServerNetwork(connectivity) },
                MiniPrivateHistory.linked(context),MiniPrivateHistory.expiry(context),current)
            now=current
            online=access.online
            if((result!=null||pending||orientations!=null||powerShiftNode!=null)&&!access.allowed)invalidate()
            delay(1000)
        }
    }
    MiniReferenceScreen("Код в общей ТехБазе",onBack,
        contentModifier=Modifier.testTag("traksos_mini_shared_reader").semantics{testTagsAsResourceId=true}
    ){
        Text(maker,style=MaterialTheme.typography.titleLarge)
        OutlinedTextField(exactMake,{invalidate();confirmed715=false;exactMake=it.take(64)},label={Text("Марка из ТехБазы")},singleLine=true,modifier=Modifier.fillMaxWidth().testTag("traksos_mini_shared_make"))
        Text("Для расшифровки кода укажите точную модель и обозначение ЭБУ. Без сети доступен краткий офлайн-справочник.")
        OutlinedTextField(model,{invalidate();confirmed715=false;model=it.take(64)},label={Text("Модель из ТехБазы")},singleLine=true,modifier=Modifier.fillMaxWidth().testTag("traksos_mini_shared_model"))
        OutlinedTextField(ecu,{invalidate();ecu=it.take(12)},label={Text("ЭБУ, например A16")},singleLine=true,modifier=Modifier.fillMaxWidth().testTag("traksos_mini_shared_ecu"))
        OutlinedTextField(code,{invalidate();code=it.take(12)},label={Text("Точный код")},singleLine=true,modifier=Modifier.fillMaxWidth().testTag("traksos_mini_shared_code"))
        MiniEbs136ReferencePanel(exactMake, model)
        val active=miniSharedCanShow(online,MiniPrivateHistory.linked(context),MiniPrivateHistory.expiry(context),now)
        if(!online)Text("Нет сети. Полная карточка и схема скрыты; доступна краткая расшифровка в справочнике.")
        else if(!active)Text("Для подробностей нужна действующая подписка мастера.")
        fun <T> load(clearChoices:Boolean,orientation:Boolean=false,
            node:MiniSharedPowerShiftNode?=null,read:()->T,accept:(T)->Unit){
            if(!miniSharedCanShow(online&&miniHasServerNetwork(connectivity),
                MiniPrivateHistory.linked(context),MiniPrivateHistory.expiry(context),System.currentTimeMillis())){
                invalidate()
                return
            }
            invalidate(clearChoices);orientationAction=orientation;powerShiftNode=node;pending=true
            val ticket=generation
            job=scope.launch{
                try{
                    val item=withContext(Dispatchers.IO){read()}
                    if(ticket==generation&&miniSharedCanShow(online&&miniHasServerNetwork(connectivity),
                        MiniPrivateHistory.linked(context),MiniPrivateHistory.expiry(context),System.currentTimeMillis()))accept(item)
                }catch(e:CancellationException){throw e}
                catch(e:Exception){if(ticket==generation){
                    val status=(e as? MiniPrivateHistory.MiniHttpFailure)?.status
                    error=when{
                        orientation&&status==400->"Проверьте точную марку и модель."
                        orientation&&status==404->"Схемы для этой версии сейчас недоступны."
                        else->miniSharedFailureText(status)
                    }
                }}
                finally{if(ticket==generation)pending=false}
            }
        }
        if(initialCode!=null)Text("Код взят из выбранной записи. Сверьте точную модель и введите обозначение ЭБУ: оно не определяется по коду.")
        Button(enabled=active&&!pending&&exactMake.isNotBlank()&&model.isNotBlank()&&MiniSharedTechBaseMaterialRules.ecu.matches(ecu.trim())&&MiniSharedTechBaseMaterialRules.code.matches(code.trim()),
            onClick={
                val make=exactMake.trim()
                val vehicle=model.trim()
                val block=ecu.trim()
                val dtc=code.trim()
                load(true,read={MiniPrivateHistory.sharedTechBaseFault(context,make,vehicle,block,dtc)}){result=it}
            },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Загрузить из ТехБазы")}
        val orientationHint=miniSharedOrientationHint(exactMake)
        if(orientationHint!=null){
            // Exact catalog choices only: family 5440 by itself never selects an execution.
            val maz5440 = MiniSharedTechBaseMaterialRules.normalizeCatalogName(exactMake)=="маз" &&
                model.trim() in setOf("", "5440", "5440С5", "5440С9")
            if(maz5440){
                Text("МАЗ-5440: выберите исполнение по маркировке машины.")
                listOf("5440С5","5440С9").forEach { exactModel ->
                    OutlinedButton(onClick={
                        if(model != exactModel){invalidate();confirmed715=false;model=exactModel}
                    },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text("Выбрать $exactModel")
                    }
                }
            }
            HorizontalDivider()
            Text("Схемы без кода",style=MaterialTheme.typography.titleMedium)
            Text(orientationHint)
            OutlinedButton(enabled=active&&!pending&&model.isNotBlank(),onClick={
                val make=exactMake.trim();val vehicle=model.trim()
                load(true,orientation=true,read={MiniPrivateHistory.sharedTechBaseOrientations(context,make,vehicle)}){orientations=it}
            },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("traksos_mini_orientation_list")){
                Text("Найти схемы по модели")
            }
            if(pending&&orientationAction)LinearProgressIndicator(Modifier.fillMaxWidth())
            if(error.isNotEmpty()&&orientationAction)Text(error,color=MaterialTheme.colorScheme.error)
            orientations?.takeIf{active&&result==null}?.let{choices->
                if(choices.isEmpty())Text("Для этой модели нет схем. Проверьте точное название и исполнение.")
                else Text("Сверьте исполнение и маркировку узла перед использованием схемы.")
                val bySystem=choices.groupBy{it.system}
                val grouped=miniNeedsOrientationSystemChoice(choices.size,bySystem.size)
                if(grouped&&orientationSystem==null){
                    Text("Выберите систему",style=MaterialTheme.typography.titleSmall)
                    bySystem.forEach{(system,items)->
                        OutlinedButton(enabled=!pending,onClick={orientationSystem=system;error=""},
                            modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(system+" · "+items.size)}
                    }
                }else{
                    if(grouped)OutlinedButton(enabled=!pending,onClick={orientationSystem=null;error=""},
                        modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("К списку систем")}
                    bySystem.filterKeys{!grouped||it==orientationSystem}.forEach{(system,items)->
                        Text(system,style=MaterialTheme.typography.titleSmall)
                        items.forEach{choice->key(choice.id){
                            OutlinedButton(enabled=!pending,onClick={
                                val make=exactMake.trim();val vehicle=model.trim()
                                load(false,orientation=true,read={MiniPrivateHistory.sharedTechBaseOrientation(context,make,vehicle,choice)}){result=it}
                            },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("traksos_mini_orientation_"+choice.id)){
                                Text(choice.title)
                            }
                        }}
                    }
                }
            }
        }
        MiniEngine128ReferencePanel(exactMake, model)
        MiniSuspension150ReferencePanel(exactMake, model)
        if(MiniSharedTechBaseMaterialRules.sameCatalogName(exactMake,MiniSharedPowerShiftNode.MAKE)&&
            model.trim().startsWith("Actros",ignoreCase=true)){
            HorizontalDivider()
            Text("Узлы PowerShift 3 без кода",style=MaterialTheme.typography.titleMedium)
            Row(verticalAlignment=Alignment.CenterVertically){
                Checkbox(confirmed715,{invalidate();confirmed715=it})
                Text("Сверены Actros 963 (MP4) и коробка 715")
            }
            if(confirmed715)MiniSharedPowerShiftNode.entries.forEach{node->
                if(active&&powerShiftNode==node){
                    if(pending)LinearProgressIndicator(Modifier.fillMaxWidth())
                    if(error.isNotEmpty()){
                        val status=remember{BringIntoViewRequester()}
                        Box(Modifier.fillMaxWidth().bringIntoViewRequester(status).padding(vertical=8.dp)){
                            Text(error,color=MaterialTheme.colorScheme.error,
                                modifier=Modifier.testTag("traksos_mini_powershift_status"))
                        }
                        LaunchedEffect(status,error){status.bringIntoView()}
                    }
                }
                OutlinedButton(enabled=active&&!pending,
                    onClick={load(true,node=node,read={MiniPrivateHistory.sharedPowerShiftNode(context,node)}){result=it}},
                    modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(node.label)}
            }
        }
        if(pending&&!orientationAction&&powerShiftNode==null)LinearProgressIndicator(Modifier.fillMaxWidth())
        if(error.isNotEmpty()&&!orientationAction&&powerShiftNode==null)Text(error,color=MaterialTheme.colorScheme.error)
        result?.takeIf{active}?.let{item->
            if(orientations!=null)OutlinedButton(onClick={result=null;error=""},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                Text("К списку схем")
            }
            MiniTechBaseMaterialDetails(item)
        }
    }
}

@Composable
internal fun MiniTechBaseMaterialDetails(item:MiniSharedTechBaseMaterial){
    Text(item.title,style=MaterialTheme.typography.titleLarge)
    Text("Версия "+item.version,style=MaterialTheme.typography.labelMedium)
    Text(item.warning)
    if(item.svg.isEmpty())Text("Рисунок этой версии недоступен. Ниже только ориентиры и проверки.")
    else {
        // A visible native label remains available even if Android omits
        // the embedded WebView node from an accessibility dump.
        Text("Иллюстрация из ТехБазы", modifier=Modifier.semantics { heading() },
            style=MaterialTheme.typography.titleMedium)
        item.svg.forEachIndexed{index,vector->key(item.id,item.version,index){SharedServerVectorPreview(vector)}}
    }
    item.labels.forEach{Text(it,style=MaterialTheme.typography.bodyMedium)}
    Text(item.caption,style=MaterialTheme.typography.bodySmall)
    if(item.parameters.isNotEmpty()){
        Text("Подтверждённые характеристики",style=MaterialTheme.typography.titleMedium)
        item.parameters.forEach{p->
            Text(p.label+": "+p.value+" "+p.unit)
            Text(p.condition,style=MaterialTheme.typography.bodySmall)
        }
    }
    listOf("Назначение","Где искать","Сигналы","Что проверить").zip(item.notes).forEach{(label,value)->
        Text(label,style=MaterialTheme.typography.titleMedium)
        Text(value)
    }
}

@Composable
private fun SharedServerVectorPreview(svg:String){
    var enlarged by remember(svg){mutableStateOf(false)}
    var restoreFocus by remember(svg){mutableStateOf(false)}
    val launcher=remember{FocusRequester()}
    // The preview stays mounted. Closing the modal neither changes the
    // current card nor causes an extra read of any protected server content.
    SharedServerVector(svg,Modifier.fillMaxWidth().height(226.dp))
    OutlinedButton(
        onClick={enlarged=true},
        modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).focusRequester(launcher),
    ){Text("Увеличить схему")}
    if(enlarged)SharedServerVectorDialog(svg){enlarged=false;restoreFocus=true}
    LaunchedEffect(restoreFocus){
        if(restoreFocus){
            launcher.requestFocus()
            restoreFocus=false
        }
    }
}

@Composable
private fun SharedServerVectorDialog(svg:String,onClose:()->Unit){
    val scales=listOf(100,150,200)
    var step by remember(svg){mutableIntStateOf(1)}
    val close=remember{FocusRequester()}
    Dialog(
        onDismissRequest=onClose,
        properties=DialogProperties(usePlatformDefaultWidth=false,dismissOnClickOutside=false),
    ){
        Surface(Modifier.fillMaxSize(),color=MaterialTheme.colorScheme.surface){
            Column(Modifier.fillMaxSize().padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text("Увеличенная схема",Modifier.semantics{heading()},style=MaterialTheme.typography.titleLarge)
                OutlinedButton(onClick=onClose,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).focusRequester(close)){
                    Text("К карточке")
                }
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp),verticalAlignment=Alignment.CenterVertically){
                    OutlinedButton(onClick={step--},enabled=step>0,modifier=Modifier.weight(1f).heightIn(min=48.dp)){Text("Отдалить")}
                    Text("${scales[step]} %",style=MaterialTheme.typography.labelLarge)
                    OutlinedButton(onClick={step++},enabled=step<scales.lastIndex,modifier=Modifier.weight(1f).heightIn(min=48.dp)){Text("Приблизить")}
                }
                Text("Прокрутите схему, чтобы рассмотреть детали.",style=MaterialTheme.typography.bodySmall)
                SharedServerVector(svg,Modifier.fillMaxWidth().weight(1f),scales[step],isDialog=true)
            }
        }
        LaunchedEffect(Unit){close.requestFocus()}
    }
}

@Suppress("SetJavaScriptEnabled")
@Composable
private fun SharedServerVector(svg:String,modifier:Modifier,scale:Int=100,isDialog:Boolean=false){
    val context=LocalContext.current
    val view=remember(context,svg,scale,isDialog){
        WebView(context).apply{
            settings.javaScriptEnabled=false
            settings.allowFileAccess=false
            settings.allowContentAccess=false
            settings.blockNetworkLoads=true
            settings.domStorageEnabled=false
            settings.useWideViewPort=isDialog
            settings.loadWithOverviewMode=false
            settings.setSupportZoom(!isDialog)
            settings.builtInZoomControls=!isDialog
            settings.displayZoomControls=false
            contentDescription="Векторная схема узла"
            isHorizontalScrollBarEnabled=true
            isVerticalScrollBarEnabled=true
            loadDataWithBaseURL(null,"""<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>body{margin:0;background:#101d2e}svg{display:block;width:${scale}% !important;max-width:none !important;height:auto !important}</style>$svg""","text/html","UTF-8",null)
        }
    }
    DisposableEffect(view){onDispose{view.stopLoading();view.destroy()}}
    // AndroidView keeps its original factory result until the composable key changes.
    key(view){AndroidView(factory={view},modifier=modifier)}
}
