package ru.traksos.minidiagnostic

import java.io.EOFException
import org.junit.Assert.*
import org.junit.Test

class MiniScania500Test {
    private val elc=MiniScania500.ELC4
    private val inl=MiniScania500.INL2
    private val prepare=listOf("*203","*20A","*200","*201","*60b","*60bc","*203","*200","*201","*60b","*60bc")
    private val identify="*608_1A_80"
    private val list="*608_17_FF_FF"
    private val close=listOf("*607","*203")
    private val positive="*90 128 83 69 67 82 69 84"
    private val dtc="*87 1 1 50 32 10 44 57 0 11 96 41"

    @Test fun exactCataloguePairsAndScaniaSOpeningParameters(){
        val sources=mapOf("9hdscasms_elc4fulluft_500k_1" to elc,"9hdsca_inl2_1" to inl)
        val rows=miniProfileData.flatMap{it.lines()}.map{it.split('|')}
            .filter{it[0]=="Scania" && it[1] in sources}
        assertEquals(3,rows.size)
        for((name,profile) in sources){
            val entries=rows.filter{it[1]==name}
            assertEquals(if(profile==elc)listOf("2") else listOf("1","2"),entries.map{it[2]})
            val expected=entries.map{row->
                assertEquals("can",row[7])
                assertEquals("0",row[8])
                val tx=row[4].removePrefix("6A_1_500_").removeSuffix("_*")
                val rx=row[3]
                assertTrue(tx.matches(Regex("(18|1C)DA[0-9A-F]{2}FA")))
                assertEquals(tx.take(4)+"FA"+tx.substring(4,6),rx)
                val template=if(tx.startsWith("18"))CdpBtBenchProfile.SCANIA_S_ENGINE_18
                    else CdpBtBenchProfile.SCANIA_S_ENGINE_1C
                template.opening.split('_').toMutableList().apply{set(3,tx);set(4,rx)}.joinToString("_")
            }
            assertEquals(expected,profile.openings)
            assertEquals("SCANIA500_"+profile.name,profile.id)
            assertTrue(profile.openings.all{it.startsWith("*66A_1_500_") && '*' !in it.drop(1)})
        }
    }

    @Test fun explicitRxOnlyWithNormalFixedPriorityAndCorrectTester(){
        val rows=miniProfileData.flatMap{it.lines()}.map{it.split('|')}
            .filter{it.size==9 && it[0]=="Scania" && it[2]=="1" && it[4]=="6A_1_500_*" &&
                it[3].matches(Regex("(18|1C)DAFA[0-9A-F]{2}")) && it[3]!="1CDAFA27"}
        val expected=rows.map{row->
            val rx=row[3]
            val tx=rx.take(4)+rx.takeLast(2)+"FA"
            val template=if(tx.startsWith("18"))CdpBtBenchProfile.SCANIA_S_ENGINE_18
                else CdpBtBenchProfile.SCANIA_S_ENGINE_1C
            template.opening.split('_').toMutableList().apply{set(3,tx);set(4,rx)}.joinToString("_")
        }
        val actual=MiniScania500.entries.filter{it.calculatedTx}.map{it.openings.single()}
        assertEquals(24,actual.size)
        assertEquals(expected.toSet(),actual.toSet())
        assertEquals(27,MiniScania500.entries.flatMap{it.openings}.distinct().size)
    }

    // Synthetic replies only. A complete transcript must never expose the identity in a result or event.
    private val sent=mutableListOf<String>()
    private val events=mutableListOf<String>()
    private fun read(profile:MiniScania500=inl,reply:(String,String)->String={_,value->value}):MiniBenchResult {
        sent.clear()
        events.clear()
        val result=profile.run({cmd,ms->
            assertEquals(5000L,ms)
            val previous=sent.lastOrNull()
            sent.add(cmd)
            val normal=when(cmd){
                "*203" -> if(previous==identify)"*1 2400" else "*0 2400"
                "*20A" -> "*CDP+"
                "*200" -> "*123456"
                "*201" -> "*3201"
                "*60b" -> "*128"
                "*60bc" -> "*121"
                in profile.openings -> "*256"
                identify -> positive
                list -> dtc
                "*607" -> "*1"
                else -> throw AssertionError(cmd)
            }
            reply(cmd,normal)
        },{events.add(it)})
        assertEquals(profile.id,result.blocks.single().id)
        assertTrue(events.all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
        for(text in listOf("SECRET","83 69 67 82 69 84","123456"))assertFalse(text in result.toString())
        return result
    }

    @Test fun successfulAndEmptyTablesUseOnlyTheSelectedPair(){
        for(profile in MiniScania500.entries){
            val result=read(profile)
            assertEquals(prepare+listOf(profile.openings.first(),identify,"*203",list)+close,sent)
            assertEquals(MiniBenchOutcome.SPP_CONNECTED,result.outcome)
            assertTrue("рассчитаны" in result.message)
            val row=result.blocks.single()
            assertTrue(row.listRead && "Код 306" in row.codes.single())
            assertNull(row.ecuIdentity)
            val empty=read(profile){cmd,normal->if(cmd==list)"*87 0" else normal}.blocks.single()
            assertTrue(empty.listRead && empty.codes.isEmpty())
        }
    }

    @Test fun onlyIdentificationTimeoutAfterSetupAndIdleCanUseTheSecondInl2Address(){
        val primary=listOf(inl.openings.first(),identify)+close
        val fallback=listOf(inl.openings.last(),identify)
        val recovered=read{cmd,normal->if(cmd==identify && inl.openings.last() !in sent)"*255" else normal}
        assertEquals(prepare+primary+fallback+listOf("*203",list)+close,sent)
        assertTrue(recovered.blocks.single().listRead)
        assertTrue("1CDADDFA" in recovered.blocks.single().originAt(0)?.channel.orEmpty())
        for(profile in MiniScania500.entries){
            val silent=read(profile){cmd,normal->if(cmd==identify)"*255" else normal}
            assertEquals(prepare+profile.openings.flatMap{listOf(it,identify)+close},sent)
            assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,silent.outcome)
            assertFalse(silent.blocks.single().responded || silent.blocks.single().complete)
        }
    }

