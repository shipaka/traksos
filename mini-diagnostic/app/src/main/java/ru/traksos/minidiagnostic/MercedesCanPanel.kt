package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp

/** Bind attempts to the selection at start. Keep a previous good result across failures. */
internal class MercedesCanResults {
    private data class Target(val truck:MiniSelectedRead,val alias:String,val adapter:String?)
    private var target:Target?=null
    private var active=""
    private var pending:MercedesCanOem.Request?=null
    private var observed by mutableStateOf<Pair<MercedesCanCatalog.Path,String>?>(null)
    private var latest by mutableStateOf("")
    private var good by mutableStateOf("")
    fun start(req:MercedesCanOem.Request,alias:String,adapter:String?){
        val next=Target(req.truck,alias.trim(),adapter)
        if(target!=next){latest="";good=""}
        target=next
        active=req.label
        pending=req
        observed=null
    }
    fun finish(message:String,success:Boolean=false,row:MiniScanBlock?=null){
        if(active.isEmpty())return
        latest=active+"\n"+message
        if(success)good=latest
        val req=pending
        pending=null
        if(success && req!=null && req.expected==null && row!=null &&
            row.id=="MB_CAN_"+req.path.address && row.complete && row.linkOnly &&
            row.responded && !row.refused && row.codes.isEmpty()){
            val echo=row.ecuIdentity
            if(echo!=null && echo.startsWith("F191 · ")){
                val bytes=echo.removePrefix("F191 · ")
                if(MercedesCanOem.validId(bytes))observed=req.path to bytes
            }
        }
        active=""
    }
    fun reference(truck:MiniSelectedRead,alias:String,adapter:String?,path:MercedesCanCatalog.Path):String? {
        if(adapter.isNullOrBlank() || target!=Target(truck,alias.trim(),adapter) || active.isNotEmpty())return null
        return observed?.takeIf{it.first===path}?.second
    }
    fun visible(truck:MiniSelectedRead,alias:String,adapter:String?)=
        if(target!=Target(truck,alias.trim(),adapter))emptyList()
        else listOf(latest,good).filter{it.isNotBlank()}.distinct()
}

