package ru.traksos.minidiagnostic

import org.junit.Test

class ActrosGmReadTest {
    private val v=MiniSelectedRead.exact(AddressedVehicle.ACTROS_MP3_2013)
    private val all=Mp3Operation.Composition(v,false)
    private val listOnly=Mp3Operation.Composition(v,true)
    private val seven="*196 128 8 186 132 64 132 2 80 21 132 137 80 164 80 168 80 255 132"
    private val setup=listOf("*CDP+","*3201","*0 2450","*2")
    private fun roster(raw:String=seven)=setup+listOf(raw,"*1","*0 2450")
    private fun block(raw:String)=setup+listOf("*1 2450",raw,"*1","*0 2450")
    private class Fake(val replies:List<String>,val fragment:Int=1,val cancelAfter:Int=999):AutocomMetadataPort{
        val commands=mutableListOf<String>()
        val events=mutableListOf<String>()
        val published=mutableListOf<MiniScanBlock>()
        var released=false
        var elapsed=0L
        var buffer=""
        override fun connected()=true
        override fun available()=buffer.length
        override fun send(bytes:ByteArray){
            val q=bytes.toString(Charsets.US_ASCII)
            check(buffer.isEmpty() && q.endsWith("\r") && q.count{it=='\r'}==1)
            buffer=replies.getOrNull(commands.size)?.plus("\r").orEmpty()
            commands.add(q.dropLast(1))
        }
        override fun receive(maxBytes:Int):ByteArray {
            val chunk=buffer.take(minOf(fragment,maxBytes))
            buffer=buffer.drop(chunk.length)
            return chunk.toByteArray()
        }
        fun run(job:Mp3Operation.Composition)=ActrosGmRead.run(job,this,{elapsed},{elapsed+=it},
            {commands.size<cancelAfter},{events.add(it)},{},{row,_->published.add(row)}){released=true}
    }

    @Test fun allSevenOnOnePortWithSeparateStatusAndClose(){
        val replies=listOf("*6 225 12 3 66 0","*2 225","*2 225","*7 225 5 8 66 0 255",
            "*88 1 151 20 1","*88 0","*88 1 3 13 229")
        for(size in listOf(1,2,7,512)){
            val f=Fake(roster()+replies.flatMap{block(it)},size)
            val r=f.run(all)
            check(r.outcome==MiniBenchOutcome.SPP_CONNECTED && f.released){r.message}
            check(f.commands==ActrosGmRead.rosterChain+ActrosGmRead.candidates(null,false).flatMap{it.chain})
            check(f.commands.size==63 && f.commands.count{it=="*203"}==23)
            check(f.commands.none{it.startsWith("*65B") || it.contains("_19_") || it.contains("_14_FF")})
            check(r.blocks.map{it.id}==listOf("MR","BS","GS","FR","GM","INS","EAPU"))
            check(r.blocks.all{it.complete && it.responded})
            check(r.blocks.flatMap{it.codes}==listOf("Код 1203","Код 0508","Код 9714","Код 030D"))
            check(r.blocks.flatMap{it.origins}.size==4)
            check(f.events.count{it.startsWith("GM_LIST_START_")}==7)
        }
    }

    @Test fun markerMismatchAndUnknownTargetsNeverGenerateCommands(){
        val raw="*196 128 4 168 132 186 132 2 80 248 80"
        val pairs=checkNotNull(ActrosGmRead.parse(raw))
        check(ActrosGmRead.eligible(pairs,null).map{it.name}==listOf("FR","GM"))
        check(ActrosGmRead.eligible(pairs,ActrosGmRead.Target.MR).isEmpty())
        check(ActrosGmRead.eligible(mapOf(0xA8 to 80),null).isEmpty())
        for(s in listOf(raw,"*196 128 2 168 80 186 80","*196 128 1 168 80")){
            val f=Fake(roster(s))
            val r=f.run(Mp3Operation.Composition(v,false,ActrosGmRead.Target.MR))
            check(f.commands==ActrosGmRead.rosterChain && f.released && r.outcome==MiniBenchOutcome.FAILED)
        }
        val f=Fake(roster(raw)+block("*2 225"))
        val r=f.run(Mp3Operation.Composition(v,false,ActrosGmRead.Target.FR))
        check(r.blocks.single().id=="FR" && f.commands==ActrosGmRead.rosterChain+ActrosGmRead.Target.FR.chain)
        val g=Fake(roster())
        val inv=g.run(listOnly)
        check(inv.blocks.isEmpty() && g.commands==ActrosGmRead.rosterChain && g.released)
        check(inv.message.contains("FF / 84") && !inv.message.contains("Ошибок нет"))
    }

