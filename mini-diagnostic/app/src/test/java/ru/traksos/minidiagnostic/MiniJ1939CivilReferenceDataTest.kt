package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

/** Runs against the pure reference registry; no Android, no ECU I/O. */
class MiniJ1939CivilReferenceDataTest {
    @Test fun addedLabelsAreDistinctAndHaveOnlySourceNotes(){
        val additions=MiniJ1939CivilReference.additions.flatMap { row -> row.families.map{row.maker to it} }
        assertEquals(17,additions.size)
        assertEquals(17,additions.distinct().size)
        for((make,model) in additions){
            val rows=MiniJ1939CivilReference.forModel(make,model)
            assertFalse(rows.isEmpty())
            assertEquals(" · SAE: справка",MiniJ1939CivilReference.selectionNote(make,model))
            assertTrue(MiniJ1939CivilReference.text(make,model).contains("не подтверждает подключение"))
        }
        assertEquals(103,MiniJ1939CivilReference.entries.size)
        assertTrue(MiniJ1939CivilReference.text("Isuzu","H series").contains("GMLAN"))
        assertTrue(MiniJ1939CivilReference.text("MAN","M90").contains("MS5"))
        assertTrue(MiniJ1939CivilReference.text("DAF","XF 105").contains("3783"))
        val liebherr=MiniJ1939CivilReference.entries.filter{it.make=="КамАЗ" &&
            (it.sources.any{url->url.contains("liebherr-diesel-engines-for-kamaz.pdf")} ||
                it.sources.any{url->url.contains("elektricheskaya-skhema-KAMAZ-54901.pdf")})}
        assertEquals(2,liebherr.size)
        assertTrue(liebherr.all{it.models.toSet()==setOf("54901","К5") && it.limitation.contains("DM1/DM2")})
        assertFalse(MiniJ1939CivilReference.additions.any{it.maker=="Liebherr"})
        assertTrue(MiniJ1939CivilReference.entries.all{it.sources.isNotEmpty() &&
            it.sources.all{url->url.startsWith("https://")} && it.limitation.isNotBlank()})
    }

    @Test fun displayedNotesDoNotTransferBetweenVariants(){
        assertFalse(MiniJ1939CivilReference.text("Xcmg","Hanvan G7").isBlank())
        assertFalse(MiniJ1939CivilReference.text("Xcmg","HANVAN G7").isBlank())
        assertTrue(MiniJ1939CivilReference.text("Xcmg","Hanvan P7").isBlank())
        assertTrue(MiniJ1939CivilReference.text("HOWO","Hanvan G7").isBlank())
        assertTrue(MiniJ1939CivilReference.text("JAC","N75 EV").isBlank())
        assertTrue(MiniJ1939CivilReference.text("Tatra","Force").isBlank())
        assertTrue(MiniJ1939CivilReference.text("JAC","N90X").contains("не равна прежнему ISF3.8"))
        assertTrue(MiniJ1939CivilReference.text("JAC","N90").contains("ОТТС 05.11.2021–17.05.2024"))
    }

    @Test fun ivecoExistingExactLabelsSeparateLegacyAndModernDlc(){
        for(model in listOf("Eurocargo","Stralis","Trakker","EuroTrakker","Eurotrakker")){
            val row=MiniJ1939CivilReference.forModel("IVECO",model).single()
            assertTrue(row.finding.contains("30-pin"))
            assertTrue(row.limitation.contains("DM1/DM2"))
            assertTrue(row.limitation.contains("ISO 27145"))
            assertEquals(" · SAE: справка",MiniJ1939CivilReference.selectionNote("IVECO",model))
            assertTrue(MiniJ1939CivilReference.text("IVECO",model).contains("не подтверждает подключение"))
        }
        for(model in listOf("Eurocargo","Stralis","Trakker")){
            val row=MiniJ1939CivilReference.forModel("IVECO",model).single()
            assertTrue(row.finding.contains("H1/L9"))
            assertTrue(row.finding.contains("H6/L14"))
            assertTrue(row.finding.contains("99331070"))
        }
        val legacy=MiniJ1939CivilReference.forModel("IVECO","EuroTrakker").single()
        assertTrue(legacy.finding.contains("H21/L22"))
        assertTrue(legacy.finding.contains("L1/K2"))
        assertFalse(legacy.finding.contains("ECB2"))
        assertFalse(MiniJ1939CivilReference.forModel("IVECO","Trakker").single().finding.contains("Cursor 8/10/13"))
        for(model in listOf("EuroTrakker II","Trakker 380","EuroCargo 120E18","Stralis Hi-Way","S-Way","T-Way","X-Way","EuroStar","EuroTech")){
            assertTrue(MiniJ1939CivilReference.forModel("IVECO",model).isEmpty())
        }
        assertTrue(MiniJ1939CivilReference.forModel("DAF","Eurocargo").isEmpty())
        assertFalse(MiniJ1939CivilReference.additions.any{it.maker=="IVECO"})
    }

