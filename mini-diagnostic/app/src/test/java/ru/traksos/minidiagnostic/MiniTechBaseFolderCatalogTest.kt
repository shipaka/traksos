package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniTechBaseFolderCatalogTest {
    private val subA=MiniFolderOption("door-a16","A16")
    private val subB=MiniFolderOption("door-a17","A17")
    private val systems=listOf(MiniFolderOption("electric","Электрика",listOf(
        MiniFolderOption("cab","Кабина",listOf(subA,subB)))))
    private val p=listOf("mercedes","actros","electric","cab","door-a16","codes")
    private val c=MiniFolderCatalog(
        listOf(MiniFolderBrand(MiniFolderOption("mercedes","Mercedes",listOf(MiniFolderOption("actros","Actros"))),"truck"),
            MiniFolderBrand(MiniFolderOption("scania","Scania",listOf(MiniFolderOption("r420","R420"))),"truck")),
        systems,listOf(MiniFolderOption("codes","Коды")),
        listOf(MiniFolderMaterial(p,"a16-example","r1","40F0E3",2012,2014),
            MiniFolderMaterial(p.toMutableList().apply{this[4]="door-a17"},"a17-example","r1","40F0E3",2012,2014),
            MiniFolderMaterial(p,"unknown-year","r1","UNKNOWN",2012,null)),
        mapOf(listOf("scania","r420","electric","cab") to "COO · пример"))
    @Test fun listIncludesEmptySectionsAndNamedBlocks(){
        val scania=listOf("truck","scania","r420")
        assertEquals(listOf("electric"),c.options(scania).map{it.id})
        assertEquals("COO · пример",c.options(scania+"electric").single().label)
        assertTrue(c.entries(scania+listOf("electric","cab","door-a16","codes"),null).isEmpty())
    }
    @Test fun scopeAndYearAreExact(){
        val a=listOf("truck")+p
        assertEquals(listOf("a16-example"),c.entries(a,2013).map{it.id})
        assertEquals(listOf("a17-example"),c.entries(a.toMutableList().apply{this[5]="door-a17"},2013).map{it.id})
        assertTrue(c.entries(a,2015).isEmpty())
        assertEquals(2,c.entries(a,null).size)
    }
}
