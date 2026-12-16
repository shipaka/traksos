package ru.traksos.minidiagnostic

import android.content.Context
import android.content.SharedPreferences
import android.net.ConnectivityManager
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.withContext

@Composable
internal fun MiniTechBaseFolderScreen(onClose:()->Unit){
    val context=LocalContext.current
    val cm=remember(context){context.getSystemService(ConnectivityManager::class.java)}
    val prefs=remember(context){context.getSharedPreferences("mini_private_history_v1",Context.MODE_PRIVATE)}
    var online by remember(cm){mutableStateOf(miniHasServerNetwork(cm))}
    var accountGeneration by remember{mutableIntStateOf(0)}
    var now by remember{mutableLongStateOf(System.currentTimeMillis())}
    var path by remember{mutableStateOf(emptyList<MiniFolderOption>())}
    var year by remember{mutableStateOf("")}
    var choice by remember{mutableStateOf<MiniFolderMaterial?>(null)}
    DisposableEffect(prefs){
        val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,key->
            if(key==null||key=="key"||key=="account"||key=="expiry"){
                ++accountGeneration;choice=null;path=emptyList();year=""
            }
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose{prefs.unregisterOnSharedPreferenceChangeListener(listener)}
    }
    LaunchedEffect(cm){miniSharedNetworkChanges(cm).collect{online=it;if(!it)choice=null}}
    LaunchedEffect(cm){
        while(true){now=System.currentTimeMillis();online=miniHasServerNetwork(cm);delay(1000)}
    }
    val active=miniSharedCanShow(online,MiniPrivateHistory.linked(context),MiniPrivateHistory.expiry(context),now)
    key(active,accountGeneration){
        var catalog by remember{mutableStateOf<MiniFolderCatalog?>(null)}
        var detail by remember{mutableStateOf<MiniSharedTechBaseMaterial?>(null)}
        var error by remember{mutableStateOf("")}
        var retry by remember{mutableIntStateOf(0)}
        LaunchedEffect(retry){
            if(!active)return@LaunchedEffect
            try{catalog=withContext(Dispatchers.IO){MiniPrivateHistory.sharedTechBaseStructure(context)}}
            catch(e:CancellationException){throw e}
            catch(e:Exception){error=miniSharedFailureText((e as? MiniPrivateHistory.MiniHttpFailure)?.status)}
        }
        LaunchedEffect(choice,retry){
            val current=choice
            detail=null
            if(current==null||!active)return@LaunchedEffect
            try{detail=withContext(Dispatchers.IO){MiniPrivateHistory.sharedTechBaseFolderMaterial(context,current)}}
            catch(e:CancellationException){throw e}
            catch(e:Exception){error=miniSharedFailureText((e as? MiniPrivateHistory.MiniHttpFailure)?.status)}
        }
        val ids=path.map{it.id}
        val stages=listOf("Тип техники","Марка","Серия или модель","Система","Блок","Подтип","Тип материала","Материалы")
        MiniReferenceScreen(if(choice!=null)"Карточка ТехБазы" else "ТехБаза · "+stages[path.size],{
            error=""
            when {
                choice!=null->choice=null
                path.isEmpty()->onClose()
                else->{path=path.dropLast(1);if(path.size<3)year=""}
            }
        }){
            if(!online)Text("Нет сети. Краткие расшифровки доступны в офлайн-справочнике.")
            else if(!active)Text("Для полной ТехБазы нужна действующая подписка мастера.")
            else{
                if(path.isNotEmpty())Text(path.joinToString(" › "){it.label})
                if(error.isNotEmpty()){
                    Text(error,color=MaterialTheme.colorScheme.error)
                    OutlinedButton(onClick={error="";retry++}){Text("Повторить")}
                }else if(catalog==null||choice!=null&&detail==null){
                    LinearProgressIndicator(Modifier.fillMaxWidth())
                }else if(choice!=null){
                    detail?.takeIf{it.id==choice?.id}?.let{MiniTechBaseMaterialDetails(it)}
                }else{
                    val exactYear=year.toIntOrNull()?.takeIf{it in 1900..2100}
                    val validYear=year.isEmpty()||year.length==4&&exactYear!=null
                    if(path.size>=3){
                        OutlinedTextField(year,{year=it.filter{ch->ch in '0'..'9'}.take(4)},
                            label={Text("Год выпуска · необязательно")},isError=!validYear,
                            keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number),
                            singleLine=true,modifier=Modifier.fillMaxWidth())
                    }
                    val entries=if(validYear)catalog?.entries(ids,exactYear).orEmpty() else emptyList()
                    val options=catalog?.options(ids).orEmpty()
                    when{
                        path.size<7->options.forEach{item->
                            OutlinedButton(onClick={path=path+item},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(item.label)}
                        }
                        !validYear->Text("Введите четырёхзначный год либо оставьте поле пустым.")
                        entries.isEmpty()->Text(if(exactYear!=null)"Нет подтверждённых материалов для указанного года."
                            else "В этом разделе пока нет подтверждённых материалов.")
                        else->{
                            var page by remember(ids,year){mutableIntStateOf(0)}
                            entries.drop(page*MINI_REFERENCE_PAGE_SIZE).take(MINI_REFERENCE_PAGE_SIZE).forEach{item->
                                OutlinedButton(onClick={choice=item},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(item.title)}
                            }
                            MiniReferencePager(page,entries.size,onPage={page=it})
                        }
                    }
                }
            }
        }
    }
}
