package ru.traksos.minidiagnostic

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import java.util.UUID
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.launch

// SPP transport. Vehicle pilot restricted to documented fixed J1939 DM1 route.
@SuppressLint("MissingPermission")
internal class SppProbe(context: Context, private val journal: AutocomLocalJournal) {
    private val appContext = context.applicationContext
    private val adapter = (appContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
    private val handler = Handler(Looper.getMainLooper())
    private var active: BluetoothSocket? = null
    private var lease: MiniSppTransportFence.Lease? = null
    private val fence = MiniSppTransportFence.process
    private var retained = false
    private var inbox:MiniSppInbox?=null
    private var borrowed:MiniSppBorrow?=null
    fun awaitingSync():Boolean = retained && inbox?.awaitingSync()==true
    fun borrow(generation:Long,j1939:Boolean=false):MiniSppBorrow? {
        val socket=active ?: return null
        val parent=journalSession ?: return null
        if(!retained || !socket.isConnected || lease==null)return null
        val input=inbox?.begin(j1939) ?: return null
        return MiniSppBorrow(generation,socket,parent,input)
    }
    // All return/abort decisions are made on the owner thread. The turn itself
    // invalidates stale writer calls under its lock.
    private fun loanStillHeld(loan:MiniSppBorrow):Boolean {
        val owner=MiniSppSessionOwner.state.value
        return owner.generation==loan.generation &&
            MiniSppSessionOwner.held(owner.device)==loan.generation && loan.socket.isConnected
    }
    internal var record:MiniReadRecord?=null
    private var journalSession: AutocomLocalJournal.Session? = null
    private var pendingOemRows: MiniOemRowDelivery? = null
    private var pendingOemReceiver: ((MiniScanBlock,String)->Unit)? = null
    @Volatile private var epoch = 0L
    // Main-thread lifecycle events refer only to this existing session. No TX.
    fun lifecycleEvent(code:String):Boolean {
        val current=journalSession ?: return false
        return runCatching { current.event(code) }.isSuccess
    }
    fun supported(): Boolean = adapter != null
    fun enabled(): Boolean = adapter?.isEnabled == true
    fun paired(): List<BluetoothDevice> = if (adapter?.isEnabled == true)
        adapter.bondedDevices.orEmpty().sortedWith(compareBy<BluetoothDevice> { CdpAdapterDiscovery.priority(it.name) }.thenBy { it.name.orEmpty() }) else emptyList()
    fun stop(reason: String = "CANCELLED", detail: String = "", terminal: String? = null,
             preservePending: Boolean = false): MiniSppCloseResult {
        epoch++
        handler.removeCallbacksAndMessages(null)
        val receiver=pendingOemReceiver
        val observations=pendingOemRows?.close(preservePending).orEmpty()
        pendingOemRows=null
        pendingOemReceiver=null
        inbox?.stop()
        inbox=null
        // A cancelled read can keep the foreground socket only if it never
        // reached a write attempt and the old turn is atomically fenced.
        // A failed/uncertain exchange, device change or explicit disconnect
        // retains the existing conservative close path.
        val loan=borrowed
        borrowed=null
        val unsentReturned=loan!=null && terminal==null && reason in setOf("CANCELLED","APP_BACKGROUND") &&
            journalSession!=null && loanStillHeld(loan) && loan.input.releaseUnsent()
        val aborted=if(unsentReturned)null else loan?.let{MiniSppSessionOwner.abort(appContext,it)}
        val oldLease = lease
        val socket = active
        lease = null
        active = null
        val closed = if(aborted!=null)aborted.socketClosed else if(oldLease!=null) fence.release(oldLease) { socket?.close(); Unit } else socket==null && !fence.closeUnconfirmed()
        val session = journalSession
        journalSession = null
        val outcome = terminal ?: MiniSppJournalOutcome.stop(retained,reason)
        retained = false
        val close = MiniSppCloseResult(socketClosed=closed)
        val returnMarker=if(unsentReturned)runCatching{checkNotNull(session).event("SPP_RETAINED_UNSENT")}.isSuccess else true
        val stopDetail=if(unsentReturned)"Опрос остановлен до записи в сокет. Причина: "+reason else detail
        val saved = session?.let { journal.end(it,close.terminal(outcome),close.detail(stopDetail)) } ?: true
        val retained=unsentReturned && returnMarker && saved && close.socketClosed
        // A journal failure must not leave the borrowed foreground socket
        // available for another read, even when the turn was already released.
        val lateAbort=if(unsentReturned && !retained)loan?.let{MiniSppSessionOwner.abort(appContext,it)} else null
        // The socket/lease and journal are finalized before any UI callback.
        // Callers preserving observations still own the old screen at this point.
        if(receiver!=null)MiniOemRowDelivery.deliver(observations,receiver)
        return close.copy(socketClosed=close.socketClosed && lateAbort?.socketClosed!=false,
            journalSaved=saved && returnMarker && aborted?.journalSaved!=false && lateAbort?.journalSaved!=false,
            retainedLink=retained)
    }
    fun start(device: BluetoothDevice, listen: Boolean = false, metadata: Boolean = false, identityOnly: Boolean = false, j1939Bench: Boolean = false, isolatedDm1: CdpIsolatedDm1? = null, j1939Pilot: Boolean = false, connectionMethod:CdpJ1939Connection=CdpJ1939Connection.DIRECT, pilotRoutes: Set<CdpJ1939Route> = setOf(CdpJ1939Route.CAN_6_14_250), includeStored: Boolean = false, includeParameters: Boolean = false, seriesRead: CdpJ1939ParameterRead? = null, extra: ExtraSnapshot? = null, groupOnly: Boolean = false, mp3: Mp3Operation? = null, addressedPlan:MiniDriverPlan?=null, scania:Boolean=false, trailerRead:Boolean=false, wabco:Boolean=false, scaniaTarget:String?=null, scaniaGroup:MiniDriverPlan?=null, btBench:CdpBtBenchProfile?=null, obd:MiniObdVehicle?=null, tk4Plan:MiniDriverPlan?=null, volvo:MiniVolvoRead.Request?=null, catalogSession:MiniCatalogSession?=null, mbCan:MercedesCanOem.Request?=null, heldId:Long?=null, selectionEvents: List<String> = emptyList(), vehicleSelection:String="", unsent:(String)->Unit={}, onOpened: () -> Unit = {}, onLinkLost: (MiniBenchResult) -> Unit = {}, progress: (String) -> Unit = {}, onNetworkRows:(List<MiniScanBlock>,String)->Unit={_,_->}, onOemRow:(MiniScanBlock,String)->Unit={_,_->}, onSnapshot: (J1939SnapshotPreview) -> Unit = {}, onLiveBatch:(J1939LiveBatch)->Unit={}, result: (MiniBenchResult) -> Unit) {
        require(!connectionMethod.usesSearch || (j1939Pilot && heldId!=null && CdpJ1939Eobd.eligible(pilotRoutes) &&
            !includeStored && !includeParameters && seriesRead==null && extra==null && !groupOnly))
        require(isolatedDm1 == null || (j1939Bench && selectionEvents.isEmpty()))
        val genericRead=MiniGenericJ1939.journalEvent in selectionEvents
        require(!genericRead || (j1939Pilot && vehicleSelection.startsWith(MiniGenericJ1939.journalLabel)
            && MiniGenericJ1939.canStart(pilotRoutes,seriesRead!=null || extra!=null,null)
            && selectionEvents.none{it.startsWith("SEL_") || it=="SELECTED_READ_V1"}))
        val scaniaPass=scaniaGroup?.scaniaPass ?: ScaniaS6.Pass.TRUCK
        require(scania || (scaniaGroup==null && scaniaTarget==null))
        require(scaniaPass!=ScaniaS6.Pass.ARCHIVE)
        if(scania)ScaniaS6.targets(scaniaTarget,scaniaPass)
        require((scaniaPass==ScaniaS6.Pass.SEVEN)==("SEL_MODE_SCANIA_PGR7" in selectionEvents))
        if(scaniaGroup!=null){
            require(scaniaGroup.current() && scaniaGroup.primary.singleOrNull()==MiniDriverStep.Scania)
            require(scaniaPass!=ScaniaS6.Pass.TRUCK && scaniaTarget==scaniaGroup.block?.scaniaAddress)
            require(requireNotNull(scaniaGroup.truck).scaniaJournalEvents(scaniaTarget,scaniaPass)==selectionEvents)
        }
        require(extra!=ExtraSnapshot.SCANIA || (!genericRead && j1939Pilot && MiniGenericJ1939.scaniaExtraEvent in selectionEvents && vehicleSelection.startsWith("Scania · ")))
        require(obd==null || selectionEvents==obd.events())
        val tk4=tk4Plan!=null
        require(tk4==(MiniIsuzuTk4.confirmed in selectionEvents))
        require(tk4Plan==null || (!wabco && MiniIsuzuTk4.valid(tk4Plan,selectionEvents,vehicleSelection)))
        require((mbCan!=null)==(MercedesCanOem.confirmed in selectionEvents))
        require(mbCan==null || (!wabco && mbCan.matches(selectionEvents,vehicleSelection)))
        require((catalogSession is MiniScania500Route)==(MiniScania500Route.CONFIRMED in selectionEvents))
        require((catalogSession is MiniUdsSession)==(MiniUdsSession.CONFIRMED in selectionEvents))
        require((catalogSession is MiniManSelection)==(MiniManSelection.CONFIRMED in selectionEvents))
        require(catalogSession==null || !wabco && catalogSession.matches(selectionEvents,vehicleSelection))
        require((volvo!=null && !volvo.standard)==("VOLVO_CABLE_POWER_CONFIRMED" in selectionEvents))
        require((volvo?.standard==true)==("SAE1587_CABLE_POWER_CONFIRMED" in selectionEvents))
        require(volvo==null || (!wabco && volvo.matches(selectionEvents,vehicleSelection)))
        require((mp3 is Mp3Operation.Composition)==(ActrosGmRead.confirmed in selectionEvents))
        if(mp3 is Mp3Operation.Composition)require(!wabco && mp3.matches(selectionEvents,vehicleSelection))
        val fieldRead="FIELD_CABLE_POWER_CONFIRMED" in selectionEvents
        require((btBench!=null)==(fieldRead || "BT_BENCH_ISOLATED_CONFIRMED" in selectionEvents))
        require(btBench==null || CdpFieldRead.valid(btBench,selectionEvents))
        require(listOf(listen,metadata,identityOnly,j1939Bench,j1939Pilot,scania,trailerRead,mp3!=null,btBench!=null,obd!=null,tk4,volvo!=null,catalogSession!=null,mbCan!=null).count { it } <= 1)
        require(extra==null || (j1939Pilot && includeParameters && seriesRead==null && pilotRoutes.size==1))
        require(!groupOnly || extra?.shortProfile==false)
        require(!j1939Pilot || pilotRoutes.isNotEmpty())
        require(!(includeStored || includeParameters) || j1939Pilot)
        require(seriesRead == null || (includeParameters && pilotRoutes.size == 1))
        val heldAddress=heldId!=null && mp3 is Mp3Operation.Faults
        require(heldAddress==(addressedPlan!=null))
        if(addressedPlan!=null)require(mp3 is Mp3Operation.Faults && !wabco &&
            addressedPlan.matchesHeld(mp3,selectionEvents,vehicleSelection))
        require(heldId==null || heldAddress || mp3 is Mp3Operation.Composition || fieldRead || tk4 || mbCan!=null || volvo!=null || catalogSession!=null || obd!=null || j1939Pilot)
        val previous = stop("REPLACED")
        if(!previous.safeToContinue) {
            unsent("PREVIOUS_SESSION_UNSAFE")
            result(MiniBenchResult(MiniBenchOutcome.FAILED,
                previous.note()+"\nНовые команды не отправлялись.",
                journalIssue=!previous.journalSaved,transportIssue=!previous.socketClosed))
            return
        }
        if(heldId!=null && !j1939Pilot && MiniSppSessionOwner.awaitingSync(device)){
            unsent("ADAPTER_SYNC_REQUIRED")
            result(MiniBenchResult(MiniBenchOutcome.FAILED,MiniConnectionStatus.SYNC_NOTICE+" Запросы не отправлены."))
            return
        }
        val loan=heldId?.let { MiniSppSessionOwner.borrow(it,device,j1939Pilot) }
        if(heldId!=null && loan==null){
            unsent("ADAPTER_BUSY")
            result(MiniBenchResult(MiniBenchOutcome.FAILED,
                "Соединение занято или изменилось. Проверьте адаптер. Команды не отправлены.",transportIssue=true))
            return
        }
        borrowed=loan
        if(loan==null)lease = fence.acquire()
        if(loan==null && lease==null) {
            unsent("ADAPTER_BUSY")
            result(MiniBenchResult(MiniBenchOutcome.FAILED,
                fence.unavailableMessage()+"\nНовые команды не отправлялись.",transportIssue=true))
            return
        }
        val holdLink = catalogSession==null && mbCan==null && volvo==null && !tk4 && obd==null && btBench==null && !trailerRead && !scania && mp3==null && !listen && !metadata && !identityOnly && !j1939Bench && !j1939Pilot
        val token = epoch
        val session = try {
            val mode=when { obd!=null -> "obdCan"; fieldRead || tk4 || mbCan!=null || volvo!=null || catalogSession!=null -> "fieldRead"; btBench!=null -> "btBench"; wabco -> "wabcoTebs"; trailerRead -> "knorrTebs"; scania -> "scaniaS6"; mp3!=null -> "mp3snapshot"; j1939Pilot -> "j1939pilot"; j1939Bench -> "j1939bench"; identityOnly -> "identity"; metadata -> "metadata"; listen -> "passive"; else -> "link" }
            if(loan==null)journal.begin(mode,System.currentTimeMillis()){SystemClock.elapsedRealtime()}
            else journal.beginHeld(loan.parent,mode,System.currentTimeMillis()){SystemClock.elapsedRealtime()}
        } catch (_: Exception) {
            stop("FAILED")
            result(MiniBenchResult(MiniBenchOutcome.FAILED,"Не удалось начать локальный журнал. Проверьте свободное место и лимит журнала (4000 сеансов или 128 МиБ). Экспортируйте записи и при необходимости очистите журнал. Команды не отправлялись.",journalIssue=true)); return
        }
        session.trace=record?.trace
        journalSession = session
        val oemRows=MiniOemRowDelivery()
        pendingOemRows=oemRows
        pendingOemReceiver=onOemRow
        fun fail(reason: String) {
            val close = stop("FAILED",reason,terminal="FAILED")
            result(MiniBenchResult(MiniBenchOutcome.FAILED,reason)
                .transportFinalized(close.socketClosed)
                .journalFinalized(close.journalSaved,"Журнал сохранён.","Ошибка записи журнала."))
        }
        // Persist the selected context before opening RFCOMM or sending commands.
        try {
            when(mp3) {
                is Mp3Operation.Composition -> {
                    session.event("SELECTED_MP3_GM_INVENTORY")
                    session.networkSelection(vehicleSelection)
                }
                is Mp3Operation.Faults -> session.event("SELECTED_MP3_FAULTS_"+mp3.profile.name)
                is Mp3Operation.Snapshot -> session.event("SELECTED_MP3_SNAPSHOT_"+mp3.block.name)
                null -> Unit
            }
            if(j1939Pilot || trailerRead || scania || btBench!=null || obd!=null || tk4 || mbCan!=null || volvo!=null || catalogSession!=null) session.networkSelection(vehicleSelection)
            isolatedDm1?.let { session.event(it.event) }
            selectionEvents.forEach { session.event(it) }
        } catch (_: Exception) {
            fail("Не удалось записать выбранную машину и блок. Команды не отправлялись.")
            return
        }
        try {
            if (!supported()) { fail("Телефон не поддерживает Bluetooth Classic."); return }
            if (!enabled()) { fail("Bluetooth выключен. Включите его и повторите."); return }
            if (device.bondState != BluetoothDevice.BOND_BONDED) {
                fail("Сопряжение потеряно. Выполните сопряжение в настройках Android."); return
            }
        } catch (_: SecurityException) {
            fail("Нет разрешения на Bluetooth. Разрешите доступ к ближайшим устройствам."); return
        } catch (e: Exception) {
            fail("Не удалось проверить состояние Bluetooth (" + e.javaClass.simpleName + ")."); return
        }
        var latestProgress = ""
        fun report(message: String) { handler.post { if (token == epoch) { latestProgress = message; progress(message) } } }
        report(if(loan==null)"Открываем Bluetooth SPP…" else "Используем подключённый адаптер.")
        val socket = loan?.socket ?: try {
            device.createRfcommSocketToServiceRecord(UUID.fromString("00001101-0000-1000-8000-00805F9B34FB"))
        } catch (_: Exception) {
            fail("Не удалось открыть RFCOMM"); return
        }
        if(loan==null)active = socket
        val reader=if(holdLink)MiniSppInbox().also{inbox=it} else null
        fun finish(message: MiniBenchResult, completed:Boolean=false, deadlineReached:Boolean=false) {
            if (token != epoch) return
            // A watchdog can return only an untouched, non-quarantined turn.
            // After a write, ordinary completion still requires the existing
            // attestation (or the explicitly parked J1939 path).
            val tail=if(mp3 is Mp3Operation.Faults) AddressedFaultRead.journalDetail(message.message)
                else message.message.takeLast(300)
            val roleEvent=if(j1939Pilot)message.blocks.networkInterestResult(selectionEvents) else null
            val roleSaved=roleEvent==null || runCatching{session.event(roleEvent)}.isSuccess
            val returnCandidate=loan!=null && roleSaved && !message.transportIssue && !message.journalIssue &&
                loanStillHeld(loan) &&
                (if(deadlineReached)loan.input.releaseUnsent()
                 else completed && loan.input.finish(transportOk=true,allowUnsent=true)) &&
                runCatching{session.event(if(deadlineReached)"SPP_RETAINED_TIMEOUT_UNSENT" else "SPP_RETAINED")}.isSuccess
            if(returnCandidate)borrowed=null
            var close=stop(terminal=message.outcome.name,detail=tail,preservePending=true)
            val kept=returnCandidate && close.safeToContinue
            if(returnCandidate && !kept && loan!=null){
                val aborted=MiniSppSessionOwner.abort(appContext,loan)
                close=close.copy(socketClosed=close.socketClosed && aborted.socketClosed,
                    journalSaved=close.journalSaved && aborted.journalSaved)
            }
            val note=when{
                kept && deadlineReached -> "\nВремя вышло до записи в сокет. Bluetooth сохранён; опрос машины не начат."
                kept && loan?.input?.parked==true -> "\nBluetooth подключён. При повторном запуске J1939 Mini сначала проверит готовность адаптера."
                kept -> "\nСвязь с адаптером сохранена."
                loan!=null -> "\nОпрос остановлен. Удержание связи не подтверждено."
                close.socketClosed -> "\nBluetooth-сокет закрыт."
                else -> ""
            }
            val finalized=message.copy(message=message.message+note,
                transportIssue=message.transportIssue || (loan!=null && !kept))
            result(finalized.transportFinalized(close.socketClosed).journalFinalized(close.journalSaved && roleSaved,
                "Журнал сохранён локально.","Ошибка завершения журнала: запись может быть неполной."))
        }
        val timeout = Runnable {
            finish(MiniBenchResult(MiniBenchOutcome.FAILED,
                listOf(latestProgress, "Истекло время проверки SPP. Проверьте питание, сопряжение и отсутствие другого активного клиента.").filter { it.isNotBlank() }.joinToString("\n")),deadlineReached=true)
        }
        handler.postDelayed(timeout, 15000L)
        Thread {
            var completed=false
            val message = try {
                // Android discovery is system-wide and competes with RFCOMM.
                // SCAN may be denied independently of CONNECT on Android 12+.
                if (token != epoch) return@Thread
                if(loan==null){
                    val canCancelDiscovery = Build.VERSION.SDK_INT < 31 ||
                        appContext.checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED
                    if (canCancelDiscovery) {
                        val cancelled = runCatching { adapter?.cancelDiscovery() == true }.getOrDefault(false)
                        session.event(if (cancelled) "DISCOVERY_CANCELLED" else "DISCOVERY_CANCEL_UNCONFIRMED")
                    } else {
                        session.event("DISCOVERY_CANCEL_PERMISSION_MISSING")
                    }
                    if (token != epoch) return@Thread
                    socket.connect()
                }else{
                    check(loan.input.current())
                    session.event("SPP_REUSED")
                }
                if (token != epoch) return@Thread
                if (!socket.isConnected) {
                    handler.post { finish(MiniBenchResult(MiniBenchOutcome.FAILED,"RFCOMM не подтвердил открытый сокет. Команды не отправлялись.")) }
                    return@Thread
                }
                if (holdLink) {
                    session.event("SPP_CONNECTED")
                    handler.post {
                        if (token == epoch) {
                            handler.removeCallbacks(timeout)
                            retained = true
                            onOpened()
                            result(MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,
                                "Bluetooth SPP подключён. Канал открыт; команды ЭБУ не отправлялись."))
                        }
                    }
                    // One reader owns the retained socket. Blocking read detects EOF or
                    // IO failure; silence is normal. No writes or automatic ECU commands.
                    val detail = try {
                        val input = socket.inputStream
                        val pump=checkNotNull(reader)
                        val buffer = ByteArray(4096)
                        var captured = 0
                        while (token == epoch) {
                            val n = input.read(buffer)
                            if (n < 0) break
                            if (n > 0 && !pump.receive(buffer,n) && captured < 4096) {
                                val take = minOf(n,4096-captured)
                                session.bytes("RX",buffer.copyOf(take))
                                captured += take
                                if(captured == 4096)session.event("RX_CAPTURE_LIMIT")
                            }
                        }
                        "Bluetooth SPP: удалённая сторона закрыла канал (EOF)."
                    } catch (e: Exception) {
                        "Bluetooth SPP: обрыв чтения (" + e.javaClass.simpleName + ")."
                    }
                    reader?.stop()
                    handler.post {
                        if (token == epoch) {
                            val close = stop("LINK_LOST",detail)
                            onLinkLost(MiniBenchResult(MiniBenchOutcome.FAILED,detail)
                                .transportFinalized(close.socketClosed)
                                .journalFinalized(close.journalSaved,"Журнал сохранён локально.","Ошибка записи журнала."))
                        }
                    }
                    return@Thread
                }
                handler.post {
                    if (token == epoch) {
                        if(socket.isConnected) onOpened()
                        handler.removeCallbacks(timeout)
                        handler.postDelayed(timeout, if(mp3 is Mp3Operation.Composition) (if(mp3.details || mp3.samples)420000L else 300000L) else if(mbCan!=null) 60000L else if(volvo!=null || catalogSession!=null) 180000L else if(scania) 480000L else if(tk4) 120000L else if(obd!=null) 120000L else if(trailerRead || btBench!=null) 150000L else if(mp3 is Mp3Operation.Faults && mp3.profile==AddressedFaultProfile.GM) 92000L else if(mp3 is Mp3Operation.Faults && mp3.precheck) 72000L else if(mp3 is Mp3Operation.Faults && mp3.verifyRefusalIdle) 47000L else if(mp3!=null) 40000L else if (j1939Pilot) (if(extra==ExtraSnapshot.EXTENDED) 780000L else if(includeParameters) 360000L else if(includeStored) 210000L else 150000L) else if (j1939Bench) 60000L else if (metadata || identityOnly) 12000L else 5000L)
                    }
                }
                session.event("SPP_CONNECTED")
                report("Bluetooth SPP подключён.")
                val received=if (trailerRead || scania || mp3!=null || j1939Bench || j1939Pilot || btBench!=null || obd!=null || tk4 || mbCan!=null || volvo!=null || catalogSession!=null) j1939BenchReceive(socket, loan?.input, { token == epoch && loan?.input?.current()!=false }, session, isolatedDm1, j1939Pilot, connectionMethod, pilotRoutes, genericRead, includeStored, includeParameters, seriesRead, mp3, extra, groupOnly, scania, trailerRead, wabco, "KNORR_IDENTIFY_ONLY" in selectionEvents, scaniaTarget, scaniaPass, btBench, obd, tk4Plan, volvo, catalogSession, mbCan, fieldRead, CdpFieldRead.pairEvent in selectionEvents, ::report,
                    {block,note->
                        if(oemRows.offer(block,note))handler.post {
                            if(token==epoch)MiniOemRowDelivery.deliver(oemRows.drain(),onOemRow)
                        }
                    },
                    {blocks,note->handler.post { if(token==epoch)onNetworkRows(blocks,note) }},
                    {batch->handler.post { if(token==epoch)onLiveBatch(batch) }}) { row ->
                    handler.post { if (token == epoch) onSnapshot(row) }
                }
                else if (metadata || identityOnly) metadataReceive(socket, { token == epoch }, identityOnly, session, ::report)
                else if (!listen) MiniBenchResult(MiniBenchOutcome.FAILED,"SPP не удалось удержать открытым.")
                else MiniBenchResult(MiniBenchOutcome.SPP_PASSIVE,passiveReceive(socket,session))
                completed=true
                received
            } catch (_: SecurityException) {
                MiniBenchResult(MiniBenchOutcome.FAILED,"Разрешение Bluetooth отозвано.")
            } catch (e: Exception) {
                MiniBenchResult(MiniBenchOutcome.FAILED,(if(mbCan!=null) "Чтение Mercedes прервано. Проверьте адаптер и журнал." else if(catalogSession!=null) "Чтение блока прервано. Проверьте адаптер и журнал." else if(volvo!=null) "Чтение Volvo прервано. Проверьте адаптер и журнал." else if(obd!=null) "Обмен OBD прерван. Закрытие канала не подтверждено." else if(trailerRead) "Связь с прицепом прервана. Завершение не подтверждено." else if(scania) "Опрос Scania прерван. Закрытие сеанса не подтверждено." else if(mp3!=null) "Опрос MP3 прерван. Завершение не подтверждено." else if (j1939Bench || j1939Pilot) "Ошибка J1939; команда могла быть отправлена. Завершение CAN-сеанса не подтверждено. На неподвижном автомобиле отсоедините адаптер." else if (metadata || identityOnly) "Ошибка SPP; запрос метаданных мог быть отправлен." else "Ошибка соединения или чтения SPP; команды не отправлялись") + " (" + e.javaClass.simpleName + ")")
            }
            handler.post { finish(message,completed) }
        }.start()
    }

    // Experimental identity-only requests over SPP, or full metadata on isolated VCI.
    // No handshake, relay, bus configuration, arbitrary TX, ECU request or retry.
    private fun metadataReceive(socket: BluetoothSocket, current: () -> Boolean, identityOnly: Boolean, session: AutocomLocalJournal.Session, report: (String) -> Unit): MiniBenchResult {
        val traceStart = SystemClock.elapsedRealtime()
        val input = socket.inputStream
        val output = socket.outputStream
        val port = object : AutocomMetadataPort {
            override fun connected() = socket.isConnected
            override fun available() = input.available()
            override fun send(bytes: ByteArray) {
                session.bytes("TX_ATTEMPT",bytes)
                check(current()) { "CANCELLED" }
                output.write(bytes); output.flush()
                session.event("TX_OK")
            }
            override fun receive(maxBytes: Int): ByteArray? {
                val b = ByteArray(maxBytes)
                val n = input.read(b)
                return if (n <= 0) null else b.copyOf(n).also { session.bytes("RX",it) }
            }
        }
        fun render(r: AutocomDriverReport): String {
            val lines = mutableListOf(if(identityOnly) "Идентификация Autocom: SPP подключён" else "Стенд Autocom: SPP подключён")
            for (o in r.observations) {
                lines.add(when (o.key) {
                    BenchMetaKey.DEVICE -> "Модель VCI: " + o.value
                    BenchMetaKey.SERIAL -> "Серийный номер (кандидат): " + o.value
                    BenchMetaKey.FIRMWARE -> "Версия прошивки (кандидат): " + o.value
                    BenchMetaKey.VOLTAGE -> "Напряжение на входе VCI (кандидат): " + o.value.toInt().let { (it/100).toString()+"."+(it%100).toString().padStart(2,'0') } + " В"
                })
            }
            r.failure?.let { failure ->
                lines.add("Остановлено: " + failure)
                val txIndex = r.frames.indexOfLast { it.tx }
                val replyChunks = if (txIndex >= 0) r.frames.drop(txIndex + 1).map { it.bytes } else emptyList()
                lines.addAll(AutocomFailureGuide.lines(failure, replyChunks, txIndex >= 0 && !r.traceTruncated))
            }
            if (r.frames.isNotEmpty()) {
                lines.add("")
                lines.add(AutocomTimedTrace.PROBE_HEADER)
                for (frame in r.frames) {
                    val hex = frame.bytes.joinToString(" ") { (it.toInt() and 255).toString(16).padStart(2,'0').uppercase() }
                    lines.add((frame.timeMs-traceStart).toString() + (if (frame.tx) " TX " else " RX ") + hex)
                }
                if (r.traceTruncated) lines.add("Запись ограничена: не все фрагменты включены.")
                lines.add(AutocomTimedTrace.PROBE_FOOTER)
            }
            return lines.joinToString("\n")
        }
        val result = AutocomMetadataDriver.run(port, { SystemClock.elapsedRealtime() },
            { Thread.sleep(it) }, current, identityOnly = identityOnly) { report(render(it)) }
        val complete = result.failure == null && result.observations.size == (if(identityOnly) 2 else 4)
        return MiniBenchResult(if (complete) MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED,
            (if (identityOnly) PhoneAdapterCheck.from(result).summary + "\n" else "") + render(result) + "\n" + (if (complete) (if(identityOnly) "Модель и прошивка получены. " else "Все четыре ответа метаданных получены. ") else "Обмен не завершён. ") +
                "Это данные адаптера, не диагностика ЭБУ.")
    }

