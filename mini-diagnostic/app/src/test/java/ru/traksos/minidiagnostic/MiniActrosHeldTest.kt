package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Run the production address reader against the same inbox throughout the pass.
 * Replies are fixtures. The ECU IDs use the existing archive examples and
 * synthetic F186 suffixes, the idle statuses and empty lists are simulated. */
class MiniActrosHeldTest {
    @Rule @JvmField val folder=TemporaryFolder()
    private val plan=requireNotNull(MiniDriverPlan.forTruck(MiniSelectedRead.exact(AddressedVehicle.ACTROS_MP3_2013)))
    private val steps=plan.primary.filterIsInstance<MiniDriverStep.Address>()
    private val idle="*0 2445"
    private val start=listOf("*CDP+","*3201",idle)
    private val braking="*6 225 43 40 66 0"
    private fun preliminary(p:AddressedFaultProfile):List<String>{
        val probe=AddressedPrecheck.forProfile(p)
        val echo=when(p){
            AddressedFaultProfile.MR -> "*97 3 57 50 13 245 1"
            AddressedFaultProfile.FR -> "*97 3 59 49 13 1 144"
            AddressedFaultProfile.BS -> "*97 3 10 3 14 255 255"
            AddressedFaultProfile.GS -> "*97 3 19 49 13 6 70"
            AddressedFaultProfile.ECU_07 -> "*97 3 6 28 13 255 255"
            AddressedFaultProfile.ECU_A1 -> "*97 3 7 255 255 255 255"
            else -> "*98 241 134 "+when(p){
                AddressedFaultProfile.GM,AddressedFaultProfile.ECU_98 -> "0 20 70 18 88"
                AddressedFaultProfile.EAPU -> "0 4 70 22 100"
                AddressedFaultProfile.INS -> "0 84 70 54 33"
                AddressedFaultProfile.ECU_97 -> "148 52 70 5 35"
                AddressedFaultProfile.ECU_9D -> "0 4 70 148 41"
                AddressedFaultProfile.ECU_13 -> "0 4 70 53 25"
                AddressedFaultProfile.ECU_20 -> "0 4 70 50 50"
                AddressedFaultProfile.ECU_91 -> "0 20 70 39 23"
                AddressedFaultProfile.ECU_3D -> "0 4 70 39 97"
                else -> error("Unexpected target")
            }+" 0".repeat(11)
        }
        return start+"*2"+List(probe.copies){echo}+listOf("*1",idle,idle)
    }

    private inner class Fixture {
        val inbox=MiniSppInbox()
        val journal=AutocomLocalJournal(folder.newFolder())
        var time=0L
        val link=journal.begin("link",1){time}
        val tx=mutableListOf<String>()
        var kept=false
        var log=""
        fun read(p:AddressedFaultProfile,replies:List<String>,lateByte:Boolean=false):MiniBenchResult {
            val step=steps.single{it.profile==p}
            val op=step.operation()
            val vehicle=requireNotNull(plan.truck)
            val events=vehicle.journalEvents(p,op.checkOnly)
            assertTrue(plan.matchesHeld(op,events,vehicle.label))
            val turn=requireNotNull(inbox.begin())
            val session=journal.beginHeld(link,"mp3snapshot",time+2){time}
            session.event("SELECTED_MP3_FAULTS_"+p.name)
            events.forEach(session::event)
            session.event("SPP_REUSED")
            session.event("SPP_CONNECTED")
            session.event("MP3_FAULTS_"+p.name)
            session.event("MP3_PRECHECK")
            if(op.checkOnly)session.event("MP3_CHECK_ONLY")
            tx.clear()
            val port=object:AutocomMetadataPort {
                override fun connected()=turn.current()
                override fun available()=turn.available()
                override fun send(bytes:ByteArray){
                    val cmd=bytes.toString(Charsets.US_ASCII).removeSuffix("\r")
                    session.bytes("TX_ATTEMPT",bytes)
                    turn.beforeWrite(cmd=="*203",cmd=="*607")
                    tx.add(cmd)
                    session.event("TX_OK")
                    val raw=replies.getOrNull(tx.lastIndex) ?: return
                    val frame=(raw+"\r").toByteArray()
                    check(inbox.receive(frame,frame.size))
                }
                override fun receive(maxBytes:Int):ByteArray {
                    time++
                    val bytes=ByteArray(minOf(maxBytes,3))
                    check(turn.read(bytes,0,bytes.size)==bytes.size)
                    session.bytes("RX",bytes)
                    return bytes
                }
            }
            val result=AddressedFaultRead.run(op,port,{time},{time+=it},{turn.current()},{},
                {row,_->check(row.codes.isNotEmpty() && !row.complete)},turn)
            if(lateByte)check(inbox.receive(byteArrayOf(42),1))
            kept=turn.finish(true)
            if(kept)session.event("SPP_RETAINED")
            check(journal.end(session,result.outcome.name,AddressedFaultRead.journalDetail(result.message)))
            log=journal.readingFiles().single{it.name==session.fileName}.readText()
            return result
        }
    }

