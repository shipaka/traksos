package ru.traksos.minidiagnostic

import org.junit.Test

class SelectedGroupTest {
    private class Port(val dm1:String="0B 00 FF 00 00 00 00",
                       val answer:(String)->String={"0B FF FF 64 7D FF FF FF FF"}):AutocomMetadataPort {
        val sent=mutableListOf<String>()
        val rx=ArrayDeque<Byte>()
        var time=0L
        override fun connected()=true
        override fun available()=rx.size
        override fun receive(maxBytes:Int)=ByteArray(minOf(rx.size,maxBytes,4)){rx.removeFirst()}
        override fun send(bytes:ByteArray) {
            val command=bytes.toString(Charsets.US_ASCII).removeSuffix("\r")
            sent.add(command)
            val reply=when {
                command=="*20A" -> "CDP+"
                command=="*201" -> "3201"
                command=="*607" -> "1"
                command.startsWith("*65B_") -> "2"
                command=="*608V00_FE_CA" -> dm1
                command=="*608V00_FE_CB" -> "#"
                else -> answer(command)
            }
            ("*"+reply+"\r").toByteArray().forEach { rx.add(it) }
        }
        fun read(group:ExtraSnapshot?,route:CdpJ1939Route=CdpJ1939Route.CAN_6_14_250,
                 stored:Boolean=false,only:Boolean=true) =
            CdpJ1939BenchDriver.run(this,{time},{time+=it},{true},activeDm1Only=true,
                route=route,includeStored=stored,includeParameters=true,extra=group,groupOnly=only)
    }

    @Test fun allGroupsAndRoutesOnlySendSelectedReadsAfterDm1() {
        val groups=ExtraSnapshot.entries.filterNot { it.shortProfile }
        check(groups.size>=9)
        for(group in groups) for(route in CdpJ1939Route.entries) for(stored in listOf(false,true)) {
            val port=Port()
            val report=port.read(group,route,stored)
            val ref=checkNotNull(report.reference)
            check(report.transportFailure==null && ref.closeConfirmed && ref.failure==null) { "$group $ref" }
            check(ref.parameters.isEmpty() && ref.additional.isNotEmpty())
            val expected=listOf("*20A","*201","*607",route.initCommand,"*608V00_FE_CA")+
                (if(stored) listOf("*608V00_FE_CB") else emptyList())+
                group.keys.map(group::request)+"*607"
            check(port.sent==expected) { port.sent.toString() }
        }
    }

    @Test fun disallowBaseAndOtherGroupsAtWireBoundary() {
        fun wire(cmd:String)=CdpJ1939Envelope.wire(cmd,includeParameters=true,
            extra=ExtraSnapshot.BRAKE,groupOnly=true)
        for (cmd in CdpJ1939ParameterRead.entries.map{it.command}+
            listOf("*608V00_FE_CB","*608V00_FE_D4","*608V00_FE_CC","*608V00_F0_02"))
            check(wire(cmd)==null)
        for(group in listOf(null,ExtraSnapshot.SCANIA,ExtraSnapshot.POWER)) {
            val port=Port()
            check(runCatching{port.read(group)}.exceptionOrNull() is IllegalArgumentException)
            check(port.sent.isEmpty())
        }
    }

    @Test fun noFollowUpsOnIncompleteOrMissingDm1AndPreserveEarlierResultsOnRefusal() {
        for(raw in listOf("#","0B 00 FF","!")) {
            val port=Port(raw)
            val ref=checkNotNull(port.read(ExtraSnapshot.BRAKE,stored=true).reference)
            check(ref.closeConfirmed && port.sent.drop(4)==listOf("*608V00_FE_CA","*607"))
        }
        val port=Port { if(it=="*608V00_FE_AE") "0B FF FF 64 7D FF FF FF FF" else "!" }
        val ref=checkNotNull(port.read(ExtraSnapshot.BRAKE).reference)
        check(ref.closeConfirmed && ref.failure=="EXTRA_INVALID")
        check(ref.additional.any { "8 бар" in it } && ref.additional.last().contains("остановлен"))
    }

    @Test fun combinedModeStillStartsWithEngineAndStopsOnRefusal() {
        val port=Port { "!" }
        val ref=checkNotNull(port.read(ExtraSnapshot.GEAR,only=false).reference)
        check(port.sent.takeLast(2)==listOf("*608V00_F0_04","*607"))
        check(ref.failure=="PARAMETER_INVALID_OR_ADAPTER_ERROR" && ref.closeConfirmed)
    }
}
