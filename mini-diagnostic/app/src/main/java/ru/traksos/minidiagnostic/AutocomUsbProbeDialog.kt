package ru.traksos.minidiagnostic

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver

// Descriptor/open probe plus optional bounded bulk-IN only on an isolated bench.
private fun shapes(device:UsbDevice):List<UsbBulkShape> =
    (0 until device.interfaceCount).map { i ->
        val iface=device.getInterface(i)
        val ep=(0 until iface.endpointCount).map{iface.getEndpoint(it)}
            .filter{it.type==UsbConstants.USB_ENDPOINT_XFER_BULK}
        UsbBulkShape(ep.count{it.direction==UsbConstants.USB_DIR_IN},
            ep.count{it.direction==UsbConstants.USB_DIR_OUT})
    }

// Standard USB descriptors only; no serial strings, device paths or raw payload.
internal fun usbDescriptorTopology(device:UsbDevice):List<UsbInterfaceDescriptor> = 
    (0 until device.interfaceCount).map { i ->
        val iface=device.getInterface(i)
        UsbInterfaceDescriptor(iface.id,iface.alternateSetting,iface.interfaceClass,
            (0 until iface.endpointCount).map { j ->
                val ep=iface.getEndpoint(j)
                UsbEndpointDescriptor(ep.address,ep.type,ep.maxPacketSize)
            })
    }

private fun topology(device:UsbDevice):String = AutocomUsbTopology.render(usbDescriptorTopology(device))

