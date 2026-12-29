package ru.traksos.minidiagnostic

import org.junit.Test

class AddressedFaultReadTest {
    @Test fun gmDetailsOnlyFromMatchingList(){
        val gm=AddressedFaultProfile.GM
        val list="*88 3 112 68 99 113 68 99 21 64 37"
        val first="*87 1 112 68 99 0 1 1 120 14 55"
        val second="*87 1 113 68 99 0 1 1 120 14 55"
        val third="*87 1 21 64 37 5 15 12 72 13 3"
        var codes=listOf<String>()
        var early=listOf<String>()
        fun execute(p:Port)=AddressedFaultRead.read(gm,p,{p.time},{p.time+=it},{true},{},
            gmExtended=true,onList={codes=it},onObservedList={check(p.tx.last()==gm.request);early=it}).first
        val p=Port(base+listOf(list,first,second,third,"*1"))
        check(execute(p))
        check(p.tx.takeLast(4)==listOf("*608_83_BA_F2_17_70_44","*608_83_BA_F2_17_71_44",
            "*608_83_BA_F2_17_15_40",gm.closing))
        check(codes.size==3 && codes[0].endsWith("70 44 63 00 01 01 78 0E 37"))
        check(early==listOf("Код 7044","Код 7144","Код 1540"))
        val bad=Port(base+listOf(list,second))
        check(!execute(bad) && bad.tx.last()=="*608_83_BA_F2_17_70_44")
        check(codes==listOf("Код 7044","Код 7144","Код 1540"))
        val refused=Port(base+listOf(list,"*!","*1"))
        check(execute(refused) && refused.tx.last()==gm.closing)
        for(raw in listOf("*88 0","*88 1 1 2 3")){
            val other=Port(base+listOf(raw,"*1"))
            check(execute(other) && other.tx.takeLast(2)==listOf(gm.request,gm.closing))
        }
    }
    private class Port(val replies:List<String>,val size:Int=1,val delays:List<Long> = emptyList()):AutocomMetadataPort {
        var time=0L
        var due=0L
        var live=true
        var pending=""
        val tx=mutableListOf<String>()
        override fun connected()=live
        override fun available()=if(time>=due)pending.length else 0
        override fun send(bytes:ByteArray){
            val q=bytes.toString(Charsets.US_ASCII)
            check(q.endsWith("\r") && pending.isEmpty())
            tx.add(q.dropLast(1))
            due=time+(delays.getOrNull(tx.lastIndex)?:0L)
            pending=replies.getOrNull(tx.lastIndex)?.plus("\r").orEmpty()
        }
        override fun receive(maxBytes:Int):ByteArray {
            val chunk=pending.take(minOf(maxBytes,size))
            pending=pending.drop(chunk.length)
            return chunk.toByteArray()
        }
        fun run(profile:AddressedFaultProfile=AddressedFaultProfile.MR,cancel:Boolean=false)=
            AddressedFaultRead.read(profile,this,{time},{time+=it;if(cancel && tx.size==4)live=false},{live},{})
    }
    @Test fun nonemptyObservedListIsDeliveredBeforeClosingWithoutChangingWire(){
        val profile=AddressedFaultProfile.BS
        val raw="*6 225 43 40 66 0"
        val port=Port(base+raw)
        var observed=listOf<String>()
        var final=listOf<String>()
        val wrapped=object:AutocomMetadataPort by port{
            override fun send(bytes:ByteArray){
                if(bytes.toString(Charsets.US_ASCII).trimEnd()==profile.closing){
                    check(observed==listOf("Код 4340"))
                    check(final.isEmpty())
                    port.send(bytes)
                    throw java.io.IOException("fixture: link lost at close")
                }
                port.send(bytes)
            }
        }
        val result=AddressedFaultRead.read(profile,wrapped,{port.time},{port.time+=it},{port.live},{},
            onList={final=it},onObservedList={observed=it})
        check(!result.first)
        check(final==observed && final==listOf("Код 4340"))
        check(port.tx==listOf("*20A","*201","*203",profile.opening,"*203",profile.request,profile.closing))
    }
    @Test fun observedListCannotTurnEmptyRefusalMalformedOrUiExceptionIntoSuccess(){
        val profile=AddressedFaultProfile.BS
        for(raw in listOf("*2 225","*!","*255","*6 224 43 40 66 0")){
            val port=Port(base+raw+"*1")
            var calls=0
            AddressedFaultRead.read(profile,port,{port.time},{port.time+=it},{port.live},{},
                onObservedList={calls++})
            check(calls==0){raw}
        }
        val port=Port(base+"*6 225 43 40 66 0"+"*1")
        var final=listOf<String>()
        val result=AddressedFaultRead.read(profile,port,{port.time},{port.time+=it},{port.live},{},
            onObservedList={throw IllegalStateException("fixture: UI unavailable")},onList={final=it})
        check(result.first && final==listOf("Код 4340") && port.tx.last()==profile.closing)
    }
    private val base=listOf("*CDP+","*3201","*0 2446","*2","*1 2445")
    private val mr="*34 225 63 27 64 0 2 4 64 0 84 15 64 0 39 6 66 0 28 4 66 0 60 29 64 0 10 15 0 4 25 9 1 105"
    @Test fun recordedFirstListsWithFragmentation(){
        // USB first A1 replies, not a continuous BT recording. Close is tested separately.
        val samples=listOf(
            Triple(AddressedFaultProfile.MR,mr,"6327, 0204, 8415, 3906, 2804, 6029, 1015, 2509"),
            Triple(AddressedFaultProfile.BS,"*6 225 43 40 66 0","4340"),
            Triple(AddressedFaultProfile.MR,"*22 225 67 21 64 0 63 27 64 0 84 15 64 0 28 4 66 0 39 9 66 0","6721, 6327, 8415, 2804, 3909"),
            Triple(AddressedFaultProfile.BS,"*2 225","пустой список"),
            Triple(AddressedFaultProfile.GS,"*2 225","пустой список"),
            Triple(AddressedFaultProfile.FR,"*12 225 5 8 66 0 255 40 41 1 1 255","0508, 4041")
        )
        for((profile,reply,expected)in samples)for(size in listOf(1,2,7,256)){
            val p=Port(base+reply+"*1",size)
            val (ok,detail)=p.run(profile)
            check(ok && detail.contains(expected)){detail}
            check(p.tx==listOf("*20A","*201","*203",profile.opening,"*203",profile.request,profile.closing))
            check(p.tx.none{it.contains("_14_") || it.contains("_21_") || it.contains("_22_") || it.startsWith("*65B")})
        }
    }
    @Test fun exactUsbExchangesThroughFirstListThenRecordedClose(){
        // Real on-wire command and reply strings. Delays rounded up in ms.
        // Trim intervening actions before close, never replay the full PC session.
        fun verify(profile:AddressedFaultProfile,commands:List<String>,answers:List<String>,times:List<Long>){
            val p=Port(listOf("*CDP+","*3201")+answers,1,listOf(0L,0L)+times)
            val result=p.run(profile)
            check(result.first){result.second}
            check(p.tx.drop(2)==commands)
        }
        // A TX 55152, 55180, 56056, 56072, 62184
        verify(AddressedFaultProfile.MR,
            listOf("*203","*64B_07_87_A8_F2_3E_FF_FF_FF_FF_FF_FF","*203","*609_114_3_87_A8_F2_A1_FF_FF_FF_FF_FF_FF","*607_87_A8_F2_82_FF_FF_FF_FF_FF_FF"),
            listOf("*0 2446","*2","*1 2445","*34 225 63 27 64 0 2 4 64 0 84 15 64 0 39 6 66 0 28 4 66 0 60 29 64 0 10 15 0 4 25 9 1 105","*1"),
            listOf(16L,962L,16L,786L,164L))
        // A TX 65552, 65570, 66394, 66418, 84310
        verify(AddressedFaultProfile.BS,
            listOf("*203","*644_07_87_A4_F2_3E_FF_FF_FF_FF_FF_FF","*203","*609_114_3_87_A4_F2_A1_FF_FF_FF_FF_FF_FF","*607_87_A4_F2_82_FF_FF_FF_FF_FF_FF"),
            listOf("*0 2445","*2","*1 2446","*6 225 43 40 66 0","*1"),
            listOf(17L,898L,17L,228L,131L))
        // B TX 15632, 15650, 16292, 16310, 43464
        verify(AddressedFaultProfile.MR,
            listOf("*203","*64B_07_87_A8_F2_3E_FF_FF_FF_FF_FF_FF","*203","*609_114_3_87_A8_F2_A1_FF_FF_FF_FF_FF_FF","*607_87_A8_F2_82_FF_FF_FF_FF_FF_FF"),
            listOf("*0 2545","*2","*1 2552","*22 225 67 21 64 0 63 27 64 0 84 15 64 0 28 4 66 0 39 9 66 0","*1"),
            listOf(16L,948L,17L,484L,179L))
        // B TX 48372, 48390, 48910, 48924, 65290
        verify(AddressedFaultProfile.BS,
            listOf("*203","*644_07_87_A4_F2_3E_FF_FF_FF_FF_FF_FF","*203","*609_114_3_87_A4_F2_A1_FF_FF_FF_FF_FF_FF","*607_87_A4_F2_82_FF_FF_FF_FF_FF_FF"),
            listOf("*0 2543","*2","*1 2542","*2 225","*1"),
            listOf(16L,899L,17L,260L,164L))
        // B TX 75948, 75968, 76530, 76554, 84172
        verify(AddressedFaultProfile.GS,
            listOf("*203","*644_07_81_89_F2_3E","*203","*609_114_3_87_89_F2_A1_FF_FF_FF_FF_FF_FF","*607_81_89_F2_82"),
            listOf("*0 2550","*2","*1 2542","*2 225","*1"),
            listOf(17L,881L,17L,276L,114L))
        // B TX 133668, 133686, 134202, 134220, 141572
        verify(AddressedFaultProfile.FR,
            listOf("*203","*64B_07_87_02_F2_3E_FF_FF_FF_FF_FF_FF","*203","*609_115_3_87_02_F2_A1_FF_FF_FF_FF_FF_FF","*607_87_02_F2_82_FF_FF_FF_FF_FF_FF"),
            listOf("*0 2543","*2","*1 2548","*12 225 5 8 66 0 255 40 41 1 1 255","*1"),
            listOf(16L,915L,17L,308L,163L))
        // A TX 39714, 39730, 40310, 40330, 52682
        verify(AddressedFaultProfile.GM,
            listOf("*203","*644_07_81_BA_F2_3E","*203","*608_84_BA_F2_18_02_FF_FF","*607_81_BA_F2_82"),
            listOf("*0 2471","*2","*1 2468","*88 5 64 68 101 65 68 229 16 35 38 178 35 37 160 97 37","*1"),
            listOf(17L,832L,17L,179L,113L))
        // B TX 69066, 69084, 69560, 69578, 71132
        verify(AddressedFaultProfile.INS,
            listOf("*203","*644_07_81_15_F2_3E","*203","*608_84_15_F2_18_02_FF_FF","*607_81_15_F2_82"),
            listOf("*0 2544","*2","*1 2542","*88 0","*1"),
            listOf(17L,882L,16L,195L,114L))
        // B TX 145272, 145290, 145764, 145782, 157926
        verify(AddressedFaultProfile.GM,
            listOf("*203","*644_07_81_BA_F2_3E","*203","*608_84_BA_F2_18_02_FF_FF","*607_81_BA_F2_82"),
            listOf("*0 2543","*2","*1 2540","*88 3 112 68 99 113 68 99 21 64 37","*1"),
            listOf(17L,833L,16L,162L,177L))
    }
    @Test fun manualChoiceNeverBorrowsAnotherVehiclesAddress(){
        var matched=0
        for(truck in TruckCatalog.candidates)for(model in truck.families)for(year in TruckReadChoice.years){
            val profiles=AddressedVehicle.profiles(truck.maker,model,year)
            if(truck.maker=="Mercedes-Benz" && model=="Actros MP3" && year in 2009..2013){
                check(profiles.filter{it.canReadList}.map{it.name}==listOf("MR","BS","GS","FR","GM","INS","EAPU"))
                check(profiles.filterNot{it.canReadList}.map{it.name}==listOf("SUSPENSION","FM"))
                matched++
            }else check(profiles.isEmpty())
        }
        check(matched==5 && AddressedVehicle.profiles(null,null,null).isEmpty())
    }
    @Test fun probeOnlyProfilesCannotStartListEvenWithoutUi(){
        for((p,addr) in listOf(AddressedFaultProfile.SUSPENSION to "91",AddressedFaultProfile.FM to "3D")){
            for(pre in listOf(false,true)){
                val port=Port(base)
                val result=AddressedFaultRead.read(p,port,{port.time},{port.time+=it},{true},{},pre,false)
                check(!result.first && port.tx.isEmpty())
            }
            val probe=AddressedPrecheck.forProfile(p)
            check(probe.commands==listOf("*644_07_81_${addr}_F2_3E","*608_83_${addr}_F2_22_F1_86",
                "*607_81_${addr}_F2_82","*203","*203"))
            val port=Port(base.take(3)+listOf("*2","*255"))
            var observed=0
            val result=AddressedFaultRead.read(p,port,{port.time},{port.time+=it},{true},{},true,true,
                onObservedList={observed++})
            check(observed==0 && !result.first && port.tx==listOf("*20A","*201","*203")+probe.commands.take(2))
        }
    }

