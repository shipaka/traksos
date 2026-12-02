package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import javax.crypto.spec.SecretKeySpec

class MiniAuthBleFramingTest {
    @Test fun allFixedMessagesRoundTrip(){
        for(k in MiniAuthMessage.entries){
            val bytes=ByteArray(k.size){it.toByte()}
            val frames=MiniAuthBleFraming.encode(k,bytes)
            val r=MiniAuthFrameReceiver(k,0)
            for((i,f) in frames.withIndex()){
                assertEquals(20,f.size)
                assertEquals(if(i==frames.lastIndex)MiniAuthFrameState.COMPLETE else MiniAuthFrameState.MORE,r.accept(f,i.toLong()))
            }
            assertArrayEquals(bytes,r.take(frames.size.toLong()));assertNull(r.take(frames.size.toLong()+1))
        }
    }
    @Test fun orderingPaddingAndTimeoutFail(){
        val k=MiniAuthMessage.PHONE_HEARTBEAT
        val frames=MiniAuthBleFraming.encode(k,ByteArray(k.size))
        assertEquals(MiniAuthFrameState.FAILED,MiniAuthFrameReceiver(k,0).accept(frames[1],1))
        val r=MiniAuthFrameReceiver(k,0)
        r.accept(frames[0],1);assertEquals(MiniAuthFrameState.FAILED,r.accept(frames[0],2))
        val p=MiniAuthFrameReceiver(k,0)
        p.accept(frames[0],1);p.accept(frames[1],2)
        assertEquals(MiniAuthFrameState.FAILED,p.accept(frames[2].also{it[19]=1},3))
        assertFalse(MiniAuthFrameReceiver(k,0).tick(500))
    }
    @Test fun phoneHandshakeThroughFragmentsAndHeartbeat(){
        val key=SecretKeySpec(ByteArray(32){it.toByte()},"HmacSHA256")
        val id=ByteArray(16){it.toByte()};val p=ByteArray(32){(it+32).toByte()};val a=ByteArray(32){(it+64).toByte()}
        fun tag(role:MiniAdapterAuth.Role)=MiniAdapterAuth.proof(key,role,id,p,a)
        val phone=MiniAuthPhoneTransport(id,key,0,p)
        assertEquals(3,phone.start(1)!!.size)
        fun deliver(kind:MiniAuthMessage,body:ByteArray,now:Long):List<ByteArray> {
            var out=emptyList<ByteArray>()
            for((i,f) in MiniAuthBleFraming.encode(kind,body).withIndex())out=phone.receive(now+i,f)!!
            return out
        }
        assertEquals(2,deliver(MiniAuthMessage.ADAPTER_PROOF,id+a+tag(MiniAdapterAuth.Role.ADAPTER),2).size)
        assertTrue(deliver(MiniAuthMessage.CONFIRM,tag(MiniAdapterAuth.Role.CONFIRM),10).isEmpty())
        assertEquals(MiniAuthPhoneTransport.Phase.HEARTBEAT_READY,phone.phase)
        val peer=MiniHeartbeatSession(tag(MiniAdapterAuth.Role.SESSION_KEY),false,11)
        val r=MiniAuthFrameReceiver(MiniAuthMessage.PHONE_HEARTBEAT,12)
        for((i,f) in phone.nextHeartbeat(12)!!.withIndex())r.accept(f,12L+i)
        assertTrue(peer.accept(15,r.take(15)!!))
        deliver(MiniAuthMessage.ADAPTER_HEARTBEAT,peer.next(16)!!,16)
        assertEquals(MiniAuthPhoneTransport.Phase.HEARTBEAT_READY,phone.phase)
        phone.close();assertNull(phone.nextHeartbeat(20))
    }
}