@Composable
internal fun MercedesCanPanel(truck:MiniSelectedRead,alias:String,adapter:String?,enabled:Boolean,ready:Boolean,
    running:Boolean,status:String,attempts:List<String>,sample:(MercedesCanCatalog.Path)->String?,connect:()->Unit,cancel:()->Unit,
    read:(MercedesCanOem.Request)->Unit){
    val paths=remember(truck){MercedesCanCatalog.routes(truck)}
    if(paths.isEmpty())return
    var show by remember(truck,alias){mutableStateOf(false)}
    Button(onClick={show=true},enabled=enabled || running,modifier=Modifier.fillMaxWidth().heightIn(min=54.dp)){
        Text(if(running)"Mercedes · идёт чтение" else "Mercedes · один блок на стенде")
    }
    if(!show)return
    var selected by remember(truck,alias,adapter){mutableStateOf<MercedesCanCatalog.Path?>(null)}
    val path=selected
    var filter by remember(paths){mutableStateOf("")}
    var dtc by remember(path){mutableStateOf(false)}
    var reference by remember(path,alias,truck,adapter,attempts){mutableStateOf("")}
    var wire by remember(path){mutableStateOf(false)}
    var confirmed by remember(path,dtc,reference,enabled,ready,adapter){mutableStateOf(false)}
    val scroll=rememberScrollState()
    LaunchedEffect(path,running){scroll.scrollTo(0)}
    MiniFullscreenDialog("Стенд Mercedes",{show=false},canClose=!running){
        Column(Modifier.fillMaxWidth().weight(1f).verticalScroll(scroll).padding(16.dp),
            verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text(truck.label,style=MaterialTheme.typography.titleLarge)
            if(running){
                LinearProgressIndicator(Modifier.fillMaxWidth())
                Text(status)
                OutlinedButton(onClick=cancel,modifier=Modifier.fillMaxWidth()){Text("Остановить чтение")}
            }else{
                attempts.forEachIndexed{i,msg->
                    Text(if(i==0)"Последний результат" else "Предыдущее успешное чтение",
                        style=MaterialTheme.typography.titleMedium)
                    SelectionContainer{Text(msg)}
                }
                Text("Только изолированный стенд CDP+ 3200 или 3201. Сверьте блок, адрес и жгут по схеме. Применимость на машине не проверена.")
                if(!ready)OutlinedButton(onClick={show=false;connect()},enabled=enabled){Text("Выбрать адаптер")}
                if(path==null){
                    Text("Возможные блоки · "+paths.size,style=MaterialTheme.typography.titleMedium)
                    OutlinedTextField(filter,{filter=it.take(25)},label={Text("Название или адрес")},singleLine=true,
                        modifier=Modifier.fillMaxWidth())
                    val found=paths.filter{it.title.contains(filter.trim(),ignoreCase=true)}
                    if(found.isEmpty())Text("Такого блока в этой подборке нет")
                    found.forEach{item->
                        OutlinedButton(onClick={selected=item},modifier=Modifier.fillMaxWidth()){Text(item.title)}
                    }
                }else{
                    Text(path.title,style=MaterialTheme.typography.titleLarge)
                    TextButton(onClick={selected=null}){Text("Выбрать другой блок")}
                    Text("CAN · 6/14 · 500 кбит/с\nЗапрос "+path.tx+" · ответ "+path.rx)
                    Text("Сначала опознайте блок. Для чтения ошибок сверьте F191 с известным образцом. При несовпадении Mini закроет канал.")
                    Row(verticalAlignment=Alignment.CenterVertically){
                        Text("Читать ошибки",Modifier.weight(1f))
                        Switch(dtc,{dtc=it})
                    }
                    if(dtc){
                        sample(path)?.let{value->
                            Text("Сравните полученный F191 с известным образцом для этого блока. После подтверждения Mini заново запросит F191.")
                            SelectionContainer{Text(value.chunked(2).joinToString(" "),fontFamily=FontFamily.Monospace)}
                            OutlinedButton(onClick={reference=value;confirmed=false},enabled=enabled && ready){
                                Text("Образец совпадает · подставить")
                            }
                        }
                        OutlinedTextField(reference,{s->
                            val v=s.filterNot{it.isWhitespace()}.uppercase()
                            if(v.length<=256 && v.all{it in "0123456789ABCDEF"})reference=v
                        },label={Text("Образец F191 · HEX без 62 F1 91")},modifier=Modifier.fillMaxWidth())
                        if(!MercedesCanOem.validId(reference))Text("Введите полные байты идентификатора")
                    }
                    TextButton(onClick={wire=!wire}){Text(if(wire)"Скрыть команды" else "Показать команды CDP+")}
                    if(wire)SelectionContainer{Text(listOfNotNull("*20A","*201","*203",path.opening,
                        MercedesCanOem.listCommand.takeIf{dtc},"*607","*203").joinToString("\n"),fontFamily=FontFamily.Monospace)}
                    Row(verticalAlignment=Alignment.CenterVertically){
                        Checkbox(confirmed,{confirmed=it},enabled=enabled && ready)
                        Text("Стенд изолирован. Проверены питание, блок, адрес и контакты 6/14.")
                    }
                    Button(onClick={
                        if(confirmed && ready && enabled){
                            val req=MercedesCanOem.Request(truck,path,reference.takeIf{dtc},confirmed)
                            confirmed=false
                            read(req)
                        }
                    },enabled=confirmed && enabled && ready && (!dtc || MercedesCanOem.validId(reference)),
                        modifier=Modifier.fillMaxWidth()){
                        Text(if(dtc)"Сверить блок и прочитать ошибки" else "Опознать один блок")
                    }
                }
            }
        }
    }
}
