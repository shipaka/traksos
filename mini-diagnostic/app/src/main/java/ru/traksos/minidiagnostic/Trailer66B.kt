package ru.traksos.minidiagnostic

// Import only, no Link or Bluetooth writer. Require a single uninterrupted trace.
// E8's periodic frame is evidence for matching, never a command to replay.
internal class Trailer66B {
    private val e8="*66B_1_125_18CEC8E8_18CEE8C8_000_0B_18CEC8E8_0B_02_3E_00_FF_FF_FF_FF_100#"
    private val periodic="*606P001_0C02C820_FF_FF_FF_FF_FF_FF_FF_FF"
    private enum class Step { IDLE, OPEN, FILTER, FILTER_RX, PERIOD, PERIOD_RX, START, WAIT, COUNT, COUNT_RX, LIST, LIST_RX, CLOSE, END }
    private var step=Step.IDLE
    private var last=-1
    private var at=0L
    private var label=""
    private var count=byteArrayOf()
    private var result=""

    // A non-null report is emitted once, only after the matching close.
    fun feed(tx:Boolean,s:String,frame:Int,us:Long):String? {
        if(tx && (s==TrailerIso7638.F1 || s==e8)){
            step=Step.OPEN
            label="66B "+(if(s==e8)"E8" else "F1")+" · TX $frame"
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
            Step.OPEN -> if(!tx && s=="*256")step=if(label.startsWith("66B E8"))Step.FILTER else Step.START
            Step.FILTER -> if(tx && s=="*608F01_00")step=Step.FILTER_RX
            Step.FILTER_RX -> if(!tx && s=="*1 0")step=Step.PERIOD
            Step.PERIOD -> if(tx && s==periodic)step=Step.PERIOD_RX
            Step.PERIOD_RX -> if(!tx && s=="*1")step=Step.START
            Step.START -> if(tx && s=="*606T")step=Step.WAIT
            Step.WAIT -> if(tx && s=="*607" && dt>=35_000_000L){
                result="нет RX после 606T · ${dt/1000} мс"
                step=Step.END
            }else if(!tx){
                result=TrailerIso7638.transport(s)
                step=if(result=="TRANSPORT_ACK")Step.COUNT else Step.CLOSE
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
            Step.CLOSE -> if(tx && s=="*607")step=Step.END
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
