package ru.traksos.minidiagnostic

import java.util.Locale

// Container inspection is independent of diagnostic protocol, ECU identity,
// provenance and electrical compatibility. Never generates research tokens.
internal enum class MiniContainerType { CAN_WINDOW, KLINE_WINDOW, CAN_TEXT, UNKNOWN }
internal data class MiniCaptureInspectionResult(val type:MiniContainerType,val valid:Boolean,
    val details:List<String>,val candidates:List<AutocomRecordedFormat> = emptyList(),
    val responseIds:List<String> = emptyList())

internal object MiniCaptureInspection {
    fun inspect(kind:VehicleKind,route:AutocomRecordedRoute,input:String):MiniCaptureInspectionResult {
        fun reject(type:MiniContainerType,reason:String)=MiniCaptureInspectionResult(type,false,listOf(reason))
        if(route.kind!=kind||input.length>TruckOfflineReview.MAX_INPUT)
            return reject(MiniContainerType.UNKNOWN,"Неверный маршрут или размер записи")
        val lines=input.lineSequence().map{it.trim()}.filter{it.isNotEmpty()}.toList()
        val h=lines.firstOrNull()?.split(Regex("\\s+"))?:return reject(MiniContainerType.UNKNOWN,"Пустая запись")
        val type=when(h.firstOrNull()){
            "TCWINDOW1"->MiniContainerType.CAN_WINDOW
            "KLINE1"->MiniContainerType.KLINE_WINDOW
            else->{
                if(route==AutocomRecordedRoute.TRUCK_PORT){
                    val evidence=TruckProtocolEvidence.inspect(input)
                    if(evidence!=null) {
                        val choices=buildList {
                            if(evidence.dm.isNotEmpty())add(AutocomRecordedFormat.J1939_CAPTURE)
                            if(evidence.uds.isNotEmpty())add(AutocomRecordedFormat.UDS_ISOTP)
                        }
                        return MiniCaptureInspectionResult(MiniContainerType.CAN_TEXT,true,evidence.details,
                            choices,evidence.uds.keys.toList())
                    }
                }
                return reject(MiniContainerType.UNKNOWN,"Запись не распознана. Нужны кадры с временем и CAN ID или контейнер.")
            }
        }
        if(h.size!=5||h.drop(1).any{!it.matches(Regex("[0-9]{1,10}"))})
            return reject(type,"Неверный заголовок")
        val count=h[1].toLong()
        if(count !in 0L..128L||lines.size.toLong()!=count+1)
            return reject(type,"Количество записей не совпадает")
        if(h.drop(2).any{it.toLong()!=0L})return reject(type,"Заявлены потери, ошибки или незавершённость")
        val allowed=AutocomRecordedRouter.formats(route)
        val details=mutableListOf<String>()
        val candidates=mutableListOf<AutocomRecordedFormat>()
        var responseIds=emptyList<String>()
        when(type){
            MiniContainerType.CAN_WINDOW->{
                var last=0L
                val ids=linkedMapOf<String,Int>()
                var extended=0
                for((i,row) in lines.drop(1).withIndex()){
                    if(row.length!=56||!row.matches(Regex("[0-9A-Fa-f]+")))return reject(type,"Неверная CAN-запись "+(i+1))
                    val record=MiniCanEnvelope.decode(row.chunked(2).map{it.toInt(16).toByte()}.toByteArray())
                        ?:return reject(type,"CRC или структура CAN-записи "+(i+1))
                    if(record.sequence!=i+1L||record.millis<last)return reject(type,"Нарушена последовательность CAN")
                    last=record.millis
                    if(record.extended)extended++
                    val id=String.format(Locale.ROOT,if(record.extended)"%08X" else "%03X",record.identifier)
                    ids[id]=(ids[id]?:0)+1
                }
                details.add("CAN-контейнер: "+count+" кадров; расширенных: "+extended)
                details.add("Наблюдаемых CAN ID: "+ids.size+" (не количество ЭБУ)")
                ids.entries.take(32).forEach{details.add("CAN ID "+it.key+" · кадров: "+it.value)}
                if(ids.size>32)details.add("Остальные адреса находятся в исходной записи")
                if(count>0){
                    if(route==AutocomRecordedRoute.TRUCK_PORT) {
                        val normalized=MiniCanEnvelope.normalize(lines.drop(1).joinToString("\n"),false)
                        val evidence=normalized?.let{TruckProtocolEvidence.inspect(it)}
                        if(evidence!=null){
                            details.addAll(0,evidence.details)
                            responseIds=evidence.uds.keys.toList()
                        }
                    }
                    if(extended.toLong()==count)candidates.add(AutocomRecordedFormat.CAN_WINDOW_J1939)
                    candidates.add(AutocomRecordedFormat.CAN_WINDOW_UDS)
                }
                details.add("CAN ID и разрядность не устанавливают протокол или производителя. Для ISO-TP нужны независимо известные адреса ответов.")
            }
            MiniContainerType.KLINE_WINDOW->{
                var last=-1L
                var bytes=0
                for((i,row) in lines.drop(1).withIndex()){
                    val t=row.split(Regex("\\s+"))
                    if(t.size!=2||!t[0].matches(Regex("[0-9]{1,10}"))||
                        !t[1].matches(Regex("[0-9A-Fa-f]{2,64}"))||t[1].length%2!=0)
                        return reject(type,"Неверный фрагмент K-line "+(i+1))
                    val now=t[0].toLong()
                    if(now !in 0L..0xffffffffL||now<last)return reject(type,"Неверное время K-line")
                    last=now;bytes+=t[1].length/2
                }
                details.add("K-line-контейнер: "+count+" фрагментов; "+bytes+" байт")
                if(count>0)candidates.add(AutocomRecordedFormat.KWP_PASSIVE)
                details.add("KWP можно разбирать только при независимо известной границе кадра; сам контейнер не доказывает KWP.")
            }
            MiniContainerType.CAN_TEXT, MiniContainerType.UNKNOWN->return reject(type,"Неизвестный контейнер")
        }
        if(count==0L)details.add("Нет наблюдений; это не подтверждает отсутствие ошибок")
        val filtered=candidates.filter{it in allowed}
        if(filtered.isEmpty()&&count>0L)details.add("Для этого маршрута нет подходящего разрешённого формата разбора")
        details.add("Целостность контейнера проверена. Происхождение, модель ЭБУ и совместимость не подтверждены.")
        return MiniCaptureInspectionResult(type,true,details,filtered,responseIds)
    }
}
