package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import java.util.Locale

// Offline service payloads ONLY, without KWP header or checksum.
// DaimlerChrysler KWP requirements v2.2 (2002), section 3.6.2–3.6.5.
// Not verified against truck MR/FR. Never infer a specific ECU or issue commands.
data class MercedesKwpDtc(val rawCode:Int,val status:Int)
sealed interface MercedesKwpDtcResult {
    data class Records(val requestMode:Int,val codes:List<MercedesKwpDtc>):MercedesKwpDtcResult
    data class CountOnly(val count:Int):MercedesKwpDtcResult
    data class Negative(val reason:Int):MercedesKwpDtcResult
    data class Invalid(val reason:String):MercedesKwpDtcResult
}
object MercedesKwpDtcDecoder {
    fun hex(value:Int,width:Int=2):String=String.format(Locale.ROOT,"%0"+width+"X",value)
    private fun parse(text:String):List<Int>? {
        if(text.length>4096)return null
        val s=text.trim()
        if(s.isEmpty())return null
        val tokens=if(s.any {it.isWhitespace()})s.split(Regex("\\s+")) else s.chunked(2)
        if(tokens.any{!it.matches(Regex("[0-9A-Fa-f]{2}"))})return null
        return tokens.map{it.toInt(16)}
    }
    fun decode(request:String,response:String):MercedesKwpDtcResult {
        fun bad(reason:String)=MercedesKwpDtcResult.Invalid(reason)
        val q=parse(request)?:return bad("Неверный HEX запроса")
        val r=parse(response)?:return bad("Неверный HEX ответа")
        if(q.size!=4||q[0]!=0x18||q[1] !in listOf(0,1,2,3,4,0xE0))return bad("Нужен подтверждённый запрос 18 из записи")
        if(r[0]==0x7F){
            if(r.size!=3||r[1]!=0x18)return bad("Отказ не соответствует запросу 18")
            return MercedesKwpDtcResult.Negative(r[2])
        }
        if(r[0]!=0x58)return bad("Не ответ 58")
        if(q[1]==0xE0){
            if(r.size!=3)return bad("Неверная длина расширенного счётчика")
            return MercedesKwpDtcResult.CountOnly((r[1] shl 8) or r[2])
        }
        if(r.size<2||r.size!=2+3*r[1])return bad("Число DTC не совпадает с длиной ответа")
        val codes=r.drop(2).chunked(3).map{MercedesKwpDtc((it[0] shl 8) or it[1],it[2])}
        if(codes.map{it.rawCode}.distinct().size!=codes.size)return bad("Повтор кода в одном ответе")
        return MercedesKwpDtcResult.Records(q[1],codes)
    }
    // Full recorded frames: reject unverified headers, mismatched physical addresses
    // and checksums before interpreting service payloads. This does not establish
    // the source, timing, direction or truck-specific implementation.
    fun decodeFrames(request:String,response:String,testerText:String,ecuText:String):MercedesKwpDtcResult {
        fun invalid(reason:String)=MercedesKwpDtcResult.Invalid(reason)
        fun address(text:String)=text.trim().takeIf { it.matches(Regex("[0-9A-Fa-f]{2}")) }?.toInt(16)
        val tester=address(testerText)?:return invalid("Нужен адрес тестера из записи")
        val ecu=address(ecuText)?:return invalid("Нужен адрес ЭБУ из записи")
        if(tester==ecu)return invalid("Адреса совпадают")
        val q=parse(request)?.map{it.toByte()}?.toByteArray()?:return invalid("Неверный HEX запроса")
        val r=parse(response)?.map{it.toByte()}?.toByteArray()?:return invalid("Неверный HEX ответа")
        val tx=KwpFrameDecoder.decode(q) as? KwpFrameResult.Frame?:return invalid("Запрос: ошибка длины, заголовка или контрольной суммы")
        val rx=KwpFrameDecoder.decode(r) as? KwpFrameResult.Frame?:return invalid("Ответ: ошибка длины, заголовка или контрольной суммы")
        if(!KwpResponseAddress.matches(tx,ecu,tester)||!KwpResponseAddress.matches(rx,tester,ecu))
            return invalid("Адреса физического запроса и ответа не совпадают с указанными")
        return decode(tx.payload.joinToString(" "){hex(it)},rx.payload.joinToString(" "){hex(it)})
    }
    fun report(result:MercedesKwpDtcResult):String=when(result){
        is MercedesKwpDtcResult.Invalid -> "Не разобрано: "+result.reason
        is MercedesKwpDtcResult.Negative -> "Отказ 7F 18 "+hex(result.reason)+"; память ошибок не прочитана"
        is MercedesKwpDtcResult.CountOnly -> "Число поддерживаемых DTC: "+result.count+"; список ошибок не получен"
        is MercedesKwpDtcResult.Records -> if(result.codes.isEmpty())"В этом ответе 0 записей; состояние ЭБУ неизвестно"
            else result.codes.joinToString("\n"){ "DTC HEX "+hex(it.rawCode,4)+" · статус HEX "+hex(it.status) }+
                "\nАктивность, формат отображения и расшифровка требуют подтверждения профиля."
    }
}
@Composable
fun MercedesKwpDtcDialog(onClose:()->Unit){
    var request by remember{mutableStateOf("")}
    var response by remember{mutableStateOf("")}
    var result by remember{mutableStateOf<MercedesKwpDtcResult?>(null)}
    var completeFrames by remember{mutableStateOf(true)}
    var sessionOpen by remember{mutableStateOf(false)}
    var tester by remember{mutableStateOf("")}
    var ecu by remember{mutableStateOf("")}
    if(sessionOpen) MercedesKwpSessionDialog { sessionOpen=false }
    else AlertDialog(onDismissRequest=onClose,title={Text("KWP2000 · разбор записанного DTC")},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Формат DaimlerChrysler 2002, применимость к грузовым MR/FR не подтверждена. Ничего не отправляется.")
            Row { Checkbox(checked=completeFrames,onCheckedChange={completeFrames=it;result=null;request="";response=""}); Text("Полные записанные KWP-кадры (с заголовком и контрольной суммой)") }
            if(completeFrames){
                OutlinedTextField(tester,{if(it.length<=2){tester=it;result=null}},label={Text("Адрес тестера HEX из записи")},modifier=Modifier.fillMaxWidth(),singleLine=true)
                OutlinedTextField(ecu,{if(it.length<=2){ecu=it;result=null}},label={Text("Адрес ЭБУ HEX из записи")},modifier=Modifier.fillMaxWidth(),singleLine=true)
            } else Text("Только полезные данные запроса и ответа. Целостность и адреса не проверяются.")
            OutlinedTextField(request,{if(it.length<=4096){request=it;result=null}},label={Text("Записанный запрос 18")},modifier=Modifier.fillMaxWidth())
            OutlinedTextField(response,{if(it.length<=4096){response=it;result=null}},label={Text("Записанный ответ 58 / 7F")},modifier=Modifier.fillMaxWidth(),minLines=3)
            Button(onClick={result=if(completeFrames) MercedesKwpDtcDecoder.decodeFrames(request,response,tester,ecu) else MercedesKwpDtcDecoder.decode(request,response)},enabled=request.isNotBlank()&&response.isNotBlank()&&(!completeFrames||(tester.length==2&&ecu.length==2)),modifier=Modifier.fillMaxWidth()){Text("Разобрать коды")}
            result?.let{Text(MercedesKwpDtcDecoder.report(it))}
            OutlinedButton(onClick={sessionOpen=true},modifier=Modifier.fillMaxWidth()){Text("Разобрать целую запись сеанса KWP")}
            Text("Не вводите VIN и идентификаторы. Нет автоматического сопоставления HEX с десятичными кодами панели Mercedes.")
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
