package ru.traksos.minidiagnostic

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class MazCandidateLookupTest {
    private val data: MazCandidateData by lazy {
        val file = listOf(File("src/debug/assets/maz-candidate-lookup.tsv"),
            File("app/src/debug/assets/maz-candidate-lookup.tsv"),
            File("mini-diagnostic/app/src/debug/assets/maz-candidate-lookup.tsv")).first { it.isFile }
        MazCandidateLookup.parse(file.readText())
    }

    @Test fun ownerPilotAccessRequiresVerifiedFounderGrant() {
        for (pilot in listOf(false, true)) for (required in listOf(false, true)) for (active in listOf(false, true)) {
            assertEquals(pilot && required && active, MazCandidateLookup.available(false, pilot, required, active))
            assertTrue(MazCandidateLookup.available(true, pilot, required, active))
        }
    }

    @Test fun exactCountsAndDistinctNamespaces() {
        assertEquals(418, data.rows.count { it.isFault })
        assertEquals(99, data.rows.count { it.isFault && it.table == MazCandidateTable.MMZ_D245E4_2014 })
        assertEquals(104, data.rows.count { it.isFault && it.table == MazCandidateTable.YAMZ651_2012 })
        assertEquals(51, data.configurations.size)
        assertEquals(27, data.rows.count { it.isFault && it.table == MazCandidateTable.YAMZ530_B2 })
        assertEquals(119, data.rows.count { it.isFault && it.table == MazCandidateTable.YAMZ650_2009 })
        assertEquals(3, data.rows.count { !it.isFault })
        assertEquals(29, data.ecus.size)
        assertEquals(27, data.rows.count { it.isFault && it.table == MazCandidateTable.WABCO_ABS })
        assertEquals(28, data.rows.count { it.isFault && it.table == MazCandidateTable.WABCO_ECAS })
        assertEquals(14, data.rows.count { it.isFault && it.table == MazCandidateTable.EKRAN_ECAS })
        val wabco = MazCandidateLookup.lookup(data,"МАЗ","5440","SUSPENSION",MazCandidateTable.WABCO_ECAS,"2-1","",true)
        val ekran = MazCandidateLookup.lookup(data,"МАЗ","5440","SUSPENSION",MazCandidateTable.EKRAN_ECAS,"2-1","",true)
        assertNotNull(wabco); assertNotNull(ekran); assertNotEquals(wabco!!.description,ekran!!.description)
    }

    @Test fun absRequiresExactVariantAndConfirmation() {
        fun find(maker:String="МАЗ",family:String="4370",system:String="BRAKES",variant:String="437040",code:String="2-1",confirmed:Boolean=true) =
            MazCandidateLookup.lookup(data,maker,family,system,MazCandidateTable.WABCO_ABS,code,variant,confirmed)
        assertTrue(find()!!.description.contains("колесо B"))
        assertNull(find(variant=""))
        assertNull(find(variant="437141"))
        assertNull(find(family="5440"))
        assertNull(find(maker="КамАЗ"))
        assertNull(find(system="SUSPENSION"))
        assertNull(find(confirmed=false))
        assertNull(find(code="SPN 2 FMI 1"))
        assertNull(find(code="21"))
        assertFalse(find(code="1-1")!!.isFault)
    }

    @Test fun engineFormatsAndHeldCodesRemainScoped() {
        fun find(table: MazCandidateTable, code: String, confirmed:Boolean=true) =
            MazCandidateLookup.lookup(data,"МАЗ","5440","ENGINE",table,code,"",confirmed)
        assertTrue(find(MazCandidateTable.YAMZ530_B2,"SPN 171 FMI 3")!!.description.contains("Датчик наружного воздуха"))
        assertNull(find(MazCandidateTable.YAMZ530_B2,"SPN 175 FMI 4"))
        assertNull(find(MazCandidateTable.YAMZ530_B2,"P1509"))
        assertNull(find(MazCandidateTable.YAMZ650_2009,"SPN 171 FMI 3"))
        assertNull(find(MazCandidateTable.YAMZ650_2009,"P1509",false))
        assertTrue(find(MazCandidateTable.YAMZ650_2009,"p0000")!!.isFault)
        assertTrue(find(MazCandidateTable.YAMZ650_2009,"P0000")!!.description.contains("EBC1"))
        assertTrue(find(MazCandidateTable.YAMZ650_2009,"P2530")!!.description.contains("Клемма 50"))
        assertNull(find(MazCandidateTable.YAMZ650_2009,"P1621"))
        assertNull(find(MazCandidateTable.YAMZ651_2012,"P161F"))
        assertNull(find(MazCandidateTable.YAMZ651_2012,"SPN 171 FMI 3"))
        assertTrue(find(MazCandidateTable.YAMZ651_2012,"P1018")!!.description.contains("Дозатор ТНВД"))
        assertTrue(find(MazCandidateTable.YAMZ650_2009,"P1018")!!.description.contains("Фильтр тонкой очистки"))
    }
    @Test fun configurationsAreExactReferencesNotEcuAssignments() {
        val models = MazCandidateLookup.configurationsFor(data,"МАЗ","5440")
        assertEquals(17,models.size)
        assertTrue(models.any { it.model == "5440C5-8520-000" && it.description.contains("ЯМЗ-53603.10") })
        assertEquals(1,MazCandidateLookup.configurationsFor(data,"МАЗ","5440C5-8520-000").size)
        assertTrue(MazCandidateLookup.configurationsFor(data,"КамАЗ","5440").isEmpty())
        assertTrue(MazCandidateLookup.configurationsFor(data,"МАЗ","544").isEmpty())
    }

    @Test fun mmzRequiresFullTupleAndRetainsAmbiguity() {
        fun find(code:String, confirmed:Boolean=true) = MazCandidateLookup.lookup(
            data,"МАЗ","4370","ENGINE",MazCandidateTable.MMZ_D245E4_2014,code,"",confirmed)
        assertTrue(find("P1218 SPN 652 FMI 11")!!.description.contains("Цилиндр 2"))
        assertTrue(find("P1218 SPN 653 FMI 11")!!.description.contains("Цилиндр 3"))
        assertTrue(find("p060b spn 520192 fmi 3")!!.description.contains("выше"))
        assertNull(find("P1218"))
        assertNull(find("SPN 652 FMI 11"))
        assertNull(find("P1218 SPN 654 FMI 11"))
        assertNull(find("P1218 SPN 652 FMI 11",false))
        assertNull(MazCandidateLookup.lookup(data,"МАЗ","4370","BRAKES",MazCandidateTable.MMZ_D245E4_2014,"P1218 SPN 652 FMI 11","",true))
    }
}