    @Test fun eapuOnlySendsSelectedReadAndCloses(){
        val p=AddressedFaultProfile.EAPU
        val open="*644_07_80_40_F2_01_3E"
        val close="*607_80_40_F2_01_82"
        val read="*608_80_40_F2_04_18_02_FF_FF"
        val probe="*608_80_40_F2_03_22_F1_86"
        val prefix=listOf("*20A","*201","*203")
        val list="*88 1 3 13 229"
        val echo="*98 241 134 0 4 70 22 100 3 20 80 18 15 1 2 1 20 1 23"
        for(size in listOf(1,2,7,256)){
            val direct=Port(base+list+"*1",size,listOf(0L,0L,0L,866L,17L,179L,18L))
            val result=direct.run(p)
            check(result.first && "030D" in result.second)
            check(direct.tx==prefix+listOf(open,"*203",read,close))
            for(only in listOf(true,false)){
                val port=Port(base.take(3)+listOf("*2",echo,"*1","*0 2540","*0 2539")+base.drop(3)+list+"*1",size)
                val response=AddressedFaultRead.read(p,port,{port.time},{port.time+=it},{true},{},true,only)
                val pre=prefix+listOf(open,probe,close,"*203","*203")
                check(response.first && ("030D" in response.second)==!only)
                check(port.tx==if(only)pre else pre+listOf(open,"*203",read,close))
            }
        }
        for(bad in listOf("*88 1 3 13","*88 2 3 13 229 4 14","*88 1 0 0 229","*255","*2 225")){
            val port=Port(base+bad)
            val (ok,detail)=port.run(p)
            check(!ok && "пустой список" !in detail && "030D" !in detail && port.tx.last()==read)
        }
        val mismatch=Port(base.take(3)+listOf("*2",echo.replace("241 134","241 225")))
        check(!AddressedFaultRead.read(p,mismatch,{mismatch.time},{mismatch.time+=it},{true},{},true).first)
        check(mismatch.tx==prefix+listOf(open,probe))
    }