    @Test fun badInventoryStopsBeforeLists(){
        for(s in listOf("*196 128 0","*196 128 1 186","*196 128 1 186 132 168 80",
            "*196 128 2 186 132 186 80","*196 128 1 256 132","*196 128 01 186 132",
            "*196 128 1 -1 132","*196 128 1 186 132 ","*88 0","*255","*196 128 1 186 132\r*1")){
            check(ActrosGmRead.parse(s)==null)
            val f=Fake(roster(s))
            val r=f.run(all)
            check(!f.released && r.outcome==MiniBenchOutcome.FAILED && r.blocks.isEmpty())
            check(f.commands==ActrosGmRead.rosterChain.take(5))
        }
        for((i,reply) in listOf(0 to "*OTHER",1 to "*3200",2 to "*1 2450",2 to "*0 0000",
                3 to "*!",5 to "*2",6 to "*1 2450")){
            val f=Fake(roster().toMutableList().apply{this[i]=reply})
            check(f.run(all).outcome==MiniBenchOutcome.FAILED && !f.released && f.commands.size<=i+1)
        }
        val noData=Fake(roster("*!"))
        check(noData.run(all).outcome==MiniBenchOutcome.FAILED && noData.released)
        val stop=Fake(roster(),1,4)
        check(stop.run(all).blocks.isEmpty() && !stop.released && stop.commands.size==4)
    }

    @Test fun stopOnPendingOrLostCloseAndKeepEarlierLists(){
        val early=roster()+block("*6 225 12 3 66 0")
        for(reply in listOf("*255","*88 0","*6 225 1","*6 225 12 3 66 0\r*1")){
            val f=Fake(early+block(reply))
            val r=f.run(all)
            check(!f.released && !r.blocks.last().complete && r.blocks.size==2)
            check(r.blocks.first().complete && r.blocks.first().codes.single()=="Код 1203")
            check(f.commands.last()==AddressedFaultProfile.BS.request)
        }
        for(reply in listOf("*2 225","*6 225 12 3 66 0")){
            val f=Fake(roster()+block(reply).dropLast(2))
            val r=f.run(all)
            check(!f.released && f.commands.last()==AddressedFaultProfile.MR.closing)
            val row=r.blocks.single()
            check(!row.complete && row.summary!="Ошибок нет")
            if(reply.startsWith("*6 "))check(f.published.first().codes.single()=="Код 1203")
        }
        val badIdle=Fake(early.dropLast(1)+"*1 2450")
        check(badIdle.run(all).outcome==MiniBenchOutcome.FAILED && !badIdle.released && badIdle.commands.size==15)
    }

    @Test fun refusalNeedsTwoReleaseChecksBeforeNextTarget(){
        val begin=roster("*196 128 2 168 80 186 132")+block("*!")
        val f=Fake(begin+"*0 2450"+block("*88 0"))
        val r=f.run(all)
        check(f.released && r.blocks.size==2 && r.blocks.first().refused && r.blocks.last().complete)
        check(r.outcome==MiniBenchOutcome.FAILED)
        val g=Fake(begin+"*1 2450")
        check(g.run(all).blocks.size==1 && !g.released)
    }

    @Test fun scopeAndRetainedSession(){
        check(!ActrosGmRead.offered(v.forSystem(TruckSystem.ENGINE)))
        check(runCatching{Mp3Operation.Composition(v,true,ActrosGmRead.Target.MR)}.isFailure)
        check(all.matches(all.events(),all.label) && !all.matches(listOnly.events(),all.label))
        check(!all.matches(all.events().drop(1),all.label))
        val state=ActrosGmState()
        state.begin(all,"car","bt")
        state.observe(MiniScanBlock("BS","Тормоза",listOf("Код 0102"),false))
        state.finish("Прервано")
        check(!state.running && state.rows.single().codes.size==1 && !state.matches(v,"other","bt"))
        val inbox=MiniSppInbox()
        val a=checkNotNull(inbox.begin())
        a.beforeWrite(true);a.actrosReleased()
        check(a.finish(true))
        val b=checkNotNull(inbox.begin())
        b.beforeWrite(true);b.actrosReleased();b.beforeWrite(false)
        check(!b.finish(true))
        val c=MiniSppInbox()
        val t=checkNotNull(c.begin())
        t.beforeWrite(true);t.actrosReleased()
        check(c.receive(byteArrayOf(42),1) && !t.finish(true))
    }

