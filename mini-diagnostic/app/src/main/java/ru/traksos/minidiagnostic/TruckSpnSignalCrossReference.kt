package ru.traksos.minidiagnostic

// Reuse existing project-owned, decoded J1939 signal definitions. This is a
// reference to an identified signal only, not a manufacturer's DTC dictionary.
// A known SPN label does not prove that the ECU is reachable or a fault valid.
internal object TruckSpnSignalCrossReference {
    private const val BASE = "https://github.com/shipaka/traksos/blob/3c48b1f870cb645debeadb60a6f6446b420e3ffa/mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/"
    private const val FMS = "https://www.fms-standard.com/down_load/fms%20document_v_05_vers.24.11.2023.pdf#page=18"
    private const val AUTO = "https://www.auto-maskin.com/wp-content/uploads/2016/02/CAN-J1939_Manual_1.pdf#page=13"
    private const val DETROIT = "https://manualzz.com/doc/62230226/detroit-diesel-ddec-vi-application-and-installation"
    private val directAuto = setOf(107,114,115,124,126)
    private val directFms = setOf(1611,1614,1615,1616,1619,1620,1624)
    private val directDetroit = setOf(571,572)
    private val reviewedPgn = setOf(
        65215,65163,65274,65275,61444,61446,61451,65216,65133,65267,65256,
        64746,61449,64617,65264,65268,65135,61447,65088,64972,64973,
        65112,65113,65114,65217,65269,65132,61440,65253,65257,65248,
        65262,65272,65276,65130,65270,65271,64976,65265,61441,61442,
        64881,65196,61475,61476,64833,61478,61479,64827
    )
    // Ambiguous OEM/equipment options, older bus-only signals and unsupported
    // raw positions are not promoted to generic SPN labels.
    private val excluded = setOf(1120,2911,5464,4964,2394,2396,2398,2400,2402,2407,2598,1481)
    private val dimensionUnits = setOf("%","бар","кПа","°C","В","А","об/мин","км/ч","км","л","л/ч",
        "км/л","ч","нед.","с","м","мм","°","рад","рад/с","м/с²","Па/с","1/км","г","г/ч","об")
    private data class Semantic(val system: TruckSystem, val label: String, val unit: String?)
    private val metadata = TruckSystem.entries.flatMap { system ->
        MiniParameterCatalog.graphs(system).flatMap { graph ->
            graph.channels.map { channel ->
                val label = when {
                    channel.id.startsWith("diff_lock_") -> "Блокировка дифференциала · "+channel.title
                    channel.id.startsWith("stroke_") -> "Ход тормозного механизма · "+channel.title
                    channel.id.startsWith("lamp_") -> "Состояние лампы · "+channel.title
                    graph.channels.size == 1 -> graph.title
                    else -> graph.title+" · "+channel.title
                }
                channel.id to Semantic(system,label,channel.unit.takeIf { it in dimensionUnits })
            }
        }
    }.groupBy({it.first},{it.second})
    val entries: List<TruckSpnReference> = MiniJ1939Parameters.signals
        .filter { it.pgn in reviewedPgn && it.spn in 1..524287 && it.spn !in excluded }
        .groupBy { it.spn }
        .mapNotNull { (spn, signals) ->
            // No inference from SPN adjacency and no arbitrary first choice.
            val signal = signals.distinctBy { it.pgn to it.channel }.singleOrNull() ?: return@mapNotNull null
            val meta = metadata[signal.channel]?.distinct()?.singleOrNull() ?: return@mapNotNull null
            val source = when(spn) {
                in directAuto -> AUTO
                in directFms -> FMS
                in directDetroit -> DETROIT
                else -> BASE+"MiniJ1939Parameters.kt"
            }
            TruckSpnReference(spn,meta.label,meta.system,source,
                "Справочная привязка PGN "+signal.pgn+" к сигналу Mini; "+
                "единица отображения параметра, не величина DTC. "+
                "Не доказывает причину отказа или наличие сигнала на конкретной машине. "+
                "Семантика: "+BASE+"MiniParameterModel.kt",meta.unit)
        }.sortedBy { it.spn }
}
