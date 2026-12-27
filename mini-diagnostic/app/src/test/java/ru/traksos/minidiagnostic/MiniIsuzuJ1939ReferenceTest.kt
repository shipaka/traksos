package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniIsuzuJ1939ReferenceTest {
    @Test fun allDocumentLabelsExistWithoutAddingFamilies() {
        val families=TruckCatalog.candidates.single{it.maker=="Isuzu"}.families
        val rows=MiniIsuzuJ1939Reference.entries
        assertEquals(23, rows.size)
        assertTrue(rows.all{it.make=="Isuzu" && it.models.isNotEmpty() && it.models.all{m->m in families}})
        assertTrue(rows.all{it.sources.isNotEmpty() && it.sources.all{s->s.startsWith("https://")} && it.limitation.isNotBlank()})
        val fg2013=rows.single{it.period.startsWith("Январь 2013")}
        assertEquals(setOf("F series","Forward"),fg2013.models.toSet())
        assertTrue(fg2013.sources.any{it=="https://www.isuzumex.com.mx/socioComercial/Forward/Sistema%20de%20Control%20del%20Motor%20Jon1%20-%20copia.pdf#page=44"})
        assertTrue(fg2013.sources.any{it.startsWith("https://ru.scribd.com/document/1041629737/")})
        val etm=rows.filter{it.period.startsWith("OEM ETM MGETM-WEN-0811")}
        assertEquals(2,etm.size)
        assertEquals(setOf("4HK1","6HK1"),etm.map{it.configuration.substringBefore(',')}.toSet())
        assertTrue(etm.all{it.models.toSet()==setOf("F series","Forward") &&
            it.sources==listOf("https://www.scribd.com/document/757084295/ISUZU-F-G-0811LH")})
        val fss=rows.single{it.period.startsWith("10.06.2022")}
        assertEquals(setOf("N series","Elf","F series","Forward"),fss.models.toSet())
        assertEquals(listOf("https://www.scribd.com/document/599948250/ISUZU-4HK1-Engine-Function-Structure-Operation-FSS"),fss.sources)
        assertTrue(fss.finding.contains("ISO CAN A50 H/A28 L") && fss.finding.contains("J1939 A94 H/A72 L"))
        val npr=rows.single{it.period.startsWith("MY2012, только США")}
        assertEquals(setOf("N series","Npr"),npr.models.toSet())
        assertTrue(npr.sources.single().startsWith("https://charm.li/Isuzu/2012/NPR-HD"))
        assertTrue(npr.finding.contains("500 кбит/с") && npr.limitation.contains("Не переносить"))
        val ftr=rows.single{it.period.startsWith("MY2018–2021")}
        assertEquals(listOf("FTR"),ftr.models)
        assertEquals(listOf("https://static.nhtsa.gov/odi/tsbs/2021/MC-10203919-0001.pdf#page=4",
            "https://www.isuzutruckservice.com/store.php?category=2"),ftr.sources)
        assertTrue(ftr.finding.contains("Allison DOC") && ftr.limitation.contains("Cummins"))

    }
    @Test fun differentConnectorsDoNotCreateOrExtendTransmissionProfiles(){
        val n=MiniIsuzuJ1939Reference.forModel("Isuzu","NQR").single{it.configuration.endsWith("B-79")}
        val f=MiniIsuzuJ1939Reference.forModel("Isuzu","F series").single{it.configuration.endsWith("FU23")}
        assertTrue(n.finding.contains("16 не используются") && f.finding.contains("питание 16"))
        assertTrue("F series" !in n.models && "NQR" !in f.models)
        for(model in listOf("F series","Forward","NQR","N series")){
            for(year in 2008..2009){
                assertEquals(MiniNetworkCoverage.UNBOUND,MiniNetworkCoverageIndex.status("Isuzu",model,year))
            }
        }
        assertEquals(MiniNetworkCoverage.CONFIRM,MiniNetworkCoverageIndex.status("Isuzu","NQR",2021))
    }

    @Test fun modelLookupIsMakeScopedAndExact() {
        assertTrue(MiniIsuzuJ1939Reference.forModel("Isuzu","Nqr").isNotEmpty())
        assertEquals(MiniIsuzuJ1939Reference.forModel("Isuzu","NQR"),MiniIsuzuJ1939Reference.forModel("Isuzu","Nqr"))
        assertTrue(MiniIsuzuJ1939Reference.forModel("Isuzu","NQR999").isEmpty())
        assertTrue(MiniIsuzuJ1939Reference.forModel("Scania","NQR").isEmpty())
    }
    @Test fun technicalDistinctionsRemainExplicit() {
        val rows=MiniIsuzuJ1939Reference.entries
        val n2008=rows.single{it.period.startsWith("MY2008, руководство 4HK1")}
        assertTrue(n2008.finding.contains("6H/14L") && n2008.finding.contains("контакт 7") && n2008.finding.contains("контакт 2"))
        assertTrue(n2008.limitation.contains("не доказывает SAE"))
        val fms=rows.single{it.configuration.contains("Body Builder")}
        assertTrue(fms.limitation.contains("НЕ штатный диагностический OBD"))
        assertTrue(rows.single{it.period.startsWith("MY2021")}.limitation.contains("Не переносить на дизель"))
    }
}