    @Test fun stopBeforeRequests(){
        for((index,bad)in listOf(1 to "*3200",2 to "*1 2445",2 to "*0 6001",2 to "*0 0",4 to "*1 0",3 to "*!",3 to "*2 ",4 to "*0 2445",4 to "*255")){
            val p=Port(base.take(index)+bad)
            check(!p.run().first && p.tx.size==index+1)
        }
        val cancel=Port(base)
        check(!cancel.run(cancel=true).first && cancel.tx.size==4)
    }
    @Test fun unknownOrTruncatedListNeverClaimsEmpty(){
        for(bad in listOf("*255","*3 225","*6 225 1","*2 225\r*!","*34 225 256","*"+ "1".repeat(256),mr.replace("63 27","02 04"))){
            val p=Port(base+bad)
            val (ok,msg)=p.run()
            check(!ok && !msg.contains("пустой список") && p.tx.size==6)
        }
        val missing=Port(base)
        check(!missing.run().first && missing.tx.size==6)
        val negative=Port(base+"*!"+"*1")
        check(!negative.run().first && negative.tx.last()==AddressedFaultProfile.MR.closing)
        val partial=Port(base+mr)
        val r=partial.run()
        check(!r.first && r.second.contains("6327") && r.second.contains("не подтверждено"))
    }
    @Test fun journalUsesSameProfileAndReply(){
        fun hex(s:String)=s.toByteArray().joinToString(" "){it.toInt().toString(16).padStart(2,'0')}
        val profile=AddressedFaultProfile.MR
        val log=buildString{
            append("START UTC_EPOCH_MS=0 MODE=mp3snapshot\n0 EVENT SPP_CONNECTED\n1 EVENT MP3_FAULTS_MR\n")
            var t=2
            val cmds=listOf("*20A","*201","*203",profile.opening,"*203",profile.request,profile.closing)
            for((cmd,reply)in cmds.zip(base+mr+"*1")){
                append(t++).append(" TX_ATTEMPT ").append(hex(cmd+"\r")).append('\n')
                append(t++).append(" EVENT TX_OK\n")
                for(part in (reply+"\r").chunked(7))append(t++).append(" RX ").append(hex(part)).append('\n')
            }
            append(t).append(" END SPP_CONNECTED\n")
        }
        check(BluetoothReadingReview.rows(log).any{it.contains("6327")})
        check(BluetoothReadingReview.rows(log.replace("FAULTS_MR","FAULTS_BS")).none{it.contains("6327")})
    }

