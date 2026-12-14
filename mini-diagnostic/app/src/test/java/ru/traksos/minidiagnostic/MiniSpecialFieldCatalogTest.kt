package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSpecialFieldCatalogTest {
    @Test fun exactQueryParametersAreEncoded(){
        assertEquals("query=FU6+L4&make=Goodeng&model=GS420-LS&year=2023",
            MiniSpecialFieldRequest("FU6 L4","Goodeng","GS420-LS","2023").encoded())
        assertEquals("query=FU6%26year%3D2024",MiniSpecialFieldRequest("FU6&year=2024").encoded())
        assertEquals("query=FU6",MiniSpecialFieldRequest("FU6").encoded())
    }
    @Test fun rejectsInvalidInput(){
        for(v in listOf("1899","2101","20","2e03","202٣"))assertFalse(miniSpecialFieldValidYear(v))
        assertTrue(miniSpecialFieldValidYear(""));assertTrue(miniSpecialFieldValidYear("2023"))
        for(r in listOf(MiniSpecialFieldRequest(""),MiniSpecialFieldRequest("FU6\nL4"),
            MiniSpecialFieldRequest(" FU6"),MiniSpecialFieldRequest("FU6",year="202"),
            MiniSpecialFieldRequest("x".repeat(201)),MiniSpecialFieldRequest("FU6",make="x".repeat(101)))){
            assertTrue(runCatching{r.encoded()}.isFailure)
        }
    }
}
