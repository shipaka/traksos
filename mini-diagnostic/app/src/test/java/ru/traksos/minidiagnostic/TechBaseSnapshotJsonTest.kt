package ru.traksos.minidiagnostic

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class TechBaseSnapshotJsonTest {
    @Test fun deterministicEncodingAndFullInventory() {
        val rows=TechBaseReferenceSnapshot.rows()
        assertTrue(rows.isNotEmpty())
        val bytes=TechBaseSnapshotJson.encode(rows)
        assertArrayEquals(bytes,TechBaseSnapshotJson.encode(rows.reversed()))
        assertTrue(bytes.toString(Charsets.UTF_8).contains("\"rowCount\":"+rows.size+","))
        assertTrue(bytes.toString(Charsets.UTF_8).contains("\"publication\":\"research_only\""))
        assertEquals(64,TechBaseSnapshotJson.sha256(bytes).length)
        // Explicit local build task only. No app UI, network, or release publication.
        val output=System.getProperty("traksos.mini.snapshot.output") ?: return
        val file=File(output)
        check(file.parentFile.isDirectory || file.parentFile.mkdirs())
        file.writeBytes(bytes)
        File(file.path+".sha256").writeText(TechBaseSnapshotJson.sha256(bytes)+"\n",Charsets.UTF_8)
    }

    @Test fun escapedTextAndLeadingZeros() {
        val row=TruckReferenceExportRow("auxiliary:TEST","display_alarm","00068","Тест \"кавычки\" \\ путь\nстрока","https://example.com/ref","Только пример")
        val json=TechBaseSnapshotJson.encode(listOf(row)).toString(Charsets.UTF_8)
        assertTrue(json.contains("\"code\":\"00068\""))
        assertTrue(json.contains("Тест \\\"кавычки\\\" \\\\ путь\\u000aстрока"))
    }

    @Test fun rejectDuplicateCompositeKeys() {
        val row=TruckReferenceExportRow("auxiliary:TEST","display_alarm","00068","a","https://example.com/ref","scope")
        assertThrows(IllegalArgumentException::class.java) {
            TechBaseSnapshotJson.encode(listOf(row,row.copy(description="b")))
        }
    }
}