    @Test fun fieldScanDoesNotSendAListOnAnAbsentOrMismatchedId(){
        for(p in AddressedFaultProfile.entries.filter{it.fieldRequest!=null}){
            val direct=Port(base)
            check(!direct.run(p).first && direct.tx.isEmpty())
            if(p.archiveOnly){
                val blocked=Port(base)
                check(!AddressedFaultRead.read(p,blocked,{blocked.time},{blocked.time+=it},{true},{},true,true).first)
                check(blocked.tx.isEmpty())
                continue
            }
            val id=AddressedPrecheck.forProfile(p)
            check(id.closing.split('_')[2]==id.opening.split('_')[3])
            check(p.closing.split('_')[2]==p.opening.split('_')[3])
            check(id.opening.split('_')[3]==p.opening.split('_')[3])
            for(bad in listOf("*255","*98 241 134","*97 3 0 0 0 0 0","*98 241 134"+" 0".repeat(16))){
                val port=Port(base.take(3)+listOf("*2",bad,"*1","*0 2545","*0 2546"))
                val r=AddressedFaultRead.read(p,port,{port.time},{port.time+=it},{true},{},true,!p.canReadList)
                check(!r.first && p.request !in port.tx)
                check(port.tx==baseStart()+id.commands.take(if(id.accepts(bad))5 else 2))
            }
        }
    }

    private fun baseStart()=listOf("*20A","*201","*203")

    @Test fun countedHexAndA1StaySeparate(){
        val gm=AddressedFaultProfile.GM
        val ins=AddressedFaultProfile.INS
        val a="*88 5 64 68 101 65 68 229 16 35 38 178 35 37 160 97 37"
        val b="*88 3 112 68 99 113 68 99 21 64 37"
        check(gm.summary(a)?.contains("4044, 4144, 1023, B223, A061")==true)
        check(gm.summary(b)?.contains("7044, 7144, 1540")==true)
        check(ins.summary("*88 0")?.contains("пустой список")==true)
        for(p in AddressedFaultProfile.entries){
            val hex=p in listOf(ins,gm,AddressedFaultProfile.EAPU) || p.fieldRequest?.startsWith("*608_")==true
            check((p.summary("*88 0")!=null)==hex)
            check((p.summary(a)!=null)==hex)
            check((p.summary("*2 225")!=null)==((p.canReadList || p==AddressedFaultProfile.ECU_07) && !hex))
        }
        for(reply in listOf("*88","*88 0 0","*88 00","*88 2 0 0 0 0 0 0","*2 225",a+" 0",a.replace("178","256"),b.replace("113","112"))){
            for(p in listOf(ins,gm)){
                val port=Port(base+reply)
                val result=port.run(p)
                check(!result.first && !result.second.contains("пустой список") && port.tx.last()==p.request)
            }
        }
    }

