package ru.traksos.minidiagnostic

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.bluetooth.BluetoothDevice
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

internal enum class MiniSppPhase { IDLE, CONNECTING, CONNECTED, FAILED }
internal data class MiniSppSession(val generation:Long=0,val phase:MiniSppPhase=MiniSppPhase.IDLE,
    val device:BluetoothDevice?=null,val message:String="",val retryAttempt:Int=0,val openedAtMs:Long?=null,
    val retryDueMs:Long?=null,val journalIssue:Boolean=false,val transportIssue:Boolean=false)
    
internal data class MiniSppBorrow(
    val generation: Long, val socket: android.bluetooth.BluetoothSocket,
    val parent: AutocomLocalJournal.Session, val input: MiniSppInbox.Turn
)

// Single process owner; all mutations occur on Android main thread. The screen
// observes state rather than owning the connection. No ECU writes in this service.
internal object MiniSppSessionOwner {
    private val mutable=MutableStateFlow(MiniSppSession())
    val state=mutable.asStateFlow()
    private var probe:SppProbe?=null
    private var localJournal:AutocomLocalJournal?=null
    fun journal(c:Context):AutocomLocalJournal {
        return localJournal ?: AutocomLocalJournal(java.io.File(c.applicationContext.noBackupFilesDir,"autocom-wire-journal-v1")).also{localJournal=it}
    }
    fun held(device:BluetoothDevice?):Long? {
        val s=state.value
        return s.generation.takeIf { device!=null && s.device==device && s.phase==MiniSppPhase.CONNECTED &&
            !s.journalIssue && !s.transportIssue && probe!=null }
    }
    fun awaitingSync(device:BluetoothDevice?):Boolean = held(device)!=null && probe?.awaitingSync()==true
    fun borrow(id:Long,device:BluetoothDevice,j1939:Boolean=false):MiniSppBorrow? =
        if(held(device)==id)probe?.borrow(id,j1939) else null
    fun abort(c:Context,borrow:MiniSppBorrow):MiniSppCloseResult {
        val s=state.value
        return if(s.generation==borrow.generation && s.phase==MiniSppPhase.CONNECTED)
            stop(c,"OPERATION_INTERRUPTED")
        else MiniSppCloseResult(!MiniSppTransportFence.process.closeUnconfirmed(),!s.journalIssue)
    }
    fun connect(c:Context,device:BluetoothDevice,retryAttempt:Int=0){
        if(state.value.phase in listOf(MiniSppPhase.CONNECTING,MiniSppPhase.CONNECTED))return
        val id=state.value.generation+1
        mutable.value=MiniSppSession(id,MiniSppPhase.CONNECTING,device,"Подключаемся к адаптеру…",retryAttempt.coerceIn(0,MiniReconnectPolicy.DELAYS.size))
        try{
            val intent=Intent(c,MiniSppForegroundService::class.java).putExtra("generation",id)
            if(Build.VERSION.SDK_INT>=26)c.startForegroundService(intent) else c.startService(intent)
        }catch(e:Exception){fail(id,"Не удалось запустить Bluetooth-службу ("+e.javaClass.simpleName+").")}
    }
    fun begin(c:Context,id:Long,onClosed:()->Unit){
        val s=state.value
        if(s.generation!=id||s.phase!=MiniSppPhase.CONNECTING||s.retryDueMs!=null||s.journalIssue||s.transportIssue||probe!=null)return
        val device=s.device?:return
        val p=SppProbe(c.applicationContext,journal(c));probe=p
        p.start(device,onLinkLost={r->if(fail(id,r.message,r.journalIssue,r.transportIssue))onClosed()},progress={m->
            if(state.value.generation==id&&state.value.phase==MiniSppPhase.CONNECTING)mutable.value=state.value.copy(message=m)
        }){r->
            if(state.value.generation==id&&state.value.phase==MiniSppPhase.CONNECTING){
                if(r.outcome==MiniBenchOutcome.SPP_CONNECTED&&!r.journalIssue&&!r.transportIssue)mutable.value=state.value.copy(phase=MiniSppPhase.CONNECTED,message=r.message,openedAtMs=SystemClock.elapsedRealtime())
                else if(fail(id,r.message,r.journalIssue,r.transportIssue))onClosed()
            }
        }
    }
    fun fail(id:Long,message:String,journalIssue:Boolean=false,transportIssue:Boolean=false):Boolean{
        val s=state.value
        if(s.generation!=id||s.phase !in listOf(MiniSppPhase.CONNECTING,MiniSppPhase.CONNECTED))return false
        val close=probe?.stop("LINK_LOST",message)?:MiniSppCloseResult();probe=null
        val journalBlocked=s.journalIssue||journalIssue||!close.journalSaved
        val transportBlocked=s.transportIssue||transportIssue||!close.socketClosed
        mutable.value=s.copy(phase=MiniSppPhase.FAILED,message=message+
            (if(close.safeToContinue)"" else "\n"+close.note())+
            (if(journalBlocked||transportBlocked) "\nАвтоматическое переподключение остановлено." else ""),
            retryAttempt=MiniReconnectPolicy.attemptAfterLinkLoss(s.retryAttempt,s.openedAtMs,SystemClock.elapsedRealtime()),
            openedAtMs=null,retryDueMs=null,journalIssue=journalBlocked,transportIssue=transportBlocked)
        return true
    }
    // A retry is still exclusively a no-command SPP connection. The old probe
    // has been stopped; no code path here replays any vehicle/ECU request.
    fun waitForRetry(id:Long,now:Long):Boolean{
        val s=state.value
        if(s.generation!=id||s.phase!=MiniSppPhase.FAILED||s.device==null)return false
        val due=MiniReconnectPolicy(attempt=s.retryAttempt).afterFailure(now,s.journalIssue||s.transportIssue).dueMs?:return false
        mutable.value=s.copy(phase=MiniSppPhase.CONNECTING,retryDueMs=due,
            message=s.message+"\nОжидание повторного Bluetooth-подключения.")
        return true
    }
    fun beginRetry(id:Long,now:Long):Long?{
        val s=state.value
        val due=s.retryDueMs?:return null
        if(s.generation!=id||s.phase!=MiniSppPhase.CONNECTING||s.journalIssue||s.transportIssue||now<due)return null
        val next=MiniReconnectPolicy(attempt=s.retryAttempt,dueMs=due).begin()
        val newId=id+1
        mutable.value=s.copy(generation=newId,retryAttempt=next.attempt,retryDueMs=null,
            message="Повторное подключение Bluetooth "+next.attempt+"/"+MiniReconnectPolicy.DELAYS.size+"…")
        return newId
    }
    fun stop(c:Context,reason:String="USER_DISCONNECTED"):MiniSppCloseResult{
        val close=probe?.stop(reason)?:MiniSppCloseResult();probe=null
        val s=state.value
        val result=MiniSppCloseResult(close.socketClosed&&!MiniSppTransportFence.process.closeUnconfirmed(),close.journalSaved&&!s.journalIssue)
        mutable.value=MiniSppSession(s.generation+1,
            message=(if(result.socketClosed)"Bluetooth отключён" else "Отключение Bluetooth не подтверждено.")+
                (if(result.safeToContinue)"" else "\n"+result.note()),
            journalIssue=!result.journalSaved,transportIssue=!result.socketClosed)
        runCatching{c.stopService(Intent(c,MiniSppForegroundService::class.java))}
        return result
    }
    fun serviceEnded(id:Long){
        val s=state.value
        if(s.generation==id&&s.phase in listOf(MiniSppPhase.CONNECTING,MiniSppPhase.CONNECTED)){
            val close=probe?.stop("SERVICE_STOPPED")?:MiniSppCloseResult();probe=null
            val result=MiniSppCloseResult(close.socketClosed&&!MiniSppTransportFence.process.closeUnconfirmed(),close.journalSaved&&!s.journalIssue)
            mutable.value=MiniSppSession(id+1,
                message="Bluetooth-служба остановлена"+(if(result.safeToContinue)"" else "\n"+result.note()),
                journalIssue=!result.journalSaved,transportIssue=!result.socketClosed)
        }
    }

}

