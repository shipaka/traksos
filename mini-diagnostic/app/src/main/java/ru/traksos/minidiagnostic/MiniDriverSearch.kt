package ru.traksos.minidiagnostic

import android.bluetooth.BluetoothDevice
import androidx.compose.runtime.*

internal enum class MiniSearchPage { HOME, KIND, TRUCK, TRAILER, REVIEW, MANUAL }

internal class MiniDriverSearch {
    var browser by mutableStateOf<MiniRouteBrowser?>(null)
    var garage by mutableStateOf<MiniGarageCard?>(null)
    var direct=false
    var manualPlan=false
    private var manualVolvo:MiniSelectedRead?=null
    // Navigation only. A catalogue choice cannot authorize a command or reconnect.
    fun openVolvo(v:MiniSelectedRead,master:Boolean,available:Boolean):Boolean {
        if(!master || !available || running || page!=MiniSearchPage.KIND || v.system!=null ||
            !MiniVolvoRead.offered(v.make,v.model,v.year))return false
        val make=MiniTruckPicker.candidates.singleOrNull{it.maker==v.make} ?: return false
        if(MiniSelectedRead.truck(VehicleKind.TRUCK,make,v.model,v.year,null)!=v ||
            MiniVolvoRead.routes(v).isEmpty())return false
        nextVehicle()
        manualVolvo=v
        page=MiniSearchPage.MANUAL
        return true
    }
    fun leaveVolvo(v:MiniSelectedRead?):Boolean {
        if(running || page!=MiniSearchPage.MANUAL || v==null || v!=manualVolvo)return false
        catalog()
        return true
    }
    var syncMessage by mutableStateOf("")
    var trail:MiniTrace?=null
    fun tap(action:MiniTap){trail?.add(action)}
    fun home(){
        if(running)return
        browser=null;direct=false;manualPlan=false;manualVolvo=null;garage=null;trail=null;page=MiniSearchPage.HOME
    }
    fun catalog(){
        direct=false;manualPlan=false;manualVolvo=null;garage=null;notice="";picker=DriverPickerState();page=MiniSearchPage.KIND
    }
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
        if(garage?.let{!miniMatches(it,plan)}==true){
            notice="Профиль не соответствует году или марке машины. Выберите другое исполнение."
            return
        }
        tap(MiniTap.PROFILE)
        syncMessage=""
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
        syncMessage="";trail=null;catalog()
    }
    fun stop(note:String){
        epoch++
        running=false
        notice=note
    }
    private fun merge(blocks:List<MiniScanBlock>){
        rows=MiniProtocolSearch.merge(rows,blocks)
    }
    /** Each step uses the existing fenced SPP reader and a separate journal.
     * Advance only after the operation is finalized. Pin any held link across all steps.
     */
    fun start(plan:MiniDriverPlan,extra:Boolean,probe:SppProbe,device:BluetoothDevice,
              heldId:Long?=null,valid:()->Boolean,update:(String)->Unit,done:(MiniBenchResult)->Unit){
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
            if((heldId!=null && MiniSppSessionOwner.held(device)!=heldId) || !valid() || selected!=plan || page!=MiniSearchPage.REVIEW || !plan.current()){
                val msg="Условия подключения изменились. Опрос остановлен."
                end(MiniBenchResult(MiniBenchOutcome.FAILED,msg),msg)
                return
            }
            val step=steps[index]
            probe.record?.trace?.apply{add(MiniTap.STEP,index+1);this.step(step)}
            val stepTitle=if(plan.pgrSeven)"Scania · 7 блоков" else plan.block?.title ?: step.title
            val prefix=(index+1).toString()+" из "+steps.size+" · "+stepTitle
            notice=prefix
            update(prefix)
            val field=(step as? MiniDriverStep.Field)?.profile
            val obd=(step as? MiniDriverStep.Engine)?.profile
            val net=step as? MiniDriverStep.Network
            val trailer=step as? MiniDriverStep.Trailer
            val routes=if(net==null)emptyList() else listOf(net.route)
            val volvo=(step as? MiniDriverStep.Volvo)?.let{MiniVolvoBatch.request(plan,it)}
            val events=when(step){
                is MiniDriverStep.Volvo -> requireNotNull(volvo).events()
                is MiniDriverStep.Address->requireNotNull(vehicle).journalEvents(step.profile,!step.profile.canReadList)
                is MiniDriverStep.Engine->plan.engineDiagram?.events(plan,step) ?: step.profile.events()
                is MiniDriverStep.Field->CdpFieldRead.events(step.profile)
                is MiniDriverStep.Network->MiniFieldNetwork.events(plan,step)
                MiniDriverStep.IsuzuTk4->MiniIsuzuTk4.events(plan)
                MiniDriverStep.Scania->requireNotNull(vehicle).scaniaJournalEvents(plan.block?.scaniaAddress,plan.scaniaPass)
                is MiniDriverStep.Trailer->listOf(if(step.wabco)"WABCO_ISO7638_CONFIRMED" else "KNORR_ISO7638_CONFIRMED")
            }
            probe.start(device,heldId=heldId,scania=step==MiniDriverStep.Scania,
                scaniaTarget=plan.block?.scaniaAddress,scaniaGroup=plan.takeIf{it.scaniaPass!=ScaniaS6.Pass.TRUCK},
                trailerRead=trailer!=null,wabco=trailer?.wabco==true,
                mp3=(step as? MiniDriverStep.Address)?.operation(),
                tk4Plan=plan.takeIf{step==MiniDriverStep.IsuzuTk4},
                btBench=field,obd=obd,j1939Pilot=net!=null,pilotRoutes=routes.toSet(),
                includeStored=net!=null,includeParameters=net!=null,extra=net?.let{ExtraSnapshot.IDENTITY},
                volvo=volvo,
                vehicleSelection=volvo?.label ?: visit?.journalLabel(plan.title) ?: (if(plan.requiresMaster)plan.title else vehicle?.label ?: plan.title),
                selectionEvents=events,
                progress={text->if(token==epoch && running){
                    if(trailer?.wabco==true)notice=text
                    update(prefix+"\n"+text)
                }},
                onOemRow={block,_->if(token==epoch)merge(listOf(block))},
                onNetworkRows={items,_->if(token==epoch)merge(items)}
            ){received->
                if(token==epoch && running){
                    val reply=MiniFieldReadout.apply(plan,step,received)
                    merge(reply.blocks)
                    probe.record?.trace?.add(if(reply.blocks.any{it.responded})MiniTap.REPLY else MiniTap.NO_REPLY,reply.blocks.size)
                    val overview=MiniFieldNetwork.from(plan)?.summary(rows,detailed=true)
                    reports=reports+(stepTitle to (overview?.let{it+"\n\n"}.orEmpty()+reply.message))
                    if(reply.blocks.any{it.responded})anyResponse=true
                    val safe=MiniDriverPlan.canContinue(reply)
                    if(safe && index+1<steps.size)advance(index+1)
                    else {
                        val note=when {
                            reply.journalIssue -> "Опрос остановлен. Ошибка записи журнала. Проверьте уже полученные ответы на экране."
                            trailer?.wabco==true -> when(reply.outcome){
                                MiniBenchOutcome.SPP_CONNECTED -> "Autocom подтвердил обмен. Идентификация ЭБУ не выполнена."
                                MiniBenchOutcome.SPP_NO_ECU_DATA -> "Связь с ЭБУ не подтверждена."
                                else -> "Проверка связи не завершена."
                            }
                            plan.pgrSeven && reply.blocks.isNotEmpty() -> {
                                val complete=reply.blocks.count{it.responded && it.complete}
                                val summary="Списки ошибок получены · "+complete+" из 7"
                                if(!safe)"Опрос остановлен. "+summary else summary
                            }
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
