package ru.traksos.minidiagnostic

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import org.junit.Assert.*
import org.junit.Test

class MiniOemRowDeliveryTest {
    private fun identity(id:String="S6_00")=MiniScanBlock(id,"ЭБУ",emptyList(),false,
        responded=true,readNote="Блок ответил. Список ошибок ещё не получен.")
    private fun previous()=MiniScanBlock("S6_00","Двигатель",listOf("Код 4106"),true)

    @Test fun queuedIdentitySurvivesCancellationBeforeItsUiCallback(){
        val scan=MiniScanState()
        scan.rows=listOf(previous())
        scan.beginScania("00")
        val queue=MiniOemRowDelivery()
        val fresh=identity()
        assertTrue(queue.offer(fresh,"Ответ получен"))
        val scheduled={MiniOemRowDelivery.deliver(queue.drain(),scan::updateScania)}
        // Same order as cancelProbe: capture/deliver first, then stop the UI.
        assertTrue(MiniOemRowDelivery.deliver(queue.close(true),scan::updateScania))
        scan.restorePreviousIfNoResponse()
        scan.running=false
        scheduled()
        assertFalse(queue.offer(previous(),"Поздний ответ"))
        scheduled()
        assertFalse(scan.showingPrevious)
        assertEquals(listOf(fresh),scan.rows)
        assertFalse(scan.rows.single().complete)
        assertTrue(scan.rows.single().codes.isEmpty())
    }

    @Test fun timeoutWithNoFinalBlocksKeepsAlreadyReceivedCodes(){
        val scan=MiniScanState()
        scan.rows=listOf(previous())
        scan.beginScania("00")
        val queue=MiniOemRowDelivery()
        val fresh=MiniScanBlock("S6_00","Двигатель",listOf("Код 576"),false,responded=true)
        queue.offer(fresh,"Список получен, ждём закрытия")
        MiniOemRowDelivery.deliver(queue.close(true),scan::updateScania)
        scan.accept(MiniBenchResult(MiniBenchOutcome.FAILED,"Истекло время проверки SPP"),null)
        scan.running=false
        assertEquals(listOf(fresh),scan.rows)
        assertFalse(scan.showingPrevious)
        assertFalse(scan.rows.single().complete)
        assertNull(scan.rows.single().oemReference)
        assertTrue(queue.drain().isEmpty())
    }

    @Test fun replacementDiscardsOldQueueAndLateCallbacksCannotReachNewRead(){
        val oldQueue=MiniOemRowDelivery()
        val visible=mutableListOf<MiniScanBlock>()
        val receive:(MiniScanBlock,String)->Unit={row,_->visible.add(row)}
        oldQueue.offer(previous(),"Старый сеанс")
        val oldCallback={MiniOemRowDelivery.deliver(oldQueue.drain(),receive)}
        assertTrue(oldQueue.close(false).isEmpty())
        val newQueue=MiniOemRowDelivery()
        val fresh=identity()
        newQueue.offer(fresh,"Новый сеанс")
        oldCallback()
        assertFalse(oldQueue.offer(previous(),"Запоздалый worker"))
        MiniOemRowDelivery.deliver(newQueue.drain(),receive)
        oldCallback()
        assertEquals(listOf(fresh),visible)
    }

    @Test fun closingKeepsLatestObservationOfEveryBlockExactlyOnce(){
        val queue=MiniOemRowDelivery()
        val first=MiniScanBlock("S6_00","Двигатель",listOf("Код 576"),true)
        val second=identity("S6_0B")
        val third=MiniScanBlock("S6_17","Приборы",emptyList(),false)
        queue.offer(identity(),"Двигатель ответил")
        queue.offer(first,"Двигатель прочитан")
        queue.offer(second,"Тормоза ответили")
        queue.offer(third,"Ожидаем приборы")
        val captured=queue.close(true)
        assertEquals(listOf(first,second,third),captured.map{it.row})
        assertEquals(listOf("Двигатель прочитан","Тормоза ответили","Ожидаем приборы"),captured.map{it.note})
        assertTrue(queue.close(true).isEmpty())
        assertTrue(queue.close(false).isEmpty())
        assertTrue(queue.drain().isEmpty())
        assertFalse(queue.offer(previous(),"Поздно"))
    }

    @Test fun normalDispatchDoesNotReplayRowsWhenTheReadCloses(){
        val queue=MiniOemRowDelivery()
        val visible=mutableListOf<MiniScanBlock>()
        val receive:(MiniScanBlock,String)->Unit={row,_->visible.add(row)}
        val fresh=identity()
        queue.offer(fresh,"Ответ получен")
        MiniOemRowDelivery.deliver(queue.drain(),receive)
        MiniOemRowDelivery.deliver(queue.close(true),receive)
        assertEquals(listOf(fresh),visible)
    }

    @Test fun deferredObservationDoesNotBorrowMutableRecordLists(){
        val queue=MiniOemRowDelivery()
        val codes=mutableListOf("Код 576")
        val spns=mutableSetOf(123)
        queue.offer(MiniScanBlock("S6_00","Двигатель",codes,false,faultSpns=spns),"Получено")
        codes.clear()
        spns.clear()
        val captured=queue.close(true).single().row
        assertEquals(listOf("Код 576"),captured.codes)
        assertEquals(setOf(123),captured.faultSpns)
    }

    @Test fun failedUiCallbackCannotReopenClosedQueueOrDiscardOtherBlocks(){
        val queue=MiniOemRowDelivery()
        queue.offer(identity(),"Двигатель")
        queue.offer(identity("S6_0B"),"Тормоза")
        val observed=mutableListOf<String>()
        val captured=queue.close(true)
        assertFalse(MiniOemRowDelivery.deliver(captured){row,_->
            observed.add(row.id)
            if(row.id=="S6_00")throw IllegalStateException("synthetic UI failure")
        })
        assertEquals(listOf("S6_00","S6_0B"),observed)
        assertFalse(queue.offer(previous(),"Поздний ответ"))
        assertTrue(queue.drain().isEmpty())
    }

    @Test fun concurrentOfferIsEitherCapturedByCloseOrRejected(){
        repeat(30){
            val queue=MiniOemRowDelivery()
            val ready=CountDownLatch(1)
            val go=CountDownLatch(1)
            val done=CountDownLatch(1)
            val accepted=AtomicBoolean(false)
            val fresh=identity()
            val worker=Thread {
                ready.countDown()
                go.await()
                accepted.set(queue.offer(fresh,"Ответ получен"))
                done.countDown()
            }
            worker.isDaemon=true
            worker.start()
            assertTrue(ready.await(5,TimeUnit.SECONDS))
            go.countDown()
            val captured=queue.close(true)
            assertTrue(done.await(5,TimeUnit.SECONDS))
            assertEquals(if(accepted.get())listOf(fresh) else emptyList<MiniScanBlock>(),captured.map{it.row})
            assertTrue(queue.drain().isEmpty())
            assertFalse(queue.offer(previous(),"Поздний ответ"))
        }
    }
}
