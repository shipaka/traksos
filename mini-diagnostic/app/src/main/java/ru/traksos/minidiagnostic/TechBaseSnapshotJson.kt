package ru.traksos.minidiagnostic

import java.security.MessageDigest

// Deterministic transport of research data, never a publication approval or a signature.
object TechBaseSnapshotJson {
    private fun quote(value: String): String = buildString {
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

    fun encode(rows: List<TruckReferenceExportRow>): ByteArray {
        require(rows.size in 1..100000)
        val sorted = rows.sortedWith(compareBy({ it.family }, { it.format }, { it.code }))
        require(sorted.distinctBy { Triple(it.family,it.format,it.code) }.size == sorted.size)
        val result = buildString {
            append("{\"schema\":1,\"publication\":\"research_only\",\"rowCount\":")
            append(sorted.size).append(",\"rows\":[")
            sorted.forEachIndexed { index, row ->
                if(index>0) append(',')
                append("{\"family\":").append(quote(row.family))
                append(",\"format\":").append(quote(row.format))
                append(",\"code\":").append(quote(row.code))
                append(",\"description\":").append(quote(row.description))
                append(",\"source\":").append(quote(row.source))
                append(",\"scope\":").append(quote(row.scope)).append('}')
            }
            append("]}\n")
        }.toByteArray(Charsets.UTF_8)
        require(result.size <= 32 * 1024 * 1024)
        return result
    }

    fun sha256(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256")
        .digest(bytes).joinToString("") { (it.toInt() and 255).toString(16).padStart(2,'0') }
}
