package ru.traksos.minidiagnostic

import java.io.EOFException
import org.junit.Assert.*
import org.junit.Test

class MiniManKwpTest {
    private val prep=listOf("*203","*20A","*200","*201","*60b","*60bc","*203","*200","*201","*60b","*60bc")
    private val serial="*123456"
    private val identity="*90 128 83 69 67 82 69 84"
    private val sent=mutableListOf<String>()
    private val replies=mutableListOf<String>()

    @Test fun tgxK3PairsAndIndividuallyDocumentedOptionsUseMatchingF0Headers(){
        val equipment=mapOf("2D" to "9hdmanintarder","D0" to "9hdmanksm_1","1B" to "9hdmanhydrodrive_1",
            "31" to "8hdmanrasec_1","2C" to "9hdmanpritarder_1","14" to "9hdmanedc7c32v35v8_1","FB" to "8hdman_obdu_1")
        val rows=miniProfileData.flatMap{it.lines()}.map{it.split('|')}.filter{
            it[0]=="MAN" && it[2]=="1" && (it[5]=="TGX" || equipment[it[3]]==it[1]) && it[7]=="k3" &&
                (it[4].startsWith("4B_03_81_") || it[4].startsWith("4B_03_80_"))
        }
        assertEquals(8,rows.count{it[5]=="TGX"})
        assertEquals(15,rows.size)
        val ebs=miniProfileData.flatMap{it.lines()}.map{it.split('|')}.single{
            it[0]=="MAN" && it[1]=="8hdman_ebs5" && it[2]=="2"
        }
        assertEquals("2AA",ebs[3])
        assertEquals("conflict",ebs[7])
        assertEquals("4B_03_81_2A_F0_3E",ebs[4])
        assertEquals("2A",MiniManKwp.EBS5.address)
        assertTrue("A403" in MiniManKwp.EBS5.title)
        assertEquals(listOf("10","20","21","38","98","9A","9C","A8")+equipment.keys.filterNot{it=="FB"}+listOf("2A","FB"),MiniManKwp.entries.map{it.address})
        for(p in MiniManKwp.entries){
            val a=p.address
            val row=if(p==MiniManKwp.EBS5)ebs else rows.single{it[3]==a}
            assertTrue(a in p.title && row[6] in p.title)
            assertEquals("MAN_K3_"+a,p.id)
            val expected=if(a in setOf("20","98","1B","31","2C"))listOf("*64B_03_80_${a}_F0_01_3E","*608_80_${a}_F0_02_1A_80",
                "*203","*608_80_${a}_F0_04_18_02_FF_FF","*607_80_${a}_F0_01_82","*203")
            else listOf("*64B_03_81_${a}_F0_3E","*608_82_${a}_F0_1A_80",
                "*203","*608_84_${a}_F0_18_02_FF_FF","*607_81_${a}_F0_82","*203")
            assertEquals("*6"+row[4],p.commands.first())
            assertEquals(expected,p.commands)
        }
    }

