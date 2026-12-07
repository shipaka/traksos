package ru.traksos.minidiagnostic

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class MiniHistoryRecoveryTest {
    @Test fun restoreOnlyPresentUniqueName(){
        val file=File("recordings/params-DEMO-1.csv")
        assertSame(file,miniRestoreParameterFile(listOf(file),file.name))
        assertNull(miniRestoreParameterFile(emptyList(),file.name))
        assertNull(miniRestoreParameterFile(listOf(file),null))
        assertNull(miniRestoreParameterFile(listOf(file),"../"+file.name))
        assertNull(miniRestoreParameterFile(listOf(file),file.path))
        assertNull(miniRestoreParameterFile(listOf(file,File("other/"+file.name)),file.name))
    }
}