@Composable
fun AutocomUsbProbeDialog(isolated:()->Boolean,onClose:()->Unit){
    val context=LocalContext.current
    val clipboard=LocalClipboardManager.current
    val manager=remember(context){context.getSystemService(Context.USB_SERVICE) as? UsbManager}
    val supported=remember(context){context.packageManager.hasSystemFeature(PackageManager.FEATURE_USB_HOST)}
    val scope=rememberCoroutineScope()
    val currentIsolated by rememberUpdatedState(isolated)
    var devices by remember{mutableStateOf<List<UsbDevice>>(emptyList())}
    var selected by remember{mutableStateOf<UsbDevice?>(null)}
    var confirmed by remember{mutableStateOf(false)}
    var busy by remember{mutableStateOf(false)}
    var message by remember{mutableStateOf("")}
    var work by remember{mutableStateOf<Job?>(null)}
    DisposableEffect(context){
        val lifecycle=(context as? ComponentActivity)?.lifecycle
        val observer=LifecycleEventObserver{_,event->
            if(event==Lifecycle.Event.ON_STOP){
                work?.cancel()
                confirmed=false
            }
        }
        lifecycle?.addObserver(observer)
        onDispose{lifecycle?.removeObserver(observer);work?.cancel()}
    }
    fun refresh(){
        selected=null
        confirmed=false
        devices=runCatching{manager?.deviceList?.values?.toList().orEmpty()
            .filter{AutocomUsbIdentity.classify(it.vendorId,it.productId)!=UsbVciCandidate.OTHER}
            .sortedWith(compareBy<UsbDevice>{it.vendorId}.thenBy{it.productId})}.getOrDefault(emptyList())
        message=if(devices.isEmpty())"FTDI-кандидаты не найдены" else "Найдено FTDI-кандидатов: "+devices.size
    }
    LaunchedEffect(manager){if(supported)refresh()}
    AlertDialog(onDismissRequest={if(!busy)onClose()},title={Text("Autocom · USB OTG")},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),
            verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Проверка USB-хоста, открытия устройства и ограниченного приёма FTDI. Только изолированный CDP+ со штатным стендовым питанием, без автомобиля. Телефон не питает сам VCI.")
            if(!supported||manager==null)Text("USB host не поддерживается или недоступен.")
            else{
                OutlinedButton(onClick={refresh()},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Обновить USB")}
                devices.forEachIndexed{i,d->
                    val candidate=AutocomUsbIdentity.classify(d.vendorId,d.productId)
                    OutlinedButton(onClick={selected=d;confirmed=false;message=""},enabled=!busy,modifier=Modifier.fillMaxWidth()){
                        Text((if(selected==d)"✓ " else "")+"USB "+(i+1)+" · "+AutocomUsbIdentity.hex(d.vendorId)+":"+AutocomUsbIdentity.hex(d.productId)+" · "+
                            if(candidate==UsbVciCandidate.DOCUMENTED_CDP)"CDP+ кандидат" else "FTDI, модель неизвестна")
                    }
                }
                selected?.let{d->
                    val pipes=runCatching{shapes(d)}.getOrDefault(emptyList())
                    val candidate=AutocomUsbIdentity.classify(d.vendorId,d.productId)==UsbVciCandidate.DOCUMENTED_CDP
                    val shape=AutocomUsbIdentity.hasCandidatePipe(pipes)
                    Text("Интерфейсов: "+pipes.size+"; однозначная пара bulk IN/OUT: "+if(shape)"есть" else "не найдена или неоднозначна")
                    Text(runCatching{topology(d)}.getOrDefault("USB-топология недоступна"))
                    if(!candidate)Text("Неизвестный FTDI: только отображение дескрипторов.")
                    else if(!shape)Text("Неожиданная USB-конфигурация; открытие отключено.")
                    else {
                        Row { Checkbox(checked=confirmed,onCheckedChange={confirmed=it},enabled=!busy);Text("Подтверждаю изолированный CDP+, без ЭБУ") }
                        OutlinedButton(onClick={
                            try{
                                if(!manager.hasPermission(d)){
                                    // System grants permission to the selected device; next action checks it.
                                    val intent=Intent(context.packageName+".USB_PROBE_PERMISSION").setPackage(context.packageName)
                                    val pending=PendingIntent.getBroadcast(context,0,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                                    manager.requestPermission(d,pending)
                                    message="Подтвердите доступ Android, затем нажмите «Проверить открытие USB»."
                                }else message="Доступ уже разрешён Android."
                            }catch(_:Exception){message="Запрос доступа не выполнен"}
                        },enabled=confirmed&&!busy&&isolated(),modifier=Modifier.fillMaxWidth()){Text("Разрешить доступ USB")}
                        Button(onClick={
                            busy=true
                            work=scope.launch{
                                try{
                                    message=withContext(Dispatchers.IO){
                                        val fresh=manager.deviceList[d.deviceName]
                                        if(!currentIsolated())"Активен другой диагностический сеанс."
                                        else if(fresh==null||fresh.vendorId!=d.vendorId||fresh.productId!=d.productId||usbDescriptorTopology(fresh)!=usbDescriptorTopology(d))
                                            "Устройство отключено или изменилось. Обновите список."
                                        else if(!manager.hasPermission(fresh))
                                            "Нет разрешения. Нажмите «Разрешить доступ USB»."
                                        else if(!AutocomUsbIdentity.hasCandidatePipe(shapes(fresh)))
                                            "USB-конфигурация изменилась."
                                        else{
                                            val connection=manager.openDevice(fresh)
                                            if(connection==null)"Android не открыл устройство."
                                            else {
                                                try{"USB-устройство открыто; соединение закрывается. Команды не отправлялись."}
                                                finally{connection.close()}
                                            }
                                        }
                                    }
                                }catch(e:CancellationException){throw e}
                                catch(_:Exception){message="Ошибка открытия USB"}
                                finally{busy=false;confirmed=false}
                            }
                        },enabled=confirmed&&!busy&&isolated(),modifier=Modifier.fillMaxWidth()){Text("Проверить открытие USB")}
                        OutlinedButton(onClick={
                            busy=true
                            work=scope.launch{
                                try{
                                    message=withContext(Dispatchers.IO){
                                        AutocomUsbPassiveProbe.run(manager,d){currentIsolated()}
                                    }
                                }catch(e:CancellationException){message="Приём остановлен";throw e}
                                catch(_:Exception){message="Ошибка пассивного приёма"}
                                finally{busy=false;confirmed=false}
                            }
                        },enabled=confirmed&&!busy&&isolated(),modifier=Modifier.fillMaxWidth()){Text("Пассивный приём FTDI (2 секунды)")}
                        Text("Без настройки FTDI, без передачи команд. Отсутствие данных допустимо.")
                        if(busy)TextButton(onClick={work?.cancel()}){Text("Остановить")}
                    }
                }
                if(busy)LinearProgressIndicator(modifier=Modifier.fillMaxWidth())
                if(message.isNotBlank())Text(message)
                selected?.let{d->
                    OutlinedButton(onClick={
                        val info=runCatching{AutocomUsbIdentity.report(d.vendorId,d.productId,shapes(d))+"\n"+topology(d)}
                            .getOrDefault("USB-дескрипторы недоступны")
                        clipboard.setText(AnnotatedString("TrakSOS · USB OTG (стенд)\n"+info+"\n"+message))
                    },enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Скопировать отчёт USB")}
                }
            }
            Text("VID/PID и открытие USB не подтверждают модель, последовательный обмен или диагностику автомобиля.")
        }
    },confirmButton={TextButton(onClick=onClose,enabled=!busy){Text("Закрыть")}})
}
