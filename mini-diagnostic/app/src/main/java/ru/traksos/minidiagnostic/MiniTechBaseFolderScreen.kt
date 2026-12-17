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
    var previousChoices by remember{mutableStateOf(emptyList<MiniFolderMaterial>())}
    DisposableEffect(prefs){
        val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,key->
            if(key==null||key=="key"||key=="account"||key=="expiry"){
                ++accountGeneration;choice=null;previousChoices=emptyList();path=emptyList();year=""
            }
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose{prefs.unregisterOnSharedPreferenceChangeListener(listener)}
    }
    LaunchedEffect(cm){miniSharedNetworkChanges(cm).collect{online=it;if(!it){choice=null;previousChoices=emptyList()}}}
    LaunchedEffect(cm){
        while(true){now=System.currentTimeMillis();online=miniHasServerNetwork(cm);delay(1000)}
    }
    val active=miniSharedCanShow(online,MiniPrivateHistory.linked(context),MiniPrivateHistory.expiry(context),now)
    LaunchedEffect(active){if(!active){choice=null;previousChoices=emptyList()}}
    key(active,accountGeneration){
        var catalog by remember{mutableStateOf<MiniFolderCatalog?>(null)}
        var detail by remember{mutableStateOf<MiniSharedTechBaseMaterial?>(null)}
        var error by remember{mutableStateOf("")}
        var retry by remember{mutableIntStateOf(0)}
        var titleQuery by remember(path,year){mutableStateOf("")}
        var page by remember(path,year,titleQuery){mutableIntStateOf(0)}
        var onlyAvailable by remember{mutableStateOf(true)}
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
                choice!=null->{choice=previousChoices.lastOrNull();previousChoices=previousChoices.dropLast(1)}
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
                    val current=choice
                    detail?.takeIf{it.id==current?.id&&it.version==current?.version}?.let{item->
                        key(item.id,item.version){MiniTechBaseMaterialDetails(item)}
                        if(current!=null){
                            val componentLinks=remember(catalog,current,year){catalog?.confirmedComponentLinks(current,year.toIntOrNull()).orEmpty()}
                            if(componentLinks.isNotEmpty()){
                                HorizontalDivider()
                                Text("Связанные компоненты",style=MaterialTheme.typography.titleMedium)
                                Text("Связи из проверенных карточек r1. Сверьте исполнение и маркировку каждого узла. Это не распиновка и не подтверждение комплектации.",style=MaterialTheme.typography.bodySmall)
                                componentLinks.forEach{target->
                                    OutlinedButton(onClick={
                                        error=""
                                        previousChoices=(previousChoices+current).takeLast(20)
                                        detail=null
                                        choice=target
                                    },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(target.title)}
                                }
                            }
                            val siblings=remember(catalog,current,year,componentLinks){
                                catalog?.sectionMaterials(current,year.toIntOrNull()).orEmpty().filterNot{it in componentLinks}
                            }
                            if(siblings.isNotEmpty()){
                                HorizontalDivider()
                                Text("Другие материалы этого подраздела",style=MaterialTheme.typography.titleMedium)
                                Text("Совпадает раздел каталога, не обязательно конкретная деталь.",style=MaterialTheme.typography.bodySmall)
                                var relatedPage by remember(current){mutableIntStateOf(0)}
                                val safePage=relatedPage.coerceIn(0,miniReferenceLastPage(siblings.size))
                                siblings.drop(safePage*MINI_REFERENCE_PAGE_SIZE).take(MINI_REFERENCE_PAGE_SIZE).forEach{target->
                                    val channel=catalog?.channels?.firstOrNull{it.id==target.path.lastOrNull()}?.label.orEmpty()
                                    OutlinedButton(onClick={
                                        error=""
                                        previousChoices=(previousChoices+current).takeLast(20)
                                        detail=null
                                        choice=target
                                    },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                                        Text(listOf(channel,target.title).filter{it.isNotBlank()}.joinToString(" · "))
                                    }
                                }
                                MiniReferencePager(safePage,siblings.size){relatedPage=it}
                            }
                        }
                    }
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
                    val counts=remember(catalog,ids,exactYear){options.associateWith{catalog?.descendantCount(ids+it.id,exactYear)?:0}}
                    val visibleOptions=if(onlyAvailable)options.filter{(counts[it]?:0)>0} else options
                    val filteredEntries=remember(entries,titleQuery){entries.filter{miniReferenceTitleMatches(it.title,titleQuery)}}
                    if(path.size<7){
                        Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                            Checkbox(checked=onlyAvailable,onCheckedChange={onlyAvailable=it})
                            Text("Только разделы с материалами")
                        }
                    }
                    when{
                        !validYear->Text("Введите четырёхзначный год либо оставьте поле пустым.")
                        path.size<7->{
                            if(visibleOptions.isEmpty())Text("Нет материалов в этом разделе для выбранного года или исполнения.")
                            visibleOptions.forEach{item->
                                OutlinedButton(onClick={path=path+item},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                                    Text(item.label+" · "+(counts[item]?:0))
                                }
                            }
                        }
                        entries.isEmpty()->Text(if(exactYear!=null)"Нет подтверждённых материалов для указанного года."
                            else "В этом разделе пока нет подтверждённых материалов.")
                        else->{
                            OutlinedTextField(titleQuery,{titleQuery=it.take(100)},label={Text("Поиск по названию материала")},
                                modifier=Modifier.fillMaxWidth(),singleLine=true)
                            Text("Найдено: "+filteredEntries.size+" из "+entries.size)
                            if(filteredEntries.isEmpty())Text("По названию ничего не найдено.")
                            val safePage=page.coerceIn(0,miniReferenceLastPage(filteredEntries.size))
                            filteredEntries.drop(safePage*MINI_REFERENCE_PAGE_SIZE).take(MINI_REFERENCE_PAGE_SIZE).forEach{item->
                                OutlinedButton(onClick={previousChoices=emptyList();choice=item},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(item.title)}
                            }
                            MiniReferencePager(safePage,filteredEntries.size,onPage={page=it})
                        }
                    }
                }
            }
        }
    }
}
