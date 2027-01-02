package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.text.DateFormat
import java.util.Date

@Composable
internal fun MiniCloudHistoryDialog(onClose:()->Unit){
    val context=LocalContext.current
    val coroutine=rememberCoroutineScope()
    var category by remember{mutableStateOf<MiniCloudHistoryCategory?>(null)}
    var choices by remember{mutableStateOf(emptyList<MiniHistoryChoice>())}
    var selected by remember{mutableStateOf<MiniHistoryChoice?>(null)}
    var response by remember{mutableStateOf<JSONObject?>(null)}
    var busy by remember{mutableStateOf(false)}
    var message by remember{mutableStateOf("")}
    var expanded by remember{mutableIntStateOf(-1)}
    var query by remember{mutableStateOf("")}
    var page by remember{mutableIntStateOf(0)}
    var techBaseLookup by remember{mutableStateOf<MiniDtcHistorySeed?>(null)}
    val historyPrefs=remember(context){context.getSharedPreferences("mini_private_history_v1",android.content.Context.MODE_PRIVATE)}
    var codePage by remember{mutableIntStateOf(0)}
    var groupPage by remember{mutableIntStateOf(0)}
    val choicesScroll=rememberScrollState()
    val groupsScroll=rememberScrollState()
    val codesScroll=rememberScrollState()
    LaunchedEffect(category,page,query){choicesScroll.scrollTo(0)}
    LaunchedEffect(selected,groupPage,response){groupsScroll.scrollTo(0)}
    LaunchedEffect(expanded,codePage){codesScroll.scrollTo(0)}
    fun load(item:MiniCloudHistoryCategory){
        if(busy)return
        busy=true;category=item;choices=emptyList();selected=null;response=null
        message="";expanded=-1;groupPage=0;query="";page=0;codePage=0
        coroutine.launch{
            try{
                choices=withContext(Dispatchers.IO){
                    when(item){
                        MiniCloudHistoryCategory.ORDERS->MiniPrivateHistory.orders(context).map{MiniHistoryChoice(item.scope,it.id,"Заявка №"+it.number+" · "+it.brand+" "+it.model)}
                        else->MiniPrivateHistory.garage(context,if(item==MiniCloudHistoryCategory.TRAILERS)VehicleKind.TRAILER else VehicleKind.TRUCK)
                            .map{MiniHistoryChoice(item.scope,it.id,listOf(it.brand,it.model,it.plate).filter(String::isNotBlank).joinToString(" · "),it.brand,it.model)}
                    }
                }
                if(choices.isEmpty())message="Нет доступной техники или заявок."
            }catch(e:CancellationException){throw e}
            catch(_:Exception){message="Не удалось загрузить доступную технику. Проверьте подключение кабинета и интернет."}
            finally{busy=false}
        }
    }
    fun open(item:MiniHistoryChoice){
        if(busy||item.scope!=category?.scope||item !in choices)return
        busy=true;response=null;selected=item;message="";expanded=-1;groupPage=0;codePage=0
        coroutine.launch{
            try{
                response=withContext(Dispatchers.IO){
                    MiniPrivateHistory.historySummary(context,item.scope,item.id).also{r->
                        val groups=r.getJSONArray("groups")
                        for(i in 0 until groups.length()){
                            val group=groups.getJSONObject(i)
                            group.getJSONObject("context")
                            val codes=group.getJSONArray("codes")
                            require(codes.length()<=50)
                            for(j in 0 until codes.length())codes.getJSONObject(j).getString("code")
                        }
                    }
                }
            }catch(e:CancellationException){throw e}
            catch(_:Exception){message="История недоступна или ответ неполный. Проверьте разрешение, сеть и версию сервера."}
            finally{busy=false}
        }
    }
    fun back(){
        if(busy)return
        when{
            expanded>=0->{expanded=-1;codePage=0}
            selected!=null->{selected=null;response=null;message="";expanded=-1;groupPage=0;codePage=0}
            category!=null->{category=null;choices=emptyList();query="";page=0;message=""}
            else->onClose()
        }
    }
    fun date(at:Long)=if(at>=0)DateFormat.getDateTimeInstance(DateFormat.SHORT,DateFormat.SHORT).format(Date(at)) else "нет данных"
    val lookup=techBaseLookup
    if(lookup!=null){
        MiniTechBaseDtcScreen(historySeed=lookup){techBaseLookup=null}
        return
    }
    val title=when{
        expanded>=0->"Коды из отчётов"
        selected!=null->"Сводка по блокам"
        else->category?.title ?: "Моя техника и отчёты"
    }
    val scroll=when{
        expanded>=0->codesScroll
        selected!=null->groupsScroll
        else->choicesScroll
    }
    MiniFullscreenDialog(title,{back()},canClose=!busy){
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).padding(16.dp),
            verticalArrangement=Arrangement.spacedBy(8.dp)){
            if(!MiniPrivateHistory.linked(context)){
                MiniEmptyState("Личный кабинет не подключён","Подключите личный кабинет в настройках.")
            }else if(category==null){
                Text("Выберите, для чего посмотреть отчёты.")
                MiniCloudHistoryCategory.entries.forEach{item->
                    OutlinedButton(onClick={load(item)},enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text(item.title)}
                }
            }else if(selected==null){
                val current=category!!
                OutlinedTextField(query,{query=it.take(100);page=0},label={Text("Поиск по названию или номеру")},
                    singleLine=true,enabled=!busy,modifier=Modifier.fillMaxWidth(),
                    trailingIcon={if(query.isNotEmpty())TextButton(onClick={query="";page=0},enabled=!busy){Text("Сброс")}})
                val visible=remember(choices,current,query){miniCloudHistoryChoices(choices,current.scope,query)}
                val safePage=miniCloudHistoryPage(page,visible.size,MINI_HISTORY_PAGE)
                if(!busy && choices.isNotEmpty()){
                    if(query.isNotBlank())Text("Найдено · "+visible.size+" из "+choices.size,style=MaterialTheme.typography.labelMedium)
                    if(visible.isEmpty())MiniEmptyState("Нет совпадений","Измените поисковый запрос.")
                }
                visible.drop(safePage*MINI_HISTORY_PAGE).take(MINI_HISTORY_PAGE).forEachIndexed{i,item->
                    key(safePage*MINI_HISTORY_PAGE+i,item.scope,item.id){
                        OutlinedCard(onClick={open(item)},enabled=!busy,modifier=Modifier.fillMaxWidth()){
                            Row(Modifier.fillMaxWidth().heightIn(min=64.dp).padding(12.dp),
                                horizontalArrangement=Arrangement.spacedBy(12.dp),verticalAlignment=Alignment.CenterVertically){
                                MiniTileScene(when(item.scope){"trailerId"->"TRAILER";"orderId"->"HISTORY";else->"TRUCK"},Modifier.size(44.dp))
                                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                                    Text(item.label.ifBlank{"Техника без названия"},fontWeight=FontWeight.SemiBold)
                                }
                                Text("›",color=MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                }
                MiniReferencePager(safePage,visible.size,MINI_HISTORY_PAGE){page=it}
                if(!busy)TextButton(onClick={load(current)},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Обновить список")}
            }else{
                selected?.let{item->
                    Text(item.label,fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleMedium)
                }
                response?.let{r->
                    val groups=r.getJSONArray("groups")
                    val start=miniCloudHistoryPage(groupPage,groups.length(),MINI_HISTORY_PAGE)*MINI_HISTORY_PAGE
                    if(expanded<0){
                        Text("Отчётов в выборке · "+r.optInt("scannedReports"),style=MaterialTheme.typography.bodyMedium)
                        if(r.optBoolean("truncated"))Text("Показаны последние отчёты, до "+r.optInt("windowLimit")+".")
                        if(r.optInt("skippedReports")>0)Text("Не удалось включить записей · "+r.optInt("skippedReports"))
                        if(groups.length()==0)MiniEmptyState("Нет записей по блокам","Отсутствие ошибок не подтверждено.")
                        if(r.optInt("groupCount")>groups.length())Text("Показаны первые "+groups.length()+" групп.")
                    }
                    Text("Ручные наблюдения. Модель блока требует сверки.",style=MaterialTheme.typography.bodySmall,
                        color=MaterialTheme.colorScheme.onSurfaceVariant)
                    val indices=if(expanded>=0)expanded..expanded else start until minOf(start+MINI_HISTORY_PAGE,groups.length())
                    for(i in indices){
                        val group=groups.getJSONObject(i)
                        val c=group.getJSONObject("context")
                        val system=c.optString("system")
                        val block=TruckSystem.entries.firstOrNull{it.name==system}?.title ?: system
                        val name=listOf(block,c.optString("protocol"),c.optString("address"))
                            .filter{it.isNotBlank() && it!="null"}.joinToString(" · ").ifBlank{"Блок не указан"}
                        if(expanded<0){
                            MiniSettingsAction(name,"Отчётов · "+group.optInt("reportCount")+"   Кодов · "+group.optInt("codeCount"),true){
                                expanded=i;codePage=0
                            }
                        }else{
                            Text(name,fontWeight=FontWeight.Bold)
                            val codes=group.getJSONArray("codes")
                            val size=4
                            val safePage=miniCloudHistoryPage(codePage,codes.length(),size)
                            if(codes.length()==0)Text("В этой группе нет отображаемых кодов. Состояние блока неизвестно.")
                            for(j in safePage*size until minOf((safePage+1)*size,codes.length())){
                                val row=codes.getJSONObject(j)
                                val status=miniCloudHistoryStatus(row.optString("lastStatus"))
                                key(i,j,row.optString("code")){
                                    MiniExpandedFaultCard(MiniFaultPresentation.serverCode(row.optString("code"),status),contextLine=name,extra={
                                        val vehicle=selected
                                        val seed=vehicle?.takeIf{category==MiniCloudHistoryCategory.TRUCKS}?.let{
                                            miniDtcHistorySeed(row.optString("code"),c.optString("protocol"),it.scope,
                                                it.make,it.model,r.optString("accountId"),name)
                                        }
                                        if(seed!=null&&BuildConfig.MINI_PILOT_BUILD&&BuildConfig.MINI_API_URL.startsWith("https://")&&
                                            historyPrefs.getString("account","")==seed.accountId&&MiniPrivateHistory.expiry(context)>System.currentTimeMillis()){
                                            OutlinedButton(onClick={
                                                // Recheck, since a previously opened report can outlive a relink.
                                                if(historyPrefs.getString("account","")==seed.accountId&&
                                                    MiniPrivateHistory.expiry(context)>System.currentTimeMillis())techBaseLookup=seed
                                            },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Найти варианты этого SPN/FMI в ТехБазе")}
                                        }
                                        Text("Чтений: "+row.optInt("readCount")+" · счётчик ЭБУ: "+if(row.isNull("ecuOccurrence"))"нет" else row.optInt("ecuOccurrence").toString())
                                        Text("Первое в выборке: "+date(row.optLong("firstObservedAt",-1)))
                                        Text("Последнее: "+date(row.optLong("lastObservedAt",-1)))
                                    })
                                }
                            }
                            MiniReferencePager(safePage,codes.length(),size){codePage=it}
                            if(group.optInt("codeCount")>codes.length())Text("Показано кодов · "+codes.length()+" из "+group.optInt("codeCount"))
                        }
                    }
                    if(expanded<0)MiniReferencePager(groupPage,groups.length(),MINI_HISTORY_PAGE){groupPage=it}
                }
                val vehicle=selected
                if(!busy && vehicle!=null && expanded<0){
                    TextButton(onClick={open(vehicle)},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Обновить отчёты")}
                }
            }
            if(busy)MiniLoadingLine()
            if(message.isNotEmpty())Text(message,color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
