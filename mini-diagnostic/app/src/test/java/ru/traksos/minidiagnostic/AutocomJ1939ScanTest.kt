package ru.traksos.minidiagnostic

class AutocomJ1939ScanTest {
    @org.junit.Test fun readsAndChecksJ1939Replies() {
    fun scan(body:String, init:String="2"):Pair<MiniBenchResult,List<String>> {
        val sent = mutableListOf<String>()
        val r=AutocomJ1939Scan.run({ cmd,_ ->
            sent += cmd
            when(cmd) {
                "*20A" -> "CDP+"
                "*201" -> "3201"
                "*607" -> "0"
                "*65B_6E_250" -> init
                "*608V00_FE_CA" -> body
                else -> error(cmd)
            }
        }, {})
        return r to sent
    }
    val expected=listOf("*20A","*201","*607","*65B_6E_250","*608V00_FE_CA","*607")
    val (multi,sent)=scan("00 00 00 64 00 03 02 FF FF#&03 00 00 00 00 00 00#")
    check(sent==expected && multi.outcome==MiniBenchOutcome.SPP_CONNECTED)
    check("SPN 100 · FMI 3" in multi.message && "ЭБУ 0x03 · активных ошибок нет" in multi.message)
    for (bad in listOf("#","FF","!","00 10 20","")) check(scan(bad).first.outcome==MiniBenchOutcome.FAILED)
    check(scan("#","0").second == expected.filter { it!="*608V00_FE_CA" })
    var pending=byteArrayOf()
    var tick=0L
    val port=object:AutocomMetadataPort {
        override fun connected()=true
        override fun available()=pending.size
        override fun send(bytes:ByteArray) {
            check(bytes.decodeToString()=="*201\r")
            pending="*3201\r".toByteArray()
        }
        override fun receive(maxBytes:Int):ByteArray {
            val b=pending.take(1).toByteArray(); pending=pending.drop(1).toByteArray(); return b
        }
    }
    check(AutocomAsciiChannel(port,{tick++},{tick+=it},{true}).exchange("*201",100)=="3201")
    }
}
