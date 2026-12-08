package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

// Offline normalized complete frames from one physical address pair, not native CDP+ packets.
// Time thresholds bound analysis, not a Mercedes protocol timing specification.
data class MercedesKwpSessionReview(val results:List<MercedesKwpDtcResult>,val notes:List<String>,val invalid:Boolean)
object MercedesKwpSession {
    const val MAX_INPUT=16384
    private val byteHex=Regex("(?:[0-9A-Fa-f]{2}){3,260}")
    fun review(input:String,testerText:String,ecuText:String):MercedesKwpSessionReview{
        fun fail(reason:String)=MercedesKwpSessionReview(emptyList(),listOf(reason),true)
        fun addr(s:String)=s.trim().takeIf{it.matches(Regex("[0-9A-Fa-f]{2}"))}?.toInt(16)
        val tester=addr(testerText)?:return fail("Нужен адрес тестера из записи")
        val ecu=addr(ecuText)?:return fail("Нужен адрес ЭБУ из записи")
        if(tester==ecu||input.length>MAX_INPUT)return fail("Некорректные адреса или длина")
        val lines=input.lineSequence().filter{it.isNotBlank()}.toList()
        if(lines.size !in 1..128)return fail("Нужны 1–128 полных кадров")
        var prev=-1L
        var pending:String?=null
        var started=0L
        val results=mutableListOf<MercedesKwpDtcResult>()
        val notes=mutableListOf<String>()
        for((i,line) in lines.withIndex()){
            fun bad(reason:String)=fail("Строка "+(i+1)+": "+reason)
            val p=line.trim().split(Regex("\\s+"))
            if(p.size!=3)return bad("Требуется время TX/RX слитный HEX")
            val time=p[0].takeIf{it.matches(Regex("[0-9]{1,15}"))}?.toLongOrNull()?:return bad("Время")
            if(time<prev)return bad("Нарушена последовательность")
            prev=time
            val tx=p[1]=="TX"
            if(!tx&&p[1]!="RX")return bad("Направление")
            if(!byteHex.matches(p[2]))return bad("HEX")
            val raw=p[2].chunked(2).map{it.toInt(16).toByte()}.toByteArray()
            val frame=KwpFrameDecoder.decode(raw) as? KwpFrameResult.Frame?:return bad("Длина или контрольная сумма")
            if(!(if(tx)KwpResponseAddress.matches(frame,ecu,tester)else KwpResponseAddress.matches(frame,tester,ecu)))return bad("Не совпадают физические адреса")
            if(pending!=null&&time-started>5000)return bad("Истёк предел ожидания; поздний ответ нельзя надёжно сопоставить. Нужна отдельная запись сеанса.")
            val sid=frame.payload.first()
            if(tx){
                if(pending!=null)return bad("Новый запрос до окончательного ответа 18; сопоставление неоднозначно")
                if(sid==0x18){pending=p[2];started=time}
                continue
            }
            if(sid!=0x58&&(sid!=0x7F||frame.payload.getOrNull(1)!=0x18)){
                if(pending!=null)return bad("Посторонний ответ при ожидании 18; сопоставление неоднозначно")
                continue
            }
            val q=pending
            if(q==null)return bad("Ответ 18 без сопоставленного запроса")
            val r=MercedesKwpDtcDecoder.decodeFrames(q,p[2],testerText,ecuText)
            if(r is MercedesKwpDtcResult.Negative&&r.reason==0x78){
                notes.add("ЭБУ сообщил ожидание 7F 18 78")
                continue
            }
            if(r is MercedesKwpDtcResult.Invalid)return bad("Неподдерживаемый ответ: "+r.reason)
            results.add(r)
            pending=null
        }
        if(pending!=null)return fail("Запись заканчивается без окончательного ответа; результаты не подтверждены")
        return MercedesKwpSessionReview(results.toList(),notes.toList(),false)
    }
}
@Composable
fun MercedesKwpSessionDialog(onClose:()->Unit){
    var tester by remember{mutableStateOf("")}
    var ecu by remember{mutableStateOf("")}
    var trace by remember{mutableStateOf("")}
    var result by remember{mutableStateOf<MercedesKwpSessionReview?>(null)}
    AlertDialog(onDismissRequest=onClose,title={Text("KWP · записанный сеанс")},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Нормализованная запись одной пары адресов: время мс, TX/RX, полный слитный HEX кадра. Не исходный USB-файл Autocom. Никаких команд.")
            OutlinedTextField(tester,{if(it.length<=2){tester=it;result=null}},label={Text("Адрес тестера HEX")},singleLine=true)
            OutlinedTextField(ecu,{if(it.length<=2){ecu=it;result=null}},label={Text("Адрес ЭБУ HEX")},singleLine=true)
            OutlinedTextField(trace,{if(it.length<=MercedesKwpSession.MAX_INPUT){trace=it;result=null}},label={Text("Запись сеанса")},minLines=4,maxLines=8,modifier=Modifier.fillMaxWidth())
            MiniTextImportButton("Загрузить запись KWP", MercedesKwpSession.MAX_INPUT){trace=it;result=null}
            Button(onClick={result=MercedesKwpSession.review(trace,tester,ecu)},enabled=trace.isNotBlank()&&tester.length==2&&ecu.length==2,modifier=Modifier.fillMaxWidth()){Text("Найти ответы с DTC")}
            result?.let{r->
                Text(if(r.invalid)"Запись отклонена" else "Сопоставленных ответов: "+r.results.size)
                r.results.forEach{Text(MercedesKwpDtcDecoder.report(it))}
                r.notes.forEach{Text(it)}
                Text("Состояние ЭБУ и полнота диагностики не установлены.")
            }
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
