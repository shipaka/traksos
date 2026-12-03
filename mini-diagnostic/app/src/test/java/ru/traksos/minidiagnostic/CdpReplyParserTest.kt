package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class CdpReplyParserTest {
    @Test fun decimalPayloadNotHex(){
        val r=CdpReplyParser.parse("*97 74 243 204 0 255 96\r") as CdpReply.Parameter
        assertEquals(0x74,r.index)
        assertEquals(listOf(243,204,0,255,96),r.bytes)
    }
    @Test fun rejectAmbiguousPayload(){
        for(s in listOf("*97 74 256\r","*97 74 FF\r","*97 7 12\r","*97 74  1\r","*97 74 1"))
            assertEquals(CdpReply.Unknown,CdpReplyParser.parse(s))
    }
    @Test fun ackIsNotEmptyDtc(){
        assertEquals(CdpReply.AdapterStatus("88",0),CdpReplyParser.parse("*88 0\r"))
        assertEquals(CdpReply.AdapterStatus("121",null),CdpReplyParser.parse("*121\r"))
    }
    @Test fun errorsRecognized(){
        assertEquals(CdpReply.AdapterError("WRONG_CABLE"),CdpReplyParser.parse("*Wrong cable!\r"))
        assertEquals(CdpReply.AdapterError("INIT_NO_RESPONSE"),CdpReplyParser.parse("*No response to ECU init\r"))
    }
}
