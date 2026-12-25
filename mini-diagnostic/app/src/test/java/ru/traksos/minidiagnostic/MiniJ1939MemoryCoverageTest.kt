package ru.traksos.minidiagnostic

import org.junit.Test

class MiniJ1939MemoryCoverageTest {
    private class Port(vararg answers:String): AutocomMetadataPort {
        private val remaining=ArrayDeque(answers.toList())
        val sent=mutableListOf<String>()
        val rx=ArrayDeque<Byte>()
        var time=0L
        override fun connected()=true
        override fun available()=rx.size
        override fun send(bytes:ByteArray){
            val tx=bytes.toString(Charsets.US_ASCII)
            sent.add(tx)
            val reply=when(tx){
                "*20A\r" -> "CDP+"
                "*201\r" -> "3201"
                "*607\r" -> "1"
                else -> remaining.removeFirst()
            }
            ("*"+reply+"\r").toByteArray().forEach { rx.add(it) }
        }
        override fun receive(maxBytes:Int)=ByteArray(minOf(maxBytes,rx.size,3)){rx.removeFirst()}
        fun scan(route:CdpJ1939Route,stored:Boolean=true)=CdpJ1939AutoScan.adaptive(setOf(route),{true}){
            CdpJ1939BenchDriver.run(this,{time},{time+=it},{true},activeDm1Only=true,route=it,includeStored=stored)
        }.entries.single().report
    }
    private val dm1="00 00 FF 6E 00 03 02 FF FF"
    private val storedZeroLampOn="00 40 FF 00 00 00 00 FF FF"
    private val zero="00 00 FF 00 00 00 00 FF FF"
    private fun rows(route:CdpJ1939Route,r:CdpJ1939BenchReport,stored:Boolean=true):List<MiniScanBlock>{
        val ref=checkNotNull(r.reference)
        return miniScanRows(route,ref.results[CdpEmissionRead.DM1],ref.results[CdpEmissionRead.DM2],stored,
            ref.closeConfirmed && ref.failure==null && r.transportFailure==null)
    }
    @Test fun storedZeroWithActiveLampIsValidOnAllExactRouteCommands(){
        for(route in CdpJ1939Route.entries){
            val p=Port("2",dm1,storedZeroLampOn)
            val r=p.scan(route)
            val row=rows(route,r).single()
            check(row.listRead && row.activeResult=="1" && row.storedResult=="нет") { route.name+":"+row.summary }
            check(row.codes.size==1 && row.codes.single().contains("SPN 110"))
            val ref=checkNotNull(r.reference)
            check(networkSourceRows(ref,true,true).any{it.contains("DM2 · полных списков источников 1/1")&&it.contains("только ответившие адреса")})
            check(p.sent==listOf("*20A\r","*201\r","*607\r",route.initCommand+"\r","*608V00_FE_CA\r","*608V00_FE_CB\r","*607\r"))
        }
    }
    @Test fun absentSegmentCannotBecomeConfirmedEmptyStoredMemory(){
        for(route in CdpJ1939Route.entries){
            val p=Port("2",dm1,"$zero&#")
            val r=p.scan(route)
            val row=rows(route,r).single()
            check(!row.listRead && row.activeResult=="1" && row.storedResult!="нет") { route.name+":"+row.summary }
            check(row.codes.size==1)
            val ref=checkNotNull(r.reference)
            check(networkSourceRows(ref,true,true).any{it.contains("DM2 · полных списков источников")&&it.contains("чтение не полностью подтверждено")})
            check(p.sent.last()=="*607\r")
        }
    }
    @Test fun lampOnlyOrContradictoryDm1NeverAuthorizesStoredRead(){
        val route=CdpJ1939Route.CAN_6_14_500
        for(reply in listOf("00 00 FF","$zero&#",storedZeroLampOn)){
            val p=Port("2",reply)
            val r=p.scan(route)
            val row=rows(route,r).single()
            check(!row.listRead && row.activeResult!="нет" && row.storedResult=="нет ответа")
            check("*608V00_FE_CB\r" !in p.sent)
            check(p.sent.last()=="*607\r")
        }
    }
    @Test fun adapterAckOnlyDoesNotBecomeVehicleData(){
        val route=CdpJ1939Route.CAN_6_14_250
        val p=Port("1")
        val r=p.scan(route)
        check(rows(route,r).isEmpty())
        check(r.reference?.results?.isEmpty()==true)
        check(p.sent==listOf("*20A\r","*201\r","*607\r",route.initCommand+"\r","*607\r"))
    }
}
