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

    @Test fun exactCountsAndDistinctNamespaces() {
        assertEquals(69, data.rows.count { it.isFault })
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
}
