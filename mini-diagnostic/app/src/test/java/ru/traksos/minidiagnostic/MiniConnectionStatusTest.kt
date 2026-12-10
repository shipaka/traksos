package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniConnectionStatusTest {
    private val adapter=MiniAdapterKind.AUTOCOM
    private val ready=MiniBenchState().select(adapter)
    private fun ui(bench:MiniBenchState=ready,health:MiniBluetoothHealth=MiniBluetoothHealth.READY,
        probing:Boolean=false,opened:Boolean=false,selected:Boolean=true,demo:Boolean=false,journal:String="",retained:Boolean=false)=
        MiniConnectionStatus.derive(adapter,health,selected,bench,probing,opened,"details",journal,demo,retainedLink=retained)
    @Test fun retainedBluetoothDoesNotClaimEcuConnection(){
        val running=ready.begin()
        val completed=running.complete(running.epoch,adapter,MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"OK"))
        val status=ui(completed,opened=true,retained=true)
        assertEquals(MiniConnectionTone.OPEN,status.tone)
        assertEquals("Bluetooth подключён",status.clientView().link)
        assertEquals("Подключён",status.clientView().compactLabels().adapter)
        assertEquals("ЭБУ: не подключён",status.ecu)
        assertFalse(status.historical)
        assertEquals("Не подключён",ui(completed,opened=false,retained=true).link)
        assertEquals("Не подключён",ui(completed,health=MiniBluetoothHealth.OFF,opened=true,retained=true).link)
        assertEquals("Не подключён",ui(completed,opened=true,selected=false,retained=true).link)
        assertFalse(completed.liveEcuAllowed())
    }
    @Test fun pairedSearchReportsNotFoundOnlyAfterSuccessfulEnumeration(){
        val ready=MiniBluetoothHealth.READY
        assertTrue(miniPairedSearchLabel(MiniBluetoothHealth.PERMISSION_REQUIRED,false,false,false).contains("нужно разрешение"))
        assertFalse(miniPairedSearchLabel(ready,true,false,false).contains("не найден"))
        assertFalse(miniPairedSearchLabel(MiniBluetoothHealth.OFF,true,true,false).contains("не найден"))
        assertEquals("Выберите диагностический адаптер",miniPairedSearchLabel(ready,true,true,true))
        assertEquals("Адаптер не найден среди сопряжённых устройств",miniPairedSearchLabel(ready,true,true,false))
    }
    @Test fun pastSuccessfulProbeIsNotConnected(){
        val running=ready.begin()
        val completed=running.complete(running.epoch,adapter,MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"OK"))
        val status=ui(completed,opened=true)
        assertEquals("Не подключён",status.link)
        assertEquals("ЭБУ: не подключён",status.ecu)
        assertTrue(status.historical)
    }
    @Test fun openingAndOpenedAreDifferentFromEcuConnection(){
        assertEquals(MiniConnectionTone.WORKING,ui(ready.begin(),probing=true).tone)
        val connected=ui(ready.begin(),probing=true,opened=true)
        assertEquals(MiniConnectionTone.OPEN,connected.tone)
        assertEquals("ЭБУ: не подключён",connected.ecu)
    }
    @Test fun bluetoothFailureOverridesOldSocketFlag(){
        for(h in listOf(MiniBluetoothHealth.OFF,MiniBluetoothHealth.PERMISSION_REQUIRED,
            MiniBluetoothHealth.UNSUPPORTED,MiniBluetoothHealth.PAIRING_LOST)){
            val status=ui(ready.begin(),h,probing=true,opened=true)
            assertEquals(MiniConnectionTone.ERROR,status.tone)
            assertEquals("Не подключён",status.link)
        }
    }
    @Test fun failedAndCancelledAreNotConnected(){
        val running=ready.begin()
        val failed=running.complete(running.epoch,adapter,MiniBenchResult(MiniBenchOutcome.FAILED,"timeout"))
        assertEquals(MiniConnectionTone.ERROR,ui(failed).tone)
        assertEquals("Не подключён",ui(running.cancel()).link)
    }
    @Test fun demoDoesNotSimulatePhysicalConnection(){
        val status=ui(demo=true)
        assertEquals("Не подключён",status.link)
        assertTrue(status.ecu.contains("ДЕМО"))
    }
    @Test fun missingSelectionAndJournalErrorAreVisible(){
        assertTrue(ui(selected=false).hint.contains("Выберите"))
        assertEquals(MiniConnectionTone.ERROR,ui(journal="Ошибка записи журнала").tone)
    }
    @Test fun compactTextDistinguishesTransportFromEcu(){
        val probing=ui(ready.begin(),probing=true,opened=true).clientView().compactLabels()
        assertEquals("Проверка связи",probing.adapter)
        assertEquals("Не подключён",probing.ecu)
        val running=ready.begin()
        val completed=running.complete(running.epoch,adapter,MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"OK"))
        assertEquals("Не подключён",ui(completed).clientView().compactLabels().adapter)
    }
    @Test fun compactTextExposesFailureAndDemo(){
        val failed=ui(health=MiniBluetoothHealth.OFF).clientView().compactLabels()
        assertEquals("Нет связи",failed.adapter)
        assertEquals("Не подключён",failed.ecu)
        assertEquals("Демо · нет связи",ui(demo=true).clientView().compactLabels().ecu)
    }
    @Test fun demoStreamStatusRemainsExplicitlySimulated(){
        val states=mapOf("данные поступают" to "Демо · поток",
            "обрыв" to "Демо · обрыв","восстановление" to "Демо · восстановление",
            "данные устарели" to "Демо · устарели","ожидание данных" to "Демо · ожидание")
        states.forEach{(state,label)->
            assertEquals(label,ui(demo=true).copy(ecu="ЭБУ: нет реальной связи · ДЕМО: "+state).clientView().compactLabels().ecu)
        }
    }
    @Test fun narrowStatusKeepsTextInsteadOfDecorativeIcons(){
        assertFalse(miniConnectionShowIcons(240f,1f))
        assertFalse(miniConnectionShowIcons(360f,1.4f))
        assertTrue(miniConnectionShowIcons(360f,1f))
    }

    @Test fun clientStatusPreservesUnknownAndMissingSelection(){
        val unknown=ui(health=MiniBluetoothHealth.UNKNOWN).clientView()
        assertEquals("Не подтверждён",unknown.link)
        assertEquals("Не подтверждён",unknown.compactLabels().adapter)
        assertTrue(unknown.hint.contains("Проверяем"))
        assertTrue(ui(selected=false).clientView().hint.contains("Выберите"))
        assertEquals("Проверка остановлена",ui(ready.begin().cancel()).clientView().hint)
    }
    @Test fun journalWarningRemainsVisibleAfterFailedProbe(){
        val running=ready.begin()
        val failed=running.complete(running.epoch,adapter,MiniBenchResult(MiniBenchOutcome.FAILED,"timeout"))
        val status=ui(failed,journal="Ошибка записи журнала").clientView()
        assertEquals(MiniConnectionTone.ERROR,status.tone)
        assertTrue(status.hint.contains("журнал"))
        assertEquals("Не подключён",status.link)
    }
}