    @Test fun europeReferenceRowsDoNotEnableOrTransferRoutes(){
        for((make,model) in listOf("Scania" to "PGR","Scania" to "NTG","Scania" to "T","Scania" to "S",
                "Volvo" to "FH4","MAN" to "TGX","MAN" to "TGA","Mercedes-Benz" to "Actros MP4",
                "Mercedes-Benz" to "Actros MP5","Mercedes-Benz" to "Atego 2","Mercedes-Benz" to "Atego 3","Mercedes-Benz" to "Axor 2")){
            val row=MiniJ1939CivilReference.forModel(make,model).single()
            assertTrue(row.limitation.contains("DM1/DM2"))
            assertTrue(MiniJ1939CivilReference.text(make,model).contains("не подтверждает подключение"))
        }
        assertTrue(MiniJ1939CivilReference.forModel("MAN","TGX").single().finding.contains("ISO 27145 on CAN"))
        assertFalse(MiniJ1939CivilReference.forModel("MAN","TGL").single().finding.contains("ISO 27145 on CAN"))
        assertTrue(MiniJ1939CivilReference.forModel("Scania","NTG").single().finding.contains("green CAN C479"))
        assertTrue(MiniJ1939CivilReference.forModel("Volvo","FH4").single().finding.contains("H6 (7018) / L14 (7019)"))
        for((make,model) in listOf("Scania" to "4 series","Scania" to "R450","Volvo" to "FH12","Volvo" to "FH5",
                "Volvo" to "FMX","Mercedes-Benz" to "Actros MP3","Mercedes-Benz" to "Atego 1","Mercedes-Benz" to "Axor 1",
                "MAN" to "eTGX","MAN" to "TGE")){
            assertTrue(MiniJ1939CivilReference.forModel(make,model).isEmpty())
        }
        assertFalse(MiniJ1939CivilReference.additions.any{it.maker in setOf("Scania","Volvo","MAN","Mercedes-Benz")})
    }

    @Test fun volvoVn4ReferenceIsGenerationSpecificAndNotRoute(){
        for(model in listOf("VN","VNL")){
            val row=MiniJ1939CivilReference.forModel("Volvo",model).single()
            assertTrue(row.configuration.contains("североамериканское новое поколение VN(4)"))
            assertTrue(row.period.contains("17.11.2025"))
            assertTrue(row.finding.contains("3/11 не назначены"))
            assertTrue(row.finding.contains("H6/L14 ISO15765-4"))
            assertTrue(row.finding.contains("H2/L10 FMSnet"))
            assertTrue(row.finding.contains("FECA DM1"))
            assertTrue(row.limitation.contains("DM2"))
            assertTrue(row.limitation.contains("Не изменяет более ранние профили"))
            assertTrue(MiniJ1939CivilReference.text("Volvo",model).contains("не подтверждает подключение"))
        }
        assertFalse(MiniJ1939CivilReference.forModel("Volvo","FH4").single().finding.contains("H2/L10"))
        for(model in listOf("VNM","VHD","VAH","VN4","VNL 760","FH12","FMX")){
            assertTrue(MiniJ1939CivilReference.forModel("Volvo",model).isEmpty())
        }
        assertFalse(MiniJ1939CivilReference.additions.any{it.maker=="Volvo"})
    }
    @Test fun exactChannelEvidenceOnlyAndSourceConflict(){
        val fm=MiniJ1939CivilReference.forModel("Volvo","FM4").single()
        assertTrue(fm.finding.contains("контакт6 провод7018") && fm.finding.contains("контакт14 провод7019"))
        assertTrue(fm.limitation.contains("скорость") && fm.limitation.contains("DM1/DM2"))
        assertTrue(MiniJ1939CivilReference.text("Volvo","FMX").isBlank())
        assertTrue(MiniJ1939CivilReference.forModel("Volvo","FH4").single().finding.contains("отдельные DoIP RX/TX"))
        assertTrue(MiniJ1939CivilReference.forModel("Mercedes-Benz","Actros 5").single().finding.contains("Только 963 V2B/V2F"))
        assertTrue(MiniJ1939CivilReference.text("Mercedes-Benz","Actros L").isBlank())
        for((model,pair) in listOf("ZZ331 T7S 430" to "H6/L14","ZZ425 420" to "H11/L12","ZZ425 N7 / NX" to "H11/L12")){
            val row=MiniJ1939CivilReference.forModel("HOWO",model).single()
            assertTrue(row.finding.contains(pair) && row.limitation.contains("Телематическая пара не доказывает"))
            assertTrue(MiniJ1939CivilReference.text("HOWO",model).contains("не подтверждает подключение"))
        }
        assertTrue(MiniJ1939CivilReference.text("HOWO","ZZ425").isBlank())
        assertTrue(MiniJ1939CivilReference.forModel("Dongfeng","KC").single().finding.contains("ISO15031 ИЛИ SAE J1939"))
        assertTrue(MiniJ1939CivilReference.forModel("Dongfeng","GX").single().finding.contains("ISO27145 500"))
        assertTrue(MiniJ1939CivilReference.forModel("Dongfeng","DFH4180").single().limitation.contains("не является SAE DM1/DM2"))
        assertTrue(MiniJ1939CivilReference.forModel("JAC","HFC1035K").single().limitation.contains("Не применять"))
    }