    @Test fun extraRxAfterEmptyIsNotAValidEmptyList(){
        fun hex(s:String)=s.toByteArray().joinToString(" "){it.toInt().toString(16).padStart(2,'0')}
        val p=AddressedFaultProfile.INS
        val header="START MODE=mp3snapshot\n1 EVENT MP3_FAULTS_INS\n2 TX_ATTEMPT "+hex(p.request+"\r")+"\n3 EVENT TX_OK\n"
        val response="4 RX "+hex("*88 ")+"\n5 RX "+hex("0\r")+"\n"
        val end="8 END SPP_CONNECTED"
        fun empty(s:String)=BluetoothReadingReview.rows(s).any{it.contains("пустой список")}
        // An isolated list is not proof of an addressed session.
        check(!empty(header+response+end))
        check(!empty(header+response+"6 TX_ATTEMPT "+hex(p.closing+"\r")+"\n7 EVENT TX_OK\n"+end))
        check(!empty(header+response))
        check(!empty(header+response+"8 END FAILED"))
        check(!empty(header+response+"8 END CANCELLED"))
        check(!empty(header+response+"6 TX_ATTEMPT "+hex(AddressedFaultProfile.GM.closing+"\r")+"\n"+end))
        val extra=Port(base+"*88 0\r*!",1)
        val stopped=extra.run(p)
        check(!stopped.first && !stopped.second.contains("пустой список") && extra.tx.last()==p.request)
        for(extra in listOf("6 RX 2a 21 0d","6 RX ff","6 RX GG","6 EVENT TX_OK","6 EVENT MP3_FAULTS_INS")){
            check(!empty(header+response+extra+"\n"+end))
        }
        check(!empty(header.replace("TX_OK","TX_FAILED")+response+end))
        check(!empty(header.replace("MP3_FAULTS_INS","MP3_FAULTS_GM")+response+end))
    }

    @Test fun finalQuietCheckMayDisconnectOrCancel(){
        for(disconnect in listOf(false,true)){
            val port=Port(base+"*88 0"+"*1")
            var active=true
            var lastRx=-1L
            val wrapped=object:AutocomMetadataPort by port {
                override fun available():Int{
                    val n=port.available()
                    if(port.tx.size==7 && n==0){
                        if(lastRx<0)lastRx=port.time
                        if(port.time-lastRx>=100){
                            if(disconnect)port.live=false else active=false
                        }
                    }
                    return n
                }
            }
            val (ok,detail)=AddressedFaultRead.read(AddressedFaultProfile.INS,wrapped,
                {port.time},{port.time+=it},{active},{})
            check(!ok && (!active || !port.live) && "пустой список" !in detail)
            check("Завершение не подтверждено" in detail)
        }
    }

    @Test fun expiryInsideAvailableDoesNotReadLateBytes(){
        val port=Port(base+mr+"*1")
        var readLate=false
        val wrapped=object:AutocomMetadataPort by port {
            override fun available():Int{
                if(port.tx.size==6)port.time+=3500
                return port.available()
            }
            override fun receive(maxBytes:Int):ByteArray {
                if(port.tx.size==6)readLate=true
                return port.receive(maxBytes)
            }
        }
        val result=AddressedFaultRead.read(AddressedFaultProfile.MR,wrapped,{port.time},{port.time+=it},{true},{})
        check(!result.first && !readLate && port.tx.size==6)
    }

    @Test fun lostCloseKeepsCodesButCannotConfirmZero(){
        val (ok,detail)=Port(base+mr).run()
        check(!ok && "Частичный результат" in detail && "0204" in detail)
        val empty=Port(base+"*88 0").run(AddressedFaultProfile.INS)
        check(!empty.first && "пустой список" !in empty.second && "Отсутствие ошибок не подтверждено" in empty.second)
    }