@SuppressLint("MissingPermission")
class MiniSppForegroundService:Service(){
    private var generation=-1L
    private val handler=Handler(Looper.getMainLooper())
    private fun bluetoothHealth(s:MiniSppSession):MiniBluetoothHealth{
        if(Build.VERSION.SDK_INT>=31&&checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT)!=PackageManager.PERMISSION_GRANTED)
            return MiniBluetoothHealth.PERMISSION_REQUIRED
        return runCatching{
            val a=(getSystemService(Context.BLUETOOTH_SERVICE) as? android.bluetooth.BluetoothManager)?.adapter
                ?:return MiniBluetoothHealth.UNSUPPORTED
            when{
                !a.isEnabled -> MiniBluetoothHealth.OFF
                s.device?.bondState!=BluetoothDevice.BOND_BONDED -> MiniBluetoothHealth.PAIRING_LOST
                else -> MiniBluetoothHealth.READY
            }
        }.getOrDefault(MiniBluetoothHealth.UNKNOWN)
    }
    private fun linkFailed(id:Long){
        if(generation!=id)return
        if(!MiniSppSessionOwner.waitForRetry(id,SystemClock.elapsedRealtime()))stopSelf()
        else{
            handler.removeCallbacks(health);handler.postDelayed(health,1000L)
        }
    }
    private val health=object:Runnable{
        override fun run(){
            val s=MiniSppSessionOwner.state.value
            if(s.generation!=generation||s.phase !in listOf(MiniSppPhase.CONNECTING,MiniSppPhase.CONNECTED))return
            val h=bluetoothHealth(s)
            val due=s.retryDueMs
            if(due!=null){
                val now=SystemClock.elapsedRealtime()
                when(MiniReconnectPolicy.serviceRetry(now,due,h)){
                    MiniServiceRetryDecision.STOP -> {
                        MiniSppSessionOwner.fail(generation,"Переподключение остановлено: проверьте Bluetooth, разрешения и сопряжение. Повторите вручную.");stopSelf();return
                    }
                    MiniServiceRetryDecision.RETRY -> {
                        val id=MiniSppSessionOwner.beginRetry(generation,now)?:return
                        generation=id
                        try{
                            publishNotification(id)
                            MiniSppSessionOwner.begin(this@MiniSppForegroundService,id){linkFailed(id)}
                        }catch(e:Exception){
                            MiniSppSessionOwner.fail(id,"Bluetooth-служба недоступна ("+e.javaClass.simpleName+").");stopSelf();return
                        }
                    }
                    MiniServiceRetryDecision.WAIT -> Unit
                }
            }else if(h!=MiniBluetoothHealth.READY){
                if(MiniSppSessionOwner.fail(generation,"Bluetooth недоступен: проверьте питание, разрешения и сопряжение."))linkFailed(generation)
                return
            }
            handler.removeCallbacks(this)
            handler.postDelayed(this,1000L)
        }
    }
    override fun onBind(intent:Intent?):IBinder?=null
    override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int{
        val id=intent?.getLongExtra("generation",-1)?:-1
        val s=MiniSppSessionOwner.state.value
        when(MiniSppServiceGate.decide(id,generation,s.generation,s.phase,
            intent?.action=="ru.traksos.minidiagnostic.STOP_SPP")){
            MiniSppServiceAction.IGNORE -> return START_NOT_STICKY
            MiniSppServiceAction.STOP_IDLE -> {stopSelfResult(startId);return START_NOT_STICKY}
            MiniSppServiceAction.STOP_CURRENT -> {
                MiniSppSessionOwner.stop(this);stopSelf();return START_NOT_STICKY
            }
            MiniSppServiceAction.START -> generation=id
        }
        try{
            publishNotification(id)
            MiniSppSessionOwner.begin(this,id){linkFailed(id)}
            handler.removeCallbacks(health);handler.postDelayed(health,1000L)
        }catch(e:Exception){
            MiniSppSessionOwner.fail(id,"Bluetooth-служба недоступна ("+e.javaClass.simpleName+").");stopSelf()
        }
        return START_NOT_STICKY
    }
    private fun publishNotification(id:Long){
        val nm=getSystemService(NotificationManager::class.java)
        if(Build.VERSION.SDK_INT>=26)nm.createNotificationChannel(NotificationChannel("mini_spp","Диагностический адаптер",NotificationManager.IMPORTANCE_LOW))
        val open=PendingIntent.getActivity(this,41,Intent(this,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val stop=PendingIntent.getService(this,(id and 0x7fffffffL).toInt(),Intent(this,MiniSppForegroundService::class.java).setAction("ru.traksos.minidiagnostic.STOP_SPP").putExtra("generation",id),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val b=if(Build.VERSION.SDK_INT>=26)Notification.Builder(this,"mini_spp") else Notification.Builder(this)
        val notification=b.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("TrakSOS · Bluetooth")
            .setContentText("Связь с адаптером. Опрос запускается из Mini.").setOngoing(true)
            .setContentIntent(open).addAction(Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel,"Отключить",stop).build()).build()
        if(Build.VERSION.SDK_INT>=29)startForeground(4102,notification,ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        else startForeground(4102,notification)
    }
    override fun onTaskRemoved(rootIntent:Intent?){
        val s=MiniSppSessionOwner.state.value
        if(s.generation==generation){MiniSppSessionOwner.stop(this,"TASK_REMOVED");stopSelf()}
        else if(s.phase !in listOf(MiniSppPhase.CONNECTING,MiniSppPhase.CONNECTED))stopSelf()
        super.onTaskRemoved(rootIntent)
    }
    override fun onDestroy(){
        handler.removeCallbacksAndMessages(null)
        MiniSppSessionOwner.serviceEnded(generation)
        super.onDestroy()
    }
}
