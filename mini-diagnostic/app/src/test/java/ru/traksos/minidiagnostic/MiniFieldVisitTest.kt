package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import java.nio.file.Files
import org.junit.Assert.*
import org.junit.Test

class MiniFieldVisitTest {
    private val groups get()=miniDriverIndex.entries.single{it.key.maker=="Isuzu"}.value

    @Test fun ordinaryMakeAndModelFlow(){
        val brands=MiniFieldKind.brands(miniDriverIndex.keys)
        assertEquals(1,brands.count{it.maker=="Daewoo"})
        assertEquals(1,brands.count{it.maker=="Isuzu"})
        assertTrue(MiniFieldKind.matchBrand("Daewoo","дэу"))
        assertTrue(MiniFieldKind.matchBrand("Isuzu","исузу"))
        assertEquals(listOf(MiniFieldKind.NOVUS),MiniFieldKind.models("Daewoo"))
        assertTrue(MiniFieldKind.models("Scania").isEmpty())
        val models=MiniFieldKind.models("Isuzu")
        assertEquals(listOf(MiniFieldKind.ELF,MiniFieldKind.FORWARD,MiniFieldKind.GIGA),models)
        for(alias in listOf("NQR90","NPR","NNR","ELF","Эльф"))assertTrue(alias,MiniFieldKind.ELF.matches(alias))
        for(alias in listOf("FSR34","FVR","Forward","6HK1"))assertTrue(alias,MiniFieldKind.FORWARD.matches(alias))
        assertFalse(MiniFieldKind.ELF.matches("FVR"))
        val all=models.flatMap{it.choices(groups)}.map{it.second}
        assertTrue(all.all{it.current()})
        assertTrue(all.filter{it.truck==null && !it.isFNetwork}.all{it.primary.single()==MiniDriverStep.Engine(MiniObdVehicle.FIELD_AUTO)})
        val direct=MiniProtocolGuide.extraFamilies("Isuzu",groups).flatMap{it.plans.values.flatten()}
        val offered=(all+direct).map{it.steps(false)}.toSet()
        for(p in groups.flatMap{it.plans.values.flatten()})assertTrue(p.title,p.steps(false) in offered)
        for(m in MiniFieldKind.entries){
            val choices=m.choices(groups)
            assertEquals(choices.size,choices.map{it.second.steps(false)}.distinct().size)
            if(m==MiniFieldKind.NOVUS || m==MiniFieldKind.GIGA)assertEquals(1,choices.size)
            assertEquals(1,choices.count{it.second.truck==null && !it.second.isFNetwork})
        }
        assertEquals(4,MiniFieldKind.ELF.choices(groups).size)
        assertEquals(3,MiniFieldKind.FORWARD.choices(groups).size)
        val count=brands.sumOf{brand->
            MiniFieldKind.models(brand.maker).size.takeIf{it>0} ?: miniDriverIndex[brand].orEmpty().size
        }
        println("DRIVER_MENU makes="+brands.size+" models="+count)
    }

    @Test fun oneIdentifierPerPressWithoutFreeTextOrVin(){
        assertNull(MiniFieldVisit.start(MiniDriverPlan.trailer(false)))
        val plan=MiniDriverPlan.field(MiniFieldKind.NOVUS)
        val first=requireNotNull(MiniFieldVisit.start(plan))
        val next=requireNotNull(MiniFieldVisit.start(plan))
        assertNotEquals(first.id,next.id)
        assertTrue(first.id.matches(Regex("V[0-9A-F]{8}")))
        assertEquals("NOVUS",first.group)
        val p=MiniFieldKind.FORWARD.choices(groups).first().second
        assertEquals("ISUZU_F_2016",MiniFieldVisit.start(p)?.group)
        assertEquals(2,p.primary.size)
        assertTrue(first.id in first.journalLabel(plan.title))
        assertFalse(plan.copy(fieldKind=null).current())
        assertFalse(plan.copy(primary=listOf(MiniDriverStep.Scania)).current())
    }

    @Test fun zipIndexPreservesSeparateAttemptsIncludingFailure(){
        val p=MiniDriverPlan.field(MiniFieldKind.ELF)
        val v=requireNotNull(MiniFieldVisit.start(p))
        val w=requireNotNull(MiniFieldVisit.start(p))
        fun row(visit:MiniFieldVisit,events:List<String>,outcome:String)=
            listOf("START UTC_EPOCH_MS=123 MODE=obdCan")+
            events.map{"23 EVENT "+it}+
            listOf("33 RX 56 49 4E","44 END "+outcome+" private | SELECTED "+visit.journalLabel(p.title))
        val read=row(v,listOf("OBD614_CAN_11_500","FIELD_OBD_PID_MASK_D83A0011","OBD614_STORED_0",
            "OBD614_PENDING_2","FIELD_OBD_CHECK_REQUEST","FIELD_OBD_LAMP_ON_4","FIELD_OBD_RPM_VALUE_800_25"),"SPP_CONNECTED")
        val failed=row(w,listOf("OBD614_ISO_NOT_FOUND"),"SPP_NO_ECU_DATA")
        assertEquals(v.id+",ELF,obdCan,SPP_CONNECTED,11-500,D83A0011,0,2,ON,4,800.25,",MiniFieldVisit.row(read))
        assertEquals(w.id+",ELF,obdCan,SPP_NO_ECU_DATA,,,,,,,,",MiniFieldVisit.row(failed))
        assertNull(MiniFieldVisit.row(read.dropLast(1)))
        assertNull(MiniFieldVisit.row(read+failed))
        assertNull(MiniFieldVisit.row(read.map{it.replace("_ELF ·","_UNLISTED ·")}))
        val dir=Files.createTempDirectory("mini-field").toFile()
        try{
            val files=listOf(read,failed).mapIndexed{i,lines->dir.resolve(i.toString()+".log").apply{writeText(lines.joinToString("\n")+"\n")}}
            val out=ByteArrayOutputStream()
            MiniFieldVisit.write(out,files)
            val lines=out.toString("UTF-8").trimEnd().lines()
            assertEquals(listOf(MiniFieldVisit.header,MiniFieldVisit.row(read),MiniFieldVisit.row(failed)),lines)
            assertFalse(lines.any{"private" in it || "56 49 4E" in it})
        }finally{dir.deleteRecursively()}
    }
}
