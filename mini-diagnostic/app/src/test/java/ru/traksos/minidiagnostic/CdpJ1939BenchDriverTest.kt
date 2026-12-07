package ru.traksos.minidiagnostic

import org.junit.Test

class CdpJ1939BenchDriverTest {
    private class Fake(private val firmware:String="3201",private val replies:List<String?> =
        listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02\r","*#\r","*#\r","*#\r","*1\r")) : AutocomMetadataPort {
        var time=0L
        var enabled=true
        val sent=mutableListOf<String>()
        private val rx=ArrayDeque<Byte>()
        private var next=0
        override fun connected()=enabled
        override fun available()=rx.size
        override fun send(bytes:ByteArray) {
            val s=bytes.toString(Charsets.US_ASCII)
            sent.add(s)
            val reply=when(s) {
                "*20A\r" -> "*CDP+\r"
                "*201\r" -> "*"+firmware+"\r"
                else -> replies.getOrNull(next++)
            }
            reply?.toByteArray(Charsets.US_ASCII)?.forEach{rx.add(it)}
        }
        override fun receive(maxBytes:Int)=ByteArray(minOf(maxBytes,rx.size,3)){rx.removeFirst()}
        fun run(pilot:Boolean=false)=CdpJ1939BenchDriver.run(this,{time},{time+=it},{enabled},activeDm1Only=pilot)
    }
    @Test fun boundedSameSocketIdentityAndSyntheticExchange() {
        val p=Fake()
        val r=p.run()
        check(r.transportFailure==null)
        val session=checkNotNull(r.reference)
        check(session.failure==null && session.closeConfirmed && session.results.size==4)
        check(p.sent.take(2)==listOf("*20A\r","*201\r"))
        check(p.sent.size==9 && p.sent.last()=="*607\r")
        check((session.results[CdpEmissionRead.DM12] as CdpJ1939Reply.Data).ecus.single().codes.single().spn==110)
    }
    @Test fun pilotOneReadOnlyAndStop() {
        val p=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02 FF FF\r","*1\r"))
        val r=p.run(pilot=true)
        check(r.transportFailure==null && r.reference?.closeConfirmed==true)
        check(p.sent==listOf("*20A\r","*201\r","*607\r","*65B_6E_250\r","*608V00_FE_CA\r","*607\r"))
        check(r.reference?.results?.keys==setOf(CdpEmissionRead.DM1))
    }

    @Test fun wrongFirmwareNoBusCommands() {
        val p=Fake("1622")
        val r=p.run()
        check(r.reference==null && r.transportFailure=="IDENTITY_OR_FIRMWARE_UNCONFIRMED")
        check(p.sent==listOf("*20A\r","*201\r"))
    }
    @Test fun timeoutAndMalformedLatchPreventMoreWrites() {
        for (reply in listOf(null,"*2\n","*2\r*2\r")) {
            val p=Fake(replies=listOf("*1\r",reply))
            val r=p.run()
            check(r.transportFailure!=null && r.reference?.closeConfirmed==false)
            check(p.sent==listOf("*20A\r","*201\r","*607\r","*65B_6E_250\r"))
        }
    }
    @Test fun noRetryAfterUnexpectedLogicalInit() {
        val p=Fake(replies=listOf("*1\r","*12\r","*1\r"))
        val r=p.run()
        check(r.reference?.failure=="INIT_UNCONFIRMED")
        check(p.sent.last()=="*607\r" && p.sent.size==5)
    }
}
