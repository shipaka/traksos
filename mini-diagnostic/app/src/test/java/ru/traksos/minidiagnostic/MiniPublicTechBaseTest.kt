package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniPublicTechBaseTest {
    private val id="isuzu-n-4hk1-nox-v1403"
    private val ref=mapOf("id" to id,"version" to "r1","title" to "Isuzu N 4HK1 · NOx №1")
    private val card=ref+mapOf("applicability" to "Isuzu N, 2011; 4HK1.",
        "description" to "U029D: потеря связи с датчиком NOx.","location" to "Группа выпускной системы.",
        "firstChecks" to "Сверьте маркировку и проверьте состояние разъёма.",
        "illustrationLabel" to "Связь датчика с блоком, не трасса жгута.",
        "diagram" to listOf("Датчик","Разъём","Блок"))

    @Test fun listToExactVersionUsesOnlyGuestRoutes(){
        val paths=mutableListOf<String>()
        val api=MiniPublicTechBase{path->
            paths+=path
            if(path.contains("?"))mapOf("cards" to listOf(ref))
            else card+("source_url" to "https://not-returned.invalid/manual")
        }
        val found=api.search(" Isuzu U029D ").single()
        val opened=api.open(found)
        assertEquals(listOf("/api/public/techbase?q=Isuzu+U029D",
            "/api/public/techbase/materials/"+id+"/r1"),paths)
        assertEquals(found,opened.ref)
        assertEquals(3,opened.diagram.size)
        assertTrue(opened.description.contains("U029D"))
        assertFalse(opened.toString().contains("https://"))
    }

    @Test fun optionalContextShowsExactVehicleAndSystemWithoutLinks(){
        val selected=MiniPublicRef(id,"r1",ref.getValue("title"))
        val fields=mapOf("make" to "Isuzu","models" to listOf("N series","https://invalid.test"),
            "yearFrom" to 2011,"yearTo" to 2011,"system" to "Доочистка выхлопа")
        val full=MiniPublicTechBase{card+fields}.open(selected)
        assertEquals(listOf("Isuzu · N series","2011","Доочистка выхлопа"),full.context)
        assertEquals(listOf("Датчик","Разъём","Блок"),full.diagram)
        assertTrue(MiniPublicTechBase{card}.open(selected).context.isEmpty())
    }

    @Test fun emptyResultsAndUnpublishedVersionAreSeparate(){
        val empty=MiniPublicTechBase{mapOf("cards" to emptyList<Any>())}
        assertTrue(empty.search("Actros 2013").isEmpty())
        val missing=MiniPublicTechBase{throw MiniPublicMissing()}
        assertThrows(MiniPublicMissing::class.java){missing.open(MiniPublicRef(id,"r2","Isuzu"))}
    }

    @Test fun rejectsWrongRevisionPathAndVisibleExternalLink(){
        val selected=MiniPublicRef(id,"r1",ref.getValue("title"))
        val wrong=MiniPublicTechBase{card+("version" to "r2")}
        assertThrows(IllegalArgumentException::class.java){wrong.open(selected)}
        var contacted=false
        val safe=MiniPublicTechBase{contacted=true;card}
        assertThrows(IllegalArgumentException::class.java){safe.open(selected.copy(id="../private"))}
        assertFalse(contacted)
        val external=MiniPublicTechBase{card+("location" to "https://example.invalid/scheme")}
        assertThrows(IllegalStateException::class.java){external.open(selected)}
        assertTrue(MiniPublicTechBase.configured("https://traksos.ru/"))
        assertFalse(MiniPublicTechBase.configured("http://traksos.ru"))
        assertFalse(MiniPublicTechBase.configured("https://abc@example.invalid"))
        assertFalse(MiniPublicTechBase.configured("https://traksos.ru/api/private"))
    }
}
