package ru.traksos.minidiagnostic

// Two 20-byte fragments per 28-byte TC envelope. No transport command.
// One assembler per connection and one in-flight record. Errors are terminal.
object MiniCanFragments {
    const val SIZE=20
    const val FIRST="7e625a14-5721-4cde-a84b-9e5fd1287410"
    const val SECOND="7e625a15-5721-4cde-a84b-9e5fd1287410"
    val sample=MiniCanRecord(1,10,0x18FECA03,true,listOf(0,255,157,0,3,1,255,255))
    fun split(record:MiniCanRecord):List<ByteArray> {
        val raw=MiniCanEnvelope.encode(record)
        return (0..1).map { index ->
            ByteArray(SIZE).apply {
                this[0]=0x46;this[1]=index.toByte()
                for(i in 0..3)this[2+i]=(record.sequence ushr (8*i)).toByte()
                raw.copyInto(this,6,index*14,(index+1)*14)
            }
        }
    }
}
enum class FragmentState { WAIT_FIRST, WAIT_SECOND, COMPLETE, FAILED }
class MiniCanFragmentAssembler {
    var state=FragmentState.WAIT_FIRST
        private set
    var record:MiniCanRecord?=null
        private set
    private val raw=ByteArray(MiniCanEnvelope.SIZE)
    private var sequence=0L
    private var firstAt=0L
    private fun fail():FragmentState {
        state=FragmentState.FAILED;record=null;raw.fill(0);return state
    }
    fun accept(fragment:ByteArray,now:Long):FragmentState {
        if(state==FragmentState.COMPLETE || state==FragmentState.FAILED)return fail()
        if(now<0 || fragment.size!=MiniCanFragments.SIZE || fragment[0].toInt()!=0x46)return fail()
        val index=fragment[1].toInt() and 255
        var seq=0L
        for(i in 0..3)seq=seq or ((fragment[2+i].toLong() and 255) shl (8*i))
        if(seq==0L)return fail()
        if(state==FragmentState.WAIT_FIRST) {
            if(index!=0)return fail()
            sequence=seq;firstAt=now
            fragment.copyInto(raw,0,6,20)
            state=FragmentState.WAIT_SECOND
        } else {
            if(index!=1 || seq!=sequence || now<firstAt || now-firstAt>=2000L)return fail()
            fragment.copyInto(raw,14,6,20)
            val r=MiniCanEnvelope.decode(raw)?:return fail()
            if(r.sequence!=sequence)return fail()
            record=r;state=FragmentState.COMPLETE
        }
        return state
    }
}
