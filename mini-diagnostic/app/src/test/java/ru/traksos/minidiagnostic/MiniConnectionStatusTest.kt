package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniConnectionStatusTest {
    private val adapter=MiniAdapterKind.AUTOCOM
    private val ready=MiniBenchState().select(adapter)
    private fun ui(bench:MiniBenchState=ready,health:MiniBluetoothHealth=MiniBluetoothHealth.READY,
        probing:Boolean=false,opened:Boolean=false,selected:Boolean=true,demo:Boolean=false,journal:String="",retained:Boolean=false,blocked:Boolean=false,
        live:MiniLiveSppState=MiniLiveSppState.NONE,sync:Boolean=false)=
        MiniConnectionStatus.derive(adapter,health,selected,bench,probing,opened,"details",journal,demo,retainedLink=retained,transportBlocked=blocked,liveSpp=live,syncPending=sync)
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
    @Test fun phoneAdapterAndMachineAreSeparateStages(){
        val paired=ui().clientView().stages()
        assertEquals("Включён",paired.phone)
        assertEquals("Autocom / Delphi · не подключён",paired.adapter)
        assertEquals("Связь не подтверждена",paired.vehicle)
        val running=ready.begin()
        val done=running.complete(running.epoch,adapter,MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"OK"))
        val connected=ui(done,opened=true,retained=true).clientView().stages()
        assertEquals("Autocom / Delphi · подключён",connected.adapter)
        assertEquals(paired.vehicle,connected.vehicle)
        val lost=ui(done,health=MiniBluetoothHealth.PAIRING_LOST,opened=true,retained=true).clientView().stages()
        assertEquals("Включён",lost.phone)
        assertEquals("Autocom / Delphi · нет связи",lost.adapter)
        assertEquals("Выключен",ui(health=MiniBluetoothHealth.OFF).clientView().stages().phone)
        assertEquals("Демо · нет связи",ui(demo=true).clientView().stages().vehicle)
    }
    @Test fun narrowFailedAdapterDoesNotImplyPhoneBluetoothIsOff(){
        val running=ready.begin()
        val failed=running.complete(running.epoch,adapter,MiniBenchResult(MiniBenchOutcome.FAILED,"timeout"))
        val error=ui(failed).clientView()
        assertEquals(MiniBluetoothHealth.READY,error.bluetoothHealth)
        assertEquals(MiniConnectionTone.ERROR,error.tone)
        assertEquals("Bluetooth включён · адаптер без связи",error.narrowHeadline())
        assertEquals("Включён",error.stages().phone)
        assertEquals("Autocom / Delphi · нет связи",error.stages().adapter)
        assertEquals("Не подключён",error.link)
        assertTrue(error.historical)
        assertFalse(error.retainedLink)
        assertEquals("Bluetooth выключен",ui(failed,health=MiniBluetoothHealth.OFF).clientView().narrowHeadline())
        assertEquals("Bluetooth · отключение не подтверждено",ui(failed,blocked=true).clientView().narrowHeadline())
        assertEquals("Bluetooth · сопряжение потеряно",ui(failed,health=MiniBluetoothHealth.PAIRING_LOST).clientView().narrowHeadline())
        assertEquals("Bluetooth · нужно разрешение",ui(failed,health=MiniBluetoothHealth.PERMISSION_REQUIRED).clientView().narrowHeadline())
    }
    @Test fun narrowBluetoothKeepsPermissionAndTransportStatesTruthful(){
        assertEquals("Bluetooth · нужно разрешение",ui(health=MiniBluetoothHealth.PERMISSION_REQUIRED).clientView().narrowHeadline())
        assertEquals("Bluetooth · сопряжение потеряно",ui(health=MiniBluetoothHealth.PAIRING_LOST).clientView().narrowHeadline())
        assertEquals("Bluetooth выключен",ui(health=MiniBluetoothHealth.OFF).clientView().narrowHeadline())
        assertFalse(miniCanSearchBluetooth(false,MiniBluetoothHealth.READY,false))
        assertFalse(miniCanSearchBluetooth(true,MiniBluetoothHealth.OFF,false))
        assertFalse(miniCanSearchBluetooth(true,MiniBluetoothHealth.READY,true))
        assertTrue(miniCanSearchBluetooth(true,MiniBluetoothHealth.READY,false))
        assertTrue(miniCanSearchBluetooth(true,MiniBluetoothHealth.PAIRING_LOST,false))
    }
    @Test fun journalWarningRemainsVisibleAfterFailedProbe(){
        val running=ready.begin()
        val failed=running.complete(running.epoch,adapter,MiniBenchResult(MiniBenchOutcome.FAILED,"timeout"))
        val status=ui(failed,journal="Ошибка записи журнала").clientView()
        assertEquals(MiniConnectionTone.ERROR,status.tone)
        assertTrue(status.hint.contains("журнал"))
        assertEquals("Не подключён",status.link)
    }
    @Test fun failedTeardownWarningSurvivesCustomerAndNarrowViews(){
        for(h in MiniBluetoothHealth.entries){
            val status=ui(health=h,blocked=true).clientView()
            assertTrue(status.transportBlocked)
            assertFalse(status.retainedLink)
            assertEquals(MiniConnectionTone.ERROR,status.tone)
            assertEquals("Отключение не подтверждено",status.link)
            assertEquals("Bluetooth · отключение не подтверждено",status.narrowHeadline())
            assertEquals("Подключения заблокированы",status.compactLabels().adapter)
            assertEquals(MiniSppTransportFence.CLOSE_UNCONFIRMED,status.hint)
        }
    }
    @Test fun blockedTransportOverridesStaleConnectedState(){
        val running=ready.begin()
        val done=running.complete(running.epoch,adapter,MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"OK"))
        val status=ui(done,opened=true,retained=true,blocked=true).clientView()
        assertFalse(status.retainedLink)
        assertEquals(MiniConnectionTone.ERROR,status.tone)
        assertEquals(MiniSppTransportFence.CLOSE_UNCONFIRMED,status.hint)
    }

    @Test fun liveRetryOverridesHistoricalSuccessAndStaleSocket(){
        val running=ready.begin()
        val done=running.complete(running.epoch,adapter,MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"previous"))
        val status=ui(done,opened=true,retained=true,live=MiniLiveSppState.RECONNECTING).clientView()
        assertEquals(MiniConnectionTone.WORKING,status.tone)
        assertFalse(status.retainedLink)
        assertEquals("Восстановление связи",status.link)
        assertEquals("Восстановление связи",status.compactLabels().adapter)
        assertEquals("Bluetooth · восстановление связи",status.narrowHeadline())
        assertEquals("Связь не подтверждена",status.stages().vehicle)
        assertEquals("previous",done.result?.message)
    }
    @Test fun liveFailureOverridesHistoricalSuccessWithoutChangingResult(){
        val running=ready.begin()
        val done=running.complete(running.epoch,adapter,MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"previous"))
        val status=ui(done,live=MiniLiveSppState.FAILED).clientView()
        assertEquals(MiniConnectionTone.ERROR,status.tone)
        assertEquals("Нет связи",status.compactLabels().adapter)
        assertTrue(status.hint.contains("Адаптер не отвечает"))
        assertEquals("previous",done.result?.message)
    }
    @Test fun foregroundStateOnlyAppliesToSelectedDeviceAndLiveTransition(){
        for(phase in MiniSppPhase.entries){
            assertEquals(MiniLiveSppState.NONE,MiniLiveSppState.from(phase,false,2,true))
        }
        assertEquals(MiniLiveSppState.NONE,MiniLiveSppState.from(MiniSppPhase.IDLE,true,0,false))
        assertEquals(MiniLiveSppState.NONE,MiniLiveSppState.from(MiniSppPhase.CONNECTED,true,2,false))
        assertEquals(MiniLiveSppState.CONNECTING,MiniLiveSppState.from(MiniSppPhase.CONNECTING,true,0,false))
        assertEquals(MiniLiveSppState.RECONNECTING,MiniLiveSppState.from(MiniSppPhase.CONNECTING,true,0,true))
        assertEquals(MiniLiveSppState.RECONNECTING,MiniLiveSppState.from(MiniSppPhase.CONNECTING,true,1,false))
        assertEquals(MiniLiveSppState.FAILED,MiniLiveSppState.from(MiniSppPhase.FAILED,true,3,false))
    }
    @Test fun recoveryNeverHidesSafetyAndJournalWarnings(){
        val retry=MiniLiveSppState.RECONNECTING
        assertTrue(ui(blocked=true,live=retry).clientView().transportBlocked)
        assertEquals("Bluetooth выключен",ui(health=MiniBluetoothHealth.OFF,live=retry).clientView().hint)
        assertTrue(ui(journal="Ошибка записи журнала",live=retry).clientView().hint.contains("журнал"))
        assertEquals(MiniConnectionTone.NEUTRAL,ui(selected=false,live=retry).tone)
    }

    @Test fun pendingRecoveryDoesNotLookLikeEcuConnectionOrPhysicalDisconnect(){
        val view=ui(opened=true,retained=true,sync=true).clientView()
        assertTrue(view.retainedLink)
        assertTrue(view.syncPending)
        assertEquals("Bluetooth подключён · нужна проверка",view.narrowHeadline())
        assertEquals("Нужна проверка",view.compactLabels().adapter)
        assertEquals("Связь не подтверждена",view.stages().vehicle)
        assertEquals(MiniConnectionStatus.SYNC_NOTICE,view.hint)
    }

    @Test fun pendingRecoveryNeverMasksLossOrFenceOrJournalWarning(){
        assertFalse(ui(opened=true,retained=true,sync=true,health=MiniBluetoothHealth.OFF).syncPending)
        assertFalse(ui(opened=true,retained=true,sync=true,blocked=true).syncPending)
        assertFalse(ui(opened=true,retained=true,sync=true,selected=false).syncPending)
        val warning=ui(opened=true,retained=true,sync=true,journal="Ошибка записи журнала").clientView()
        assertTrue(warning.hint.contains("журнал"))
    }
}
