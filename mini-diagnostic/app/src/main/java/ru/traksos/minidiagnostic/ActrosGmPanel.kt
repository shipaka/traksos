package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp

/** Scope the in-flight and final answers to the original truck, local alias and adapter. */
internal class ActrosGmState {
    private data class Owner(val truck:MiniSelectedRead,val alias:String,val adapter:String?)
    private var owner by mutableStateOf<Owner?>(null)
    var running by mutableStateOf(false)
        private set
    var rows by mutableStateOf(emptyList<MiniScanBlock>())
        private set
    var message by mutableStateOf("")
        private set
    fun matches(v:MiniSelectedRead,alias:String,adapter:String?)=owner==Owner(v,alias.trim(),adapter)
    fun begin(job:Mp3Operation.Composition,alias:String,adapter:String?) {
        owner=Owner(job.truck,alias.trim(),adapter)
        message=""
        rows=emptyList()
        running=true
    }
    fun observe(row:MiniScanBlock){
        if(!running)return
        rows=rows.filterNot{it.id==row.id}+row
    }
    fun finish(text:String,blocks:List<MiniScanBlock> = emptyList()){
        if(!running)return
        blocks.forEach(::observe)
        message=text
        running=false
    }
}

@Composable
internal fun ActrosGmPanel(truck:MiniSelectedRead,alias:String,adapter:String?,enabled:Boolean,ready:Boolean,
    state:ActrosGmState,status:String,connect:()->Unit,cancel:()->Unit,read:(Mp3Operation.Composition)->Unit){
    if(!ActrosGmRead.offered(truck))return
    val current=state.matches(truck,alias,adapter)
    val running=current && state.running
    var visible by remember(truck,alias){mutableStateOf(false)}
    OutlinedButton(onClick={visible=true},enabled=enabled || running,
        modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){
        Text(if(running)"Идёт опрос по составу GM" else "Actros MP3 · прочитать по составу GM")
    }
    if(!visible)return
    var job by remember(truck,alias,adapter){mutableStateOf(Mp3Operation.Composition(truck,false))}
    var choose by remember(truck,adapter){mutableStateOf(false)}
    var wire by remember(truck){mutableStateOf(false)}
    var confirm by remember(job,alias,adapter,enabled,ready){mutableStateOf(false)}
    fun select(next:Mp3Operation.Composition){
        job=next
        choose=false
        wire=false
    }
    MiniFullscreenDialog("Состав Actros MP3",{visible=false},canClose=!running){
        Column(Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text(truck.label,style=MaterialTheme.typography.titleMedium)
            if(running){
                LinearProgressIndicator(Modifier.fillMaxWidth())
                Text(status)
                OutlinedButton(onClick=cancel,modifier=Modifier.fillMaxWidth()){Text("Остановить чтение")}
            }
            if(current){
                state.rows.forEach{row->
                    Card(Modifier.fillMaxWidth()){
                        Column(Modifier.padding(12.dp)){
                            Text(row.title+" · "+row.id,style=MaterialTheme.typography.titleMedium)
                            row.ecuIdentity?.let{Text(it,style=MaterialTheme.typography.bodySmall)}
                            Text(row.summary)
                            val p=AddressedFaultProfile.entries.firstOrNull{it.name==row.id}
                            row.codes.forEach{code->
                                Text(code,style=MaterialTheme.typography.titleSmall)
                                if(row.complete)p?.actrosText(code)?.let{Text(it)}
                            }
                        }
                    }
                }
                if(state.message.isNotBlank())Text(state.message)
            }
            if(!running){
                Text("GM сообщает, какие блоки записаны в комплектации. Сам перечень не подтверждает связь с ними.")
                if(!ready)Button(onClick={visible=false;connect()},enabled=enabled){Text("Выбрать адаптер")}
                if(!confirm){
                    OutlinedButton(onClick={choose=!choose},modifier=Modifier.fillMaxWidth()){
                        Text(job.title+" · изменить")
                    }
                    if(choose){
                        listOf(Mp3Operation.Composition(truck,true),Mp3Operation.Composition(truck,false,identifyAll=true),
                            Mp3Operation.Composition(truck,false),
                            Mp3Operation.Composition(truck,false,extended=true),
                            Mp3Operation.Composition(truck,false,extended=true,details=true),
                            Mp3Operation.Composition(truck,false,samples=true)).forEach{choice->
                            TextButton(onClick={select(choice)}){Text(choice.title)}
                        }
                        Text("Один блок",style=MaterialTheme.typography.titleMedium)
                        ActrosGmRead.Target.entries.forEach{target->
                            if(target==ActrosGmRead.Target.ECU_07)
                                Text("Проверить связь без чтения ошибок",style=MaterialTheme.typography.titleMedium)
                            TextButton(onClick={select(Mp3Operation.Composition(truck,false,target))}){Text(target.title)}
                        }
                    }
                    TextButton(onClick={wire=!wire}){Text(if(wire)"Скрыть команды" else "Контакты и команды")}
                    if(wire){
                        Text("На стороне CDP+ используется K7, селектор 07. Отдельная L не включается. Биты 2, 7, 8, 14 совпадают с 19, у которого L на 15. Номера реле зависят от платы.")
                        Text("Каждая строка заканчивается CR. После открытия ждём подтверждение. После закрытия проверяем, что адаптер свободен.")
                        Text("Состав GM",style=MaterialTheme.typography.titleSmall)
                        Text(ActrosGmRead.rosterChain.joinToString("\n"),fontFamily=FontFamily.Monospace)
                        if(job.samples){
                            ActrosGmRead.Target.entries.filter{ActrosMp3Data.commands(it).isNotEmpty()}.forEach{
                                Text(it.title+" · "+it.key,style=MaterialTheme.typography.titleSmall)
                                Text(ActrosMp3Data.chain(it).joinToString("\n"),fontFamily=FontFamily.Monospace)
                            }
                        }else if(!job.inventoryOnly)ActrosGmRead.candidates(job.one,job.extended,job.identifyAll).forEach{
                            Text(it.title+" · "+it.key,style=MaterialTheme.typography.titleSmall)
                            Text((if(job.identifyAll)it.idChain else it.chain).joinToString("\n"),fontFamily=FontFamily.Monospace)
                            if(job.details){
                                val extra=if(it==ActrosGmRead.Target.GM)AddressedFaultRead.gmSearchCommands()
                                    else ActrosRecordedDetails.searchCommands(it.profile)
                                if(extra.isNotEmpty()){
                                    Text("Перед закрытием · только коды из текущего списка")
                                    Text(extra.joinToString("\n"),fontFamily=FontFamily.Monospace)
                                }
                            }
                        }
                    }
                    Button(onClick={confirm=true;choose=false;wire=false},enabled=enabled && ready && !choose,
                        modifier=Modifier.fillMaxWidth()){Text("Проверить выбор")}
                }else{
                    Text(job.title,style=MaterialTheme.typography.titleMedium)
                    if(job.identifyAll || job.extended || job.one?.precheck==true){
                        Text(when {
                            job.identifyAll || job.one?.linkOnly==true -> "Только опознавание. Список ошибок не запрашивается."
                            else -> "Дополнительные блоки проверяются по идентификатору. При несовпадении список не запрашивается. Полный проход по Bluetooth ещё не проверен на машине."
                        })
                        if(job.extended || job.one==ActrosGmRead.Target.ECU_A1)
                            Text("Для A1 Mini задаёт порог ожидания CDP+ в текущем сеансе. Без ответа *80 чтение остановится.")
                    }
                    if(job.details)Text("Подробности для GM, 20, 3D, 91, 97 и 9D читаются по полученным кодам. При отказе останется основной список. Статус активности не определён.")
                    if(job.samples)Text("Снимок MR, BS, GS, GM, EAPU, 91 и A1. Сначала Mini проверит состав и идентификатор. В результате будут байты HEX. Списки ошибок не запрашиваются.")
                    Text(miniReadSafety)
                    Text("Только CDP+ 3201. Сверьте исполнение MP3, питание и вывод K7 по схеме машины и кабеля. Пробный режим. При несовпадении состава адрес пропускается.")
                    Button(onClick={if(confirm){confirm=false;read(job)}},enabled=enabled && ready,
                        modifier=Modifier.fillMaxWidth()){Text("Подтверждаю K7 · начать чтение")}
                    TextButton(onClick={confirm=false}){Text("Вернуться к выбору")}
                }
            }
        }
    }
}