    @Test fun nineRecordedPreliminaryCyclesMatchWireOrder(){
        fun checkCycle(p:AddressedFaultProfile,commands:List<String>,rx:List<String>,delay:List<Long>){
            val list=when(p){
                AddressedFaultProfile.MR->mr
                AddressedFaultProfile.GM->"*88 3 112 68 99 113 68 99 21 64 37"
                AddressedFaultProfile.INS->"*88 0"
                AddressedFaultProfile.FR->"*12 225 5 8 66 0 255 40 41 1 1 255"
                else->"*2 225"
            }
            val port=Port(base.take(3)+rx+base.drop(3)+list+"*1",1,listOf(0L,0L,0L)+delay)
            val ok=AddressedFaultRead.read(p,port,{port.time},{port.time+=it},{true},{},true)
            check(ok.first){ok.second}
            check(port.tx==listOf("*20A","*201","*203")+commands+listOf(p.opening,"*203",p.request,p.closing))
        }
        checkCycle(AddressedFaultProfile.GM,listOf("*644_07_81_BA_F2_3E","*608_83_BA_F2_22_F1_86","*607_81_BA_F2_82","*203","*203"),
            listOf("*2","*98 241 134 0 20 70 18 88 0 20 23 18 8 4 1 0 20 1 20","*1","*0 2469","*0 2471"),listOf(833L,162L,114L,17L,16L))
        checkCycle(AddressedFaultProfile.GM,listOf("*644_07_81_BA_F2_3E","*608_83_BA_F2_22_F1_86","*607_81_BA_F2_82","*203","*203"),
            listOf("*2","*98 241 134 0 20 70 18 88 0 20 23 18 8 4 1 0 20 1 20","*1","*0 2540","*0 2543"),listOf(833L,161L,113L,16L,16L))
        checkCycle(AddressedFaultProfile.MR,listOf("*64B_07_87_A8_F2_3E_FF_FF_FF_FF_FF_FF","*608_87_A8_F2_21_03_FF_FF_FF_FF_FF","*608_87_A8_F2_21_03_FF_FF_FF_FF_FF","*607_87_A8_F2_82_FF_FF_FF_FF_FF_FF","*203","*203"),
            listOf("*2","*97 3 57 50 13 245 1","*97 3 57 50 13 245 1","*1","*0 2446","*0 2446"),listOf(1025L,259L,210L,290L,16L,16L))
        checkCycle(AddressedFaultProfile.MR,listOf("*64B_07_87_A8_F2_3E_FF_FF_FF_FF_FF_FF","*608_87_A8_F2_21_03_FF_FF_FF_FF_FF","*608_87_A8_F2_21_03_FF_FF_FF_FF_FF","*607_87_A8_F2_82_FF_FF_FF_FF_FF_FF","*203","*203"),
            listOf("*2","*97 3 57 50 13 245 1","*97 3 57 50 13 245 1","*1","*0 2543","*0 2545"),listOf(1394L,243L,371L,131L,16L,16L))
        checkCycle(AddressedFaultProfile.BS,listOf("*644_07_81_A4_F2_3E","*608_87_A4_F2_21_03_FF_FF_FF_FF_FF","*607_81_A4_F2_82","*203","*203"),
            listOf("*2","*97 3 10 3 14 255 255","*1","*0 2446","*0 2445"),listOf(1455L,259L,113L,16L,17L))
        checkCycle(AddressedFaultProfile.BS,listOf("*644_07_81_A4_F2_3E","*608_87_A4_F2_21_03_FF_FF_FF_FF_FF","*607_81_A4_F2_82","*203","*203"),
            listOf("*2","*97 3 10 3 14 255 255","*1","*0 2541","*0 2543"),listOf(1361L,195L,113L,16L,16L))
        checkCycle(AddressedFaultProfile.INS,listOf("*644_07_81_15_F2_3E","*608_83_15_F2_22_F1_86","*607_81_15_F2_82","*203","*203"),
            listOf("*2","*98 241 134 0 84 70 54 33 9 18 49 17 8 1 6 0 20 1 20","*1","*0 2542","*0 2544"),listOf(881L,258L,113L,16L,17L))
        checkCycle(AddressedFaultProfile.GS,listOf("*644_07_81_89_F2_3E","*608_87_89_F2_21_03_FF_FF_FF_FF_FF","*607_81_89_F2_82","*203","*203"),
            listOf("*2","*97 3 19 49 13 6 70","*1","*0 2549","*0 2550"),listOf(1393L,227L,113L,16L,16L))
        checkCycle(AddressedFaultProfile.FR,listOf("*64B_07_81_02_F2_3E","*608_87_02_F2_21_03_FF_FF_FF_FF_FF","*607_81_02_F2_82","*203","*203"),
            listOf("*2","*97 3 59 49 13 1 144","*1","*0 2540","*0 2543"),listOf(1457L,259L,193L,16L,16L))
    }

    @Test fun preliminaryFailureNeverStartsListSession(){
        val p=AddressedFaultProfile.MR
        val rx=listOf("*2","*97 3 57 50 13 245 1","*97 3 57 50 13 245 1","*1","*0 2446","*0 2446")
        fun rejected(i:Int,reply:String){
            val broken=rx.toMutableList()
            broken[i]=reply
            val port=Port(base.take(3)+broken+base.drop(3)+mr+"*1")
            val result=AddressedFaultRead.read(p,port,{port.time},{port.time+=it},{true},{},true)
            check(!result.first && p.request !in port.tx && port.tx.size==i+4){port.tx.toString()}
        }
        rejected(0,"*!")
        rejected(1,"*97 4 57 50 13 245 1")
        rejected(1,"*97 3 57 50 13 245 256")
        rejected(1,"*255")
        rejected(2,"*97 3 57 50 13 245 2")
        rejected(3,"*!")
        rejected(4,"*1 2446")
        rejected(5,"*1 2446")
        val port=Port(base.take(3)+rx)
        val stopped=AddressedFaultRead.read(p,port,{port.time},{port.time+=it;if(port.tx.size==8)port.live=false},{port.live},{},true)
        check(!stopped.first && port.tx.size==8)
    }

    @Test fun firstMeasurementsSurviveJournalTailWithoutGuessingIgnition(){
        val p=AddressedFaultProfile.BS
        fun run(reply:String,open:Long,delay:Long):Pair<Boolean,String>{
            val port=Port(base.take(3)+listOf("*2",reply,"*1","*0 2445","*0 2444"),
                size=1,delays=listOf(0L,0L,0L,open,delay))
            val result=AddressedFaultRead.read(p,port,{port.time},{port.time+=it},{true},{},true,true)
            check(p.request !in port.tx)
            val tail=result.second.takeLast(300)
            check("BS · 24.46 В" in tail && "открытие $open мс" in tail && "первый опрос $delay мс" in tail){tail}
            check("зажигание неизвестно" in tail && "список · не запрошен" in tail)
            return result.first to tail
        }
        // Reverse the observed delays too. Neither a slow positive nor a fast
        // rejection is evidence of the position of the ignition switch.
        for((open,delay) in listOf(3560L to 960L,1360L to 200L)){
            val ok=run("*97 3 10 3 14 255 255",open,delay)
            check(ok.first && "блок ответил" in ok.second)
            val refusal=run("*!",open,delay)
            check(!refusal.first && "отказ адаптера на опросе 1" in refusal.second)
        }
    }

    @Test fun summaryKeepsPartialListSeparateFromConfirmedClose(){
        val port=Port(base+mr)
        val (ok,detail)=port.run()
        check(!ok && "6327" in detail)
        val tail=detail.takeLast(300)
        check("список · получен" in tail && "закрытие не подтверждено" in tail)
        check("первый опрос" !in tail)
        val busy=Port(base.take(2)+"*1 2540")
        val stopped=busy.run()
        check(!stopped.first && busy.tx.size==3 && "25.40 В" in stopped.second)
        check("список · не запрошен" in stopped.second && "открытие " !in stopped.second)
    }