    @Test fun oneRetainedLinkCoversTheFullQueueAndRoundTripsEachList(){
        assertTrue(plan.acceptsHeld(false))
        assertTrue(plan.acceptsHeld(true))
        assertEquals(16,steps.size)
        val f=Fixture()
        var lists=0
        for(step in steps){
            val p=step.profile
            val pre=preliminary(p)
            val raw=when {
                p==AddressedFaultProfile.BS -> braking
                p.request.startsWith("*609_") -> "*2 225"
                else -> "*88 0"
            }
            val replies=if(!p.canReadList)pre else pre+listOf("*2","*1 2446",raw,"*1",idle)
            val result=f.read(p,replies)
            assertEquals(p.name+" "+result.message,MiniBenchOutcome.SPP_CONNECTED,result.outcome)
            assertTrue(f.kept)
            assertTrue(MiniDriverPlan.canContinue(result))
            val expected=listOf("*20A","*201","*203")+AddressedPrecheck.forProfile(p).commands+
                (if(p.canReadList)listOf(p.opening,"*203",p.request,p.closing,"*203") else emptyList())
            assertEquals(expected,f.tx)
            val block=result.blocks.single()
            assertEquals(p.canReadList,block.listRead)
            assertEquals(!p.canReadList,block.linkOnly)
            if(block.listRead)lists++
            val review=BluetoothReadingReview.localResult(f.log)
            val replay=checkNotNull(review.second){p.name+" "+review.first}
            assertEquals(block.listRead,replay.listRead)
            assertEquals(block.codes,replay.codes)
        }
        assertEquals(14,lists)
        assertEquals(1,f.journal.statistics().activeSessions)
        val out=ByteArrayOutputStream()
        f.journal.exportCompletedTo(out)
        assertFalse("MODE=link" in out.toString("UTF-8"))
        val archive=UsbParameterArchive.parse(out.toByteArray().inputStream())
        assertEquals(16,archive.faults.size)
        assertEquals(1,archive.faults.count{"4340" in it})
        assertTrue(f.journal.end(f.link,"USER_DISCONNECTED"))
    }

    @Test fun onlyTwoFreeStatusesFollowingExplicitRefusalAllowTheNextAddress(){
        val bs=AddressedFaultProfile.BS
        val only=AddressedFaultProfile.ECU_07
        val f=Fixture()
        for(p in listOf(bs,only)){
            val result=f.read(p,start+listOf("*!",idle,idle))
            assertTrue(f.kept && result.addressedCleanRefusal && MiniDriverPlan.canContinue(result))
            assertTrue(result.blocks.single().refused)
            assertFalse(result.blocks.single().listRead)
            assertFalse(p.request in f.tx)
        }
        val pre=preliminary(bs)
        val closed=f.read(bs,pre+listOf("*2","*1 2445","*!","*1",idle,idle))
        assertTrue(f.kept && MiniDriverPlan.canContinue(closed))
        val next=f.read(bs,pre+listOf("*2","*1 2445",braking,"*1",idle))
        assertTrue(f.kept && next.blocks.single().listRead)
        assertEquals(listOf("Код 4340"),next.blocks.single().codes)
        for(bad in listOf(listOf("*!",idle),listOf("*!",idle,"*1 2445"),listOf("*!",idle,"*0 900"),
                listOf("*255"),listOf("*2","*255"),emptyList())){
            val g=Fixture()
            val failed=g.read(only,start+bad)
            assertFalse(g.kept || failed.addressedCleanRefusal || MiniDriverPlan.canContinue(failed))
            assertNull(g.inbox.begin())
            assertFalse(only.request in g.tx)
        }
    }

    @Test fun missingOrBusyFinalStatusNeverCertifiesAnEmptyList(){
        val p=AddressedFaultProfile.BS
        for(list in listOf(braking,"*2 225"))for(tail in listOf(listOf("*1"),listOf("*1","*1 2446"),
            listOf("*1","*0 900"),listOf("*1","*255"),listOf("*!"),emptyList())){
            val f=Fixture()
            val r=f.read(p,preliminary(p)+listOf("*2","*1 2446",list)+tail)
            assertFalse(f.kept || MiniDriverPlan.canContinue(r))
            assertFalse(r.blocks.single().listRead)
            assertEquals(p.screenCodes(list),r.blocks.single().codes)
            assertFalse("Блок вернул пустой список" in r.message)
            val replay=BluetoothReadingReview.localResult(f.log).second
            assertFalse(replay?.listRead==true)
            if(list==braking)assertEquals(r.blocks.single().codes,replay?.codes)
            val forged=f.log.replace(" END FAILED"," END SPP_CONNECTED")
            assertFalse(BluetoothReadingReview.localResult(forged).second?.listRead==true)
            assertNull(f.inbox.begin())
        }
    }

    @Test fun delayedBytesPoisonReuseAndEventsCannotExpandTheSelection(){
        val f=Fixture()
        val p=AddressedFaultProfile.BS
        f.read(p,preliminary(p)+listOf("*2","*1 2445",braking,"*1",idle),lateByte=true)
        assertFalse(f.kept)
        assertNull(f.inbox.begin())
        val v=requireNotNull(plan.truck)
        val op=steps.first{it.profile==p}.operation()
        val events=v.journalEvents(p)
        assertFalse(plan.matchesHeld(op,v.journalEvents(AddressedFaultProfile.MR),v.label))
        assertFalse(plan.matchesHeld(op,events,v.label+"x"))
        assertFalse(plan.matchesHeld(op.copy(precheck=false),events,v.label))
        assertFalse(plan.matchesHeld(op.copy(verifyRefusalIdle=false),events,v.label))
        assertFalse(Mp3Operation.Faults(AddressedFaultProfile.ECU_1A,true,true).canReuseLink)
        val mr=plan.onlyBlock(plan.blocks().single{(it.step as MiniDriverStep.Address).profile==AddressedFaultProfile.MR})!!
        assertFalse(mr.matchesHeld(op,events,v.label))
        assertFalse(MiniDriverPlan.trailer(false).acceptsHeld(false))
    }
}
