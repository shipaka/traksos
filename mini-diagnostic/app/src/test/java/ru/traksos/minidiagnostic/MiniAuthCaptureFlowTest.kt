package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import javax.crypto.spec.SecretKeySpec

class MiniAuthCaptureFlowTest {
    @Test fun confirmedGattFlowRequiresBothCaptures(){
        val key=SecretKeySpec(ByteArray(32){it.toByte()},"HmacSHA256")
        val id=ByteArray(16){it.toByte()};val p=ByteArray(32){(it+32).toByte()};val a=ByteArray(32){(it+64).toByte()}
        fun tag(role:MiniAdapterAuth.Role)=MiniAdapterAuth.proof(key,role,id,p,a)
        val sessionKey=tag(MiniAdapterAuth.Role.SESSION_KEY)
        val transport=MiniAuthPhoneTransport(id,key,0,p)
        val plan=MiniAuthGattPlan(transport,includeCaptures=true)
        var now=1L
        var op=plan.begin(now)
        fun drain(){
            while(op is MiniAuthGattOp.Write&&(op as MiniAuthGattOp.Write).target==MiniAuthGattOp.Target.INPUT)
                op=plan.writeDone(++now,MiniAuthGattOp.Target.INPUT)
        }
        fun deliver(k:MiniAuthMessage,body:ByteArray){
            assertEquals(k.size,body.size)
            for((i,frame) in MiniAuthBleFraming.encode(k,body).withIndex()){
                val select=op as MiniAuthGattOp.Write
                assertEquals(MiniAuthGattOp.Target.SELECT,select.target)
                assertArrayEquals(byteArrayOf(k.wire.toByte(),i.toByte()),select.bytes)
                assertEquals(MiniAuthGattOp.ReadPage,plan.writeDone(++now,MiniAuthGattOp.Target.SELECT))
                op=plan.readDone(++now,frame)
            }
        }
        drain();deliver(MiniAuthMessage.ADAPTER_PROOF,id+a+tag(MiniAdapterAuth.Role.ADAPTER))
        drain();deliver(MiniAuthMessage.CONFIRM,tag(MiniAdapterAuth.Role.CONFIRM))
        val peer=MiniHeartbeatSession(sessionKey,false,now)
        drain();deliver(MiniAuthMessage.ADAPTER_HEARTBEAT,peer.next(++now)!!)
        deliver(MiniAuthMessage.CAN_CAPTURE,MiniAuthenticatedCapture.seal(sessionKey,MiniCaptureKind.CAN,1))
        assertFalse(plan.complete)
        drain();deliver(MiniAuthMessage.ADAPTER_HEARTBEAT,peer.next(++now)!!)
        deliver(MiniAuthMessage.KLINE_CAPTURE,MiniAuthenticatedCapture.seal(sessionKey,MiniCaptureKind.KLINE,2))
        assertFalse(plan.complete)
        assertNull(transport.finishCaptureReview())
        drain();deliver(MiniAuthMessage.ADAPTER_HEARTBEAT,peer.next(++now)!!)
        assertNull(op);assertTrue(plan.complete)
        val report=plan.report!!
        assertEquals(2,report.sections.size)
        assertTrue(report.sections[0].lines.any{it.contains("Кадров: 8")})
        assertTrue(report.sections[1].lines.any{it.contains("Кадров KWP: 2")})
    }
}
