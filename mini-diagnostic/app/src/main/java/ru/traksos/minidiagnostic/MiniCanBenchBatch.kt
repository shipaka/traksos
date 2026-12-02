package ru.traksos.minidiagnostic

// Finite synthetic capture batch. No radio or ECU operations in this class.
object MiniCanBenchBatch {
    const val COUNT=3
    const val MANIFEST="7e625a16-5721-4cde-a84b-9e5fd1287410"
    val fragments=listOf(MiniCanFragments.FIRST,MiniCanFragments.SECOND,
        "7e625a17-5721-4cde-a84b-9e5fd1287410","7e625a18-5721-4cde-a84b-9e5fd1287410",
        "7e625a19-5721-4cde-a84b-9e5fd1287410","7e625a1a-5721-4cde-a84b-9e5fd1287410")
    val records=listOf(MiniCanFragments.sample,
        MiniCanRecord(2,20,0x18FECB03,true,listOf(0,255,158,0,4,1,255,255)),
        MiniCanRecord(3,30,0x7E8,false,listOf(7,0x59,2,255,0x12,0x34,0x56,1)))
    // B, version, record count, flags (zero=complete), first sequence LE32, CRC16 LE.
    fun manifestValid(raw:ByteArray):Boolean {
        if(raw.size!=10)return false
        fun u(i:Int)=raw[i].toInt() and 255
        return u(0)==0x42 && u(1)==1 && u(2)==COUNT && u(3)==0 &&
            u(4)==1 && (5..7).all{u(it)==0} &&
            MiniCanEnvelope.crc(raw,8)==(u(8) or (u(9) shl 8))
    }
}
enum class BatchState { WAIT_MANIFEST, WAIT_FRAGMENT, COMPLETE, FAILED }
class MiniCanBatchReceiver {
    var state=BatchState.WAIT_MANIFEST
        private set
    private var fragmentIndex=0
    private var assembler=MiniCanFragmentAssembler()
    private val rows=mutableListOf<MiniCanRecord>()
    private var start=0L
    private var last=0L
    val nextCharacteristic:String? get()=when(state){
        BatchState.WAIT_MANIFEST -> MiniCanBenchBatch.MANIFEST
        BatchState.WAIT_FRAGMENT -> MiniCanBenchBatch.fragments.getOrNull(fragmentIndex)
        else -> null
    }
    fun completeRecords():List<MiniCanRecord> = if(state==BatchState.COMPLETE) rows.toList() else emptyList()
    private fun fail():BatchState { rows.clear();state=BatchState.FAILED;return state }
    fun accept(id:String,raw:ByteArray,now:Long):BatchState {
        if(id!=nextCharacteristic || now<0)return fail()
        if(state==BatchState.WAIT_MANIFEST) {
            if(!MiniCanBenchBatch.manifestValid(raw))return fail()
            start=now;last=now;state=BatchState.WAIT_FRAGMENT;return state
        }
        if(state!=BatchState.WAIT_FRAGMENT || now<last || now-start>=10000L)return fail()
        last=now
        when(assembler.accept(raw,now)){
            FragmentState.WAIT_SECOND -> fragmentIndex++
            FragmentState.COMPLETE -> {
                val r=assembler.record?:return fail()
                if(r.sequence!=rows.size+1L || (rows.lastOrNull()?.millis?:0)>r.millis)return fail()
                rows.add(r);fragmentIndex++
                assembler=MiniCanFragmentAssembler()
                if(rows.size==MiniCanBenchBatch.COUNT){
                    if(fragmentIndex!=MiniCanBenchBatch.fragments.size)return fail()
                    state=BatchState.COMPLETE
                }
            }
            else -> return fail()
        }
        return state
    }
}
