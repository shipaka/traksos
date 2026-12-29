package ru.traksos.minidiagnostic

import org.junit.Test

class AddressedExchangeEvidenceTest {
    private class Port(val last:String, val delay:Long, val chunk:Int):AutocomMetadataPort {
        var t=0L
        var sent=0
        var due=0L
        var rx=""
        override fun connected()=true
        override fun available()=if(t>=due)rx.length else 0
        override fun send(bytes:ByteArray){
            check(rx.isEmpty())
            rx=listOf("*CDP+\r","*3201\r","*0 2446\r",last)[sent++]
            due=t+if(sent==4)delay else 0L
        }
        override fun receive(maxBytes:Int):ByteArray {
            val part=rx.take(minOf(maxBytes,chunk))
            rx=rx.drop(part.length)
            return part.toByteArray()
        }
    }

    @Test fun failedOpenPreservesEvidenceWithoutAnotherSend(){
        for(profile in AddressedFaultProfile.entries.filterNot{it.archiveOnly})for(pre in if(profile.canReadList && profile.fieldRequest==null)listOf(false,true) else listOf(true)){
            for((raw,delay,expected) in listOf(
                Triple("",0L,"тайм-аут 5000 мс без полученных байтов"),
                Triple("*2",0L,"тайм-аут 5000 мс · получено байт 2"),
                Triple("*!\r",8000L,"тайм-аут 5000 мс без полученных байтов"),
                Triple("*!\r",4900L,"4900 мс"),
                Triple("**",0L,"неверный кадр"),
                Triple("*2\r!",0L,"лишние данные после ответа")
            )){
                val port=Port(raw,delay,1)
                val (ok,detail)=AddressedFaultRead.read(profile,port,{port.t},{port.t+=it},{true},{},pre,!profile.canReadList)
                val tail=AddressedFaultRead.journalDetail(detail)
                check(!ok && port.sent==4 && expected in tail && "зажигание неизвестно" in tail){tail}
                if(delay==4900L)check("отказ ·" in tail)
                if(delay==8000L)check("отказ" !in tail && port.rx==raw)
                check("пустой список" !in detail)
            }
        }
    }
}
