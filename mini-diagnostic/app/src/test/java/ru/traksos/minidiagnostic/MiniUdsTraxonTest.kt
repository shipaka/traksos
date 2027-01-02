package ru.traksos.minidiagnostic

import java.io.IOException
import org.junit.Assert.*
import org.junit.Test

class MiniUdsTraxonTest {
    private val plan=MiniUdsAuto.plans.getValue("SINOTRUK_TRAXON")
    private val step=plan.primary.single() as MiniDriverStep.Uds
    private val progress=MiniDriverProgress(plan,plan.primary)
    private val opening="*668_1_500_18DA03F0_18DAF003_000_0_19_02_08#"
    private val commands=listOf("*20A","*201","*203",opening,"*607","*203")

    // Slide 4, https://ppt-online.org/1695574. Reassembled ISO-TP payload
    // represented in the decimal format of the CDP+ test double.
    private val sample="*89 2 127 16 9 3 44 12 19 4 40 12 127 4 40 12 105 9 44 16 174 9 104 18 17 8 44"
    private val empty="*89 2 127"
    private class Trace(val result:MiniBenchResult,val tx:List<String>){
        val row get()=result.blocks.single()
    }

    private fun exchange(reply:String=sample,close:String="*1",idle:String="*0 2340",
                         version:String="*3201",before:String="*0 2340",dropAt:Int=-1):Trace {
        val request=MiniUdsSession.request(plan,step)
        val sent=mutableListOf<String>()
        val result=request.run({cmd,_->
            val index=sent.size
            sent.add(cmd)
            if(index==dropAt)throw IOException("link")
            when(cmd){
                "*20A" -> "*CDP+"
                "*201" -> version
                "*203" -> if("*607" in sent)idle else before
                opening -> reply
                "*607" -> close
                else -> throw AssertionError(cmd)
            }
        },{})
        return Trace(result,sent)
    }

    private fun unread(trace:Trace,reason:String){
        assertFalse(reason,trace.row.listRead)
        assertTrue(reason,progress.missing(step,trace.result))
        assertNotEquals(reason,MiniBlockPhase.CLEAR,miniBlockPhase(trace.row,false,false))
    }

    @Test fun physicalRequestReadsTheSixConfirmedCodesWithoutAnIdentityProbe(){
        assertEquals("18DA03F0",step.target.tx)
        assertEquals("18DAF003",step.target.rx)
        assertEquals(opening,step.target.opening)
        val route=MiniReadCommands.routes(step).single()
        assertEquals(commands.drop(3),route.commands)
        assertTrue(route.conditional.isEmpty())
        val trace=exchange()
        assertEquals(commands,trace.tx)
        assertEquals(step.id,trace.row.id)
        assertTrue(trace.row.responded && trace.row.listRead)
        assertNull(trace.row.ecuIdentity)
        assertEquals(listOf(
            "DTC 100903 · статус 2C","DTC 0C1304 · статус 28",
            "DTC 0C7F04 · статус 28","DTC 0C6909 · статус 2C",
            "DTC 10AE09 · статус 68","DTC 121108 · статус 2C"
        ),trace.row.codes)
        assertFalse(progress.missing(step,trace.result))
        assertTrue(MiniDriverPlan.canContinue(trace.result))
    }

    @Test fun positiveHeaderAndConfirmedStatusAreRequiredEvenForAnEmptyList(){
        val none=exchange(reply=empty)
        assertEquals(commands,none.tx)
        assertTrue(none.row.listRead && none.row.codes.isEmpty())
        assertFalse(progress.missing(step,none.result))
        val onlyConfirmed=exchange(reply="*89 2 8 1 2 3 8")
        assertTrue(onlyConfirmed.row.listRead)
        assertEquals(listOf("DTC 010203 · статус 08"),onlyConfirmed.row.codes)
        for(reply in listOf("*89 2 0","*89 2 119","*89 2 8 1 2 3 9",
            "$empty 1 2 3 0","$empty 1 2 3 4","$empty 1 2 3 136","$sample 1 2 3 1")){
            unread(exchange(reply),reply)
        }
    }

    @Test fun wrongServiceTruncationReservedCodesAndBadBytesInvalidateTheWholeTable(){
        for(reply in listOf("*89 2","*89 10 127","*98 241 145 80","*89 02 127",
            "*89 2 0127","*89 2 256","$empty 1 2 3","$sample 1 2","$sample 1 2 3",
            "$empty 0 0 0 8","$empty 255 255 255 8","$sample 16 9 3 8",
            "$empty 01 2 3 8","$empty 1 256 3 8","$empty 1 -2 3 8",
            "$empty 1 2 +3 8","$empty 1 2 3 08","$empty 1  2 3 8","$empty 1 2 3 8 ")){
            val trace=exchange(reply)
            unread(trace,reply)
            assertTrue(reply,trace.row.codes.isEmpty())
        }
    }

    @Test fun noDataAndRefusalCannotTriggerFallbackOrReturnZeroFaults(){
        for(reply in listOf("*255","*!","*127 25 49","*127 34 49")){
            val trace=exchange(reply)
            assertEquals(reply,commands,trace.tx)
            unread(trace,reply)
            if(reply=="*127 25 49")assertTrue(trace.row.refused)
        }
        val pending=exchange("*127 25 120")
        assertEquals(commands.take(4),pending.tx)
        unread(pending,"NRC 78")
        assertFalse(MiniDriverPlan.canContinue(pending.result))
    }

    @Test fun unreadyAdapterCannotOpenAndFailedCloseCannotConfirmAnyList(){
        for(trace in listOf(exchange(version="*1234"),exchange(before="*1 2340"))){
            assertFalse(opening in trace.tx)
            assertFalse(MiniDriverPlan.canContinue(trace.result))
        }
        for(reply in listOf(empty,sample)){
            for(trace in listOf(exchange(reply,close="*255"),exchange(reply,idle="*1 2340"),
                exchange(reply,dropAt=3),exchange(reply,dropAt=4),exchange(reply,dropAt=5))){
                unread(trace,reply)
                assertTrue(trace.result.transportIssue)
                assertFalse(MiniDriverPlan.canContinue(trace.result))
            }
        }
    }
}
