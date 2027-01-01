package ru.traksos.minidiagnostic

import org.junit.Test

class MercedesCanOemTest {
    private fun truck(model:String,year:Int,make:String="Mercedes-Benz")=checkNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))
    private val v=truck("Actros MP4",2016)
    private val acm=MercedesCanCatalog.routes(v).single{it.address=="3D"}
    private val hw="544553542D313233"
    private val dtc=MercedesCanOem.Request(v,acm,hw,true)
    private val id=MercedesCanOem.Request(v,acm,null,true)
    private val f191="*98 241 145 84 69 83 84 45 49 50 51"
    private val list="*89 2 255 17 34 51 9 68 85 102 8 0 193 2 4 18 52 86 1 68 68 68 4"
    private val opening=listOf("*CDP+","*3201","*0 2450")
    private val closing=listOf("*1","*0 2451")
    private val script=opening+listOf(f191,list)+closing
    private class Fake(val data:List<String>,val fragment:Int=1){
        val commands=mutableListOf<String>()
        val events=mutableListOf<String>()
        var released=false
        fun run(req:MercedesCanOem.Request):MiniBenchResult {
            val inbox=MiniSppInbox()
            val turn=checkNotNull(inbox.begin())
            val result=MercedesCanOem.run(req,{cmd,ms->
                turn.beforeWrite(cmd=="*203")
                if(cmd.startsWith("*668") || cmd.startsWith("*608"))check(ms==12000L)
                commands.add(cmd)
                val raw=data[commands.lastIndex]
                val framed=MiniVolvoRead.Line()
                var reply:String?=null
                for(chunk in ("\u0005"+raw+"\r").chunked(fragment)){
                    reply=framed.feed(chunk.toByteArray(Charsets.US_ASCII))
                }
                checkNotNull(reply).also{turn.response(cmd,it)}
            },{events.add(it)},{})
            released=turn.finish(!result.transportIssue)
            return result
        }
    }

    @Test fun manualBenchPickerNeverRegistersAnAutomaticOemRead(){
        val choices=MercedesCanCatalog.benchChoices
        check(choices.distinct()==choices)
        check(choices.map{it.model}.toSet()==setOf("Actros 4","Actros 5","Antos","Arocs","Atego","Econic"))
        check(choices.flatMap{MercedesCanCatalog.families(it)}.toSet()==setOf(60,61,63,64,65,67,68,92,93))
        check(choices.flatMap{MercedesCanCatalog.routes(it)}.distinct().size==44)
        check(choices.all{!miniGuidedReadAllowed(MiniReadBranch.OEM,it)})
        check(choices.none{it.model=="Actros MP3" || it.system!=null})
    }
    @Test fun exactReadOnEveryMatchingRoute(){
        val families=listOf("Actros 4" to 2016,"Actros MP5" to 2020,"Antos" to 2016,"Arocs" to 2016,
            "Arocs" to 2020,"Atego" to 2019,"Atego" to 2023,"Econic" to 2018,"Econic" to 2023)
        val seen=mutableSetOf<String>()
        val counts=families.map{(model,year)->
            val t=truck(model,year)
            val routes=MercedesCanCatalog.routes(t)
            for(p in routes){
                seen.add(p.address)
                val req=MercedesCanOem.Request(t,p,hw,true)
                check(req.matches(req.events(),req.label) && !req.matches(req.events().drop(1),req.label))
                val f=Fake(script)
                val result=f.run(req)
                check(f.released && result.outcome==MiniBenchOutcome.SPP_CONNECTED)
                val b=result.blocks.single()
                check(b.complete && b.codes.size==5 && b.codes[2]=="DTC 00C102 · статус 04")
                val a=p.address
                val open="*668_1_500_18DA"+a+"F1_18DAF1"+a+"_000_18DA"+a+"F1_02_3E_00_00_00_00_00_00_050_22_F1_91#"
                check(f.commands==listOf("*20A","*201","*203",open,"*608_19_02_FF","*607","*203"))
            }
            routes.size
        }
        check(counts==listOf(36,37,36,37,37,25,22,26,21))
        check(seen.size==44 && seen.size==MercedesCanCatalog.paths.size && "11" in seen)
        check(MercedesCanCatalog.paths.single{it.address=="11"}.profiles==setOf(64))
        check(MercedesCanCatalog.routes(truck("Arocs",2020)).none{it.address=="11"})
    }
    @Test fun noManualAddressOrWrongSelection(){
        for(t in listOf(truck("SK",1995),truck("Axor",2005),truck("Actros MP5",2025),truck("Actros MP3",2012),
            truck("Actros MP4",2016,"Volvo"),truck("Arocs",2026),v.forSystem(TruckSystem.ENGINE))){
            check(MercedesCanCatalog.routes(t).isEmpty())
            check(runCatching{MercedesCanOem.Request(t,acm,null,true)}.isFailure)
        }
        for(value in listOf("FF","00","00FF","1","1Z","*607","01 ".repeat(9),"AB".repeat(129)))
            check(runCatching{MercedesCanOem.Request(v,acm,value,true)}.isFailure)
        check(runCatching{MercedesCanOem.Request(v,acm,hw,false)}.isFailure)
        val copy=MercedesCanCatalog.Path("3D","ACM",setOf(60))
        check(runCatching{MercedesCanOem.Request(v,copy,hw,true)}.isFailure)
        check(!id.matches(dtc.events(),id.label) && !id.matches(id.events(),dtc.label))
    }
    @Test fun identifyAndRefusalNeverAskForCodes(){
        for(n in listOf(1,7,128)){
            val f=Fake(opening.toMutableList().apply{set(1,"*3200")}+f191+closing,n)
            val b=f.run(id).blocks.single()
            check(b.complete && b.linkOnly && b.ecuIdentity=="F191 · "+hw && f.released)
            check(MercedesCanOem.listCommand !in f.commands)
        }
        for(raw in listOf("*98 241 145 42","*98 241 145 255","*127 34 33","*127 34 120")){
            val f=Fake(opening+raw+closing)
            val r=f.run(dtc)
            check(f.released && r.outcome==MiniBenchOutcome.FAILED && !r.blocks.single().complete)
            check(MercedesCanOem.listCommand !in f.commands && f.commands.takeLast(2)==listOf("*607","*203"))
        }
        for(raw in listOf("*!","*255","*98 241 144 99","*98 241 145 300","*127 25 17","*98 241 145 09")){
            val f=Fake(opening+raw+closing)
            check(f.run(dtc).transportIssue && !f.released && f.commands.size==4)
        }
    }
    @Test fun emptyListAndInvalidResponses(){
        val good=Fake(opening+f191+"*89 2 255"+closing)
        val empty=good.run(dtc).blocks.single()
        check(empty.complete && empty.codes.isEmpty() && !empty.linkOnly && good.released)
        for(raw in listOf("*255","*!","*127 25 120","*127 25 33","*89 2 0","*89 2 255 1 2 3",
            "*89 2 1 1 2 3 8","*89 2 255 1 2 3 0","*89 2 255 1 2 3 1 1 2 3 1","*89 2 255 ",
            "*89 2 255 1 2 3 256","*89 2 025","*89 2  4","*89 2 255"+" 1".repeat(2000))){
            val f=Fake(opening+f191+raw+closing)
            val r=f.run(dtc)
            check(f.released && !r.blocks.single().complete && r.outcome==MiniBenchOutcome.FAILED)
        }
    }
    @Test fun partialListSurvivesTransportFailureAndHistoryIsScoped(){
        for(stop in script.indices){
            val f=Fake(script.take(stop))
            val r=f.run(dtc)
            check(!f.released && r.outcome==MiniBenchOutcome.FAILED && f.commands.size==stop+1)
            if(stop>=5)check(r.blocks.single().let{it.codes.size==5 && !it.complete})
        }
        for(i in listOf(0,1,2,5,6)){
            val f=Fake(script.toMutableList().apply{set(i,"*1 2450")})
            val r=f.run(dtc)
            check(!f.released && r.outcome==MiniBenchOutcome.FAILED && f.commands.size==i+1)
            if(i>=5)check(r.blocks.single().codes.size==5)
        }
        val state=MercedesCanResults()
        state.start(dtc,"id","cdp");state.finish("DTC 112233",true)
        repeat(2){state.start(id,"id","cdp");state.finish("Обрыв")}
        check(state.visible(v,"id","cdp").last().contains("DTC 112233"))
        check(state.visible(v,"id","new").isEmpty() && state.visible(v,"other","cdp").isEmpty())
    }

    @Test fun referenceComesOnlyFromTheLastSuccessfulIdentityAndTheSameTarget(){
        val state=MercedesCanResults()
        val block=Fake(opening+f191+closing).run(id).blocks.single()
        state.start(id,"truck","cdp");state.finish("id",true,block)
        check(state.reference(v,"truck","cdp",acm)==hw)
        check(state.reference(v,"truck","other",acm)==null)
        check(state.reference(v,"other","cdp",acm)==null)
        check(state.reference(v,"truck","cdp",MercedesCanCatalog.paths.first{it.address!="3D"})==null)
        check(state.reference(truck("Actros MP4",2017),"truck","cdp",acm)==null)
        for(bad in listOf(block.copy(complete=false),block.copy(id="MB_CAN_01"),
            block.copy(ecuIdentity="F191 · FFFF"),block.copy(linkOnly=false),block.copy(refused=true))){
            state.start(id,"truck","cdp");state.finish("bad",true,bad)
            check(state.reference(v,"truck","cdp",acm)==null)
        }
        state.start(id,"truck","cdp");state.finish("id",true,block)
        state.start(dtc,"truck","cdp")
        check(state.reference(v,"truck","cdp",acm)==null)
        state.finish("lost",false,block)
        check(state.reference(v,"truck","cdp",acm)==null)
    }


}
