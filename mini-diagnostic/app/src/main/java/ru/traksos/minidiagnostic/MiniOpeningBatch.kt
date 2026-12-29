package ru.traksos.minidiagnostic

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/** Offline only. One logical CDP frame per line. Do not retain a partial match
 * across an unknown command, a different opening, or the end of the session. */
internal object MiniOpeningBatch {
    data class Hit(val opening:String,val exact:List<String>,val channel:List<String>,
                   val template:List<String>,val codes:List<String>?,val status:String?)
    private val known by lazy {MiniProfileIndex.rows.filter{!it.excluded && it.opening.isNotBlank()}.groupBy{it.opening}}
    private val man by lazy {MiniProfileIndex.rows.filter{it.make=="MAN" && it.state=="k3" && !it.excluded}
        .groupBy{"*6"+it.pattern}}
    private val opening=Regex("[*](668|66A|64B)_[0-9A-F_]{4,250}#?")
    private fun refs(rows:List<MiniProfileIndex.Variant>)=rows.map{it.make+" "+it.ref}
    fun scan(text:String):List<Hit>{
        if(text.length>131072)return emptyList()
        val lines=text.lineSequence().map{it.trim()}.filter{it.isNotEmpty()}.toList()
        val out=mutableListOf<Hit>()
        for((i,cmd) in lines.withIndex()){
            if(cmd!="*66F_80" && !opening.matches(cmd))continue
            val exact=known[cmd].orEmpty()
            val channel=if(cmd.startsWith("*668_"))MiniUdsProfileCheck.candidates(cmd)-exact.toSet() else emptyList()
            val template=man[cmd].orEmpty()
            val exchange=lines.subList(i+1,minOf(i+8,lines.size))
            val codes=if(cmd.startsWith("*668_") && (exact.isNotEmpty() || channel.isNotEmpty()))
                volvo(cmd,exchange)
                else if(exact.isNotEmpty() && cmd.startsWith("*66A_1_250_"))scania(exchange) else null
            val status=when(exchange.firstOrNull()){
                "*Wrong cable!"->"Адаптер отклонил кабель"
                "*255"->"Данные блока не получены"
                else->null
            }?.let{it+if(exchange.getOrNull(1)=="*607" && exchange.getOrNull(2)=="*1")
                " · закрытие подтверждено" else " · закрытие не подтверждено"}
            out.add(Hit(cmd,refs(exact),refs(channel),refs(template),codes,status))
        }
        return out
    }

    private fun scania(x:List<String>):List<String>?{
        if(x.take(2)!=listOf("*256","*608_1A_80") || x.size!=7)return null
        if(!ScaniaS6.hasIdentity(x[2]) || x[3]!="*608_17_FF_FF" ||
            x[5]!="*607" || x[6]!="*1")return null
        return ScaniaS6.decode(x[4])
    }

    private fun volvo(cmd:String,x:List<String>):List<String>?{
        if(!cmd.endsWith("_22_F1_91#"))return null
        val start=if(x.take(2)==listOf("*256","*606T"))2 else 0
        val id=x.getOrNull(start) ?:return null
        if(CdpFieldRead.identity(CdpBtBenchProfile.VOLVO_FH4_ENGINE,id)==null)return null
        if(x.getOrNull(start+1)!="*608_19_02_FF" || x.getOrNull(start+3)!="*607" ||
            x.getOrNull(start+4)!="*1")return null
        val reply=x.getOrNull(start+2) ?:return null
        if(!reply.startsWith("*89 2 ") || reply.length>16384)return null
        val bytes=reply.drop(1).split(' ').map{
            val n=it.toIntOrNull() ?:return null
            if(n !in 0..255 || it!=n.toString())return null
            n.toString(16).padStart(2,'0')
        }
        return MiniUdsProfileCheck.decode(bytes.joinToString(" "))
    }
}

@Composable
internal fun MiniBatchDialog(close:()->Unit){
    var input by remember{mutableStateOf("")}
    var hits by remember{mutableStateOf<List<MiniOpeningBatch.Hit>?>(null)}
    val scope=rememberCoroutineScope()
    val context=LocalContext.current
    var loading by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf(false)}
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.GetContent()){uri->
        if(uri!=null){
            loading=true
            input=""
            hits=null
            error=false
            scope.launch{
                try{
                    hits=withContext(Dispatchers.IO){
                        requireNotNull(context.contentResolver.openInputStream(uri)).use{MiniVolvoTrace.scan(it)}
                    }
                }catch(e:CancellationException){throw e}
                catch(e:Exception){error=true}
                finally{loading=false}
            }
        }
    }
    MiniFullscreenDialog("Сверка записей CDP+",close,showConnection=false){
        Column(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text("По одному сообщению на строку без времени и меток. Проверяются *668, *66A и *64B. Передачи в адаптер нет.")
            TextButton(onClick={picker.launch("*/*")},enabled=!loading){Text("Открыть Bluetooth PCAPNG · до 32 МБ")}
            if(loading)Text("Читаем запись…")
            if(error)Text("Нужна запись Bluetooth HCI H4 с одним интерфейсом. Проверьте формат и размер.")
            OutlinedTextField(input,{input=it.take(131073);hits=null;error=false},enabled=!loading,maxLines=5,label={Text("Команды и ответы CDP+")})
            if(input.length>131072)Text("Слишком большой фрагмент. Разделите по сеансам.")
            Button(onClick={hits=MiniOpeningBatch.scan(input)},enabled=input.isNotBlank() && input.length<=131072){Text("Сопоставить")}
            hits?.let{result->
                Text("Строк открытия · "+result.size+"   Списков ошибок · "+result.count{it.codes!=null})
                Text("Совпадение строки или канала не подтверждает модель ЭБУ.",style=MaterialTheme.typography.bodySmall)
                LazyColumn(Modifier.weight(1f)){
                    items(result){hit->
                        hit.status?.let{Text(it)}
                        Text(hit.opening,style=MaterialTheme.typography.bodySmall)
                        if(hit.exact.isNotEmpty())Text("Открытие из записи · "+hit.exact.joinToString())
                        if(hit.channel.isNotEmpty())Text("Только пара ID и канал · "+hit.channel.joinToString())
                        if(hit.template.isNotEmpty())Text("Шаблон MAN · "+hit.template.joinToString())
                        if(hit.exact.isEmpty() && hit.channel.isEmpty() && hit.template.isEmpty())Text("Нет совпадения")
                        hit.codes?.let{Text(if(it.isEmpty())"Пустой список в записи" else it.joinToString("\n"))}
                        Spacer(Modifier.height(12.dp))
                    }
                }
            }
        }
    }
}
