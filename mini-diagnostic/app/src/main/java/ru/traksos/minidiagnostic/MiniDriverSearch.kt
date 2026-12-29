package ru.traksos.minidiagnostic

import android.bluetooth.BluetoothDevice
import androidx.compose.runtime.*

internal enum class MiniSearchPage { HOME, KIND, TRUCK, TRAILER, REVIEW, MANUAL }

internal class MiniDriverSearch {
    var picker=DriverPickerState()
    var page by mutableStateOf(MiniSearchPage.HOME)
    var selected by mutableStateOf<MiniDriverPlan?>(null)
    var showResult by mutableStateOf(false)
    var running by mutableStateOf(false)
        private set
    var notice by mutableStateOf("")
    var reports by mutableStateOf<List<Pair<String,String>>>(emptyList())
        private set
    var rows by mutableStateOf<List<MiniScanBlock>>(emptyList())
        private set
    var attempt by mutableStateOf<MiniFieldVisit?>(null)
        private set
    private var epoch=0L
    fun select(plan:MiniDriverPlan){
        if(running)return
        showResult=false
        selected=plan
        attempt=null
        reports=emptyList()
        rows=emptyList()
        notice=""
        page=MiniSearchPage.REVIEW
    }
    fun nextVehicle(){
        if(running)return
        epoch++
        selected=null
        attempt=null
        notice=""
        reports=emptyList()
        rows=emptyList()
        showResult=false
        picker=DriverPickerState()
        page=MiniSearchPage.TRUCK
    }
    fun stop(note:String){
        epoch++
        running=false
        notice=note
    }
    /** Each step uses the existing fenced SPP reader and a separate journal.
     * Only the final callback after socket and journal closure may advance.
     */
    fun start(plan:MiniDriverPlan,extra:Boolean,probe:SppProbe,device:BluetoothDevice,
              valid:()->Boolean,update:(String)->Unit,done:(MiniBenchResult)->Unit){
        require(!running && page==MiniSearchPage.REVIEW && selected==plan && plan.current())
        val visit=MiniFieldVisit.start(plan)
        attempt=visit
        val steps=plan.steps(extra)
        val results=MiniStepResults(steps)
        var activeIndex=-1
        val token=++epoch
        running=true
        showResult=true
        reports=emptyList()
        rows=emptyList()
        val vehicle=plan.truck
        var anyResponse=false
        fun end(result:MiniBenchResult,note:String){
            stop(note)
            done(result)
        }
        fun advance(index:Int){
            if(token!=epoch || !running)return
            if(!valid() || selected!=plan || page!=MiniSearchPage.REVIEW || !plan.current()){
                val msg="Условия подключения изменились. Опрос остановлен."
                end(MiniBenchResult(MiniBenchOutcome.FAILED,msg),msg)
                return
            }
            activeIndex=index
            val step=steps[index]
            fun accept(items:List<MiniScanBlock>){
                if(token==epoch && running && activeIndex==index)rows=results.update(index,items)
            }
            val prefix=(index+1).toString()+" из "+steps.size+" · "+step.title
            notice=prefix
            update(prefix)
            val field=(step as? MiniDriverStep.Field)?.profile
            val obd=(step as? MiniDriverStep.Engine)?.profile
            val net=step as? MiniDriverStep.Network
            val trailer=step as? MiniDriverStep.Trailer
            val routes=if(net==null)emptyList() else listOf(net.route)
            val events=when(step){
                is MiniDriverStep.Address->requireNotNull(vehicle).journalEvents(step.profile,!step.profile.canReadList)
                is MiniDriverStep.Engine->step.profile.events()
                is MiniDriverStep.Field->CdpFieldRead.events(step.profile)
                is MiniDriverStep.Network->MiniFieldNetwork.events(plan,step)
                MiniDriverStep.IsuzuTk4->MiniIsuzuTk4.events(plan)
                MiniDriverStep.Scania->requireNotNull(vehicle).scaniaJournalEvents(null)
                is MiniDriverStep.Trailer->listOf(if(step.wabco)"WABCO_ISO7638_CONFIRMED" else "KNORR_ISO7638_CONFIRMED")
            }
            probe.start(device,scania=step==MiniDriverStep.Scania,
                trailerRead=trailer!=null,wabco=trailer?.wabco==true,
                mp3=(step as? MiniDriverStep.Address)?.operation(),
                tk4Plan=plan.takeIf{step==MiniDriverStep.IsuzuTk4},
                btBench=field,obd=obd,j1939Pilot=net!=null,pilotRoutes=routes.toSet(),
                includeStored=net!=null,includeParameters=net!=null,extra=net?.let{ExtraSnapshot.IDENTITY},
                vehicleSelection=visit?.journalLabel(plan.title) ?: vehicle?.label ?: plan.title,
                selectionEvents=events,
                progress={text->if(token==epoch && activeIndex==index)update(prefix+"\n"+text)},
                onOemRow={block,_->accept(listOf(block))},
                onNetworkRows={items,_->accept(items)}
            ){received->
                if(token==epoch && running && activeIndex==index){
                    val reply=MiniFieldReadout.apply(plan,step,received)
                    accept(reply.blocks)
                    val overview=MiniFieldNetwork.from(plan)?.summary(rows,detailed=true)
                    reports=reports+(step.title to (overview?.let{it+"\n\n"}.orEmpty()+reply.message))
                    if(reply.blocks.any{it.responded})anyResponse=true
                    val safe=MiniDriverPlan.canContinue(reply)
                    if(safe && index+1<steps.size)advance(index+1)
                    else {
                        val note=when {
                            reply.journalIssue -> "Опрос остановлен. Ошибка записи журнала. Проверьте уже полученные ответы на экране."
                            !safe -> "Опрос остановлен. Проверьте результаты ниже."
                            !anyResponse && rows.none{it.responded} &&
                                steps.any{it==MiniDriverStep.Engine(MiniObdVehicle.FIELD_AUTO)} ->
                                "Полный список ошибок не получен. Проверьте ответы ниже."
                            !anyResponse && rows.none{it.responded} -> "Связь с блоками не подтверждена. Ошибки не прочитаны."
                            else -> "Опрос завершён · "+reports.size+" из "+steps.size+". Проверьте результаты ниже."
                        }
                        end(reply,note)
                    }
                }
            }
        }
        advance(0)
    }
}

/** A block ID belongs to one reader. Keep its original value for field exports. */
internal class MiniStepResults(private val steps:List<MiniDriverStep>){
    private val blocks=linkedMapOf<Pair<Int,String>,MiniScanBlock>()
    fun update(index:Int,items:List<MiniScanBlock>):List<MiniScanBlock>{
        for(block in items){
            val key=index to block.id
            val old=blocks[key]
            if(old!=null && old.responded && !block.responded)continue
            if(old!=null && old.codes.isNotEmpty() && block.codes.isEmpty())continue
            blocks[key]=block
        }
        return blocks.map{(key,row)->
            if(steps.size==1)row else row.copy(title=row.title+" · этап "+(key.first+1)+" · "+steps[key.first].title)
        }
    }
}
