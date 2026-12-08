package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniMazBrowseTest {
    private val engine=MazCandidateTable.YAMZ530_B2
    private val abs=MazCandidateTable.WABCO_ABS
    private val rows=listOf(
        MazCandidateRow(engine,"SPN 171 FMI 3","Датчик температуры",true),
        MazCandidateRow(engine,"SPN 171 FMI 4","Цепь датчика",true),
        MazCandidateRow(abs,"2-1","Датчик колеса",true)
    )
    private val data=MazCandidateData(rows,emptyList(),emptyList())
    @Test fun emptySearchListsOnlySelectedTable(){
        assertEquals(rows.take(2),MazCandidateLookup.browse(data,"МАЗ","5440","ENGINE",engine,"","",true))
    }
    @Test fun optionalSearchMatchesDescriptionOrCode(){
        assertEquals(listOf(rows[0]),MazCandidateLookup.browse(data,"МАЗ","5440","ENGINE",engine,"температуры","",true))
        assertEquals(listOf(rows[1]),MazCandidateLookup.browse(data,"МАЗ","5440","ENGINE",engine,"FMI 4","",true))
    }
    @Test fun scopeAndConfirmationStillRequired(){
        assertTrue(MazCandidateLookup.browse(data,"МАЗ","5440","ENGINE",engine,"","",false).isEmpty())
        assertTrue(MazCandidateLookup.browse(data,"Volvo","5440","ENGINE",engine,"","",true).isEmpty())
        assertTrue(MazCandidateLookup.browse(data,"МАЗ","4370","BRAKES",abs,"","",true).isEmpty())
        assertEquals(listOf(rows[2]),MazCandidateLookup.browse(data,"МАЗ","4370","BRAKES",abs,"","437040",true))
    }
}
