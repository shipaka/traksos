package ru.traksos.minidiagnostic

import org.junit.Test

class Cdp3201KlineReadReplyTest {
    private val h=CdpKlineValueFormat.HEX_BYTE
    private val d=CdpKlineValueFormat.DECIMAL_WORD
    @Test fun exactTrailingSpaceAndCr() {
        check(Cdp3201KlineReadReply.parse("*00 5A 01 \r",h)==CdpKlineReadReply.Values(listOf(0,90,1),false))
        check(Cdp3201KlineReadReply.parse("*0 90 256 65535 \r",d)==CdpKlineReadReply.Values(listOf(0,90,256,65535),false))
    }
    @Test fun firmwareTimeoutPlaceholderRemainsAmbiguous() {
        check(Cdp3201KlineReadReply.parse("*FF \r",h)==CdpKlineReadReply.Values(listOf(255),true))
        check(Cdp3201KlineReadReply.parse("*255 \r",d)==CdpKlineReadReply.Values(listOf(255),true))
    }
    @Test fun rejectsAckErrorsAndMixedMessages() {
        for(s in listOf("*1\r","*2\r","*!\r","*123\r","*No answer to 5baud init!\r",
            "*01 \r*02 \r","*01  02 \r","*01\r","*01 \n","*01 G0 \r")) {
            check(Cdp3201KlineReadReply.parse(s,h)==CdpKlineReadReply.Invalid)
        }
        check(Cdp3201KlineReadReply.parse("*65536 \r",d)==CdpKlineReadReply.Invalid)
        check(Cdp3201KlineReadReply.parse(null,h)==CdpKlineReadReply.Missing)
    }
    @Test fun boundsResponseLength() {
        check(Cdp3201KlineReadReply.parse("*"+"01 ".repeat(261)+"\r",h)==CdpKlineReadReply.Invalid)
    }
}
