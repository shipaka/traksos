package ru.traksos.minidiagnostic

import android.annotation.SuppressLint
import android.bluetooth.*
import android.bluetooth.le.*
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import android.os.SystemClock
import java.util.UUID

// Explicit foreground USB-only test. Three authenticated heartbeat round trips,
// then disconnect. Never a live ECU session. No fallback to legacy BLE.
@SuppressLint("MissingPermission")
internal class MiniAuthBleProbe(context:Context,private val onReport:(MiniBenchCaptureReport?)->Unit={},private val status:(String)->Unit) {
    private val app=context.applicationContext
    private val handler=Handler(Looper.getMainLooper())
    private val manager=app.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
    private val serviceId=UUID.fromString("7e625a30-5721-4cde-a84b-9e5fd1287410")
    private val inputId=UUID.fromString("7e625a31-5721-4cde-a84b-9e5fd1287410")
    private val selectId=UUID.fromString("7e625a32-5721-4cde-a84b-9e5fd1287410")
    private val pageId=UUID.fromString("7e625a33-5721-4cde-a84b-9e5fd1287410")
    private var epoch=0L
    private var scanner:BluetoothLeScanner?=null
    private var scan:ScanCallback?=null
    private var gatt:BluetoothGatt?=null
    private var plan:MiniAuthGattPlan?=null
    private var retry=MiniAuthRetryPolicy()
    private var selectedId:ByteArray?=null
    private fun now()=SystemClock.elapsedRealtime()
    fun stop(){
        retry.cancel();selectedId=null;onReport(null)
        resetLink()
    }
    private fun resetLink(){
        epoch++;handler.removeCallbacksAndMessages(null)
        plan?.close();plan=null
        stopScan()
        val old=gatt;gatt=null
        if(old!=null){runCatching{old.disconnect()};runCatching{old.close()}}
    }
    private fun stopScan(){
        val cb=scan;val s=scanner;scan=null;scanner=null
        if(cb!=null)runCatching{s?.stopScan(cb)}
    }
    private fun finish(message:String){stop();status(message)}
    fun start(id:ByteArray){
        stop()
        selectedId=id.copyOf()
        retry=MiniAuthRetryPolicy()
        attempt(id)
    }
    private fun retryLink(reason:String){
        val id=selectedId?.copyOf()
        if(id==null||!retry.allowRetry()){finish(reason);return}
        resetLink()
        val token=epoch
        status(reason+". Повторный поиск один раз…")
        handler.postDelayed({if(token==epoch)attempt(id)},1000)
    }
    private fun attempt(id:ByteArray){
        val key=runCatching{MiniAdapterKeyStore.find(id)}.getOrNull()
            ?:return finish("Нет сохранённого ключа для этого адаптера")
        val token=epoch
        try{
            val adapter=manager?.adapter
            if(adapter==null||!adapter.isEnabled)return finish("Включите Bluetooth")
            val s=adapter.bluetoothLeScanner?:return finish("BLE недоступен")
            scanner=s
            val cb=object:ScanCallback(){
                override fun onScanResult(callbackType:Int,result:ScanResult){handler.post{
                    if(token!=epoch||scan!==this)return@post
                    stopScan();connect(result.device,id.copyOf(),key,token)
                }}
                override fun onScanFailed(errorCode:Int){handler.post{if(token==epoch&&scan===this)retryLink("Ошибка поиска BLE")}}
            }
            scan=cb;status("Поиск защищённого стенда…")
            s.startScan(listOf(ScanFilter.Builder().setServiceUuid(ParcelUuid(serviceId)).build()),
                ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(),cb)
            handler.postDelayed({if(token==epoch&&scan!=null)retryLink("Защищённый стенд не найден")},15000)
        }catch(_:Exception){finish("Не удалось запустить Bluetooth")}
    }
    private fun connect(device:BluetoothDevice,id:ByteArray,key:javax.crypto.SecretKey,token:Long){
        status("Подключение к стенду…")
        handler.postDelayed({if(token==epoch)finish("Истекло время проверки")},20000)
        val cb=object:BluetoothGattCallback(){
            private fun post(g:BluetoothGatt,action:()->Unit){handler.post{
                if(token!=epoch||gatt!==g)return@post
                try{action()}catch(_:Exception){finish("Ошибка защищённого BLE-обмена")}
            }}
            private fun dispatch(g:BluetoothGatt,op:MiniAuthGattOp?){
                val p=plan?:return finish("Сеанс отсутствует")
                if(op==null){
                    val report=p.report.takeIf{p.complete}
                    finish(if(report!=null)"Авторизация, контрольный обмен и разбор синтетических окон подтверждены. Соединение закрыто."
                        else "Проверка защищённого обмена не пройдена")
                    if(report!=null)onReport(report)
                    return
                }
                val service=g.getService(serviceId)?:return finish("Служба отсутствует")
                val started=when(op){
                    is MiniAuthGattOp.Write->{
                        val ch=service.getCharacteristic(if(op.target==MiniAuthGattOp.Target.INPUT)inputId else selectId)
                            ?:return finish("Канал записи отсутствует")
                        if(ch.properties and BluetoothGattCharacteristic.PROPERTY_WRITE==0)return finish("Запись недоступна")
                        write(g,ch,op.bytes)
                    }
                    MiniAuthGattOp.ReadPage->{
                        val ch=service.getCharacteristic(pageId)?:return finish("Канал чтения отсутствует")
                        ch.properties and BluetoothGattCharacteristic.PROPERTY_READ!=0&&g.readCharacteristic(ch)
                    }
                }
                if(!started)finish("Операция BLE не начата")
            }
            override fun onConnectionStateChange(g:BluetoothGatt,status:Int,newState:Int)=post(g){
                if(status!=BluetoothGatt.GATT_SUCCESS||newState==BluetoothProfile.STATE_DISCONNECTED){
                    if(plan==null)retryLink("Соединение прервано до авторизации") else finish("Соединение прервано. Для новой проверки подключитесь вручную")
                }else if(newState==BluetoothProfile.STATE_CONNECTED&&!g.discoverServices())finish("Не удалось найти службы")
            }
            override fun onServicesDiscovered(g:BluetoothGatt,status:Int)=post(g){
                if(status!=BluetoothGatt.GATT_SUCCESS||plan!=null)return@post finish("Ошибка обнаружения служб")
                val s=g.getService(serviceId)?:return@post finish("Защищённая служба отсутствует")
                if(listOf(inputId,selectId,pageId).any{s.getCharacteristic(it)==null})return@post finish("Неполная служба")
                retry.authStarted()
                val t=now();val p=MiniAuthGattPlan(MiniAuthPhoneTransport(id,key,t),includeCaptures=true);plan=p
                this@MiniAuthBleProbe.status("Взаимная авторизация…")
                dispatch(g,p.begin(t))
                if(token==epoch)watch(token)
            }
            override fun onCharacteristicWrite(g:BluetoothGatt,ch:BluetoothGattCharacteristic,status:Int)=post(g){
                if(status!=BluetoothGatt.GATT_SUCCESS||ch.service.uuid!=serviceId)return@post finish("Ошибка записи")
                val target=when(ch.uuid){inputId->MiniAuthGattOp.Target.INPUT;selectId->MiniAuthGattOp.Target.SELECT;else->return@post finish("Неожиданный канал")}
                dispatch(g,plan?.writeDone(now(),target))
            }
            private fun read(g:BluetoothGatt,ch:BluetoothGattCharacteristic,bytes:ByteArray,status:Int)=post(g){
                if(status!=BluetoothGatt.GATT_SUCCESS||ch.service.uuid!=serviceId||ch.uuid!=pageId)return@post finish("Ошибка чтения")
                dispatch(g,plan?.readDone(now(),bytes))
            }
            @Suppress("DEPRECATION")
            override fun onCharacteristicRead(g:BluetoothGatt,ch:BluetoothGattCharacteristic,status:Int){
                if(Build.VERSION.SDK_INT<33)read(g,ch,ch.value?.clone()?:byteArrayOf(),status)
            }
            override fun onCharacteristicRead(g:BluetoothGatt,ch:BluetoothGattCharacteristic,value:ByteArray,status:Int){
                if(Build.VERSION.SDK_INT>=33)read(g,ch,value.clone(),status)
            }
        }
        try{gatt=device.connectGatt(app,false,cb,BluetoothDevice.TRANSPORT_LE);if(gatt==null)finish("Не удалось подключиться")}
        catch(_:Exception){finish("Не удалось подключиться")}
    }
    private fun watch(token:Long){
        handler.postDelayed({
            if(token==epoch){
                if(plan?.tick(now())!=true)finish("Истекло время защищённого обмена")
                else watch(token)
            }
        },50)
    }
    @Suppress("DEPRECATION")
    private fun write(g:BluetoothGatt,ch:BluetoothGattCharacteristic,bytes:ByteArray):Boolean =
        if(Build.VERSION.SDK_INT>=33)
            g.writeCharacteristic(ch,bytes,BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT)==BluetoothStatusCodes.SUCCESS
        else {ch.writeType=BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT;ch.value=bytes.clone();g.writeCharacteristic(ch)}
}
