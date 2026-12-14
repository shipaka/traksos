package ru.traksos.minidiagnostic

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
internal fun MiniSpecialFieldDialog(onBack:()->Unit){
    val context=LocalContext.current
    val prefs=remember(context){context.applicationContext.getSharedPreferences("mini_private_history_v1",Context.MODE_PRIVATE)}
    var linked by remember{mutableStateOf(MiniPrivateHistory.linked(context))}
    var query by remember{mutableStateOf("")}
    var make by remember{mutableStateOf("")}
    var model by remember{mutableStateOf("")}
    var year by remember{mutableStateOf("")}
    var request by remember{mutableStateOf<Pair<Int,MiniSpecialFieldRequest>?>(null)}
    var attempt by remember{mutableIntStateOf(0)}
    var results by remember{mutableStateOf<List<MiniSpecialFieldRow>?>(null)}
    var busy by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf("")}
    DisposableEffect(prefs){
        val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,key->
            if(key==null||key=="key"||key=="account"){
                request=null;results=null;busy=false;error=""
                linked=MiniPrivateHistory.linked(context)
            }
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose{prefs.unregisterOnSharedPreferenceChangeListener(listener)}
    }
    LaunchedEffect(request){
        val current=request?:return@LaunchedEffect
        try{
            val rows=withContext(Dispatchers.IO){MiniPrivateHistory.specialFieldCards(context,current.second)}
            if(request==current)results=rows
        }catch(e:CancellationException){throw e}
        catch(_:Exception){if(request==current)error="Не удалось загрузить карточки. Проверьте подписку, интернет и обновление сервера."}
        finally{if(request==current)busy=false}
    }
    MiniReferenceScreen("Спецтехника",onBack){
        Text("Установки ГНБ · полевые сведения",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
        Text("Наблюдения на отдельных машинах. Не заводские схемы. Для поиска не нужен диагностический адаптер.",style=MaterialTheme.typography.bodyMedium)
        if(!linked){
            MiniEmptyState("Личный кабинет не подключён","Подключите действующую подписку в личном кабинете. Полевые карточки загружаются с сервера.")
        }else{
            OutlinedTextField(query,{query=it.take(200)},label={Text("Предохранитель, провод или симптом")},singleLine=true,modifier=Modifier.fillMaxWidth())
            OutlinedTextField(make,{make=it.take(100)},label={Text("Марка")},singleLine=true,modifier=Modifier.fillMaxWidth())
            OutlinedTextField(model,{model=it.take(100)},label={Text("Модель")},singleLine=true,modifier=Modifier.fillMaxWidth())
            val validYear=miniSpecialFieldValidYear(year)
            OutlinedTextField(year,{year=it.take(4)},label={Text("Год выпуска")},isError=!validYear,singleLine=true,modifier=Modifier.fillMaxWidth())
            if(!validYear)Text("Введите год от 1900 до 2100.",color=MaterialTheme.colorScheme.error)
            Button(onClick={
                attempt++;results=null;error="";busy=true
                request=attempt to MiniSpecialFieldRequest(query.trim(),make.trim(),model.trim(),year)
            },enabled=query.isNotBlank()&&validYear&&!busy,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Найти карточки")}
            if(busy)MiniLoadingLine()
            if(error.isNotEmpty())Text(error,color=MaterialTheme.colorScheme.error)
            results?.let{rows->
                Text("Найдено: "+rows.size,style=MaterialTheme.typography.labelMedium)
                if(rows.isEmpty())MiniEmptyState("Не найдено","Уточните обозначение или модель.")
                rows.forEach{row->
                    OutlinedCard(Modifier.fillMaxWidth()){
                        Column(Modifier.fillMaxWidth().padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                            Text(row.make+" "+row.model+" · "+row.fuse+" "+row.ratingA+" А",fontWeight=FontWeight.Bold)
                            Text(row.buildMonth+" · "+row.engine,style=MaterialTheme.typography.bodySmall)
                            Text("Маркировка: "+row.factoryLabel+" · "+row.wireLabel)
                            HorizontalDivider()
                            Text("Наблюдавшиеся потребители",fontWeight=FontWeight.SemiBold)
                            row.consumers.forEach{Text("• "+it)}
                            Text(row.powerNote);Text(row.wiringNote)
                            Text(row.scopeNote+" Источник: полевая диагностика "+row.sourceDate+".",style=MaterialTheme.typography.bodySmall)
                            Text("Расширенная ремонтная карточка и схема пока не опубликованы.",style=MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
        }
    }
}
