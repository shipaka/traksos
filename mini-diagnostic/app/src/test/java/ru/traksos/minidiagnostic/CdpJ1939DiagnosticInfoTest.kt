package ru.traksos.minidiagnostic

import org.junit.Test

class CdpJ1939DiagnosticInfoTest {
    private val dm19=54016
    private val dm5=65230
    private val dm21=49408
    private val dm26=64952
    private fun wire(sa:Int,bytes:List<Int>)=(listOf(sa)+bytes).joinToString(" "){
        it.toString(16).uppercase().padStart(2,'0')
    }
    private fun calibration(cvn:List<Int>,id:String)=cvn+id.map{it.code}+List(16-id.length){0}
    private fun read(pgn:Int,bytes:List<Int>,source:Int=0)=
        checkNotNull(CdpJ1939DiagnosticInfo.decode(pgn,wire(source,bytes),setOf(source)))
    private fun readiness(active:Int=2,previous:Int=1,compliance:Int=20,
        b4:Int=0,b5:Int=0,b6:Int=0,b7:Int=0,b8:Int=0)=
        listOf(active,previous,compliance,b4,b5,b6,b7,b8)
    private fun words(vararg values:Int)=values.flatMap{listOf(it and 255,it ushr 8)}

    @Test fun calibrationPreservesAllFourLittleEndianCvnBytesAndAllRecords(){
        val first=calibration(listOf(0x04,0x03,0x02,0x81),"CAL-ONE")
        val second=calibration(listOf(0xCD,0xAB,0x00,0x00),"1234567890ABCDEF")
        val rows=read(dm19,first+second,3)
        check(rows.size==2 && rows.all{"PGN 54016 · SA 03" in it})
        check("Калибровка 1" in rows[0] && "CAL-ONE" in rows[0] && "0x81020304" in rows[0])
        check("Калибровка 2" in rows[1] && "1234567890ABCDEF" in rows[1] && "0x0000ABCD" in rows[1])
        val padded=read(dm19,calibration(listOf(1,2,3,4),"CAL WITH SPACE  ")).single()
        check("«CAL WITH SPACE  »" in padded)
    }

    @Test fun cvnDoesNotUseNumericSpnNaRangesAndMissingCalibrationIsExplicit(){
        val max=read(dm19,calibration(List(4){255},"CAL-MAX")).single()
        check("0xFFFFFFFF" in max && "CAL-MAX" in max && "недоступ" !in max)
        val partial=read(dm19,calibration(listOf(0xFF,0,0xFF,0xFE),"CAL-MIX")).single()
        check("0xFEFF00FF" in partial)
        val zero=read(dm19,calibration(List(4){0},"CAL-ZERO")).single()
        check("0x00000000" in zero && "CAL-ZERO" in zero)
        val missing=read(dm19,List(4){0}+List(16){255}).single()
        check("недоступна" in missing && "CAL ID не передан" in missing && "0x00000000" in missing)
        val noId=read(dm19,List(20){255}).single()
        check("калибровка не идентифицирована" in noId && "0xFFFFFFFF" in noId)
        check("CAL ID не указан" in read(dm19,List(20){0}).single())
    }

    @Test fun rejectsIncompleteCalibrationAndAmbiguousAsciiWithoutTrimmingFf(){
        val good=calibration(listOf(1,2,3,4),"CAL-A")
        for(bytes in listOf(good.dropLast(1),good+0xFF,good+List(5){255},listOf(1)+good,
            good.toMutableList().apply{this[4]=31},
            good.toMutableList().apply{this[4]=127},
            good.toMutableList().apply{this[5]=255},
            good.toMutableList().apply{this[15]='X'.code},
            good+calibration(listOf(4,3,2,1),"CAL-B").dropLast(1))){
            check(CdpJ1939DiagnosticInfo.decode(dm19,wire(0,bytes),setOf(0))==null)
        }
    }

    @Test fun readinessCountsAreLocalCountsNotFaultListsOrVehicleHealth(){
        val rows=read(dm5,readiness(active=0,previous=250),3)
        val counts=rows.first()
        check("SA 03" in counts && "данного ЭБУ" in counts)
        check("активных: 0" in counts && "ранее активных: 250" in counts && "это не списки DTC" in counts)
        check(rows.none{"ошибок нет" in it || "исправен" in it || "вся машина" in it})
        check("0x14" in rows[1] && "HD OBD" in rows[1])
        val unknown=read(dm5,readiness(active=251,previous=253)).first()
        check("не определено (0xFB)" in unknown && "не определено (0xFD)" in unknown)
        check("не определено (0xFC)" in read(dm5,readiness(active=252)).first())
        val unavailable=read(dm5,readiness(active=254,previous=255)).first()
        check("ошибка данных (0xFE)" in unavailable && "недоступно (0xFF)" in unavailable)
    }