    private val extended=Mp3Operation.Composition(v,false,extended=true)
    // Synthetic CID payloads. Only address-specific part numbers are significant.
    private fun part(bcd:String)="*98 241 134 "+bcd.chunked(2).joinToString(" "){it.toInt(16).toString()}+
        " 0 0 0 0 0 0 0 0 0 0 0"
    private val a1="*97 3 7 255 255 255 255"
    private val ids=listOf("0014462717","0004462761","0004463519","0004463232",
        "9434460523","0004469429").map(::part)+a1
    private fun identified(id:String)=setup+listOf(id,"*1","*0 2450","*0 2450")
    private fun readAfterId(id:String,reply:String)=identified(id)+
        block(reply).drop(3).let{if(id==a1)it.take(2)+"*80"+it.drop(2) else it}
    // Shuffled inventory with 14 read targets, 2 link-only and 4 unavailable pairs.
    private val fullRoster="*196 128 20 50 132 7 80 152 132 38 92 62 132 26 132 2 80 21 132 "+
        "186 132 64 132 137 80 164 80 168 80 145 132 61 132 19 132 32 132 151 132 157 132 161 80"
    private fun longScript()=roster(fullRoster)+
        List(4){block("*2 225")}.flatten()+List(3){block("*88 0")}.flatten()+
        ids.flatMap{readAfterId(it,if(it==a1)"*6 225 12 4 3 0" else "*88 1 35 23 99")}

