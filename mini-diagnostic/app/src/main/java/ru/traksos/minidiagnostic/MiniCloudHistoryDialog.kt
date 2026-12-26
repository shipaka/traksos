package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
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
    fun load(item:MiniCloudHistoryCategory){
        if(busy)return
        busy=true;category=item;choices=emptyList();selected=null;response=null
        message="";expanded=-1;query="";page=0;codePage=0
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
        busy=true;response=null;selected=item;message="";expanded=-1;codePage=0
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
            selected!=null->{selected=null;response=null;message="";expanded=-1;codePage=0}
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
    MiniScrollableDialog(
        if(selected!=null)"Отчёты по технике" else category?.title?:"История диагностики TrakSOS",
        {back()},canClose=!busy,showConnection=true,spacing=8){
        if(!MiniPrivateHistory.linked(context)){
            MiniEmptyState("Личный кабинет не подключён","Подключите личный кабинет в настройках.")
        }else if(category==null){
            Text("Ваши сохранённые отчёты по технике или заявке. Для доступа к чужой истории требуется отдельное разрешение.")
            MiniCloudHistoryCategory.entries.forEach{item->
                OutlinedButton(onClick={load(item)},enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text(item.title)}
            }
        }else if(selected==null){
            val current=category!!
            OutlinedTextField(query,{query=it.take(100);page=0},label={Text("Поиск по названию или номеру")},
                singleLine=true,enabled=!busy,modifier=Modifier.fillMaxWidth(),
                trailingIcon={if(query.isNotEmpty())TextButton(onClick={query="";page=0},enabled=!busy){Text("Сброс")}})
            OutlinedButton(onClick={load(current)},enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Обновить список")}
            val visible=remember(choices,current,query){miniCloudHistoryChoices(choices,current.scope,query)}
            val safePage=miniCloudHistoryPage(page,visible.size)
            if(!busy && choices.isNotEmpty()){
                Text("Найдено: "+visible.size+" из "+choices.size,style=MaterialTheme.typography.labelMedium)
                if(visible.isEmpty())MiniEmptyState("Нет совпадений","Измените поисковый запрос.")
            }
            visible.drop(safePage*12).take(12).forEachIndexed{i,item->
                key(safePage*12+i,item.scope,item.id){
                    OutlinedCard(onClick={open(item)},enabled=!busy,modifier=Modifier.fillMaxWidth()){
                        Row(Modifier.fillMaxWidth().heightIn(min=64.dp).padding(12.dp),
                            horizontalArrangement=Arrangement.spacedBy(12.dp),verticalAlignment=Alignment.CenterVertically){
                            MiniTileScene(when(item.scope){"trailerId"->"TRAILER";"orderId"->"HISTORY";else->"TRUCK"},Modifier.size(44.dp))
                            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                                Text(item.label.ifBlank{"Техника без названия"},fontWeight=FontWeight.SemiBold)
                                Text("Сохранённые отчёты",style=MaterialTheme.typography.bodySmall)
                            }
                            Text("›",color=MaterialTheme.colorScheme.primary)
                        }
                    }
                }
            }
            MiniReferencePager(safePage,visible.size,12){page=it}
        }else{
            selected?.let{item->
                Text(item.label,fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleMedium)
                OutlinedButton(onClick={open(item)},enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Обновить отчёты")}
            }
            response?.let{r->
                Text("Ручные наблюдения · идентичность ЭБУ не подтверждена",color=MaterialTheme.colorScheme.primary)
                Text("Отчётов в выборке: "+r.optInt("scannedReports")+" / "+r.optInt("windowLimit"))
                if(r.optBoolean("truncated"))Text("Показано только последнее окно отчётов.")
                if(r.optInt("skippedReports")>0)Text("Некоторые записи не удалось включить: "+r.optInt("skippedReports"))
                val groups=r.getJSONArray("groups")
                if(groups.length()==0)MiniEmptyState("Отчётов пока нет","Структурированных записей пока нет. Это не означает отсутствия неисправностей.")
                if(r.optInt("groupCount")>groups.length())Text("Показаны первые "+groups.length()+" групп.")
                for(i in 0 until groups.length()){
                    val group=groups.getJSONObject(i)
                    val c=group.getJSONObject("context")
                    val name=listOf(c.optString("system"),c.optString("protocol"),
                        c.optString("address").takeUnless{it=="null"}.orEmpty()).filter{it.isNotBlank()}.joinToString(" · ")
                    OutlinedCard(onClick={expanded=if(expanded==i)-1 else i;codePage=0},modifier=Modifier.fillMaxWidth()){
                        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                            Text(name.ifBlank{"Контекст не указан"},fontWeight=FontWeight.Bold)
                            Text("Отчётов: "+group.optInt("reportCount")+" · кодов: "+group.optInt("codeCount"))
                            Text(if(expanded==i)"Свернуть" else "Открыть",color=MaterialTheme.colorScheme.primary)
                        }
                    }
                    if(expanded==i){
                        val codes=group.getJSONArray("codes")
                        val safePage=miniCloudHistoryPage(codePage,codes.length())
                        if(codes.length()==0)Text("В этой группе нет отображаемых кодов. Состояние ЭБУ не подтверждено.")
                        for(j in safePage*12 until minOf((safePage+1)*12,codes.length())){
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
                        MiniReferencePager(safePage,codes.length(),12){codePage=it}
                        if(group.optInt("codeCount")>codes.length())Text("Сводка ограничена 50 кодами.")
                    }
                }
            }
        }
        if(busy)MiniLoadingLine()
        if(message.isNotEmpty())Text(message,color=MaterialTheme.colorScheme.onSurfaceVariant)
        if(category!=null)TextButton(onClick={back()},enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
            Text(if(selected!=null)"К списку техники" else "К разделам истории")
        }
    }
}
