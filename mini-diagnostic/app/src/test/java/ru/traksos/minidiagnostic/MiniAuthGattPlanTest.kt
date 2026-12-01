package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import javax.crypto.spec.SecretKeySpec

class MiniAuthGattPlanTest {
    private val key=SecretKeySpec(ByteArray(32){it.toByte()},"HmacSHA256")
    private val id=ByteArray(16){it.toByte()}
    private val phone=ByteArray(32){(it+32).toByte()}
    private val adapter=ByteArray(32){(it+64).toByte()}
    private fun tag(role:MiniAdapterAuth.Role)=MiniAdapterAuth.proof(key,role,id,phone,adapter)
    private fun plan()=MiniAuthGattPlan(MiniAuthPhoneTransport(id,key,0,phone))
    @Test fun serializesAllWritesAndThreeHeartbeats(){
        val p=plan()
        var now=1L
        var op=p.begin(now)
        fun drainInputs(){
            while(op is MiniAuthGattOp.Write&&(op as MiniAuthGattOp.Write).target==MiniAuthGattOp.Target.INPUT)
                op=p.writeDone(++now,MiniAuthGattOp.Target.INPUT)
        }
        fun deliver(k:MiniAuthMessage,body:ByteArray){
            for((i,frame) in MiniAuthBleFraming.encode(k,body).withIndex()){
                val select=op as MiniAuthGattOp.Write
                assertEquals(MiniAuthGattOp.Target.SELECT,select.target)
                assertArrayEquals(byteArrayOf(k.wire.toByte(),i.toByte()),select.bytes)
                assertEquals(MiniAuthGattOp.ReadPage,p.writeDone(++now,MiniAuthGattOp.Target.SELECT))
                op=p.readDone(++now,frame)
            }
        }
        drainInputs()
        deliver(MiniAuthMessage.ADAPTER_PROOF,id+adapter+tag(MiniAdapterAuth.Role.ADAPTER))
        drainInputs()
        deliver(MiniAuthMessage.CONFIRM,tag(MiniAdapterAuth.Role.CONFIRM))
        val peer=MiniHeartbeatSession(tag(MiniAdapterAuth.Role.SESSION_KEY),false,now)
        repeat(3){
            drainInputs()
            deliver(MiniAuthMessage.ADAPTER_HEARTBEAT,peer.next(++now)!!)
        }
        assertNull(op);assertTrue(p.complete);assertFalse(p.failed)
    }
    @Test fun unexpectedCallbackAndTimeoutClose(){
        val p=plan();p.begin(1)
        assertNull(p.writeDone(2,MiniAuthGattOp.Target.SELECT));assertTrue(p.failed)
        val other=plan();other.begin(1);assertFalse(other.tick(501));assertTrue(other.failed)
    }
}
