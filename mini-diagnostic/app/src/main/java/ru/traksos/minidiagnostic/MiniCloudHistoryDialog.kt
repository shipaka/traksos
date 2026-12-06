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

private data class MiniHistoryChoice(val scope:String,val id:String,val label:String)
@Composable
internal fun MiniCloudHistoryDialog(onClose:()->Unit){
    val context=LocalContext.current
    val coroutine=rememberCoroutineScope()
    var choices by remember{mutableStateOf(emptyList<MiniHistoryChoice>())}
    var selected by remember{mutableStateOf<MiniHistoryChoice?>(null)}
    var response by remember{mutableStateOf<JSONObject?>(null)}
    var busy by remember{mutableStateOf(false)}
    var message by remember{mutableStateOf("")}
    var expanded by remember{mutableIntStateOf(-1)}
    fun load(scope:String){
        busy=true;choices=emptyList();selected=null;response=null;message="";expanded=-1
        coroutine.launch{
            try{
                choices=withContext(Dispatchers.IO){
                    when(scope){
                        "orderId"->MiniPrivateHistory.orders(context).map{MiniHistoryChoice(scope,it.id,"Заявка №"+it.number+" · "+it.brand+" "+it.model)}
                        else->MiniPrivateHistory.garage(context,if(scope=="trailerId")VehicleKind.TRAILER else VehicleKind.TRUCK)
                            .map{MiniHistoryChoice(scope,it.id,listOf(it.brand,it.model,it.plate).filter(String::isNotBlank).joinToString(" · "))}
                    }
                }
                if(choices.isEmpty())message="Нет доступной техники или заявок."
            }catch(e:CancellationException){throw e}
            catch(_:Exception){message="Не удалось загрузить доступную технику. Проверьте подключение кабинета и интернет."}
            finally{busy=false}
        }
    }
    fun open(item:MiniHistoryChoice){
        busy=true;response=null;selected=item;message="";expanded=-1;choices=emptyList()
        coroutine.launch{
            try{response=withContext(Dispatchers.IO){MiniPrivateHistory.historySummary(context,item.scope,item.id)}}
            catch(e:CancellationException){throw e}
            catch(_:Exception){message="История недоступна. Нет разрешения, сети или сервер ещё не обновлён."}
            finally{busy=false}
        }
    }
    fun date(at:Long)=if(at>=0)DateFormat.getDateTimeInstance(DateFormat.SHORT,DateFormat.SHORT).format(Date(at)) else "нет данных"
    MiniScrollableDialog("История диагностики TrakSOS",onClose,canClose=!busy,showConnection=true,spacing=8){
            Text("Ваши сохранённые отчёты по технике или заявке. Для доступа к чужой истории требуется отдельное разрешение.")
            if(!MiniPrivateHistory.linked(context))Text("Подключите личный кабинет в настройках.")
            else{
                listOf("vehicleId" to "Мои грузовики","trailerId" to "Мои прицепы","orderId" to "Мои заявки").forEach{(scope,label)->
                    OutlinedButton(onClick={load(scope)},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text(label)}
                }
                choices.forEach{item->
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
            if(busy)MiniLoadingLine()
            selected?.let{Text(it.label,fontWeight=FontWeight.Bold)}
            if(message.isNotEmpty())Text(message,color=MaterialTheme.colorScheme.onSurfaceVariant)
            response?.let{r->
                Text("Ручные наблюдения · идентичность ЭБУ не подтверждена",color=MaterialTheme.colorScheme.primary)
                Text("Отчётов в выборке: "+r.optInt("scannedReports")+" / "+r.optInt("windowLimit"))
                if(r.optBoolean("truncated"))Text("Показано только последнее окно отчётов.")
                if(r.optInt("skippedReports")>0)Text("Некоторые записи не удалось включить: "+r.optInt("skippedReports"))
                val groups=r.getJSONArray("groups")
                if(groups.length()==0)MiniEmptyState("Отчётов пока нет","Структурированных записей пока нет. Это не означает отсутствия неисправностей.")
                if(r.optInt("groupCount")>groups.length())Text("Показаны первые "+groups.length()+" групп.")
                for(i in 0 until groups.length()){
                    val group=groups.optJSONObject(i)?:continue
                    val c=group.optJSONObject("context")?:continue
                    val name=listOf(c.optString("system"),c.optString("protocol"),
                        c.optString("address").takeUnless{it=="null"}.orEmpty()).filter{it.isNotBlank()}.joinToString(" · ")
                    OutlinedCard(onClick={expanded=if(expanded==i)-1 else i},modifier=Modifier.fillMaxWidth()){
                        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                            Text(name,fontWeight=FontWeight.Bold)
                            Text("Отчётов: "+group.optInt("reportCount")+" · кодов: "+group.optInt("codeCount"))
                            Text(if(expanded==i)"Свернуть" else "Открыть",color=MaterialTheme.colorScheme.primary)
                        }
                    }
                    if(expanded==i){
                        val codes=group.optJSONArray("codes")
                        for(j in 0 until (codes?.length()?:0)){
                            val row=codes?.optJSONObject(j)?:continue
                            val status=when(row.optString("lastStatus")){"ACTIVE"->"Активная в последнем наблюдении";"STORED"->"Сохранённая в последнем наблюдении";else->"Статус неизвестен"}
                            key(i,j,row.optString("code")){
                                MiniExpandedFaultCard(MiniFaultPresentation.serverCode(row.optString("code"),status),extra={
                                    Text("Чтений: "+row.optInt("readCount")+" · счётчик ЭБУ: "+if(row.isNull("ecuOccurrence"))"нет" else row.optInt("ecuOccurrence").toString())
                                    Text("Первое в выборке: "+date(row.optLong("firstObservedAt",-1)))
                                    Text("Последнее: "+date(row.optLong("lastObservedAt",-1)))
                                })
                            }
                        }
                        if(group.optInt("codeCount")>(codes?.length()?:0))Text("Сводка ограничена 50 кодами.")
                    }
                }
            }
    }
}
