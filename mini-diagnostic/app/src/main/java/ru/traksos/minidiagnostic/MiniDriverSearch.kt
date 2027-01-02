package ru.traksos.minidiagnostic

import android.bluetooth.BluetoothDevice
import androidx.compose.runtime.*

internal enum class MiniSearchPage { HOME, KIND, TRUCK, TRAILER, REVIEW, MANUAL }

internal class MiniDriverSearch {
    var browser by mutableStateOf<MiniRouteBrowser?>(null)
    var garage by mutableStateOf<MiniGarageCard?>(null)
    var tuning by mutableStateOf(false)
    var direct=false
    var manualPlan=false
    // A saved result stays readable when the temporary grant ends, but reopening
    // a restricted review must not put the operator back into manual controls.
    fun leaveRestrictedPage(){
        if(running || (page==MiniSearchPage.REVIEW && showResult))return
        tuning=false
        when(page){
            MiniSearchPage.MANUAL -> home()
            MiniSearchPage.TRUCK -> if(picker.byDiagram)catalog()
            MiniSearchPage.REVIEW -> if(manualPlan || picker.byDiagram || selected?.manualReviewOnly()==true)catalog()
            else -> Unit
        }
    }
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
        browser=null;tuning=false;direct=false;manualPlan=false;manualVolvo=null;garage=null;trail=null;page=MiniSearchPage.HOME
    }
    fun catalog(){
        tuning=false;direct=false;manualPlan=false;manualVolvo=null;garage=null;notice="";picker=DriverPickerState();page=MiniSearchPage.KIND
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
    private var progress by mutableStateOf<MiniDriverProgress?>(null)
    private var currentId by mutableStateOf<String?>(null)
    var position by mutableStateOf(0)
        private set
    var total by mutableStateOf(0)
        private set
    private var obdStarted=false
    var missingStepData by mutableStateOf(false)
        private set
    var known:Set<String> = emptySet()
        private set
    val snapshot:MiniBlockSnapshot? get(){
        val queue=progress?.visibleQueue(rows).orEmpty()
        if(rows.isEmpty() && queue.isEmpty())return null
        return MiniBlockSnapshot(rows,queue,currentId,notice=notice,
            linkChecks=progress?.linkIds.orEmpty(),incomplete=missingStepData,known=known)
    }
    private fun resetProgress(value:MiniDriverProgress?=null){
        position=0
        total=0
        progress=value
        currentId=null
        obdStarted=false
        missingStepData=false
        known=emptySet()
    }
    private var epoch=0L
    val sessionEpoch get()=epoch
    fun select(plan:MiniDriverPlan){
        if(running)return
        if(garage?.let{!miniMatches(it,plan)}==true){
            notice="Профиль не соответствует году или марке машины. Выберите другое исполнение."
            return
        }
        epoch++
        tap(MiniTap.PROFILE)
        syncMessage=""
        showResult=false
        selected=plan
        attempt=null
        resetProgress()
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
        resetProgress()
        notice=""
        reports=emptyList()
        rows=emptyList()
        showResult=false
        syncMessage="";trail=null;catalog()
    }
    fun stop(note:String){
        missingStepData=true
        finish(note)
    }
    private fun finish(note:String){
        epoch++
        running=false
        currentId=null
        val counts=progress?.summary(rows,obdStarted).orEmpty()
        // The compact summary is already shown by MiniBlockOverview.
        // Keep counts of planned addresses only in the detailed report.
        notice=note
        if(counts.isNotBlank())reports=reports.mapIndexed{i,pair->
            if(i==reports.lastIndex)pair.first to (pair.second+"\n"+counts) else pair
        }
    }
    private fun merge(blocks:List<MiniScanBlock>){
        rows=MiniProtocolSearch.merge(rows,blocks)
    }
    /** Each step uses the existing fenced SPP reader and a separate journal.
     * Advance only after the operation is finalized. Pin any held link across all steps.
     */
    fun start(plan:MiniDriverPlan,extra:Boolean,probe:SppProbe,device:BluetoothDevice,
              heldId:Long?=null,previousEquipment:Set<String> = emptySet(),valid:()->Boolean,update:(String)->Unit,done:(MiniBenchResult)->Unit){
        require(!running && page==MiniSearchPage.REVIEW && selected==plan && plan.current())
        require(!plan.discoversNetwork || (heldId!=null && !extra))
        val visit=if(plan.socket!=null)null else MiniFieldVisit.start(plan)
        attempt=visit
        val steps=plan.steps(extra)
        val meter=MiniDriverProgress(plan,steps)
        resetProgress(meter)
        known=previousEquipment
        total=steps.size
        val token=++epoch
        running=true
        showResult=true
        reports=emptyList()
        rows=emptyList()
        val vehicle=plan.truck
        var anyResponse=false
        fun end(result:MiniBenchResult,note:String){
            if(!MiniDriverPlan.canContinue(result))missingStepData=true
            finish(note)
            done(result)
        }
        fun advance(index:Int){
            if(token!=epoch || !running)return
            if((heldId!=null && MiniSppSessionOwner.held(device)!=heldId) || !valid() || selected!=plan || page!=MiniSearchPage.REVIEW || !plan.current()){
                val msg="Условия подключения изменились. Опрос остановлен."
                end(MiniBenchResult(MiniBenchOutcome.FAILED,msg),msg)
                return
            }
            position=index+1
            val step=steps[index]
            probe.record?.trace?.apply{add(MiniTap.STEP,index+1);this.step(step)}
            val stepTitle=if(plan.pgrSeven)"Scania · 7 блоков" else plan.block?.title ?: step.title
            currentId=meter.current(step)
            if(step is MiniDriverStep.Engine)obdStarted=true
            val prefix=meter.label(step,index,steps.size,stepTitle)
            notice=prefix
            update(prefix)
            val fh4=(step as? MiniDriverStep.Field)?.let{
                if(MiniFh4Read.key(it.profile)!=null)requireNotNull(MiniFh4Read.request(plan,it)) else null
            }
            val field=(step as? MiniDriverStep.Field)?.profile?.takeIf{fh4==null}
            val obd=(step as? MiniDriverStep.Engine)?.profile
            val net=step as? MiniDriverStep.Network
            val trailer=step as? MiniDriverStep.Trailer
            val routes=if(net==null)emptyList() else listOf(net.route)
            val volvo=fh4 ?: (step as? MiniDriverStep.Volvo)?.let{MiniVolvoBatch.request(plan,it,extra)}
            val catalog=when(step){
                is MiniDriverStep.Uds -> MiniUdsSession.request(plan,step)
                is MiniDriverStep.Man -> MiniManSelection.request(plan,step)
                is MiniDriverStep.Catalog500 -> MiniScania500Route.request(plan,step,extra)
                else -> null
            }
            val events=when(step){
                is MiniDriverStep.Uds,is MiniDriverStep.Man,is MiniDriverStep.Catalog500 -> requireNotNull(catalog).events
                is MiniDriverStep.Volvo -> requireNotNull(volvo).events()
                is MiniDriverStep.Address->requireNotNull(vehicle).journalEvents(step.profile,!step.profile.canReadList)
                is MiniDriverStep.Engine->plan.engineDiagram?.events(plan,step) ?: step.profile.events()
                is MiniDriverStep.Field->fh4?.events() ?: CdpFieldRead.events(step.profile)
                is MiniDriverStep.Network->MiniFieldNetwork.events(plan,step)
                MiniDriverStep.IsuzuTk4->MiniIsuzuTk4.events(plan)
                MiniDriverStep.Scania->requireNotNull(vehicle).scaniaJournalEvents(plan.block?.scaniaAddress,plan.scaniaPass)
                is MiniDriverStep.Trailer->listOf(if(step.wabco)"WABCO_ISO7638_CONFIRMED" else "KNORR_ISO7638_CONFIRMED")
            }
            probe.start(device,heldId=heldId,scania=step==MiniDriverStep.Scania,
                scaniaTarget=plan.block?.scaniaAddress,scaniaGroup=plan.takeIf{it.scaniaPass!=ScaniaS6.Pass.TRUCK},
                trailerRead=trailer!=null,wabco=trailer?.wabco==true,
                mp3=(step as? MiniDriverStep.Address)?.operation(),
                addressedPlan=plan.takeIf{heldId!=null && step is MiniDriverStep.Address},
                tk4Plan=plan.takeIf{step==MiniDriverStep.IsuzuTk4},
                btBench=field,obd=obd,j1939Pilot=net!=null,pilotRoutes=routes.toSet(),
                connectionMethod=if(plan.discoversNetwork)CdpJ1939Connection.EOBD else CdpJ1939Connection.DIRECT,
                includeStored=net!=null && !plan.discoversNetwork,includeParameters=net!=null && !plan.discoversNetwork,
                extra=net?.takeUnless{plan.discoversNetwork}?.let{ExtraSnapshot.IDENTITY},
                volvo=volvo,catalogSession=catalog,
                vehicleSelection=catalog?.label ?: volvo?.label ?: visit?.journalLabel(plan.title) ?: (if(plan.requiresMaster || plan.socket!=null)plan.title else vehicle?.label ?: plan.title),
                selectionEvents=events,
                progress={text->if(token==epoch && running){
                    if(trailer?.wabco==true)notice=text
                    update(prefix+"\n"+text)
                }},
                onOemRow={block,note->if(token==epoch && running){
                    merge(listOf(MiniProtocolGuide.tag(step,block)))
                    if(step==MiniDriverStep.Scania){
                        currentId=block.id
                        notice=note
                        update(note)
                    }
                }},
                onNetworkRows={items,_->if(token==epoch && running)merge(items.map{MiniProtocolGuide.tag(step,it)})}
            ){received->
                if(token==epoch && running){
                    val reply=MiniFieldReadout.apply(plan,step,received)
                    if(meter.missing(step,reply,known))missingStepData=true
                    merge(reply.blocks.map{MiniProtocolGuide.tag(step,meter.resultRow(step,reply,it))})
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
                            !safe -> "Опрос остановлен. Проверьте результаты ниже."
                            meter.queue.isNotEmpty() -> if(missingStepData)"Получены не все результаты." else ""
                            !anyResponse && rows.none{it.responded} &&
                                steps.any{it==MiniDriverStep.Engine(MiniObdVehicle.FIELD_AUTO)} ->
                                "Полный список ошибок не получен. Проверьте ответы ниже."
                            !anyResponse && rows.none{it.responded} -> "Связь с блоками не подтверждена. Ошибки не прочитаны."
                            missingStepData -> "Получены не все результаты. Проверьте ответы по этапам."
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


internal fun MiniDriverPlan.manualReviewOnly()=requiresMaster || block!=null || standard!=null || pgrSeven || chassisOnly