    @Test fun failedPreparationOpeningIdentityOrStatusStopsBeforeList(){
        val busy=read{cmd,normal->if(cmd=="*203")"*1 2400" else normal}
        assertEquals(MiniBenchOutcome.FAILED,busy.outcome)
        assertEquals(listOf("*203"),sent)
        for(value in listOf("*255","*1","*Wrong cable!",positive)){
            val failed=read{cmd,normal->if(cmd==inl.openings.first())value else normal}
            assertEquals(MiniBenchOutcome.FAILED,failed.outcome)
            assertEquals(prepare+inl.openings.first()+close,sent)
        }
        for(value in listOf("*!","*127 26 49","*90 128","*90 128 1 2 3","*90 128 0 255 32 0",
            "*90 128 1 2 3 256","*90 128 01 2 3 4","*90 129 1 2 3 4","*90 128 1 2 3 4 *1")){
            val failed=read{cmd,normal->if(cmd==identify)value else normal}
            assertEquals(MiniBenchOutcome.FAILED,failed.outcome)
            assertEquals(prepare+listOf(inl.openings.first(),identify)+close,sent)
            assertFalse(failed.blocks.single().responded)
        }
        val idle=read{_,normal->if(normal=="*1 2400")"*0 2400" else normal}
        assertEquals(MiniBenchOutcome.FAILED,idle.outcome)
        assertEquals(prepare+listOf(inl.openings.first(),identify,"*203")+close,sent)
    }

    @Test fun malformedOrRefusedTableCannotFallBackOrBecomeAnEmptyRead(){
        for(value in listOf("*255","*127 23 49","*87 00","*87 0 0","*87 1 1 50","*87 2"+dtc.removePrefix("*87 1"))){
            val failed=read{cmd,normal->if(cmd==list)value else normal}
            assertEquals(MiniBenchOutcome.FAILED,failed.outcome)
            assertTrue(failed.blocks.single().responded && !failed.blocks.single().complete)
            assertEquals(prepare+listOf(inl.openings.first(),identify,"*203",list)+close,sent)
        }
    }

    @Test fun unconfirmedCloseStopsTheReserveAndPreservesEarlierCodes(){
        for(silent in listOf(true,false))for(badAck in listOf(true,false)){
            val failed=read{cmd,normal->when{
                silent && cmd==identify -> "*255"
                badAck && cmd=="*607" -> "*!"
                cmd=="*203" && sent.dropLast(1).lastOrNull()=="*607" -> "*1 2400"
                else -> normal
            }}
            assertEquals(MiniBenchOutcome.FAILED,failed.outcome)
            assertTrue(failed.transportIssue && !failed.blocks.single().complete)
            assertEquals(if(silent)0 else 1,failed.blocks.single().codes.size)
            assertFalse(inl.openings.last() in sent)
            assertEquals(if(badAck)"*607" else "*203",sent.last())
        }
    }

    @Test fun interruptedOrUnframedReplyNeverSendsAnotherCommand(){
        for(stop in listOf(inl.openings.first(),identify,list,"*607")){
            val failed=read{cmd,normal->if(cmd==stop)throw EOFException() else normal}
            assertEquals(stop,sent.last())
            assertTrue(failed.transportIssue && !failed.blocks.single().complete)
        }
        for(raw in listOf("",positive+"\r*1")){
            val failed=read{cmd,normal->if(cmd==identify)raw else normal}
            assertTrue(failed.transportIssue)
            assertEquals(identify,sent.last())
        }
    }
}
