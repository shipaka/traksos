package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

internal object MiniIdentityPanelData {
    val modes=listOf("OBD · ответ CDP","J1939","J1587 · PID 243","Scania S6","Actros MP3","Knorr","Isuzu","UDS · адреса CAN")
    val profiles=linkedMapOf(
        "4HK1" to "9isuzu4hk1tc_1", "Smoother" to "9isuzusmoother_1",
        "Easyshift" to "9isuzusmoother_easyshift_1","ABS / ESC" to "9hd_isuzu_abs_esc_1",
        "Камера VAT" to "9hd_isuzu_camera_vat_1","SRS Denso" to "9hd_isuzu_srs_denso_nf_serie_1",
        "LDWS" to "9hd_isuzu_vat_ldws_1")
    private const val invalid="Нет совпадения. Проверьте формат, профиль и полноту ответа."
    private val isuzuNumbers=mapOf(
        "97536098" to "DCU · 4HK1 · 2016 · AT · SB18-L-002C",
        "97536099" to "DCU · 4HK1 · 2017 · AT · SB18-L-002C",
        "97536100" to "DCU · 4HK1 · 2018 · AT · SB18-L-002C",
        "97536101" to "DCU · 4HK1 · 2019 · AT · SB18-L-002C",
        "98276621" to "DCU · 4HK1 · 2011 · MT · SB14-L-002A",
        "98276622" to "DCU · 4HK1 · 2011 · AT · SB14-L-002A",
        "98276623" to "DCU · 4JJ1 · 2011 · AT · SB14-L-002A",
        "98276624" to "DCU · 4HK1 · 2012 · MT · SB14-L-002A",
        "98276625" to "DCU · 4HK1 · 2012 · AT · SB14-L-002A",
        "98276626" to "DCU · 4JJ1 · 2012 · AT · SB14-L-002A",
        "98276627" to "DCU · 4HK1 · 2013 · MT · SB14-L-002A",
        "98276628" to "DCU · 4HK1 · 2013 · AT · SB14-L-002A",
        "98276629" to "DCU · 4HK1 · 2014 · AT · SB14-L-002A",
        "98276630" to "DCU · 4JJ1 · 2013 · AT · SB14-L-002A",
        "98276631" to "DCU · 4HK1 · 2015 · AT · SB14-L-002A",
        "98276632" to "DCU · 4JJ1 · 2014 · AT · SB14-L-002A",
        "98357581" to "ECM · 4HK1 · 2017 · AT · SB16-L-001",
        "98357584" to "ECM · 4HK1 · 2016 · AT · SB16-L-001"
    )
    fun scania(address:String,opening:String?,response:String?):String? {
        if(opening==null || response==null || !address.matches(Regex("[0-9A-F]{2}")))return null
        if(!opening.startsWith("*66A_1_250_18DA"+address+"FA_18DAFA"+address+"_"))return null
        val match=MiniEcuIdentity.check("SC",opening,"*608_1A_80",response)
        return match.tag.takeIf{match.status==MiniEcuIdentity.Status.SIGNATURE}
    }
    val obdProfiles=listOf("Общие OBD","Mercedes-Benz","MAN","Isuzu 4HK1","Isuzu 6HK1")
    private fun faults(input:String,profile:String):String {
        val records=input.lines()
        if(records.size !in 1..3)return invalid
        val totals=linkedMapOf<String,String>()
        val codes=linkedMapOf<String,MutableSet<String>>()
        for(record in records){
            val svc=record.take(6).uppercase()
            if(svc !in setOf("*01 43","*01 47","*01 4A") || svc in totals)return invalid
            val lines=MiniRecordedObd.report(record).lines()
            if(!lines.first().contains(" · "))return invalid
            totals[svc]=lines.first()
            for(code in lines.drop(1))codes.getOrPut(code){linkedSetOf()}.add(lines.first().substringBefore(" · "))
        }
        val make=profile.substringBefore(" ")
        val engine=profile.substringAfter(" ","")
        return buildString {
            append(totals.values.joinToString("\n"))
            if(records.size>1)append("\nРазных кодов · "+codes.size)
            for((code,statuses) in codes){
                append("\n\n"+code)
                if(records.size>1)append(" · "+statuses.joinToString(", "))
                append(" · "+(MiniCardLookup.obdSummary(code,make,engine)
                    ?: "Для выбранного профиля нет подтверждённой расшифровки"))
            }
        }
    }

