package ru.traksos.minidiagnostic

import java.util.Locale

// Technical tokens only. These are unverified observations from an offline
// decoder, not identity or supported ECU claims. Omit occurrence counters
// from J1939/J1587 tokens; retain conversion/status flags.
object MiniDiagnosticHints {
    const val LIMIT=128
    private fun hex(bytes:List<Int>)=bytes.joinToString(""){String.format(Locale.ROOT,"%02X",it)}
    fun j1939(dm:TruckDm):List<MiniGapHint> = bounded(dm.codes.mapNotNull { code ->
        if(code.raw.size!=4||code.raw.any{it !in 0..255}||dm.sourceAddress !in 0..253)return@mapNotNull null
        val mode=if(dm.kind==TruckDmKind.ACTIVE)"DM1" else "DM2"
        MiniGapHint(MiniGapTokenKind.J1939_RECORD,"SA ${dm.sourceAddress} $mode ${hex(code.raw.take(3))} CM ${if(code.legacyConversion)1 else 0}")
    })
    fun j1587(table:LegacyTruckCapture.Table):List<MiniGapHint> = bounded(table.codes.mapNotNull { code ->
        if(code.raw.size !in 2..3||code.raw.any{it !in 0..255}||table.mid !in 128..255)return@mapNotNull null
        MiniGapHint(MiniGapTokenKind.J1587_RECORD,"MID ${table.mid} DTC ${hex(code.raw.take(2))}")
    })
    fun uds(rawHex:String):MiniGapHint? {
        val raw=rawHex.uppercase(Locale.ROOT)
        if(!raw.matches(Regex("[0-9A-F]{8}")))return null
        return MiniGapHint(MiniGapTokenKind.UDS_RECORD,"DTC ${raw.take(6)} ST ${raw.takeLast(2)}")
    }
    fun nrc(code:Int):List<MiniGapHint> = if(code in 0..255&&code!=0x78)
        listOf(MiniGapHint(MiniGapTokenKind.UDS_NRC,"NRC "+hex(listOf(code)))) else emptyList()
    fun bounded(hints:List<MiniGapHint>)=hints.asSequence().distinct().take(LIMIT).toList()
}
