package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/** Two recent attempts, never reassigned to the currently highlighted block. */
internal class MiniVolvoResults {
    private data class Target(val truck:MiniSelectedRead,val alias:String,val adapter:String?)
    private var target:Target?=null
    private var active=""
    private var attempts by mutableStateOf(emptyList<String>())
    fun start(req:MiniVolvoRead.Request,alias:String,adapter:String?){
        val next=Target(requireNotNull(req.truck),alias.trim(),adapter)
        if(target!=next)attempts=emptyList()
        target=next
        active=req.label
    }
    fun finish(message:String){
        if(active.isEmpty())return
        attempts=listOf(active+"\n"+message)+attempts.take(1)
        active=""
    }
    fun visible(truck:MiniSelectedRead,alias:String,adapter:String?)=
        attempts.takeIf{target==Target(truck,alias.trim(),adapter)}.orEmpty()
}

@Composable
private fun VolvoOption(text:String,value:Boolean,change:(Boolean)->Unit){
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
        Text(text,Modifier.weight(1f))
        Switch(checked=value,onCheckedChange=change)
    }
}

@Composable
internal fun MiniVolvoPanel(truck:MiniSelectedRead,alias:String,adapter:String?,enabled:Boolean,ready:Boolean,
    running:Boolean,status:String,attempts:List<String>,connect:()->Unit,cancel:()->Unit,
    network:(()->Unit)?,read:(MiniVolvoRead.Request)->Unit){
    val paths=remember(truck){MiniVolvoRead.routes(truck)}
    if(paths.isEmpty())return
    var show by remember(truck,alias){mutableStateOf(false)}
    Button(onClick={show=true},enabled=enabled || running,
        modifier=Modifier.fillMaxWidth().heightIn(min=54.dp)){
        Text(if(running)"Volvo · идёт чтение" else "Volvo · ошибки одного блока")
    }
    if(!show)return
    val groups=remember(paths){paths.groupBy{it.channel().substringBefore(" · ")}}
    var group by remember(paths,adapter){mutableStateOf(groups.keys.first())}
    val listed=remember(truck){MiniVolvoRead.listed(truck)}
    var all by remember(group,truck){mutableStateOf(false)}
    var selected by remember(group,adapter){mutableStateOf<Routes15.Path?>(null)}
    val path=selected
    var picking by remember(group,adapter){mutableStateOf(true)}
    var direct by remember(path){mutableStateOf(false)}
    var d4 by remember(path){mutableStateOf(false)}
    var detail by remember(path){mutableStateOf(false)}
    var confirm by remember(path,direct,d4,detail,enabled,ready,adapter){mutableStateOf(false)}
    var previous by remember(attempts){mutableStateOf(false)}
    MiniFullscreenDialog("Ошибки Volvo",{show=false},canClose=!running){
        Column(Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text(truck.label,style=MaterialTheme.typography.titleLarge)
            if(running){
                LinearProgressIndicator(Modifier.fillMaxWidth())
                Text(status)
                OutlinedButton(onClick=cancel,modifier=Modifier.fillMaxWidth()){Text("Остановить чтение")}
            }
            if(attempts.isNotEmpty()){
                Card(Modifier.fillMaxWidth()){
                    Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                        Text(if(running)"Предыдущее чтение" else "Последняя попытка",style=MaterialTheme.typography.titleMedium)
                        Text(attempts.first())
                        if(attempts.size>1){
                            TextButton(onClick={previous=!previous}){Text(if(previous)"Скрыть предыдущую попытку" else "Сравнить с предыдущей попыткой")}
                            if(previous)Text(attempts[1])
                        }
                    }
                }
            }
            if(!running){
                if(!ready){
                    Text("Для чтения выберите сопряжённый Autocom CDP+ 3200 или 3201.")
                    Button(onClick={show=false;connect()},enabled=enabled){Text("Выбрать адаптер")}
                }
                if(!confirm){
                    Text("Канал диагностики",style=MaterialTheme.typography.titleMedium)
                    if(groups.size>1)Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                        groups.keys.forEach { name->
                            FilterChip(selected=name==group,onClick={group=name},label={Text(name)})
                        }
                    }else Text(group)
                    if(picking || path==null){
                        Text("Выберите один блок по комплектации машины. Совместимость с этим шасси не проверена.")
                        val byModel=listed.isNotEmpty() && group=="J1708"
                        if(byModel){
                            Text("По каталогу для этого года · "+listed.size+" блоков")
                            TextButton(onClick={all=!all}){
                                Text(if(all)"Оставить только варианты из каталога" else "Показать также остальные MID")
                            }
                        }
                        val rows=groups.getValue(group).filter{!byModel || all || it.mid in listed}
                        rows.sortedBy{if(byModel && it.mid !in listed)1 else 0}.forEach { p->
                            OutlinedButton(onClick={selected=p;picking=false},modifier=Modifier.fillMaxWidth()){
                                Text(p.title()+(if(byModel && p.mid !in listed)" · уточнить" else ""))
                            }
                        }
                    }else{
                        OutlinedButton(onClick={picking=true},modifier=Modifier.fillMaxWidth()){Text(path.title()+" · сменить")}
                        VolvoOption("Сразу запросить ошибки без идентификации",direct){
                            direct=it;d4=false;detail=false
                        }
                        if(!direct && path.legacy()){
                            if(path.key=="J88")VolvoOption("Расширенные ошибки D4 · только EBS V498",d4){d4=it}
                            VolvoOption("Подробности кодов PID 194",detail){detail=it}
                        }
                    }
                }
                if(path!=null && !picking){
                    val req=MiniVolvoRead.Request(truck,path.key,direct,d4,detail)
                    if(path.legacy()){
                        Text("J1708 / J1587 · 9600 бит/с. "+MiniVolvoRead.wiring(truck))
                    }else{
                        Text("CAN · 500 кбит/с · контакты 6 и 14\nЗапрос "+path.tx+" · ответ "+path.rx)
                        if(path.source=="hypothesis" || path.source=="catalog_calculation")
                            Text("Адрес запроса расчётный. Проверьте адрес и распиновку по документации машины.")
                    }
                    if(confirm){
                        Text(req.title,style=MaterialTheme.typography.titleMedium)
                        Text(req.mode)
                        Text("Проверяйте на стоящей машине. Подтвердите питание, кабель и выбранную линию. Чтение одного блока без удаления ошибок.")
                        Button(onClick={if(confirm){confirm=false;previous=false;read(req)}},
                            enabled=enabled && ready,modifier=Modifier.fillMaxWidth()){Text("Подтверждаю · читать ошибки")}
                        TextButton(onClick={confirm=false}){Text("Вернуться к выбору")}
                    }else{
                        Button(onClick={confirm=true},enabled=enabled && ready,modifier=Modifier.fillMaxWidth()){
                            Text("Проверить подключение и выбор")
                        }
                    }
                }
                if(network!=null && !confirm && attempts.isNotEmpty()){
                    TextButton(onClick={show=false;network()},enabled=enabled && ready){
                        Text("Перейти к отдельному чтению сети J1939")
                    }
                }
            }
        }
    }
}
