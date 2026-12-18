package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class AutocomConnectionReportTest {
    @Test fun distinguishesUnavailableEmptyAndAbsentCache(){
        assertEquals(AutocomSppCache.UNKNOWN,AutocomConnectionReport.cache(null))
        assertEquals(AutocomSppCache.EMPTY,AutocomConnectionReport.cache(emptyList()))
        assertEquals(AutocomSppCache.ABSENT,AutocomConnectionReport.cache(listOf("00001800-0000-1000-8000-00805f9b34fb")))
        assertEquals(AutocomSppCache.PRESENT,AutocomConnectionReport.cache(listOf("00001101-0000-1000-8000-00805F9B34FB")))
    }
    @Test fun unknownDeviceTypeIsNotClassic(){
        assertEquals(AutocomDeviceType.UNKNOWN,AutocomConnectionReport.type(null))
        assertEquals(AutocomDeviceType.UNKNOWN,AutocomConnectionReport.type(99))
        assertEquals(AutocomDeviceType.CLASSIC,AutocomConnectionReport.type(1))
        assertEquals(AutocomDeviceType.LE,AutocomConnectionReport.type(2))
        assertEquals(AutocomDeviceType.DUAL,AutocomConnectionReport.type(3))
    }
    @Test fun onlyMatchingLiveAdapterCanShowOpenTransport(){
        assertEquals(MiniSppPhase.IDLE,AutocomConnectionReport.phaseForSelection(MiniSppPhase.CONNECTED,false))
        val active=AutocomConnectionReport.phaseForSelection(MiniSppPhase.CONNECTED,true)
        fun report(health:MiniBluetoothHealth, phase:MiniSppPhase, selected:Boolean=true)=
            AutocomConnectionReport.render(health,phase,selected,true,AutocomDeviceType.DUAL,AutocomSppCache.PRESENT,null,0,0)
        val ready=report(MiniBluetoothHealth.READY,active)
        assertTrue(ready.contains("2. Autocom: Bluetooth-канал SPP открыт."))
        assertTrue(ready.contains("3. Блок автомобиля: этим отчётом не проверяется."))
        for(health in MiniBluetoothHealth.entries.filter{it!=MiniBluetoothHealth.READY}){
            assertTrue(report(health,active).contains("2. Autocom: Открытый канал не подтверждён."))
        }
        assertFalse(report(MiniBluetoothHealth.READY,active,false).contains("SPP открыт"))
        assertTrue(report(MiniBluetoothHealth.READY,MiniSppPhase.FAILED).contains("не открылся или оборвался"))
    }
    @Test fun theSummaryPrecedesTechnicalDetailsEvenWithoutPermissions(){
        val text=AutocomConnectionReport.render(MiniBluetoothHealth.PERMISSION_REQUIRED,MiniSppPhase.IDLE,
            false,false,AutocomDeviceType.UNKNOWN,AutocomSppCache.UNKNOWN,null,0,0)
        val sections=text.split("\n\n",limit=2)
        assertEquals(2,sections.size)
        assertEquals(listOf("TrakSOS · Autocom · снимок состояния v1",
            "1. Телефон: Нет доступа к ближайшим устройствам.",
            "2. Autocom: Открытый канал не подтверждён.",
            "3. Блок автомобиля: этим отчётом не проверяется."),sections.first().lines())
        assertTrue(sections.last().startsWith("Bluetooth: PERMISSION_REQUIRED"))
    }
    @Test fun cachedSppDoesNotImplyLiveConnection(){
        val r=AutocomConnectionReport.render(MiniBluetoothHealth.READY,MiniSppPhase.IDLE,true,true,
            AutocomDeviceType.DUAL,AutocomSppCache.PRESENT,null,99,-1)
        assertTrue(r.contains("SPP в кеше UUID: PRESENT"))
        assertTrue(r.contains("Состояние владельца SPP: IDLE"))
        assertTrue(r.contains("NOT_OBSERVED"))
        assertTrue(r.contains("переподключения: 3"))
        assertTrue(r.contains("Локальных сеансов: 0"))
        assertTrue(r.contains("Связь с ЭБУ: не подтверждена"))
        assertFalse(r.contains("00001101"))
    }
}
