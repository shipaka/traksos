package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class AddressedArchiveIntegrationTest {
    @Rule @JvmField val folder=TemporaryFolder()
    private val samples=mapOf(
        AddressedFaultProfile.MR to ("*22 225 67 21 64 0 63 27 64 0 84 15 64 0 28 4 66 0 39 9 66 0" to "6721, 6327, 8415, 2804, 3909"),
        AddressedFaultProfile.BS to ("*6 225 43 40 66 0" to "4340"),
        AddressedFaultProfile.GS to ("*2 225" to "пустой список"),
        AddressedFaultProfile.FR to ("*12 225 5 8 66 0 255 40 41 1 1 255" to "0508, 4041"),
        AddressedFaultProfile.GM to ("*88 3 112 68 99 113 68 99 21 64 37" to "7044, 7144, 1540"),
        AddressedFaultProfile.INS to ("*88 0" to "пустой список")
    )
    // Remaining original list replies, including a leading zero and the second BS result.
    private val additional=mapOf(
        AddressedFaultProfile.GM to ("*88 5 64 68 101 65 68 229 16 35 38 178 35 37 160 97 37" to "4044, 4144, 1023, B223, A061"),
        AddressedFaultProfile.MR to ("*34 225 63 27 64 0 2 4 64 0 84 15 64 0 39 6 66 0 28 4 66 0 60 29 64 0 10 15 0 4 25 9 1 105" to "6327, 0204, 8415, 3906, 2804, 6029, 1015, 2509"),
        AddressedFaultProfile.BS to ("*2 225" to "пустой список")
    )
    private fun capture(profile:AddressedFaultProfile,reply:String,close:String="*1"):String {
        val dir=folder.newFolder()
        val journal=AutocomLocalJournal(dir)
        var time=0L
        val session=journal.begin("mp3snapshot",123L){time}
        session.event("SPP_CONNECTED")
        session.event("MP3_FAULTS_"+profile.name)
        val responses=listOf("*CDP+","*3201","*0 2445","*2","*1 2446",reply,close)
        val port=object:AutocomMetadataPort {
            var next=0
            var pending=""
            override fun connected()=true
            override fun available()=pending.length
            override fun send(bytes:ByteArray){
                session.bytes("TX_ATTEMPT",bytes)
                session.event("TX_OK")
                pending=responses[next++]+"\r"
            }
            override fun receive(maxBytes:Int):ByteArray {
                time++
                val bytes=pending.take(minOf(3,maxBytes)).toByteArray()
                pending=pending.drop(bytes.size)
                session.bytes("RX",bytes)
                return bytes
            }
        }
        val (ok,detail)=AddressedFaultRead.read(profile,port,{time},{time+=it},{true},{})
        check(journal.end(session,if(ok)"SPP_CONNECTED" else "FAILED",detail))
        if(close=="*1" && reply==samples.getValue(profile).first) {
            check(ok)
            check(BluetoothReadingReview.rows(dir.listFiles()!!.single().readText()).any{samples.getValue(profile).second in it})
        }
        return ByteArrayOutputStream().also{AutocomLocalJournal(dir).exportTo(it)}.toString("UTF-8")
    }

    private fun read(log:String)=UsbParameterArchive.parse(log.byteInputStream())
    @Test fun sixBlocksSurviveDriverJournalAndImport(){
        for((profile,sample)in samples.toList()+additional.toList()){
            val result=read(capture(profile,sample.first))
            check(result.answers==0)
            val row=result.faults.single()
            check("SPP №1" in row && profile.label in row && sample.second in row && "Закрытие подтверждено" in row){row}
        }
    }

    @Test fun extraBytesAndWrongOpeningCannotBecomeEmpty(){
        val p=AddressedFaultProfile.INS
        val text=capture(p,"*88 0")
        fun hex(cmd:String)=(cmd+"\r").toByteArray().joinToString(" "){it.toInt().toString(16).uppercase().padStart(2,'0')}
        val closing=text.lines().single{it.endsWith("TX_ATTEMPT "+hex(p.closing))}
        val extra=closing.substringBefore(" ")+" RX 2A 21 0D\n"
        for(bad in listOf(text.replace(closing,extra+closing),
            text.replace(hex(p.opening),hex(AddressedFaultProfile.GM.opening)),
            text.replace(hex(p.closing),hex(AddressedFaultProfile.MR.closing)),
            text.substringBefore(closing)+"99999 END FAILED\n")){
            check(read(bad).faults.none{"пустой список" in it || "0 кодов" in it})
        }
    }

    @Test fun partialCloseKeepsCodesAndRefusalDoesNotInventCodes(){
        val p=AddressedFaultProfile.BS
        val partial=read(capture(p,samples.getValue(p).first,"*!")).faults.single()
        check("4340" in partial && "Закрытие не подтверждено" in partial)
        val refusal=read(capture(p,"*!")).faults.single()
        check("Отказ адаптера" in refusal && "пустой список" !in refusal)
    }

    @Test fun usbA1UsesProfileAndDoesNotInventHex(){
        val trace=UsbSessionTrace()
        for((profile,sample) in samples.filterKeys{it.request.startsWith("*609_")}){
            trace.line("1/5",true,profile.request,1,1L)
            trace.line("1/5",false,sample.first,2,2L)
        }
        val rows=trace.faults.rows()
        check(rows.size==4 && rows.all{"A1/E1" in it})
        check(rows.any{"0508, 4041" in it})
    }

    @Test fun addressedModeIsRecognizedButNotCountedAsAnotherLinkOrMetadataCheck(){
        val text=capture(AddressedFaultProfile.INS,"*88 0")
        val row=checkNotNull(AutocomJournalStats.parse(text.substringAfter(".log ---\n").trimEnd().lineSequence()))
        check(row.mode=="mp3snapshot" && row.openedMs!=null && row.endedMs!=null)
        check(AutocomJournalStats(listOf(row),1,0L,0).attempts.isEmpty())
        val review=AutocomFieldJournalReview.review(text.byteInputStream())
        check(review.skipped==1 && review.rejected==0 && review.sessions.isEmpty())
    }

    @Test fun sameUuidCannotDoubleCountOrSilentlyChangeAnAddressedList(){
        val text=capture(AddressedFaultProfile.INS,"*88 0")
        val again=text.substring(text.indexOf("--- SESSION "))
        check("пустой список" in read(text+"\n"+again).faults.single())
        val changed=again.replace("MP3_FAULTS_INS","MP3_FAULTS_GM")
        check(changed!=again)
        check(runCatching{read(text+"\n"+changed)}.exceptionOrNull() is IllegalArgumentException)
        check(read(text.replace("MODE=mp3snapshot","MODE=mp3snapshotx")).faults.isEmpty())
    }
}
