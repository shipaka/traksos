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
    val device:BluetoothDevice?=null,val message:String="",val retryAttempt:Int=0,val openedAtMs:Long?=null)
    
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
        if(s.generation!=id||s.phase!=MiniSppPhase.CONNECTING)return
        val device=s.device?:return
        val p=SppProbe(c.applicationContext,journal(c));probe=p
        p.start(device,onLinkLost={r->if(fail(id,r.message))onClosed()},progress={m->
            if(state.value.generation==id&&state.value.phase==MiniSppPhase.CONNECTING)mutable.value=state.value.copy(message=m)
        }){r->
            if(state.value.generation==id&&state.value.phase==MiniSppPhase.CONNECTING){
                if(r.outcome==MiniBenchOutcome.SPP_CONNECTED)mutable.value=state.value.copy(phase=MiniSppPhase.CONNECTED,message=r.message,openedAtMs=SystemClock.elapsedRealtime())
                else if(fail(id,r.message))onClosed()
            }
        }
    }
    fun fail(id:Long,message:String):Boolean{
        val s=state.value
        if(s.generation!=id||s.phase !in listOf(MiniSppPhase.CONNECTING,MiniSppPhase.CONNECTED))return false
        probe?.stop("LINK_LOST",message);probe=null
        mutable.value=s.copy(phase=MiniSppPhase.FAILED,message=message,
            retryAttempt=MiniReconnectPolicy.attemptAfterLinkLoss(s.retryAttempt,s.openedAtMs,SystemClock.elapsedRealtime()),openedAtMs=null)
        return true
    }
    fun stop(c:Context,reason:String="USER_DISCONNECTED"):Boolean{
        val saved=probe?.stop(reason)?:true;probe=null
        mutable.value=MiniSppSession(state.value.generation+1,message="Bluetooth отключён")
        runCatching{c.stopService(Intent(c,MiniSppForegroundService::class.java))}
        return saved
    }
    fun serviceEnded(id:Long){
        val s=state.value
        if(s.generation==id&&s.phase in listOf(MiniSppPhase.CONNECTING,MiniSppPhase.CONNECTED)){
            probe?.stop("SERVICE_STOPPED");probe=null
            mutable.value=MiniSppSession(id+1,message="Bluetooth-служба остановлена")
        }
    }
}

@SuppressLint("MissingPermission")
class MiniSppForegroundService:Service(){
    private var generation=-1L
    private val handler=Handler(Looper.getMainLooper())
    private val health=object:Runnable{
        override fun run(){
            val s=MiniSppSessionOwner.state.value
            if(s.generation!=generation||s.phase !in listOf(MiniSppPhase.CONNECTING,MiniSppPhase.CONNECTED))return
            val allowed=Build.VERSION.SDK_INT<31||checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT)==PackageManager.PERMISSION_GRANTED
            val ready=allowed&&runCatching{
                val a=(getSystemService(Context.BLUETOOTH_SERVICE) as? android.bluetooth.BluetoothManager)?.adapter
                a?.isEnabled==true&&s.device?.bondState==BluetoothDevice.BOND_BONDED
            }.getOrDefault(false)
            if(!ready){MiniSppSessionOwner.fail(generation,"Bluetooth выключен, разрешение или сопряжение потеряно.");stopSelf();return}
            handler.postDelayed(this,2000)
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
            val nm=getSystemService(NotificationManager::class.java)
            if(Build.VERSION.SDK_INT>=26)nm.createNotificationChannel(NotificationChannel("mini_spp","Диагностический адаптер",NotificationManager.IMPORTANCE_LOW))
            val open=PendingIntent.getActivity(this,41,Intent(this,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val stop=PendingIntent.getService(this,(id and 0x7fffffffL).toInt(),Intent(this,MiniSppForegroundService::class.java).setAction("ru.traksos.minidiagnostic.STOP_SPP").putExtra("generation",id),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val b=if(Build.VERSION.SDK_INT>=26)Notification.Builder(this,"mini_spp") else Notification.Builder(this)
            val notification=b.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("TrakSOS · Bluetooth")
                .setContentText("Подключение и удержание связи. ЭБУ не опрашивается.").setOngoing(true)
                .setContentIntent(open).addAction(Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel,"Отключить",stop).build()).build()
            if(Build.VERSION.SDK_INT>=29)startForeground(4102,notification,ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
            else startForeground(4102,notification)
            MiniSppSessionOwner.begin(this,id){if(generation==id)stopSelf()}
            handler.removeCallbacks(health);handler.postDelayed(health,2000)
        }catch(e:Exception){
            MiniSppSessionOwner.fail(id,"Bluetooth-служба недоступна ("+e.javaClass.simpleName+").");stopSelf()
        }
        return START_NOT_STICKY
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
