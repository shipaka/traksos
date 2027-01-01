package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class AddressedArchiveIntegrationTest {
    @Rule @JvmField val folder=TemporaryFolder()
    private val samples=mapOf(
        AddressedFaultProfile.EAPU to ("*88 1 3 13 229" to "030D"),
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
    // USB-C prefix and first five part bytes. Synthetic tail omits other ID fields.
    private fun part(head:String)=listOf("*2","*98 241 134 "+head+" 0".repeat(11),"*1","*0 2540","*0 2543")
    private val preliminary=mapOf(
        AddressedFaultProfile.ECU_07 to listOf("*2","*97 3 6 28 13 255 255","*1","*0 2540","*0 2543"),
        AddressedFaultProfile.ECU_A1 to listOf("*2","*97 3 7 255 255 255 255","*1","*0 2540","*0 2543"),
        AddressedFaultProfile.ECU_97 to part("148 52 70 5 35"),
        AddressedFaultProfile.ECU_98 to part("0 20 70 18 88"),
        AddressedFaultProfile.ECU_9D to part("0 4 70 148 41"),
        AddressedFaultProfile.ECU_13 to part("0 4 70 53 25"),
        AddressedFaultProfile.ECU_20 to part("0 4 70 50 50"),
        AddressedFaultProfile.ECU_91 to part("0 20 70 39 23"),
        AddressedFaultProfile.ECU_3D to part("0 4 70 39 97"),
        AddressedFaultProfile.SUSPENSION to listOf("*2","*98 241 134 0 20 70 39 23 1 20 80 6 8 1 5 0 20 1 2","*1","*0 2549","*0 2546"),
        AddressedFaultProfile.FM to listOf("*2","*98 241 134 0 4 70 39 97 2 20 34 6 8 1 4 0 20 1 7","*1","*0 2540","*0 2542"),
        // Reconstructed probe-only path, including synthetic idle checks after close.
        AddressedFaultProfile.EAPU to listOf("*2","*98 241 134 0 4 70 22 100 3 20 80 18 15 1 2 1 20 1 23","*1","*0 2540","*0 2539"),
        AddressedFaultProfile.GM to listOf("*2","*98 241 134 0 20 70 18 88 0 20 23 18 8 4 1 0 20 1 20","*1","*0 2469","*0 2471"),
        AddressedFaultProfile.MR to listOf("*2","*97 3 57 50 13 245 1","*97 3 57 50 13 245 1","*1","*0 2446","*0 2446"),
        AddressedFaultProfile.BS to listOf("*2","*97 3 10 3 14 255 255","*1","*0 2446","*0 2445"),
        AddressedFaultProfile.INS to listOf("*2","*98 241 134 0 84 70 54 33 9 18 49 17 8 1 6 0 20 1 20","*1","*0 2542","*0 2544"),
        AddressedFaultProfile.GS to listOf("*2","*97 3 19 49 13 6 70","*1","*0 2549","*0 2550"),
        AddressedFaultProfile.FR to listOf("*2","*97 3 59 49 13 1 144","*1","*0 2540","*0 2543")
    )
    private fun capture(profile:AddressedFaultProfile,reply:String,close:String="*1",overrideReplies:Map<Int,String> = emptyMap(),checked:Boolean=false,only:Boolean=false,batch:Boolean=false,gmReplies:List<String> = emptyList(),fieldReplies:List<String> = emptyList()):String {
        val dir=folder.newFolder()
        val journal=AutocomLocalJournal(dir)
        var time=0L
        val session=journal.begin("mp3snapshot",123L){time}
        session.event("SPP_CONNECTED")
        session.event("MP3_FAULTS_"+profile.name)
        if(checked)session.event("MP3_PRECHECK")
        if(only)session.event("MP3_CHECK_ONLY")
        val transmitted=mutableListOf<String>()
        val responses=listOf("*CDP+","*3201","*0 2445")+
            (if(checked)preliminary.getValue(profile) else emptyList())+listOf("*2","*1 2446",reply)+gmReplies+fieldReplies+listOf(close,"*0 2445","*0 2446")
        val port=object:AutocomMetadataPort {
            var next=0
            var pending=""
            override fun connected()=true
            override fun available()=pending.length
            override fun send(bytes:ByteArray){
                transmitted.add(String(bytes,Charsets.US_ASCII).removeSuffix("\r"))
                session.bytes("TX_ATTEMPT",bytes)
                session.event("TX_OK")
                pending=(overrideReplies[next] ?: responses[next])+"\r"
                next++
            }
            override fun receive(maxBytes:Int):ByteArray {
                time++
                val bytes=pending.take(minOf(3,maxBytes)).toByteArray()
                pending=pending.drop(bytes.size)
                session.bytes("RX",bytes)
                return bytes
            }
        }
        val (ok,detail)=AddressedFaultRead.read(profile,port,{time},{time+=it},{true},{},checked,only,verifyRefusalIdle=batch,gmExtended=gmReplies.isNotEmpty())
        check(journal.end(session,if(ok)"SPP_CONNECTED" else "FAILED",detail))
        if(only){
            check(profile.request !in transmitted)
            if(overrideReplies.isEmpty()){
                check(ok && transmitted==listOf("*20A","*201","*203")+AddressedPrecheck.forProfile(profile).commands)
                check("не запрашивался" in detail)
                val review=BluetoothReadingReview.rows(dir.listFiles()!!.single().readText()).single()
                check("Блок ответил" in review && "не запрашивался" in review)
            }else check(!ok)
        }else if(gmReplies.isEmpty() && overrideReplies.isEmpty() && close=="*1" && reply==samples[profile]?.first) {
            check(ok)
            check(BluetoothReadingReview.rows(dir.listFiles()!!.single().readText()).any{samples.getValue(profile).second in it})
        }
        return ByteArrayOutputStream().also{AutocomLocalJournal(dir).exportTo(it)}.toString("UTF-8")
    }

    private fun read(log:String)=UsbParameterArchive.parse(log.byteInputStream())
    private fun local(text:String)=BluetoothReadingReview.rows(text.substringAfter(".log ---\n")).joinToString("\n")

    @Test fun expandedListsRoundTripAfterVerifiedProbe(){
        for(p in listOf(AddressedFaultProfile.ECU_07,AddressedFaultProfile.ECU_98)){
            val log=capture(p,"",checked=true,only=true)
            check(log.lines().count{" TX_ATTEMPT " in it}==8)
            check("не запрашивался" in read(log).faults.single())
        }
        val samples=mapOf(
            AddressedFaultProfile.ECU_97 to "*88 1 35 23 99",
            AddressedFaultProfile.ECU_9D to "*88 1 2 0 35",
            AddressedFaultProfile.ECU_A1 to "*18 225 0 4 3 255 18 96 3 255 33 0 3 255 32 4 3 255",
            AddressedFaultProfile.ECU_13 to "*88 0",
            AddressedFaultProfile.ECU_20 to "*88 1 43 20 99",
            AddressedFaultProfile.ECU_91 to "*88 8 104 30 101 105 30 101 107 30 101 41 200 35 42 200 35 108 30 229 101 30 37 102 34 37",
            AddressedFaultProfile.ECU_3D to "*88 4 108 30 229 100 30 37 104 30 37 113 30 37",
        )
        // Independent USB fixtures. The 91 list contains eight codes, capped at five details.
        val extra=mapOf(
            AddressedFaultProfile.ECU_97 to listOf("*87 1 35 23 99 0 15 6 67 13 0"),
            AddressedFaultProfile.ECU_9D to listOf("*87 1 2 0 35 255 1 5 112 1 38 6"),
            AddressedFaultProfile.ECU_20 to listOf("*87 1 43 20 99 126 15 12 82 11 41"),
            AddressedFaultProfile.ECU_91 to listOf("*87 1 104 30 101 0 2 8 72 11 8",
                "*87 1 105 30 101 0 15 12 80 17 25","*87 1 107 30 101 0 1 12 104 12 28",
                "*87 1 41 200 35 251 4 12 52 2 27","*87 1 42 200 35 166 3 12 76 11 10"),
            AddressedFaultProfile.ECU_3D to listOf("*87 1 108 30 229 0 143 12 108 0 10",
                "*87 1 100 30 37 200 1 12 72 11 18","*87 1 104 30 37 127 3 12 80 10 48",
                "*87 1 113 30 37 127 3 12 80 10 48")
        )
        for((profile,reply) in samples){
            val responses=extra[profile].orEmpty()
            val log=capture(profile,reply,checked=true,batch=true,fieldReplies=responses)
            val lines=log.lines()
            val tx=lines.indices.filter{" TX_ATTEMPT " in lines[it]}
            check(tx.size==12+responses.size)
            if(responses.isNotEmpty()){
                val legacy=(lines.take(tx[11])+lines.drop(tx.last())).joinToString("\n")
                for(view in listOf(local(legacy),read(legacy).faults.single())){
                    check("Закрытие подтверждено" in view && "запись HEX" !in view)
                }
                for(view in listOf(local(log),read(log).faults.single())){
                    check(view.lines().count{" · запись HEX " in it}==responses.size)
                }
            }
            val block=checkNotNull(BluetoothReadingReview.localResult(log.substringAfter(".log ---\n")).second){profile.name}
            check(block.id==profile.name && block.complete && block.codes==profile.screenCodes(reply))
            check(!block.ecuIdentity.isNullOrBlank())
            if(profile==AddressedFaultProfile.ECU_91)check("0014462717" in block.ecuIdentity.orEmpty())
            check("Закрытие подтверждено" in read(log).faults.single())
        }
    }

    @Test fun decemberGmDetailsAndLegacyClose(){
        val gm=AddressedFaultProfile.GM
        val list="*88 3 64 68 101 65 68 229 151 20 37"
        val log=capture(gm,list,batch=true,gmReplies=listOf("*87 1 64 68 101 0 1 12 72 8 43",
            "*87 1 65 68 229 0 129 12 72 15 16","*87 1 151 20 37 1 3 12 112 12 18"))
        val lines=log.lines()
        val tx=lines.indices.filter{" TX_ATTEMPT " in lines[it]}
        check(tx.size==10)
        val old=(lines.take(tx[8])+lines.drop(tx[9])).joinToString("\n")
        for(s in listOf(log,old))for(view in listOf(local(s),read(s).faults.single())){
            check("4044, 4144, 9714" in view && "Закрытие подтверждено" in view)
            check(("97 14 25 01 03 0C 70 0C 12" in view)==(s==log))
        }
    }

    @Test fun batchGmDetailsAreValidatedInBothReaders(){
        val gm=AddressedFaultProfile.GM
        val list="*88 3 112 68 99 113 68 99 21 64 37"
        val first="*87 1 112 68 99 0 1 1 120 14 55"
        val second="*87 1 113 68 99 0 1 1 120 14 55"
        val third="*87 1 21 64 37 5 15 12 72 13 3"
        for(pre in listOf(false,true)){
            val log=capture(gm,list,checked=pre,batch=true,gmReplies=listOf(first,second,third))
            for(view in listOf(local(log),read(log).faults.single())){
                check("GM · запись HEX 70 44 63 00 01 01 78 0E 37" in view)
                check("15 40 25 05 0F 0C 48 0D 03" in view && "Закрытие подтверждено" in view)
            }
            val stop=capture(gm,list,checked=pre,batch=true,gmReplies=listOf(first,"*!"))
            check("подробности недоступны для 7144" in local(stop))
            val mismatch=capture(gm,list,checked=pre,batch=true,gmReplies=listOf(second))
            for(terminal in listOf("FAILED","CANCELLED")){
                val failed=mismatch.replace("END FAILED","END "+terminal)
                for(view in listOf(local(failed),read(failed).faults.single())){
                    check("Ответ GM не соответствует коду 7044" in view && "запись отброшена" in view){view}
                    check("7044, 7144, 1540" in view && "Частичный результат" in view){view}
                    check("Закрытие не подтверждено" in view && "пустой список" !in view){view}
                    check("GM · запись HEX" !in view && "Закрытие подтверждено" !in view){view}
                }
            }
            val laterMismatch=capture(gm,list,checked=pre,batch=true,gmReplies=listOf(first,third))
            for(view in listOf(local(laterMismatch),read(laterMismatch).faults.single())){
                check("7044, 7144, 1540" in view && "Частичный результат" in view){view}
                check("GM · запись HEX 70 44 63 00 01 01 78 0E 37" in view){view}
                check("Ответ GM не соответствует коду 7144" in view && "15 40 25 05 0F 0C 48 0D 03" !in view){view}
            }
            // Tampering with the recorded request, stage deadline or terminal
            // must not unlock an otherwise untrusted partial list.
            fun hex(cmd:String)=(cmd+"\r").toByteArray().joinToString(" "){it.toInt().toString(16).uppercase().padStart(2,'0')}
            val listStep=mismatch.lines().count{it.contains(" TX_ATTEMPT ")}-2
            val end=mismatch.lines().single{it.contains(" END ")}
            val time=end.substringBefore(' ')
            val extra=mismatch.replace(end,time+" TX_ATTEMPT "+hex(gm.closing)+"\n"+time+" EVENT TX_OK\n"+time+" RX 2A 31 0D\n"+end)
            val bad=mismatch.replace(hex("*608_83_BA_F2_17_70_44"),hex("*608_83_BA_F2_17_71_44"))
            val foreign=capture(gm,list,checked=pre,batch=true,gmReplies=listOf("*87 1 11 22 99 0 1 1 120 14 55"))
            for(log in listOf(bad,extra,foreign,delayLastChunk(mismatch,listStep,3500L),
                mismatch.replace("END FAILED","END SPP_CONNECTED"),mismatch.replace("END FAILED","END UNKNOWN"))){
                for(view in listOf(local(log),read(log).faults.joinToString("\n"))){
                    check("7044, 7144, 1540" !in view && "Частичный результат" !in view){view}
                    check("Закрытие подтверждено" !in view && "пустой список" !in view){view}
                }
            }
        }
    }

    @Test fun checkedIdleAfterRefusalOrUnrecognisedListIsNotAnExtraCommand(){
        val mr=AddressedFaultProfile.MR
        for(checked in listOf(false,true)){
            for(raw in listOf("*!","*10 225 12 34 64 0 12 34 66 0")){
                val log=capture(mr,raw,checked=checked,batch=true)
                for(view in listOf(local(log),read(log).faults.single())){
                    check("адаптер свободен" in view && "Блок пропущен" in view){view}
                    check("пустой список" !in view && "Нарушена последовательность" !in view)
                }
                val wrong=log.replace("END FAILED","END SPP_CONNECTED")
                check("Нарушена последовательность" in read(wrong).faults.single())
            }
        }
        val mismatch=capture(mr,"*!",checked=true,batch=true,overrideReplies=mapOf(5 to "*97 3 57 50 13 245 2"))
        check(read(mismatch).faults.single().contains("Ответы блока различаются. Сеанс закрыт, адаптер свободен"))
    }

    @Test fun closureFailuresAndCancelledReadsAgreeInBothViews(){
        for(checked in listOf(false,true)){
            for((profile,sample) in samples){
                val full=capture(profile,sample.first,checked=checked)
                val failed=capture(profile,sample.first,"*!",checked=checked)
                val cancelled=full.replace("END SPP_CONNECTED","END CANCELLED")
                check(cancelled!=full)
                for(log in listOf(failed,cancelled)){
                    for(view in listOf(local(log),read(log).faults.single())){
                        check("Закрытие подтверждено" !in view && "пустой список" !in view){view}
                        if(sample.second=="пустой список")check("Отсутствие ошибок не подтверждено" in view)
                        else check("Частичный результат" in view && sample.second in view){view}
                    }
                }
            }
        }
    }

    /** Reuse actual writer/reader replay, keeping the complete response but
     * reproducing an interruption before the final close could be sent. */
    private fun noClosingTx(full:String,profile:AddressedFaultProfile,terminal:String):String{
        val hex=(profile.closing+"\r").toByteArray(Charsets.US_ASCII)
            .joinToString(" "){(it.toInt() and 255).toString(16).uppercase().padStart(2,'0')}
        val closing=full.lines().last{it.endsWith("TX_ATTEMPT "+hex)}
        return full.substringBeforeLast(closing)+closing.substringBefore(' ')+" END "+terminal+"\n"
    }

    @Test fun completedListBeforeUnsentCloseRetainsOnlyPartialNonemptyCodesInBothReaders(){
        for(checked in listOf(false,true))for((profile,sample) in samples.toList()+additional.toList()){
            val full=capture(profile,sample.first,checked=checked)
            for(terminal in listOf("FAILED","CANCELLED")){
                val interrupted=noClosingTx(full,profile,terminal)
                for(view in listOf(local(interrupted),read(interrupted).faults.single())){
                    check("Закрытие подтверждено" !in view && "пустой список" !in view){view}
                    if(sample.second=="пустой список"){
                        check("Список ошибок не подтверждён" in view && "Частичный результат" !in view){view}
                    }else{
                        check("Частичный результат" in view && sample.second in view){view}
                        check("Закрытие не подтверждено" in view && "нет записи об отправке закрытия" in view){view}
                    }
                }
            }
        }
    }

    @Test fun partialListWithoutCloseRequiresCorrectTerminalProfileAndConfirmedTimelyResponse(){
        val p=AddressedFaultProfile.BS
        val valid=noClosingTx(capture(p,samples.getValue(p).first),p,"FAILED")
        val rows=valid.lines().toMutableList()
        val lastTx=rows.indexOfLast{it.contains(" TX_ATTEMPT ")}
        val lastTxOk=rows.indexOfLast{it.endsWith(" EVENT TX_OK")}
        val lastRx=rows.indexOfLast{it.contains(" RX ")}
        val terminal=rows.indexOfLast{it.contains(" END ")}
        val txTime=rows[lastTx].substringBefore(' ').toLong()
        val late=rows.toMutableList().apply{
            this[lastRx]=(txTime+3500).toString()+" "+this[lastRx].substringAfter(' ')
            this[terminal]=(txTime+3501).toString()+" END FAILED"
        }.joinToString("\n")
        val extra=rows.toMutableList().apply{
            add(terminal,rows[terminal].substringBefore(' ')+" RX 2A 21 0D")
        }.joinToString("\n")
        val notSent=rows.toMutableList().apply{removeAt(lastTxOk)}.joinToString("\n")
        val bad=listOf(
            valid.replace("END FAILED","END SPP_CONNECTED"),
            valid.replace("END FAILED","END UNKNOWN"),
            valid.replace("END FAILED","END USER_DISCONNECTED"),
            valid.replace("MP3_FAULTS_BS","MP3_FAULTS_MR"),
            notSent,late,extra,
            valid.substringBeforeLast(" END ")
        )
        for(log in bad){
            for(view in listOf(local(log),read(log).faults.joinToString("\n"))){
                check("4340" !in view && "пустой список" !in view && "Частичный результат" !in view){view}
            }
        }
        check("4340" in read(valid).faults.single())
    }

    @Test fun incompleteOrMismatchedDirectHistoryCannotConfirmEmpty(){
        val full=capture(AddressedFaultProfile.INS,"*88 0")
        check("пустой список" in local(full))
        val firstTx=full.lines().first{it.contains(" TX_ATTEMPT ")}
        for(bad in listOf(full.replace(firstTx,""),full.substringBeforeLast(" END "),
            full.replace("MP3_FAULTS_INS","MP3_FAULTS_GM"),full.replace("EVENT TX_OK","EVENT TX_FAILED"))){
            check("пустой список" !in local(bad))
            check(read(bad).faults.none{"пустой список" in it})
        }
    }

    @Test fun probeOnlyRequiresBothJournalMarkers(){
        for(p in listOf(AddressedFaultProfile.SUSPENSION,AddressedFaultProfile.FM)){
            val log=capture(p,"",checked=true,only=true)
            check("Блок ответил" in read(log).faults.single())
            check(read(log.replace("MP3_CHECK_ONLY","UNKNOWN")).faults.isEmpty())
            check(read(log.replace("MP3_PRECHECK","UNKNOWN")).faults.isEmpty())
        }
    }

    @Test fun onlyProbeStopsBeforeSecondOpeningAcrossProfiles(){
        for((profile,sample) in samples){
            val log=capture(profile,sample.first,checked=true,only=true)
            val row=read(log).faults.single()
            check("Блок ответил" in row && "не запрашивался" in row && "пустой список" !in row)
            check("Предварительное открытие · до последнего RX" in row)
            check(("Опрос блока 2" in row)==(profile==AddressedFaultProfile.MR))
            val failed=read(log.replace("END SPP_CONNECTED","END CANCELLED")).faults.single()
            check("Блок ответил" !in failed && "не завершена" in failed)
            check(read(log.replace("MP3_PRECHECK","UNKNOWN")).faults.isEmpty())
            val noMode=read(log.replace("MP3_CHECK_ONLY","UNKNOWN")).faults.single()
            check("Блок ответил" !in noMode)
        }
    }

    @Test fun probeFailuresDoNotBecomeSuccessfulEmptyLists(){
        val p=AddressedFaultProfile.INS
        for(replies in listOf(mapOf(3 to "*!"),mapOf(4 to "*!",5 to "*1"),mapOf(5 to "*!"),
            mapOf(6 to "*1 2446"),mapOf(7 to "*1 2446"))){
            val row=read(capture(p,"*88 0",overrideReplies=replies,checked=true,only=true)).faults.single()
            check("не завершена" in row && "пустой список" !in row && "Блок ответил" !in row)
            if(4 in replies)check("Закрытие подтверждено" in row)
        }
        val full=capture(p,"*88 0",checked=true)
        val marked=full.replace("EVENT MP3_PRECHECK","EVENT MP3_PRECHECK\n0 EVENT MP3_CHECK_ONLY")
        val rejected=read(marked).faults.single()
        check("Лишняя команда" in rejected && "пустой список" !in rejected)
    }

    @Test fun checkedSessionsSurviveLocalReviewAndReimport(){
        for((profile,sample) in samples){
            val log=capture(profile,sample.first,checked=true)
            val row=read(log).faults.single()
            check("Предварительный опрос завершён" in row && sample.second in row && "Закрытие подтверждено" in row){row}
            check(read(log.replace("MP3_PRECHECK","UNRELATED")).faults.isEmpty())
            val refused=capture(profile,sample.first,overrideReplies=mapOf(4 to "*!",5 to "*1"),checked=true)
            val failure=read(refused).faults.single()
            check("Опрос блока 1" in failure && "Отказ адаптера" in failure && "пустой список" !in failure){failure}
        }
    }

    @Test fun failedSecondStatusCannotPromoteAStoredEmptyList(){
        val p=AddressedFaultProfile.INS
        val log=capture(p,"*88 0",overrideReplies=mapOf(7 to "*1 2446"),checked=true)
        val row=read(log).faults.single()
        check("Второй статус" in row && "Адаптер занят" in row && "пустой список" !in row){row}
    }

    @Test fun sevenBlocksSurviveDriverJournalAndImport(){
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

    @Test fun failuresBeforeTheListKeepTheirStageForEveryBlock(){
        for((profile,sample) in samples){
            val refusal=capture(profile,sample.first,overrideReplies=mapOf(3 to "*!"))
            val row=read(refusal).faults.single()
            check(profile.label in row && "Открытие блока" in row && "Отказ адаптера *!" in row){row}
            check("до последнего RX 1 мс" in row && "пустой список" !in row && "0 кодов" !in row)
        }
    }

    @Test fun adapterAndStatusFailuresAreNotAnEcuResult(){
        val p=AddressedFaultProfile.INS
        for((i,reply,expected)in listOf(Triple(0,"*OTHER","Модель адаптера"),Triple(1,"*3200","Версия прошивки"),
            Triple(2,"*1 2445","Адаптер занят"),Triple(4,"*0 2445","Адаптер свободен"),
            Triple(5,"*255","Итоговый ответ не подтверждён"))){
            val row=read(capture(p,"*88 0",overrideReplies=mapOf(i to reply))).faults.single()
            check(expected in row && "пустой список" !in row){row}
        }
    }

    @Test fun selectedBlockMustMatchTheWholeSession(){
        val text=capture(AddressedFaultProfile.INS,"*88 0")
        val marker=text.lines().single{it.endsWith("MP3_FAULTS_INS")}
        for(other in listOf(text.replace(marker,""),text.replace(marker,marker+"\n"+marker),
            text.replace("MODE=mp3snapshot","MODE=identity"),text.replace("MP3_FAULTS_INS","MP3_FAULTS_UNKNOWN"))){
            check(read(other).faults.isEmpty())
        }
        val mismatch=read(text.replace("MP3_FAULTS_INS","MP3_FAULTS_GM")).faults.single()
        check("не соответствует" in mismatch && "пустой список" !in mismatch)
    }

    @Test fun earlyRefusalAndSuccessStaySeparateEvenWithRepeatedExports(){
        val a=capture(AddressedFaultProfile.MR,"*!",overrideReplies=mapOf(3 to "*!"))
        val b=capture(AddressedFaultProfile.INS,"*88 0")
        val rows=read(a+"\n"+a+"\n"+b).faults
        check(rows.size==2 && "Открытие блока" in rows.first() && "пустой список" in rows.last())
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

    // Shift the last RX fragment and all following records together. This keeps
    // the timeline monotonic so that only the exchange deadline is exercised.
    private fun delayLastChunk(log:String,step:Int,elapsed:Long):String {
        val lines=log.split('\n')
        val tx=lines.indices.filter{" TX_ATTEMPT " in lines[it]}[step]
        val end=(tx+1 until lines.size).first{" TX_ATTEMPT " in lines[it] || " END " in lines[it]}
        val rx=(tx+1 until end).last{" RX " in lines[it]}
        val delta=elapsed+lines[tx].substringBefore(' ').toLong()-lines[rx].substringBefore(' ').toLong()
        check(delta>=0)
        return lines.mapIndexed { i,line->
            if(i<rx || line.isBlank())line
            else (line.substringBefore(' ').toLong()+delta).toString()+" "+line.substringAfter(' ')
        }.joinToString("\n")
    }

    @Test fun delayedFramesCannotConfirmAnEmptyList(){
        val log=capture(AddressedFaultProfile.INS,"*88 0",checked=true)
        val limits=listOf(2200L,2200L,2200L,5000L,3500L,3500L,2200L,2200L,5000L,2200L,3500L,3500L)
        for((i,limit) in limits.withIndex()){
            val ok=delayLastChunk(log,i,limit-1)
            check("пустой список" in local(ok))
            check("пустой список" in read(ok).faults.single())
            val late=delayLastChunk(log,i,limit)
            for(view in listOf(local(late),read(late).faults.single())){
                check("пустой список" !in view && "Истекло время ожидания ответа" in view){"$i $view"}
            }
        }
    }

    @Test fun lateClosingKeepsOnlyPartialCodesAndLateRepeatStopsTheProbe(){
        val p=AddressedFaultProfile.MR
        val log=capture(p,samples.getValue(p).first,checked=true)
        val close=delayLastChunk(log,12,3501L)
        for(view in listOf(local(close),read(close).faults.single())){
            check("Частичный результат" in view && "6327" in view && "Истекло время" in view){view}
        }
        val repeat=delayLastChunk(log,5,3500L)
        for(view in listOf(local(repeat),read(repeat).faults.single())){
            check("Опрос блока 2" in view && "6327" !in view && "Истекло время" in view){view}
        }
    }

    @Test fun eventsCannotBridgeLinksOrFailedAttempts(){
        val good=capture(AddressedFaultProfile.INS,"*88 0")
        val next=capture(AddressedFaultProfile.BS,samples.getValue(AddressedFaultProfile.BS).first)
        val lines=good.split('\n')
        val listTx=lines.indices.filter{" TX_ATTEMPT " in lines[it]}[5]
        for(event in listOf("SPP_DISCONNECTED","TX_FAILED")){
            for(idx in listOf(listTx+1,listTx+2,listTx+3)){
                val bad=lines.toMutableList().apply {
                    add(idx,get(idx).substringBefore(' ')+" EVENT "+event)
                }.joinToString("\n")
                check("пустой список" !in local(bad))
                check(read(bad).faults.isEmpty())
                val row=read(bad+next).faults.single()
                check("4340" in row && "пустой список" !in row)
            }
        }
    }

    @Test fun variableCountSurvivesFragmentedJournalAndExport(){
        val reply="*88 32"+(1..32).joinToString(""){" 16 $it 255"}
        check(reply.length>256)
        for(checked in listOf(true,false)){
            val log=capture(AddressedFaultProfile.GM,reply,checked=checked)
            for(view in listOf(local(log),read(log).faults.single())){
                check("1001, 1002" in view && "101F, 1020" in view){view}
            }
        }
    }
}
