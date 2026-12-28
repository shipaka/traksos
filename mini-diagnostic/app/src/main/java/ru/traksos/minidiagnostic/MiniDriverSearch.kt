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
    private fun merge(blocks:List<MiniScanBlock>){
        val byKey=rows.associateByTo(linkedMapOf()){it.id}
        for(block in blocks){
            val old=byKey[block.id]
            if(old==null || old.codes.isEmpty() || block.complete || block.codes.isNotEmpty())
                byKey[block.id]=block
        }
        rows=byKey.values.toList()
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
            val step=steps[index]
            val prefix=(index+1).toString()+" из "+steps.size+" · "+step.title
            notice=prefix
            update(prefix)
            val addressed=(step as? MiniDriverStep.Address)?.profile
            val field=(step as? MiniDriverStep.Field)?.profile
            val obd=(step as? MiniDriverStep.Engine)?.profile
            val net=step as? MiniDriverStep.Network
            val trailer=step as? MiniDriverStep.Trailer
            val routes=if(net==null)emptyList() else listOf(net.route)
            val events=when(step){
                is MiniDriverStep.Address->requireNotNull(vehicle).journalEvents(step.profile)
                is MiniDriverStep.Engine->step.profile.events()
                is MiniDriverStep.Field->CdpFieldRead.events(step.profile)
                is MiniDriverStep.Network->{
                    val v=requireNotNull(vehicle)
                    val offer=requireNotNull(MiniSelectedSae.offer(v))
                    require(offer.scope==step.scope && offer.routes.singleOrNull()==step.route &&
                        MiniAutoRead.networkPlan(v,routes,null) is MiniAutoRead.Network)
                    v.journalEvents()+offer.events(routes,true,false)
                }
                MiniDriverStep.Scania->requireNotNull(vehicle).scaniaJournalEvents(null)
                is MiniDriverStep.Trailer->listOf(if(step.wabco)"WABCO_ISO7638_CONFIRMED" else "KNORR_ISO7638_CONFIRMED")
            }
            probe.start(device,scania=step==MiniDriverStep.Scania,
                trailerRead=trailer!=null,wabco=trailer?.wabco==true,
                mp3=addressed?.let{Mp3Operation.Faults(it,verifyRefusalIdle=true)},
                btBench=field,obd=obd,j1939Pilot=net!=null,pilotRoutes=routes.toSet(),
                includeStored=net!=null,vehicleSelection=visit?.journalLabel(plan.title) ?: vehicle?.label ?: plan.title,
                selectionEvents=events,
                progress={text->if(token==epoch)update(prefix+"\n"+text)},
                onOemRow={block,_->if(token==epoch)merge(listOf(block))},
                onNetworkRows={items,_->if(token==epoch)merge(items)}
            ){reply->
                if(token==epoch && running){
                    merge(reply.blocks)
                    reports=reports+(step.title to reply.message)
                    if(reply.outcome==MiniBenchOutcome.SPP_CONNECTED || reply.blocks.any{it.responded})anyResponse=true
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