    @Test fun extendedUsesFourteenListsAndSevenIdentityChecksOnlyWhenRequested(){
        val plain=Fake(longScript().take(63))
        check(plain.run(all).blocks.size==7 && plain.commands.size==63 && plain.released)
        val f=Fake(longScript(),2)
        val r=f.run(extended)
        check(f.released && r.outcome==MiniBenchOutcome.SPP_CONNECTED){r.message}
        check(f.commands.size==155 && r.blocks.size==14 && r.blocks.all{it.complete && !it.linkOnly})
        check(f.commands==ActrosGmRead.rosterChain+ActrosGmRead.candidates(null,true).flatMap{it.chain})
        check(r.blocks.takeLast(7).map{it.id}==listOf("ECU_91","ECU_3D","ECU_13","ECU_20","ECU_97","ECU_9D","ECU_A1"))
        check(r.blocks.takeLast(7).all{it.ecuIdentity!=null && it.origins.size==1})
        check(r.blocks.last().codes.single()=="Код 1204")
        check(f.commands.count{it=="*607_81_BA_F2_82"}==2)
        check(f.commands.filter{it.startsWith("*605")}==listOf("*605m050"))
        check(f.commands.none{"_17_" in it})
        check(f.commands.subList(66,76)==listOf("*644_07_81_91_F2_3E","*608_83_91_F2_22_F1_86",
            "*607_81_91_F2_82","*203","*203","*644_07_80_91_F2_02_3E_01","*203",
            "*608_80_91_F2_04_18_02_FF_FF","*607_80_91_F2_01_82","*203"))
        check(f.events.all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
        check(!extended.matches(all.events(),extended.label))
        check(runCatching{extended.copy(inventoryOnly=true)}.isFailure)
        check(runCatching{extended.copy(one=ActrosGmRead.Target.GM)}.isFailure)
    }

    @Test fun everyLostReplyStopsAndNeverCertifiesAnUnverifiedFinalIdle(){
        val script=longScript()
        for(i in script.indices){
            val f=Fake(script.take(i),128)
            val r=f.run(extended)
            check(f.commands.size==i+1 && !f.released && r.outcome==MiniBenchOutcome.FAILED){"loss at $i"}
            if(i==14 || i==script.lastIndex)check(!r.blocks.last().complete && r.blocks.last().summary!="Ошибок нет")
            if(i>=76)check(r.blocks[7].complete && r.blocks[7].codes.single()=="Код 2317")
            if(i==script.lastIndex)check(r.blocks.last().codes.single()=="Код 1204")
        }
    }

    @Test fun idOnlyIsASeparateChoiceAndNeverASuccessfulDtcList(){
        for((target,id) in listOf(ActrosGmRead.Target.ECU_07 to "*97 3 1 2 3 4 5",
                ActrosGmRead.Target.ECU_98 to part("0014461258"))){
            val job=Mp3Operation.Composition(v,false,target)
            val f=Fake(roster(fullRoster)+identified(id)+"*0 2450")
            val r=f.run(job)
            val item=r.blocks.single()
            check(f.released && item.complete && item.linkOnly && item.responded && item.ecuIdentity!=null)
            check(item.codes.isEmpty() && item.summary!="Ошибок нет" && !r.message.contains("Списков получено"))
            check(f.commands==ActrosGmRead.rosterChain+target.chain && target.profile.request !in f.commands)
            check(job.events().last().startsWith("GM_LINK_") && "Ошибки · " !in job.title)
        }
    }

    @Test fun counterRequiresExactResponseInsideVerifiedA1Only(){
        val target=ActrosGmRead.Target.ECU_A1
        val job=Mp3Operation.Composition(v,false,target)
        val replies=roster(fullRoster)+identified(a1)+listOf("*2","*1 2450")
        for(raw in listOf("*!","*255","*080","*79","*80 ","*80\r*80","*80 0","*1")){
            val f=Fake(replies+raw)
            val r=f.run(job)
            check(r.outcome==MiniBenchOutcome.FAILED && !f.released && !r.blocks.single().complete)
            check(f.commands.last()=="*605m050" && target.profile.request !in f.commands)
        }
        val f=Fake(replies+listOf("*80","*2 225","*1","*0 2450"))
        check(f.run(job).blocks.single().complete && f.released)
        check(f.commands.takeLast(6)==listOf("*64B_07_81_A1_F2_3E","*203","*605m050",
            "*609_114_3_87_A1_F2_A1_FF_FF_FF_FF_FF_FF","*607_81_A1_F2_82","*203"))
        val nope=Fake(roster(fullRoster)+identified(a1)+listOf("*2","*0 2450"))
        check(!nope.run(job).blocks.single().complete && "*605m050" !in nope.commands)
    }

    @Test fun wrongIdentityOrMarkerNeverTriggersAList(){
        for((target,id) in listOf(ActrosGmRead.Target.ECU_13 to part("0004463232"),
                ActrosGmRead.Target.ECU_A1 to "*97 3 8 255 255 255 255")){
            val f=Fake(roster(fullRoster)+identified(id))
            val r=f.run(Mp3Operation.Composition(v,false,target))
            check(f.released && !r.blocks.single().complete && !r.blocks.single().refused)
            check(r.blocks.single().responded && target.profile.request !in f.commands && "*605m050" !in f.commands && f.commands.size==15)
            val wrong=Fake(roster("*196 128 2 186 132 "+target.address+" 92"))
            check(wrong.run(Mp3Operation.Composition(v,false,target)).blocks.isEmpty())
            check(wrong.commands==ActrosGmRead.rosterChain && wrong.released)
        }
        val weak=Fake(roster(fullRoster)+identified(ids[0]).toMutableList().apply{this[7]="*0 0900"})
        check(weak.run(Mp3Operation.Composition(v,false,ActrosGmRead.Target.ECU_91)).outcome==MiniBenchOutcome.FAILED)
        check(!weak.released && weak.commands.size==15)
    }

    @Test fun identifyInventoryOnly(){
        val job=Mp3Operation.Composition(v,false,identifyAll=true)
        check(!job.matches(extended.events(),job.label))
        check(runCatching{job.copy(inventoryOnly=true)}.isFailure)
        check(runCatching{job.copy(extended=true)}.isFailure)
        check(runCatching{job.copy(one=ActrosGmRead.Target.GM)}.isFailure)
        val replies=mapOf(
            "02" to "*97 3 48 49 13 1 48",
            "07" to "*97 3 6 28 13 255 255",
            "89" to "*97 3 19 49 13 6 70",
            "91" to "*98 241 134 0 20 70 39 23 80 19 80 6 8 1 5 0 19 18 18",
            "13" to "*98 241 134 0 4 70 53 25 40 8 22 8 12 0 1 0 19 18 24",
            "15" to "*98 241 134 0 84 70 54 33 9 18 49 17 8 1 6 0 20 1 16",
            "97" to "*98 241 134 148 52 70 5 35 68 17 57 7 67 3 4 0 20 1 19",
            "98" to "*98 241 134 0 20 70 18 88 0 20 23 18 8 3 1 0 20 1 20",
            "9D" to "*98 241 134 0 4 70 148 41 54 5 57 6 9 2 1 0 20 1 9",
            "20" to "*98 241 134 0 4 70 50 50 40 8 22 8 12 0 1 0 20 1 7",
            "A1" to "*97 3 7 255 255 255 255",
            "A4" to "*97 3 10 3 14 255 255",
            "A8" to "*97 3 57 50 13 245 1",
            "BA" to "*98 241 134 0 20 70 18 88 0 20 23 18 8 4 1 0 20 1 20",
            "3D" to "*98 241 134 0 4 70 39 97 80 19 34 6 8 1 4 0 19 18 18",
            "40" to "*98 241 134 0 4 70 22 100 3 20 80 18 15 1 2 1 20 1 23"
        )
        val allIds=ActrosGmRead.Target.entries
        val script=roster(fullRoster)+allIds.flatMap{t->
            setup+List(AddressedPrecheck.forProfile(t.profile).copies){replies.getValue(t.key)}+
                listOf("*1","*0 2450","*0 2450","*0 2450")
        }
        for(n in listOf(1,7,512)){
            val f=Fake(script,n)
            val r=f.run(job)
            check(f.released && r.outcome==MiniBenchOutcome.SPP_CONNECTED){r.message+" "+f.commands.last()}
            check(r.blocks.size==16 && r.blocks.all{it.complete && it.linkOnly && it.ecuIdentity!=null && it.codes.isEmpty()})
            check(f.commands==ActrosGmRead.rosterChain+allIds.flatMap{it.idChain})
            check(f.commands.size==152 && f.commands.none{it.startsWith("*609") || it.contains("_18_02_") || it==ActrosGmRead.a1Counter})
            check(f.events.count{it.startsWith("GM_LINK_START_")}==16)
        }
        // The second MR reply differs. Only an acknowledged close and two idle
        // observations allow the next target. A timeout does not qualify.
        val varied=script.toMutableList()
        varied[12]="*97 3 2 3 4 5 6"
        varied.removeAt(16) // No third idle on a clean refusal.
        val diff=Fake(varied)
        val mixed=diff.run(job)
        check(diff.released && mixed.blocks.size==16 && !mixed.blocks.first().complete)
        check(mixed.blocks.drop(1).all{it.complete} && mixed.outcome==MiniBenchOutcome.FAILED)
        val lost=Fake(varied.take(15))
        check(lost.run(job).blocks.size==1 && !lost.released && lost.commands.size==16)
        val cut=Fake(script.dropLast(1))
        val partial=cut.run(job)
        check(!cut.released && partial.blocks.count{it.complete}==15 && !partial.blocks.last().complete)
        val mismatch=Fake(roster("*196 128 2 186 80 152 132"))
        check(mismatch.run(job).blocks.isEmpty() && mismatch.commands==ActrosGmRead.rosterChain)
    }

    @Test fun archivedIdRefusalsAreNotEmptyLists(){
        // Archive A 21402, 21586, 25868, 32656. Simulated GM and explicit idle
        // guards below. Never re-send the second MR query after a first refusal.
        val job=Mp3Operation.Composition(v,false,identifyAll=true)
        val begin=roster("*196 128 4 168 80 164 80 2 80 186 132")
        val refusal=identified("*!")
        val good=identified(part("0014461258"))+"*0 2450"
        val f=Fake(begin+refusal+refusal+refusal+good)
        val r=f.run(job)
        check(f.released && r.outcome==MiniBenchOutcome.FAILED){r.message}
        check(r.blocks.map{it.id}==listOf("MR","BS","FR","GM"))
        check(r.blocks.take(3).all{it.refused && !it.complete && it.codes.isEmpty()})
        check(r.blocks.last().complete && r.blocks.last().linkOnly)
        check(f.commands.count{it==AddressedPrecheck.forProfile(AddressedFaultProfile.MR).query}==1)
        val unsafe=Fake(begin+refusal.dropLast(1)+"*1 2450"+good)
        check(!unsafe.run(job).blocks.single().complete && !unsafe.released)
        check(unsafe.commands.size==begin.size+refusal.size)
    }

    private val dataJob=Mp3Operation.Composition(v,false,samples=true)
    private val detailJob=extended.copy(details=true)
    private val justGM="*196 128 1 186 132"
    private val gmCode="*88 1 64 68 101"
    private val gmDetail="*87 1 64 68 101 2 3 4 5 6 7"
    private val gmId=part("0014461258")
    private val gmData="*97 226 "+"1 ".repeat(31)+"1"

    @Test fun sampleAndDetailJobsCannotBeSilentlyReused(){
        check(dataJob.matches(dataJob.events(),dataJob.label))
        check(!dataJob.matches(extended.events(),extended.label))
        check(!detailJob.matches(extended.events(),extended.label))
        check(runCatching{dataJob.copy(identifyAll=true)}.isFailure)
        check(runCatching{dataJob.copy(inventoryOnly=true)}.isFailure)
        check(runCatching{dataJob.copy(one=ActrosGmRead.Target.GM)}.isFailure)
        check(runCatching{detailJob.copy(extended=false)}.isFailure)
        check(runCatching{detailJob.copy(samples=true)}.isFailure)
    }

    @Test fun optionalGmDetailsAreBoundToCurrentListAndStatus(){
        for(fragment in listOf(1,2,13,512)){
            val seq=roster(justGM)+setup+listOf("*1 2450",gmCode,gmDetail,"*1","*0 2450")
            val f=Fake(seq,fragment)
            val ok=f.run(detailJob)
            check(f.released && ok.outcome==MiniBenchOutcome.SPP_CONNECTED && ok.blocks.single().complete){ok.message}
            check("GM · запись HEX" in ok.blocks.single().codes.single())
            check(f.commands.takeLast(3)==listOf("*608_83_BA_F2_17_40_44","*607_81_BA_F2_82","*203"))
            for(wrong in listOf(gmDetail.replace("101","100"),gmDetail.replace("64","65"),"*255","*87 1 64")){
                val bad=Fake(seq.map{if(it==gmDetail)wrong else it},fragment)
                val failure=bad.run(detailJob)
                check(!bad.released && !failure.blocks.single().complete)
                check(failure.blocks.single().codes==listOf("Код 4044"))
                check(bad.commands.last()=="*608_83_BA_F2_17_40_44")
            }
            val no=Fake(seq.map{if(it==gmDetail)"*!" else it},fragment)
            val partial=no.run(detailJob)
            check(partial.blocks.single().complete && no.released && partial.outcome==MiniBenchOutcome.FAILED)
            check("частично" in partial.message)
            val plain=Fake(roster(justGM)+block(gmCode))
            check(plain.run(extended).blocks.single().complete && plain.commands.none{"_17_" in it})
        }
    }

    @Test fun skipUnknownDetailAndEmptyWithoutSendingASingleExtraQuery(){
        for(value in listOf("*88 1 12 13 3","*88 0")){
            val f=Fake(roster(justGM)+block(value))
            check(f.run(detailJob).blocks.single().complete && f.released && f.commands.none{"_17_" in it})
        }
    }

    @Test fun sampleStopsAtEveryLostReplyAndPreservesEarlierValues(){
        val seq=roster(justGM)+identified(gmId)+listOf("*0 2450","*2","*1 2450",gmData,"*1","*0 2450")
        for(i in seq.indices){
            val f=Fake(seq.take(i))
            val r=f.run(dataJob)
            check(!f.released && f.commands.size==i+1 && r.outcome==MiniBenchOutcome.FAILED){"stopped at "+i+" "+r.message}
            if(i>=seq.size-2)check(r.blocks.single().ecuIdentity.orEmpty().contains("21E2"))
        }
        for(wrong in listOf(gmData+" 1",gmData.replace("*97","*98"),"*255","*98 241 136 0")){
            val f=Fake(seq.map{if(it==gmData)wrong else it})
            check(!f.run(dataJob).blocks.single().complete && !f.released)
            check(f.commands.last()=="*608_82_BA_F2_21_E2")
        }
        val refusal=Fake(seq.map{if(it==gmData)"*!" else it}+"*0 2450")
        check(!refusal.run(dataJob).blocks.single().complete && refusal.released)
    }

    @Test fun dataJobMarkerMismatchAndOfflineAdapterStopBeforeSampling(){
        val f=Fake(roster("*196 128 2 186 132 164 132")+identified(gmId)+
            listOf("*0 2450","*2","*1 2450",gmData,"*1","*0 2450"))
        check(f.run(dataJob).blocks.map{it.id}==listOf("GM"))
        check(f.commands.none{"_A4_" in it})
        val other=Fake(listOf("*CDP+","*3200"))
        check(other.run(dataJob).outcome==MiniBenchOutcome.FAILED && other.commands.size==2)
    }


    // Real query replies, simulated port status and selection order.
    @Test fun exactSevenSnapshotsDoNotReadDtcOrVin(){
        val seq=roster(fullRoster)+listOf(
            "*CDP+",
            "*3201",
            "*0 2450",
            "*2",
            "*97 3 57 50 13 245 1",
            "*97 3 57 50 13 245 1",
            "*1",
            "*0 2450",
            "*0 2450",
            "*0 2450",
            "*2",
            "*1 2450",
            "*97 7 106 255 255 255 255",
            "*1 2450",
            "*98 29 1 0 0 255 255",
            "*1 2450",
            "*98 29 2 208 7 0 0",
            "*1 2450",
            "*98 29 3 0 0 208 7",
            "*1 2450",
            "*98 29 4 194 129 0 0",
            "*1",
            "*0 2450",
            "*CDP+",
            "*3201",
            "*0 2450",
            "*2",
            "*97 3 10 3 14 255 255",
            "*1",
            "*0 2450",
            "*0 2450",
            "*0 2450",
            "*2",
            "*1 2450",
            "*98 29 2 15 0 15 0",
            "*1 2450",
            "*98 29 4 15 0 255 255",
            "*1 2450",
            "*98 29 6 255 255 255 255",
            "*1 2450",
            "*98 29 8 255 255 255 255",
            "*1 2450",
            "*98 29 10 255 255 255 255",
            "*1",
            "*0 2450",
            "*CDP+",
            "*3201",
            "*0 2450",
            "*2",
            "*97 3 19 49 13 6 70",
            "*1",
            "*0 2450",
            "*0 2450",
            "*0 2450",
            "*2",
            "*1 2450",
            "*98 29 1 41 0 255 255",
            "*1 2450",
            "*98 29 2 0 0 41 0",
            "*1 2450",
            "*98 29 3 0 0 0 0",
            "*1",
            "*0 2450",
            "*CDP+",
            "*3201",
            "*0 2450",
            "*2",
            "*98 241 134 0 20 70 18 88 0 20 23 18 8 4 1 0 20 1 20",
            "*1",
            "*0 2450",
            "*0 2450",
            "*0 2450",
            "*2",
            "*1 2450",
            "*97 226 7 1 25 5 21 0 18 4 39 6 102 0 7 1 25 5 21 0 18 4 39 6 102 0 0 0 0 1 255 255 255 255",
            "*1",
            "*0 2450",
            "*CDP+",
            "*3201",
            "*0 2450",
            "*2",
            "*98 241 134 0 4 70 22 100 3 20 80 18 15 1 2 1 20 1 23",
            "*1",
            "*0 2450",
            "*0 2450",
            "*0 2450",
            "*2",
            "*1 2450",
            "*98 241 225 50 48 49 52 48 51 53 48 49 51 53",
            "*1",
            "*0 2450",
            "*CDP+",
            "*3201",
            "*0 2450",
            "*2",
            "*98 241 134 0 20 70 39 23 80 19 80 6 8 1 5 0 19 18 18",
            "*1",
            "*0 2450",
            "*0 2450",
            "*0 2450",
            "*2",
            "*1 2450",
            "*98 29 1 34 200 97 0 0 140",
            "*1 2450",
            "*98 30 4 127",
            "*1 2450",
            "*98 241 145 1 8 0 20 70 39 23 0 1 20 1 2",
            "*1 2450",
            "*98 241 225 2 0 75 0",
            "*1",
            "*0 2450",
            "*CDP+",
            "*3201",
            "*0 2450",
            "*2",
            "*97 3 7 255 255 255 255",
            "*1",
            "*0 2450",
            "*0 2450",
            "*0 2450",
            "*2",
            "*1 2450",
            "*98 249 18 18 166 36 92",
            "*1",
            "*0 2450")
        val targets=ActrosGmRead.Target.entries.filter{ActrosMp3Data.commands(it).isNotEmpty()}
        for(split in listOf(1,7,512)){
            val f=Fake(seq,split)
            val r=f.run(dataJob)
            check(f.released && r.outcome==MiniBenchOutcome.SPP_CONNECTED){r.message+" last "+f.commands.last()}
            check(r.blocks.size==7 && r.blocks.all{it.complete && it.linkOnly && it.codes.isEmpty()})
            check(f.commands==ActrosGmRead.rosterChain+targets.flatMap{ActrosMp3Data.chain(it)})
            check(f.commands.none{it.startsWith("*609") || "_18_02_" in it || "_F1_88" in it || "_F1_90" in it})
            check(r.blocks.single{it.id=="BS"}.ecuIdentity.orEmpty().contains("221D0A"))
        }
    }

    @Test fun detailsAcrossSixAddressesInOnePass(){
        val seq=roster("*196 128 6 186 132 145 132 61 132 32 132 151 132 157 132")+listOf(
            "*CDP+",
            "*3201",
            "*0 2450",
            "*2",
            "*1 2450",
            "*88 5 64 68 101 65 68 229 16 35 38 178 35 37 160 97 37",
            "*87 1 64 68 101 0 2 11 68 12 22",
            "*87 1 65 68 229 0 129 12 48 8 59",
            "*87 1 16 35 38 135 1 12 32 9 40",
            "*87 1 178 35 37 135 2 12 32 9 40",
            "*87 1 160 97 37 135 1 12 32 9 42",
            "*1",
            "*0 2450",
            "*CDP+",
            "*3201",
            "*0 2450",
            "*2",
            "*98 241 134 0 20 70 39 23 80 19 80 6 8 1 5 0 19 18 18",
            "*1",
            "*0 2450",
            "*0 2450",
            "*2",
            "*1 2450",
            "*88 8 104 30 101 105 30 101 107 30 101 41 200 35 42 200 35 108 30 229 101 30 37 102 34 37",
            "*87 1 104 30 101 0 2 8 72 11 8",
            "*87 1 105 30 101 0 15 12 80 17 25",
            "*87 1 107 30 101 0 1 12 104 12 28",
            "*87 1 41 200 35 251 4 12 52 2 27",
            "*87 1 42 200 35 166 3 12 76 11 10",
            "*87 1 108 30 229 0 129 12 112 11 30",
            "*87 1 101 30 37 2 1 12 112 9 36",
            "*87 1 102 34 37 21 15 12 104 11 45",
            "*1",
            "*0 2450",
            "*CDP+",
            "*3201",
            "*0 2450",
            "*2",
            "*98 241 134 0 4 70 39 97 80 19 34 6 8 1 4 0 19 18 18",
            "*1",
            "*0 2450",
            "*0 2450",
            "*2",
            "*1 2450",
            "*88 4 108 30 229 100 30 37 104 30 37 113 30 37",
            "*87 1 108 30 229 0 143 12 108 0 10",
            "*87 1 100 30 37 200 1 12 72 11 18",
            "*87 1 104 30 37 127 3 12 80 10 48",
            "*87 1 113 30 37 127 3 12 80 10 48",
            "*1",
            "*0 2450",
            "*CDP+",
            "*3201",
            "*0 2450",
            "*2",
            "*98 241 134 0 4 70 50 50 40 8 22 8 12 0 1 0 20 1 7",
            "*1",
            "*0 2450",
            "*0 2450",
            "*2",
            "*1 2450",
            "*88 1 43 20 99",
            "*87 1 43 20 99 126 15 12 82 11 41",
            "*1",
            "*0 2450",
            "*CDP+",
            "*3201",
            "*0 2450",
            "*2",
            "*98 241 134 148 52 70 5 35 68 17 57 7 67 3 4 0 20 1 19",
            "*1",
            "*0 2450",
            "*0 2450",
            "*2",
            "*1 2450",
            "*88 1 35 23 99",
            "*87 1 35 23 99 0 15 6 67 13 0",
            "*1",
            "*0 2450",
            "*CDP+",
            "*3201",
            "*0 2450",
            "*2",
            "*98 241 134 0 4 70 148 41 54 5 57 6 9 2 1 0 20 1 9",
            "*1",
            "*0 2450",
            "*0 2450",
            "*2",
            "*1 2450",
            "*88 1 2 0 35",
            "*87 1 2 0 35 255 1 5 112 1 38 6",
            "*1",
            "*0 2450")
        for(split in listOf(1,7,512)){
            val f=Fake(seq,split)
            val r=f.run(detailJob)
            check(f.released && r.outcome==MiniBenchOutcome.SPP_CONNECTED){r.message+" last "+f.commands.last()}
            check(r.blocks.size==6 && r.blocks.all{it.complete && it.codes.isNotEmpty()})
            check(r.blocks.flatMap{it.codes}.count{it.contains("запись HEX")}==20)
            check(f.commands.count{"_17_" in it}==20)
            check(f.commands.none{"_F2_14_" in it || "_F2_27_" in it})
        }
    }

}