    // Synthetic CDP+ replay. Index zero is the first command after both preparation passes.
    private fun replay(p:MiniManKwp=MiniManKwp.EDC7,replace:Map<Int,String> = emptyMap(),drop:Int?=null):MiniBenchResult {
        sent.clear()
        replies.clear()
        val events=mutableListOf<String>()
        val result=p.run({cmd,_->
            val i=sent.size-prep.size
            sent.add(cmd)
            if(i==drop)throw EOFException()
            val normal=when(cmd){
                "*203" -> if(i==2 && sent[sent.lastIndex-1]==p.commands[1])"*1 2400" else "*0 2400"
                "*20A" -> "*CDP+"
                "*200" -> serial
                "*201" -> "*3201"
                "*60b" -> "*128"
                "*60bc" -> "*121"
                p.commands[0] -> "*2"
                p.commands[1] -> identity
                p.commands[3] -> "*88 2 3 13 229 255 128 0"
                p.commands[4] -> "*1"
                else -> throw AssertionError(cmd)
            }
            (replace[i] ?: normal).also{replies.add(it)}
        },{events.add(it)})
        assertTrue(events.all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
        assertEquals(p.id,result.blocks.single().id)
        for(text in listOf("123456","SECRET","83 69 67 82 69 84"))
            assertFalse(text in result.toString() || events.any{text in it})
        return result
    }

    @Test fun bothFormatsReplayThroughTheImporterAndOnlyAConfirmedListIsComplete(){
        for(p in MiniManKwp.entries){
            val result=replay(p)
            assertEquals(prep+p.commands,sent)
            assertEquals(MiniBenchOutcome.SPP_CONNECTED,result.outcome)
            val row=result.blocks.single()
            assertTrue(row.listRead)
            assertNull(row.ecuIdentity)
            assertEquals(listOf("Код 030D · статус E5","Код FF80 · статус 00"),row.codes)
            val importer=MiniFamilyRoutes()
            sent.indices.forEach{i->
                importer.feed("test",true,sent[i],2*i+1,2000L*i)
                importer.feed("test",false,replies[i],2*i+2,2000L*i+100)
            }
            val evidence=importer.faults().single()
            assertTrue("030D/E5" in evidence && "FF80/00" in evidence && "закрытие TX" in evidence)
            val empty=replay(p,mapOf(3 to "*88 0")).blocks.single()
            assertTrue(empty.listRead && empty.codes.isEmpty())
        }
    }

    @Test fun onlyExplicitRefusalsFollowedByTwoIdleRepliesCanContinue(){
        val p=MiniManKwp.FFR
        for(answer in listOf("*No respons","*Wrong target")){
            val clean=replay(p,mapOf(0 to answer))
            assertTrue(clean.addressedCleanRefusal && clean.blocks.single().refused && !clean.transportIssue)
            assertEquals(prep+p.commands.first()+listOf("*203","*203"),sent)
            for(i in 1..2){
                val busy=replay(p,mapOf(0 to answer,i to "*1 2350"))
                assertTrue(busy.transportIssue && !busy.addressedCleanRefusal)
                assertEquals(prep.size+i+1,sent.size)
            }
        }
        for(answer in listOf("*255","*1","*Wrong target!","*No response","*Wrong cable!")){
            val result=replay(p,mapOf(0 to answer))
            assertFalse(result.addressedCleanRefusal || result.blocks.single().complete)
            assertEquals(prep+p.commands.first(),sent)
        }
    }

    @Test fun noListOnWrongIdOrMissingActiveStatusAndNoExtraWriteOnLoss(){
        val p=MiniManKwp.BHTC
        for(reply in listOf("*255","*90 129 1","*90 128","*90 128 0 255 32","*90 128 01","*90 128 256","*127 26 49")){
            val result=replay(p,mapOf(1 to reply))
            assertFalse(result.blocks.single().responded || result.addressedCleanRefusal)
            assertEquals(prep+p.commands.take(2)+p.commands.takeLast(2),sent)
        }
        for((i,reply) in listOf(1 to "*127 26 120",2 to "*0 2400",2 to "*1",3 to "*127 24 120",1 to identity+"\r*1")){
            val result=replay(p,mapOf(i to reply))
            assertTrue(result.transportIssue)
            assertEquals(prep+p.commands.take(i+1),sent)
        }
        for(i in p.commands.indices){
            val lost=replay(p,drop=i)
            assertTrue(lost.transportIssue && !lost.blocks.single().complete)
            assertEquals(prep+p.commands.take(i+1),sent)
            assertEquals(if(i>3)2 else 0,lost.blocks.single().codes.size)
        }
    }

    @Test fun aDamagedTableOrUnconfirmedCloseNeverReportsAnEmptyList(){
        val p=MiniManKwp.EDC7
        for(reply in listOf("*255","*127 24 49","*87 0","*88 00","*88 0 0","*88 1 1 2","*88 1 1 2 256")){
            val result=replay(p,mapOf(3 to reply))
            assertFalse(result.blocks.single().complete || result.addressedCleanRefusal)
            assertEquals(prep+p.commands,sent)
        }
        for((i,reply) in listOf(4 to "*2",5 to "*1 2400")){
            val result=replay(p,mapOf(i to reply))
            assertTrue(result.transportIssue && !result.blocks.single().complete)
            assertEquals(2,result.blocks.single().codes.size)
            assertEquals(prep+p.commands.take(i+1),sent)
            assertFalse(replay(p,mapOf(3 to "*88 0",i to reply)).blocks.single().listRead)
        }
    }
}
