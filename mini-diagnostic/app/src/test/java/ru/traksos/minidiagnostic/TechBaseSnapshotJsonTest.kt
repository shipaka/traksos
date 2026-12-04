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
        val full=File(file.parentFile,"mini-reference-v2.json")
        val extended=TechBaseSnapshotJson.encodeWithRepair(rows)
        full.writeBytes(extended)
        File(full.path+".sha256").writeText(TechBaseSnapshotJson.sha256(extended)+"\n",Charsets.UTF_8)
    }

    @Test fun extendedSnapshotKeepsScopesAndPartialGaps(){
        val rows=TechBaseReferenceSnapshot.rows()
        val specific=rows.first{it.family=="vendor:BENDIX_EC80_ABS_ATC"&&it.code=="SPN 789 FMI 2"}
        val partial=rows.first{it.format=="display_component_only"}
        val help=MiniRepairSnapshotBridge.forRow(specific)!!
        assertEquals(MiniFullRepairCatalog.truck(TruckVendorFamily.BENDIX_EC80_ABS_ATC,789,2)?.measurements,help.measurements)
        assertNull(MiniRepairSnapshotBridge.forRow(partial))
        val bytes=TechBaseSnapshotJson.encodeWithRepair(listOf(specific,partial))
        assertArrayEquals(bytes,TechBaseSnapshotJson.encodeWithRepair(listOf(partial,specific)))
        val json=bytes.toString(Charsets.UTF_8)
        assertTrue(json.contains("\"schema\":2"))
        assertTrue(json.contains("\"repair\":null"))
        assertTrue(json.contains("1500–2500"))
        assertTrue(json.contains("\"originalPageReviewed\":true"))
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
