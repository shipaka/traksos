package ru.traksos.minidiagnostic

// Separate service contract. These identifiers are reserved for the passive
// transfer implementation; neither USB bench advertises this service.
internal object MiniPassiveGattContract {
    const val SERVICE="7e625a40-5721-4cde-a84b-9e5fd1287410"
    const val SELECT="7e625a41-5721-4cde-a84b-9e5fd1287410"
    const val PAGE="7e625a42-5721-4cde-a84b-9e5fd1287410"
}
internal sealed interface MiniPassiveGattOp {
    data class WriteSelector(val bytes:ByteArray):MiniPassiveGattOp
    data object ReadPage:MiniPassiveGattOp
}
internal class MiniPassiveGattPlan(private val receiver:MiniPassivePageReceiver):AutoCloseable {
    private enum class State { READY, WRITE, READ, COMPLETE, CLOSED }
    private var state=State.READY
    val complete get()=state==State.COMPLETE
    private fun fail():MiniPassiveGattOp?{close();return null}
    fun tick(now:Long):Boolean{
        if(complete)return true
        if(state==State.CLOSED||!receiver.tick(now)){close();return false}
        return true
    }
    private fun select():MiniPassiveGattOp?{
        val selector=receiver.selector()?:return fail()
        state=State.WRITE;return MiniPassiveGattOp.WriteSelector(selector)
    }
    fun begin(now:Long):MiniPassiveGattOp?{
        if(state!=State.READY||!tick(now))return fail()
        return select()
    }
    fun writeDone(now:Long,success:Boolean):MiniPassiveGattOp?{
        if(state!=State.WRITE||!success||!tick(now))return fail()
        state=State.READ;return MiniPassiveGattOp.ReadPage
    }
    fun readDone(now:Long,success:Boolean,bytes:ByteArray):MiniPassiveGattOp?{
        if(state!=State.READ||!success||!tick(now))return fail()
        return when(receiver.accept(now,bytes)){
            MiniPassivePageState.MORE->select()
            MiniPassivePageState.COMPLETE->{state=State.COMPLETE;null}
            MiniPassivePageState.FAILED->fail()
        }
    }
    fun take():MiniPassiveWindow?{
        if(!complete)return null
        return receiver.take().also{close()}
    }
    override fun close(){receiver.close();state=State.CLOSED}
}