    @Test fun continuousMonitorBitsSeparateSupportFromIncompleteness(){
        val rows=read(dm5,readiness(b4=0x27))
        check(rows.any{"Монитор: пропуски воспламенения · поддерживается · завершён" in it})
        check(rows.any{"Монитор: топливная система · поддерживается · не завершён" in it})
        check(rows.any{"Монитор: комплексная проверка компонентов · поддерживается · завершён" in it})
        val unsupported=read(dm5,readiness(b4=0x70))
        val monitors=unsupported.filter{"Монитор:" in it}
        check(monitors.size==16 && monitors.all{"не поддерживается · готовность не оценивается" in it})
    }

    @Test fun noncontinuousMonitorFlagsKeepBothBytePairsAndBitOrder(){
        val rows=read(dm5,readiness(b5=0xA1,b6=0x16,b7=0x80,b8=0x04))
        for(title in listOf("катализатор","датчик выхлопа","давление наддува","катализатор NMHC"))
            check(rows.any{"Монитор: $title · поддерживается · завершён" in it})
        for(title in listOf("EGR/VVT","сажевый фильтр DPF"))
            check(rows.any{"Монитор: $title · поддерживается · не завершён" in it})
        check(rows.any{"Монитор: холодный запуск · не поддерживается" in it})
        check(rows.any{"Монитор: катализатор/накопитель NOx · не поддерживается" in it})
    }

    @Test fun allSetMonitorBytesAreFlagsNotNumericNaAndReservedBitsStayUninterpreted(){
        val rows=read(dm5,readiness(b4=255,b5=255,b6=255,b7=255,b8=255))
        val monitors=rows.filter{"Монитор:" in it}
        check(monitors.size==16 && monitors.all{"поддерживается · не завершён" in it})
        check(rows.any{"Неинтерпретированные биты: B4 0x88 · B6 0xE0 · B8 0xE0" in it})
        val reserved=read(dm5,readiness(b4=0x88,b6=0xE0,b8=0xE0))
        check(reserved.filter{"Монитор:" in it}.all{"не поддерживается" in it})
    }

    @Test fun unknownNonObdAndUnavailableComplianceNeverDeclareReadiness(){
        for(code in listOf(0,5,0x7E,0xFE,0xFF)){
            val rows=read(dm5,readiness(compliance=code,b4=7,b5=255,b6=31))
            check(rows.none{"Монитор:" in it || "· завершён" in it})
            check(rows.any{"Готовность мониторов не интерпретируется" in it})
            check(rows.any{"Исходные байты мониторов" in it})
        }
        for(code in listOf(14,15,16,17,18,19,20,21,23,26,34,35)){
            val rows=read(dm5,readiness(compliance=code,b4=1))
            check(rows.any{"Монитор: пропуски воспламенения · поддерживается · завершён" in it})
        }
    }

    @Test fun unknownSourcesNeverPublishTheirCalibrationOrCounts(){
        val known=wire(0,calibration(listOf(1,2,3,4),"KNOWN"))
        val other=wire(3,calibration(listOf(5,6,7,8),"OTHER-CAL"))
        val rows=checkNotNull(CdpJ1939DiagnosticInfo.decode(dm19,"$known&$other&#",setOf(0)))
        check(rows.any{"KNOWN" in it} && rows.none{"OTHER-CAL" in it || "0x08070605" in it})
        check(rows.any{"вне DM1: 03" in it} && rows.any{"без ответа × 1" in it})
        check(CdpJ1939DiagnosticInfo.decode(dm19,"$known&$other&$other",setOf(0))==null)
        val onlyOther=checkNotNull(CdpJ1939DiagnosticInfo.decode(dm5,wire(3,readiness(active=123)),setOf(0)))
        check(onlyOther.size==1 && "вне DM1: 03" in onlyOther.single() && "123" !in onlyOther.single())
        for(pgn in listOf(dm19,dm5,dm21,dm26)){
            val missing=checkNotNull(CdpJ1939DiagnosticInfo.decode(pgn,"#&#",setOf(0)))
            check(missing==listOf("PGN $pgn · без ответа × 2"))
        }
    }

