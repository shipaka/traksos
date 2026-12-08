package ru.traksos.minidiagnostic

// Source-specific battery management reference, not a live diagnostic routine.
// Separate generation and sensor supplier selection; do not infer equipment from model name alone.
internal object MercedesBatterySensorReference {
    private const val H="https://emdi.app/nl/documents/gf5410w0007h"
    private const val F="https://emdi.app/nl/documents/gf5410w0007f"
    private const val SCA="https://emdi.app/nl/documents/gf5421w0007h"
    private const val KRO="https://emdi.app/nl/documents/ar5410w0002h"
    private const val HELLA="https://emdi.app/nl/documents/ar5410w0002ha"

    data class Route(val series: Int,val generationOption:String,val controller:String,val bus:String,val display:String,val source:String)
    data class Fastener(val joint:String,val thread:String,val torqueNm:Int)
    data class SensorVariant(val option:String,val supplier:String,val replaceTogether:Boolean,val fasteners:List<Fastener>,val source:String)

    val scaIbsCodes=setOf("77F2E1","77F2E2","77F2E3","77F2E4","77F2E5","77F2E6","78F2F3","78F2FF","79F2FF")

    // WIS GF54.10-W-0007H/F, 12.04.2019. Reject contradictory or incomplete options.
    fun route(series:Int,options:Set<String>):Route? {
        val old=when(series){963->setOf("V2A","V2E");964->setOf("V2I","V3K");else->return null}
        val modern=when(series){963->setOf("V2B","V2F");else->setOf("V2J","V3L")}
        val generation=options.intersect(setOf("V2A","V2E","V2I","V3K","V2B","V2F","V2J","V3L")).singleOrNull()?:return null
        if(generation in old){
            // The SCA route must not be assigned to single SAM (Z3L).
            if("Z3L" in options)return null
            return Route(series,generation,"A7 SCA","LIN 2","A1 ICUC",H)
        }
        if(generation !in modern)return null
        val cockpit=options.intersect(setOf("J6A","J6B","J6C")).singleOrNull()?:return null
        return Route(series,generation,"A7 ASAM","LIN 16 (ASAM LIN 2)",if(cockpit=="J6A")"A1 ICUC" else "A151 IC",F)
    }

    // AR54.10-W-0002H / HA, 18.11.2019. Torques apply to the stated joint and thread only.
    fun sensorVariant(series:Int,options:Set<String>):SensorVariant? {
        if(series!=963&&series!=964)return null
        return when(options.intersect(setOf("E0C","E0D")).singleOrNull()){
            "E0C"->SensorVariant("E0C","KroSchu",true,listOf(
                Fastener("Массовый провод IBS к АКБ","M6",7),
                Fastener("Массовый провод в соединительной коробке","M10",15)),KRO)
            "E0D"->SensorVariant("E0D","Hella",false,listOf(
                Fastener("Массовый провод IBS к АКБ","M6",7),
                Fastener("Массовый провод к датчику IBS","M6",12),
                Fastener("Массовый провод к датчику IBS","M10",12)),HELLA)
            else->null
        }
    }

    val materials=listOf(
        MiniRepairMaterial("GF54.21-W-0007H · A7 SCA, CAN 2 и резервная LIN 6",SCA),
        MiniRepairMaterial("GF54.10-W-0007H · IBS, ранние BM963/964",H),
        MiniRepairMaterial("GF54.10-W-0007F · IBS, поколение 5",F),
        MiniRepairMaterial("AR54.10-W-0002H · E0C KroSchu",KRO),
        MiniRepairMaterial("AR54.10-W-0002HA · E0D Hella",HELLA)
    )

    fun scaChecks(code:String):List<String>{
        if(code !in scaIbsCodes)return emptyList()
        val checks=mutableListOf(
            "A7 SCA находится в электронном отсеке со стороны пассажира. Сначала подтвердить раздельные SCA/SCH, VIN и номер блока; A7a SSAM/ASAM — иные исполнения.",
            "Для применимого раннего исполнения G1a измеряет напряжение, температуру и ток АКБ; данные проходят по LIN 2 к A7, CAN 2 к A2, CAN 3 к A1. Если данные есть в A7, но не на панели, проверить обмен дальше по цепочке.",
            "Сверить фактическую и параметризованную ёмкость АКБ. После повторного подключения IBS точная индикация заряда может восстановиться примерно после 20 пусков; это не критерий исправности LIN.",
            "При замене определить E0C или E0D: у KroSchu датчик и массовый провод меняются вместе, у Hella предусмотрено разъединение. При системе доочистки выхлопа перед отключением АКБ соблюдать паузу не менее 5 минут после остановки двигателя по применимому AR."
        )
        if(code=="78F2F3"||code=="78F2FF"){
            checks+="Отсутствие обмена LIN: проверить питание G1a, разъёмы и сигнальный провод по VIN, затем осциллограмму LIN подходящим высокоомным прибором. Не применять нормы сопротивления CAN и не подавать напряжение на LIN."
        }else if(code in setOf("77F2E2","77F2E3","77F2E4")){
            checks+="Недостоверные данные: сопоставить напряжение АКБ с мультиметром, ток с токовыми клещами и температуру с независимым измерением. Учитывать нагрузку и температуру; не считать расчётный процент заряда прямым измерением."
        }else{
            checks+="Недоступность функции или заряда: отличить отсутствующие сообщения от неверных параметров ёмкости и состояния АКБ; сохранить связанные DTC до ремонта."
        }
        return checks
    }
}