    @Test fun isuzuDeepReferenceAppearsInNormalModelPicker() {
        for(model in listOf("Elf","NQR","F series","Forward","Giga")){
            assertTrue(MiniJ1939CivilReference.forModel("Isuzu",model).isNotEmpty())
            assertEquals(" · SAE: справка",MiniJ1939CivilReference.selectionNote("Isuzu",model))
            assertTrue(MiniJ1939CivilReference.text("Isuzu",model).contains("не подтверждает подключение"))
        }
        assertTrue(MiniJ1939CivilReference.forModel("Isuzu","Unknown").isEmpty())
        assertTrue(MiniJ1939CivilReference.forModel("Other","NQR").isEmpty())
    }

    @Test fun isuzuFgExactDlcEvidenceRemainsReferenceOnly() {
        val fg = MiniJ1939CivilReference.forModel("Isuzu","Forward")
        val verified = fg.filter { it.finding.contains("FU23 H6/L14") }
        assertEquals(3, verified.size)
        assertEquals(2, verified.count { it.configuration.startsWith("4HK1") })
        assertEquals(1, verified.count { it.configuration.startsWith("6HK1") })
        assertTrue(verified.all { it.finding.contains("FB24 H58/L78") &&
            it.period.contains("не MY") && it.limitation.contains("DM1/DM2") &&
            it.limitation.contains("скорость") })
        assertEquals(3, MiniJ1939CivilReference.forModel("Isuzu","F series").count {
            it.finding.contains("FU23 H6/L14") })
        assertFalse(MiniJ1939CivilReference.text("Isuzu","Elf").contains("FU23 H6/L14"))
        assertTrue(MiniJ1939CivilReference.text("Isuzu","Elf").contains("J1939 A94 H/A72 L"))
        assertTrue(MiniJ1939CivilReference.text("Isuzu","FTR").contains("Allison DOC"))
        assertTrue(MiniJ1939CivilReference.text("Isuzu","FTR").contains("только США"))
        assertTrue(MiniJ1939CivilReference.text("Isuzu","Npr").contains("NPR-HD 4HK1"))
        assertFalse(MiniJ1939CivilReference.text("Isuzu","NQR").contains("NPR-HD 4HK1"))
        for(model in listOf("Forward","F series","Elf","Npr","FTR")){
            assertEquals(" · SAE: справка", MiniJ1939CivilReference.selectionNote("Isuzu",model))
            assertTrue(MiniJ1939CivilReference.text("Isuzu",model).contains("не подтверждает подключение"))
        }
        assertTrue(MiniJ1939CivilReference.forModel("Isuzu","FTR EV").isEmpty())
        assertFalse(MiniJ1939CivilReference.additions.any { it.maker=="Isuzu" })
    }
}
