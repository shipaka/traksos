package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniServerMaterialTest {
    private fun sample()=MiniServerMaterial(MiniServerMaterial.ID,"r1","master","approved","r1",
        "Тест","Предупреждение","Функциональная карта",listOf("A","B","C"),listOf("1","2","3","4"))
    @Test fun exactIdentityAndScope(){
        val m=sample()
        assertEquals("r1",m.version)
        assertThrows(IllegalArgumentException::class.java){m.copy(version="r2")}
        assertThrows(IllegalArgumentException::class.java){m.copy(figureVersion="r2")}
        assertThrows(IllegalArgumentException::class.java){m.copy(id="other")}
        assertThrows(IllegalArgumentException::class.java){m.copy(audience="driver")}
        assertThrows(IllegalArgumentException::class.java){m.copy(status="review")}
    }
    @Test fun boundedVisibleContent(){
        val m=sample()
        assertThrows(IllegalArgumentException::class.java){m.copy(path=listOf("A","B"))}
        assertThrows(IllegalArgumentException::class.java){m.copy(path=listOf("A","B","x".repeat(39)))}
        assertThrows(IllegalArgumentException::class.java){m.copy(notes=listOf("1","2","3"))}
        assertThrows(IllegalArgumentException::class.java){m.copy(notes=listOf("1","2","3","x".repeat(351)))}
        assertThrows(IllegalArgumentException::class.java){m.copy(caption="")}
        assertThrows(IllegalArgumentException::class.java){m.copy(warning="test\nvalue")}
    }
}