    fun parse(mode:Int,source:String,query:String,raw:String,obdProfile:String=obdProfiles.first()):String{
        if(raw.length !in 1..8192 || source.length>256 || query.length>256)return invalid
        val input=raw.trimEnd('\r','\n')
        if(mode==7)return MiniCanIdentity.review(input)
        if(mode==0){
            if(input.startsWith("*01 41 1C ",ignoreCase=true)){
                val value=input.substring(10)
                if(!value.matches(Regex("[A-Fa-f0-9]{2}")))return invalid
                return MiniObdIdentity.compliance(value.toInt(16))
            }
            if(input.take(6).uppercase() in setOf("*01 43","*01 47","*01 4A"))
                return faults(input,obdProfile)
            val result=MiniRecordedObd.report(input)
            return result.lines().mapIndexed{i,line->
                if(i==0)line
                else if(result.startsWith("Калибровка CALID"))isuzuNumbers[line]?.let{
                    line+" · совпадение номера IDSS, Isuzu N (США) · "+it+" · соответствие CALID не подтверждено"
                } ?: line
                else line
            }.joinToString("\n")
        }
        if(mode==1 || mode==2){
            if(!source.matches(Regex("[0-9]{1,3}")) || !input.matches(Regex("[0-9A-Fa-f ]+")))return invalid
            val hex=input.replace(" ","")
            if(hex.length !in 2..3570 || hex.length%2!=0)return invalid
            val bytes=ByteArray(hex.length/2){hex.substring(2*it,2*it+2).toInt(16).toByte()}
            val seen=if(mode==1){
                if(!query.matches(Regex("[0-9]{5}")))return invalid
                MiniNetworkIdentity.j1939(source.toInt(),query.toInt(),bytes)
            }else MiniNetworkIdentity.j1587Component(source.toInt(),bytes)
            if(seen==null)return invalid
            val labels=when(seen.kind){
                "NAME"->listOf("Код изготовителя","Функция")
                "ECUID"->listOf("Номер детали","Расположение","Тип","Изготовитель")
                "COMPONENT","CI"->listOf("Марка","Модель")
                "VIN_PRESENT"->return "Обнаружено поле VIN. Значение скрыто."
                else->emptyList()
            }
            val hint=when(seen.kind) {
                "NAME" -> TruckJ1939Inventory.decodeName(bytes)?.let(MiniJ1939NameIndex::summary).orEmpty()
                "CI" -> MiniJ1939NameIndex.component(seen.source,seen.fields)
                else -> ""
            }
            return listOf(seen.protocol+" · источник "+seen.source+" · блок "+seen.subject,
                seen.fields.mapIndexed{i,v->(labels.getOrNull(i) ?: "ПО "+(i+1))+" · "+v}.joinToString("\n")).joinToString("\n") +
                if(hint.isBlank()) "" else "\nПо полям ответа · $hint"
        }
        val r=when(mode){
            3,4,5->MiniEcuIdentity.check(listOf("SC","MP3","KN")[mode-3],source,query,input)
            6->MiniEcuIdentity.checkIsuzuField(profiles[source] ?: return invalid,query,input)
            else->return invalid
        }
        return when(r.status){
            MiniEcuIdentity.Status.SIGNATURE->"Совпала сигнатура · "+r.tag
            MiniEcuIdentity.Status.PART->"Номер детали · A"+r.tag
            MiniEcuIdentity.Status.PART_CONFLICT->"Номер A"+r.tag+" неоднозначен. Нужна проверка адреса и исполнения."
            MiniEcuIdentity.Status.ECHO_ONLY->"Совпал заголовок ответа. Модель и значение поля не подтверждены."
            MiniEcuIdentity.Status.NO_DATA->"Данные ЭБУ не получены. Количество ошибок неизвестно."
            MiniEcuIdentity.Status.NEGATIVE->"Блок отклонил запрос."
            MiniEcuIdentity.Status.WRONG_ECHO->"Ответ относится к иному запросу."
            else->invalid
        }
    }
}

@Composable
private fun IdentityChoice(current:String,options:List<String>,select:(String)->Unit){
    var open by remember{mutableStateOf(false)}
    Box{
        OutlinedButton(onClick={open=true}){Text(current)}
        DropdownMenu(expanded=open,onDismissRequest={open=false}){
            options.forEach{item->DropdownMenuItem(text={Text(item)},onClick={open=false;select(item)})}
        }
    }
}