    @Test fun anyDuplicateMalformedOrMixedSegmentRejectsTheWholeReply(){
        val cal=wire(0,calibration(listOf(1,2,3,4),"CAL"))
        val state=wire(0,readiness())
        for((pgn,good) in listOf(dm19 to cal,dm5 to state,dm21 to state,dm26 to state)){
            for(raw in listOf("$good&$good","$good&#&$good","$good&03 00", "$good&", "&$good",
                "$good##", "$good&!", "*$good", "$good\r", "$good\n", "$good\t", "FF", "!", "", "  ")){
                check(CdpJ1939DiagnosticInfo.decode(pgn,raw,setOf(0))==null)
            }
            check(CdpJ1939DiagnosticInfo.decode(pgn,good.replaceFirst("00 ","FE "),setOf(0))==null)
            check(CdpJ1939DiagnosticInfo.decode(pgn,good,emptySet())==null)
            check(CdpJ1939DiagnosticInfo.decode(pgn,good,setOf(-1,0))==null)
            check(CdpJ1939DiagnosticInfo.decode(pgn,good,setOf(0,254))==null)
            check(CdpJ1939DiagnosticInfo.decode(pgn,"  $good # ",setOf(0))!=null)
        }
        check(CdpJ1939DiagnosticInfo.decode(dm19,"$cal&03 "+readiness().joinToString(" "){"%02X".format(it)},setOf(0))==null)
        check(CdpJ1939DiagnosticInfo.decode(dm5,state+" 00",setOf(0))==null)
        check(CdpJ1939DiagnosticInfo.decode(dm5,wire(0,readiness().dropLast(1)),setOf(0))==null)
        check(CdpJ1939DiagnosticInfo.decode(65259,cal,setOf(0))==null)
    }

    @Test fun enforcesPayloadSegmentAndTotalTextBounds(){
        val record=calibration(listOf(1,2,3,4),"BOUND")
        val maximum=List(89){record}.flatten()
        check(read(dm19,maximum).size==89)
        check(CdpJ1939DiagnosticInfo.decode(dm19,wire(0,maximum+record),setOf(0))==null)
        val allSources=(0..63).toSet()
        val segments=allSources.map{wire(it,readiness())}
        check(CdpJ1939DiagnosticInfo.decode(dm5,segments.joinToString("&"),allSources)!=null)
        check(CdpJ1939DiagnosticInfo.decode(dm5,(segments+wire(64,readiness())).joinToString("&"),allSources)==null)
        val huge=(0..3).joinToString("&"){wire(it,maximum)}
        check(huge.length>16384 && CdpJ1939DiagnosticInfo.decode(dm19,huge,setOf(0,1,2,3))==null)
        val good=wire(253,readiness())
        check(CdpJ1939DiagnosticInfo.decode(dm5,good,setOf(253))!=null)
    }

    @Test fun dm21DecodesFourIndependentLittleEndianCountersWithTheirUnits(){
        val rows=read(dm21,listOf(0x34,0x12,0xFF,0,2,1,0,0x80),5)
        check(rows.all{"PGN 49408 · SA 05" in it})
        check(rows.any{"Пробег с включённой MIL: 4660 км" in it})
        check(rows.any{"Пробег после очистки DTC: 255 км" in it})
        check(rows.any{"Работа двигателя с включённой MIL: 258 мин" in it})
        check(rows.any{"Работа двигателя после очистки DTC: 32768 мин" in it})
        check(rows.none{"очистка выполнена" in it || "ошибок нет" in it})
    }

    @Test fun dm21SeparatesNumericBoundaryAndWholeSpecialWordRanges(){
        val boundary=read(dm21,words(0,0xFAFF,0xFB00,0xFDFF))
        check("0 км" in boundary[0] && "64255 км" in boundary[1])
        check("не определено (0xFB00)" in boundary[2] && "не определено (0xFDFF)" in boundary[3])
        val special=read(dm21,words(0xFE00,0xFEFF,0xFF00,0xFFFF))
        check("ошибка данных (0xFE00)" in special[0] && "ошибка данных (0xFEFF)" in special[1])
        check("недоступно (0xFF00)" in special[2] && "недоступно (0xFFFF)" in special[3])
        val lowBytes=read(dm21,words(0x00FB,0x00FE,0x00FF,0x01FF))
        check("251 км" in lowBytes[0] && "254 км" in lowBytes[1])
        check("255 мин" in lowBytes[2] && "511 мин" in lowBytes[3])
    }