    @Test fun failedSocketCloseKeepsTimingAndWarningInActualJournal(){
        val port=Port(base.take(3)+listOf("*2","*!","*1"),delays=listOf(0L,0L,0L,3560L,960L))
        val result=AddressedFaultRead.read(AddressedFaultProfile.BS,port,
            {port.time},{port.time+=it},{true},{},true,true)
        check(!result.first)
        val close=MiniSppCloseResult(socketClosed=false)
        val detail=close.detail(AddressedFaultRead.journalDetail(result.second))
        check(("JOURNAL_LIMIT "+detail).length<=300)
        val file=java.io.File.createTempFile("mp3-timing",".log")
        try {
            val session=AutocomLocalJournal.Session(file){port.time}
            session.start("mp3snapshot",1796640526170L)
            check(session.finish(close.terminal("FAILED"),detail))
            val end=file.readLines().last()
            check("END FAILED SPP_CLOSE_UNCONFIRMED" in end)
            check("открытие 3560 мс" in end && "первый опрос 960 мс" in end)
            check("отказ адаптера на опросе 1" in end && end.endsWith("зажигание неизвестно"))
        } finally { file.delete() }
    }

    @Test fun nonemptyCountComesFromTheSelectedFrame(){
        val mrLong="*254 225"+(1..63).joinToString(""){" 1 $it 255 255"}
        val gmLong="*88 255"+(1..255).joinToString(""){" 255 $it 255"}
        for((profile,reply,expected) in listOf(
            Triple(AddressedFaultProfile.MR,"*6 225 1 2 3 4","0102"),
            Triple(AddressedFaultProfile.MR,mrLong,"0163"),
            Triple(AddressedFaultProfile.BS,"*10 225 1 2 0 0 3 4 0 0","0102, 0304"),
            Triple(AddressedFaultProfile.FR,"*7 225 1 2 0 0 255","0102"),
            Triple(AddressedFaultProfile.GS,"*6 225 1 2 0 0","0102"),
            Triple(AddressedFaultProfile.INS,"*88 1 1 2 3","0102"),
            Triple(AddressedFaultProfile.EAPU,"*88 2 3 13 229 4 14 55","030D, 040E"),
            Triple(AddressedFaultProfile.MR,"*2 225","пустой список"),
            Triple(AddressedFaultProfile.GM,gmLong,"FFFF")
        ))for(chunk in listOf(1,17,256)){
            val port=Port(base+reply+"*1",size=chunk)
            val (ok,text)=port.run(profile)
            check(ok && expected in text && port.tx==listOf("*20A","*201","*203",profile.opening,"*203",profile.request,profile.closing))
        }
        for(bad in listOf(mrLong.replace("*254","*258")+" 1 64 0 0",mrLong+" 0",
            "*6 225 01 2 3 4","*6 225 100 2 3 4","*10 225 1 2 0 0 1 2 2 1","*6 225 0 0 2 3")){
            check(AddressedFaultProfile.MR.summary(bad)==null)
        }
        check(AddressedFaultProfile.GM.summary(gmLong.replace("*88 255","*88 256")+" 1 2 3")==null)
    }

    @Test fun batchExplicitRefusalNeedsCloseAndIdleToAdvance(){
        val p=AddressedFaultProfile.MR
        for((tail,expected) in listOf(
            listOf("*!","*1","*0 2445","*0 2445") to true,
            listOf("*!","*1","*1 2445") to false,
            listOf("*!","*1","*0 2445","*1 2445") to false,
            listOf("*!","*1","*0 2445") to false,
            listOf("*!","*!") to false,
            listOf("*255") to false,
            emptyList<String>() to false)){
            val port=Port(base+tail)
            var advance=false
            val result=AddressedFaultRead.read(p,port,{port.time},{port.time+=it},{port.live},{},
                verifyRefusalIdle=true,onCleanRefusal={advance=true})
            check(!result.first && advance==expected)
            if(expected)check(port.tx.takeLast(3)==listOf(p.closing,"*203","*203"))
            if(tail.firstOrNull()!="*!")check(port.tx.last()==p.request)
        }
    }

    @Test fun rejectedOpenSkipsOnlyThatBlockAfterTwoIdleReplies(){
        for((tail,expected) in listOf(
            listOf("*!","*0 2445","*0 2445") to true,
            listOf("*!","*1 2445") to false,
            listOf("*!","*0 2445","*1 2445") to false,
            listOf("*!","*0 2445") to false,
            listOf("*255") to false)){
            val port=Port(base.take(3)+tail)
            var advance=false
            val result=AddressedFaultRead.read(AddressedFaultProfile.MR,port,{port.time},{port.time+=it},{port.live},{},
                verifyRefusalIdle=true,onCleanRefusal={advance=true})
            check(!result.first && advance==expected)
            check(port.tx.drop(4).all{it=="*203"})
            if(expected)check(port.tx.size==6)
        }
    }

    private val twoIdle=listOf("*1","*0 2445","*0 2446")
    private val firstProbe="*97 3 57 50 13 245 1"
    private val differentProbe="*97 3 57 50 13 245 2"
    private val duplicate="*10 225 12 34 64 0 12 34 66 0"

