package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSavedReadingTest {
    private val brakes=AddressedFaultProfile.BS
    private val gm=AddressedFaultProfile.GM
    private val brakeList="*6 225 43 40 66 0"

    private fun hex(text:String)=text.toByteArray(Charsets.US_ASCII)
        .joinToString(" "){it.toInt().toString(16).padStart(2,'0')}

    // A single, synthetic, on-device journal. No connection or driver calls.
    private fun log(profile:AddressedFaultProfile=brakes,answer:String=brakeList,
                    terminal:String="SPP_CONNECTED",closed:Boolean=true):String=buildString {
        appendLine("START UTC_EPOCH_MS=123 MODE=mp3snapshot")
        var ms=0
        fun event(value:String){appendLine("${ms++} EVENT $value")}
        fun exchange(command:String,reply:String){
            appendLine("${ms++} TX_ATTEMPT "+hex(command+"\r"))
            event("TX_OK")
            appendLine("${ms++} RX "+hex(reply))
            appendLine("${ms++} RX 0d")
        }
        event("SPP_CONNECTED")
        event("MP3_FAULTS_"+profile.name)
        if(!profile.canReadList){
            event("MP3_PRECHECK")
            event("MP3_CHECK_ONLY")
        }
        exchange("*20A","*CDP+")
        exchange("*201","*3201")
        exchange("*203","*0 2400")
        if(profile.canReadList){
            exchange(profile.opening,"*2")
            exchange("*203","*1 2400")
            exchange(profile.request,answer)
            if(closed)exchange(profile.closing,"*1")
        }else{
            val precheck=AddressedPrecheck.forProfile(profile)
            exchange(precheck.opening,"*2")
            repeat(precheck.copies){exchange(precheck.query,answer)}
            exchange(precheck.closing,"*1")
            exchange("*203","*0 2400")
            ms+=1000
            exchange("*203","*0 2400")
        }
        appendLine("$ms END $terminal")
    }

    private fun saved(text:String):MiniScanBlock? {
        val (report,block)=BluetoothReadingReview.localResult(text)
        assertEquals(BluetoothReadingReview.rows(text),report)
        val shown=miniSavedReading(text).saved?.blocks.orEmpty()
        if(block?.linkOnly==true)assertTrue(shown.isEmpty() || shown==listOf(block))
        else assertEquals(listOfNotNull(block),shown)
        return block
    }

    @Test fun archiveUsesItsOwnRepliesAndRetainsGenuineWarnings(){
        fun silence(id:String)=MiniScanBlock(id,"ЭБУ "+id.removePrefix("S6_"),emptyList(),false,
            readNote=CdpReadObservation.NO_DATA.label)
        val engine=MiniScanBlock("S6_00","Двигатель",listOf("Код 4106"),true)
        val optional=silence("S6_F3")
        val archived=MiniSavedReading("Scania",listOf(engine,optional),false)
        assertEquals("Результаты опроса",archived.summary)
        assertEquals("S6_00",miniSavedHits(archived.items,"4106").single().item.id)
        assertTrue(archived.items.single{it.id=="S6_F3"}.noAnswer)
        assertEquals("Сеанс записан не полностью",archived.copy(partial=true).summary)
        val incomplete=archived.copy(blocks=listOf(engine,optional.copy(responded=true,readNote=null)))
        assertEquals("Частичное чтение",incomplete.summary)
        val core=archived.copy(blocks=listOf(engine,silence("S6_0B")))
        assertTrue(miniReadAttention(core.items).warning)
    }

    @Test fun archivedListRetainsItsAddressAndLegacyReport(){
        val text=log()
        val block=requireNotNull(saved(text))
        assertEquals(brakes.name,block.id)
        assertEquals(brakes.screenName,block.title)
        assertTrue(block.listRead)
        assertEquals(listOf("Код 4340"),block.codes)
        assertTrue(BluetoothReadingReview.rows(text).any{brakes.label in it && "4340" in it})
        val fr=requireNotNull(saved(log(AddressedFaultProfile.FR,"*12 225 5 8 66 0 255 40 41 1 1 255")))
        assertEquals("FR",fr.id)
        assertEquals("Код 0508",fr.codes.first())
        assertFalse("Код 4340" in fr.codes)
    }

    @Test fun interruptedNonemptyListIsPartialOnlyWithKnownFailedTerminal(){
        for(terminal in listOf("FAILED","CANCELLED")){
            val block=requireNotNull(saved(log(terminal=terminal,closed=false)))
            assertEquals(listOf("Код 4340"),block.codes)
            assertTrue(block.responded)
            assertFalse(block.complete)
            assertFalse(block.listRead)
        }
        assertNull(saved(log(closed=false)))
        assertNull(saved(log(terminal="DONE")))
    }

    @Test fun onlyConfirmedProfileAndCloseMayShowAnEmptyList(){
        val block=requireNotNull(saved(log(gm,"*88 0")))
        assertEquals(gm.name,block.id)
        assertTrue(block.codes.isEmpty())
        assertTrue(block.listRead)
        assertNull(saved(log(gm,"*88 0","FAILED",closed=false)))
        for(invalid in listOf("*88 0","*6 225 43 40","*6 225 43 40 66 999","*255","*!")){
            val rejected=saved(log(answer=invalid))
            assertTrue(rejected==null || (!rejected.listRead && rejected.codes.isEmpty()))
        }
    }

    @Test fun connectionCheckDoesNotBecomeAZeroFaultList(){
        val probe="*98 241 134 0 4 70 22 100 3 20 80 18 15 1 2 1 20 1 23"
        val link=requireNotNull(saved(log(AddressedFaultProfile.FM,probe)))
        assertEquals("FM",link.id)
        assertTrue(link.responded && link.linkOnly)
        assertTrue(link.codes.isEmpty())
        assertFalse(link.listRead)
        assertNull(saved(log(AddressedFaultProfile.FM,brakeList)))
    }

    @Test fun differentProfilesMissingConfirmationAndSplicedSessionsAreRejected(){
        val text=log()
        val request=hex(brakes.request+"\r")
        assertTrue(request in text)
        for(damaged in listOf(
            text.replace(request,hex(gm.request+"\r")),
            text.replace("EVENT MP3_FAULTS_BS","EVENT MP3_FAULTS_GM"),
            text.replaceFirst("EVENT TX_OK","EVENT TX_FAILED"),
            text.dropLast(1),
            text+log(gm,"*88 0"),
            text+"--- SESSION 00000000-0000-0000-0000-000000000002.log ---\n"+log(gm,"*88 0")
        ))assertNull(saved(damaged))
    }
}