    // One exclusive operation, on a fresh socket or the retained foreground link.
    private fun j1939BenchReceive(socket: BluetoothSocket, turn:MiniSppInbox.Turn?, current: () -> Boolean,
        session: AutocomLocalJournal.Session, isolatedDm1: CdpIsolatedDm1?, pilot: Boolean, connectionMethod:CdpJ1939Connection, pilotRoutes: Set<CdpJ1939Route>, genericRead:Boolean, includeStored: Boolean, includeParameters: Boolean, seriesRead: CdpJ1939ParameterRead?, mp3: Mp3Operation?, extra:ExtraSnapshot?, groupOnly:Boolean, scania:Boolean, trailerRead:Boolean, wabco:Boolean, knorrInfo:Boolean, scaniaTarget:String?, scaniaPass:ScaniaS6.Pass, btBench:CdpBtBenchProfile?, obd:MiniObdVehicle?, tk4Plan:MiniDriverPlan?, volvo:MiniVolvoRead.Request?, catalogSession:MiniCatalogSession?, mbCan:MercedesCanOem.Request?, fieldRead:Boolean, paired:Boolean, report: (String) -> Unit, onOemRow:(MiniScanBlock,String)->Unit, onNetworkRows:(List<MiniScanBlock>,String)->Unit, liveBatch:(J1939LiveBatch)->Unit, preview: (J1939SnapshotPreview) -> Unit): MiniBenchResult {
        val input = turn ?: socket.inputStream
        val output = socket.outputStream
        session.event(if(catalogSession!=null)catalogSession.prefix+"_FIELD_READ" else if(mbCan!=null)"MB_CAN_BENCH" else if(volvo?.standard==true)"SAE1587_FIELD_READ" else if(volvo!=null)"VOLVO_FIELD_READ" else if(tk4Plan!=null) "ISUZU_TK4_READ" else if(obd!=null) "OBD614_READ" else if(fieldRead) "FIELD_CONNECTION_CHECK" else if(btBench!=null) "BT_BENCH_CONNECTION_CHECK" else if(wabco) "WABCO_TEBS_CONNECT" else if(trailerRead) "KNORR_TEBS_READ" else if(scania) "SCANIA_S6_READ" else if(mp3 is Mp3Operation.Faults) "MP3_FAULTS_"+mp3.profile.name
            else if(mp3 is Mp3Operation.Composition) "MP3_GM_ROSTER" else if(mp3 is Mp3Operation.Snapshot) "MP3_SNAPSHOT_"+mp3.block.name else if(pilot) "J1939_DM1_ROUTE_SCAN_USER_CONFIRMED" else "J1939_ISOLATED_BENCH")
        if(mp3 is Mp3Operation.Faults && mp3.precheck)session.event("MP3_PRECHECK")
        if(mp3 is Mp3Operation.Faults && mp3.checkOnly)session.event("MP3_CHECK_ONLY")
        var omitVehicleIdentifier=false
        val port = object : AutocomMetadataPort {
            override fun connected() = socket.isConnected
            override fun available() = input.available()
            override fun send(bytes: ByteArray) {
                if(extra==ExtraSnapshot.IDENTITY && bytes.contentEquals((CdpJ1939Identity.NAME_COMMAND+"\r").toByteArray(Charsets.US_ASCII))){
                    // NAME carries a unique number. Keep the final close private as well in case of a late reply.
                    omitVehicleIdentifier=true
                    session.event("J1939_NAME_RX_OMITTED")
                }
                session.bytes("TX_ATTEMPT",bytes)
                check(current()) { "CANCELLED" }
                turn?.beforeWrite(status=bytes.contentEquals("*203\r".toByteArray(Charsets.US_ASCII)),
                    close=bytes.contentEquals("*607\r".toByteArray(Charsets.US_ASCII)))
                output.write(bytes)
                output.flush()
                session.event("TX_OK")
            }
            override fun receive(maxBytes: Int): ByteArray? {
                val b = ByteArray(maxBytes)
                val n = input.read(b)
                return if(n<=0) null else b.copyOf(n).also { if(!omitVehicleIdentifier)session.bytes("RX",it) }
            }
        }
        fun ask(command:String, timeoutMs:Long?=null):String {
            check(current() && port.connected() && port.available()==0)
            port.send((command+"\r").toByteArray(Charsets.US_ASCII))
            val waitForTrailer=(wabco || btBench!=null) && command=="*606T"
            val deadline=SystemClock.elapsedRealtime()+(timeoutMs ?: if(waitForTrailer)35000L else 5000L)
            val timer=if(wabco && waitForTrailer)TrailerLinkReview.Countdown() else null
            val maximum=if(obd==MiniObdVehicle.YMZ_AUTO &&
                command==CdpJ1939Envelope.request(CdpEmissionRead.DM1))16385 else 4096
            val line=StringBuilder()
            val framed=if(volvo!=null || mbCan!=null || catalogSession!=null)MiniVolvoRead.Line() else null
            while(current() && port.connected() && SystemClock.elapsedRealtime()<deadline){
                timer?.next(deadline-SystemClock.elapsedRealtime())?.let{report(it)}
                val n=port.available()
                if(n==0){Thread.sleep(10);continue}
                val bytes=checkNotNull(port.receive(minOf(n,512)))
                if(wabco && SystemClock.elapsedRealtime()>=deadline)error("WABCO_LATE_FRAME")
                if(framed!=null){
                    val reply=framed.feed(bytes) ?: continue
                    check(current() && port.connected() && port.available()==0 && SystemClock.elapsedRealtime()<deadline)
                    turn?.response(command,reply)
                    return reply
                }
                for((i,b) in bytes.withIndex()){
                    if(b.toInt()==13){
                        check(i==bytes.lastIndex && line.isNotEmpty())
                        return line.toString().also{turn?.response(command,it)}
                    }
                    check(b.toInt() in 32..126 && line.length<maximum)
                    line.append(b.toInt().toChar())
                }
            }
            if(waitForTrailer && current() && port.connected() && line.isEmpty() &&
                SystemClock.elapsedRealtime()>=deadline && port.available()==0)return ""
            error("SCANIA_NO_FRAME")
        }
        if (pilot && turn?.needsSync==true) {
            report("Проверяем готовность Autocom после прошлого чтения…")
            val ready = runCatching {
                val ok = CdpJ1939Recovery.synchronize { cmd ->
                    val reply=ask(cmd,2200)
                    Thread.sleep(100)
                    check(current() && port.connected() && port.available()==0)
                    reply
                }
                if(ok) turn.synchronizedNetwork()
                ok
            }.getOrDefault(false)
            if(!ready) {
                check(current() && port.connected())
                turn.parkNetwork()
                session.event("J1939_SYNC_BLOCKED")
                return MiniBenchResult(MiniBenchOutcome.FAILED,
                    "Autocom ещё не подтвердил готовность. Опрос машины не начат.")
            }
            session.event("J1939_SYNC_OK")
        }
        if(scania || trailerRead || btBench!=null || obd!=null || tk4Plan!=null || mbCan!=null || volvo!=null || catalogSession!=null){
            if(catalogSession!=null){
                report(catalogSession.title+" · идентификация")
                return catalogSession.run({cmd,ms->
                    omitVehicleIdentifier=cmd=="*200" || cmd.endsWith("_1A_80") ||
                        (catalogSession is MiniUdsSession && (cmd.startsWith("*668_") || cmd==MiniUdsSession.ALTERNATE))
                    if(omitVehicleIdentifier)session.event(catalogSession.prefix+"_ID_RX_OMITTED")
                    ask(cmd,ms)
                },{session.event(it)})
            }
            if(mbCan!=null)return MercedesCanOem.run(mbCan,{cmd,ms->ask(cmd,ms)},{session.event(it)},report)
            if(volvo!=null){
                val labels=if(volvo.standard)emptyMap() else MiniVolvoRead.labels(appContext.assets.open("volvo_r16.tsv"))
                return MiniVolvoRead.run(volvo,labels,{cmd,ms->
                    omitVehicleIdentifier=cmd=="*200" || volvo.standard && cmd=="*608_00_F3"
                    if(omitVehicleIdentifier)session.event(if(volvo.standard)"SAE1587_ID_RX_OMITTED" else "VOLVO_SERIAL_RX_OMITTED")
                    ask(cmd,ms)
                },{session.event(it)},report)
            }
            if(tk4Plan!=null){
                report("Читаем ABS TK4-24…")
                return MiniIsuzuTk4.run(tk4Plan,{cmd,ms->ask(cmd,ms)},{session.event(it)})
            }
            if(obd!=null)return MiniObdCan.run(obd,true,{cmd,ms->
                omitVehicleIdentifier=cmd==MiniObdIdentity.request
                if(omitVehicleIdentifier)session.event("OBD614_PRIVATE_RX_OMITTED")
                ask(cmd,ms)
            },{session.event(it)},report,identify=true)
            if(btBench!=null){
                if(fieldRead){
                    report(btBench.title+" · проверка связи с блоком")
                    if(paired){
                        require(btBench==CdpBtBenchProfile.VOLVO_FH4_ENGINE)
                        return CdpFieldRead.paired(report,{cmd,ms->ask(cmd,ms)}){session.event(it)}
                    }
                    return CdpFieldRead.run(btBench,fieldRead,{cmd,ms->ask(cmd,ms)}){session.event(it)}
                }
                val result=CdpBluetoothBenchCheck.run(btBench,true,{cmd,ms->ask(cmd,ms)}){event->
                    session.event(event)
                    report(btBench.title+" · стендовая проверка, ошибки не запрашиваются")
                }
                session.event("BT_BENCH_END_"+result.stage.name)
                return MiniBenchResult(result.outcome,result.lines(btBench).joinToString("\n"))
            }
            if(wabco){
                report("WABCO TEBS E · Проверяем готовность Autocom")
                val review=TrailerLinkReview()
                val state=try { review.run { cmd ->
                    if(cmd=="*606T"){
                        session.event("WABCO_66B_F1_SETUP_ACK")
                        report("WABCO TEBS E · Канал настроен. "+review.measurements().orEmpty())
                    }
                    val rx=ask(cmd)
                    if(cmd=="*606T"){
                        val outcome=TrailerIso7638.transport(rx)
                        session.event("WABCO_66B_F1_"+outcome)
                        report(if(outcome=="NO_FRAME")"WABCO TEBS E · Ответ не получен. Закрываем канал."
                            else "WABCO TEBS E · Адаптер ответил. Закрываем канал.")
                    }
                    rx
                } }
                    catch(e:Exception){ "INTERRUPTED" }
                session.event("WABCO_"+state)
                val note=when(state){
                    "NO_FRAME" -> "За 35 секунд данные от блока не получены. Список ошибок неизвестен."
                    "TRANSPORT_ACK" -> "Адаптер подтвердил обмен. Марка блока не установлена."
                    "UNCLASSIFIED" -> "Получены данные. Идентификация блока не подтверждена."
                    "REFUSED" -> "Получен отказ."
                    "ADAPTER","BUSY" -> "Проверьте адаптер CDP+ и его готовность."
                    "SETUP_UNCONFIRMED" -> "Адаптер не подтвердил настройку канала."
                    "CLOSE_UNCONFIRMED","INTERRUPTED" -> review.interrupted()
                    else -> "Завершение связи не подтверждено."
                }
                val evidence=listOfNotNull(review.channel(),review.measurements()).joinToString("\n")
                return MiniBenchResult(if(state=="TRANSPORT_ACK")MiniBenchOutcome.SPP_CONNECTED else if(state in setOf("NO_FRAME","REFUSED","UNCLASSIFIED"))MiniBenchOutcome.SPP_NO_ECU_DATA else MiniBenchOutcome.FAILED,listOf("WABCO TEBS E · $note",evidence,"Ошибки не запрашивались.",
                    "Проверьте передний ISO 7638, питание и совместимый переходник ISO 11992. Боковая розетка требует другого кабеля.")
                    .filter{it.isNotBlank()}.joinToString("\n"))
            }
            if(trailerRead){
                val values=mutableListOf<Int>()
                var variantId=false
                var identifier=""
                val state=try{
                    report("Knorr TEBS · проверяем адаптер")
                    KnorrRead.read({cmd->ask(cmd)},values,{
                        variantId=true
                        session.event("KNORR_ID_VARIANT")
                    },object:KnorrRead.Live{
                        override fun identity(hex:String){
                            identifier="\nИдентификатор блока · "+hex
                            report("Knorr TEBS"+identifier)
                        }
                        override fun pause(millis:Int,identifying:Boolean){
                            report(if(identifying)"Knorr TEBS · подготовка к идентификации"
                                else "Knorr TEBS · проверяем готовность к чтению")
                            val until=SystemClock.elapsedRealtime()+millis
                            while(true){
                                check(current() && port.connected() && port.available()==0)
                                val remaining=until-SystemClock.elapsedRealtime()
                                if(remaining<=0)break
                                Thread.sleep(minOf(remaining,25L))
                            }
                        }
                        override fun row(index:Int,value:Int){
                            session.event("KNORR_RECORD_"+index+"_VALUE_"+value)
                            report("Knorr TEBS · получено записей: "+index+
                                "\nЧтение продолжается. Значения без расшифровки: "+values.joinToString())
                        }
                    },knorrInfo)
                }catch(e:Exception){
                    if(e.message=="SCANIA_NO_FRAME")"NO_FRAME" else "INTERRUPTED"
                }
                session.event("KNORR_"+state)
                val note=when(state){
                    "IDENTIFIED" -> "Идентификатор получен. Ошибки не запрашивались."
                    "COMPLETE" -> "Список получен · записей: "+values.size
                    "NO_FRAME" -> "Нет полного ответа. Чтение прервано."
                    "SETUP_UNCONFIRMED" -> "Адаптер не подтвердил настройку канала."
                    "CLOSE_UNCONFIRMED" -> "Завершение сеанса не подтверждено."
                    "EMPTY_MARKER" -> "Блок вернул признак конца списка без записей"
                    "ACCESS_DENIED","SESSION_REFUSED","REFUSED" -> "Блок отказал в чтении. Может требоваться авторизация."
                    "ID_UNKNOWN" -> "Исполнение блока не подтверждено"
                    "ADAPTER" -> "Версия адаптера не совпадает с проверенной записью"
                    "BUSY" -> "Адаптер занят"
                    "PARTIAL","UNKNOWN_FORMAT" -> "Список получен не полностью"
                    else -> "Опрос прерван. Завершение связи не подтверждено."
                }
                val detail=if(values.isEmpty())"" else "\nЗначения записей без расшифровки: "+values.joinToString()
                return MiniBenchResult(if(state=="IDENTIFIED" || state=="COMPLETE" || state=="EMPTY_MARKER")MiniBenchOutcome.SPP_CONNECTED
                    else MiniBenchOutcome.FAILED,(if(variantId)"TEBS · другой идентификатор · " else "Knorr TEBS · ")+note+identifier+detail,
                    blocks=miniKnorrBlocks(state,identifier,variantId,values))
            }
            return MiniScaniaRead.live(scaniaTarget,scaniaPass,{cmd->ask(cmd,MiniScaniaRead.timeoutMs(scaniaPass,cmd))},session::event,onOemRow)
        }
        if(mp3!=null){
            return when(mp3){
                is Mp3Operation.Composition -> ActrosGmRead.run(mp3,port,{SystemClock.elapsedRealtime()},
                    {Thread.sleep(it)},current,session::event,report,onOemRow){turn?.actrosReleased()}
                is Mp3Operation.Snapshot -> {
                    if(mp3.onlyIdentity)session.event("MP3_IDENTITY_ONLY")
                    val (ok,detail)=mp3.block.read(port,{SystemClock.elapsedRealtime()},{Thread.sleep(it)},current,report,identifyOnly=mp3.onlyIdentity)
                    MiniBenchResult(if(ok) MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED,detail)
                }
                is Mp3Operation.Faults -> AddressedFaultRead.run(mp3,port,{SystemClock.elapsedRealtime()},
                    {Thread.sleep(it)},current,report,onOemRow,turn)
            }
        }
        if(pilot) {
            session.event(if(includeStored) "J1939_DM2_OPT_IN" else "J1939_DM1_ONLY")
            if(includeParameters) session.event("J1939_PARAMETER_SNAPSHOT_OPT_IN")
            if (extra==ExtraSnapshot.FULL) session.event("J1939_FULL_STANDARD")
            if (extra==ExtraSnapshot.EXTENDED) session.event("J1939_EXTENDED_66")
            if(extra?.pairedSeries==true)session.event("J1939_FUEL_AIR_SERIES_OPT_IN")
            if (groupOnly) session.event("J1939_GROUP_ONLY_"+checkNotNull(extra).name)
            if (seriesRead != null) session.event("J1939_SERIES_" + seriesRead.name)
            val sampleTimes = mutableListOf<Long>()
            var switched:CdpJ1939Connection.Reason?=null
            var eobdSearch=connectionMethod==CdpJ1939Connection.EOBD
            session.event("J1939_METHOD_"+connectionMethod.name)
            if(!eobdSearch) MiniReadModels.planEvents(pilotRoutes).forEach { session.event(it) }
            val scanBlocks=mutableListOf<MiniScanBlock>()
            val scan = CdpJ1939AutoScan.adaptive(pilotRoutes,current) { route ->
                // A fallback reuses this turn and the same confirmed pair. Journal each
                // attempt independently, including its own route ID and terminal stage.
                connectionMethod.run(route,ready={
                    current() && port.connected() && port.available()==0
                },switching={reason->
                    switched=reason
                    eobdSearch=true
                    session.event("J1939_DIRECT_"+reason.name)
                    report(reason.text+". Переходим к поиску через Autocom…")
                }) { useSearch ->
                    if(useSearch)session.event("J1939_EOBD_SEARCH_12S")
                    val routeId=if(useSearch)CdpJ1939Eobd.RESULT_KEY else route.name
                    val routeLabel=if(useSearch)CdpJ1939Eobd.LABEL else route.label
                    session.event("J1939_ROUTE_" + routeId)
                    fun observed(rows:List<MiniScanBlock>)=if(useSearch)CdpJ1939Eobd.observations(rows) else rows
                    var activeReply:CdpJ1939Reply?=null
                    val routeNote="Сеть "+(pilotRoutes.indexOf(route)+1)+" из "+pilotRoutes.size+" · "+routeLabel
                    report(routeNote)
                    CdpJ1939BenchDriver.run(port,{SystemClock.elapsedRealtime()},{Thread.sleep(it)},current,
                        activeDm1Only=true,route=route,eobd=useSearch,includeStored=includeStored,includeParameters=includeParameters,
                        extra=extra, groupOnly=groupOnly, seriesRead = seriesRead, roomForSample = session::roomForSample,
                        onDtc = { read, reply ->
                            // Persist immediately after the validated read, not only
                            // once all routes, stored reads and close have succeeded.
                            session.snapshot(J1939DtcSnapshotLog.rows(route,read,reply,auto=useSearch))
                            if(genericRead || extra==ExtraSnapshot.IDENTITY || (extra==null && !includeParameters)){
                                if(read==CdpEmissionRead.DM1)activeReply=reply
                                val stored=reply.takeIf{read==CdpEmissionRead.DM2}
                                val pending=observed(miniScanRows(route,activeReply,stored,includeStored,false))
                                if(pending.isNotEmpty())onNetworkRows(pending,routeNote+" · ответили "+pending.size)
                            }
                        },
                        onParameter = { read, reply ->
                            val time = SystemClock.elapsedRealtime()
                            if (seriesRead != null) {
                                sampleTimes.add(time)
                                session.stageSample(time - sampleTimes.first(), route, read, reply)
                            }
                            preview(J1939SnapshotPreview(route, read, reply, time, sampleTimes.size))
                            liveBatch(j1939LiveBatch(route,read.pgn,(reply as? CdpJ1939ParameterReply.Data)?.readings.orEmpty(),time))
                        }, onExtraParameter = { pgn, observations ->
                            liveBatch(j1939LiveBatch(route,pgn,observations,SystemClock.elapsedRealtime()))
                        }, onPairedSample={sample->
                            val time=SystemClock.elapsedRealtime()
                            sampleTimes.add(time)
                            val offset=time-sampleTimes.first()
                            val saved=session.recordPairedSample(offset,route,sample)
                            if(saved) runCatching { liveBatch(j1939LiveBatch(route,sample.pgn,sample.reply.readings,time)
                                .copy(pairedCycle=sample.cycle)) }
                            saved
                        }) { command ->
                            val index=if(extra?.sweep==true) extra.keys.indexOfFirst { extra.request(it)==command } else -1
                            if(useSearch && command==CdpJ1939Eobd.SEARCH)
                                report("Autocom ищет J1939 на 6/14 · до 12 секунд…")
                            else if(index>=0 && extra!=null)
                                report(route.label+" · группа "+(index+1)+" из "+extra.keys.size+" · PGN "+extra.keys[index])
                            else report("J1939 · " + routeLabel + " · " + command)
                    }.also{result->
                        val ref=result.reference
                        val blocks=observed(identifiedNetworkRows(route,ref,includeStored,result.transportFailure==null))
                        scanBlocks.addAll(blocks)
                        // Each attempted physical route gets a terminal diagnostic stage immediately,
                        // even if a subsequent route is interrupted or the Activity is stopped.
                        val field=CdpFieldDiagnostic.classify(result,route)
                        MiniReadLifecycle.routeEvents(route,field,result).forEach { tag ->
                            session.event(if(useSearch)tag.replace(route.name,routeId) else tag)
                        }
                        if(genericRead || extra==ExtraSnapshot.IDENTITY || (extra==null && !includeParameters))onNetworkRows(blocks,routeNote+" · прочитано "+blocks.count{it.listRead})
                    }
                }
            }
            for(line in pilotRoutes) {
                if(line !in scan.skipped && scan.entries.none{it.route==line})
                    session.event("CAN_NOT_ATTEMPTED_"+if(eobdSearch)CdpJ1939Eobd.RESULT_KEY else line.name)
            }
            val shortSnapshot = groupOnly || extra?.shortProfile==true
            val extended = if(!shortSnapshot && includeParameters && seriesRead==null)
                ExtendedReading.cached(appContext.noBackupFilesDir) else null
            val lines = mutableListOf(if(includeStored) "J1939 · экспериментальное чтение DM1/DM2" else "J1939 · экспериментальное чтение DM1",
                "Проверено маршрутов: " + scan.entries.size + " / " + pilotRoutes.size)
            if(eobdSearch) {
                lines.add(1,"Способ 2 · поиск протокола Autocom · 6/14")
                switched?.let{lines.add(1,it.text+". Выполнен переход на способ 2 по тому же Bluetooth-соединению.")}
            } else {
                if(connectionMethod==CdpJ1939Connection.AUTO)
                    lines.add(1,"Прямое подключение. Способ 2 не запускался.")
                lines.add(scan.overview())
                val assessment=CdpRouteAssessment.from(scan)
                lines.add(assessment.summary())
                assessment.candidate?.let { session.event("J1939_CANDIDATE_"+it.name) }
            }
            for(route in scan.skipped) {
                session.event("J1939_SKIPPED_"+route.name)
                lines.add("Пропущено · "+route.label+" · на этой паре уже получен ответ на другой скорости.")
            }
            for(entry in scan.entries) {
                val r = entry.report
                val ref = r.reference
                lines.add(if(eobdSearch)CdpJ1939Eobd.LABEL else entry.route.label)
                if(ref!=null) lines.addAll(networkSourceRows(ref,includeStored,r.transportFailure==null))
                if(extra?.pairedSeries==true){
                    val samples=ref?.pairedSamples.orEmpty()
                    val completed=samples.groupBy{it.cycle}.count{(_,cycle)->cycle.size==2}
                    lines.add("Топливо и воздух · $completed из 5 полных циклов · ответов ${samples.size} из 10")
                    lines.add("PGN ${extra.keys.joinToString()} · последовательно, пауза между циклами 1 с. Только одинаковый устойчивый набор адресов из DM1.")
                    if(!ref?.rejectedSources.isNullOrEmpty())lines.add("Отклонённые источники · "+ref?.rejectedSources?.sorted()?.joinToString())
                    if(ref?.failure!=null || r.transportFailure!=null)lines.add("Серия остановлена; полученные показания сохранены, повторного опроса нет.")
                    lines.add("Временные метки и значения — в журнале. Это не одновременные измерения.")
                }else if(extra!=null){
                    if(groupOnly) {
                        val sent=ref?.steps.orEmpty().count { extra.permits(it.command) }
                        lines.add("Только выбранная группа · запросов $sent из ${extra.keys.size}")
                    }
                    lines.add(extra.title+" · экспериментальный опрос. PGN взят из запроса.")
                    val extraRows=ref?.additional.orEmpty()
                    if(extraRows.isEmpty()) lines.add("Дополнительные данные не получены. Проверьте ответ DM1 и журнал.")
                    else if(extra?.sweep==true) lines.addAll(ref?.fullSummary.orEmpty())
                    else lines.addAll(extraRows)
                }
                r.identity.failure?.let{lines.add("Идентификация: " + it)}
                r.transportFailure?.let{lines.add("Транспорт: " + it)}
                ref?.failure?.let{lines.add("Сеанс: " + it)}
                val field = CdpFieldDiagnostic.classify(r,entry.route)
                session.event(field.event)
                lines.add(field.message())
                if (field.transportFailure != null) lines.add("Транспорт не подтверждён: " + field.transportFailure)
                if(includeStored) lines.addAll(j1939SourceCoverage(
                    ref?.results?.get(CdpEmissionRead.DM1),ref?.results?.get(CdpEmissionRead.DM2)))
                for(read in if(includeStored) listOf(CdpEmissionRead.DM1,CdpEmissionRead.DM2) else listOf(CdpEmissionRead.DM1)) {
                    lines.add(if(read==CdpEmissionRead.DM1) "Активные ошибки (DM1)" else "Ранее активные ошибки (DM2)")
                    when(val reply = ref?.results?.get(read)) {
                        is CdpJ1939Reply.Data -> {
                            lines.add("Источников: " + reply.ecus.size + "; сегментов без данных: " + reply.noDataSegments)
                            lines.addAll(j1939FaultRows(read, reply,
                                ref?.closeConfirmed==true && ref.failure==null && r.transportFailure==null))
                        }
                        CdpJ1939Reply.NoData -> lines.add("Нет данных " + read.name + "; это не ноль ошибок.")
                        CdpJ1939Reply.Invalid -> lines.add("Неизвестный ответ.")
                        CdpJ1939Reply.AdapterError -> lines.add("Ошибка адаптера.")
                        null -> lines.add(if(read==CdpEmissionRead.DM2 && ref?.results?.get(CdpEmissionRead.DM1) !is CdpJ1939Reply.Data)
                            "Не запрашивались: нет подтверждённых данных DM1." else "Чтение не подтверждено.")
                    }
                }
                if(extra?.sweep==true) lines.addAll(ref?.additional.orEmpty())
                if(includeParameters && !shortSnapshot) {
                    if (seriesRead != null) {
                        lines.add("Серия · ${seriesRead.title} · ответов ${ref?.series?.size ?: 0} из 5")
                        val useful = ref?.series.orEmpty().count { J1939SnapshotLog.useful(it) }
                        lines.add("Замеров с доступными значениями · $useful")
                        if (!ref?.rejectedSources.isNullOrEmpty())
                            lines.add("Источники отклонённого ответа · " + ref?.rejectedSources?.joinToString())
                        lines.add(when (ref?.failure) {
                            "SERIES_SOURCE_UNCONFIRMED" -> "Состав источников изменился или не подтверждён. Серия остановлена."
                            "SERIES_NO_DATA" -> "Нет данных. Серия остановлена."
                            "SERIES_STOPPED" -> "Серия остановлена из-за отмены, потери связи или ограничения журнала."
                            else -> "Предварительные значения по порядку получения"
                        })
                        ref?.series?.forEachIndexed { index, reply ->
                            val elapsed = sampleTimes.getOrNull(index)?.let { it - sampleTimes.first() }
                            lines.add("№${index + 1} · +${elapsed ?: "?"} мс")
                            lines.add(J1939SnapshotPreview(entry.route, seriesRead, reply, 0).body())
                        }
                    } else {
                    lines.add("Параметры · разовый экспериментальный снимок, не поток и не идентификация ЭБУ")
                    val catalog=TruckSystem.values().flatMap{MiniParameterCatalog.graphs(it)}.flatMap{it.channels}.associateBy{it.id}
                    if(extended==null) lines.add("Дополнительные поля доступны после импорта Mini-1384-v2.csv в Истории")
                    for(read in CdpJ1939ParameterRead.entries) {
                        lines.add(read.title + " · PGN " + read.pgn)
                        when(val reply=ref?.parameters?.get(read)) {
                            is CdpJ1939ParameterReply.Data -> {
                                val raw = ref?.steps?.singleOrNull { it.command == read.command }?.logicalReply
                                val segments = if(extended!=null && raw!=null) ArchiveSignals.segments(raw) else emptyMap()
                                for(obs in reply.readings) {
                                    lines.add("Источник 0x" + obs.source.toString(16).uppercase())
                                    obs.preciseTorque?.let {
                                        lines.add("Уточнённый момент · " + java.text.DecimalFormat("0.###").format(it) + " % (513 + 4154)")
                                    }
                                    for((id,value) in obs.values) {
                                        val meta=catalog[id]
                                        lines.add((meta?.title?:id) + ": " +
                                            (if(value==null) "недоступно" else java.text.DecimalFormat("0.###").format(value) + " " + (meta?.unit?:"")) +
                                            " (кандидат)")
                                    }
                                    segments[obs.source]?.let { data ->
                                        lines.addAll(ExtendedReading.rows(extended?.groups?.get(read.pgn).orEmpty(),read.pgn,data))
                                    }
                                }
                                if(reply.unassociatedSources.isNotEmpty()) lines.add("Источники без совпадения DM1: " + reply.unassociatedSources.size + "; без расшифровки.")
                                if(reply.noDataSegments>0) lines.add("Сегментов без данных: " + reply.noDataSegments)
                            }
                            CdpJ1939ParameterReply.NoData -> lines.add("Нет данных")
                            CdpJ1939ParameterReply.Invalid -> lines.add("Неизвестный формат")
                            CdpJ1939ParameterReply.AdapterError -> lines.add("Ошибка адаптера")
                            null -> lines.add("Не получено / не запрашивалось")
                        }
                    }
                }
                    }
                lines.add(if(ref?.closeConfirmed==true) "Завершение подтверждено ответом адаптера." else "Завершение не подтверждено.")
            }
            lines.add(when {
                scan.complete -> "Поиск завершён. Проверены только указанные в отчёте маршруты."
                eobdSearch -> "Поиск через Autocom остановлен. Другие маршруты не запускались."
                else -> "Поиск остановлен. Оставшиеся маршруты не проверялись."
            })
            if(!scan.hasEcuData) lines.add("Данные ЭБУ не получены. Отсутствие ошибок не подтверждено.")
            if(CdpFieldDiagnostic.allRejected(scan)) {
                session.event("J1939_ALL_INIT_REJECTED")
                lines.add("Все выбранные J1939-маршруты отклонены адаптером. Не повторяйте тот же поиск. Проверьте протокол штатной диагностики. На CAN возможны ISO 15765 или WWH-OBD, на отдельных Actros — K-Line/KWP. Смена скорости не меняет протокол.")
            }
            if (includeParameters && scan.entries.isNotEmpty()) {
                val saved = if (seriesRead != null) {
                    val entry = scan.entries.single()
                    val ref = entry.report.reference
                    val replies = ref?.series.orEmpty()
                    val useful = replies.count { J1939SnapshotLog.useful(it) }
                    val status = ref?.failure ?: entry.report.transportFailure ?: when {
                        replies.size != 5 -> "INCOMPLETE"
                        useful == 0 -> "ALL_UNAVAILABLE"
                        useful < replies.size -> "PARTIAL"
                        else -> "COMPLETE"
                    }
                    val rejected = ref?.rejectedSources.orEmpty().sorted().joinToString(",").ifEmpty { "-" }
                    session.completeSeries("SERIES_END COUNT=${replies.size} PGN=${seriesRead.pgn} STATUS=$status VALID=$useful REJECTED_SA=$rejected")
                } else if(extra?.pairedSeries==true) {
                    val entry=scan.entries.single()
                    val ref=entry.report.reference
                    val count=ref?.pairedSamples.orEmpty().size
                    val status=ref?.failure ?: entry.report.transportFailure ?: if(count==10)"COMPLETE" else "INCOMPLETE"
                    session.completePairedSeries(status)
                } else if(extra?.sweep==true) {
                    FullJ1939Snapshot.save(session,scan.entries.single(),extra)
                } else if(shortSnapshot && extra!=null) {
                    session.snapshot(scan.entries.flatMap { entry ->
                        val ref=entry.report.reference
                        val sent=ref?.steps.orEmpty().count { extra.permits(it.command) }
                        listOf("EXTRA "+(if(groupOnly) "Только выбранная группа · " else "")+extra.title+" · "+entry.route.label+" · попыток "+sent+" из "+extra.keys.size)+
                            ref?.additional.orEmpty().map{"EXTRA "+it}
                    },commonSnapshot=extra==ExtraSnapshot.COMMON || extra.catalogFields)
                } else session.snapshot(scan.entries.flatMap { entry ->
                    CdpJ1939ParameterRead.entries.flatMap { read ->
                        J1939SnapshotLog.rows(entry.route, read, entry.report.reference?.parameters?.get(read))
                    }
                } + scan.entries.flatMap{it.report.reference?.additional.orEmpty()}.map{"EXTRA "+it})
                lines.add(if (saved) "Расшифровка снимка записана в журнал Bluetooth. PGN взят из запроса, источник не подтверждает модель ЭБУ."
                    else "Для расшифровки снимка не хватило места в журнале. Проверьте исходные ответы.")
            }
            if(scan.hasEcuData && !scan.hasCompleteEcuData)
                lines.add("Получены только неполные данные DM1. Успешное чтение списка не подтверждено.")
            val last = scan.entries.lastOrNull()?.report
            if (turn!=null && current() && port.connected() && turn.sent && last!=null &&
                CdpJ1939Recovery.needsSync(last)) {
                if(last.transportFailure=="RESPONSE_TIMEOUT")
                    lines.add(0,if(last.reference?.steps?.any { step ->
                        step.logicalReply==null && (step.command==CdpJ1939Eobd.SEARCH ||
                            step.command==CdpJ1939Envelope.request(CdpEmissionRead.DM1) ||
                            pilotRoutes.any{it.initCommand==step.command})
                    }==true)
                        "Autocom не ответил за 12 секунд." else "Истекло время ожидания Autocom.")
                turn.parkNetwork()
                session.event("J1939_SPP_WAIT_SYNC")
            } else turn?.networkComplete(scan.entries.isNotEmpty() && scan.entries.all {
                it.report.reference?.closeConfirmed==true && it.report.transportFailure==null
            })
            return MiniBenchResult(scan.outcome(connectionMethod,pilotRoutes,scanBlocks),lines.joinToString("\n"),blocks=scanBlocks)
        }
        val label=isolatedDm1?.let { "Стенд DM1 · " + it.label } ?: "Изолированный стенд J1939"
        report(label+": определяем CDP+ и прошивку…")
        val r = CdpJ1939BenchDriver.run(port,{SystemClock.elapsedRealtime()},{Thread.sleep(it)},current,
            activeDm1Only = isolatedDm1 != null, route = isolatedDm1 ?: CdpJ1939Route.CAN_6_14_250) {
            report(label+": "+it+" · ожидаем ответ…")
        }
        val ref = r.reference
        val complete = if (isolatedDm1 != null) isolatedDm1.receivedDm1(r)
            else r.transportFailure==null && ref!=null && ref.failure==null && ref.closeConfirmed
        val lines = mutableListOf(when {
            isolatedDm1 == null -> "J1939 · экспериментальный изолированный стенд. Не диагностика автомобиля."
            complete -> label + "\nПолучены данные DM1. Сверьте источник и коды с симулятором."
            else -> label + "\nПроверка не подтверждена. Сверьте контакты и скорость на стенде."
        })
        for(o in r.identity.observations) lines.add(o.key.name+": "+o.value)
        r.identity.failure?.let{lines.add("Идентификация: "+it)}
        r.transportFailure?.let{lines.add("Транспорт: "+it)}
        ref?.failure?.let{lines.add("Сеанс: "+it)}
        ref?.steps?.forEach { step -> lines.add(step.command+" → "+(step.logicalReply?.take(100)?:"нет подтверждённого ответа")) }
        ref?.results?.forEach { (read,reply) ->
            when(reply) {
                is CdpJ1939Reply.Data -> {
                    lines.add(read.name+": источников "+reply.ecus.size+", сегментов без данных "+reply.noDataSegments)
                    lines.addAll(j1939FaultRows(read, reply,
                                ref?.closeConfirmed==true && ref.failure==null && r.transportFailure==null))
                }
                CdpJ1939Reply.NoData -> lines.add(read.name+": нет данных; это не ноль ошибок")
                CdpJ1939Reply.Invalid -> lines.add(read.name+": неизвестный формат")
                CdpJ1939Reply.AdapterError -> lines.add(read.name+": ошибка адаптера")
            }
        }
        lines.add(if(ref?.closeConfirmed==true) "Получен ожидаемый кандидат ответа завершения." else "Завершение CAN-сеанса не подтверждено.")
        lines.add("Сокет закрывается. Не подключайте к автомобилю по результатам этой проверки.")
        return MiniBenchResult(if(complete) MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED,lines.joinToString("\n"))
    }

    // Runs only on the worker thread. Never accesses the output stream.
    private fun passiveReceive(socket: BluetoothSocket, session: AutocomLocalJournal.Session): String {
        val rx = AutocomPassiveRx()
        val input = socket.inputStream
        val buffer = ByteArray(256)
        val until = SystemClock.elapsedRealtime() + 3000L
        while (socket.isConnected && rx.remaining > 0 && SystemClock.elapsedRealtime() < until) {
            val available = input.available()
            if (available == 0) {
                Thread.sleep(40)
                continue
            }
            val count = input.read(buffer, 0, minOf(available, buffer.size, rx.remaining))
            if (count < 0) break
            if (count == 0) Thread.sleep(40)
            else { session.bytes("RX",buffer.copyOf(count)); rx.accept(buffer, count) }
        }
        val s = rx.summary()
        return "Пассивный приём: ${s.bytes} байт, ${s.candidateFrames} ASCII-кадров-кандидатов." +
            (if (s.limitReached) " Достигнут лимит." else "") +
            (if (s.bytes == 0) " Отсутствие данных без запросов допустимо." else "") +
            " Команды не отправлялись. Это не идентификация VCI и не чтение ЭБУ." +
            (if (s.bytes > 0) "\nRX HEX (первые до ${AutocomPassiveRx.PREVIEW_BYTES} байт):\n${rx.hexPreview()}" +
                (if (rx.previewTruncated()) "\nПредпросмотр ограничен." else "") else "")
    }
}