    private fun Port.checkSkip(p:AddressedFaultProfile,precheck:Boolean=false,expected:Boolean=false,
                               unrecognized:Boolean=expected):String {
        var advances=0
        var lists=0
        val received=mutableListOf<Int>()
        val result=AddressedFaultRead.read(p,this,{time},{time+=it},{live},{},precheck=precheck,
            verifyRefusalIdle=true,onList={lists++},onUnrecognized={received.add(tx.size)}){advances++}
        check(!result.first && lists==0 && advances==(if(expected)1 else 0)){result.second}
        check(received==(if(unrecognized)listOf(6) else emptyList<Int>()))
        check("пустой список" !in result.second)
        if(expected){
            val close=if(precheck)AddressedPrecheck.forProfile(p).closing else p.closing
            check(tx.takeLast(3)==listOf(close,"*203","*203"))
            val batch=checkNotNull(MiniAddressedBatch.start(MiniSelectedRead.exact(p.vehicle),precheck))
            if(p==batch.current){
                val failed=MiniBenchResult(MiniBenchOutcome.FAILED,result.second,addressedCleanRefusal=advances==1)
                check(batch.finish(failed,true).next?.current==AddressedFaultProfile.BS)
            }
        }
        return result.second
    }

    @Test fun differentValidMrProbesSkipTheEngineOnlyAfterConfirmedClose(){
        val p=AddressedFaultProfile.MR
        val plan=AddressedPrecheck.forProfile(p)
        for(size in listOf(1,8,256)){
            val port=Port(base.take(4)+firstProbe+differentProbe+twoIdle,size)
            val text=port.checkSkip(p,precheck=true,expected=true)
            check("Ответы блока различаются" in text && "Список не запрашивался" in text)
            check(port.tx==listOf("*20A","*201","*203")+plan.commands)
            check(p.request !in port.tx)
        }
        for(bad in listOf("*97 4 57 50 13 245 1","*97 3 57 50 13 245","*97 3 57 50 13 245 256","*255")){
            for(pair in listOf(listOf(firstProbe,bad),listOf(bad,differentProbe))){
                val port=Port(base.take(4)+pair+twoIdle)
                port.checkSkip(p,precheck=true)
                check(port.tx.last()==plan.query && plan.closing !in port.tx)
            }
        }
    }

    @Test fun unreadablePositiveListsNeverCountAsSuccessfulOrEmpty(){
        val byProfile=mapOf(
            AddressedFaultProfile.MR to duplicate,
            AddressedFaultProfile.BS to "*6 225 0 0 64 0",
            AddressedFaultProfile.GS to "*6 225 100 8 64 0",
            AddressedFaultProfile.FR to "*12 225 5 8 66 0 255 5 8 1 1 255",
            AddressedFaultProfile.GM to "*88 2 10 11 1 10 11 2",
            AddressedFaultProfile.INS to "*88 1 0 0 4",
            AddressedFaultProfile.EAPU to "*88 1 0 0 255")
        for((p,reply) in byProfile){
            check(p.summary(reply)==null && p.undecodableList(reply))
            val single=Port(base+reply+twoIdle)
            check(!single.run(p).first && single.tx.last()==p.request)
            val batch=Port(base+reply+twoIdle)
            check("записи не расшифрованы" in batch.checkSkip(p,expected=true))
            check(batch.tx.size==9 && batch.tx[5]==p.request)
        }
        check(!AddressedFaultProfile.MR.undecodableList(mr))
        check(!AddressedFaultProfile.GM.undecodableList("*88 0"))
        check(!AddressedFaultProfile.FM.undecodableList("*88 1 0 0 255"))
    }

    @Test fun neitherSkipCanBypassAnUnconfirmedCloseOrBusyAdapter(){
        for(precheck in listOf(false,true)){
            val prefix=if(precheck)base.take(4)+firstProbe+differentProbe else base+duplicate
            for(tail in listOf(emptyList(),listOf("*!"),listOf("*1","*0 2445"),
                listOf("*1","*1 2445","*0 2446"),listOf("*1","*0 2445","*1 2446"),
                listOf("*1","*0 2445","*0 0"),listOf("*1","*0 2445","*0 2446\r*!"))){
                val port=Port(prefix+tail)
                port.checkSkip(AddressedFaultProfile.MR,precheck=precheck,unrecognized=true)
                if(precheck)check(AddressedFaultProfile.MR.request !in port.tx)
            }
        }
    }

    @Test fun ambiguousListsDoNotTriggerAnyFurtherWriteInABatch(){
        val malformed=listOf("*255","*127 24 33",duplicate+" 1",duplicate.dropLast(2),
            duplicate.replace("225","226"),duplicate.replace("34","256"),
            duplicate.replace("12","012"),duplicate.replace("12","-1"),
            duplicate.replace("12"," 12"),duplicate+"\r*!","*88 2 10 11 1",
            "*88 1 0 0 256","*88 1 0 0 1 0","*87 1 0 0 0")
        for(p in listOf(AddressedFaultProfile.MR,AddressedFaultProfile.GM)){
            for(reply in malformed){
                val port=Port(base+reply+twoIdle)
                port.checkSkip(p)
                check(port.tx.last()==p.request && port.tx.size==6){reply}
            }
        }
        val idle=Port(base.take(4)+listOf("*0 2445")+twoIdle)
        idle.checkSkip(AddressedFaultProfile.MR)
        check(idle.tx.size==5)
    }
}
