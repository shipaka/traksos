package ru.traksos.minidiagnostic

import org.junit.Test

class J1939ExtraFieldsTest {
    private val fields=J1939ExtraFields.fields
    private fun field(spn:Int)=fields.single { it.spn==spn }

    @Test fun exactScopeAndLengths() {
        check(fields.size==49)
        check(fields.map { it.pgn to it.spn }.distinct().size==fields.size)
        for(f in fields) {
            check(f.value(List(f.first+f.size-2){0}).startsWith("Нужен"))
            check(f.value(List(f.first+f.size-1){0}).isNotEmpty())
        }
        check(fields.none { it.spn in setOf(3788,3796,3804,5859,4148,4181,3622) })
        check(J1939ExtraFields.search("SPN=623",65226).single().first==1)
        check(J1939ExtraFields.search("623",65231).single().pgn==65231)
        check(J1939ExtraFields.search("623",65265).isEmpty())
    }

    @Test fun lampPairsStayWithTheirMessage() {
        for(pg in listOf(65226,65227,65231)) {
            val group=fields.filter { it.pgn==pg }
            check(group.size==8)
            for(b in 0..255) {
                val bytes=listOf(b,255-b)
                for(f in group) {
                    val divisor=when(f.spn) {
                        1213,3038 -> 64
                        623,3039 -> 16
                        624,3040 -> 4
                        987,3041 -> 1
                        else -> error("SPN")
                    }
                    check(f.value(bytes).toInt()==bytes[f.first-1]/divisor%4)
                }
            }
            check(J1939ExtraFields.lampSummary(pg,listOf(64,3))!!.contains("MIL 1/0"))
            check(J1939ExtraFields.lampSummary(pg,listOf(64))==null)
        }
        check(J1939ExtraFields.lampSummary(65265,listOf(0,0))==null)
    }

    @Test fun crossByteValuesAndLongPayload() {
        check(field(3787).value(listOf(64,1))=="Подтормаживание")
        check(field(3790).value(listOf(0,128,2))=="Ошибка датчика")
        check(field(3803).value(List(8){255})=="Нет данных")
        check(field(4180).value(listOf(1,255))=="15")
        check(field(3348).value(List(38){0}+128)=="Бит 8")
        check(field(5723).value(List(5){0}+listOf(1,2))=="513 ч")
        check(field(5723).value(List(7){255})=="Нет данных")
        check(field(162).value(List(4){0}+listOf(68,49))=="D1")
        check(field(3615).value(List(3){0}+listOf(65,66,0,67))=="AB")
    }

    @Test fun allRoutesShareTheSameReadAndKeepSourcesSeparate() {
        val routes=CdpJ1939Route.entries.toSet()
        val identity=AutocomDriverReport(emptyList(),emptyList(),null,false)
        val scan=CdpJ1939AutoScan.run(routes,{true}) { route ->
            val steps=listOf(CdpJ1939ReferenceStep("*607","1"),
                CdpJ1939ReferenceStep(route.initCommand,"2"),CdpJ1939ReferenceStep("*607","1"))
            val data=CdpJ1939Envelope.parseLogical("00 00 FF 00 00 00 00 FF FF")
            CdpJ1939BenchReport(identity,CdpJ1939ReferenceReport(steps,mapOf(CdpEmissionRead.DM1 to data),null,true),null)
        }
        check(scan.complete && scan.entries.size==routes.size)
        check(scan.overview().contains("ответом DM1 · "+routes.size))
        check(scan.overview().contains("неполными данными · 0"))
    }
}