@SuppressLint("MissingPermission")
@Composable
fun AutocomHome(trailerDemo: @Composable () -> Unit) {
    val context = LocalContext.current
    val journal = remember { MiniSppSessionOwner.journal(context) }
    val ownedLink by MiniSppSessionOwner.state.collectAsState()
    val initialLink=remember{MiniSppSessionOwner.state.value}
    val probe = remember { SppProbe(context,journal) }
    val support = remember { MiniSupportJournal(context.applicationContext) }
    var founderActive by remember { mutableStateOf(false) }
    var accountLinked by remember { mutableStateOf(MiniPrivateHistory.linked(context)) }
    var traceWarning by remember { mutableStateOf(false) }
    LaunchedEffect(Unit){founderActive=withContext(Dispatchers.IO){MiniFounderGrant.enabled()&&MiniFounderGrant.active(context)}}
    var savedAdapter by rememberSaveable { mutableStateOf(MiniAdapterKind.AUTOCOM) }
    var savedAddress by rememberSaveable { mutableStateOf<String?>(null) }
    val ownerActive=initialLink.phase in listOf(MiniSppPhase.CONNECTING,MiniSppPhase.CONNECTED)
    var benchState by remember { mutableStateOf(MiniBenchState().select(
        if(ownerActive)MiniAdapterKind.AUTOCOM else savedAdapter)) }
    val adapterKind=benchState.adapter
    var ownBenchOpen by remember { mutableStateOf(false) }
    var devices by remember { mutableStateOf(emptyList<BluetoothDevice>()) }
    var selected by remember { mutableStateOf(initialLink.device.takeIf{ownerActive}) }
    var pickedAddress by rememberSaveable { mutableStateOf<String?>(null) }
    var manualSelection by rememberSaveable { mutableStateOf(false) }
    var manualPicker by remember { mutableStateOf(false) }
    var adapterPicker by remember { mutableStateOf(false) }
    var historyPart by rememberSaveable { mutableStateOf("") }
    var adapterFromSettings by rememberSaveable { mutableStateOf(false) }
    var quickTruck by remember { mutableStateOf(false) }
    var vehicleExtras by rememberSaveable { mutableStateOf(false) }
    var status by remember { mutableStateOf("Соединение не проверено") }
    var snapshots by remember { mutableStateOf(emptyList<J1939SnapshotPreview>()) }
    var liveBatches by remember { mutableStateOf(emptyList<J1939LiveBatch>()) }
    var liveVehicle by remember { mutableStateOf<MiniSelectedRead?>(null) }
    var liveVehicleAlias by remember { mutableStateOf("") }
    var liveSessionId by remember { mutableLongStateOf(0L) }
    val mbCanResults=remember{MercedesCanResults()}
    val volvoResults=remember{MiniVolvoResults()}
    val gmState=remember{ActrosGmState()}
    var lastMode by remember { mutableStateOf("link") }
    var lastExtra by remember { mutableStateOf<ExtraSnapshot?>(null) }
    var lastReport by remember { mutableStateOf("") }
    var fieldKey by remember { mutableStateOf("") }
    var btBenchReport by remember { mutableStateOf("") }
    var btBenchLastProfile by remember { mutableStateOf<CdpBtBenchProfile?>(null) }
    var busy by remember { mutableStateOf(initialLink.phase==MiniSppPhase.CONNECTING) }
    var sppOpened by remember { mutableStateOf(initialLink.phase==MiniSppPhase.CONNECTED) }
    var reconnect by remember { mutableStateOf(MiniReconnectPolicy()) }
    var bluetoothHealth by remember { mutableStateOf(MiniBluetoothHealth.UNKNOWN) }
    var connectionDetails by remember { mutableStateOf(false) }
    var connectionSnapshot by remember { mutableStateOf<String?>(null) }
    var foreground by remember { mutableStateOf(true) }
    var journalCount by remember { mutableStateOf(-1) }
    var journalRevision by remember { mutableLongStateOf(0L) }
    val journalScope = rememberCoroutineScope()
    LaunchedEffect(journal, journalRevision) {
        val count = withContext(Dispatchers.IO) { runCatching { journal.count() }.getOrNull() }
        journalCount = count ?: -1
    }
    var journalMessage by remember { mutableStateOf("") }
    var journalExporting by remember { mutableStateOf(false) }
    var journalClearConfirm by remember { mutableStateOf(false) }
    var kind by rememberSaveable { mutableStateOf(VehicleKind.TRUCK) }
    var makerName by rememberSaveable { mutableStateOf<String?>(null) }
    val maker=TruckCatalog.candidates.firstOrNull{it.maker==makerName}
    var family by rememberSaveable { mutableStateOf<String?>(null) }
    var readYear by rememberSaveable { mutableStateOf<Int?>(null) }
    var showVehicleReads by remember(kind,makerName,family,readYear) { mutableStateOf(false) }
    var yearPicker by remember(kind,makerName,family) { mutableStateOf(false) }
    val manualRead = remember(kind,maker,family,readYear) {
        if(kind==VehicleKind.TRUCK) TruckReadChoice.manual(maker,family,readYear) else null
    }
    var readChoice by remember { mutableStateOf(TruckReadChoice.automatic) }
    var selectedRead by remember { mutableStateOf<MiniSelectedRead?>(null) }
    var lastReadAlias by remember { mutableStateOf("") }
    var lastReadBranch by remember { mutableStateOf(MiniReadBranch.AUTO) }
    var lastSelectedRead by remember { mutableStateOf<MiniSelectedRead?>(null) }
    var lastSelectedReport by remember { mutableStateOf("") }
    // Only an admitted selected SAE session owns a live snapshot token.
    // Invalidate on a new unsent/blocked attempt without deleting the journal.
    var lastSelectedLiveSession by remember { mutableStateOf<Long?>(null) }
    var lastReadScope by remember { mutableStateOf("") }
    var faultSelection by remember { mutableStateOf<MiniSelectedRead?>(null) }
    var demo by remember { mutableStateOf(false) }
    var offlineOpen by remember { mutableStateOf(false) }
    var benchOpen by remember { mutableStateOf(false) }
    var usbProbeOpen by remember { mutableStateOf(false) }
    var listenConfirm by remember { mutableStateOf(false) }
    var metadataConfirm by remember { mutableStateOf(false) }
    var identityConfirm by remember { mutableStateOf(false) }
    var j1939BenchConfirm by remember { mutableStateOf(false) }
    var phoneCatalogOpen by remember { mutableStateOf(false) }
    var mpCheckOnly by remember { mutableStateOf(false) }
    var faultVehicle by remember { mutableStateOf<AddressedVehicle?>(null) }
    var faultChoice by remember { mutableStateOf<AddressedFaultProfile?>(null) }
    var faultPrecheck by remember { mutableStateOf(false) }
    var faultConfirmed by remember { mutableStateOf(false) }
    var faultBatch by remember { mutableStateOf(false) }
    var batchPrefix by remember { mutableStateOf("") }
    var mpPicker by remember { mutableStateOf(false) }
    var mpChoice by remember { mutableStateOf<Mp3Snapshot?>(null) }
    var extraMode by remember { mutableStateOf<ExtraSnapshot?>(null) }
    var groupOnly by remember { mutableStateOf(false) }
    var j1939PilotConfirm by remember { mutableStateOf(false) }
    val obdScreen=remember { MiniObdScreen() }
    var genericOpen by remember { mutableStateOf(false) }
    var scaniaExtraOptIn by remember { mutableStateOf(false) }
    var genericConfirm by remember { mutableStateOf(false) }
    var genericAdapterDraft by remember { mutableStateOf<MiniGenericAdapterDraft?>(null) }
    var trailerAdapterDraft by remember { mutableStateOf<MiniTrailerAdapterDraft?>(null) }
    var trailerReviewAction by remember { mutableStateOf<MiniGuidedTrailerAction?>(null) }
    var lastGenericRead by remember { mutableStateOf(false) }
    var genericScan by remember { mutableStateOf(MiniScanState()) }
    var genericReport by remember { mutableStateOf("") }
    var genericSnapshots by remember { mutableStateOf(emptyList<J1939SnapshotPreview>()) }
    var genericBatches by remember { mutableStateOf(emptyList<J1939LiveBatch>()) }
    var genericSessionId by remember { mutableLongStateOf(0L) }
    var oemEvidenceOpen by remember { mutableStateOf(false) }
    var kwpVehicleSearchOpen by remember { mutableStateOf(false) }
    var confirmedRoutes by remember { mutableStateOf(emptyList<CdpJ1939Route>()) }
    var includeStoredPilot by remember { mutableStateOf(false) }
    var seriesChoice by remember { mutableStateOf<CdpJ1939ParameterRead?>(null) }
    var includeParameterPilot by remember { mutableStateOf(false) }
    var routeReviewOpen by remember { mutableStateOf(false) }
    var profileOpen by remember { mutableStateOf(false) }
    var partCatalogOpen by remember { mutableStateOf(false) }
    var gapsOpen by remember { mutableStateOf(false) }
    var miniAccountOpen by remember { mutableStateOf(false) }
    var developerOpen by remember { mutableStateOf(false) }
    var referencePage by remember { mutableStateOf<MiniReferencePage?>(null) }
    var advanced by remember { mutableStateOf(false) }
    var tab by rememberSaveable { mutableStateOf(MiniMobileTab.HOME) }
    var settingsPage by rememberSaveable(tab){mutableStateOf(MiniSettingsPage.ROOT)}
    var diagnosticArea by rememberSaveable { mutableStateOf(MiniDiagnosticArea.GENERAL) }
    var vehicleAlias by rememberSaveable { mutableStateOf("") }
    val lastVehicleStore=remember(context){MiniLastVehicleStore(context)}
    var lastVehicle by remember{mutableStateOf<MiniLastVehicle?>(null)}
    var lastVehicleSaving by remember{mutableStateOf(false)}
    var lastVehicleMessage by remember{mutableStateOf("")}
    LaunchedEffect(lastVehicleStore){lastVehicle=withContext(Dispatchers.IO){lastVehicleStore.read()}}
    var faultRevision by remember { mutableIntStateOf(0) }
    var cloudHistoryOpen by remember { mutableStateOf(false) }
    var step by rememberSaveable { mutableStateOf(MiniMobileStep.ADAPTER) }
    var readBranch by rememberSaveable { mutableStateOf(MiniReadBranch.AUTO) }
    var guidedPage by rememberSaveable { mutableStateOf(MiniGuidedPage.MODE) }
    var guidedResume by rememberSaveable { mutableStateOf(false) }
    var guidedReturnFromAdapter by rememberSaveable { mutableStateOf(false) }
    var guidedReturnTab by rememberSaveable { mutableStateOf<MiniMobileTab?>(null) }
    // A confirmed read continuation is intentionally NOT saved/restored.
    var guidedPendingRead by remember { mutableStateOf<MiniGuidedReadTicket?>(null) }
    var guidedExternalPrompt by remember { mutableStateOf(false) }
    var guidedReadMessage by remember { mutableStateOf("") }
    var blocksFromReview by rememberSaveable { mutableStateOf(false) }
    var guidedResultFromMore by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(step){
        if(step==MiniMobileStep.ADAPTER&&!guidedReturnFromAdapter){guidedPage=MiniGuidedPage.MODE;guidedResume=false;guidedReturnTab=null}
        if(step==MiniMobileStep.VEHICLE&&guidedReturnFromAdapter)guidedReturnFromAdapter=false
    }
    var branchCatalog by remember { mutableStateOf<MiniReadBranch?>(null) }
    val truck=MiniSelectedRead.truck(kind,maker,family,readYear,null)?.withActrosScan()
    val driver=remember{MiniDriverSearch()}
    var masterWindow by remember { mutableStateOf<MiniPrivateHistory.ManualWindow?>(null) }
    fun manualAllowed()=accountLinked && !miniAccountOpen && masterWindow?.valid(context)==true
    LaunchedEffect(foreground,accountLinked,miniAccountOpen){
        if(!accountLinked || miniAccountOpen)masterWindow=null
        if(foreground && accountLinked && !miniAccountOpen)while(true){
            masterWindow=withContext(Dispatchers.IO){
                runCatching{MiniPrivateHistory.checkManual(context.applicationContext)}.getOrNull()
            }
            delay(240_000L)
        }
    }
    // Invalidate the visible controls even when no further tap causes recomposition.
    LaunchedEffect(masterWindow,foreground){
        val window=masterWindow ?: return@LaunchedEffect
        if(foreground){
            delay(window.remainingMs(context))
            if(masterWindow===window && !window.valid(context))masterWindow=null
        }
    }
    val manualAccess=manualAllowed()
    LaunchedEffect(guidedPage,truck,readBranch){
        if(!advanced && ((guidedPage !in listOf(MiniGuidedPage.MODE,MiniGuidedPage.DETAILS) && readBranch==MiniReadBranch.AUTO) ||
            (guidedPage in listOf(MiniGuidedPage.REVIEW,MiniGuidedPage.MORE,MiniGuidedPage.BLOCKS,MiniGuidedPage.RESULT) && truck==null))){
            guidedPage=MiniGuidedPage.MODE;guidedResume=false
        }
    }
    var networkPriority by remember(kind,makerName,family,readYear,vehicleAlias,selected,adapterKind,advanced,readBranch){
        mutableStateOf<TruckSystem?>(null)
    }
    val scan=remember(kind,makerName,family,readYear,vehicleAlias,readBranch){
        MiniScanState().apply { routes=MiniReadModels.routes(truck) }
    }
    val selectedAddress=runCatching{selected?.address}.getOrNull()
    var resultAdapter by remember(scan){mutableStateOf(selectedAddress)}
    LaunchedEffect(scan,selectedAddress,adapterKind){
        if(selectedAddress!=null && resultAdapter!=null && selectedAddress!=resultAdapter){
            scan.routes=MiniReadModels.routes(truck);scan.preferred=null;scan.networkChoice=null
            scan.retainAsPrevious("Адаптер сменён. Показаны результаты предыдущего чтения.")
        }
        if(selectedAddress!=null)resultAdapter=selectedAddress
        if(adapterKind!=MiniAdapterKind.AUTOCOM){scan.routes=MiniReadModels.routes(truck);scan.preferred=null;scan.networkChoice=null;scan.retainAsPrevious("Показаны результаты предыдущего чтения.")}
    }
    LaunchedEffect(manualAccess,busy,foreground,tab,step,driver.page,driver.showResult){
        if(!manualAccess && !busy && foreground){
            advanced=false
            driver.leaveRestrictedPage()
            guidedPendingRead=null;guidedPage=MiniGuidedPage.MODE;guidedResume=false
            genericOpen=false;genericConfirm=false;j1939PilotConfirm=false;branchCatalog=null
            trailerAdapterDraft=null;genericAdapterDraft=null;trailerReviewAction=null
            scan.networkChoice=null;obdScreen.close()
            if(tab==MiniMobileTab.DIAGNOSTICS && step !in listOf(MiniMobileStep.ADAPTER,MiniMobileStep.VEHICLE))
                step=MiniMobileStep.VEHICLE
        }
    }
    var activeOnly by remember(scan){mutableStateOf(false)}
    // A delayed callback can only populate its own foreground session.
    var networkHint by remember(scan,truck,foreground,advanced,selectedAddress,adapterKind){ mutableStateOf(emptyList<CdpJ1939Route>()) }
    // Only an explicit variant confirmation may continue a pending read.
    // In particular, do not persist a pending operation with the saved vehicle.
    var yearStart by remember(tab,step,kind,makerName,vehicleAlias,selected,adapterKind,advanced,foreground){
        mutableStateOf<MiniManualChoice?>(null)
    }
    var system by rememberSaveable { mutableStateOf(TruckSystem.UNKNOWN) }
    var ecuGroup by remember(kind,makerName,family,readYear,system,vehicleAlias){mutableStateOf(suggestedNetworkGroup(system.name))}
    var feature by rememberSaveable { mutableStateOf(MiniDiagnosticFunction.ERRORS) }
    var parameterRecording by remember { mutableStateOf(false) }
    var recordingBackNotice by remember { mutableStateOf(false) }
    var parameterDemo by remember { mutableStateOf(false) }
    var parameterQuality by remember { mutableStateOf<MiniSampleQuality?>(null) }
    var makerMenu by remember { mutableStateOf(false) }
    var familyMenu by remember { mutableStateOf(false) }
    var liveInfo by remember { mutableStateOf(false) }
    var kamazReadOpen by remember { mutableStateOf(false) }
    var mercedesReadOpen by remember { mutableStateOf(false) }
    var kamazReferenceOpen by remember { mutableStateOf(false) }
    var modelCoverageOpen by remember { mutableStateOf(false) }
    var modelWorkshopOpen by remember { mutableStateOf(false) }
    var registryCreditsOpen by remember { mutableStateOf(false) }
    var trailerMakerName by rememberSaveable { mutableStateOf<String?>(null) }
    val trailerMaker=MiniTrailerModelCatalog.makes.firstOrNull{it.maker==trailerMakerName}
    var trailerModel by rememberSaveable { mutableStateOf<String?>(null) }
    var trailerMakerMenu by remember { mutableStateOf(false) }
    var trailerModelMenu by remember { mutableStateOf(false) }
    // Restore only navigation and catalogue labels. Transport, confirmation dialogs,
    // recording state and permissions remain owned by their current controllers.
    LaunchedEffect(Unit){
        if(maker==null)makerName=null
        val validFamily=MiniWorkspacePreferences.restoredLabel(family,maker?.families.orEmpty())
        if(validFamily!=family){family=validFamily;vehicleAlias=""}
        if(kind!=VehicleKind.TRUCK || validFamily==null)readYear=null
        if(maker==null||family==null)vehicleAlias=""
        if(trailerMaker==null)trailerMakerName=null
        trailerModel=MiniWorkspacePreferences.restoredLabel(trailerModel,trailerMaker?.models.orEmpty())
        val validStep=MiniWorkspacePreferences.restoredStep(step,MiniMobileFlow.canSelectSystem(kind,maker,family))
        if(validStep in listOf(MiniMobileStep.FUNCTIONS,MiniMobileStep.DETAIL) && kind==VehicleKind.TRUCK)step=MiniMobileStep.SYSTEM
        else if(validStep!=step){step=validStep;system=TruckSystem.UNKNOWN;vehicleAlias=""}
    }
    val supportState=mapOf("tab" to tab.name,"step" to step.name,
        "adapter" to (adapterKind?.name ?: "NONE"),"bluetooth" to bluetoothHealth.name,
        "linkOpen" to sppOpened.toString(),"busy" to busy.toString(),
        "outcome" to (benchState.result?.outcome?.name ?: "NONE"),
        "mode" to lastMode,"readBranch" to readBranch.name,"vehicle" to kind.name,"maker" to maker?.maker.orEmpty(),
        "family" to family.orEmpty(),"system" to system.name,"feature" to feature.name,
        "area" to diagnosticArea.name,"demo" to (demo||parameterDemo).toString(),
        "offlineReview" to offlineOpen.toString(),"routeReview" to routeReviewOpen.toString(),
        "profile" to profileOpen.toString(),"gapReview" to gapsOpen.toString(),
        "foreground" to foreground.toString(),"year" to readYear?.toString().orEmpty(),
        "focus" to scan.focus.orEmpty(),"resultCount" to scan.rows.size.toString(),"previousRead" to scan.showingPrevious.toString())
    LaunchedEffect(founderActive,supportState){
        if(founderActive && !withContext(Dispatchers.IO){support.observe(supportState)})traceWarning=true
    }
    fun ownerAction(code:String){
        if(!founderActive)return
        val wall=System.currentTimeMillis();val elapsed=SystemClock.elapsedRealtime()
        journalScope.launch{if(!withContext(Dispatchers.IO){support.action(code,wall,elapsed)})traceWarning=true}
    }
    fun allowed() = Build.VERSION.SDK_INT < 31 ||
        context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
    fun selectedAdapterReady():Boolean {
        if(!allowed())return false
        val candidate=selected ?: return false
        return runCatching {
            CdpAdapterDiscovery.eligible(candidate.name,candidate.address,
                pickedAddress?.takeIf{manualSelection && savedAddress==it},
                candidate.bondState==BluetoothDevice.BOND_BONDED)
        }.getOrDefault(false)
    }
    fun currentHealth():MiniBluetoothHealth {
        if(!allowed())return MiniBluetoothHealth.PERMISSION_REQUIRED
        if(!probe.supported())return MiniBluetoothHealth.UNSUPPORTED
        return runCatching{
            when{
                !probe.enabled() -> MiniBluetoothHealth.OFF
                benchState.adapter==MiniAdapterKind.AUTOCOM && selected?.bondState?.let{it!=BluetoothDevice.BOND_BONDED}==true -> MiniBluetoothHealth.PAIRING_LOST
                else -> MiniBluetoothHealth.READY
            }
        }.getOrDefault(MiniBluetoothHealth.UNKNOWN)
    }
    fun genericDraftContext()=tab==MiniMobileTab.DIAGNOSTICS && !advanced &&
        readBranch==MiniReadBranch.NETWORK && guidedPage==MiniGuidedPage.CHOICE
    fun genericAdapterReady()=adapterKind==MiniAdapterKind.AUTOCOM && allowed() &&
        currentHealth()==MiniBluetoothHealth.READY && selectedAdapterReady() &&
        ownedLink.phase!=MiniSppPhase.CONNECTING && foreground && !busy &&
        !journalExporting && !parameterRecording && !journalClearConfirm
    fun discardGenericDraft(){
        if(genericAdapterDraft==null)return
        genericAdapterDraft=null;genericOpen=false;genericConfirm=false;j1939PilotConfirm=false
        confirmedRoutes=emptyList();includeStoredPilot=false;includeParameterPilot=false
        seriesChoice=null;extraMode=null;groupOnly=false;guidedReturnFromAdapter=false
    }
    fun returnGenericDraft(){
        val draft=genericAdapterDraft?:return
        if(!draft.canReturn(genericDraftContext() && step==MiniMobileStep.ADAPTER,genericAdapterReady(),true))return
        genericAdapterDraft=null;guidedReturnFromAdapter=false
        confirmedRoutes=draft.routes.toList();includeStoredPilot=draft.stored;includeParameterPilot=draft.parameters
        seriesChoice=draft.series;extraMode=draft.extra;groupOnly=draft.groupOnly
        genericOpen=true;genericConfirm=true;j1939PilotConfirm=true;step=MiniMobileStep.VEHICLE
    }
    LaunchedEffect(tab,step,guidedPage,readBranch,advanced,genericAdapterDraft){
        if(genericAdapterDraft!=null && (!genericDraftContext() || step!=MiniMobileStep.ADAPTER))discardGenericDraft()
    }
    fun trailerDraftContext()=tab==MiniMobileTab.DIAGNOSTICS && !advanced &&
        readBranch==MiniReadBranch.OEM && kind==VehicleKind.TRAILER && guidedPage==MiniGuidedPage.TRAILER
    fun discardTrailerDraft(){
        if(trailerAdapterDraft!=null)guidedReturnFromAdapter=false
        trailerAdapterDraft=null;trailerReviewAction=null
    }
    fun returnTrailerDraft(){
        val draft=trailerAdapterDraft?:return
        val review=draft.review(trailerDraftContext() && step==MiniMobileStep.ADAPTER,genericAdapterReady(),true)?:return
        trailerAdapterDraft=null;guidedReturnFromAdapter=false
        trailerReviewAction=review;step=MiniMobileStep.VEHICLE
    }
    LaunchedEffect(tab,step,guidedPage,readBranch,kind,advanced,trailerAdapterDraft,trailerReviewAction){
        if(!trailerDraftContext() || (trailerAdapterDraft!=null&&step!=MiniMobileStep.ADAPTER) ||
            (trailerReviewAction!=null&&step!=MiniMobileStep.VEHICLE))discardTrailerDraft()
    }
    fun cancelGuidedRead(message:String){
        if(guidedPendingRead==null)return
        guidedPendingRead=null;guidedExternalPrompt=false;guidedReadMessage=message
        if(step==MiniMobileStep.ADAPTER && guidedReturnFromAdapter){step=MiniMobileStep.VEHICLE;guidedReturnFromAdapter=false}
    }
    fun refresh() {
        if (busy || sppOpened || benchState.adapter != MiniAdapterKind.AUTOCOM) return
        bluetoothHealth=currentHealth()
        reconnect=MiniReconnectPolicy()
        benchState=benchState.select(benchState.adapter)
        selected = null
        devices = emptyList()
        if (!allowed()) { status = "Разрешите доступ к ближайшим устройствам"; return }
        if (!probe.supported()) { status = "Bluetooth Classic недоступен на этом телефоне"; return }
        if (!runCatching { probe.enabled() }.getOrDefault(false)) {
            status = "Bluetooth выключен. Откройте настройки Bluetooth."; return
        }
        val found = runCatching { probe.paired() }
        devices = found.getOrDefault(emptyList())
        selected = if(manualSelection) MiniWorkspacePreferences.manualDeviceIndex(savedAddress,
            devices.map{runCatching{it.address}.getOrNull()})?.let{devices[it]}
            else CdpAdapterDiscovery.automaticIndex(devices.map{runCatching{it.name}.getOrNull()})?.let{devices[it]}
        status = when {
            found.isFailure -> "Не удалось получить устройства Bluetooth. Проверьте разрешение и повторите."
            devices.isEmpty() -> "Нет сопряжённых устройств. Включите Bluetooth и выполните сопряжение в настройках."
            selected != null -> "Адаптер выбран. Выполните проверку связи."
            manualSelection -> "Ранее выбранный адаптер недоступен. Выберите его вручную или запустите автопоиск."
            else -> "Выберите диагностический адаптер вручную."
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (benchState.adapter == MiniAdapterKind.AUTOCOM) {
            if (allowed()) refresh() else {
                devices = emptyList(); selected = null; status = "Доступ к Bluetooth не разрешён. Разрешите «Ближайшие устройства» в настройках приложения."
                cancelGuidedRead("Bluetooth не разрешён. Повторите чтение.")
                if(genericAdapterDraft!=null){discardGenericDraft();step=MiniMobileStep.VEHICLE}
                if(trailerAdapterDraft!=null){discardTrailerDraft();step=MiniMobileStep.VEHICLE}
            }
        }
        guidedExternalPrompt=false
    }
    val settings = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        if (benchState.adapter == MiniAdapterKind.AUTOCOM && !busy) {
            if (allowed()) {refresh();guidedExternalPrompt=false}
            else {
                guidedExternalPrompt=guidedPendingRead!=null
                permission.launch(arrayOf(Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN))
            }
        }else guidedExternalPrompt=false
    }
    LaunchedEffect(adapterKind) {
        if (adapterKind == MiniAdapterKind.AUTOCOM && allowed()) refresh()
    }
    fun finishRecord(rows:List<MiniScanBlock>,reply:MiniBenchResult?,finished:Boolean=true){
        val record=probe.record?:return
        probe.record=null
        val isDriver=lastMode=="driver"
        val app=context.applicationContext
        val snapshot=rows.toList()
        val missingStepData=isDriver && driver.missingStepData
        val known=if(isDriver)driver.known else emptySet()
        val attempt=driver.sessionEpoch
        MiniJourneys.storage.launch{
            val message=record.save(app,snapshot,reply,finished,missingStepData,known)
            journalScope.launch{
                if(isDriver && driver.sessionEpoch==attempt && !driver.running)driver.syncMessage=message
                else if(!isDriver)journalMessage=message
            }
        }
    }
    fun cancelProbe(reason:String="CANCELLED") {
        ownerAction("CANCEL_OR_FAILURE_"+reason)
        reconnect=MiniReconnectPolicy()
        val failed=reason=="BLUETOOTH_UNAVAILABLE" || reason=="FAILED"
        val stoppingScan=if(lastGenericRead)genericScan else scan
        val diagnostic=lastMode in listOf("driver","mbCan","volvo","obdCan","j1939bench","j1939pilot","mp3snapshot","scaniaS6","knorrTebs","wabcoTebs")
        val detail=if(diagnostic)"Диагностическая проверка прервана; завершение сеанса ЭБУ не подтверждено. Автоматического повтора нет." else "Проверка прервана."
        // Flush observed OEM replies while this scan and its callback still own
        // the screen, before deciding whether to restore a previous reading.
        val close=if(lastMode=="link")MiniSppSessionOwner.stop(context,reason) else probe.stop(reason,detail+" Причина: "+reason,terminal=if(failed)"FAILED" else null,preservePending=true)
        if(stoppingScan.running && !lastGenericRead && lastMode=="j1939pilot" && !stoppingScan.parametersOnly)
            stoppingScan.rows=stoppingScan.rows.map{if(it.id in stoppingScan.oldIds)it else it.interruptedList()}
        if(stoppingScan.running){stoppingScan.restorePreviousIfNoResponse();stoppingScan.preferred=null;stoppingScan.running=false;stoppingScan.notice=if(close.retainedLink)
            "Чтение остановлено до отправки запросов. Bluetooth сохранён."
            else if(failed)"Чтение прервано: "+(if(reason=="BLUETOOTH_UNAVAILABLE")"потеряна доступность Bluetooth." else "не удалось записать событие журнала.")+" Полученные ответы сохранены отдельно. Завершение связи не подтверждено."
            else "Чтение остановлено. Завершение связи не подтверждено. На неподвижной машине отсоедините адаптер."}
        sppOpened=close.retainedLink
        journalRevision++; journalMessage=if(close.journalSaved) "Сеанс сохранён" else "Ошибка записи журнала"
        benchState=if(failed && benchState.adapter==MiniAdapterKind.AUTOCOM)
            benchState.complete(benchState.epoch,MiniAdapterKind.AUTOCOM,MiniBenchResult(MiniBenchOutcome.FAILED,detail+" Причина: "+reason,
                journalIssue=!close.journalSaved || reason=="FAILED",transportIssue=reason=="BLUETOOTH_UNAVAILABLE" || !close.socketClosed))
            else benchState.cancel()
        busy=false
        val cancelDetail=if(close.retainedLink)"Чтение остановлено до отправки запросов. Bluetooth сохранён." else detail
        val cancelledReport = batchPrefix + status + "\n"+cancelDetail+" Причина: "+reason+
            (if(close.socketClosed&&!close.retainedLink)" Сокет закрыт." else "")+
            (if(diagnostic&&close.socketClosed&&!close.retainedLink)" На неподвижном автомобиле отсоедините адаптер." else "")+
            (if(!close.safeToContinue)"\n"+close.note() else "")
        status = cancelledReport
        if(lastMode=="mbCan")mbCanResults.finish(cancelledReport)
        if(lastMode=="volvo")volvoResults.finish(cancelledReport)
        val gmCancelled=gmState.running
        if(gmCancelled)gmState.finish(cancelledReport)
        if(lastMode=="driver")driver.stop(cancelledReport)
        finishRecord(if(lastMode=="driver")driver.rows else if(gmCancelled)gmState.rows else emptyList(),null,false)
        if(lastMode=="driver"){lastReport=cancelledReport;return}
        if(!lastGenericRead && lastMode=="j1939pilot")
            scan.selectedView=scan.selectedView?.merge(emptyList(),transportIssue=true)
        if(lastGenericRead){
            genericScan.rows=genericScan.rows.map{it.interruptedList()}
            genericReport=MiniGenericJ1939.journalLabel+"\n"+cancelledReport
        }else if(lastMode=="obdCan"){obdScreen.report=cancelledReport}
        else if(lastMode=="btBench"){btBenchReport=cancelledReport}
        else{
            lastReport=cancelledReport
            if(diagnostic&&lastSelectedRead!=null)lastSelectedReport=lastReport
        }
        batchPrefix=""
        if(reason=="CANCELLED" && genericAdapterDraft!=null){discardGenericDraft();step=MiniMobileStep.VEHICLE}
        if(reason=="CANCELLED" && trailerAdapterDraft!=null){discardTrailerDraft();step=MiniMobileStep.VEHICLE}
    }
    fun disconnectLink(reason: String = "USER_DISCONNECTED"):Boolean {
        // Do not silently close a parked link to bypass its recovery restriction.
        if(reason=="REPLACED" && MiniSppSessionOwner.awaitingSync(MiniSppSessionOwner.state.value.device)){
            status=MiniConnectionStatus.SYNC_NOTICE
            return false
        }
        reconnect=MiniReconnectPolicy()
        sppOpened=false
        val close=MiniSppSessionOwner.stop(context,reason)
        journalRevision++
        journalMessage=if(close.journalSaved) "Сеанс сохранён" else "Ошибка записи журнала"
        benchState=benchState.select(benchState.adapter)
        status=(if(close.socketClosed) "Bluetooth отключён" else "Отключение Bluetooth не подтверждено.")+
            (if(close.safeToContinue)"" else "\n"+close.note())
        lastReport=status
        return close.safeToContinue
    }
    fun beginDriver(plan:MiniDriverPlan,extra:Boolean){
        val device=selected ?: return
        if(!genericAdapterReady() || lastVehicleSaving || scan.running || manualPicker || adapterPicker ||
            usbProbeOpen || advanced || tab!=MiniMobileTab.DIAGNOSTICS || step!=MiniMobileStep.VEHICLE ||
            driver.page!=MiniSearchPage.REVIEW || driver.running || driver.selected!=plan || !plan.current())return
        if(plan.requiresMaster && (!plan.permitted(manualAllowed()) || extra)){
            driver.notice="Для этого режима нужен действующий доступ мастера. Запросы не отправлены."
            return
        }
        val connected=sppOpened || MiniSppSessionOwner.state.value.phase==MiniSppPhase.CONNECTED
        if(MiniSppSessionOwner.awaitingSync(device) && plan.steps(extra).any{it !is MiniDriverStep.Network}){
            driver.notice=MiniConnectionStatus.SYNC_NOTICE+" Запросы не отправлены."
            return
        }
        val reusable=plan.acceptsHeld(extra)
        val heldId=if(connected && reusable)MiniSppSessionOwner.held(device) else null
        if(connected && reusable && heldId==null){
            driver.notice="Адаптер изменился. Проверьте подключение. Запросы не отправлены."
            return
        }
        if(connected && !reusable && !disconnectLink("REPLACED")){
            driver.notice="Предыдущее подключение не закрыто. Запросы не отправлены."
            return
        }
        if(driver.manualPlan&&!manualAllowed()){driver.notice="Подтвердите доступ мастера.";return}
        val card=driver.garage
        if(card!=null && (card.owner!=MiniPrivateHistory.account(context)||!miniMatches(card,plan))){
            driver.notice="Машина или кабинет изменились. Выберите машину заново.";return
        }
        if(!connected && reusable && plan.steps(extra).any{it is MiniDriverStep.Network || it is MiniDriverStep.Address}) {
            if(MiniSppTransportFence.process.closeUnconfirmed()){
                driver.notice=MiniSppTransportFence.CLOSE_UNCONFIRMED
                return
            }
            driver.notice="Подключаем Bluetooth. После подключения нажмите чтение ещё раз."
            lastMode="link"
            MiniSppSessionOwner.connect(context,device)
            return
        }
        driver.syncMessage=""
        probe.record=MiniJourneys.begin(context,MiniScope.from(plan),card,driver.trail)
        driver.trail=null
        ownerAction("START_DRIVER_SEARCH")
        lastMode="driver";lastGenericRead=false;busy=true;sppOpened=heldId!=null
        reconnect=MiniReconnectPolicy();benchState=benchState.begin()
        batchPrefix="";lastReport="";lastSelectedLiveSession=null
        val token=benchState.epoch
        val previousEquipment=if(card==null)emptySet() else
            runCatching{MiniVehicleEvidence.prior(context,card)}.getOrDefault(emptySet())
        driver.start(plan,extra,probe,device,heldId=heldId,previousEquipment=previousEquipment,valid={
            foreground && busy && lastMode=="driver" && selected==device && benchState.epoch==token &&
                (!plan.requiresMaster || manualAllowed()) &&
                adapterKind==MiniAdapterKind.AUTOCOM && selectedAdapterReady() &&
                currentHealth()==MiniBluetoothHealth.READY && !journalExporting &&
                tab==MiniMobileTab.DIAGNOSTICS && step==MiniMobileStep.VEHICLE
        },update={status=it},done={reply->
            if(benchState.epoch==token){
                benchState=benchState.complete(token,MiniAdapterKind.AUTOCOM,reply)
                sppOpened=MiniSppSessionOwner.held(device)!=null
                if(card!=null && reply.outcome==MiniBenchOutcome.SPP_CONNECTED && !reply.transportIssue &&
                    !reply.journalIssue && driver.reports.size==plan.steps(extra).size){
                    runCatching{MiniVehicleEvidence.record(context,card,driver.rows)}
                }
                finishRecord(driver.rows,reply,driver.reports.size==plan.steps(extra).size)
                busy=false;status=driver.notice;journalRevision++
                lastReport=plan.title+"\n"+driver.notice+"\n"+driver.reports.joinToString("\n"){it.second}
            }
        })
    }
    fun logUnsent(vehicle:MiniSelectedRead,reason:String,explanation:String,target:AddressedFaultProfile?=null,
        attemptBranch:MiniReadBranch=readBranch){
        // An unsent selected attempt is not the previous mode's result.
        // Do not change provenance of a still-running actual session.
        if(!busy){
            lastReadAlias=vehicleAlias.trim();lastSelectedRead=vehicle;lastReadBranch=attemptBranch
            lastSelectedReport=explanation;lastReadScope=target?.name ?: vehicle.system?.title.orEmpty()
            lastSelectedLiveSession=null;scan.clearDisplaySession();lastGenericRead=false
        }
        if(scan.running)scan.restorePreviousIfNoResponse() else scan.retainAsPrevious(explanation)
        scan.running=false
        scan.notice=explanation
        journalExporting=true
        journalScope.launch {
            try{
                val saved=withContext(Dispatchers.IO){
                    runCatching { journal.autoReadBlocked(vehicle,reason,target?.name ?: vehicle.system?.name,System.currentTimeMillis()){
                        SystemClock.elapsedRealtime()
                    } }.getOrDefault(false)
                }
                journalRevision++
                scan.notice=explanation+if(saved)" Причина сохранена в журнале." else " Журнал не записан. Проверьте свободное место и лимит сеансов."
            }finally{journalExporting=false}
        }
    }
    fun trailerLabel(mode:String)=listOfNotNull(if(mode=="wabcoTebs") "WABCO TEBS E" else "Knorr TEBS G1/G2",trailerMakerName,trailerModel).joinToString(" · ")
    fun blockedTrailer(reason:String,mode:String){
        val label=trailerLabel(mode)
        lastMode=mode
        lastReport=label+"\n"+reason
        journalExporting=true
        journalScope.launch{
            try{
                val ok=withContext(Dispatchers.IO){
                    runCatching{journal.trailerBlocked(label,reason,System.currentTimeMillis()){SystemClock.elapsedRealtime()}}.getOrDefault(false)
                }
                journalRevision++
                status=reason+if(ok)" Причина сохранена." else " Журнал не записан."
                if(lastMode==mode && lastReport==label+"\n"+reason)lastReport=label+"\n"+status
            }finally{journalExporting=false}
        }
    }
    fun runProbe(mode: String, extra:ExtraSnapshot?=null, connectionMethod:CdpJ1939Connection=CdpJ1939Connection.DIRECT, onlySelected:Boolean=false, mp:Mp3Operation?=null, pilotRoutes: Set<CdpJ1939Route> = setOf(CdpJ1939Route.CAN_6_14_250), includeStored: Boolean = false, includeParameters: Boolean = false, seriesRead: CdpJ1939ParameterRead? = null, selection: MiniSelectedRead? = null, selectionEvents: List<String> = emptyList(), batch: MiniAddressedBatch? = null, scaniaTarget:String?=null, genericRead:Boolean=false, btBench:CdpBtBenchProfile?=null, obd:MiniObdVehicle?=null, isolatedDm1:CdpIsolatedDm1?=null, volvo:MiniVolvoRead.Request?=null, mbCan:MercedesCanOem.Request?=null) {
        if (isolatedDm1 != null && (mode != "j1939bench" || scan.running || parameterRecording ||
            adapterKind != MiniAdapterKind.AUTOCOM || selection != null || batch != null)) return
        if(mode !in setOf("link","identity","metadata") && !manualAllowed()){
            if(!busy){
                status="Ручной поиск доступен только мастерам."
                if(scan.running){scan.restorePreviousIfNoResponse();scan.running=false;scan.notice=status}
            }
            return
        }
        if (busy || journalExporting || journalClearConfirm || manualPicker || adapterPicker || usbProbeOpen){
            if(scan.running && selection!=null && !journalExporting)logUnsent(selection,"WORKSPACE_BUSY",
                "Чтение не началось. Завершите предыдущую операцию.",(mp as? Mp3Operation.Faults)?.profile,
                miniSelectedAttemptBranch(mode,readBranch))
            return
        }
        if(mp is Mp3Operation.Composition){
            if(mode!="mp3snapshot" || batch!=null || scan.running || parameterRecording || !foreground ||
                adapterKind!=MiniAdapterKind.AUTOCOM || readBranch!=MiniReadBranch.OEM ||
                truck!=selection || selection!=mp.truck || !mp.matches(selectionEvents,mp.label) ||
                genericRead || extra!=null || selectedAddress==null)return
            gmState.begin(mp,vehicleAlias,selectedAddress)
        }
        require((mode=="mbCan")==(mbCan!=null))
        if(mbCan!=null){
            if(!foreground || adapterKind!=MiniAdapterKind.AUTOCOM || scan.running || parameterRecording ||
                readBranch!=MiniReadBranch.OEM || truck!=selection || selection!=mbCan.truck ||
                selectedAddress==null || batch!=null || genericRead || mp!=null || extra!=null ||
                !mbCan.matches(selectionEvents,mbCan.label))return
            mbCanResults.start(mbCan,vehicleAlias,selectedAddress)
        }
        require((mode=="volvo")==(volvo!=null))
        if(volvo!=null){
            if(!foreground || adapterKind!=MiniAdapterKind.AUTOCOM || scan.running || parameterRecording ||
                readBranch!=MiniReadBranch.OEM || truck!=selection || selection!=volvo.truck ||
                !volvo.matches(selectionEvents,volvo.label))return
            volvoResults.start(volvo,vehicleAlias,selectedAddress)
        }
        require((mode=="obdCan")==(obd!=null))
        if(obd!=null){
            require(obdScreen.accepts(obd) && selectionEvents==obd.events() && selection==null &&
                !genericRead && !scan.running && !parameterRecording && mp==null && batch==null && extra==null)
            obdScreen.report=""
        }
        require((mode=="btBench")==(btBench!=null))
        require(btBench==null || (selection==null && !genericRead && !scan.running &&
            CdpFieldRead.valid(btBench,selectionEvents)))
        require(genericRead==(MiniGenericJ1939.journalEvent in selectionEvents))
        if(MiniSelectedSae.event in selectionEvents){
            val offer=requireNotNull(selection?.let{MiniConnectionCatalog.plan(it).sae})
            require(mode=="j1939pilot" && !genericRead && offer.allows(pilotRoutes,true,seriesRead!=null || extra!=null))
            require(selectionEvents.filter{it.startsWith("SELECTED_SAE_")}==offer.events(pilotRoutes.toList(),true,seriesRead!=null || extra!=null))
        }
        require(MiniGenericJ1939.permitsExtra(extra,selection,MiniGenericJ1939.scaniaExtraEvent in selectionEvents) && (!genericRead || extra!=ExtraSnapshot.SCANIA))
        require(!genericRead || (mode=="j1939pilot" && genericOpen && batch==null && mp==null &&
            MiniGenericJ1939.canStart(pilotRoutes,seriesRead!=null || extra!=null,selection) &&
            pilotRoutes==confirmedRoutes.toSet()))
        require(batch==null || (mp is Mp3Operation.Faults && mp.profile==batch.current && !mp.checkOnly && selection==batch.selection))
        ownerAction("START_"+mode.uppercase(java.util.Locale.ROOT))
        networkHint=emptyList()
        batchPrefix=batch?.reportPrefix().orEmpty()
        if(mode!="link" && mode!="btBench" && mode!="obdCan" && !genericRead){
        lastReadAlias=vehicleAlias.trim()
        lastSelectedRead=selection
        lastReadBranch=miniSelectedAttemptBranch(mode,readBranch)
        lastSelectedLiveSession=null;lastExtra=null;scan.clearDisplaySession()
        if(selection!=null)lastGenericRead=false
        lastSelectedReport=""
        lastReadScope=when {
            mp is Mp3Operation.Composition -> mp.title
            mbCan!=null -> mbCan.title
            volvo!=null -> volvo.title
            scaniaTarget!=null -> "Scania · ЭБУ "+scaniaTarget
            mode=="scaniaS6" -> "Scania · ${ScaniaS6.trucks().size} адресов"
            mode=="j1939pilot" -> "Вся сеть J1939"
            mp is Mp3Operation.Faults -> (if(mp.checkOnly)"Проверка связи · " else "Адресный опрос · ")+mp.profile.name
            else -> ""
        }
        }
        if(btBench!=null){btBenchLastProfile=btBench;btBenchReport="";if("FIELD_CABLE_POWER_CONFIRMED" !in selectionEvents)fieldKey=""}
        fun blocked(message:String) {
            status=message
            if(mp is Mp3Operation.Composition)gmState.finish(message+" Запросы не отправлены.")
            if(mbCan!=null)mbCanResults.finish(message+" Запросы не отправлены.")
            if(volvo!=null)volvoResults.finish(message+" Запросы не отправлены.")
            if(obd!=null)obdScreen.report=message+" Запросы не отправлены."
            if(btBench!=null)btBenchReport=btBench.title+"\n"+message+" Запросы не отправлены."
            if(mode in setOf("knorrTebs","wabcoTebs"))blockedTrailer(message,mode)
            if(scan.running && selection!=null)logUnsent(selection,"TRANSPORT_NOT_READY",
                "Не удалось начать чтение. Проверьте подключение адаптера.",(mp as? Mp3Operation.Faults)?.profile,
                miniSelectedAttemptBranch(mode,readBranch))
            if(genericRead){
                val notice=message+"\nОпрос ЭБУ не начинался."
                genericScan.notice=notice
                genericScan.retainAsPrevious(notice)
                genericReport=MiniGenericJ1939.journalLabel+"\n"+notice
            }else if(selection!=null)lastSelectedReport=batchPrefix+message+"\nОпрос ЭБУ не начинался."
            batchPrefix=""
        }
        if(!foreground && mode!="link"){blocked("Новая диагностика не запускается в фоне. Вернитесь в приложение.");return}
        if(MiniSppTransportFence.process.closeUnconfirmed()){
            blocked(MiniSppTransportFence.CLOSE_UNCONFIRMED);if(!genericRead)lastReport=status
            return
        }
        val ownerPhase=MiniSppSessionOwner.state.value.phase
        if(ownerPhase==MiniSppPhase.CONNECTING){blocked("Дождитесь переподключения Bluetooth или отмените его.");return}
        val device = selected ?: run { blocked("Выберите сопряжённый Autocom."); return }
        if(mode!="link" && mode!="j1939pilot" && MiniSppSessionOwner.awaitingSync(device)){
            blocked(MiniConnectionStatus.SYNC_NOTICE)
            return
        }
        val acceptsHeld=mp is Mp3Operation.Composition || mode=="j1939pilot" || mode=="obdCan" || mode=="mbCan" || mode=="volvo" ||
            (mode=="btBench" && "FIELD_CABLE_POWER_CONFIRMED" in selectionEvents)
        val connected=sppOpened || ownerPhase==MiniSppPhase.CONNECTED
        val heldId=if(acceptsHeld && connected)MiniSppSessionOwner.held(device) else null
        if(connected && acceptsHeld && heldId==null){
            blocked("Адаптер изменился. Проверьте подключение. Запросы не отправлены.")
            return
        }
        if(connected && mode=="link")return
        if(connected && !acceptsHeld){
            if(mode in listOf("j1939bench","mp3snapshot","scaniaS6","knorrTebs","wabcoTebs","btBench")){
                blocked("Сначала отключите существующий Bluetooth-сеанс.")
                return
            }
            if(!disconnectLink("REPLACED"))return
        }
        if (!allowed()) { blocked("Разрешите доступ к Bluetooth."); return }
        if(mode in listOf("mbCan","volvo","obdCan","scaniaS6","knorrTebs","wabcoTebs","mp3snapshot","j1939pilot","j1939bench","identity","btBench") && !selectedAdapterReady()){
            blocked("Выберите сопряжённый Autocom в списке устройств.")
            return
        }
        if(mode=="j1939pilot" && heldId==null){
            blocked("Связь с Autocom изменилась. Подключите Bluetooth и повторите чтение.")
            return
        }
        if(connectionMethod.usesSearch && (mode!="j1939pilot" || heldId==null || !CdpJ1939Eobd.eligible(pilotRoutes) ||
                includeStored || includeParameters || seriesRead!=null || extra!=null || onlySelected)){
            blocked("Проверьте подключение Autocom и маршрут 6/14 · 250 кбит/с. Поиск не начат.")
            return
        }
        reconnect=MiniReconnectPolicy()
        if(genericRead){
            // A new generic attempt may be on a different physical truck.
            // Never restore another generic attempt as current data.
            genericScan=MiniScanState().apply { routes=pilotRoutes.toList();begin(null,true) }
            genericReport=""
            genericSnapshots=emptyList()
            genericBatches=emptyList()
            genericSessionId++
        }else if(mode!="link" && mode!="btBench" && mode!="obdCan"){
            snapshots = emptyList()
            liveBatches = emptyList()
            liveVehicle=selection
            liveVehicleAlias=vehicleAlias.trim()
            liveSessionId++
            if(selection!=null && (extra==null || extra==ExtraSnapshot.IDENTITY) && scan.running)scan.displaySession=liveSessionId
            if(selection!=null && mode=="j1939pilot" && !scan.running)
                scan.selectedView=MiniSelectedBlockView(liveSessionId)
            if(mode=="j1939pilot" && selection!=null)lastSelectedLiveSession=liveSessionId
        }
        lastMode = mode
        lastExtra=extra.takeIf{mode=="j1939pilot" && includeParameters && selection!=null && !genericRead}
        lastGenericRead=genericRead
        if(mode!="link" && mode!="btBench" && mode!="obdCan" && !genericRead){lastReadBranch = miniSelectedAttemptBranch(mode,readBranch);lastSelectedRead = selection}
        if(mode=="btBench")btBenchReport="" else if(!genericRead && obd==null)lastReport = ""
        journalMessage = ""
        sppOpened=heldId!=null
        busy = true
        status = (batch?.progressLabel()?.plus("\n") ?: "")+if(heldId!=null)"Читаем через подключённый адаптер…" else "Подключаемся к адаптеру…"
        benchState = benchState.begin()
        if(mode=="link"){
            MiniSppSessionOwner.connect(context,device)
            return
        }
        val readLabel = if(mp is Mp3Operation.Composition)mp.label+"\n" else if(mbCan!=null)mbCan.label+"\n" else if(volvo!=null)volvo.label+"\n" else if(obd!=null)(obdScreen.source?.label ?: obd.title)+" · OBD CAN\n" else if(CdpFieldRead.pairEvent in selectionEvents)"Volvo FH4 2019 · двигатель и EBS\n" else if(btBench==CdpBtBenchProfile.SCANIA_S_ENGINE_18 && "FIELD_CABLE_POWER_CONFIRMED" in selectionEvents)"Scania S 2018 · EMS DC16\n" else if(btBench!=null)btBench.title+"\n" else if(mode in setOf("knorrTebs","wabcoTebs"))trailerLabel(mode)+"\n" else if(mode=="j1939pilot") {
            (if(genericRead)MiniGenericJ1939.journalLabel else selection?.label ?: readChoice.label)+" · "+(extra?.name ?: seriesRead?.name ?: if(includeParameters) "BASE" else "DM1")+
                (if(includeStored) " + DM2" else "")+"\n"
        } else selection?.let { it.label+"\n" }.orEmpty()
        val token = benchState.epoch
        val recordScope=when{
            mode in setOf("knorrTebs","wabcoTebs")->MiniScope.trailer(mode=="wabcoTebs")
            selection!=null->MiniScope.truck(selection)
            mode=="obdCan"->obdScreen.source?.let{MiniScope.truck(it)}?:MiniScope("OBD","ISO 15765-4",null)
            mode=="j1939pilot" && genericRead->MiniScope("SAE","J1939",null)
            else->null
        }
        probe.record=recordScope?.let{scope->
            MiniJourneys.begin(context,scope,null,MiniTrace().apply{
                add(MiniTap.MANUAL)
                if(mode=="j1939pilot")pilotRoutes.forEach{add(MiniTap.J1939,route=it)}
                if(mode=="mp3snapshot")add(MiniTap.ACTROS)
                if(mode=="scaniaS6")add(MiniTap.SCANIA)
                if(mode=="volvo" || mode=="mbCan")add(MiniTap.FIELD)
                if(mode=="obdCan")add(MiniTap.OBD)
                if(scope.trailer)add(if(mode=="knorrTebs")MiniTap.KNORR else MiniTap.WABCO)
            })
        }
        probe.start(device, heldId=heldId, trailerRead=mode in setOf("knorrTebs","wabcoTebs"), wabco=mode=="wabcoTebs", scania=mode=="scaniaS6", scaniaTarget=scaniaTarget, btBench=btBench, volvo=volvo, mbCan=mbCan, obd=obd, extra=extra, groupOnly=onlySelected, mp3=mp, listen = mode == "passive", metadata = mode == "metadata", identityOnly = mode == "identity", j1939Bench = mode == "j1939bench", isolatedDm1=isolatedDm1, j1939Pilot = mode == "j1939pilot", connectionMethod=connectionMethod, pilotRoutes=pilotRoutes, includeStored=includeStored, includeParameters=includeParameters, seriesRead=seriesRead, selectionEvents=selectionEvents, vehicleSelection=readLabel.trim(),
            unsent={reason->
                if(mode in setOf("knorrTebs","wabcoTebs"))blockedTrailer(reason,mode)
                if(scan.running && selection!=null)logUnsent(selection,reason,
                    "Предыдущее подключение не завершилось. Чтение не началось.",(mp as? Mp3Operation.Faults)?.profile,
                    miniSelectedAttemptBranch(mode,readBranch))
            },
            onOpened = { if(busy && benchState.epoch==token) sppOpened=true },
            onNetworkRows={blocks,note->
                if(busy && benchState.epoch==token && mode=="j1939pilot"){
                    if(genericRead && genericScan.running){
                        genericScan.updateNetwork(blocks,note)
                        status=readLabel+note
                    }else if(!genericRead && (extra==null || extra==ExtraSnapshot.IDENTITY) && scan.running){
                        scan.updateNetwork(blocks,note)
                        status=readLabel+note
                    }else if(!genericRead && !scan.running && selection!=null){
                        scan.selectedView=scan.selectedView?.takeIf{it.session==liveSessionId}?.merge(blocks)
                    }
                }
            },
            onOemRow={row,note->
                if(busy && benchState.epoch==token && mp is Mp3Operation.Composition){
                    gmState.observe(row)
                    status=readLabel+note
                }else if(busy && benchState.epoch==token && scan.running){
                    if(mode=="scaniaS6"){
                        scan.updateScania(row,note)
                        status=readLabel+note
                    }else if(mode=="mp3snapshot" && lastSelectedRead==selection && mp is Mp3Operation.Faults && !mp.checkOnly){
                        if(scan.updateAddressed(mp.profile,row,note))status=readLabel+note
                    }
                }
            },
            onSnapshot = { row ->
                if (busy && benchState.epoch == token && mode == "j1939pilot" && includeParameters) {
                    if(genericRead)genericSnapshots=J1939LiveHistory.append(genericSnapshots,row)
                    else snapshots = J1939LiveHistory.append(snapshots,row)
                }
            },
            onLiveBatch = { batch ->
                if(busy && benchState.epoch==token && mode=="j1939pilot" && includeParameters){
                    if(genericRead)genericBatches=J1939LiveHistory.append(genericBatches,batch)
                    else liveBatches=J1939LiveHistory.append(liveBatches,batch)
                }
            },
            progress = { message ->
                if (busy && benchState.epoch == token) {
                    status = (batch?.progressLabel()?.plus("\n") ?: "")+readLabel + message
                    if(obd!=null)obdScreen.report=status
                    if(CdpFieldRead.pairEvent in selectionEvents)btBenchReport=status
                }
            }) { reply ->
            val next = benchState.complete(token, MiniAdapterKind.AUTOCOM, reply)
            if (next != benchState) {
                if(mp is Mp3Operation.Composition)gmState.finish(reply.message,reply.blocks)
                finishRecord(if(mp is Mp3Operation.Composition)gmState.rows else reply.blocks,reply)
                if(mbCan!=null)mbCanResults.finish(reply.message,reply.outcome==MiniBenchOutcome.SPP_CONNECTED,reply.blocks.singleOrNull())
                if(volvo!=null)volvoResults.finish(reply.message)
                ownerAction("FINISH_"+reply.outcome.name)
                if(!genericRead && !scan.running && mode=="j1939pilot" && selection!=null){
                    scan.selectedView=scan.selectedView?.takeIf{it.session==liveSessionId}
                        ?.finish(reply)
                }
                if(genericRead){
                    genericScan.accept(reply,null)
                    genericScan.running=false
                    genericReport=readLabel+reply.message
                }else if(scan.running){
                    val target=(mp as? Mp3Operation.Faults)?.profile
                    if(extra!=null && extra!=ExtraSnapshot.IDENTITY)scan.acceptParameters(reply,readLabel)
                    else {
                        scan.accept(reply,target)
                        if(mode=="j1939pilot" && !includeParameters && selection!=null && selection==truck)
                            networkHint=selection.networkSuggestion(pilotRoutes,selectionEvents,reply,includeStored)
                    }
                }
                benchState = next; status = reply.message; if(obd!=null)obdScreen.report=readLabel+reply.message else if(btBench!=null)btBenchReport=readLabel+reply.message else if(!genericRead)lastReport = readLabel + reply.message; sppOpened=MiniSppSessionOwner.held(device)!=null; busy = false; journalRevision++
                if(batch!=null){
                    val finished=batch.finish(reply,foreground && selected==device)
                    lastReport=finished.report
                    lastSelectedReport=lastReport
                    if(finished.next!=null && scan.running){
                        scan.currentId=finished.next.current.name
                        scan.notice="Читаем · "+finished.next.current.screenName
                    }
                    batchPrefix=""
                    finished.next?.let { nextBatch ->
                        runProbe("mp3snapshot",mp=Mp3Operation.Faults(nextBatch.current,nextBatch.precheck,verifyRefusalIdle=true),
                            selection=nextBatch.selection,selectionEvents=nextBatch.selection.journalEvents(nextBatch.current),batch=nextBatch)
                    }
                }else if(selection!=null)lastSelectedReport=lastReport
                if(!genericRead && scan.running && !busy)scan.running=false
                if(mode=="link" && reply.outcome==MiniBenchOutcome.SPP_CONNECTED && tab==MiniMobileTab.DIAGNOSTICS && step==MiniMobileStep.ADAPTER && genericAdapterDraft==null && trailerAdapterDraft==null){
                    diagnosticArea=MiniDiagnosticArea.GENERAL
                    step=MiniMobileStep.VEHICLE
                }
                reconnect=if(mode=="link" && reply.outcome==MiniBenchOutcome.FAILED)
                    reconnect.afterFailure(SystemClock.elapsedRealtime(),reply.journalIssue||reply.transportIssue) else MiniReconnectPolicy()
            }
        }
    }
    fun openGenericNetwork(fresh:Boolean=true){
        if(busy || scan.running || journalExporting || parameterRecording || journalClearConfirm || lastVehicleSaving)return
        discardGenericDraft()
        if(fresh){
            genericScan=MiniScanState()
            genericReport=""
            genericSnapshots=emptyList()
            genericBatches=emptyList()
            genericSessionId++
        }
        genericOpen=true
        scaniaExtraOptIn=false
        genericConfirm=true
        lastGenericRead=true
        branchCatalog=null
        selectedRead=null
        readChoice=TruckReadChoice.automatic
        confirmedRoutes=MiniGenericJ1939.freshRoutes()
        includeStoredPilot=false
        seriesChoice=null
        includeParameterPilot=false
        extraMode=null
        groupOnly=false
        j1939PilotConfirm=true
    }
    fun openSelectedNetwork(selection:MiniSelectedRead,choice:TruckReadChoice,profile:ExtraSnapshot?=null) {
        scaniaExtraOptIn=profile==ExtraSnapshot.SCANIA && selection.make=="Scania"
        if(!MiniGenericJ1939.permitsExtra(profile,selection,scaniaExtraOptIn))return
        if(!advanced && tab==MiniMobileTab.DIAGNOSTICS && step==MiniMobileStep.VEHICLE && guidedPage==MiniGuidedPage.REVIEW)
            guidedPage=MiniGuidedPage.RESULT
        genericConfirm=false
        selectedRead=selection
        readChoice=choice
        confirmedRoutes=MiniConnectionCatalog.plan(selection).sae?.automaticRoutes().orEmpty()
        includeStoredPilot=true
        seriesChoice=null
        includeParameterPilot=profile!=null
        extraMode=profile
        groupOnly=profile!=null && !profile.shortProfile
        j1939PilotConfirm=true
    }
    // Observe the service even after Activity recreation. Never infer a live
    // connection from a historic successful probe.
    LaunchedEffect(ownedLink){
        if(benchState.adapter!=MiniAdapterKind.AUTOCOM)return@LaunchedEffect
        if(lastMode!="link"){
            // A service notification/EOF changes the link only. Do not lose the read result.
            if(!busy || ownedLink.phase!=MiniSppPhase.CONNECTED)
                sppOpened=MiniSppSessionOwner.held(selected)!=null
            return@LaunchedEffect
        }
        val s=ownedLink
        when(s.phase){
            MiniSppPhase.CONNECTING -> {
                savedAdapter=MiniAdapterKind.AUTOCOM
                selected=s.device;busy=true;sppOpened=false;status=s.message
                reconnect=MiniReconnectPolicy(s.retryAttempt,s.retryDueMs)
                if(benchState.phase!=MiniBenchPhase.RUNNING)benchState=benchState.begin()
            }
            MiniSppPhase.CONNECTED -> {
                savedAdapter=MiniAdapterKind.AUTOCOM
                selected=s.device;busy=false;sppOpened=true;status=s.message;lastReport=s.message
                if(benchState.phase!=MiniBenchPhase.RUNNING)benchState=benchState.begin()
                benchState=benchState.complete(benchState.epoch,MiniAdapterKind.AUTOCOM,MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,s.message))
                journalRevision++;reconnect=MiniReconnectPolicy()
                if(tab==MiniMobileTab.DIAGNOSTICS&&step==MiniMobileStep.ADAPTER&&genericAdapterDraft==null&&trailerAdapterDraft==null){diagnosticArea=MiniDiagnosticArea.GENERAL;step=MiniMobileStep.VEHICLE}
            }
            MiniSppPhase.FAILED -> {
                selected=s.device;manualSelection=true;savedAddress=runCatching{s.device?.address}.getOrNull()
                busy=false;sppOpened=false;status=s.message;lastReport=s.message
                if(benchState.phase!=MiniBenchPhase.RUNNING)benchState=benchState.begin()
                benchState=benchState.complete(benchState.epoch,MiniAdapterKind.AUTOCOM,MiniBenchResult(MiniBenchOutcome.FAILED,s.message,s.journalIssue,s.transportIssue))
                journalRevision++
                reconnect=MiniReconnectPolicy()
            }
            MiniSppPhase.IDLE -> if(s.generation>0L){
                busy=false;sppOpened=false;reconnect=MiniReconnectPolicy()
                benchState=benchState.select(benchState.adapter);status=s.message;lastReport=s.message;journalRevision++
            }
        }
    }
    // Keep callbacks current after vehicle/mode recomposition; otherwise a
    // lifecycle observer may cancel a stale scan state rather than the live one.
    val cancelCurrentProbe by rememberUpdatedState<(String)->Unit>({reason->cancelProbe(reason)})
    val checkCurrentHealth by rememberUpdatedState<()->MiniBluetoothHealth>({currentHealth()})
    LaunchedEffect(adapterKind,foreground,busy,lastMode){
        if(!foreground && !MiniReadLifecycle.keepOnBackground(lastMode,busy))return@LaunchedEffect
        while(true){
            bluetoothHealth=checkCurrentHealth()
            if(busy && lastMode!="link" && bluetoothHealth !in listOf(MiniBluetoothHealth.READY,MiniBluetoothHealth.UNKNOWN)){
                probe.lifecycleEvent("BT_HEALTH_"+bluetoothHealth.name)
                cancelCurrentProbe("BLUETOOTH_UNAVAILABLE")
                return@LaunchedEffect
            }
            // Existing socket only; this loop never retries or sends diagnostic commands.
            delay(1000)
        }
    }
    LaunchedEffect(tab,step){
        if(tab!=MiniMobileTab.DIAGNOSTICS || step!=MiniMobileStep.ADAPTER)adapterFromSettings=false
        if(tab!=MiniMobileTab.HISTORY)historyPart=""
    }
    fun previousStep(){
        if(step==MiniMobileStep.VEHICLE && !advanced && guidedPage!=MiniGuidedPage.MODE){
            if(guidedPage==MiniGuidedPage.REVIEW && driver.leaveVolvo(truck)){
                guidedPage=MiniGuidedPage.MODE;guidedResume=false;guidedReadMessage=""
                return
            }
            guidedPage=when{
                guidedPage==MiniGuidedPage.DETAILS && readBranch==MiniReadBranch.AUTO->MiniGuidedPage.MODE
                guidedPage==MiniGuidedPage.BLOCKS && blocksFromReview->{blocksFromReview=false;MiniGuidedPage.REVIEW}
                guidedPage==MiniGuidedPage.RESULT && guidedResultFromMore->{guidedResultFromMore=false;MiniGuidedPage.MORE}
                else->miniGuidedPrevious(guidedPage,kind)?:MiniGuidedPage.MODE
            }
            guidedResume=guidedPage==MiniGuidedPage.CATALOG
        }
        else if(step==MiniMobileStep.SYSTEM && !advanced && scan.focus!=null)scan.focus=null
        else if(step==MiniMobileStep.DETAIL && diagnosticArea==MiniDiagnosticArea.PARAMETERS)step=MiniMobileStep.SYSTEM
        else MiniMobileFlow.previous(step)?.let{step=it}
    }
    BackHandler(enabled = !busy && !parameterRecording && tab!=MiniMobileTab.HOME) {
        if(tab==MiniMobileTab.DIAGNOSTICS&&step==MiniMobileStep.ADAPTER&&genericAdapterDraft!=null){
            discardGenericDraft();step=MiniMobileStep.VEHICLE
        }else if(tab==MiniMobileTab.DIAGNOSTICS&&step==MiniMobileStep.ADAPTER&&trailerAdapterDraft!=null){
            discardTrailerDraft();step=MiniMobileStep.VEHICLE
        }else if(tab==MiniMobileTab.DIAGNOSTICS&&step==MiniMobileStep.ADAPTER&&guidedReturnFromAdapter){
            cancelGuidedRead("Подключение отменено. Запросы не отправлены.")
            step=MiniMobileStep.VEHICLE;guidedReturnFromAdapter=false
        }else if(tab==MiniMobileTab.DIAGNOSTICS && step==MiniMobileStep.ADAPTER && adapterFromSettings){
            adapterFromSettings=false
            tab=MiniMobileTab.SETTINGS
        }else if(tab!=MiniMobileTab.DIAGNOSTICS || step==MiniMobileStep.ADAPTER)tab=MiniMobileTab.HOME
        else previousStep()
    }
    BackHandler(enabled = parameterRecording && !busy) { recordingBackNotice=true }
    BackHandler(enabled = busy) { cancelProbe() }
    if(recordingBackNotice && parameterRecording){
        AlertDialog(onDismissRequest={recordingBackNotice=false},
            title={Text("Идёт запись параметров")},
            text={Text("Вернитесь к записи и нажмите «Остановить и сохранить», прежде чем покидать экран.")},
            confirmButton={TextButton(onClick={recordingBackNotice=false}){Text("Вернуться к записи")}})
    }
    LaunchedEffect(parameterRecording){if(!parameterRecording)recordingBackNotice=false}
    val diagnosticView=androidx.compose.ui.platform.LocalView.current
    DisposableEffect(diagnosticView,busy){
        val previous=diagnosticView.keepScreenOn
        if(busy)diagnosticView.keepScreenOn=true
        onDispose { if(busy)diagnosticView.keepScreenOn=previous }
    }
    val clearPendingChoice by rememberUpdatedState<()->Unit>({yearStart=null})
    DisposableEffect(probe) {
        val lifecycle=(context as? ComponentActivity)?.lifecycle
        val observer=LifecycleEventObserver { _,event ->
            if(event==Lifecycle.Event.ON_START){
                foreground=true;bluetoothHealth=checkCurrentHealth()
                if(MiniReadLifecycle.keepOnBackground(lastMode,busy) && !probe.lifecycleEvent("J1939_APP_RESUMED"))
                    cancelCurrentProbe("FAILED")
            }
            if(event==Lifecycle.Event.ON_STOP){
                foreground=false
                clearPendingChoice()
                if(MiniReadLifecycle.keepOnBackground(lastMode,busy)){
                    // A call or temporary backgrounding is not a link failure.
                    // The already authorized, read-only exchange retains its own
                    // socket, wire limits and deadline. Never start a new session here.
                    if(!probe.lifecycleEvent("J1939_APP_BACKGROUND_CONTINUE"))cancelCurrentProbe("FAILED")
                }else if(lastMode!="link"&&busy){
                    cancelCurrentProbe("APP_BACKGROUND")
                    status=lastReport+"\nПроверка остановлена при сворачивании. Автоматического повтора нет."
                    lastReport=status
                }
            }
        }
        lifecycle?.addObserver(observer)
        onDispose { lifecycle?.removeObserver(observer);probe.stop("APP_DISPOSED","Экран уничтожен; автоматического повтора нет.") }
    }
    val exportSupport=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/zip")){uri->
        if(uri==null)journalExporting=false
        else {
            Thread{
                val ok=runCatching{
                    check(MiniFounderGrant.enabled()&&MiniFounderGrant.active(context))
                    context.contentResolver.openOutputStream(uri,"wt")?.use{support.export(it,journal,true)}?:error("NO_OUTPUT")
                }.isSuccess
                Handler(Looper.getMainLooper()).post{
                    journalExporting=false
                    journalMessage=if(ok)"Архив сохранён. Прикрепите ZIP к чату." else "Не удалось сохранить архив. Локальные записи не удалены."
                }
            }.start()
        }
    }
    fun saveJournal(){
        if(!founderActive || busy||journalExporting||parameterRecording)return
        ownerAction("EXPORT_SUPPORT")
        // Export completed sessions without dropping an idle Bluetooth link.
        journalExporting=true
        val stamp=java.text.SimpleDateFormat("yyyyMMdd-HHmmss",java.util.Locale.ROOT).format(java.util.Date())
        runCatching{exportSupport.launch("TrakSOS-Support-v${BuildConfig.VERSION_CODE}-$stamp.zip")}
            .onFailure{journalExporting=false;journalMessage="Не удалось открыть сохранение файла"}
    }
    val liveSpp=MiniLiveSppState.from(ownedLink.phase,selected!=null && selected==ownedLink.device,
        ownedLink.retryAttempt,ownedLink.retryDueMs!=null)
    val baseConnectionUi=MiniConnectionStatus.derive(adapterKind,bluetoothHealth,selected!=null,benchState,busy,sppOpened,
        if(benchState.result!=null)benchState.result?.message.orEmpty() else status,
        journalMessage.takeIf{it.contains("ошиб",ignoreCase=true)||it.startsWith("Не удалось")}
            ?: benchState.result?.message?.lineSequence()?.firstOrNull{it.startsWith("Ошибка завершения журнала")||it.startsWith("Ошибка записи журнала")}.orEmpty(),demo||parameterDemo, retainedLink=sppOpened && !busy && MiniSppSessionOwner.held(selected)!=null,
        transportBlocked=adapterKind==MiniAdapterKind.AUTOCOM && MiniSppTransportFence.process.closeUnconfirmed(),liveSpp=liveSpp,
        syncPending=MiniSppSessionOwner.awaitingSync(selected))
    val retryUi=when{
        liveSpp!=MiniLiveSppState.NONE -> baseConnectionUi
        reconnect.dueMs!=null -> baseConnectionUi.copy(hint=baseConnectionUi.hint+" · повтор "+(reconnect.attempt+1)+"/3",tone=if(bluetoothHealth==MiniBluetoothHealth.READY)MiniConnectionTone.WORKING else baseConnectionUi.tone)
        busy && lastMode=="link" && reconnect.attempt>0 -> baseConnectionUi.copy(hint="Повторная проверка SPP "+reconnect.attempt+"/3")
        else -> baseConnectionUi
    }
    val connectionUi=if(parameterDemo){
        val caption=when(parameterQuality){
            MiniSampleQuality.AVAILABLE -> "ДЕМО: данные поступают"
            MiniSampleQuality.LINK_LOST -> "ДЕМО: обрыв"
            MiniSampleQuality.RECONNECTING -> "ДЕМО: восстановление"
            MiniSampleQuality.DATA_STALE -> "ДЕМО: данные устарели"
            null -> "ДЕМО: ожидание данных"
        }
        retryUi.copy(ecu="ЭБУ: нет реальной связи · "+caption)
    }else retryUi
    CompositionLocalProvider(LocalMiniConnectionUi provides connectionUi.clientView()){
    if(adapterPicker)AlertDialog(onDismissRequest={adapterPicker=false},title={Text("Выберите адаптер")},
        text={Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
            MiniAdapterKind.entries.forEach{option->
                OutlinedButton(onClick={
                    adapterPicker=false
                    if(adapterKind!=option){
                        MiniSppSessionOwner.stop(context,"ADAPTER_CHANGED");probe.stop("ADAPTER_CHANGED");journalRevision++;reconnect=MiniReconnectPolicy();sppOpened=false;selected=null;devices=emptyList()
                        manualSelection=false;savedAddress=null;pickedAddress=null;manualPicker=false;status="Соединение не проверено"
                        ownBenchOpen=false;benchOpen=false;listenConfirm=false;metadataConfirm=false;identityConfirm=false;j1939BenchConfirm=false;j1939PilotConfirm=false
                        savedAdapter=option;benchState=benchState.select(option)
                    }
                },enabled=!busy,modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.fillMaxWidth().padding(vertical=6.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                        Text(if(option==MiniAdapterKind.AUTOCOM)"Autocom / Delphi" else "TrakSOS Mini",fontWeight=FontWeight.Bold)
                        Text(if(option==MiniAdapterKind.AUTOCOM)"Bluetooth Classic · проверка связи" else "Собственный адаптер · стендовая проверка",style=MaterialTheme.typography.bodySmall)
                        if(adapterKind==option)Text("Выбрано",color=MaterialTheme.colorScheme.primary,style=MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }},confirmButton={TextButton(onClick={adapterPicker=false}){Text("Закрыть")}})
    if(manualPicker)AlertDialog(onDismissRequest={manualPicker=false},title={Text("Выбрать адаптер")},
        text={Column(Modifier.heightIn(max=340.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Выбирайте только свой диагностический адаптер. Название не подтверждает совместимость.")
            if(devices.isEmpty())Text("Нет сопряжённых устройств.")
            devices.forEach{device->
                val name=runCatching{device.name}.getOrNull()
                val known=CdpAdapterDiscovery.hint(name)!=CdpFamilyHint.UNKNOWN
                OutlinedButton(onClick={
                    if(sppOpened)disconnectLink("ADAPTER_CHANGED")
                    manualSelection=true;selected=device;savedAddress=runCatching{device.address}.getOrNull();pickedAddress=savedAddress;reconnect=MiniReconnectPolicy()
                    guidedPendingRead?.let{ticket->
                        val bound=ticket.explicitAdapter(savedAddress)
                        if(bound!=null)guidedPendingRead=bound else cancelGuidedRead("Выберите адаптер повторно.")
                    }
                    benchState=benchState.select(MiniAdapterKind.AUTOCOM);status="Адаптер выбран";lastReport="";manualPicker=false
                },enabled=!busy&&allowed(),modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.fillMaxWidth()){
                        Text(name?.take(100)?.ifBlank{"Без имени"}?:"Без имени",fontWeight=FontWeight.Bold)
                        Text(if(known) "Диагностический адаптер (по названию)" else "Выбрать как Autocom · Mini проверит модель и прошивку",style=MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }},confirmButton={TextButton(onClick={manualPicker=false}){Text("Закрыть")}})
    if(connectionDetails)AlertDialog(
        onDismissRequest={connectionDetails=false},title={Text("Состояние соединения")},
        text={Column(Modifier.heightIn(max=400.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            MiniConnectionBanner(connectionUi.clientView())
            Text("Bluetooth и сеанс ЭБУ проверяются раздельно. Связь с адаптером сохраняется при переключении приложений. При обрыве служба выполняет до трёх повторов Bluetooth без команд ЭБУ. Активная диагностика автоматически не возобновляется. Отключите адаптер вручную, когда закончите.")
            Text("Результаты остаются на экране. Полный технический журнал доступен владельцу в настройках.")
            if(adapterKind==MiniAdapterKind.AUTOCOM && selected!=null){
                Text("Bluetooth-соединение не зависит от выбора автомобиля. Команды ЭБУ не отправляются.")
                if(sppOpened && !busy) OutlinedButton(onClick={disconnectLink()},
                    enabled=miniSettingsCanNavigate(busy,parameterRecording,journalExporting),
                    modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Отключить адаптер")}
                if(parameterRecording||journalExporting)Text("Завершите запись или сохранение файла перед изменением соединения.",style=MaterialTheme.typography.bodySmall)
                OutlinedButton(onClick={connectionDetails=false;runProbe("link")},enabled=miniSettingsCanNavigate(busy,parameterRecording,journalExporting) && !sppOpened && bluetoothHealth==MiniBluetoothHealth.READY,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Повторить связь здесь")}
                if(reconnect.dueMs!=null || (busy && reconnect.attempt>0)){
                    TextButton(onClick={if(busy)cancelProbe() else { reconnect=MiniReconnectPolicy(); MiniSppSessionOwner.stop(context,"CANCELLED") }}){Text("Отменить переподключение")}
                }
            }
        }},
        confirmButton={TextButton(onClick={connectionDetails=false;demo=false;tab=MiniMobileTab.DIAGNOSTICS;step=MiniMobileStep.ADAPTER},
            enabled=miniSettingsCanNavigate(busy,parameterRecording,journalExporting) && benchState.phase!=MiniBenchPhase.RUNNING){Text("К подключению")}},
        dismissButton={TextButton(onClick={connectionDetails=false}){Text("Закрыть")}})
    if(journalClearConfirm) AlertDialog(onDismissRequest={journalClearConfirm=false},title={MiniConnectionDialogTitle("Удалить журнал Autocom?")},text={Text("Все локальные записи будут удалены. Сначала сохраните файл, если он ещё нужен.")},confirmButton={TextButton(onClick={journalClearConfirm=false; journalExporting=true; reconnect=MiniReconnectPolicy()
        journalScope.launch {
            try {
                val ok=withContext(Dispatchers.IO){runCatching{journal.clear()}.getOrDefault(false)}
                journalRevision++
                journalMessage=if(ok) "Журнал очищен" else "Не удалось удалить все записи"
            } finally { journalExporting=false }
        }}){Text("Удалить")}},dismissButton={TextButton(onClick={journalClearConfirm=false}){Text("Отмена")}})
    if (kamazReferenceOpen) KamazModelReferenceDialog(family.orEmpty()) { kamazReferenceOpen=false }
    if(modelWorkshopOpen) MiniModelWorkshopDialog(kind,
        if(kind==VehicleKind.TRUCK)maker?.maker else trailerMaker?.maker,
        if(kind==VehicleKind.TRUCK)family else trailerModel,system){modelWorkshopOpen=false}
    if(modelCoverageOpen) MiniModelCoverageDialog(kind,
        if(kind==VehicleKind.TRUCK)maker?.maker else trailerMaker?.maker,
        if(kind==VehicleKind.TRUCK)family else trailerModel){modelCoverageOpen=false}
    if(registryCreditsOpen)MiniVehicleRegistryCredits{registryCreditsOpen=false}
    if(mercedesReadOpen) MercedesReadDialog(family.orEmpty(),onKwp={mercedesReadOpen=false;routeReviewOpen=true},onCan={mercedesReadOpen=false;offlineOpen=true},onClose={mercedesReadOpen=false})
    if (kamazReadOpen) KamazEngineReadDialog(onRawCapture = { kamazReadOpen = false; offlineOpen = true }, onClose = { kamazReadOpen = false })
    if (liveInfo) AlertDialog(
        onDismissRequest = { liveInfo = false },
        title = { MiniConnectionDialogTitle("Чтение ошибок автомобиля") },
        text = { Text("На экране выбора грузовика доступен пробный опрос J1939 по подтверждённым маршрутам. Для остальных протоколов доступен разбор записи. Связь с адаптером ещё не означает, что ЭБУ ответил.") },
        confirmButton = { TextButton(onClick = { liveInfo = false; if (kind == VehicleKind.TRUCK) offlineOpen = true else routeReviewOpen = true }) { Text("Разобрать запись") } },
        dismissButton = { TextButton(onClick = { liveInfo = false }) { Text("Закрыть") } }
    )
    if (identityConfirm) AlertDialog(
        onDismissRequest = { identityConfirm = false },
        title = { MiniConnectionDialogTitle("Проверить мой Autocom") },
        text = { Text("Mini проверит модель и прошивку CDP+/DS150E. Проверка не определяет подлинность устройства. Соединение ожидания будет закрыто. Автомобиль должен стоять, двигатель выключен; используйте штатный кабель и питание, завершите все диагностические сеансы и закройте другие программы. Запрашиваются только модель и прошивка адаптера; CAN-сеанс не открывается. Если не уверены в модели или состоянии сеанса, отмените проверку. Ответы сохраняются локально в журнале. Это не чтение ЭБУ.") },
        confirmButton = { TextButton(onClick = { identityConfirm = false; runProbe("identity") }) { Text("Подтверждаю, определить") } },
        dismissButton = { TextButton(onClick = { identityConfirm = false }) { Text("Отмена") } }
    )
    if (oemEvidenceOpen) MiniOemEvidenceDialog { oemEvidenceOpen = false }
    if (kwpVehicleSearchOpen) KwpVehicleSearchDialog { kwpVehicleSearchOpen=false }
    if (phoneCatalogOpen) PhoneDtcCatalog { phoneCatalogOpen=false }
    // A user click is consumed synchronously, never replayed on resume,
    // a permission grant, an adapter change or a Compose recomposition.
    fun startMachine(vehicle:MiniSelectedRead,target:AddressedFaultProfile?=null,checkOnly:Boolean=false,hd:MiniHdRequest?=null,
                     ninePin:MiniNinePinRead?=null,vehicleVerified:Boolean=false,cableVerified:Boolean=false,repeatRow:MiniScanBlock?=null){
        if(busy || journalExporting || parameterRecording || journalClearConfirm || advanced)return
        if(!manualAllowed())return
        val plan=if(repeatRow!=null){
            if(vehicle!=truck || vehicle.system!=null || (readBranch!=MiniReadBranch.NETWORK && vehicle.addressedProfiles().isNotEmpty()) ||
                target!=null || checkOnly || hd!=null || ninePin!=null || scan.running || repeatRow.id!=scan.focus)return
            MiniAutoRead.Network(setOf(repeatRow.repeatLine(scan.routes) ?: return))
        }else if(ninePin!=null){
            if(target!=null || checkOnly || hd!=null || vehicle!=truck)return
            ninePin.consume(truck,foreground,vehicleVerified,cableVerified,scan.routes.isNotEmpty())
                ?: return logUnsent(vehicle,ninePin.refusal,"Подключение не подтверждено. Запросы не отправлены.")
        }else if(hd==null)readBranch.resolve(vehicle,target,scan.routes,scan.preferred,checkOnly)
        else {
            val current=truck
            if(current==null || target!=null || checkOnly || hd.vehicle!=vehicle || !hd.validFor(current,scan.routes)){
                logUnsent(vehicle,"HD_SELECTION_CHANGED","Выбор машины или подключения изменился. Повторите выбор.")
                return
            }
            MiniAutoRead.Network(setOf(hd.route))
        }
        val origin=hd?.let {
            scan.parameterOrigin(it.vehicle.system,it.route)
                ?: return logUnsent(vehicle,"HD_SOURCE_CHANGED","Выберите ответивший блок заново.")
        }
        val interest=if(hd==null && target==null)vehicle.networkInterest(networkPriority) else null
        fun skip(reason:String,note:String)=logUnsent(vehicle,reason,note,target)
        if(!foreground)return skip("NOT_FOREGROUND","Чтение прервано.")
        val refusal=plan.preflight {
            adapterKind==MiniAdapterKind.AUTOCOM && allowed() && currentHealth()==MiniBluetoothHealth.READY &&
                selectedAdapterReady() &&
                ownedLink.phase!=MiniSppPhase.CONNECTING
        }
        if(!readBranch.permits(plan))return skip("READ_MODE_MISMATCH","Выбранный способ чтения не поддерживается этим подключением. Запросы не отправлены.")
        if(refusal!=null){
            val note=when {
                refusal=="ADAPTER_NOT_READY" -> "Подключите Autocom и повторите чтение."
                refusal=="NO_EXACT_BLOCK" || refusal=="BLOCK_REQUIRED" ->
                    "Для выбранного блока нет точного профиля. Запрос не отправлен."
                vehicle.make=="Mercedes-Benz" && vehicle.model in listOf("Actros","Actros 3") && vehicle.year in AddressedVehicle.mp3Years ->
                    "Уточните модель. Если у вас Actros MP3, выберите его в списке машин."
                MiniFirstRead.hasVariant(vehicle) ->
                    "Если установлен штатный OBD J1939 с прямым кабелем, выберите этот вариант модели. Запросы не отправлены."
                refusal=="NO_EXACT_BINDING" ->
                    "Марка есть в каталоге, но для выбранной машины подключение не определено. Запросы не отправлены."
                else -> "Для этой машины подключение пока не подтверждено. Запросы не отправлены."
            }
            return skip(refusal,note)
        }
        // A one-shot RFCOMM socket would always be torn down at the end of
        // the read. Keep the vehicle data visible while the service connects.
        if(plan is MiniAutoRead.Network && MiniSppSessionOwner.held(selected)==null){
            if(ownedLink.phase==MiniSppPhase.CONNECTED)
                return skip("ADAPTER_NOT_READY","Выбран другой Autocom. Проверьте подключение.")
            scan.notice="Подключаем Bluetooth. После подключения нажмите чтение ещё раз."
            runProbe("link")
            return
        }
        if(plan !is MiniAutoRead.Network && (sppOpened || ownedLink.phase==MiniSppPhase.CONNECTED) && !disconnectLink("REPLACED"))
            return skip("LINK_CLOSE_FAILED","Не удалось завершить предыдущее подключение.")
        // A refused preflight never clears historical results or the open card.
        if(target==null && hd==null && repeatRow==null){system=TruckSystem.UNKNOWN;scan.focus=null}
        scan.parameterReport=""
        when(plan){
            is MiniAutoRead.Link -> {
                val link=plan.profile
                scan.begin(link,false)
                runProbe("mp3snapshot",mp=Mp3Operation.Faults(link,true,true),selection=vehicle,
                    selectionEvents=vehicle.journalEvents(link,true))
            }
            is MiniAutoRead.Direct -> {
                val batch=if(plan.profiles.size>1)MiniAddressedBatch.start(vehicle,true) else null
                if(batch==null && plan.profiles.size>1)return skip("BATCH_UNAVAILABLE","Не удалось начать опрос.")
                val profile=batch?.current ?: plan.profiles.single()
                scan.begin(profile,target==null)
                if(target==null)scan.blockPlan=plan.profiles.map{it.name to it.screenName}
                runProbe("mp3snapshot",mp=Mp3Operation.Faults(profile,precheck=true,verifyRefusalIdle=batch!=null),
                    selection=vehicle,selectionEvents=vehicle.journalEvents(profile),batch=batch)
            }
            is MiniAutoRead.Network -> {
                if(repeatRow!=null){
                    if(!scan.beginLine(repeatRow,plan.routes.single()))return
                }else if(hd==null)scan.begin(null,true) else scan.beginParameters()
                val profile=hd?.group
                runProbe("j1939pilot",pilotRoutes=plan.routes,includeStored=hd!=null || !activeOnly,selection=vehicle,
                    extra=profile,onlySelected=profile!=null && !profile.shortProfile,includeParameters=profile!=null,
                    selectionEvents=hd?.events()?.plus(listOfNotNull(origin)) ?: (vehicle.networkEvents(interest)+
                        listOfNotNull(MiniIncompleteProfiles.exact(vehicle)?.event,if(MiniFirstRead.matches(vehicle))"DIRECT_OBD_J1939" else null)+listOf("AUTO_READ_V1","AUTO_ROUTES_"+plan.routes.size)+ninePin?.events().orEmpty()+
                        listOfNotNull(repeatRow?.let{"REPEAT_LINE_"+plan.routes.single().name+"_SA_"+it.id.substringAfter('/')})))
            }
            is MiniAutoRead.Blocked -> return
        }
    }
    fun startBlock(vehicle:MiniSelectedRead,choice:MiniBlockChoice){
        system=choice.system
        val scoped=vehicle.forSystem(choice.system)
        val target=choice.exactFor(vehicle)
        scan.focus=target?.name
        if(target==null){
            logUnsent(scoped,"NO_EXACT_BLOCK",choice.system.title+" · адресное чтение недоступно. Запрос не отправлен.")
            return
        }
        ownerAction("SELECT_BLOCK_"+target.name)
        startMachine(scoped,target,checkOnly=!target.canReadList)
    }
    faultVehicle?.let { vehicle ->
        val selection=faultSelection ?: MiniSelectedRead.exact(vehicle).withActrosScan()
        val profiles=MiniConnectionCatalog.plan(selection).blocks
        val readable=profiles.filter{it.canReadList}
        val linkOnly=faultChoice?.canReadList==false
        val needIdentity=if(faultBatch)readable.any{it.fieldRequest!=null} else faultChoice?.fieldRequest!=null
        val canBatch=faultBatch && readable.size>1 && faultConfirmed && !busy && !sppOpened && !parameterRecording && !journalExporting
        val canStart=!faultBatch && faultChoice?.let{it in profiles}==true && faultChoice?.vehicle==vehicle && faultConfirmed && !busy && !sppOpened && !parameterRecording && !journalExporting
        fun startAddressed(checkOnly:Boolean){
            val profile=faultChoice?.takeIf{it.vehicle==vehicle} ?: return
            if(!canStart || (!checkOnly && !profile.canReadList))return
            faultVehicle=null
            faultConfirmed=false
            if(faultSelection==null)step=MiniMobileStep.ADAPTER
            runProbe("mp3snapshot",mp=Mp3Operation.Faults(profile,checkOnly || needIdentity || faultPrecheck,checkOnly),
                selection=selection,selectionEvents=selection.journalEvents(profile,checkOnly))
        }
        fun startBatch(){
            if(!canBatch)return
            val batch=MiniAddressedBatch.start(selection,needIdentity || faultPrecheck) ?: return
            faultVehicle=null;faultConfirmed=false;faultBatch=false
            if(faultSelection==null)step=MiniMobileStep.ADAPTER
            runProbe("mp3snapshot",mp=Mp3Operation.Faults(batch.current,batch.precheck,verifyRefusalIdle=true),selection=selection,
                selectionEvents=selection.journalEvents(batch.current),batch=batch)
        }
        AlertDialog(onDismissRequest={faultVehicle=null;faultBatch=false},
        title={Text("$vehicle · ошибки")},
        text={Column(Modifier.heightIn(max=400.dp).verticalScroll(rememberScrollState())){
            Text("Один блок через CDP+ 3201. Экспериментальный режим по записям USB. Связь по Bluetooth с автомобилем ещё не проверена. Без стирания и перебора контактов.")
            if(readable.size>1){
                Row(verticalAlignment=Alignment.CenterVertically){
                    Checkbox(checked=faultBatch,onCheckedChange={faultBatch=it;faultConfirmed=false;if(it)faultChoice=null})
                    Text("Прочитать все доступные блоки ("+readable.size+")")
                }
                if(faultBatch)Text("Каждый блок — отдельное соединение и журнал. При явном отказе и подтверждённом закрытии со свободным адаптером пакет перейдёт к следующему блоку. При тайм-ауте, обрыве или неподтверждённом завершении остановится.")
            }
            for(profile in profiles) TextButton(onClick={faultBatch=false;faultChoice=profile;faultConfirmed=false}){
                Text((if(faultChoice==profile)"✓ " else "")+profile.label)
            }
            if(linkOnly){
                Text("Для чтения ошибок этого блока требуется отдельный сеанс. Доступна проверка связи.")
            }else{
                Row(verticalAlignment=Alignment.CenterVertically){
                    Checkbox(checked=needIdentity || faultPrecheck,enabled=!needIdentity,onCheckedChange={faultPrecheck=it;faultConfirmed=false})
                    Text("Проверить связь перед чтением списка")
                }
                Text(if(needIdentity || faultPrecheck)"Сначала проверка ответа блока, для MR дважды. После закрытия и двух проверок статуса — чтение списка. При отказе опрос остановится."
                    else "Кнопка «Прочитать список» запускает прямое чтение.")
            }
            Text("«Только связь» проверяет ответ выбранного блока и закрывает сеанс без чтения ошибок.")
            Row(verticalAlignment=Alignment.CenterVertically){
                Checkbox(checked=faultConfirmed,enabled=faultChoice!=null || (faultBatch && readable.size>1),onCheckedChange={faultConfirmed=it})
                Text("Подтверждаю модель, год, блок и штатное подключение. Автомобиль неподвижен, стояночный тормоз включён, двигатель выключен, зажигание по инструкции, другие сканеры отключены.")
            }
        }},
        confirmButton={
            Column {
                if(faultBatch)Button(enabled=canBatch,onClick={startBatch()},modifier=Modifier.fillMaxWidth()){Text("Прочитать все доступные блоки")}
                else {
                    OutlinedButton(enabled=canStart,onClick={startAddressed(true)},modifier=Modifier.fillMaxWidth()){Text("Только связь")}
                    if(!linkOnly)Button(enabled=canStart,onClick={startAddressed(false)},modifier=Modifier.fillMaxWidth()){Text("Прочитать список")}
                }
            }
        },
        dismissButton={TextButton(onClick={faultVehicle=null;faultBatch=false}){Text("Отмена")}}) }
    if(mpPicker) AlertDialog(onDismissRequest={mpPicker=false},
        title={Text("Actros MP3 · "+(readYear ?: "год не выбран"))},
        text={Column(Modifier.heightIn(max=360.dp).verticalScroll(rememberScrollState())){
            Row(verticalAlignment=Alignment.CenterVertically){
                Checkbox(checked=mpCheckOnly,onCheckedChange={mpCheckOnly=it})
                Text("Только проверка связи с выбранным блоком")
            }
            if(mpCheckOnly)Text("Один запрос идентификации 21 03. Без параметров и чтения ошибок.")
            Text("CDP+ 3201. Профиль из USB-записи, по Bluetooth не проверен. Только на стоящем автомобиле с подтверждённым подключением и включённым зажиганием. Без стирания ошибок.")
            for(m in Mp3Snapshot.values()) TextButton(onClick={mpChoice=m}){Text((if(mpChoice==m) "✓ " else "")+m.label)}
        }},
        confirmButton={TextButton(enabled=mpChoice!=null&&!busy&&!sppOpened&&!parameterRecording&&!journalExporting,onClick={
            mpChoice?.let{ mpPicker=false;runProbe("mp3snapshot",mp=Mp3Operation.Snapshot(it,mpCheckOnly)) }
        }){Text(if(mpCheckOnly)"Проверить связь" else "Подтверждаю · прочитать")}},
        dismissButton={TextButton(onClick={mpPicker=false}){Text("Отмена")}})
    if (j1939PilotConfirm) MiniFullscreenDialog(if(genericConfirm)MiniGenericJ1939.title else "Чтение J1939",{
        j1939PilotConfirm=false;genericConfirm=false;groupOnly=false;extraMode=null
        if(!advanced && guidedPage==MiniGuidedPage.RESULT)guidedPage=MiniGuidedPage.REVIEW
    },showConnection=true) {
        var chooseGroup by remember { mutableStateOf(false) }
        val searchOffered = CdpJ1939Eobd.eligible(confirmedRoutes)
        // Do not carry approval across a different truck, adapter or line selection.
        var chosenConnection by remember(selectedRead,genericConfirm,confirmedRoutes,selected) {
            mutableStateOf(CdpJ1939Connection.DIRECT)
        }
        val linkReady = ownedLink.phase==MiniSppPhase.CONNECTED && MiniSppSessionOwner.held(selected)!=null
        val selectedOffer=if(genericConfirm)null else selectedRead?.let{MiniConnectionCatalog.plan(it).sae}
        val sharedPin=genericConfirm && MiniGenericJ1939.sharedPin(confirmedRoutes)
        var switchingVerified by remember(confirmedRoutes,genericConfirm){mutableStateOf(false)}
        val cableReady=!sharedPin || switchingVerified
        val automaticLine=selectedOffer?.routes?.singleOrNull()
        var selectedVerified by remember(selectedRead,genericConfirm){mutableStateOf(false)}
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text(if(genericConfirm)MiniGenericJ1939.journalLabel else selectedRead?.label ?: readChoice.label,fontWeight=FontWeight.Bold)
                if(genericConfirm)Text(CdpBtBenchProfile.genericNote,style=MaterialTheme.typography.bodySmall)
                if(genericConfirm)Text("Марка, модель и год не определяются. Только поиск ответивших SAE J1939 блоков на выбранных линиях. Ни один маршрут заранее не отмечен.")
                Text("1 · Маршрут CAN",style=MaterialTheme.typography.titleMedium,color=MaterialTheme.colorScheme.primary)
                if(sppOpened) Text("После подтверждения Mini использует уже открытое соединение с выбранным адаптером.")
                Text("Выберите маршруты, контакты и скорости которых подтверждены документацией грузовика и штатного кабеля. На Actros MP2/MP3 разъём может использовать K-Line; наличие 16 контактов не подтверждает CAN. Неподвижный автомобиль, стояночный тормоз включён, двигатель выключен, зажигание по инструкции, другие сканеры отключены.")
                if(selectedRead?.system!=null) Text("Запрос касается всей сети J1939. Выбранная система записывается в журнал как контекст, а не как адрес ЭБУ.")
                if(readChoice!==TruckReadChoice.automatic) {
                    cdpNetworkNote(maker?.maker,family,readYear)?.let { Text(it) }
                }
                if(automaticLine==null)Text("Порядок опроса задаётся порядком отметок. В SAE для конкретной машины разрешена одна подтверждённая скорость на пару. В общем чтении после полного ответа DM1 вторая скорость на той же паре будет пропущена. При неполном, но корректно оформленном ответе DM1 и подтверждённом закрытии Mini продолжит только на другой выбранной паре. При сбое связи или неподтверждённом закрытии поиск остановится.")
                if(!genericConfirm){
                    if(selectedOffer==null)Text("Для выбранной комплектации нет обоснованного маршрута SAE. Используйте отдельное общее чтение без марки только при наличии проверенной схемы.")
                    else {
                        Text(selectedOffer.note)
                        WorkshopCheck("Подтверждаю схему именно этой машины, назначение сети, скорость и кабель",selectedVerified){selectedVerified=it}
                    }
                }
                if(automaticLine!=null && confirmedRoutes==listOf(automaticLine))
                    Text("Маршрут выбран по комплектации · "+automaticLine.label)
                else for(route in (if(genericConfirm)CdpJ1939Route.entries else selectedOffer?.routes.orEmpty())) {
                    val label=(if(route in confirmedRoutes) "№"+(confirmedRoutes.indexOf(route)+1)+" · " else "") + route.label + if (route.routeCode == "BC") " · новый, только подтверждённый кабель" else ""
                    WorkshopCheck(label,route in confirmedRoutes){checked->
                        confirmedRoutes=if(genericConfirm) { if(checked)confirmedRoutes+route else confirmedRoutes-route }
                            else selectedOffer?.toggle(confirmedRoutes,route,checked).orEmpty()
                        selectedVerified=false
                    }
                }
                HorizontalDivider()
                if(sharedPin){
                    Text("У 3/11 и 11/12 общий контакт 11. Обычный пассивный переходник не разделяет эти сети. Если нужна смена кабеля, выполните отдельные сеансы. 12/13 не равно 11/12.",color=MaterialTheme.colorScheme.error)
                    WorkshopCheck("Проверены питание, массы и схема изолированного переключения сетей для каждого шага без смены кабеля",switchingVerified){switchingVerified=it}
                }
                Text("2 · Способ подключения",style=MaterialTheme.typography.titleMedium,color=MaterialTheme.colorScheme.primary)
                if(searchOffered){
                    MiniJ1939MethodPicker(chosenConnection){ method ->
                        selectedVerified=false
                        chosenConnection=method
                        if(method.usesSearch){
                            includeStoredPilot=false
                            includeParameterPilot=false
                            seriesChoice=null
                            extraMode=null
                            groupOnly=false
                            chooseGroup=false
                        }
                    }
                }else Text("Прямое подключение. Для способа 2 или автоматического перехода выберите только 6/14 · 250 кбит/с.")
                if(!linkReady) Text(when {
                    busy -> "Подключаем Bluetooth…"
                    ownedLink.phase==MiniSppPhase.FAILED -> ownedLink.message
                    else -> "Сначала подключите Autocom. Поиск начнётся после отдельного нажатия."
                })
                Text("3 · Что прочитать",style=MaterialTheme.typography.titleMedium,color=MaterialTheme.colorScheme.primary)
                Text("Активные ошибки DM1 входят в каждый сеанс. Отсутствие ответа или сообщение только о состоянии ламп не означает ноль ошибок.")
                if(!chosenConnection.usesSearch) {
                WorkshopCheck("Ранее активные ошибки DM2",includeStoredPilot){includeStoredPilot=it}
                WorkshopCheck("Опознать ответившие блоки · одна сеть",extraMode==ExtraSnapshot.IDENTITY){enabled->
                    includeParameterPilot=enabled
                    extraMode=if(enabled) ExtraSnapshot.IDENTITY else null
                    seriesChoice=null
                    groupOnly=false
                }
                WorkshopCheck("Параметры J1939",includeParameterPilot){
                    includeParameterPilot=it;seriesChoice=null;extraMode=null;groupOnly=false
                }
                if(includeParameterPilot){
                    Text("Для выбранной группы нужен один подтверждённый маршрут. Совместимость с конкретной машиной требует проверки.")
                    OutlinedButton(onClick={chooseGroup=true},modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){
                        Text(extraMode?.title ?: "Выбрать группу параметров")
                    }
                    if(chooseGroup)MiniSelectionDialog("Группы J1939",MiniGenericJ1939.extraOptions(selectedRead,scaniaExtraOptIn && !genericConfirm).sortedByDescending{it.sweep},extraMode,
                        {it.title},onSelect={profile->
                            extraMode=profile;groupOnly=profile.catalogFields;seriesChoice=null;chooseGroup=false
                        },onClose={chooseGroup=false})
                    if(extraMode!=null) TextButton(onClick={extraMode=null;groupOnly=false}){
                        Text("Вернуться к базовым параметрам")
                    }
                    if(extraMode==ExtraSnapshot.EXTENDED) {
                        Text("Расширенный проход · 66 групп на одном подтверждённом маршруте. Сначала 27 базовых, затем 39 дополнительных. До 13 минут. Можно отменить.")
                        Text("Только после DM1. При отказе, обрыве или нехватке места опрос остановится. Ответы разделены по адресам. Запросы EMS S8 и идентификация не включены.")
                    }
                    if(extraMode==ExtraSnapshot.FULL) {
                        Text("Один подтверждённый маршрут. После DM1 и выбранного чтения DM2 — 27 стандартных групп по одному разу, до 105 параметров. До 6 минут. При отказе или обрыве опрос остановится.")
                        Text("Двигатель, питание, КПП, тормоза, движение, топливо, впуск, SCR и NOx. Для параметров используются только адреса из DM1. Фирменные запросы EMS S8 сюда не входят.")
                    }
                    extraMode?.let { profile ->
                        Text("PGN · "+profile.keys.joinToString(),style=MaterialTheme.typography.bodySmall)
                        if(extraMode==profile && !profile.shortProfile) {
                            Row(verticalAlignment=Alignment.CenterVertically) {
                                Checkbox(checked=groupOnly,onCheckedChange={groupOnly=it})
                                Text("Только выбранная группа · без трёх базовых запросов двигателя")
                            }
                            if(groupOnly) Text("После чтения ошибок Mini запросит группы PGN " +
                                profile.keys.joinToString() + ". Запросы общие для линии. Показания разделены по адресам из DM1.")
                        }
                    }
                    if(extraMode==ExtraSnapshot.SCANIA) Text("Только при подтверждённом интерфейсе Scania EMS S8. При наличии SA 00 в DM1 запрашиваются только FF86, FF87 и FF81 без общего опроса параметров. Поддержка конкретным тягачом и адаптером не проверена.")
                    if(extraMode==ExtraSnapshot.ENGINE) Text("5 групп · 17 полей. Только SA 00 после DM1. Для совместимого J1939. У Actros MP3 с K-Line выберите отдельный снимок.")
                    if(extraMode==ExtraSnapshot.COMMON) Text("Один маршрут · 4 группы после DM1. Обороты, температуры, масло и питание по адресам ответивших блоков. Вход после замка не подтверждает зажигание.")
                    if(extraMode==ExtraSnapshot.POWER) Text("Один запрос VEP1 после чтения ошибок. Показания только от адресов из DM1. Положение ключа неизвестно. Для Actros MP3 с K-Line выберите отдельный снимок.")
                    if(extraMode==ExtraSnapshot.STANDARD) Text("АКБ и ЭБУ в В, моточасы, температура воздуха и давление. Только J1939. Для MP3 с K-Line выберите отдельный снимок Actros.")
                    MiniIdentityReadEntry.forProfile(extraMode)?.let { entry ->
                        Text(entry.purpose)
                        Text(MiniIdentityReadEntry.scopeNote,style=MaterialTheme.typography.bodySmall)
                    }
                    if(extraMode==ExtraSnapshot.OBD_FAULTS)Text("После DM1 запросим пять списков ошибок OBD и стоп-кадр DM4. Стоп-кадр показывает условия при регистрации ошибки. Активность определяем по DM1. Неполный ответ не означает отсутствие ошибок.")
                    if(extraMode?.pairedSeries==true)Text("До 5 циклов: расход топлива и впуск последовательно, всего до 10 запросов, пауза между циклами 1 с. Только одинаковые устойчивые адреса из DM1. При отказе, изменении источников, обрыве или нехватке журнала цикл остановится. Не одновременно.")
                    Text("Разовый снимок выбранного профиля или серия до 5 чтений одной группы с паузой 1 с. Для серии выберите один подтверждённый маршрут.")
                    Row(verticalAlignment=Alignment.CenterVertically) {
                        RadioButton(selected=seriesChoice==null,onClick={seriesChoice=null})
                        Text(if(extraMode?.pairedSeries==true) "Только выбранный профиль · до 5 циклов"
                            else if(groupOnly || extraMode?.shortProfile==true) "Только выбранный профиль · один снимок" else "Основные группы один раз")
                    }
                    for (group in CdpJ1939ParameterRead.entries) {
                        Row(verticalAlignment=Alignment.CenterVertically) {
                            RadioButton(selected=seriesChoice==group,onClick={seriesChoice=group;groupOnly=false;extraMode=null},enabled=confirmedRoutes.size==1)
                            Text(group.title)
                        }
                    }
                }
                }
                if(!chosenConnection.usesSearch)Text("Приложение само последовательно переключит выбранные маршруты, прочитает DM1, завершит каждый сеанс и сохранит журнал. Это активные запросы, не пассивное прослушивание. При точном отказе *! и подтверждённом закрытии сеанса будет проверен следующий выбранный маршрут. При непонятном ответе, тайм-ауте или неподтверждённом закрытии поиск остановится. Нет записи и очистки ошибок. Если маршруты неизвестны, отмените.")
                HorizontalDivider()
                Text("4 · Проверка перед запуском",style=MaterialTheme.typography.titleMedium,color=MaterialTheme.colorScheme.primary)
                Text(when{
                    confirmedRoutes.isEmpty()->"Выберите подтверждённый маршрут CAN."
                    (seriesChoice!=null || extraMode!=null) && confirmedRoutes.size!=1->"Для выбранного профиля оставьте один маршрут."
                    chosenConnection==CdpJ1939Connection.EOBD -> "Поиск 6/14 · 250 и 500 кбит/с"
                    chosenConnection==CdpJ1939Connection.AUTO -> "6/14 · 250 кбит/с, при необходимости поиск 250 и 500 кбит/с"
                    else->confirmedRoutes.joinToString(" → "){it.label}
                })
                Text(listOfNotNull("DM1",if(includeStoredPilot)"DM2" else null,
                    if(includeParameterPilot) extraMode?.title ?: seriesChoice?.title ?: "Базовые параметры" else null).joinToString(" · "))
                val genericRoutesAllowed=cableReady && MiniGenericJ1939.permitsExtra(extraMode,selectedRead,false) &&
                    MiniGenericJ1939.canStart(confirmedRoutes,seriesChoice!=null || extraMode!=null,selectedRead)
                val genericAction=miniGenericStartAction(genericRoutesAllowed,genericAdapterReady(),genericDraftContext())
                Button(modifier=Modifier.fillMaxWidth().heightIn(min=54.dp),enabled=!busy && (if(genericConfirm)genericAction!=MiniGenericStartAction.BLOCKED else
                    MiniGenericJ1939.permitsExtra(extraMode,selectedRead,scaniaExtraOptIn) &&
                    selectedOffer?.allows(confirmedRoutes,selectedVerified,seriesChoice!=null || extraMode!=null)==true),onClick = {
            if(genericConfirm){
                val action=miniGenericStartAction(
                    cableReady && MiniGenericJ1939.permitsExtra(extraMode,selectedRead,false) &&
                        MiniGenericJ1939.canStart(confirmedRoutes,seriesChoice!=null || extraMode!=null,selectedRead),
                    genericAdapterReady(),genericDraftContext())
                if(action==MiniGenericStartAction.BLOCKED)return@Button
                if(action==MiniGenericStartAction.CONNECT){
                    genericAdapterDraft=MiniGenericAdapterDraft(confirmedRoutes.toList(),includeStoredPilot,includeParameterPilot,seriesChoice,extraMode,groupOnly)
                    j1939PilotConfirm=false;genericOpen=false;genericConfirm=false
                    guidedReturnFromAdapter=true;step=MiniMobileStep.ADAPTER
                    if(adapterKind==MiniAdapterKind.AUTOCOM && allowed())refresh()
                    return@Button
                }
            }
            if(!linkReady || MiniSppSessionOwner.held(selected)==null){
                if(!busy && genericAdapterReady())runProbe("link") else status="Выберите сопряжённый Autocom."
                return@Button
            }
            if(!MiniGenericJ1939.permitsExtra(extraMode,selectedRead,scaniaExtraOptIn && !genericConfirm))return@Button
            val single=seriesChoice!=null || extraMode!=null
            val selectedEvents=if(genericConfirm)emptyList() else {
                if(selectedOffer?.allows(confirmedRoutes,selectedVerified,single)!=true)return@Button
                selectedOffer.events(confirmedRoutes,selectedVerified,single)
            }
            val routes=confirmedRoutes.toSet()
            val generic=genericConfirm
            j1939PilotConfirm=false
            genericConfirm=false
            val released=!sppOpened || MiniSppSessionOwner.held(selected)!=null
            if(!released && generic){
                val notice=status+"\nОпрос ЭБУ не начинался."
                genericScan.notice=notice
                genericScan.retainAsPrevious(notice)
                genericReport=MiniGenericJ1939.journalLabel+"\n"+notice
            }
            if(!released && !generic && selectedRead!=null){
                lastReadAlias=vehicleAlias.trim()
                lastSelectedRead=selectedRead
                lastReadBranch=MiniReadBranch.NETWORK;lastSelectedLiveSession=null;scan.clearDisplaySession();lastGenericRead=false
                lastReadScope="Вся сеть J1939"
                lastSelectedReport=status+"\nОпрос ЭБУ не начинался."
            }
            if(released && !busy && !parameterRecording && !journalExporting) {
                val selection=selectedRead
                runProbe("j1939pilot",pilotRoutes=routes,connectionMethod=chosenConnection,includeStored=includeStoredPilot,includeParameters=includeParameterPilot,
                    seriesRead=seriesChoice,extra=extraMode,onlySelected=groupOnly && extraMode?.shortProfile==false,selection=selection,
                    selectionEvents=if(generic)MiniGenericJ1939.events(routes) else selection?.journalEvents().orEmpty()+selectedEvents+listOfNotNull(MiniGenericJ1939.scaniaExtraEvent.takeIf{extraMode==ExtraSnapshot.SCANIA && scaniaExtraOptIn}),genericRead=generic)
            }
            groupOnly=false;extraMode=null
        }) { Text(when {
            !linkReady && busy -> "Подключаем Bluetooth…"
            !linkReady || (genericConfirm && genericAction==MiniGenericStartAction.CONNECT) -> "Подключить адаптер"
            chosenConnection==CdpJ1939Connection.AUTO -> "Начать поиск · 1 → 2"
            chosenConnection==CdpJ1939Connection.EOBD -> "Начать поиск · способ 2"
            else -> "Начать поиск"
        }) }
        }
    }
    if(genericOpen && !j1939PilotConfirm)key(genericScan.focus){MiniScrollableDialog(MiniGenericJ1939.title,
        onClose={if(busy && lastGenericRead)cancelProbe() else if(genericScan.focus!=null)genericScan.focus=null else genericOpen=false},
        canClose=!busy,showConnection=false){
        MiniBlockLink(LocalMiniConnectionUi.current)
        if(!genericScan.started)Text("Поиск всей сети SAE. Результат относится только к текущей попытке и подтверждённым маршрутам; марка, модель и год неизвестны.")
        val genericReady=adapterKind==MiniAdapterKind.AUTOCOM && selectedAdapterReady() && allowed() &&
            !busy && !journalExporting && !parameterRecording && !journalClearConfirm && foreground
        if(!genericReady && !busy){
            OutlinedButton(onClick={genericOpen=false;step=MiniMobileStep.ADAPTER},modifier=Modifier.fillMaxWidth()){
                Text("Проверить подключение Autocom")
            }
        }
        MiniScanPanel(genericScan.rows,emptyList(),genericScan.focus,genericScan.started,busy&&lastGenericRead,
            genericReady,genericScan.notice,{genericScan.focus=it},{openGenericNetwork(false)},{cancelProbe()},
            showingPrevious=genericScan.showingPrevious,state=genericScan,vehicle="Машина без выбора модели")
        J1939SnapshotPanel(genericSnapshots,genericBatches,busy&&lastGenericRead,genericSessionId)
        if(busy && lastGenericRead) Text(status)
        if(genericReport.isNotBlank()){
            var details by remember(genericSessionId){mutableStateOf(false)}
            TextButton(onClick={details=!details}){Text(if(details)"Скрыть отчёт" else "Полный отчёт SAE")}
            if(details)SelectionContainer{DiagnosticReportText(genericReport)}
            if(!genericScan.started)Text(genericReport,style=MaterialTheme.typography.bodySmall)
        }
        if(journalMessage.isNotBlank())Text(journalMessage,style=MaterialTheme.typography.bodySmall)
    }}
    if (j1939BenchConfirm) AlertDialog(
        onDismissRequest = { j1939BenchConfirm = false },
        title = { MiniConnectionDialogTitle("Эксперимент J1939 — только стенд") },
        text = { Text("Не подключать к автомобилю или реальному ЭБУ. Используйте изолированный CDP+ со штатным стендовым питанием; допустим только отдельный проверенный симулятор ЭБУ на изолированной сети. Закройте другие программы. Сначала проверяются модель и прошивка 3200/3201, затем экспериментальный CAN-сеанс и четыре запроса данных J1939. Нет очистки ошибок или записи настроек, но команды могут переключать состояние адаптера. Физический маршрут и ответы ещё не подтверждены. Все попытки отправки и принятые байты пишутся в локальный журнал. Если стенда нет — отмените.") },
        confirmButton = { TextButton(onClick = { j1939BenchConfirm = false; runProbe("j1939bench") }) { Text("Подтверждаю изолированный стенд") } },
        dismissButton = { TextButton(onClick = { j1939BenchConfirm = false }) { Text("Отмена") } }
    )
    if (metadataConfirm) AlertDialog(
        onDismissRequest = { metadataConfirm = false },
        title = { MiniConnectionDialogTitle("Активная проверка Autocom на стенде") },
        text = { Text("Только CDP+ со штатным изолированным стендовым питанием, полностью отключённый от автомобиля, ЭБУ и конвертеров. Проверяем экспериментальные запросы метаданных VCI по Bluetooth. Команда *203 может сбрасывать состояние CAN; поэтому запрещено выполнять этот режим на автомобиле или при активном диагностическом сеансе. Не выполняется чтение ошибок автомобиля. Не продолжайте, если модель адаптера неизвестна.") },
        confirmButton = { TextButton(onClick = {
            metadataConfirm = false
            runProbe("metadata")
        }) { Text("Подтверждаю изолированный стенд") } },
        dismissButton = { TextButton(onClick = { metadataConfirm = false }) { Text("Отмена") } }
    )
    if (listenConfirm) AlertDialog(
        onDismissRequest = { listenConfirm = false },
        title = { MiniConnectionDialogTitle("Пассивный приём на стенде") },
        text = { Text("Используйте только изолированный Autocom со штатным стендовым питанием, без подключения к автомобилю, ЭБУ или конвертеру. Приложение не отправляет команды. Первые 256 байт отображаются в отчёте; принятые байты (до 4096) сохраняются локально в журнале. Автоматической отправки нет. Перед экспортом проверьте, нет ли личных данных.") },
        confirmButton = { TextButton(onClick = {
            listenConfirm = false
            runProbe("passive")
        }) { Text("Подтверждаю, начать") } },
        dismissButton = { TextButton(onClick = { listenConfirm = false }) { Text("Отмена") } }
    )
    if (ownBenchOpen && adapterKind == MiniAdapterKind.TRAKSOS) {
        BenchBleDialog(onStarted={
            benchState=benchState.cancel().begin()
        },onResult={ reply ->
            benchState=benchState.complete(benchState.epoch,MiniAdapterKind.TRAKSOS,reply)
        }) { ownBenchOpen=false;benchState=benchState.cancel() }
    }
    connectionSnapshot?.let{snapshot->
        AlertDialog(onDismissRequest={connectionSnapshot=null},
            title={Text("Отчёт о соединении Autocom")},
            text={Column(Modifier.heightIn(max=420.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text("Снимок на момент открытия, без сырых данных и идентификаторов.")
                SelectionContainer{Text(snapshot)}
                OutlinedButton(onClick={
                    (context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager)
                        ?.setPrimaryClip(ClipData.newPlainText("TrakSOS Autocom",snapshot))
                },modifier=Modifier.fillMaxWidth()){Text("Скопировать отчёт")}
            }},confirmButton={TextButton(onClick={connectionSnapshot=null}){Text("Закрыть")}})
    }
    if (benchOpen) AutocomBenchDialog { benchOpen = false }
    if(usbProbeOpen)AutocomUsbProbeDialog(isolated={MiniSppSessionOwner.state.value.phase !in listOf(MiniSppPhase.CONNECTING,MiniSppPhase.CONNECTED)},onClose={usbProbeOpen=false})
    if (miniAccountOpen) MiniAccountDialog { driver.home();miniAccountOpen=false;accountLinked=MiniPrivateHistory.linked(context) }
    if (developerOpen) MiniDeveloperDialog { developerOpen=false }
    referencePage?.let{page->MiniHomeReferenceDialog(page,onNavigate={referencePage=it},onClose={referencePage=null})}
    if (gapsOpen) MiniGapDialog(kind){gapsOpen=false}
    if (partCatalogOpen) MiniPartCatalogDialog(kind) { partCatalogOpen=false }
    if (profileOpen) TruckEcuProfileDialog(maker?.maker.orEmpty(),family.orEmpty(),initialSystem=system) { profileOpen = false }
    if (routeReviewOpen) AutocomRecordedRouteDialog(kind,
        listOfNotNull(maker?.maker,family).joinToString(" · ").ifBlank { "Модель не выбрана" }) { routeReviewOpen = false }
    val faultVehicleKey=if(vehicleAlias.isNotBlank() && kind==VehicleKind.TRUCK && maker!=null && family!=null)
        listOf(maker!!.maker,family!!,vehicleAlias.trim()).joinToString("|") else ""
    if (offlineOpen) TruckOfflineDialog(listOfNotNull(maker?.maker,family).joinToString(" · ").ifBlank { "Модель не выбрана" },
        system=system,vehicleKey=faultVehicleKey.takeIf{it.isNotBlank()}) { offlineOpen=false;faultRevision++ }
    if (demo) {
        BackHandler { demo = false }
        Column(Modifier.fillMaxSize().safeDrawingPadding().miniScreenEnter()) {
            Box(Modifier.fillMaxWidth()){MiniConnectionBanner(connectionUi.clientView(),{connectionDetails=true},compact=true)}
            TextButton(onClick = { demo = false }) { Text("‹ Тягач / прицеп") }
            Box(Modifier.weight(1f)) { trailerDemo() }
        }
    } else {
    val keyboardVisible=WindowInsets.ime.getBottom(LocalDensity.current)>0
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
      if(tab==MiniMobileTab.DIAGNOSTICS && step==MiniMobileStep.SYSTEM &&
          kind==VehicleKind.TRUCK && !advanced && scan.started){
          MiniBlockLink(connectionUi.clientView()){connectionDetails=true}
      }else MiniConnectionBanner(connectionUi.clientView(),{connectionDetails=true},compact=true)
      key(tab,step,scan.focus,if(step==MiniMobileStep.DETAIL)feature else null,system,
          if(tab==MiniMobileTab.SETTINGS)settingsPage else null) {
      Column(Modifier.weight(1f).fillMaxWidth().miniScreenEnter().verticalScroll(rememberScrollState()).padding(horizontal=16.dp,vertical=10.dp),
        verticalArrangement = Arrangement.spacedBy(if(tab==MiniMobileTab.HOME) 6.dp else 10.dp)) {
        if(tab==MiniMobileTab.HOME){
            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(2.dp)){
                    MiniLogo(Modifier.width(116.dp).height(28.dp))
                    Text("Mini Diagnostic",style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
                }
                OutlinedButton(onClick={miniAccountOpen=true},enabled=!busy,
                    modifier=Modifier.heightIn(min=48.dp),contentPadding=PaddingValues(horizontal=12.dp,vertical=8.dp)){
                    Text(if(founderActive || accountLinked || BuildConfig.MINI_API_URL.isBlank())"Кабинет" else "Войти",style=MaterialTheme.typography.labelLarge)
                }
            }
            val resume=MiniWorkspacePreferences.resumeStep(step,MiniMobileFlow.canSelectSystem(kind,maker,family),sppOpened)
            MiniHomeDashboard(resuming=resume!=null,enabled=!busy&&!parameterRecording,
                onConnect={
                    guidedPendingRead=null;guidedExternalPrompt=false;guidedReadMessage=""
                    guidedReturnFromAdapter=false;guidedReturnTab=null;guidedPage=MiniGuidedPage.MODE;guidedResume=false
                    tab=MiniMobileTab.DIAGNOSTICS
                    step=MiniMobileStep.ADAPTER
                    diagnosticArea=MiniDiagnosticArea.GENERAL
                    if(adapterKind==MiniAdapterKind.AUTOCOM && !sppOpened){
                        refresh()
                    }
                },
                onFaults={referencePage=MiniReferencePage.FAULTS},
                onReferences={referencePage=MiniReferencePage.REFERENCES}){
            if(resume!=null){
                OutlinedButton(onClick={step=resume;tab=MiniMobileTab.DIAGNOSTICS},enabled=!busy&&!parameterRecording,
                    modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                    Text(if(resume==MiniMobileStep.VEHICLE)"Продолжить выбор техники"
                        else "Продолжить · "+if(kind==VehicleKind.TRUCK)listOfNotNull(maker?.maker,family).joinToString(" · ") else kind.title)
                }
            }
            }
        }
        if(tab==MiniMobileTab.DIAGNOSTICS) {
            if(step==MiniMobileStep.ADAPTER) MiniStepHeader(step) else
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
                    TextButton(onClick={previousStep()},enabled=!busy && !parameterRecording && !journalExporting,modifier=Modifier.heightIn(min=48.dp)){Text("‹ Назад")}
                    Box(Modifier.weight(1f)){
                        if(kind==VehicleKind.TRUCK && !advanced){
                            if(step==MiniMobileStep.SYSTEM)Text(if(scan.focus!=null)"Блок машины" else if(scan.running || !scan.started)"Чтение" else "Результаты",
                                style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                        }else MiniStepHeader(step)
                    }
                }
        }
        if(tab==MiniMobileTab.DIAGNOSTICS && step==MiniMobileStep.ADAPTER && guidedPendingRead!=null &&
            !manualPicker && !adapterPicker){
            guidedPendingRead?.let{ticket->
                MiniGuidedConnectDialog(ticket.vehicle,miniGuidedConnectAction(adapterKind==MiniAdapterKind.AUTOCOM,
                    allowed(),bluetoothHealth,devices.isNotEmpty(),selectedAdapterReady()&&ticket.accepts(selectedAddress)),
                    close={cancelGuidedRead("Подключение отменено. Запросы не отправлены.")},
                    permission={guidedExternalPrompt=true;permission.launch(arrayOf(Manifest.permission.BLUETOOTH_CONNECT,Manifest.permission.BLUETOOTH_SCAN))},
                    pair={guidedExternalPrompt=true;runCatching{settings.launch(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))}
                        .onFailure{cancelGuidedRead("Не удалось открыть Bluetooth. Повторите чтение.")}},
                    pick={reconnect=MiniReconnectPolicy();manualPicker=true},
                    type={adapterPicker=true})
            }
        }
        if(tab==MiniMobileTab.DIAGNOSTICS && step==MiniMobileStep.ADAPTER && guidedPendingRead==null){
        Text("Подключение",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
        Text("До подключения проверьте совместимость разъёма и кабеля. Если питание или масса не проверены либо не совпадают со схемой адаптера, не вставляйте штекер. Возможна поломка адаптера.",style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.error)
        Card(Modifier.fillMaxWidth()){
            Column(Modifier.fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                Row(verticalAlignment=Alignment.CenterVertically){
                    MiniTileScene("VCI",Modifier.width(64.dp).height(48.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(if(adapterKind==MiniAdapterKind.TRAKSOS)"TrakSOS Mini" else "Autocom / Delphi",modifier=Modifier.weight(1f),fontWeight=FontWeight.Bold)
                    TextButton(onClick={reconnect=MiniReconnectPolicy();adapterPicker=true},enabled=!busy&&!journalExporting){Text("Сменить")}
                }
                if(adapterKind==MiniAdapterKind.TRAKSOS){
                    Text("Подключите собственный адаптер. Пока доступна стендовая проверка.")
                    Button(onClick={ownBenchOpen=true},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Проверить связь")}
                }else{
                    val name=selected?.let{runCatching{it.name}.getOrNull()}
                    Text(if(selected!=null)name?.take(100)?.ifBlank{"Выбранный адаптер"}?:"Выбранный адаптер"
                        else if(bluetoothHealth==MiniBluetoothHealth.READY && devices.isNotEmpty())
                            "Выберите диагностический адаптер"
                        else if(bluetoothHealth==MiniBluetoothHealth.PERMISSION_REQUIRED) "Нужен доступ к Bluetooth"
                        else if(bluetoothHealth==MiniBluetoothHealth.OFF) "Bluetooth выключен"
                        else "Адаптер не найден",style=MaterialTheme.typography.titleMedium)
                    Text(if(manualSelection)"Ручной выбор" else "Автоматический выбор Autocom / CDP+",style=MaterialTheme.typography.bodySmall)
                    if(busy){
                        MiniProbeActivity(sppOpened)
                        OutlinedButton(onClick={cancelProbe()},modifier=Modifier.fillMaxWidth()){Text("Отменить")}
                    }else{
                        val result=benchState.result?.outcome
                        if(result!=null&&!sppOpened)Text(when(result){
                            MiniBenchOutcome.SPP_NO_ECU_DATA -> "Адаптер ответил; данные ЭБУ не получены"
                            MiniBenchOutcome.SPP_CONNECTED -> if(sppOpened) "Bluetooth подключён" else "Связь с адаптером проверена"
                            MiniBenchOutcome.FAILED -> if(lastMode in listOf("j1939pilot","j1939bench","mp3snapshot","scaniaS6","knorrTebs","wabcoTebs")) "Диагностика не завершена" else "Не удалось подключиться"
                            MiniBenchOutcome.CANCELLED -> "Подключение отменено"
                            else -> "Проверка завершена"
                        },fontWeight=FontWeight.Medium)
                        if(sppOpened){
                             Text("Адаптер подключён",fontWeight=FontWeight.Medium)
                             Button(onClick={if(genericAdapterDraft!=null)returnGenericDraft() else if(trailerAdapterDraft!=null)returnTrailerDraft() else step=MiniMobileStep.VEHICLE},
                                 enabled=(genericAdapterDraft==null&&trailerAdapterDraft==null)||genericAdapterReady(),modifier=Modifier.fillMaxWidth()){
                                 Text(if(genericAdapterDraft!=null)"К маршрутам SAE" else if(trailerAdapterDraft!=null)"К прицепу" else "Выбрать автомобиль")
                             }
                             OutlinedButton(onClick={disconnectLink()},modifier=Modifier.fillMaxWidth()){Text("Отключить адаптер")}
                         }else if(selected!=null && bluetoothHealth==MiniBluetoothHealth.READY && allowed()){
                            if(selectedAdapterReady()){
            if(advanced){
                                OutlinedButton(onClick={kwpVehicleSearchOpen=true},enabled=!journalExporting&&!parameterRecording,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Подбор протокола по марке · K-Line / KWP (справочно)")}
            }
                            }
                            Button(onClick={runProbe("link")},enabled=!journalExporting,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                                Text("Подключить адаптер")
                            }
                        }else if(!allowed()){
                            Button(onClick={permission.launch(arrayOf(Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN))},modifier=Modifier.fillMaxWidth()){Text("Разрешить Bluetooth")}
                        }else if(bluetoothHealth==MiniBluetoothHealth.OFF || devices.isEmpty()){
                            Button(onClick={runCatching{settings.launch(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))}.onFailure{status="Не удалось открыть настройки Bluetooth"}},modifier=Modifier.fillMaxWidth()){Text("Настроить Bluetooth")}
                        }
                        if(!sppOpened)Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(4.dp)){
                            val searchBlocked=busy||journalExporting||sppOpened
                            OutlinedButton(onClick={
                                if(miniCanSearchBluetooth(allowed(),currentHealth(),searchBlocked)){
                                    manualSelection=false;savedAddress=null;pickedAddress=null;refresh()
                                }
                            },enabled=miniCanSearchBluetooth(allowed(),bluetoothHealth,searchBlocked),
                                modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Найти Bluetooth-адаптер")}
                            OutlinedButton(onClick={reconnect=MiniReconnectPolicy();manualPicker=true},
                                enabled=allowed()&&devices.isNotEmpty()&&!journalExporting,
                                modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Выбрать адаптер вручную")}
                        }
                    }
                }
            }
        }
        if(advanced && !lastGenericRead && (lastMode=="j1939pilot" || lastMode=="mp3snapshot")){
            Card(Modifier.fillMaxWidth()){
                Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    SelectionContainer{DiagnosticReportText(status)}
                    if (!lastGenericRead && lastMode=="j1939pilot" && step == MiniMobileStep.ADAPTER) {
                        liveVehicle?.let{Text("Снимок: "+it.label)}
                        J1939SnapshotPanel(snapshots,liveBatches,busy,liveSessionId)
                    }
                    if(journalMessage.isNotBlank())Text(journalMessage)
                }
            }
        }
        if(!sppOpened) OutlinedButton(onClick={if(genericAdapterDraft!=null)returnGenericDraft() else if(trailerAdapterDraft!=null)returnTrailerDraft() else step=MiniMobileStep.VEHICLE},
            enabled=!busy&&!journalExporting&&((genericAdapterDraft==null&&trailerAdapterDraft==null)||genericAdapterReady()),
            modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){
            Text(if(genericAdapterDraft!=null)"К маршрутам SAE" else if(trailerAdapterDraft!=null)"К прицепу" else "Выбрать машину")
        }
        if(genericAdapterDraft!=null){
            Text("Маршруты сохранены для повторного подтверждения. Запросы ЭБУ не отправлены.")
            TextButton(onClick={discardGenericDraft();step=MiniMobileStep.VEHICLE},enabled=!busy){Text("Отменить чтение SAE")}
        }
        if(trailerAdapterDraft!=null){
            Text("Выбранный блок прицепа сохранён. Запросы ЭБУ не отправлены.")
            TextButton(onClick={discardTrailerDraft();step=MiniMobileStep.VEHICLE},enabled=!busy){Text("Отменить чтение прицепа")}
        }
        Text("Подключение адаптера не означает связь с ЭБУ.",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
        val historyAndSettings:@Composable ()->Unit={
        if(tab==MiniMobileTab.HISTORY){
            val historyReady=!busy && !journalExporting && !parameterRecording
            Text("История",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            MiniSettingsHeading("Последние диагностики")
            BluetoothReadingHistory(journal,journalRevision,historyReady)
            if(founderActive && journalCount>=AutocomLocalJournal.MAX_SESSIONS*9/10)
                Text("Сеансов $journalCount из ${AutocomLocalJournal.MAX_SESSIONS}. Скачайте журнал в настройках.",
                    color=MaterialTheme.colorScheme.error)
            if(BuildConfig.MINI_API_URL.isNotBlank()){
                MiniSettingsAction("Моя техника и отчёты","Личная история в TrakSOS",historyReady){cloudHistoryOpen=true}
                if(cloudHistoryOpen)MiniCloudHistoryDialog{cloudHistoryOpen=false}
            }
            MiniSettingsAction("Записи параметров","Показания и графики",historyReady){historyPart="parameters"}
            MiniSettingsAction("Журнал диагностики","Связь, файлы и разбор данных",historyReady){historyPart="tools"}
            TextButton(onClick={demo=true},enabled=historyReady,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                Text("Демо прицепа и учебные записи")
            }
            if(historyPart=="parameters")MiniScrollableDialog("Записи параметров",{historyPart=""}){
                MiniParameterHistory()
            }
            if(historyPart=="tools")MiniScrollableDialog("Журнал диагностики",{historyPart=""}){
                var stats by remember{mutableStateOf(false)}
                WorkshopDisclosure("Статистика Bluetooth",stats,historyReady){stats=!stats}
                if(stats)MiniJournalStatistics(journal,journalCount,ownedLink.generation,ownedLink.phase)
                MiniSettingsHeading("На этом телефоне")
                Text(if(journalCount>=0)"Сеансов Autocom · $journalCount" else "Не удалось подсчитать сеансы")
                if(journalCount<0)TextButton(onClick={journalRevision++},enabled=historyReady){Text("Повторить")}
                MiniGuidedChoiceRow("Журнал неизвестных ответов",historyReady){gapsOpen=true}
                MiniSettingsHeading("Разбор записей")
                MiniGuidedChoiceRow("Открыть сохранённый файл",historyReady){benchOpen=true}
                if(kind==VehicleKind.TRUCK)MiniGuidedChoiceRow("Ответы грузовика",historyReady){offlineOpen=true}
                MiniGuidedChoiceRow("Разбор по маршруту",historyReady){routeReviewOpen=true}
                BluetoothArchiveFields(historyReady)
                if(founderActive){
                    Text("В журнале могут быть идентификаторы машины. Перед отправкой проверьте содержимое.",
                        style=MaterialTheme.typography.bodySmall)
                    TextButton(onClick={reconnect=MiniReconnectPolicy();journalClearConfirm=true},
                        enabled=historyReady && !sppOpened && journalCount>0){Text("Очистить журнал")}
                }
            }
        }
        if(tab==MiniMobileTab.SETTINGS){
            val settingsEnabled=miniSettingsCanNavigate(busy,parameterRecording,journalExporting)
            val access=MiniSettingsAccess(accountLinked,BuildConfig.MINI_API_URL.isNotBlank(),founderActive,
                manualAccess,adapterKind==MiniAdapterKind.AUTOCOM,advanced)
            val page=settingsPage.takeIf{access.allows(it)} ?: MiniSettingsPage.ROOT
            if(page!=settingsPage)SideEffect{settingsPage=page}
            page.previous()?.let{previous->
                // Keep the existing cancellation and recording handlers in charge while a check runs.
                BackHandler(enabled=!busy && !parameterRecording){if(settingsEnabled)settingsPage=previous}
                MiniDialogHeader(page.title,{settingsPage=previous},enabled=settingsEnabled)
            }
            if(busy){
                LinearProgressIndicator(Modifier.fillMaxWidth())
                OutlinedButton(onClick={cancelProbe()},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                    Text("Отменить проверку")
                }
            }
            when(page){
                MiniSettingsPage.ROOT -> MiniSettingsMenu(access,settingsEnabled,connectionUi.clientView().link,
                    connect={
                        adapterFromSettings=true
                        tab=MiniMobileTab.DIAGNOSTICS
                        step=MiniMobileStep.ADAPTER
                    },
                    account={miniAccountOpen=true},
                    navigate={settingsPage=it},
                    setAdvanced={value->
                        if(manualAllowed()){
                            advanced=value
                            scan.focus=null
                            if(!advanced && kind==VehicleKind.TRUCK && step in listOf(MiniMobileStep.FUNCTIONS,MiniMobileStep.DETAIL))
                                step=MiniMobileStep.SYSTEM
                        }
                    })
                MiniSettingsPage.APP -> MiniAboutSettings(settingsEnabled,{developerOpen=true},{registryCreditsOpen=true})
                MiniSettingsPage.KNOWLEDGE -> {
                    MiniOfflineKnowledgePanel(settingsEnabled){referencePage=MiniReferencePage.FAULTS}
                    MiniRepairDownloadPanel(enabled=settingsEnabled)
                }
                MiniSettingsPage.JOURNAL -> {
                    if(founderActive){
                        MiniSettingsHeading("Архив владельца")
                        Text("В ZIP входят команды, ответы и время проверок. Перед передачей проверьте содержимое.",
                            style=MaterialTheme.typography.bodySmall)
                        if(traceWarning)Text("Часть действий могла не сохраниться.",color=MaterialTheme.colorScheme.error)
                        Button(onClick={saveJournal()},enabled=settingsEnabled,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                            Text(if(journalExporting)"Сохраняем…" else "Скачать журнал")
                        }
                        if(journalMessage.isNotBlank())Text(journalMessage)
                    }
                    if(access.canSend)MiniJournalSettings(settingsEnabled)
                }
                MiniSettingsPage.TOOLS -> {
                    if(truck!=null && truck.addressedProfiles().isEmpty()){
                        var cableSetup by remember(scan){mutableStateOf(false)}
                        MiniSettingsAction("Подключение автомобиля",truck.label,settingsEnabled){cableSetup=true}
                        if(cableSetup)MiniCableSettings(truck,scan){cableSetup=false}
                    }
                    MiniSettingsAction("Отчёт о соединении","Состояние Bluetooth без идентификаторов",settingsEnabled){
                        val d=selected
                        val deviceType=AutocomConnectionReport.type(if(allowed())runCatching{d?.type}.getOrNull() else null)
                        val cache=AutocomConnectionReport.cache(if(allowed())runCatching{d?.uuids?.map{it.uuid.toString()}}.getOrNull() else null)
                        connectionSnapshot=AutocomConnectionReport.render(currentHealth(),MiniSppSessionOwner.state.value.phase,
                            d!=null,manualSelection,deviceType,cache,benchState.result?.outcome,reconnect.attempt,journalCount)
                    }
                    val adapterReady=selectedAdapterReady() && allowed()
                    MiniSettingsAction("Проверить мой Autocom",
                        if(adapterReady)"Сведения об адаптере" else "Сначала выберите адаптер в разделе «Адаптер и Bluetooth»",
                        settingsEnabled && adapterReady){identityConfirm=true}
                    MiniSettingsAction(MiniSettingsPage.BENCH.title,"J1939, CAN, приём данных и USB",settingsEnabled){
                        settingsPage=MiniSettingsPage.BENCH
                    }
                    MiniSettingsAction(MiniSettingsPage.ANALYSIS.title,"Протоколы, контакты и сохранённый обмен",settingsEnabled){
                        settingsPage=MiniSettingsPage.ANALYSIS
                    }
                }
                MiniSettingsPage.ANALYSIS -> {
                    MiniSettingsAction("Протоколы и адреса","Поиск и разбор ответа",settingsEnabled){oemEvidenceOpen=true}
                    MiniSettingsAction("K-Line","Подбор автомобиля и контактов",settingsEnabled){kwpVehicleSearchOpen=true}
                    MiniSettingsAction("Записанный обмен Autocom","Разобрать сохранённый файл",settingsEnabled){benchOpen=true}
                }
                MiniSettingsPage.BENCH -> {
                    Text("Используйте только на изолированном стенде. Результаты не подтверждают диагностику автомобиля.",
                        style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.error)
                    val idle=settingsEnabled && !sppOpened &&
                        ownedLink.phase !in listOf(MiniSppPhase.CONNECTING,MiniSppPhase.CONNECTED)
                    val freeBench=idle && selectedAdapterReady()
                    val ready=freeBench && foreground && !scan.running && !parameterRecording
                    var pairDialog by remember(ready,selectedAddress,masterWindow){mutableStateOf(false)}
                    if(settingsEnabled && !freeBench)Text(
                        if(!idle)"Для проверки шин завершите текущее соединение." else "Для проверки шин выберите сопряжённый адаптер.",
                        style=MaterialTheme.typography.bodySmall)
                    OutlinedButton(onClick={j1939BenchConfirm=true},enabled=freeBench,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text("J1939 · эксперимент на изолированном стенде")
                    }
                    OutlinedButton(onClick={pairDialog=true},enabled=ready,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text("CAN 12/13 · проверка на стенде")
                    }
                    if(pairDialog && ready)CdpIsolatedDm1Dialog(onDismiss={pairDialog=false}){chosen->
                        pairDialog=false
                        runProbe("j1939bench",isolatedDm1=chosen)
                    }
                    val canRead=selected!=null && settingsEnabled && allowed()
                    OutlinedButton(onClick={metadataConfirm=true},enabled=canRead,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text("Прочитать данные Autocom")
                    }
                    OutlinedButton(onClick={listenConfirm=true},enabled=canRead,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text("Пассивный приём")
                    }
                    OutlinedButton(onClick={reconnect=MiniReconnectPolicy();usbProbeOpen=true},enabled=idle,
                        modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Autocom · USB OTG")}
                }
            }
            if((page==MiniSettingsPage.TOOLS && lastMode in listOf("identity","j1939pilot")) ||
                (page==MiniSettingsPage.BENCH && lastMode in listOf("metadata","passive","j1939bench"))){
                SelectionContainer{DiagnosticReportText(status)}
            }
        }
        }
        historyAndSettings()
        if(tab==MiniMobileTab.DIAGNOSTICS && adapterKind==MiniAdapterKind.AUTOCOM &&
            step in listOf(MiniMobileStep.ADAPTER, MiniMobileStep.VEHICLE, MiniMobileStep.SYSTEM)){
            val knownAdapter = selectedAdapterReady()
            if(advanced && (step==MiniMobileStep.ADAPTER || (busy && lastMode=="identity"))) {
            OutlinedButton(onClick={identityConfirm=true},enabled=knownAdapter && allowed() &&
                bluetoothHealth==MiniBluetoothHealth.READY && !busy && !journalExporting && !parameterRecording &&
                ownedLink.phase!=MiniSppPhase.CONNECTING,modifier=Modifier.fillMaxWidth()){
                Text("Проверить мой Autocom")
            }
            if(selected==null) Text("Сначала выберите сопряжённый адаптер Bluetooth.")
            else if(!allowed()) Text("Разрешите доступ к Bluetooth для проверки.")
            else if(!knownAdapter) Text("Имя устройства не распознано как Autocom. Совместимость не определена.")
            else if(bluetoothHealth!=MiniBluetoothHealth.READY) Text("Для проверки включите Bluetooth и проверьте разрешения.")
            if(lastMode=="identity"){
                if(busy && step!=MiniMobileStep.ADAPTER){
                    Text(status)
                    OutlinedButton(onClick={cancelProbe()}) { Text("Отменить проверку") }
                } else if(!busy && lastReport.isNotBlank()){
                    OutlinedCard(Modifier.fillMaxWidth()){
                        Column(Modifier.padding(12.dp)){
                            Text("Последняя проверка адаптера",fontWeight=FontWeight.Bold)
                            Text(lastReport.substringBefore(AutocomTimedTrace.PROBE_HEADER).trim().take(900))
                        }
                    }
                }
            }
            OutlinedButton(onClick={phoneCatalogOpen=true},enabled=!busy,modifier=Modifier.fillMaxWidth()){
                Text("Каталог блоков Autocom")
            }
            }
            if(advanced){
            if(step!=MiniMobileStep.ADAPTER && kind==VehicleKind.TRUCK &&
                !(step==MiniMobileStep.SYSTEM && diagnosticArea==MiniDiagnosticArea.GENERAL)){
                if(busy && !lastGenericRead && lastMode=="j1939pilot"){
                    Text(status)
                    OutlinedButton(onClick={cancelProbe()},modifier=Modifier.fillMaxWidth()){Text("Отменить чтение")}
                    J1939SnapshotPanel(snapshots,liveBatches,true,liveSessionId)
                } else {
                    if(!lastGenericRead && lastMode=="j1939pilot" && lastReport.isNotBlank()){
                        liveVehicle?.let{Text("Снимок: "+it.label)}
                        J1939SnapshotPanel(snapshots,liveBatches,false,liveSessionId)
                        Text("Последний сеанс J1939",fontWeight=FontWeight.Bold)
                        DiagnosticReportText(lastReport)
                    }
                }
            }
            }
        }
        val scanReady=adapterKind==MiniAdapterKind.AUTOCOM && allowed() && bluetoothHealth==MiniBluetoothHealth.READY &&
            selectedAdapterReady() &&
            ownedLink.phase!=MiniSppPhase.CONNECTING
        if(tab==MiniMobileTab.DIAGNOSTICS && !advanced && truck!=null && scan.networkChoice!=null &&
            step in listOf(MiniMobileStep.VEHICLE,MiniMobileStep.SYSTEM)){
            MiniHdNetworkDialog(truck,scan,scanReady && !busy && !journalExporting && !parameterRecording && !lastVehicleSaving && !journalClearConfirm){request->
                step=MiniMobileStep.SYSTEM
                startMachine(request.vehicle,hd=request)
            }
        }
        fun openMachine(start:Boolean,ninePin:MiniNinePinRead?=null,
                        vehicleVerified:Boolean=false,cableVerified:Boolean=false){
            scan.focus=null
            diagnosticArea=MiniDiagnosticArea.GENERAL
            val selectedVehicle=if(kind==VehicleKind.TRUCK){
                val selectedMaker=maker?.maker
                val selectedModel=family
                if(selectedMaker!=null&&selectedModel!=null)MiniLastVehicle(kind,selectedMaker,selectedModel,vehicleAlias.trim(),readYear) else null
            }else{
                val selectedMaker=trailerMaker?.maker
                val selectedModel=trailerModel
                if(selectedMaker!=null&&selectedModel!=null)MiniLastVehicle(kind,selectedMaker,selectedModel,"") else null
            }
            step=MiniMobileStep.SYSTEM
            if(start && !advanced && truck!=null)startMachine(truck,ninePin=ninePin,
                vehicleVerified=vehicleVerified,cableVerified=cableVerified)
            if(selectedVehicle!=null){
                lastVehicleSaving=true
                journalScope.launch{try{
                    val ok=withContext(Dispatchers.IO){lastVehicleStore.save(selectedVehicle)}
                    if(ok){lastVehicle=selectedVehicle;lastVehicleMessage=""}
                    else lastVehicleMessage="Не удалось сохранить последний выбор."
                }finally{lastVehicleSaving=false}}
            }
        }
        var variant by remember(tab,step,scan,truck,foreground,scanReady,advanced){mutableStateOf<MiniVariantChoice?>(null)}
        var ninePin by remember(tab,step,scan,truck,foreground,scanReady,advanced,busy,selected){
            mutableStateOf<MiniNinePinRead?>(null)
        }
        val busReady=scanReady && foreground && !advanced && !busy && !lastVehicleSaving &&
            !journalExporting && !parameterRecording && !journalClearConfirm && scan.routes.isEmpty()
        var chooseBus by remember(tab,step,scan,truck,selected,busReady){mutableStateOf(false)}
        if(chooseBus && busReady && truck!=null){
            AlertDialog(onDismissRequest={chooseBus=false},title={Text("Freightliner Cascadia")},
                text={Column(Modifier.verticalScroll(rememberScrollState())){
                    Text("Только для прежней архитектуры. По заводской схеме выберите сеть на C/D. Для New Cascadia или при сомнении нажмите «Отмена».")
                    MiniNinePinRead.CascadiaBus.entries.forEach{bus->
                        OutlinedButton(onClick={
                            chooseBus=false
                            ninePin=MiniNinePinRead.cascadia(truck,scan.routes.isNotEmpty(),bus)
                        },modifier=Modifier.fillMaxWidth()){Text(bus.title)}
                    }
                }},confirmButton={TextButton(onClick={chooseBus=false}){Text("Отмена")}})
        }
        ninePin?.let{choice->
            val ready=scanReady && foreground && !advanced && !busy && !lastVehicleSaving &&
                !journalExporting && !parameterRecording && !journalClearConfirm && choice.vehicle==truck
            MiniNinePinDialog(choice,ready,close={
                if(ninePin===choice){
                    ninePin=null
                    if(ready){
                        openMachine(false)
                        logUnsent(choice.vehicle,choice.refusal,"Подключение не подтверждено. Запросы не отправлены.")
                    }
                }
            },confirm={verified,cable->
                if(ninePin===choice && ready){
                    ninePin=null
                    openMachine(true,choice,verified,cable)
                }
            })
        }
        val connectionPlan=remember(truck){truck?.let{MiniConnectionCatalog.plan(it)}}
        val scaniaAvailable=connectionPlan?.scania==true && (advanced || readBranch!=MiniReadBranch.NETWORK)
        val s6=scaniaAvailable && (scan.routes.isEmpty() || readBranch==MiniReadBranch.OEM)
        val s6Ready=scanReady && foreground && !advanced && !busy && !lastVehicleSaving &&
            !journalExporting && !parameterRecording && !journalClearConfirm && !scan.running
        var chooseLine by remember(tab,step,scan,truck,selected,busReady){mutableStateOf(false)}
        if(chooseLine && busReady && truck!=null && !scan.running){
            val available=MiniNinePinRead.availableLines(truck,false)
            val suggested=networkHint.takeIf{available.containsAll(it)}.orEmpty()
            var chosen by remember(truck,selected,suggested){mutableStateOf(suggested)}
            AlertDialog(onDismissRequest={chooseLine=false},title={Text(truck.label)},
                text={Column(Modifier.verticalScroll(rememberScrollState())){
                    if(suggested.isNotEmpty()){
                        Text("Отмечены сети, ответившие при прошлом чтении. Проверьте, что машина и кабель те же.")
                        TextButton(onClick={chosen=emptyList()}){Text("Снять все отметки")}
                    }
                    Text("Общий опрос машины. Отметьте только сети J1939, подтверждённые схемами машины и кабеля. По одной скорости на пару. Порядок отметок задаёт порядок чтения.")
                    Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
                    available.forEach{line->
                        val pos=chosen.indexOf(line)
                        WorkshopCheck((if(pos>=0)"№"+(pos+1)+" · " else "")+line.label,pos>=0){checked->
                            chosen=if(checked)chosen.filterNot{it.routeCode==line.routeCode}+line else chosen-line
                        }
                    }
                    Text("Подтверждение действует один раз. При смене скорости на той же паре предыдущая отметка снимается.")
                }},confirmButton={
                    TextButton(enabled=chosen.isNotEmpty(),onClick={
                        if(chooseLine && busReady && !scan.running){
                            MiniNinePinRead.verifiedLines(truck,scan.routes.isNotEmpty(),chosen)?.let{
                                chooseLine=false
                                ninePin=it
                            }
                        }
                    }){Text("Проверить подключение")}
                },dismissButton={TextButton(onClick={chooseLine=false}){Text("Отмена")}})

        }
        // A configuration is scoped to the current card and consumed on tap.
        // Never start from a selection/recomposition or a catalog ID alone.
        val card=remember(scan,truck,networkHint,busReady,step,tab,scan.running,readBranch){
            if(truck!=null && busReady && !scan.running && readBranch!=MiniReadBranch.OEM)MiniAutocomMatrix.card(truck,networkHint) else null
        }
        var equipped by remember(card){mutableStateOf(false)}
        var catalogOpen by remember(truck,vehicleAlias,selectedAddress,readBranch,tab,step,foreground){mutableStateOf(false)}
        fun readOrSpecify(only:String?=null,fromCard:Boolean=false){
            if(!advanced && only==null && truck!=null && readBranch==MiniReadBranch.OEM &&
                MiniConnectionCatalog.fieldOnly(truck)){
                if(s6Ready)catalogOpen=true
                else logUnsent(truck,"FIELD_NOT_READY","Проверьте Bluetooth и выбранный адаптер. Запросы не отправлены.")
                return
            }
            if(!advanced && truck!=null && (MiniSelectedSae.requiresDocumentDialog(truck,readBranch) ||
                readBranch==MiniReadBranch.NETWORK && (MiniSelectedSae.scania(truck) || MiniIncompleteProfiles.alternative(truck)!=null))){
                if(only==null && s6Ready)openSelectedNetwork(truck,TruckReadChoice.automatic)
                else if(!busy && !journalExporting)logUnsent(truck,"SAE_NOT_READY","Чтение SAE не началось. Проверьте Bluetooth и выбранный адаптер.")
                return
            }
            if(!advanced && truck!=null && readBranch==MiniReadBranch.OEM && !scaniaAvailable && truck.addressedProfiles().none{it.canReadList}){
                openMachine(false)
                logUnsent(truck,"NO_OEM_READ_PROFILE","Фирменное чтение этой комплектации пока недоступно. Запросы не отправлены.")
                return
            }
            if(!advanced && truck!=null && readBranch==MiniReadBranch.NETWORK && truck.addressedProfiles().isNotEmpty() && scan.routes.isEmpty()){
                openMachine(false)
                logUnsent(truck,"NO_SEPARATE_J1939_ROUTE","Для этой комплектации доступно фирменное чтение. Отдельная сеть J1939 не подтверждена. Запросы не отправлены.")
                return
            }
            if(fromCard && only==null && card!=null && busReady && card.vehicle==truck && !scan.running){
                if(!equipped){
                    ninePin=MiniAutocomMatrix.card(card.vehicle,networkHint)
                    return
                }
                equipped=false
                openMachine(true,card,vehicleVerified=true,cableVerified=true)
                return
            }
            if(only!=null && (!scaniaAvailable || truck==null || advanced || only !in ScaniaS6.trucks()))return
            if((s6 || only!=null) && truck!=null && !advanced){
                if(s6Ready){
                    if((sppOpened || MiniSppSessionOwner.state.value.phase==MiniSppPhase.CONNECTED) && !disconnectLink("REPLACED")){
                        logUnsent(truck,"LINK_CLOSE_FAILED","Не удалось завершить предыдущее подключение.")
                        return
                    }
                    scan.beginScania(only)
                    if(only==null || step!=MiniMobileStep.SYSTEM)openMachine(false)
                    scan.focus=only?.let{"S6_"+it}
                    runProbe("scaniaS6",selection=truck,scaniaTarget=only,
                        selectionEvents=truck.scaniaJournalEvents(only,ScaniaS6.Pass.TRUCK))
                }
                else if(!busy && !scan.running && !journalExporting && !journalClearConfirm){
                    if(step==MiniMobileStep.VEHICLE)openMachine(false)
                    logUnsent(truck,"S6_NOT_READY","Чтение не началось. Проверьте Bluetooth и выбранный адаптер.")
                }
                return
            }
            if(!advanced && readBranch==MiniReadBranch.OEM){openMachine(true);return}
            if(truck!=null && scanReady && foreground && !advanced){
                val offer=MiniNinePinRead.offer(truck,scan.routes.isNotEmpty())
                if(offer!=null){
                    ninePin=offer
                    return
                }
            }
            val choice=if(truck!=null && scanReady && !advanced)
                MiniVariantChoice.offer(truck,scan.routes.isNotEmpty()) else null
            if(choice!=null)variant=choice
            else if(truck!=null && readBranch==MiniReadBranch.NETWORK && busReady && MiniNinePinRead.canSpecifyBus(truck,false))chooseBus=true
            else if(truck!=null && readBranch==MiniReadBranch.NETWORK && busReady && MiniNinePinRead.availableLines(truck,false).isNotEmpty())chooseLine=true
            else openMachine(true)
        }
        variant?.let{choice->
            MiniVariantDialog(choice,scanReady && foreground && !advanced && !busy && !lastVehicleSaving &&
                !journalExporting && !parameterRecording && !journalClearConfirm,
                close={variant=null},confirm={
                    if(variant===choice){
                        variant=null
                        choice.confirm(truck,scanReady && foreground && !advanced && !busy)?.let{exact->
                            family=exact.model
                            system=TruckSystem.UNKNOWN
                            yearStart=MiniManualChoice(exact)
                        }
                    }
                })
        }
        val request=yearStart
        LaunchedEffect(request){
            if(request!=null){
                yearStart=null
                if(request.consume(truck,scanReady && selected!=null && foreground && !advanced &&
                    !busy && !lastVehicleSaving && !journalExporting && !parameterRecording && !journalClearConfirm &&
                    tab==MiniMobileTab.DIAGNOSTICS && step in listOf(MiniMobileStep.VEHICLE,MiniMobileStep.SYSTEM))){
                    readOrSpecify()
                }
            }
        }
        val guidedContinuationBlocked=busy||scan.running||journalExporting||parameterRecording||journalClearConfirm||
            lastVehicleSaving||request!=null||manualPicker||adapterPicker||usbProbeOpen||j1939PilotConfirm||genericOpen
        LaunchedEffect(guidedPendingRead,truck,readBranch,vehicleAlias,tab,step,guidedPage,advanced,foreground,
            guidedExternalPrompt,scanReady,selectedAddress,guidedContinuationBlocked){
            val ticket=guidedPendingRead?:return@LaunchedEffect
            when(miniGuidedContinuation(ticket,truck,readBranch,vehicleAlias,SystemClock.elapsedRealtime(),
                foreground,guidedExternalPrompt,tab,step,guidedPage,advanced,scanReady,selectedAddress,guidedContinuationBlocked)){
                MiniGuidedReadContinuation.CANCEL->cancelGuidedRead("Чтение не началось. Повторите попытку.")
                MiniGuidedReadContinuation.WAIT->Unit
                MiniGuidedReadContinuation.RETURN_TO_REVIEW->{step=MiniMobileStep.VEHICLE}
                MiniGuidedReadContinuation.READ_ONCE->{
                    // Consume before calling the existing guarded path; no retry on recomposition.
                    if(ticket.consume()){
                        guidedPendingRead=null;guidedExternalPrompt=false;guidedReturnFromAdapter=false;guidedReadMessage=""
                        readOrSpecify(fromCard=true)
                    }else cancelGuidedRead("Чтение уже запрошено. Повторите попытку.")
                }
            }
        }
        LaunchedEffect(guidedPendingRead){
            val ticket=guidedPendingRead?:return@LaunchedEffect
            delay((180_001L-(SystemClock.elapsedRealtime()-ticket.confirmedAtMs)).coerceAtLeast(1L))
            if(guidedPendingRead==ticket)cancelGuidedRead("Время подключения истекло. Повторите чтение.")
        }
        // Keep the guided flow outside the already large root Compose method.
        val manualOemContent:@Composable ()->Unit={
            if(truck!=null && manualAccess && readBranch==MiniReadBranch.OEM && ActrosGmRead.offered(truck)){
                val free=foreground && !busy && !scan.running && !journalExporting && !parameterRecording &&
                    !lastVehicleSaving && !journalClearConfirm && request==null && guidedPendingRead==null
                ActrosGmPanel(truck,vehicleAlias,selectedAddress,free,scanReady,gmState,status,
                    connect={if(free){guidedReturnFromAdapter=!advanced;step=MiniMobileStep.ADAPTER}},
                    cancel={if(busy && gmState.running)cancelProbe()},
                    read={job->
                        if(free && scanReady && selectedAddress!=null && manualAllowed() && job.truck==truck)
                            runProbe("mp3snapshot",mp=job,selection=truck,selectionEvents=job.events())
                    })
            }
            if(truck!=null && truck.make=="Mercedes-Benz" && manualAccess && readBranch==MiniReadBranch.OEM){
                val free=foreground && !busy && !scan.running && !journalExporting && !parameterRecording &&
                    !lastVehicleSaving && !journalClearConfirm && request==null && guidedPendingRead==null
                MercedesCanPanel(truck,vehicleAlias,selectedAddress,free,scanReady,busy && lastMode=="mbCan",status,
                    mbCanResults.visible(truck,vehicleAlias,selectedAddress),
                    sample={path->mbCanResults.reference(truck,vehicleAlias,selectedAddress,path)},
                    connect={if(free){guidedReturnFromAdapter=!advanced;step=MiniMobileStep.ADAPTER}},
                    cancel={if(busy && lastMode=="mbCan")cancelProbe()},
                    read={req->
                        if(free && scanReady && selectedAddress!=null && manualAllowed() && req.truck==truck)
                            runProbe("mbCan",selection=truck,selectionEvents=req.events(),mbCan=req)
                    })
            }
            if(truck!=null && truck.make=="Volvo" && manualAccess && readBranch==MiniReadBranch.OEM){
                val free=foreground && !busy && !scan.running && !journalExporting && !parameterRecording &&
                    !lastVehicleSaving && !journalClearConfirm && request==null && guidedPendingRead==null
                MiniVolvoPanel(truck,vehicleAlias,selectedAddress,free,scanReady,busy && lastMode=="volvo",status,
                    volvoResults.visible(truck,vehicleAlias,selectedAddress),
                    connect={if(free){guidedReturnFromAdapter=!advanced;step=MiniMobileStep.ADAPTER}},
                    cancel={if(busy && lastMode=="volvo")cancelProbe()},
                    network=if(MiniConnectionCatalog.plan(truck).sae==null)null else ({
                        if(free && scanReady && manualAllowed()){
                            readBranch=MiniReadBranch.NETWORK
                            openSelectedNetwork(truck,TruckReadChoice.automatic)
                        }
                    }),
                    read={req->
                        if(free && scanReady && selectedAddress!=null && manualAllowed() && req.truck==truck)
                            runProbe("volvo",selection=truck,selectionEvents=req.events(),volvo=req)
                    })
            }
        }
        val guidedContent:@Composable ()->Unit={
            if(tab==MiniMobileTab.DIAGNOSTICS && step==MiniMobileStep.VEHICLE && !advanced &&
                guidedPage!=MiniGuidedPage.DETAILS && !genericOpen && !j1939PilotConfirm && variant==null &&
                ninePin==null && !chooseBus && !chooseLine && scan.networkChoice==null){
                val navigationReady=!busy&&!scan.running&&!journalExporting&&!parameterRecording&&!lastVehicleSaving&&!journalClearConfirm&&request==null&&guidedPendingRead==null
                val exactResult=truck!=null && truck==lastSelectedRead && lastReadAlias==vehicleAlias.trim() &&
                    lastReadBranch==readBranch && !lastGenericRead
                if(driver.page!=MiniSearchPage.MANUAL || !manualAccess){
                    MiniSearchDialog(driver,manualAccess,navigationReady && foreground,scanReady,selectedAddress,exit={
                        val destination=guidedReturnTab
                        guidedReturnTab=null;step=MiniMobileStep.ADAPTER
                        if(destination!=null)tab=destination
                    },connect={
                        if(navigationReady){guidedReturnFromAdapter=true;step=MiniMobileStep.ADAPTER}
                    },cancel={cancelProbe()},openVolvo={selection->
                        if(driver.openVolvo(selection,manualAllowed(),navigationReady && foreground &&
                            !guidedContinuationBlocked && guidedPendingRead==null &&
                            tab==MiniMobileTab.DIAGNOSTICS && step==MiniMobileStep.VEHICLE && !advanced)){
                            obdScreen.close()
                            ownerAction("MODE_"+MiniReadBranch.OEM.name)
                            readBranch=MiniReadBranch.OEM
                            kind=VehicleKind.TRUCK;makerName=selection.make;family=selection.model;readYear=selection.year
                            trailerMakerName=null;trailerModel=null;vehicleAlias="";system=TruckSystem.UNKNOWN
                            yearStart=null;showVehicleReads=false;guidedResume=false;guidedReadMessage=""
                            guidedReturnFromAdapter=false;guidedExternalPrompt=false;guidedResultFromMore=false
                            blocksFromReview=false;guidedPage=MiniGuidedPage.REVIEW
                        }
                    },begin={plan,extra->beginDriver(plan,extra)})
                }else if(obdScreen.visible){
                    MiniObdCanDialog(obdScreen,navigationReady && foreground,scanReady,selectedAddress,
                        busy && lastMode=="obdCan",connect={
                            obdScreen.close()
                            guidedReturnFromAdapter=true
                            step=MiniMobileStep.ADAPTER
                        },cancel={cancelProbe()}){profile->
                        if(navigationReady && genericAdapterReady() && obdScreen.accepts(profile) &&
                            (obdScreen.source==null || obdScreen.source==truck)){
                            runProbe("obdCan",obd=profile,selectionEvents=profile.events())
                        }
                    }
                }else MiniGuidedClientFlow(guidedPage,readBranch,truck,guidedResume,navigationReady,scanReady,
                    exactResult&&lastSelectedReport.isNotBlank(),s6Ready&&request==null,guidedReadMessage,
                    busy&&lastMode in setOf("knorrTebs","wabcoTebs"),status,
                    lastReport.takeIf{lastMode in setOf("knorrTebs","wabcoTebs")&&it.startsWith(trailerLabel(lastMode)+"\n")}.orEmpty(),selectedAddress,
                    busy&&!lastGenericRead,status,lastSelectedReport.takeIf{exactResult}.orEmpty(),
                    close={driver.home();guidedPage=MiniGuidedPage.MODE},back={previousStep()},
                    mode={choice->
                        if(navigationReady){
                            ownerAction("MODE_"+choice.name);readBranch=choice;guidedResume=false;guidedReadMessage="";guidedResultFromMore=false
                            kind=VehicleKind.TRUCK;makerName=null;family=null;readYear=null;vehicleAlias=""
                            system=TruckSystem.UNKNOWN;yearStart=null;guidedPage=MiniGuidedPage.CHOICE
                        }
                    },truck={guidedResume=false;guidedPage=MiniGuidedPage.CATALOG},
                    trailer={
                        if(readBranch==MiniReadBranch.OEM){
                            kind=VehicleKind.TRAILER;makerName=null;family=null;readYear=null;vehicleAlias=""
                            trailerMakerName=null;trailerModel=null;system=TruckSystem.UNKNOWN
                            guidedPage=MiniGuidedPage.TRAILER
                        }
                    },generic={if(readBranch==MiniReadBranch.NETWORK)openGenericNetwork()},
                    select={selection->
                        if(navigationReady && readBranch in miniGuidedModes()){
                            kind=VehicleKind.TRUCK;makerName=selection.make;family=selection.model;readYear=selection.year
                            trailerMakerName=null;trailerModel=null;vehicleAlias="";system=TruckSystem.UNKNOWN
                            yearStart=null;showVehicleReads=false;guidedResume=false;guidedReadMessage="";guidedResultFromMore=false;guidedPage=MiniGuidedPage.REVIEW
                        }
                    },read={
                        if(navigationReady&&foreground&&truck!=null&&miniGuidedReadAllowed(readBranch,truck)){
                            guidedReadMessage="";guidedResultFromMore=false
                            if(scanReady)readOrSpecify(fromCard=true)
                            else {
                                val pinned=selectedAddress.takeIf{adapterKind==MiniAdapterKind.AUTOCOM&&selectedAdapterReady()}
                                guidedPendingRead=MiniGuidedReadTicket(truck,readBranch,vehicleAlias.trim(),SystemClock.elapsedRealtime(),pinned)
                                guidedReturnFromAdapter=true;step=MiniMobileStep.ADAPTER
                                // If permission is absent, show only the explicit
                                // permission action in the recovery window. A known
                                // paired adapter is resolved automatically after it.
                                if(adapterKind==MiniAdapterKind.AUTOCOM && allowed())refresh()
                            }
                        }
                    },connect={
                        if(navigationReady){guidedReturnFromAdapter=true;step=MiniMobileStep.ADAPTER}
                    },more={guidedPage=MiniGuidedPage.MORE},blocks={
                        if(readBranch==MiniReadBranch.OEM && navigationReady){
                            blocksFromReview=guidedPage==MiniGuidedPage.REVIEW
                            guidedPage=MiniGuidedPage.BLOCKS
                        }
                    },
                    details={guidedPage=MiniGuidedPage.DETAILS},result={guidedResultFromMore=true;guidedPage=MiniGuidedPage.RESULT},
                    onAddress={profile->if(truck!=null){openMachine(false);startBlock(truck,MiniBlockChoice(profile.catalogSystem,profile))}},
                    onScania={address->readOrSpecify(address)},
                    connectTrailer={action->
                        if(navigationReady && foreground && trailerDraftContext() && !scanReady){
                            trailerReviewAction=null;trailerAdapterDraft=MiniTrailerAdapterDraft(action)
                            guidedReturnFromAdapter=true;step=MiniMobileStep.ADAPTER
                            if(adapterKind==MiniAdapterKind.AUTOCOM && allowed())refresh()
                        }
                    },
                    readTrailer={action->
                        if(navigationReady&&scanReady){
                            if((sppOpened || MiniSppSessionOwner.state.value.phase==MiniSppPhase.CONNECTED) && !disconnectLink("REPLACED"))
                                blockedTrailer("Не удалось завершить предыдущее подключение.",action.mode)
                            else runProbe(action.mode,selectionEvents=listOf(if(action.mode=="wabcoTebs")"WABCO_ISO7638_CONFIRMED" else "KNORR_ISO7638_CONFIRMED")+
                                listOfNotNull(if(action.info)"KNORR_IDENTIFY_ONLY" else null))
                        }
                    },cancel={cancelProbe()},trailerReview=trailerReviewAction,clearTrailerReview={trailerReviewAction=null},
                    obd={vehicle->if(navigationReady && foreground)obdScreen.open(vehicle)},
                    command={plan->
                        if(navigationReady && foreground && manualAllowed() && plan.current()){
                            driver.garage=null;driver.manualPlan=true;driver.tap(MiniTap.COMMAND);driver.select(plan)
                        }
                    },
                    manualOem=manualOemContent,
                    resultBlocks=scan.resultBlocks(exactResult || (guidedPage==MiniGuidedPage.BLOCKS &&
                        scan.sameOemBlock(truck,lastSelectedRead,vehicleAlias,lastReadAlias,readBranch,lastReadBranch,lastGenericRead)),
                        lastSelectedLiveSession,liveSessionId)){
                    if(exactResult && readBranch==MiniReadBranch.NETWORK && miniSelectedNetworkSnapshotVisible(truck,liveVehicle,
                        vehicleAlias,liveVehicleAlias,readBranch,lastReadBranch,lastSelectedLiveSession,liveSessionId,
                        lastGenericRead,snapshots.isNotEmpty()||liveBatches.isNotEmpty(),exactScope=true))
                        J1939SnapshotPanel(snapshots,liveBatches,busy&&!lastGenericRead&&lastMode=="j1939pilot",liveSessionId)
                }
            }
        }
        guidedContent()
        if(catalogOpen && truck!=null && foreground && readBranch==MiniReadBranch.OEM && !advanced){
            val catalogKey=listOf(truck.make,truck.model,truck.year,vehicleAlias.trim(),selectedAddress).joinToString("|")
            val choices=MiniConnectionCatalog.choices(truck)
            CdpCatalogDialog(truck.label,catalogKey,choices,s6Ready && request==null,scanReady,
                busy && lastMode=="btBench" && fieldKey==catalogKey,
                btBenchReport.takeIf{fieldKey==catalogKey}.orEmpty(),{catalogOpen=false},{cancelProbe()}){profile,pair->
                if(s6Ready && request==null && profile in MiniConnectionCatalog.choices(truck)){
                    fieldKey=catalogKey
                    runProbe("btBench",btBench=profile,selectionEvents=CdpFieldRead.events(profile,pair))
                }
            }
        }
        val technicalVehicleContent:@Composable ()->Unit={
        Text(if(advanced)"Выберите технику" else "Настройки подключения",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
        if(kind==VehicleKind.TRUCK && !advanced){
            MiniReadBranchPicker(readBranch,!busy&&!scan.running&&!journalExporting&&!parameterRecording&&!lastVehicleSaving&&yearStart==null,
                onGeneric={openGenericNetwork()}){next->
                ownerAction("MODE_"+next.name)
                if(next==MiniReadBranch.AUTO){readBranch=next;system=TruckSystem.UNKNOWN;yearStart=null}
                else branchCatalog=next
            }
        }
        branchCatalog?.let{chosen->
            MiniReadCatalog(chosen,close={branchCatalog=null},onGeneric={openGenericNetwork()}){selection->
                if(!busy && !scan.running && !journalExporting && !parameterRecording && !lastVehicleSaving){
                    readBranch=chosen;makerName=selection.make;family=selection.model;readYear=selection.year
                    vehicleAlias="";system=TruckSystem.UNKNOWN;yearStart=null;showVehicleReads=false
                }
                branchCatalog=null
            }
        }
        if(kind==VehicleKind.TRUCK){
            FilledTonalButton(onClick={quickTruck=true},enabled=!busy&&!lastVehicleSaving,
                modifier=Modifier.fillMaxWidth().heightIn(min=50.dp)){Text("Найти грузовик по модели")}
            if(quickTruck) MiniSelectionDialog("Поиск грузовика",MiniTruckPick.picker,
                MiniTruckPick.picker.firstOrNull{it.make==makerName && it.model==family},{it.title},
                onSelect={pick->
                    if(pick.make!=makerName || pick.model!=family){
                        makerName=pick.make;family=pick.model;vehicleAlias="";system=TruckSystem.UNKNOWN
                        readYear=null;showVehicleReads=false
                    }
                    quickTruck=false
                },onClose={quickTruck=false})
        }
        lastVehicle?.let{previous->
            val canRestore=MiniTruckPicker.canRestore(previous)
            OutlinedCard(Modifier.fillMaxWidth()){
                Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                    Text("Последний выбор",style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.Bold)
                    Text(listOfNotNull(previous.maker,previous.model,previous.year?.toString()).joinToString(" · ")+(if(previous.localAlias.isNotBlank())" · "+previous.localAlias else ""))
                    Text(if(canRestore)"Проверьте, что сейчас подключена та же машина." else
                        "Этот сохранённый выбор вне грузового меню. Выберите другую машину.",style=MaterialTheme.typography.bodySmall)
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        OutlinedButton(onClick={
                            kind=previous.kind;system=TruckSystem.UNKNOWN;readYear=previous.year.takeIf{canRestore}
                            if(kind==VehicleKind.TRUCK){
                                makerName=previous.maker.takeIf{canRestore};family=previous.model.takeIf{canRestore}
                                vehicleAlias=if(canRestore)previous.localAlias else ""
                                trailerMakerName=null;trailerModel=null
                                if(!canRestore){yearStart=null;makerMenu=true}
                            }else{
                                trailerMakerName=previous.maker;trailerModel=previous.model
                                makerName=null;family=null;vehicleAlias=""
                            }
                        },enabled=!busy&&!lastVehicleSaving,modifier=Modifier.weight(1f)){Text(if(canRestore)"Выбрать" else "Выбрать марку")}
                        TextButton(onClick={
                            lastVehicleSaving=true
                            journalScope.launch{try{
                                val ok=withContext(Dispatchers.IO){lastVehicleStore.clear()}
                                if(ok){lastVehicle=null;lastVehicleMessage=""}
                                else lastVehicleMessage="Не удалось забыть последнюю машину."
                            }finally{lastVehicleSaving=false}}
                        },enabled=!busy&&!lastVehicleSaving){Text("Забыть")}
                    }
                }
            }
        }
        if(lastVehicleMessage.isNotEmpty())Text(lastVehicleMessage,style=MaterialTheme.typography.bodySmall)
        MiniVehicleTiles(kind,!busy&&!lastVehicleSaving){option->
            if(kind!=option){kind=option;readYear=null;makerName=null;family=null;system=TruckSystem.UNKNOWN;vehicleAlias=""}
        }
        if (kind == VehicleKind.TRUCK) {
            OutlinedCard(Modifier.fillMaxWidth()){
                Column(Modifier.fillMaxWidth().padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                    Text("1. Марка грузовика",style=MaterialTheme.typography.labelLarge,fontWeight=FontWeight.SemiBold)
                    OutlinedButton(onClick={makerMenu=true},enabled=!busy&&!lastVehicleSaving,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text(maker?.maker ?: "Выбрать марку")
                    }
                    if(makerMenu){
                        val options=if(readBranch==MiniReadBranch.OEM && !advanced)MiniTruckPicker.candidates.sortedByDescending{MiniOemCoverageIndex.hasMake(it.maker)} else MiniTruckPicker.candidates
                        MiniSelectionDialog("Марка грузовика",options,options.firstOrNull{it.maker==makerName},{item->
                            item.maker+if(readBranch==MiniReadBranch.OEM && !advanced && MiniOemCoverageIndex.hasMake(item.maker))" · есть чтение" else ""
                        },
                        onSelect={item->
                            if(makerName!=item.maker){makerName=item.maker;readYear=null;family=null;system=TruckSystem.UNKNOWN;vehicleAlias=""}
                            makerMenu=false
                        },onClose={makerMenu=false})
                    }
                    Text("2. Серия / модель",style=MaterialTheme.typography.labelLarge,fontWeight=FontWeight.SemiBold)
                    val series=remember(maker,family){maker?.let{MiniVehicleSeriesCatalog.groupFor(it.maker,it.families,family)}}
                    OutlinedButton(onClick={familyMenu=true},enabled=!busy&&!lastVehicleSaving&&maker!=null,
                        modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text(series?.title ?: family ?: if(maker==null)"Сначала выберите марку" else "Выбрать семейство")
                    }
                    if(family!=null && series?.title!=family)Text("Комплектация: $family",style=MaterialTheme.typography.bodySmall)
                    maker?.let{item->
                        if(familyMenu)MiniSeriesSelectionDialog(MiniTruckPicker.visibleCandidate(item),if(advanced)MiniReadBranch.AUTO else readBranch,
                            showTechnicalChannels=advanced,initialModel=family,initialYear=readYear,onClose={familyMenu=false}){model,year->
                            if(family!=model || readYear!=year){family=model;readYear=year;system=TruckSystem.UNKNOWN;vehicleAlias="";showVehicleReads=false}
                            yearStart=null;familyMenu=false
                        }
                    }
                    Text("3. Год выпуска",style=MaterialTheme.typography.labelLarge,fontWeight=FontWeight.SemiBold)
                    OutlinedButton(onClick={yearPicker=true},enabled=!busy&&!lastVehicleSaving&&family!=null,
                        modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text(readYear?.toString() ?: "Выбрать год")
                    }
                    if(yearPicker)maker?.let{item->
                        MiniSeriesSelectionDialog(item,if(advanced)MiniReadBranch.AUTO else readBranch,
                            showTechnicalChannels=advanced,initialModel=family,initialYear=readYear,startAtYear=true,onClose={yearPicker=false}){model,year->
                            if(family!=model || readYear!=year){family=model;readYear=year;system=TruckSystem.UNKNOWN;vehicleAlias="";showVehicleReads=false}
                            yearStart=null;yearPicker=false
                        }
                    }
                }
            }
            MiniVehicleReadInstruction(!advanced && family!=null,readYear!=null)
            if(advanced){
            if(truck!=null)MiniTechnicalInfo(truck,!busy&&!lastVehicleSaving)
            if(truck?.addressedProfiles()?.isNotEmpty()==true){
                OutlinedButton(onClick={mpChoice=null;mpCheckOnly=false;mpPicker=true},enabled=!journalExporting&&!parameterRecording,modifier=Modifier.fillMaxWidth()){Text("Actros MP3 · параметры Bluetooth")}
            }
            if(truck!=null && truck.make=="Scania" && manualRead!=null){
                OutlinedButton(onClick={openSelectedNetwork(truck,manualRead,ExtraSnapshot.SCANIA)},
                    enabled=scanReady&&!busy&&!journalExporting&&!parameterRecording,modifier=Modifier.fillMaxWidth()){
                    Text("Scania EMS S8 · параметры Bluetooth")
                }
            }
            if(manualRead!=null){
                WorkshopDisclosure("Прямое чтение и разъёмы",showVehicleReads,!busy&&!lastVehicleSaving&&!journalExporting){showVehicleReads=!showVehicleReads}
            }
            if(showVehicleReads) manualRead?.let { choice ->
                Text(choice.label,fontWeight=FontWeight.Bold)
                Text(if(choice.references.isEmpty()) "Для этой модели нет точного совпадения в справочнике K-Line."
                    else "Справочные разъёмы K-Line · применимость нужно сверить\n"+choice.references.joinToString("\n"),
                    style=MaterialTheme.typography.bodySmall)
                choice.limitation?.let { Text(it,style=MaterialTheme.typography.bodySmall) }
                Text("Опрос J1939 собирает ответы всей сети. Марка и год не определяют контакты и скорость.",style=MaterialTheme.typography.bodySmall)
                val ready=adapterKind==MiniAdapterKind.AUTOCOM && allowed() && bluetoothHealth==MiniBluetoothHealth.READY &&
                    selectedAdapterReady()
                if(!ready) Text("Для чтения выберите Autocom на шаге подключения.")
                val profiles=AddressedVehicle.fieldProfiles(makerName,family,readYear)
                if(scaniaAvailable){
                    ScaniaSimpleMode(!busy && !lastVehicleSaving && !journalExporting){
                        advanced=false
                        scan.focus=null
                    }
                }else if(profiles.isEmpty()){
                    Text("Для выбранной модели и года адресный профиль Bluetooth не подтверждён.",style=MaterialTheme.typography.bodySmall)
                    OutlinedButton(onClick={
                        val selectedMake = makerName ?: return@OutlinedButton
                        val selectedFamily = family ?: return@OutlinedButton
                        val selectedYear = readYear ?: return@OutlinedButton
                        val selection = MiniSelectedRead.truck(kind,maker,selectedFamily,selectedYear,null) ?: return@OutlinedButton
                        journalExporting = true
                        journalScope.launch {
                            try {
                                val saved = withContext(Dispatchers.IO) {
                                    runCatching {
                                        journal.recordUnsupportedSelection(selectedMake, selectedFamily, selectedYear,
                                            selection.journalSystem, System.currentTimeMillis()) { SystemClock.elapsedRealtime() }
                                    }.getOrDefault(false)
                                }
                                journalRevision++
                                journalMessage = if(saved) "Ограничение записано. Запрос в блок не отправлялся."
                                    else "Не удалось записать ограничение в журнал."
                            } finally { journalExporting = false }
                        }
                    },enabled=!busy&&!lastVehicleSaving&&!journalExporting&&!parameterRecording,
                        modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text("Записать ограничение в журнал")
                    }
                    if(journalMessage.isNotBlank())Text(journalMessage,style=MaterialTheme.typography.bodySmall)
                    if(makerName=="Mercedes-Benz" && family in listOf("Actros","Actros 3") && (readYear ?: 0) in AddressedVehicle.mp3Years)
                        Text("Если это MP3, выберите «Actros MP3» в списке семейств.")
                }else if(sppOpened || ownedLink.phase==MiniSppPhase.CONNECTED){
                    OutlinedButton(onClick={disconnectLink()},enabled=!busy&&!journalExporting&&!parameterRecording){
                        Text("Освободить соединение для адресного опроса")
                    }
                }else{
                    OutlinedButton(onClick={
                        faultSelection=truck
                        faultChoice=null
                        faultConfirmed=false
                        faultBatch=false
                        faultVehicle=profiles.first().vehicle
                    },enabled=ready&&!busy&&!lastVehicleSaving&&!journalExporting&&!parameterRecording&&ownedLink.phase!=MiniSppPhase.CONNECTING,
                        modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        val readable=profiles.count{it.canReadList}
                        val checks=profiles.size-readable
                        Text("Адресное чтение ошибок · блоков "+readable+
                            (if(checks>0)"\nТолько связь · блоков "+checks else ""))
                    }
                }
                Button(onClick={
                    MiniSelectedRead.truck(kind,maker,family,readYear,null)?.let{openSelectedNetwork(it,choice)}
                },enabled=ready&&!busy&&!lastVehicleSaving&&!journalExporting&&!parameterRecording&&ownedLink.phase!=MiniSppPhase.CONNECTING,
                    modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text("Прочитать ошибки по общей сети")}
            }
            OutlinedTextField(vehicleAlias,{if(!lastVehicleSaving && it.length<=48 && it.none{c->c.isISOControl()||c=='|'})vehicleAlias=it},singleLine=true,label={Text("Локальный ID машины (не VIN)")},modifier=Modifier.fillMaxWidth())
            Text("Для истории укажите своё обозначение, например «Тягач 1». Не вводите VIN или госномер.",style=MaterialTheme.typography.bodySmall)
            Text("Список систем справочный. Совместимость с ЭБУ пока не подтверждена.",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            OutlinedCard(Modifier.fillMaxWidth()){
                Column(Modifier.fillMaxWidth().padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    Text("Марка прицепа / полуприцепа",fontWeight=FontWeight.Bold)
                    OutlinedButton(onClick={trailerMakerMenu=true},enabled=!busy&&!lastVehicleSaving,modifier=Modifier.fillMaxWidth()){
                        Text(trailerMaker?.maker ?: "Выбрать марку")
                    }
                    if(trailerMakerMenu)MiniSelectionDialog("Марка прицепа",MiniTrailerModelCatalog.makes,trailerMaker,{it.maker},
                        onSelect={item->if(trailerMaker!=item){trailerMakerName=item.maker;trailerModel=null};trailerMakerMenu=false},onClose={trailerMakerMenu=false})
                    OutlinedButton(onClick={trailerModelMenu=true},enabled=!busy&&!lastVehicleSaving&&trailerMaker!=null,modifier=Modifier.fillMaxWidth()){
                        Text(trailerModel ?: "Выбрать модель / семейство")
                    }
                    trailerMaker?.let{item->
                        if(trailerModelMenu)MiniSelectionDialog("Модель прицепа",item.models,trailerModel,{it},
                            onSelect={trailerModel=it;trailerModelMenu=false},onClose={trailerModelMenu=false})
                    }
                    TextButton(onClick={trailerMakerName=null;trailerModel=null},enabled=!busy){Text("Не в базе / без выбора")}
                    Text("Выбор необязателен. ABS/EBS определяется отдельно по блоку, а не по марке прицепа.",style=MaterialTheme.typography.bodySmall)
                }
            }
            Text("ISO 7638 — через проверенный интерфейс ISO 11992; боковой / прямой разъём — только по подтверждённому профилю выбранного адаптера.")
            if(!advanced){
                val available=foreground && !busy && !lastVehicleSaving && !journalExporting &&
                    !parameterRecording && !journalClearConfirm && !scan.running
                SorlTrailerPanel(available)
                val fieldVehicleKey="ISO7638|$trailerMakerName|$trailerModel|$selectedAddress"
                CdpFieldPanel(fieldVehicleKey,MiniConnectionCatalog.trailers,available,scanReady,
                    busy && lastMode=="btBench" && fieldKey==fieldVehicleKey,btBenchReport.takeIf{fieldKey==fieldVehicleKey}.orEmpty(),{cancelProbe()}){profile,pair->
                    fieldKey=fieldVehicleKey
                    runProbe("btBench",btBench=profile,selectionEvents=CdpFieldRead.events(profile,pair))
                }
                CdpBtBenchPanel(CdpBtBenchProfile.trailers,available,scanReady,btBenchReport.takeIf{fieldKey.isEmpty() && btBenchLastProfile in CdpBtBenchProfile.trailers}.orEmpty(),
                    busy && lastMode=="btBench" && fieldKey.isEmpty(),{cancelProbe()}){profile->
                    if((sppOpened || MiniSppSessionOwner.state.value.phase==MiniSppPhase.CONNECTED) && !disconnectLink("REPLACED"))
                        btBenchReport="Не удалось завершить предыдущее подключение. Запросы не отправлены."
                    else runProbe("btBench",btBench=profile,selectionEvents=listOf("BT_BENCH_ISOLATED_CONFIRMED","BT_BENCH_PROFILE_"+profile.name))
                }
                for(actionId in listOf("knorrTebs","knorrInfo","wabcoTebs")){
                    val info=actionId=="knorrInfo"
                    val mode=if(info)"knorrTebs" else actionId
                    val wabco=mode=="wabcoTebs"
                    val label=trailerLabel(mode)
                    val action=if(info)"Прочитать идентификатор" else if(wabco)"Проверить связь" else "Читать прицеп"
                    var confirm by remember(available,selected,actionId,scanReady){mutableStateOf(false)}
                    Button(enabled=available,onClick={
                        if(scanReady)confirm=true else blockedTrailer("Проверьте выбранный Autocom и Bluetooth.",mode)
                    },modifier=Modifier.fillMaxWidth()){Text(action+" · "+if(wabco)"WABCO TEBS E" else "Knorr TEBS")}
                    if(confirm && available && scanReady)AlertDialog(onDismissRequest={confirm=false},
                        title={Text(label)},
                        text={Text("Подтвердите выбранный блок и совместимый адаптер ISO 7638 для ISO 11992. "+
                            (if(info)"Только идентификатор, без запроса ошибок. " else if(wabco)"Только связь и запись ответа в журнал. Ошибки не считываются. " else "Только чтение. ")+miniReadSafety)},
                        confirmButton={Button(onClick={
                            if(confirm && available && scanReady){
                                confirm=false
                                if((sppOpened || MiniSppSessionOwner.state.value.phase==MiniSppPhase.CONNECTED) && !disconnectLink("REPLACED"))
                                    blockedTrailer("Не удалось завершить предыдущее подключение.",mode)
                                else runProbe(mode,selectionEvents=listOf(if(wabco)"WABCO_ISO7638_CONFIRMED" else "KNORR_ISO7638_CONFIRMED")+listOfNotNull(if(info)"KNORR_IDENTIFY_ONLY" else null))
                            }
                        }){Text(action)}},
                        dismissButton={TextButton(onClick={confirm=false}){Text("Отмена")}})
                }
                if(lastMode in setOf("knorrTebs","wabcoTebs") && busy){
                    Text(status)
                    LinearProgressIndicator(Modifier.fillMaxWidth())
                    OutlinedButton(onClick={cancelProbe()},modifier=Modifier.fillMaxWidth()){Text("Остановить чтение")}
                }
                if(lastMode in setOf("knorrTebs","wabcoTebs") && !busy && lastReport.startsWith(trailerLabel(lastMode)+"\n"))
                    DiagnosticReportText(lastReport)
            }
            OutlinedButton(onClick = { demo = true }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                Text("База прицепов и демо-диагностика")
            }
        }
        if(kind==VehicleKind.TRUCK){
            if(truck!=null && !advanced && readBranch!=MiniReadBranch.OEM && scan.routes.isEmpty() && truck.addressedProfiles().isEmpty()){
                val alternative=MiniIncompleteProfiles.alternative(truck)
                if(alternative!=null){
                    Text(alternative.note,style=MaterialTheme.typography.bodySmall)
                    OutlinedButton(onClick={
                        family=alternative.label
                        yearStart=null
                        system=TruckSystem.UNKNOWN
                    },enabled=!busy && !scan.running && !lastVehicleSaving && request==null){
                        Text("Выбрать "+alternative.label)
                    }
                }else if(!s6 && card==null && MiniVariantChoice.offer(truck,false)==null){
                    MiniIncompleteProfiles.coverage(truck.make)?.let{Text(it,style=MaterialTheme.typography.bodySmall)}
                }
            }
            if(truck!=null && !advanced && readBranch!=MiniReadBranch.OEM)MiniIncompleteProfiles.exact(truck)?.let{
                Text(it.note,fontWeight=FontWeight.Bold)
            }
            if(card!=null){
                Text(if(networkHint.isNotEmpty())"Повторить успешное подключение" else
                    if(truck?.make=="Shacman")"X6000 · шлюз и коробка передач" else "Подключение по комплектации",
                    fontWeight=FontWeight.Bold)
                if(truck?.make=="Shacman" && networkHint.isEmpty())
                    Text("Только для варианта с J1939 на обеих сетях. CAN-H на 6 и 3, CAN-L на 14 и 11. Проверяется общий список ошибок, доступ через шлюз зависит от комплектации.")
                Text(card.vehicleCheck+"\n"+card.cableCheck,style=MaterialTheme.typography.bodySmall)
                Row(verticalAlignment=Alignment.CenterVertically){
                    Checkbox(checked=equipped,onCheckedChange={equipped=it},enabled=request==null)
                    Text("Машина и кабель соответствуют этой схеме")
                }
            }
            val generalAllowed=advanced || readBranch==MiniReadBranch.AUTO || truck?.let{v->
                if(readBranch==MiniReadBranch.OEM)MiniConnectionCatalog.oem(v)
                else MiniConnectionCatalog.network(v)
            }==true
            // The chosen vehicle identity stays next to the read action even
            // when the model selector has scrolled out of view.
            if(truck!=null && !advanced){
                Text(listOf(truck.make,truck.model,truck.year.toString()).joinToString(" · "),
                    fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleSmall)
            }
            Button(onClick={readOrSpecify(fromCard=true)},enabled=generalAllowed&&request==null&&truck!=null&&!busy&&!lastVehicleSaving&&!journalExporting,
                modifier=Modifier.fillMaxWidth().heightIn(min=54.dp)){Text(if(advanced)"Инструменты диагностики" else "Читать машину")}
            MiniVehicleCivilReference(makerName,family)
            if(advanced || guidedPage==MiniGuidedPage.DETAILS)manualOemContent()
            if(truck!=null && !advanced && readBranch==MiniReadBranch.OEM){
                MiniConnectionCatalog.selected(truck).forEach { route->
                    val note=MiniChannelEvidence.note(route.profile)
                    if(note.isNotBlank())Text(route.profile.title+" · "+note,style=MaterialTheme.typography.bodySmall)
                }
            }
            if(truck!=null && !advanced){
                val direct=truck.addressedProfiles().count{it.canReadList}
                if(direct>0 && readBranch!=MiniReadBranch.NETWORK) Text("Actros MP3 · пробное чтение после опознавания. Для адресов 07 и 98 доступна отдельная проверка связи.")
                val generic=!s6 && direct==0 && scan.routes.isEmpty() &&
                    !MiniNinePinRead.canSpecifyBus(truck,false) && MiniNinePinRead.offer(truck,false)==null && MiniVariantChoice.offer(truck,false)==null
                val access=when {
                    readBranch==MiniReadBranch.OEM && MiniConnectionCatalog.fieldOnly(truck) -> "Доступна проверка отдельных блоков по выбранной машине."
                    readBranch==MiniReadBranch.OEM && !s6 && direct==0 -> "Фирменный профиль пока не привязан. Доступные данные сохраняются в каталоге; сетевой опрос автоматически не запускается."
                    readBranch==MiniReadBranch.NETWORK && MiniSelectedSae.scania(truck) -> "SAE J1939 · эксперимент. Подтвердите схему и кабель; ответы ЭБУ пока не проверены."
                    readBranch==MiniReadBranch.NETWORK && direct>0 && scan.routes.isEmpty() -> "Отдельный маршрут J1939 для этой комплектации не подтверждён."
                    card!=null && equipped -> "Автоматический опрос · сетей: "+card.lineCount
                    card!=null -> "Подтвердите схему выше или выберите другое подключение."
                    s6 -> "Scania · до ${ScaniaS6.trucks().size} адресов · пробное чтение"
                    direct>0 && readBranch!=MiniReadBranch.NETWORK -> "Адресное чтение · блоков: $direct"
                    MiniFirstRead.matches(truck) -> "Пробное чтение. Только для штатного OBD J1939 с прямым кабелем CDP+."
                    scan.routes.isNotEmpty() -> "Автоматический опрос · сетей: "+scan.routes.size
                    MiniFirstRead.hasVariant(truck) -> "Для штатного OBD J1939 выберите в моделях вариант с прямым подключением."
                    MiniNinePinRead.canSpecifyBus(truck,false) -> "Для этой комплектации требуется проверка подключения."
                    !generic -> "Сетевое чтение после проверки комплектации и кабеля"
                    else -> "Подключение не определено. При нажатии Mini запишет причину в журнал без отправки запросов."
                }
                Text(access,style=MaterialTheme.typography.bodySmall)
                if(readBranch!=MiniReadBranch.OEM && connectionPlan?.sae!=null){
                    OutlinedButton(onClick={openSelectedNetwork(truck,TruckReadChoice.automatic)},
                        enabled=foreground && scanReady && !busy && !scan.running && !journalExporting && !parameterRecording && !lastVehicleSaving && request==null,
                        modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text(truck.make+" · SAE J1939 отдельно")
                    }
                    Text("Фирменное чтение и SAE J1939 независимы. Для SAE выберите только подтверждённый по документации маршрут; фирменный профиль не переносится.",style=MaterialTheme.typography.bodySmall)
                    if(MiniSelectedSae.showResult(truck,lastSelectedRead,vehicleAlias,lastReadAlias,lastReadBranch,lastMode,lastGenericRead)){
                        OutlinedCard(Modifier.fillMaxWidth()){
                            Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                                Text(truck.make+" · отдельный результат SAE J1939",fontWeight=FontWeight.Bold)
                                if(busy){Text(status);LinearProgressIndicator(Modifier.fillMaxWidth());OutlinedButton(onClick={cancelProbe()}){Text("Остановить SAE")}}
                                else if(lastSelectedReport.isNotBlank())DiagnosticReportText(lastSelectedReport)
                            }
                        }
                    }
                }
                val fieldVehicleKey=listOf(truck.make,truck.model,truck.year,vehicleAlias.trim(),selectedAddress).joinToString("|")
                if(readBranch==MiniReadBranch.OEM)CdpFieldPanel(fieldVehicleKey,MiniConnectionCatalog.choices(truck),foreground && !busy && !scan.running && !journalExporting && !parameterRecording && !journalClearConfirm && !lastVehicleSaving,scanReady,
                    busy && lastMode=="btBench" && fieldKey==fieldVehicleKey,btBenchReport.takeIf{fieldKey==fieldVehicleKey}.orEmpty(),{cancelProbe()}){profile,pair->
                    fieldKey=fieldVehicleKey
                    runProbe("btBench",btBench=profile,selectionEvents=CdpFieldRead.events(profile,pair))
                }
                CdpBtBenchPanel(CdpBtBenchProfile.forTruck(truck.make,truck.model,truck.year),foreground && !busy && !scan.running && !journalExporting && !parameterRecording && !journalClearConfirm && !lastVehicleSaving,scanReady,btBenchReport.takeIf{fieldKey.isEmpty() && btBenchLastProfile in CdpBtBenchProfile.forTruck(truck.make,truck.model,truck.year)}.orEmpty(),
                    busy && lastMode=="btBench" && fieldKey.isEmpty(),{cancelProbe()}){profile->
                    if((sppOpened || MiniSppSessionOwner.state.value.phase==MiniSppPhase.CONNECTED) && !disconnectLink("REPLACED"))
                        btBenchReport="Не удалось завершить предыдущее подключение. Запросы не отправлены."
                    else runProbe("btBench",btBench=profile,selectionEvents=listOf("BT_BENCH_ISOLATED_CONFIRMED","BT_BENCH_PROFILE_"+profile.name))
                }
                if(readBranch==MiniReadBranch.OEM){
                    val coverage=MiniOemCoverageIndex.status(truck.make,truck.model,truck.year)
                    if(coverage.usable && !s6)Text(coverage.label,style=MaterialTheme.typography.bodySmall)
                    if(!coverage.canReadAll)Text("Общий опрос пока недоступен. Выберите доступный блок.",style=MaterialTheme.typography.bodySmall)
                    else {
                        val shared=MiniSharedEcuCandidates.forModel(truck.make,truck.model)
                        if(shared.isNotEmpty())Text("Совпадающие семейства ЭБУ по каталогу: "+shared.take(3).joinToString{it.key}+". Требуется привязка маршрута к установленному ЭБУ.",style=MaterialTheme.typography.bodySmall)
                    }
                }
                if(readBranch!=MiniReadBranch.OEM && !s6 && direct==0 && scan.routes.isEmpty()){
                    val bus=MiniNinePinRead.canSpecifyBus(truck,false)
                    if(bus || MiniNinePinRead.availableLines(truck,false).isNotEmpty()){
                        TextButton(onClick={if(bus)chooseBus=true else chooseLine=true},
                            enabled=busReady && request==null && !scan.running){
                            Text("Настроить подключение вручную")
                        }
                    }
                }
                if(readBranch!=MiniReadBranch.OEM && !s6 && truck.addressedProfiles().isEmpty()){
                    Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                        Checkbox(checked=activeOnly,enabled=!busy && !scan.running && request==null,
                            onCheckedChange={activeOnly=it})
                        Text("Только активные ошибки")
                    }
                    if(activeOnly)Text("Архив не запрашивается. Полезно, если при его чтении пропадает связь.")
                }
                if(readBranch==MiniReadBranch.OEM){
                    MiniOemBlockCards(truck,s6Ready && request==null,
                        onAddress={profile->openMachine(false);startBlock(truck,MiniBlockChoice(profile.catalogSystem,profile))},
                        onScania={address->readOrSpecify(address)})
                }else if(scaniaAvailable){
                    ScaniaBlockAction(truck,s6Ready && request==null,scan.routes.isNotEmpty()){readOrSpecify(it)}
                }
                val secondary=if(readBranch!=MiniReadBranch.OEM)MiniNinePinRead.secondary(truck,scan.routes.isNotEmpty()) else null
                if(secondary!=null)OutlinedButton(onClick={ninePin=secondary},
                    enabled=busReady && request==null,modifier=Modifier.fillMaxWidth()){
                    Text("Вторая сеть через отдельный переходник F/G")
                }
            }
        }else Button(onClick={openMachine(false)},enabled=!busy&&!lastVehicleSaving&&MiniMobileFlow.canSelectSystem(kind,maker,family),
            modifier=Modifier.fillMaxWidth()){Text("Выбрать блок")}
            if(advanced){
        TextButton(onClick={vehicleExtras=!vehicleExtras},enabled=!busy&&!lastVehicleSaving,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
            Text(if(vehicleExtras)"Скрыть справочники модели" else "Справочники и поиск ЭБУ")
        }
        if(kind==VehicleKind.TRUCK){
            OutlinedButton(onClick={phoneCatalogOpen=true},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Каталог блоков Autocom")}
            TextButton(onClick={registryCreditsOpen=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                Text("Vehicle data by VehiclesDB (vehiclesdb.com) · CC BY 4.0")
            }
            Text("Включены регистрационные записи категории truck, возможна спецтехника. Название не устанавливает год выпуска и тип ЭБУ.",style=MaterialTheme.typography.bodySmall)
        }
        if(vehicleExtras){
            OutlinedButton(onClick={modelCoverageOpen=true},enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Покрытие диагностики: где есть данные")}
            OutlinedButton(onClick={modelWorkshopOpen=true},enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Техническая база модели")}
            OutlinedButton(onClick={partCatalogOpen=true},enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Поиск ЭБУ по артикулу")}
        }
            }
        }
        if(tab==MiniMobileTab.DIAGNOSTICS && step==MiniMobileStep.VEHICLE && (advanced||guidedPage==MiniGuidedPage.DETAILS))
            technicalVehicleContent()
        val selectedAttempt:@Composable (MiniSelectedRead?)->Unit={selection->
            if(selection!=null&&selection==lastSelectedRead && lastReadAlias==vehicleAlias.trim() && !lastGenericRead &&
                (advanced || lastReadBranch==readBranch || readBranch==MiniReadBranch.AUTO)){
                if(lastReadScope.isNotBlank())Text(lastReadScope,fontWeight=FontWeight.Bold)
                if(busy && !lastGenericRead){
                    Text(status)
                    OutlinedButton(onClick={cancelProbe()},modifier=Modifier.fillMaxWidth()){Text("Отменить чтение")}
                    if(miniSelectedNetworkSnapshotVisible(selection,liveVehicle,vehicleAlias,liveVehicleAlias,
                        readBranch,lastReadBranch,lastSelectedLiveSession,liveSessionId,lastGenericRead,
                        snapshots.isNotEmpty()||liveBatches.isNotEmpty(),exactScope=true))
                        J1939SnapshotPanel(snapshots,liveBatches,lastMode=="j1939pilot",liveSessionId)
                }else if(lastSelectedReport.isNotBlank()){
                    if(miniSelectedNetworkSnapshotVisible(selection,liveVehicle,vehicleAlias,liveVehicleAlias,
                        readBranch,lastReadBranch,lastSelectedLiveSession,liveSessionId,lastGenericRead,
                        snapshots.isNotEmpty()||liveBatches.isNotEmpty(),exactScope=true))
                        J1939SnapshotPanel(snapshots,liveBatches,false,liveSessionId)
                    Text("Результат последней попытки · не активное соединение",fontWeight=FontWeight.Bold)
                    DiagnosticReportText(lastSelectedReport)
                }
            }
        }
        val selectedReadPanel:@Composable ()->Unit={
            if(kind==VehicleKind.TRUCK){
                val scope=if(step in listOf(MiniMobileStep.FUNCTIONS,MiniMobileStep.DETAIL))system else null
                val selection=MiniSelectedRead.truck(kind,maker,family,readYear,scope)
                val ready=adapterKind==MiniAdapterKind.AUTOCOM && allowed() && bluetoothHealth==MiniBluetoothHealth.READY &&
                    selectedAdapterReady()
                val enabled=!busy&&!lastVehicleSaving&&!journalExporting&&!parameterRecording&&!journalClearConfirm&&ownedLink.phase!=MiniSppPhase.CONNECTING
                OutlinedCard(Modifier.fillMaxWidth()){
                    Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                        selectedAttempt(selection)
                        Text("Чтение через Autocom",fontWeight=FontWeight.Bold)
                        if(selection==null){
                            Text("Укажите год выбранного грузовика.")
                            OutlinedButton(onClick={yearPicker=true},enabled=enabled&&family!=null,modifier=Modifier.fillMaxWidth()){
                                Text("Выбрать год")
                            }
                            if(yearPicker) MiniSelectionDialog("Год выпуска",TruckReadChoice.years,readYear,{it.toString()},
                                onSelect={readYear=it;yearPicker=false},onClose={yearPicker=false})
                        }else{
                            Text(selection.label,style=MaterialTheme.typography.bodySmall)
                            val profiles=selection.addressedProfiles()
                            if(profiles.isNotEmpty()){
                                if(sppOpened||ownedLink.phase==MiniSppPhase.CONNECTED){
                                    OutlinedButton(onClick={disconnectLink()},enabled=enabled,modifier=Modifier.fillMaxWidth()){
                                        Text("Освободить соединение для адресного опроса")
                                    }
                                }else{
                                    Button(onClick={
                                        faultSelection=selection
                                        faultChoice=profiles.singleOrNull()
                                        faultConfirmed=false
                                        faultBatch=false
                                        faultVehicle=profiles.first().vehicle
                                    },enabled=enabled&&ready,modifier=Modifier.fillMaxWidth()){
                                        Text(when {
                                            profiles.size>1 -> "Выбрать блок для адресного опроса"
                                            profiles.single().canReadList -> "Читать ошибки блока · "+profiles.single().name
                                            else -> "Только проверка связи · "+profiles.single().name
                                        })
                                    }
                                }
                            }
                            if(scope!=null){
                                var chooseProfile by remember(selection){mutableStateOf(false)}
                                OutlinedButton(onClick={chooseProfile=true},enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                                    Text("Группа параметров · "+ecuGroup.title)
                                }
                                if(chooseProfile)MiniSelectionDialog("Группы J1939",ExtraSnapshot.entries.sortedByDescending{it.sweep},ecuGroup,
                                    {it.title},onSelect={ecuGroup=it;chooseProfile=false},onClose={chooseProfile=false})
                            }
                            Button(onClick={manualRead?.let{openSelectedNetwork(selection,it)}},
                                enabled=enabled&&ready&&manualRead!=null,modifier=Modifier.fillMaxWidth()){
                                Text("Читать ошибки всей сети J1939")
                            }
                            if(scope!=null){
                                OutlinedButton(onClick={manualRead?.let{openSelectedNetwork(selection,it,ecuGroup)}},
                                    enabled=enabled&&ready&&manualRead!=null,modifier=Modifier.fillMaxWidth()){
                                    Text("Ошибки и параметры всей сети J1939")
                                }
                                OutlinedButton(onClick={manualRead?.let{openSelectedNetwork(selection,it,ExtraSnapshot.EXTENDED)}},
                                    enabled=enabled&&ready&&manualRead!=null,modifier=Modifier.fillMaxWidth()){
                                    Text("Расширенный проход · 66 групп J1939")
                                }
                                Text("Группу можно изменить перед запуском. Параметры относятся к ответившим источникам J1939.",style=MaterialTheme.typography.bodySmall)
                            }
                            Text("Только подтверждённые CAN-маршруты. Ответы всей сети, не только выбранного блока. Без стирания.",style=MaterialTheme.typography.bodySmall)
                            if(scaniaAvailable){
                                ScaniaSimpleMode(enabled){
                                    advanced=false
                                    scan.focus=null
                                    step=MiniMobileStep.VEHICLE
                                }
                            }else if(profiles.isEmpty()){
                                Text("Адресное чтение недоступно. Общий опрос сети запускается отдельно.",style=MaterialTheme.typography.bodySmall)
                                OutlinedButton(onClick={
                                    journalExporting=true
                                    journalScope.launch {
                                        try{
                                            val saved=withContext(Dispatchers.IO){
                                                runCatching { journal.recordUnsupportedSelection(selection.make,selection.model,
                                                    selection.year,selection.journalSystem,System.currentTimeMillis()){
                                                    SystemClock.elapsedRealtime()
                                                } }.getOrDefault(false)
                                            }
                                            journalRevision++
                                            lastReadAlias=vehicleAlias.trim()
                                            lastSelectedRead=selection
                                            lastReadBranch=readBranch;lastSelectedLiveSession=null;scan.clearDisplaySession();lastGenericRead=false
                                            lastReadScope="Без опроса"
                                            lastSelectedReport=if(saved) "Ограничение записано. Запрос в блок не отправлялся."
                                                else "Не удалось записать ограничение в журнал."
                                        }finally{journalExporting=false}
                                    }
                                },enabled=enabled&&!sppOpened&&ownedLink.phase!=MiniSppPhase.CONNECTED,modifier=Modifier.fillMaxWidth()){
                                    Text("Записать ограничение в журнал")
                                }
                            }
                        }
                        if(!ready){
                            Text("Для чтения выберите сопряжённый Autocom и разрешите Bluetooth.")
                            // Resolve prerequisites in place. No navigation or automatic vehicle request.
                            val linked=sppOpened || ownedLink.phase==MiniSppPhase.CONNECTED
                            when {
                                linked -> OutlinedButton(onClick={disconnectLink()},enabled=enabled){
                                    Text("Отключить текущий адаптер")
                                }
                                adapterKind!=MiniAdapterKind.AUTOCOM -> OutlinedButton(onClick={adapterPicker=true},enabled=enabled){
                                    Text("Выбрать Autocom / Delphi")
                                }
                                !allowed() -> OutlinedButton(onClick={
                                    permission.launch(arrayOf(Manifest.permission.BLUETOOTH_CONNECT,Manifest.permission.BLUETOOTH_SCAN))
                                },enabled=enabled){Text("Разрешить Bluetooth")}
                                bluetoothHealth!=MiniBluetoothHealth.READY || devices.isEmpty() -> OutlinedButton(onClick={
                                    runCatching{settings.launch(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))}
                                        .onFailure{status="Не удалось открыть настройки Bluetooth"}
                                },enabled=enabled){Text("Настроить Bluetooth")}
                                else -> OutlinedButton(onClick={reconnect=MiniReconnectPolicy();manualPicker=true},enabled=enabled){
                                    Text("Выбрать сопряжённый Autocom")
                                }
                            }
                        }

                    }
                }
            }else{
                Text("Для прицепа нужен подтверждённый профиль ISO 11992 / K-Line конкретного ABS/EBS. Универсальный грузовой J1939 здесь не запускается.")
                OutlinedButton(onClick={demo=true},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Блоки ABS/EBS и подключение прицепа")}
            }
        }
        if(tab==MiniMobileTab.DIAGNOSTICS && step==MiniMobileStep.SYSTEM){
            if(kind==VehicleKind.TRUCK && truck!=null && !advanced && scan.started){
                if(scan.focus==null)MiniBlockVehicle(truck.label,readBranch.title)
                else Text(truck.label,style=MaterialTheme.typography.titleMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
            }else{
                Text(if(kind==VehicleKind.TRUCK) listOfNotNull(maker?.maker,family,readYear?.toString()).joinToString(" · ") else kind.title,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            }
            if(kind==VehicleKind.TRUCK && truck!=null && !advanced){
                if(!scan.started)Text(readBranch.title,style=MaterialTheme.typography.titleMedium)
                if(!busy && (!scanReady || connectionUi.tone==MiniConnectionTone.ERROR)){
                    if(!scan.started || !connectionUi.hint.contains("журнал",ignoreCase=true))
                        Text(if(scan.rows.isEmpty())"Проверьте подключение адаптера." else "Полученные результаты остаются на экране.",
                            style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.error)
                    OutlinedButton(onClick={
                        ownerAction("RECONNECT_ON_RESULTS")
                        if(scanReady && !sppOpened)runProbe("link") else connectionDetails=true
                    },enabled=!journalExporting&&!parameterRecording,modifier=Modifier.fillMaxWidth()){
                        Text(if(scanReady)"Повторить связь здесь" else "Подключить Autocom")
                    }
                }
                if(!busy && scan.started && scan.focus==null && (readBranch==MiniReadBranch.NETWORK || truck.addressedProfiles().isEmpty())){
                    if(!s6)MiniNetworkPreference(scan.rows.availableSystems(),networkPriority,!journalExporting&&!parameterRecording&&!journalClearConfirm){
                        networkPriority=it
                    }
                }
                if(card!=null && networkHint.isNotEmpty() && scan.focus==null){
                    OutlinedButton(onClick={
                        openMachine(true,card,vehicleVerified=true,cableVerified=true)
                    },enabled=busReady && !scan.running && request==null,modifier=Modifier.fillMaxWidth()){
                        Text("Повторить · машина и кабель те же")
                    }
                }
                MiniScanPanel(scan.rows,if(readBranch==MiniReadBranch.NETWORK)emptyList() else truck.addressedProfiles(),scan.focus,scan.started,busy,
                    scanReady&&!lastVehicleSaving&&!journalExporting&&!parameterRecording,scan.notice,
                    {ownerAction(if(it==null)"BACK_TO_BLOCKS" else "OPEN_BLOCK");scan.parameterReport="";scan.focus=it},{profile->
                        if(profile==null)readOrSpecify()
                        else startBlock(truck,MiniBlockChoice(profile.catalogSystem,profile))
                    },{cancelProbe()},if(s6)null else truck.networkInterest(networkPriority),
                    generalAllowed=when(readBranch){
                        MiniReadBranch.AUTO->true
                        MiniReadBranch.OEM->MiniOemCoverageIndex.status(truck.make,truck.model,truck.year).canReadAll
                        MiniReadBranch.NETWORK->MiniNetworkCoverageIndex.status(truck.make,truck.model,truck.year)!=MiniNetworkCoverage.UNBOUND
                    },
                    showingPrevious=scan.showingPrevious,state=scan,vehicle=truck.label)
                MiniScaniaEngineSelector(truck,vehicleAlias,scan.rows,scan.focus,benchState.epoch.toLong(),
                    scan.showingPrevious,!busy&&!journalExporting&&!parameterRecording)
                if(!busy && scan.focus!=null && (readBranch==MiniReadBranch.NETWORK || truck.addressedProfiles().isEmpty())){
                    val source=scan.rows.singleOrNull{it.id==scan.focus}
                    if(scaniaAvailable && source!=null && source.id.startsWith("S6_")){
                        val address=source.id.removePrefix("S6_")
                        if(address in ScaniaS6.trucks()){
                            Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
                            OutlinedButton(onClick={readOrSpecify(address)},enabled=s6Ready,modifier=Modifier.fillMaxWidth()){
                                Text("Прочитать снова · ЭБУ "+address)
                            }
                        }
                    }
                    if(!scan.showingPrevious && source!=null && source.repeatLine(scan.routes)!=null){
                        Text("Повторно опрашивается вся линия. Ответы разделены по адресам блоков.",style=MaterialTheme.typography.bodySmall)
                        OutlinedButton(onClick={startMachine(truck,repeatRow=source)},enabled=s6Ready,modifier=Modifier.fillMaxWidth()){
                            Text("Обновить ошибки · адрес "+source.id.substringAfter('/'))
                        }
                    }
                    source?.takeIf{!scan.showingPrevious && it.parameterRoute(scan.routes)!=null}?.networkSystem?.let{scope->
                        val options=MiniHdReadGuide.forRespondingNetwork(truck.forSystem(scope),source.faultSpns)
                        if(options.isNotEmpty()){
                            val match=options.first().matching
                            if(match.isNotEmpty())Text("Для SPN "+match.sorted().joinToString()+" · "+options.first().group.title)
                            OutlinedButton(onClick={scan.networkChoice=scope},enabled=!journalExporting && !parameterRecording){
                                Text("Параметры машины")
                            }
                        }
                    }
                }
                if(miniSelectedNetworkSnapshotVisible(truck,liveVehicle,vehicleAlias,liveVehicleAlias,
                    readBranch,lastReadBranch,lastSelectedLiveSession,liveSessionId,lastGenericRead,
                    snapshots.isNotEmpty()||liveBatches.isNotEmpty(),exactScope=false)) {
                    J1939SnapshotPanel(snapshots,liveBatches,busy && !lastGenericRead && lastMode=="j1939pilot",liveSessionId)
                }
                if(!busy && scan.parameterReport.isNotBlank()){
                    Text("Параметры машины · ошибки выше относятся к предыдущему чтению",fontWeight=FontWeight.Bold)
                    DiagnosticReportText(scan.parameterReport)
                }
                if(!busy && scan.focus==null){
                    if(readBranch==MiniReadBranch.OEM)MiniOemBlockCards(truck,s6Ready,
                        results=scan.resultBlocks(scan.sameOemBlock(truck,lastSelectedRead,vehicleAlias,lastReadAlias,
                            readBranch,lastReadBranch,lastGenericRead),lastSelectedLiveSession,liveSessionId),
                        onAddress={profile->startBlock(truck,MiniBlockChoice(profile.catalogSystem,profile))},onScania={address->readOrSpecify(address)})
                    else {
                        if(scaniaAvailable)ScaniaBlockAction(truck,s6Ready,scan.routes.isNotEmpty()){readOrSpecify(it)}
                        if(scanReady && readBranch!=MiniReadBranch.NETWORK)MiniMachineOptions(truck,!lastVehicleSaving&&!journalExporting&&!parameterRecording&&!journalClearConfirm){startBlock(truck,it)}
                    }
                }
            }else if(kind==VehicleKind.TRUCK && !advanced){
                TextButton(onClick={step=MiniMobileStep.VEHICLE}){Text("Укажите модель и год машины")}
            }
            if(kind!=VehicleKind.TRUCK || advanced){
            MiniDiagnosticAreas(diagnosticArea,!busy){diagnosticArea=it}
            when(diagnosticArea){
                MiniDiagnosticArea.GENERAL -> {
                    selectedReadPanel()
                    MiniFaultOverview(faultVehicleKey,maker?.maker,faultRevision)
                }
                MiniDiagnosticArea.REPORT -> MiniFaultOverview(faultVehicleKey,maker?.maker,faultRevision,report=true)
                MiniDiagnosticArea.BLOCKS,MiniDiagnosticArea.PARAMETERS -> {
                    Text("Выберите систему",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                    Text("Ручной выбор, не результат сканирования ЭБУ.",style=MaterialTheme.typography.bodySmall)
                    MiniSystemTiles(kind,maker?.maker,!busy){option->
                        system=option
                        if(diagnosticArea==MiniDiagnosticArea.PARAMETERS){
                            feature=MiniDiagnosticFunction.PARAMETERS;step=MiniMobileStep.DETAIL
                        }else step=MiniMobileStep.FUNCTIONS
                    }
                }
            }
        }
            }
        if(tab==MiniMobileTab.DIAGNOSTICS && step in listOf(MiniMobileStep.FUNCTIONS,MiniMobileStep.DETAIL)){
            val canSwitch=!busy&&!parameterRecording&&!journalExporting&&!lastVehicleSaving&&!journalClearConfirm
            Text(if(kind==VehicleKind.TRUCK) listOfNotNull(maker?.maker,family,readYear?.toString()).joinToString(" · ") else kind.title)
            val showBlockReader=kind==VehicleKind.TRUCK && selectedTruckPanel(step,feature)
            if(kind==VehicleKind.TRUCK){
                MiniEcuHeader(kind,maker?.maker,system,canSwitch,if(step==MiniMobileStep.DETAIL)feature else null,
                    changeBlock={next->system=next
                        if(feature !in miniPrimaryFunctions())step=MiniMobileStep.FUNCTIONS
                    },select={next->
                        if(next==null)step=MiniMobileStep.FUNCTIONS
                        else {feature=next;step=MiniMobileStep.DETAIL}
                    })
            }else{
                Text(system.title,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
                Text(if(busy) "Диагностическая попытка выполняется" else "ЭБУ не подключён",color=MaterialTheme.colorScheme.primary)
            }
            if(step==MiniMobileStep.FUNCTIONS){
                if(showBlockReader)selectedReadPanel()
                MiniFunctionTiles(truck=kind==VehicleKind.TRUCK) { feature=it;step=MiniMobileStep.DETAIL }
            } else {
                if(feature!=MiniDiagnosticFunction.PARAMETERS && feature!=MiniDiagnosticFunction.ERRORS &&
                    !(kind==VehicleKind.TRUCK && feature==MiniDiagnosticFunction.IDENTITY)) MiniFunctionStatus(feature)
                when(feature){
                    MiniDiagnosticFunction.PARAMETERS -> {
                        if(kind==VehicleKind.TRUCK)Text("Снимок J1939 доступен для всей сети. Графики ниже работают в деморежиме.",style=MaterialTheme.typography.bodySmall)
                        OutlinedButton(onClick={modelWorkshopOpen=true},enabled=!parameterRecording,modifier=Modifier.fillMaxWidth()){Text("Техническая база и параметры")}
                        if(showBlockReader)selectedReadPanel()
                        MiniParameterWorkspace(system,onDemoChange={parameterDemo=it},onStreamQualityChange={parameterQuality=it}){parameterRecording=it}
                    }
                    MiniDiagnosticFunction.ERRORS -> {
                        if(kind==VehicleKind.TRAILER)selectedReadPanel()
                        OutlinedButton(onClick={modelWorkshopOpen=true},modifier=Modifier.fillMaxWidth()){Text("Справочники блока и коды")}
                        if(kind==VehicleKind.TRUCK){
                            MiniFaultOverview(faultVehicleKey,maker?.maker,faultRevision,system=system){
                                if(showBlockReader)selectedReadPanel()
                            }
                            OutlinedButton(onClick={offlineOpen=true},modifier=Modifier.fillMaxWidth()){Text("Разобрать записанные ошибки")}
                            if(maker?.maker=="Mercedes-Benz"){
                                OutlinedButton(onClick={mercedesReadOpen=true},modifier=Modifier.fillMaxWidth()){Text("Mercedes: разбор записей KWP / CAN")}
                            }
                            if(maker?.maker=="КамАЗ"){
                                OutlinedButton(onClick={kamazReferenceOpen=true},modifier=Modifier.fillMaxWidth()){Text("КАМАЗ: справочник блоков ЭБУ")}
                            }
                            if(maker?.maker=="КамАЗ" && system==TruckSystem.ENGINE){
                                Button(onClick={kamazReadOpen=true},modifier=Modifier.fillMaxWidth()){Text("КамАЗ: ошибки двигателя (импорт)")}
                            }
                        } else {
                            OutlinedButton(onClick={demo=true},modifier=Modifier.fillMaxWidth()){Text("Справочник и демо прицепов")}
                        }
                        OutlinedButton(onClick={routeReviewOpen=true},modifier=Modifier.fillMaxWidth()){Text("Разбор записи по маршруту")}
                        OutlinedButton(onClick={liveInfo=true},modifier=Modifier.fillMaxWidth()){Text("Статус прямого чтения")}
                    }
                    MiniDiagnosticFunction.IDENTITY -> {
                        if(kind==VehicleKind.TRUCK){
                            val identitySelection=MiniSelectedRead.truck(kind,maker,family,readYear,system)
                            val available=MiniIdentityReadEntry.available(identitySelection)
                            val ready=adapterKind==MiniAdapterKind.AUTOCOM && allowed() &&
                                bluetoothHealth==MiniBluetoothHealth.READY && selectedAdapterReady()
                            val entryEnabled=canSwitch && !scan.running && !manualPicker && !adapterPicker &&
                                !usbProbeOpen && !j1939PilotConfirm && ownedLink.phase!=MiniSppPhase.CONNECTING
                            val ownsResult=MiniIdentityReadEntry.ownsResult(identitySelection,lastSelectedRead,
                                vehicleAlias,lastReadAlias,liveVehicle,liveVehicleAlias,lastMode,lastExtra,lastGenericRead,
                                lastSelectedLiveSession,liveSessionId)
                            if(ownsResult){
                                OutlinedCard(Modifier.fillMaxWidth()){
                                    Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                                        Text(requireNotNull(MiniIdentityReadEntry.forProfile(lastExtra)).title,fontWeight=FontWeight.Bold)
                                        if(busy){
                                            Text(status)
                                            LinearProgressIndicator(Modifier.fillMaxWidth())
                                            OutlinedButton(onClick={cancelProbe()},modifier=Modifier.fillMaxWidth()){
                                                Text("Отменить чтение")
                                            }
                                        }else if(lastSelectedReport.isNotBlank()){
                                            Text("Результат последней попытки · не активное соединение",style=MaterialTheme.typography.bodySmall)
                                            DiagnosticReportText(lastSelectedReport)
                                        }
                                    }
                                }
                            }
                            Text("Сведения из ответов ЭБУ",fontWeight=FontWeight.Bold)
                            Text(MiniIdentityReadEntry.scopeNote,style=MaterialTheme.typography.bodySmall)
                            if(identitySelection==null){
                                Text("Для чтения укажите модель и год грузовика.")
                                OutlinedButton(onClick={yearPicker=true},enabled=entryEnabled&&family!=null){Text("Выбрать год")}
                                if(yearPicker)MiniSelectionDialog("Год выпуска",TruckReadChoice.years,readYear,{it.toString()},
                                    onSelect={readYear=it;yearPicker=false},onClose={yearPicker=false})
                            }else if(!available){
                                Text("Для этой комплектации маршрут SAE J1939 не подтверждён. Доступны справочный профиль и поиск ЭБУ по артикулу.")
                            }else{
                                for(entry in MiniIdentityReadEntry.entries){
                                    OutlinedButton(onClick={
                                        val choice=manualRead ?: return@OutlinedButton
                                        if(!MiniIdentityReadEntry.available(identitySelection))return@OutlinedButton
                                        openSelectedNetwork(identitySelection,choice,entry.profile)
                                        includeStoredPilot=false
                                    },enabled=entryEnabled&&ready&&manualRead!=null,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                                        Text(entry.title)
                                    }
                                    Text(entry.purpose,style=MaterialTheme.typography.bodySmall)
                                }
                                if(!ready){
                                    Text("Для чтения выберите сопряжённый Autocom и разрешите Bluetooth.")
                                    OutlinedButton(onClick={connectionDetails=true},enabled=entryEnabled){Text("Подключение адаптера")}
                                }
                            }
                            OutlinedButton(onClick={profileOpen=true},modifier=Modifier.fillMaxWidth()){Text("Справочный профиль ЭБУ")}
                        }
                        OutlinedButton(onClick={partCatalogOpen=true},modifier=Modifier.fillMaxWidth()){Text("Найти ЭБУ по артикулу")}
                    }
                    else -> Text("Запуск недоступен до проверки конкретного ЭБУ.",style=MaterialTheme.typography.bodySmall)
                }
            }
        }
      }
      }
      if(!keyboardVisible)MiniMobileNav(tab,!busy && !parameterRecording && !journalExporting){next->
          ownerAction("TAB_"+next.name)
          if(next==tab && next==MiniMobileTab.SETTINGS)settingsPage=MiniSettingsPage.ROOT
          if(next==tab && next==MiniMobileTab.HISTORY)historyPart=""
          if(miniGuidedDirectEntry(tab,next,step,advanced)){
              if(!guidedReturnFromAdapter){driver.home();guidedReturnTab=tab;guidedPage=MiniGuidedPage.MODE;guidedResume=false}
              step=MiniMobileStep.VEHICLE
          }
          tab=next
      }
    }
    }
    }
}

@Composable
private fun DiagnosticReportText(report: String) {
    WorkshopReport(report)
}


@Composable
private fun ScaniaSimpleMode(enabled:Boolean,go:()->Unit){
    Text("У Scania доступен отдельный опрос по адресу. Выберите блок в простом режиме.")
    OutlinedButton(onClick=go,enabled=enabled,modifier=Modifier.fillMaxWidth()){
        Text("К выбору блока Scania")
    }
}

@Composable
private fun ScaniaBlockAction(vehicle:MiniSelectedRead,ready:Boolean,network:Boolean,read:(String)->Unit){
    var pick by remember(vehicle,ready,network){mutableStateOf(false)}
    if(vehicle.year==2016)Text("Для G, P и R прежнего поколения. Для новой кабины выберите соответствующую серию.")
    if(network)Text("Опрос одного блока Scania использует штатное подключение G/P/R на 250 кбит/с. Настройки общей сети сохранятся.")
    OutlinedButton(onClick={pick=true},enabled=ready,modifier=Modifier.fillMaxWidth()){
        Text("Читать отдельный блок Scania")
    }
    if(pick)ScaniaBlockPicker(ready,{pick=false}){address->
        pick=false
        read(address)
    }
}

@Composable
private fun ScaniaBlockPicker(enabled:Boolean,close:()->Unit,read:(String)->Unit){
    AlertDialog(onDismissRequest=close,title={Text("Читать блок Scania")},
        text={Column(Modifier.verticalScroll(rememberScrollState())){
            Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
            Text("Названия из эталона ориентировочные. Выбор запустит чтение одного адреса.")
            ScaniaS6.trucks().forEachIndexed{i,address->
                if(i==7) Text("Дополнительные адреса из каталога · пробное чтение",fontWeight=FontWeight.Bold)
                TextButton(onClick={read(address)},enabled=enabled,modifier=Modifier.fillMaxWidth()){
                    val profiles=MiniAutocomMatrix.scania[address]
                    Text(ScaniaS6.candidateTitle(address)+(if(profiles!=null && profiles>1)" · вариантов: "+profiles else ""))
                }
            }
        }},confirmButton={TextButton(onClick=close){Text("Отмена")}})
}

@Composable
private fun SorlTrailerPanel(enabled:Boolean){
    var show by remember(enabled){mutableStateOf(false)}
    OutlinedButton(onClick={show=true},enabled=enabled,modifier=Modifier.fillMaxWidth()){
        Text("SORL · подключение и разбор записи")
    }
    if(!show)return
    var mode by remember{mutableStateOf(0)}
    var tx by remember(mode){mutableStateOf("")}
    var rx by remember(mode){mutableStateOf("")}
    AlertDialog(onDismissRequest={show=false},title={Text("SORL · прицеп")},
        text={Column(Modifier.verticalScroll(rememberScrollState())){
            Text("Без отправки команд. Выберите источник данных.")
            listOf("ABS · запись K-line","ABS · экран тестера 36302900020","TABS+RSS и TEBS","Autocom · журнал TX/RX").forEachIndexed{i,label->
                TextButton(onClick={mode=i},enabled=mode!=i){Text(label)}
            }
            when(mode){
                0 -> {
                    Text("Для прицепной ABS описаны K-line и отдельный порт SP. Вставьте два соседних полных кадра ISO 14230 в HEX с контрольными суммами. Марка ЭБУ и формат SORL по ним не подтверждаются.")
                    Text("По отчёту на AutoProgs от 14.03.2025 один прицеп SORL прочитался в Launch HD через ABS Comet KLine. На другом прицепе этот способ не сработал. Совместимость с Autocom неизвестна.",style=MaterialTheme.typography.bodySmall)
                    Text("KORMEE VCS2 · на том же форуме описано чтение через iDutEX 810. Совпадение команд с SORL не установлено.",style=MaterialTheme.typography.bodySmall)
                    OutlinedTextField(tx,{if(it.length<=1024)tx=it},label={Text("Запрос из записи")},maxLines=3)
                    OutlinedTextField(rx,{if(it.length<=1024)rx=it},label={Text("Ответ из записи")},maxLines=3)
                    if(tx.isNotBlank() && rx.isNotBlank())Text(remember(tx,rx){SorlTrailerReview.review(tx,rx)})
                }
                1 -> {
                    Text("Введите номер и текст вместе. Одному номеру могут соответствовать разные неисправности.")
                    OutlinedTextField(tx,{if(it.length<=80)tx=it},label={Text("Например, 2.3 Нет М Л")},singleLine=true)
                    if(tx.isNotBlank()){
                        val found=SorlTrailerTesterReference.lookup(tx.trim())
                        Text(if(found==null)"Нет точного совпадения." else "${found.component}\n${found.condition}")
                    }
                }
                3 -> {
                    Text("Вставьте журнал одного адаптера. Каждая строка начинается с TX или RX и пробела. Проверяются соседние пары 13/53, 17/57 и 18/58. Адрес запроса не подтверждает, кто ответил.")
                    OutlinedTextField(tx,{tx=it.take(32769)},label={Text("Журнал обмена")},maxLines=5)
                    if(tx.isNotBlank())Text(remember(tx){SorlTrailerReview.transcript(tx)})
                }
                else -> Text("35503100090 · TABS+RSS 4S/2M.\n35682030050 · в каталоге поставщика указан TEBS.\n35682030020 · ремонтный корпус WABCO TEBS E, по нему нельзя определить ЭБУ.\n\nКоманды чтения через ISO 7638 для этих вариантов не подтверждены.")
            }
        }},confirmButton={TextButton(onClick={show=false}){Text("Закрыть")}})
}
