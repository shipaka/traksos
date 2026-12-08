package ru.traksos.minidiagnostic

import java.security.MessageDigest

// Deterministic transport of research data, never a publication approval or a signature.
object TechBaseSnapshotJson {
    internal fun quote(value: String): String = buildString {
        append('"')
        for (c in value) when(c) {
            '"' -> append("\\\"")
            '\\' -> append("\\\\")
            else -> if (c.code < 32 || c.code in 127..159) {
                append("\\u").append(c.code.toString(16).padStart(4,'0'))
            } else append(c)
        }
        append('"')
    }

    fun encode(rows: List<TruckReferenceExportRow>): ByteArray = encodeInternal(rows,false)

    // v1 stays byte-compatible. v2 is a separate, explicit export.
    fun encodeWithRepair(rows:List<TruckReferenceExportRow>):ByteArray=encodeInternal(rows,true)

    private fun encodeInternal(rows: List<TruckReferenceExportRow>,includeRepair:Boolean): ByteArray {
        require(rows.size in 1..100000) { "Snapshot row count ${rows.size} outside 1..100000" }
        val sorted = rows.sortedWith(compareBy({ it.family }, { it.format }, { it.code }))
        require(sorted.distinctBy { Triple(it.family,it.format,it.code) }.size == sorted.size) { "Duplicate snapshot composite key" }
        val result = buildString {
            append("{\"schema\":").append(if(includeRepair)2 else 1).append(",\"publication\":\"research_only\",\"rowCount\":")
            append(sorted.size).append(",\"rows\":[")
            sorted.forEachIndexed { index, row ->
                if(index>0) append(',')
                append("{\"family\":").append(quote(row.family))
                append(",\"format\":").append(quote(row.format))
                append(",\"code\":").append(quote(row.code))
                append(",\"description\":").append(quote(row.description))
                append(",\"source\":").append(quote(row.source))
                append(",\"scope\":").append(quote(row.scope))
                if(includeRepair){
                    append(",\"repair\":")
                    val r=try { MiniRepairSnapshotBridge.forRow(row) } catch (e:IllegalArgumentException) {
                        throw IllegalArgumentException("Repair export failed for ${row.family}/${row.format}/${row.code}",e)
                    }
                    if(r==null)append("null") else{
                        append("{\"scope\":").append(quote(r.scope))
                        append(",\"location\":").append(quote(r.location))
                        append(",\"checks\":[").append(r.checks.joinToString(","){quote(it)}).append(']')
                        append(",\"measurements\":[").append(r.measurements.joinToString(","){quote(it)}).append(']')
                        append(",\"wiring\":").append(r.wiring?.let(::quote)?:"null")
                        append(",\"originalPageReviewed\":").append(r.originalPageReviewed)
                        append(",\"materials\":[")
                        r.materials.forEachIndexed{i,m->
                            if(i>0)append(',')
                            append("{\"title\":").append(quote(m.title)).append(",\"url\":").append(quote(m.url)).append('}')
                        }
                        append("]}")
                    }
                }
                append('}')
            }
            append("]}\n")
        }.toByteArray(Charsets.UTF_8)
        // Local research v2 includes authored repair guidance. The signed/download package limit is separate.
        val maxBytes = (if (includeRepair) 64 else 32) * 1024 * 1024
        require(result.size <= maxBytes) {
            "Snapshot schema ${if(includeRepair)2 else 1}: ${result.size} bytes for ${sorted.size} rows exceeds $maxBytes-byte bound"
        }
        return result
    }

    fun sha256(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256")
        .digest(bytes).joinToString("") { (it.toInt() and 255).toString(16).padStart(2,'0') }
}
