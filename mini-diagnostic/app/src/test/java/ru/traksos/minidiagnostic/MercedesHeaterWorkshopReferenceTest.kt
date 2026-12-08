package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesHeaterWorkshopReferenceTest {
    private val ref=MercedesHeaterWorkshopReference
    private val stc=MercedesHeaterWorkshopReference.Scope(ref.STC,"Air Top 2000 STC D",24)
    private val d2=MercedesHeaterWorkshopReference.Scope(ref.AIR,"Airtronic D2",24)
    private val d4=MercedesHeaterWorkshopReference.Scope(ref.AIR,"Airtronic D4",24)
    @Test fun exactScopeAndRevision(){
        assertEquals(15,ref.webasto.size)
        assertEquals(51,ref.airtronic.size)
        assertEquals(15,ref.webasto.map{it.code}.distinct().size)
        assertEquals(51,ref.airtronic.map{it.code}.distinct().size)
        assertNull(ref.card(stc,"020"))
        assertNull(ref.card(d2,"F09"))
        assertNull(ref.card(stc.copy(model="Air Top 2000"),"F09"))
        assertNull(ref.card(stc.copy(voltage=48),"F09"))
        assertNull(ref.card(d2,"022"))
        assertNotNull(ref.card(d2.copy(newControl=true),"022"))
        assertNull(ref.card(d2,"018"))
        assertNotNull(ref.card(d2.copy(hKit=true),"018"))
    }
    @Test fun separateComponentMeasurements(){
        assertTrue(MiniFullRepairCatalog.mercedesHeater(stc,"F09")!!.measurements.any{it.contains("1,125–1,375")})
        assertTrue(MiniFullRepairCatalog.mercedesHeater(stc.copy(voltage=12),"F09")!!.measurements.any{it.contains("0,263–0,323")})
        assertTrue(MiniFullRepairCatalog.mercedesHeater(d2,"020")!!.measurements.any{it.contains("1,2–2,0")})
        assertTrue(ref.card(d2,"048")!!.measurements.any{it.contains("36,0 ±1,8")})
        assertTrue(ref.card(d2,"052")!!.measurements.any{it.contains("3,5–4,3 мл за 90 с")})
        assertTrue(ref.card(d4,"052")!!.measurements.any{it.contains("5,0–6,0 мл за 105 с")})
        assertTrue(ref.card(d2,"033")!!.measurements.any{it.contains("5000")&&it.contains("18,0 В")})
        assertTrue(ref.card(d4,"033")!!.measurements.any{it.contains("4400")&&it.contains("18,5 В")})
    }
    @Test fun sensorPointGates(){
        assertEquals(10,ref.roomSensor.size)
        assertEquals(13,ref.overheatSensor.size)
        assertEquals(10,ref.flameSensor.size)
        assertNull(ref.sensorPoint(d2,"room",null,20))
        assertEquals(1895.0,ref.sensorPoint(d2,"room","251774890300",20)!!.min,0.0)
        assertNull(ref.sensorPoint(stc,"room","251774890300",20))
        assertNull(ref.sensorPoint(d2,"room","251774890300",21))
        assertNull(ref.sensorPoint(d2,"flame","MANUAL_COMBINATION_SENSOR_CONFIRMED",-20))
        assertEquals(59.3,ref.sensorPoint(d2,"overheat","MANUAL_COMBINATION_SENSOR_CONFIRMED",20)!!.min,0.0)
    }
    @Test fun existingZheAndHzrCardsRemainSeparate(){
        val zhe=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_ZHE,"0302")!!
        assertTrue(zhe.checks.any{it.contains("X145")})
        assertTrue(zhe.checks.any{it.contains("не преобразовывать")})
        val hzr=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_HZR,"0501")!!
        assertTrue(hzr.checks.any{it.contains("Airtronic к HZR не относятся")})
        assertTrue(hzr.measurements.none{it.contains("1895")})
        assertTrue(ref.card(d2,"015")!!.checks.any{it.contains("аппаратная")})
        assertTrue(ref.card(stc,"F05")!!.checks.any{it.contains("нет отдельного датчика пламени")})
    }
}
