package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TrailerFieldR6Test {
    private val prep=listOf("*203","*20A","*200","*201","*60b","*60bc","*203","*200","*201","*60b","*60bc")
    private val steps=prep+listOf(TrailerIso7638.F1,"*606T","*607","*203")
    private val replies=listOf("*0 2310","*CDP+","*123","*3201","*128","*121",
        "*0 2280","*123","*3201","*128","*121","*256","","*1","*0 2278")

    @Test fun noFrameAndTransportAckAreNeverFaultLists(){
        for((raw,expected) in listOf("" to "NO_FRAME","*2" to "TRANSPORT_ACK",
            "*!" to "REFUSED","*89 8 255" to "UNCLASSIFIED")){
            val review=TrailerLinkReview()
            val sent=mutableListOf<String>()
            val state=review.run{cmd->
                sent.add(cmd)
                if(cmd=="*606T")raw else replies[sent.lastIndex]
            }
            assertEquals(expected,state)
            assertEquals(steps,sent)
            assertTrue(review.channel()!!.contains("готовность подтверждены"))
            val v=review.measurements()!!
            assertTrue("22,80 В" in v && "22,78 В" in v && "23,10" !in v)
        }
    }

    @Test fun missingCloseAndInvalidVoltagesNeverProduceFinalVoltage(){
        val review=TrailerLinkReview()
        var i=0
        assertEquals("CLOSE_UNCONFIRMED",review.run{cmd->if(cmd=="*607")"*!" else replies[i++]})
        assertFalse("после" in review.measurements()!!)
        assertFalse("готовность подтверждены" in review.channel()!!)
        val bad=TrailerLinkReview()
        i=0
        bad.run{cmd->if(cmd=="*203")replies[i++].let{"*0 9999"} else replies[i++]}
        assertNull(bad.measurements())
    }

    @Test fun countdownIsLocalMonotoneBoundedAndNeverSaysZero(){
        val clock=TrailerLinkReview.Countdown()
        assertNull(clock.next(35001L))
        val progress=(35000L downTo 0L step 10).mapNotNull{clock.next(it)}
        assertEquals(35,progress.size)
        assertTrue(progress.first().endsWith("35 с"))
        assertTrue(progress.last().endsWith("1 с"))
        assertNull(clock.next(2100L))
    }

    private fun capture(delay:Long,rx:String):String=buildString {
        fun hex(s:String)=(s+"\r").toByteArray().joinToString(" "){it.toInt().toString(16).padStart(2,'0')}
        var ms=0L
        appendLine("START UTC_EPOCH_MS=123 MODE=wabcoTebs")
        appendLine("0 EVENT SPP_CONNECTED")
        steps.forEachIndexed{i,cmd->
            appendLine("$ms TX_ATTEMPT "+hex(cmd))
            appendLine("$ms EVENT TX_OK")
            if(cmd=="*606T")ms+=delay
            val reply=if(cmd=="*606T")rx else replies[i]
            if(reply.isNotEmpty())appendLine("$ms RX "+hex(reply))
        }
        appendLine("$ms END "+if(rx.isEmpty())"SPP_NO_ECU_DATA" else "SPP_CONNECTED")
    }

    @Test fun historyChecksRawTimingAndRefusesOrphanAcknowledgements(){
        fun checkLog(ms:Long,rx:String)=MiniFamilyHistory.rows(capture(ms,rx)).joinToString(" ")
        val valid=checkLog(35000,"")
        assertTrue(valid,"22,78 В" in valid && "35 секунд" in valid && "Ошибки не запрашивались" in valid)
        assertFalse("22,78 В" in checkLog(34999,""))
        assertTrue("22,78 В" in checkLog(34999,"*2"))
        assertFalse("22,78 В" in checkLog(35000,"*2"))
        val altered=capture(320,"*2").replaceFirst("0 EVENT TX_OK\n","")
        assertFalse("22,78 В" in MiniFamilyHistory.rows(altered).joinToString(" "))
    }
}