    @Test fun dm26UsesSecondsAndUnsignedWarmupCountRatherThanObdCompliance(){
        val rows=read(dm26,listOf(0xAF,2,250,1,0,0,0,0),3)
        check(rows.all{"PGN 64952 · SA 03" in it})
        check("Время после запуска двигателя: 687 с" in rows[0])
        check("Прогревы после очистки DTC: 250" in rows[1])
        check(rows.any{"Монитор: пропуски воспламенения · включён в текущем цикле" in it})
        check(rows.none{"Код соответствия OBD" in it})
        for((value,label) in listOf(0 to "0",251 to "не определено (0xFB)",
            252 to "не определено (0xFC)",253 to "не определено (0xFD)",
            254 to "ошибка данных (0xFE)",255 to "недоступно (0xFF)")){
            val result=read(dm26,words(0xFAFF)+listOf(value,1,0,0,0,0))
            check("64255 с" in result[0] && "Прогревы после очистки DTC: $label" in result[1])
            check(result.filter{"Монитор:" in it}.size==16)
        }
    }

    @Test fun dm26PreservesFourCycleEnableAndIncompleteCombinations(){
        val zero=read(dm26,List(8){0}).single{"Монитор: пропуски воспламенения" in it}
        check("не включён в текущем цикле · завершён или не поддерживается, готовность не подтверждена" in zero)
        val enabled=read(dm26,listOf(0,0,0,1,0,0,0,0)).single{"Монитор: пропуски воспламенения" in it}
        check("· включён в текущем цикле · ЭБУ сообщает о завершении" in enabled)
        val disabledIncomplete=read(dm26,listOf(0,0,0,0x10,0,0,0,0)).single{"Монитор: пропуски воспламенения" in it}
        check("не включён в текущем цикле · не завершён" in disabledIncomplete)
        val enabledIncomplete=read(dm26,listOf(0,0,0,0x11,0,0,0,0)).single{"Монитор: пропуски воспламенения" in it}
        check("· включён в текущем цикле · не завершён" in enabledIncomplete)
        check(listOf(enabled,disabledIncomplete,enabledIncomplete).none{"не поддерживается" in it})
        check(listOf(zero,enabled,disabledIncomplete,enabledIncomplete).none{"исправен" in it})
    }

    @Test fun dm26SharesMonitorPositionsWithoutPromotingReservedFlags(){
        val rows=read(dm26,listOf(10,0,2,0x88,0x82,0xE9,0x02,0xE8))
        check(rows.any{"Монитор: подогреваемый катализатор · включён в текущем цикле · не завершён" in it})
        check(rows.any{"Монитор: EGR/VVT · включён в текущем цикле · ЭБУ сообщает о завершении" in it})
        check(rows.any{"Монитор: холодный запуск · включён в текущем цикле · ЭБУ сообщает о завершении" in it})
        check(rows.any{"Монитор: катализатор/накопитель NOx · включён в текущем цикле · не завершён" in it})
        check(rows.any{"Монитор: комплексная проверка компонентов · не включён в текущем цикле" in it})
        check(rows.any{"Неинтерпретированные биты: B4 0x88 · B6 0xE0 · B8 0xE0" in it})
        check(rows.filter{"Монитор:" in it}.size==16)
    }

    @Test fun dm26AllFfKeepsCycleFlagsWhenItsNumericFieldsAreUnavailable(){
        val rows=read(dm26,List(8){255})
        check("недоступно (0xFFFF)" in rows[0] && "недоступно (0xFF)" in rows[1])
        val monitors=rows.filter{"Монитор:" in it}
        check(monitors.size==16 && monitors.all{"· включён в текущем цикле · не завершён" in it})
        for((value,label) in listOf(0xFBFF to "не определено (0xFBFF)",
            0xFD00 to "не определено (0xFD00)",0xFE01 to "ошибка данных (0xFE01)",
            0xFF80 to "недоступно (0xFF80)")){
            check(label in read(dm26,words(value)+List(6){0})[0])
        }
    }

    @Test fun newFixedLengthGroupsRejectPartialOrExtraDataAndDoNotLeakOtherSources(){
        for(pgn in listOf(dm21,dm26)){
            val bytes=listOf(0x34,0x12,2,1,3,1,4,1)
            val known=wire(1,bytes)
            val other=wire(3,bytes.toMutableList().apply{this[0]=0xFF;this[1]=0xFA})
            val rows=checkNotNull(CdpJ1939DiagnosticInfo.decode(pgn,"$known&$other",setOf(1)))
            check(rows.any{"SA 01" in it} && rows.any{"вне DM1: 03" in it})
            check(rows.none{"64255" in it || "SA 03 ·" in it})
            for(payload in listOf(bytes.dropLast(1),bytes+0xFF,bytes+bytes))
                check(CdpJ1939DiagnosticInfo.decode(pgn,wire(1,payload),setOf(1))==null)
            check(CdpJ1939DiagnosticInfo.decode(pgn,"$known&03 00 01",setOf(1))==null)
        }
    }
}
