package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import java.io.File

class MiniPartPhotoRegisterTest {
    @Test fun exactPhotoSearchRegisterCoversCurrentCatalog(){
        val register=sequenceOf(File("docs/mobile-part-photo-register-2026-12-04.tsv"),File("../docs/mobile-part-photo-register-2026-12-04.tsv"),File("mini-diagnostic/docs/mobile-part-photo-register-2026-12-04.tsv")).firstOrNull{it.isFile}
            ?:error("Photo search register missing")
        val lines=register.readLines(Charsets.UTF_8).drop(1).filter{it.isNotBlank()}
        val keys=lines.map{line->
            val cols=line.split('\t')
            assertEquals(8,cols.size)
            assertEquals("SEARCH_EXACT_PHOTO",cols[7])
            listOf(cols[0],cols[1],cols[2],cols[3],cols[4],cols[5],cols[6])
        }
        val catalog=MiniPartCatalog.entries.map{listOf(it.vehicle.name,it.maker,it.family,it.part,it.role.name,it.evidence.name,it.source)}
        assertEquals(keys.size,keys.toSet().size)
        assertEquals(catalog.toSet(),keys.toSet())
    }
}
