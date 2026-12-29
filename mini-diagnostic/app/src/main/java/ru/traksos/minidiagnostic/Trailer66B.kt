package ru.traksos.minidiagnostic

// Import only, no Link or Bluetooth writer. Require a single uninterrupted trace.
// E8's periodic frame is evidence for matching, never a command to replay.
internal class Trailer66B {
    companion object {
        private val e8="*66B_1_125_18CEC8E8_18CEE8C8_000_0B_18CEC8E8_0B_02_3E_00_FF_FF_FF_FF_100#"
        private val periodic="*606P001_0C02C820_FF_FF_FF_FF_FF_FF_FF_FF"
        // Historical Bluetooth trace only: these exact configurations have no ECU response.
        private val f1_0a="*66B_1_125_18CEC8F1_18CEF1C8_000_0A_18CEC8F1_0A_01_3E_FF_FF_FF_FF_FF_100#"
        private val f1_050="*66B_1_125_18CEC8F1_18CEF1C8_050_0B_18CEC8F1_0B_01_3E_FF_FF_FF_FF_FF_100#"
        private val side250="*66B_1_250_18CE0BF1_18CEF10B_000_0B_18CE0BF1_0B_01_3E_FF_FF_FF_FF_FF_0H10L08#"
        fun observedRoute(command:String):String?=when(command){
            TrailerIso7638.F1 -> "66B_F1_000_0B,unknown,125,C8"
            e8 -> "66B_1_E8,unknown,125,C8"
            f1_0a -> "66B_F1_000_0A,unknown,125,C8"
            f1_050 -> "66B_F1_050_0B,unknown,125,C8"
            side250 -> "66B_F1_0H10L08,unknown,250,0B"
            else -> null
        }
    }
    private enum class Opening(val title:String,val close:String,val severityRead:Boolean) {
        F1("F1", "*607", true), E8("E8", "*607", true),
        F1_0A("F1/0A · 125 кбит/с · кандидат ISO 11992, не SAE J1939", "*607_01_20", false),
        F1_050("F1/050 · 125 кбит/с · кандидат ISO 11992, не SAE J1939", "*607", false),
        SIDE250("SIDE · 250 кбит/с · отдельный CAN, SAE J1939 не подтверждён", "*607", false)
    }
    private enum class Step { IDLE, OPEN, FILTER, FILTER_RX, PERIOD, PERIOD_RX, START, WAIT, COUNT, COUNT_RX, LIST, LIST_RX,
        SIDE_PROBE, SIDE_PROBE_RX, SIDE_OTHER, SIDE_OTHER_RX, CLOSE, END }
    private var step=Step.IDLE
    private var last=-1
    private var at=0L
    private var label=""
    private var count=byteArrayOf()
    private var result=""
    private var opening=Opening.F1
    // Called before feed() changes WAIT to END; never permits a general 607 suffix.
    fun acceptsTimeoutClose(command:String):Boolean =
        step==Step.WAIT && opening==Opening.F1_0A && command==opening.close

    // A non-null report is emitted once, only after the matching close.
    fun feed(tx:Boolean,s:String,frame:Int,us:Long):String? {
        val found=if(tx) when(s){
            TrailerIso7638.F1 -> Opening.F1
            e8 -> Opening.E8
            f1_0a -> Opening.F1_0A
            f1_050 -> Opening.F1_050
            side250 -> Opening.SIDE250
            else -> null
        } else null
        if(found!=null){
            opening=found
            step=Step.OPEN
            result=""
            count=byteArrayOf()
            label="66B ${opening.title} · TX $frame"
            last=frame
            at=us
            return null
        }
        val dt=us-at
        val limit=if(step==Step.WAIT)36_000_000L else 10_000_000L
        if(step==Step.IDLE || frame<=last || us<at || dt !in 0L..limit){
            step=Step.IDLE
            return null
        }
        last=frame
        at=us
        val old=step
        step=Step.IDLE
        when(old){
            Step.OPEN -> if(!tx && s=="*256")step=when(opening){
                Opening.E8 -> Step.FILTER
                Opening.SIDE250 -> Step.SIDE_PROBE
                else -> Step.START
            }
            Step.FILTER -> if(tx && s=="*608F01_00")step=Step.FILTER_RX
            Step.FILTER_RX -> if(!tx && s=="*1 0")step=Step.PERIOD
            Step.PERIOD -> if(tx && s==periodic)step=Step.PERIOD_RX
            Step.PERIOD_RX -> if(!tx && s=="*1")step=Step.START
            Step.START -> if(tx && s=="*606T")step=Step.WAIT
            Step.WAIT -> if(tx && s==opening.close && dt>=35_000_000L){
                result="нет RX после 606T · ${dt/1000} мс"
                step=Step.END
            }else if(!tx){
                result=TrailerIso7638.transport(s)
                step=if(result=="TRANSPORT_ACK" && opening.severityRead)Step.COUNT else Step.CLOSE
            }
            Step.COUNT -> if(tx && s=="*608_19_07_E0_FF")step=Step.COUNT_RX
                else if(tx && s=="*607")step=Step.END
            Step.COUNT_RX -> if(!tx){
                count=ScaniaS6.payload(s,"*") ?: return null
                val check=decode(null)
                result=check
                step=if(check=="LIST_TIMEOUT")Step.LIST else Step.CLOSE
            }
            Step.LIST -> if(tx && s=="*608_19_08_E0_FF")step=Step.LIST_RX
                else if(tx && s=="*607")step=Step.END
            Step.LIST_RX -> if(!tx){
                result=decode(ScaniaS6.payload(s,"*") ?: return null)
                step=Step.CLOSE
            }
            // Exact bench replay, no commands issued here. The second captured
            // operation is a write service; never treat it as a read.
            Step.SIDE_PROBE -> if(tx && s=="*608pFF")step=Step.SIDE_PROBE_RX
            Step.SIDE_PROBE_RX -> if(!tx && s=="*255")step=Step.SIDE_OTHER
            Step.SIDE_OTHER -> if(tx && s=="*608_2E_FD_00_01")step=Step.SIDE_OTHER_RX
            Step.SIDE_OTHER_RX -> if(!tx && s=="*255"){
                result="настройка принята адаптером; обе операции вернули *255; чтение ЭБУ не подтверждено"
                step=Step.CLOSE
            }
            Step.CLOSE -> if(tx && s==opening.close)step=Step.END
            Step.END -> if(!tx && s=="*1")return "$label · $result · закрытие RX $frame"
            Step.IDLE -> Unit
        }
        return null
    }
    private fun decode(list:ByteArray?):String {
        val read=TrailerSeverityRead.read { request -> if(request[1].toInt()==7)count else list }
        return when(read){
            is TrailerSeverityRead.Result.ListRead -> "ISO 11992-4 · DTC ${read.faults.size} "+
                read.faults.take(32).joinToString { "%06X/%02X".format(java.util.Locale.ROOT,it.code,it.status) }+
                (if(read.faults.size>32)" …" else "")
            is TrailerSeverityRead.Result.Incomplete -> read.reason
            else -> "UNKNOWN"
        }
    }
}