@Composable
private fun NameManufacturerSearch() {
    var open by remember { mutableStateOf(false) }
    TextButton(onClick={open=!open}) {
        Text(if(open) "Скрыть справочник NAME" else "Найти изготовителя по NAME")
    }
    if(!open) return
    var term by remember { mutableStateOf("") }
    var page by remember(term) { mutableIntStateOf(0) }
    Text("Код изготовителя из PGN 60928 относится к контроллеру. Адрес SA, марка машины и номер детали определяются отдельно.")
    OutlinedTextField(term,{ term=it.take(80) },Modifier.fillMaxWidth(),
        label={Text("Название или код, например 68 или 0x044")},singleLine=true)
    val rows=remember(term){ MiniJ1939NameIndex.search(term) }
    if(term.isBlank())return
    if(rows.isEmpty())Text("Нет совпадения. Введите код или хотя бы два символа названия.")
    rows.drop(page*5).take(5).forEach { Text(it,style=MaterialTheme.typography.bodyMedium) }
    if(rows.size>5) Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
        TextButton(onClick={page--},enabled=page>0){Text("Назад")}
        Text("${page*5+1}–${minOf(page*5+5,rows.size)} из ${rows.size}")
        TextButton(onClick={page++},enabled=(page+1)*5<rows.size){Text("Далее")}
    }
}

@Composable
internal fun MiniIdentityPanel(){
    var open by remember{mutableStateOf(false)}
    OutlinedButton(onClick={open=!open},modifier=Modifier.fillMaxWidth()){
        Text(if(open)"Закрыть разбор ЭБУ" else "ЭБУ · разобрать запись")
    }
    if(!open)return
    val db=MiniIdentityPanelData
    var mode by remember{mutableIntStateOf(0)}
    var profile by remember{mutableStateOf("4HK1")}
    Text(if(mode==7)"Локальная проверка адресов без подключения к машине. Не вставляйте VIN и серийные номера."
        else "Локальная проверка без связи с машиной. Используйте ответы одного ЭБУ из одного сеанса. Не вставляйте VIN.")
    IdentityChoice(db.modes[mode],db.modes){mode=db.modes.indexOf(it)}
    if(mode==6)IdentityChoice(profile,db.profiles.keys.toList()){profile=it}
    key(mode,profile){
        var source by remember{mutableStateOf("")}
        var query by remember{mutableStateOf("")}
        var raw by remember{mutableStateOf("")}
        var report by remember{mutableStateOf("")}
        var obdProfile by remember{mutableStateOf(db.obdProfiles.first())}
        if(mode==1) NameManufacturerSearch()
        if(mode==0)IdentityChoice(obdProfile,db.obdProfiles){obdProfile=it;report=""}
        val full=Modifier.fillMaxWidth()
        if(mode in 1..5)OutlinedTextField(source,{source=it.take(257);report=""},full,
            label={Text(when(mode){1->"SA · десятичный";2->"MID · десятичный";else->"Строка открытия CDP"})},singleLine=true)
        if(mode==1 || mode in 3..6)OutlinedTextField(query,{query=it.take(257);report=""},full,
            label={Text(if(mode==1)"PGN · десятичный" else "Строка запроса CDP")},singleLine=true)
        Text(when(mode){
            0->"Ответ HEX со слотом *01. Для сводки ошибок вставьте до трёх строк, по одной на статус (43, 47, 4A). Поддержаны маски, CHECK, обороты, списки ошибок, CALID, CVN и имя ЭБУ."
            1->"Собранные данные HEX, без заголовка CAN. PGN 60928, 64965, 65242, 65259, 65260."
            2->"HEX от F3 с длиной и адресом блока, без внешнего MID и контрольной суммы."
            7->"Одна сеть и один сеанс. В каждой строке четыре поля HEX через пробел — адрес запроса, запрос, адрес ответа, ответ. Вставляйте собранные сообщения без байта длины ISO-TP. Пример 7DF 22F810 7E8 62F81001."
            else->"Полный десятичный ответ CDP со звёздочкой."
        },style=MaterialTheme.typography.bodySmall)
        OutlinedTextField(raw,{raw=it.take(8193);report=""},full,label={Text(if(mode==7)"Пары из журнала" else "Ответ из журнала")},maxLines=5,isError=raw.length>8192)
        if(mode==7)TextButton(onClick={raw=MiniCanIdentity.example;report=""}){Text("Пример для двух блоков")}
        if(mode==0)TextButton(onClick={raw="*01 49 00 50 00 00 00";report=""}){Text("Пример маски полей")}
        Button(onClick={report=db.parse(mode,if(mode==6)profile else source,query,raw,obdProfile)},
            enabled=raw.isNotBlank() && raw.length<=8192 && query.length<=256 && source.length<=256,modifier=full){
            Text("Разобрать ответ")
        }
        if(report.isNotEmpty())Text(report)
        Spacer(Modifier.height(8.dp))
    }
}