package ru.traksos.minidiagnostic

import org.junit.Test

class MiniFh4ReadTest {
    private val engine=MiniDriverStep.Field(CdpBtBenchProfile.VOLVO_FH4_ENGINE)
    private val brakes=MiniDriverStep.Field(CdpBtBenchProfile.VOLVO_FH4_EBS)
    private fun truck(model:String,year:Int=2019)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,MiniTruckPicker.candidates.single{it.maker=="Volvo"},model,year,null))
    private fun plan(model:String="FH4")=requireNotNull(MiniDriverPlan.forTruck(truck(model)))

    @Test fun onlyTwoObservedOpeningsOnTheExactVehicle(){
        val keys=CdpBtBenchProfile.entries.mapNotNull{p->MiniFh4Read.key(p)?.let{p to it}}.toMap()
        check(keys==mapOf(engine.profile to "A10",brakes.profile to "A28"))
        for(model in listOf("FH","FH4")){
            val full=plan(model)
            check(full.permitted(false) && full.primary==listOf(engine,brakes))
            for(step in listOf(engine,brakes)){
                val request=requireNotNull(MiniFh4Read.request(full,step))
                check(request.truck==truck(model) && request.key==keys[step.profile])
                check(request.route.open==step.profile.opening && request.route.open.endsWith("_22_F1_91#"))
                check(!request.direct && !request.d4 && !request.detail)
                val one=requireNotNull(full.onlyBlock(full.blocks().single{it.step==step}))
                check(one.permitted(false) && one.steps(true)==listOf(step))
                check(MiniFh4Read.request(one,step)?.route==request.route)
                check(MiniFh4Read.request(one,if(step==engine)brakes else engine)==null)
            }
        }
    }

    @Test fun explicitExtendedSelectionIsLimitedTo29Calculated18daPairs(){
        val full=plan()
        check(!MiniProtocolSearch.paired(full))
        check(full.extra==MiniFh4Read.more && full.blocks().size==31)
        check(full.steps(false)==listOf(engine,brakes) && full.steps(true).size==31)
        val expected=Routes15.ALL.filter{it.key.startsWith("A") && it.source=="catalog_calculation"}
        check(expected.size==29 && expected.map{it.key}.toSet()==MiniFh4Read.more.map{it.key}.toSet())
        for(step in MiniFh4Read.more){
            val path=Routes15.get(step.key)
            val row=MiniReadCommands.routes(step).single()
            check(row.commands==listOf(path.open,"*608_19_02_FF","*607","*203"))
            check(row.commands.none{it==path.direct})
            check(runCatching{MiniVolvoBatch.request(full,step)}.isFailure)
            val req=MiniVolvoBatch.request(full,step,true)
            check(req.route==path && !req.standard && !req.detail && !req.direct)
            val one=requireNotNull(full.onlyBlock(full.blocks().single{it.step==step}))
            check(one.permitted(false) && one.steps(true)==listOf(step))
            check(MiniVolvoBatch.request(one,step).route==path)
            val wrong=MiniDriverStep.Volvo("B10")
            check(full.onlyBlock(MiniDriverPlan.Block(wrong,wrong.title))==null)
            check(runCatching{MiniVolvoBatch.request(full,wrong,true)}.isFailure)
            check(!full.copy(extra=full.extra+wrong).current())
        }
    }

    @Test fun rejectsOtherVehiclesChangedPlansAndUnrelatedSteps(){
        val full=plan()
        val v=truck("FH4")
        for(other in listOf(truck("FH12",2005),truck("FH4",2018),truck("FH",2020),
            v.forSystem(TruckSystem.ENGINE),v.inSpan(2018..2019)))
            check(MiniFh4Read.request(full.copy(truck=other),engine)==null)
        check(MiniFh4Read.request(full.copy(primary=listOf(engine)),engine)==null)
        check(MiniFh4Read.request(full.copy(requirement=""),engine)==null)
        check(MiniFh4Read.request(full,MiniDriverStep.Field(CdpBtBenchProfile.ISUZU_F_ENGINE))==null)
        check(MiniFh4Read.request(MiniDriverPlan.trailer(false),engine)==null)
    }

    // Synthetic CDP+ replies. Check the sequence after the two adapter preparation passes.
    private fun read(step:MiniDriverStep.Field,id:String="*98 241 145 84 69 83 84",table:String?=null):MiniScanBlock {
        val request=requireNotNull(MiniFh4Read.request(plan(),step))
        val sent=mutableListOf<String>()
        val result=MiniVolvoRead.run(request,emptyMap(),{cmd,_->
            sent.add(cmd)
            when(cmd){
                "*203" -> "*0 2280"
                "*20A" -> "*CDP+"
                "*200" -> "*123456"
                "*201" -> "*3201"
                "*60b" -> "*128"
                "*60bc" -> "*121"
                step.profile.opening -> id
                "*608_19_02_FF" -> requireNotNull(table)
                "*607" -> "*1"
                else -> error(cmd)
            }
        },{},{})
        check(!result.transportIssue)
        val prepare=listOf("*203","*20A","*200","*201","*60b","*60bc","*203","*200","*201","*60b","*60bc")
        val commands=listOfNotNull(step.profile.opening,table?.let{"*608_19_02_FF"},"*607","*203")
        check(sent==prepare+commands)
        return result.blocks.single()
    }

    @Test fun readsOnlyAfterPositiveF191AndDistinguishesEmptyFromRefusal(){
        for(step in listOf(engine,brakes)){
            val found=read(step,table="*89 2 255 17 34 51 9")
            check(found.id=="VOLVO_"+MiniFh4Read.key(step.profile) && found.complete && "112233" in found.codes.single())
            val empty=read(step,table="*89 2 255")
            check(empty.complete && empty.codes.isEmpty())
            val refused=read(step,table="*127 25 49")
            check(!refused.complete && "NRC 31" in refused.readNote.orEmpty())
            for(id in listOf("*255","*127 34 49","*98 241 129 84","*98 241 145 0 255","*98 241 145 32 32")){
                val rejected=read(step,id)
                check(!rejected.complete && rejected.codes.isEmpty())
            }
        }
    }
}
