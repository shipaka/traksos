package ru.traksos.minidiagnostic

import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.SystemClock
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

// No control transfer, no bulk-OUT, no serial configuration, no forced driver
// detach. The claim is explicit and always released. Never use on a vehicle.
object AutocomUsbPassiveProbe {
    suspend fun run(manager:UsbManager,selected:UsbDevice,isolated:()->Boolean):String{
        val ctx=currentCoroutineContext()
        ctx.ensureActive()
        if(!isolated())return "Сначала завершите активное Bluetooth-соединение."
        val d=manager.deviceList[selected.deviceName]?:return "Устройство отключено."
        if(d.vendorId!=selected.vendorId||d.productId!=selected.productId||
            AutocomUsbIdentity.classify(d.vendorId,d.productId)!=UsbVciCandidate.DOCUMENTED_CDP)
            return "USB-идентификатор изменился."
        if(!manager.hasPermission(d))return "Нет разрешения Android на USB."
        if(d!=selected || usbDescriptorTopology(d)!=usbDescriptorTopology(selected))return "USB-конфигурация изменилась. Обновите список."
        val candidates=(0 until d.interfaceCount).map{d.getInterface(it)}.mapNotNull{iface->
            val bulk=(0 until iface.endpointCount).map{iface.getEndpoint(it)}
                .filter{it.type==UsbConstants.USB_ENDPOINT_XFER_BULK}
            val incoming=bulk.filter{it.direction==UsbConstants.USB_DIR_IN}
            val outgoing=bulk.filter{it.direction==UsbConstants.USB_DIR_OUT}
            if(incoming.size==1&&outgoing.size==1)iface to incoming.single() else null
        }
        val (iface,endpoint)=candidates.singleOrNull()?:return "Неоднозначная конфигурация USB; приём не запущен."
        if(iface.alternateSetting!=0)return "Не подтверждён альтернативный интерфейс USB."
        val size=endpoint.maxPacketSize
        if(size !in listOf(64,512))return "Неподдерживаемый размер пакета."
        val connection=manager.openDevice(d)?:return "Не удалось открыть USB."
        var claimed=false
        try{
            ctx.ensureActive()
            if(!isolated())return "Активен другой диагностический сеанс."
            claimed=connection.claimInterface(iface,false)
            if(!claimed)return "Интерфейс занят; принудительное отключение запрещено."
            val rx=AutocomPassiveRx()
            val buffer=ByteArray(size)
            var packets=0
            var statusOnly=0
            var empty=0
            val until=SystemClock.elapsedRealtime()+2000L
            while(SystemClock.elapsedRealtime()<until&&packets<128&&empty<20&&rx.remaining>0){
                ctx.ensureActive()
                if(!isolated())return "Приём прекращён: начался другой диагностический сеанс."
                val n=connection.bulkTransfer(endpoint,buffer,buffer.size,100)
                ctx.ensureActive()
                if(n<=0){empty++;continue}
                val p=AutocomFtdiPacket.decode(buffer,n,size)?:return "Неверная длина входящего FTDI-пакета; приём прекращён."
                if(p.lineErrors!=0)return "FTDI сообщил ошибку линии; приём прекращён."
                packets++
                if(p.payload.isEmpty())statusOnly++
                else {
                    if(p.payload.size>rx.remaining)return "Достигнут лимит полезных данных; неполный пакет не принят."
                    rx.accept(p.payload)
                }
            }
            val r=rx.summary()
            return "USB IN: пакетов "+packets+", только статус "+statusOnly+
                ", полезных байтов "+r.bytes+", ASCII-кадров-кандидатов "+r.candidateFrames+
                ". Без данных/ошибка bulk: "+empty+
                ". Интерфейс освобождается. Команды VCI не отправлялись; это не чтение ЭБУ."
        }finally{
            try{if(claimed)connection.releaseInterface(iface)}finally{connection.close()}
        }
    }
}
