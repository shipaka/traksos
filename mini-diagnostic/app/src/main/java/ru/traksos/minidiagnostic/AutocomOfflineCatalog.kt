package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.security.MessageDigest
import java.util.Collections

// Offline catalogue references, not wire addresses or transport commands. The
// private initialization field is used only for validation and fingerprints.
internal data class AutocomCatalogSource(
    val id:String, val revision:String, val sha256:String
) {
    init {
        require(catalogScopeKey(id) && catalogScopeKey(revision))
        require(CATALOG_DIGEST.matches(sha256))
    }
}

internal data class AutocomCatalogRow(
    val sourceRecordId:String,
    val sectionCode:String,
    val systemId:String,
    val simulationIndex:Int,
    val protocolName:String,
    val rowDigest:String,
    val templateDigest:String
)

internal class AutocomOfflineCatalog private constructor(
    val source:AutocomCatalogSource, rows:List<AutocomCatalogRow>,
    val hasIndependentSourcePin:Boolean
) {
    val rows:List<AutocomCatalogRow> = Collections.unmodifiableList(ArrayList(rows))
    private val byKey = this.rows.groupBy { it.sectionCode to it.systemId }
    private val bySystem = this.rows.groupBy { it.systemId }
    private val byId = this.rows.associateBy { it.sourceRecordId }

    fun candidates(systemId:String, sectionCode:String?=null):List<AutocomCatalogRow> {
        require(CATALOG_SYSTEM.matches(systemId))
        require(sectionCode == null || CATALOG_SECTION.matches(sectionCode))
        val matches = if(sectionCode == null) bySystem[systemId] else byKey[sectionCode to systemId]
        return if(matches == null) emptyList() else Collections.unmodifiableList(ArrayList(matches))
    }

    fun record(recordId:String):AutocomCatalogRow? = byId[recordId]

    companion object {
        const val MAX_BYTES = 2_097_152
        const val MAX_ROWS = 20_000
        private val RECORD = Regex("[0-9]{1,12}")
        private val SIM = Regex("[0-9]{1,2}")
        private val PROTOCOL = Regex("[a-z0-9_-]{1,100}")
        private val TEMPLATE = Regex("[*0-9A-F_]{1,128}")
        private const val HEADER =
            "source_record_id;brand_code;system_id_text;sim_index;protocol_name;init_pattern_observed;evidence_status;live_use"

        // A pinned byte digest preserves revision identity; it is not proof of OEM
        // origin, vehicle compatibility, physical line, or installed firmware.
        fun read(input:InputStream, expected:AutocomCatalogSource):AutocomOfflineCatalog {
            val bytes = readBounded(input)
            require(catalogDigest(bytes) == expected.sha256) { "CATALOG_REVISION_MISMATCH" }
            return decode(bytes,expected,true)
        }

        // User-selected files can be browsed locally, never used as reviewed bindings.
        fun inspectUnpinned(input:InputStream):AutocomOfflineCatalog {
            val bytes=readBounded(input)
            return decode(bytes,AutocomCatalogSource("user-import","unreviewed",catalogDigest(bytes)),false)
        }

        private fun decode(bytes:ByteArray, source:AutocomCatalogSource,
                           hasIndependentSourcePin:Boolean):AutocomOfflineCatalog {
            val bom = bytes.size >= 3 && bytes[0] == 0xEF.toByte() &&
                bytes[1] == 0xBB.toByte() && bytes[2] == 0xBF.toByte()
            val offset = if(bom) 3 else 0
            require((offset until bytes.size).all {
                val n=bytes[it].toInt() and 255
                n == 10 || n == 13 || n in 32..126
            }) { "CATALOG_ASCII" }
            val normalized=String(bytes,offset,bytes.size-offset,Charsets.US_ASCII).replace("\r\n","\n")
            require('\r' !in normalized) { "CATALOG_NEWLINE" }
            val lines = normalized.removeSuffix("\n").split('\n')
            require(lines.firstOrNull() == HEADER && lines.size in 2..(MAX_ROWS+1)) {
                "CATALOG_HEADER_OR_COUNT"
            }
            val rows=ArrayList<AutocomCatalogRow>(lines.size-1)
            val recordIds=HashSet<String>()
            for((index,line) in lines.drop(1).withIndex()){
                val f=line.split(';',limit=9)
                require(f.size==8 && RECORD.matches(f[0]) && CATALOG_SECTION.matches(f[1]) &&
                    CATALOG_SYSTEM.matches(f[2]) && SIM.matches(f[3]) && PROTOCOL.matches(f[4]) &&
                    TEMPLATE.matches(f[5]) && f[6]=="source_catalog_only" && f[7]=="not_verified"
                ){ "CATALOG_INVALID_ROW_${index+2}" }
                require(recordIds.add(f[0])) { "CATALOG_DUPLICATE_RECORD_${index+2}" }
                rows.add(AutocomCatalogRow(f[0],f[1],f[2],f[3].toInt(),f[4],
                    catalogDigest(line.toByteArray(Charsets.US_ASCII)),
                    catalogDigest(f[5].toByteArray(Charsets.US_ASCII))))
            }
            return AutocomOfflineCatalog(source,rows,hasIndependentSourcePin)
        }

        private fun readBounded(input:InputStream):ByteArray {
            val out=ByteArrayOutputStream()
            val buffer=ByteArray(8192)
            while(out.size() <= MAX_BYTES){
                val n=input.read(buffer,0,minOf(buffer.size,MAX_BYTES+1-out.size()))
                if(n < 0) return out.toByteArray()
                require(n > 0) { "CATALOG_READ_STALLED" }
                out.write(buffer,0,n)
            }
            throw IllegalArgumentException("CATALOG_SIZE_LIMIT")
        }
    }
}

private val CATALOG_SCOPE = Regex("[a-z0-9][a-z0-9._-]{0,63}")
internal val CATALOG_DIGEST = Regex("[0-9a-f]{64}")
internal val CATALOG_SYSTEM = Regex("[0-9A-F]{1,16}")
internal val CATALOG_SECTION = Regex("[0-9]{3}")
internal fun catalogScopeKey(value:String) = CATALOG_SCOPE.matches(value)

internal fun catalogDigest(bytes:ByteArray):String {
    val digest=MessageDigest.getInstance("SHA-256").digest(bytes)
    val hex="0123456789abcdef"
    return buildString(digest.size*2){
        digest.forEach{ value ->
            val n=value.toInt() and 255
            append(hex[n ushr 4]);append(hex[n and 15])
        }
    }
}
