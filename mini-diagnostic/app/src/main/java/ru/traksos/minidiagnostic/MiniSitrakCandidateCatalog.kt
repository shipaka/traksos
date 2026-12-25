package ru.traksos.minidiagnostic

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.security.MessageDigest
import java.util.zip.ZipInputStream

// Manual reference only. Never used by a DTC decoder, a model profile,
// automatic ECU identification, a vehicle route or a hardware operation.
internal class MiniSitrakCandidateCatalog private constructor(
    private val rows: List<Row>, private val conflicts: Set<Key>
) {
    enum class Protocol { J1939, OEM }
    data class Key(val ecu:String,val protocol:Protocol,val code:String)
    data class Row(val key:Key,val description:String,val locator:String) {
        val variant:String get()=VARIANT
    }
    sealed interface Match {
        data class Found(val row:Row):Match
        data object Conflict:Match
        data object Missing:Match
        data object Invalid:Match
    }
    private val byKey=rows.associateBy{it.key}
    private val byEcuAndProtocol=rows.groupBy{it.key.ecu to it.key.protocol}
    val ecus=rows.map{it.key.ecu}.distinct().sorted()
    val size=rows.size
    val conflictCount=conflicts.size
    fun rowsFor(ecu:String,protocol:Protocol):List<Row> = byEcuAndProtocol[ecu to protocol].orEmpty()
    fun lookup(ecu:String,protocol:Protocol,code:String):Match {
        // Preserve the literal code spelling; do not normalize alternate codes,
        // convert OEM to J1939, search across systems, or infer a firmware.
        val q=code.trim()
        if(ecu !in ecus || !validCode(protocol,q))return Match.Invalid
        val key=Key(ecu,protocol,q)
        if(key in conflicts)return Match.Conflict
        return byKey[key]?.let{Match.Found(it)}?:Match.Missing
    }

    companion object {
        const val VARIANT="UNSPECIFIED"
        const val SOURCE="https://github.com/STAS63-bit/sitrak-error-codes/blob/fdb0c0d9daf0643975b0ff62e0ff69ef9c07f742/error-codes.json"
        const val CREDIT="МегаДата / https://megadata.pro / CC BY 4.0 / https://creativecommons.org/licenses/by/4.0/"
        const val PACKAGE_SHA256="649310b5761531321ff0f54733af5ff2b2507c0804048be5036e47904fe5f461"
        const val MAX_PACKAGE_BYTES=300_000
        private val entries=mapOf(
            "sitrak-candidate-v1.tsv" to (1_593_675 to "e2836314d9beee9319b223bcb9d98c5443f7812a562e666c43f1f37c43baf795"),
            "sitrak-candidate-conflicts-v1.tsv" to (192 to "fe48d09e93877e9fd5cba39f41d7fb9e2ef57853a70e85f46df2bcf7c38bfdd1"),
            "MegaData-SITRAK-CCBY.txt" to (1290 to "37a0134ef768cdccbd72275ca1536e1ddb5e562ba0d5b4858573abb712617fed")
        )
        private val ecuPattern=Regex("[A-Z0-9_ /-]{1,40}")
        private val oemPattern=Regex("[A-Z0-9]{1,20}")
        private val pairPattern=Regex("(0|[1-9][0-9]{0,5}):(0|[1-9][0-9]?)")
        private val locatorPattern=Regex("Row [1-9][0-9]{0,5}; SPN=.*; FMI=.*; DTC=.*")
        internal fun validCode(protocol:Protocol,code:String):Boolean {
            if(protocol==Protocol.OEM)return oemPattern.matches(code)
            val m=pairPattern.matchEntire(code)?:return false
            return m.groupValues[1].toInt() in 0..524287 && m.groupValues[2].toInt() in 0..31
        }
        fun readBounded(input:InputStream,maxBytes:Int):ByteArray {
            require(maxBytes>0)
            val out=ByteArrayOutputStream()
            val buffer=ByteArray(8192)
            while(true){
                val n=input.read(buffer)
                if(n<0)break
                require(n>0 && n<=maxBytes-out.size()){"File exceeds allowed size"}
                out.write(buffer,0,n)
            }
            return out.toByteArray()
        }
        private fun sha(bytes:ByteArray)=MessageDigest.getInstance("SHA-256").digest(bytes)
            .joinToString(""){ "%02x".format(it.toInt() and 0xff) }

        // No arbitrary ZIPs, remote URLs, extracted files, user-supplied paths,
        // editable DTC content or unknown catalog revisions enter the app.
        fun decodePackage(bytes:ByteArray):MiniSitrakCandidateCatalog {
            require(bytes.size<=MAX_PACKAGE_BYTES && sha(bytes)==PACKAGE_SHA256){"Unknown package revision"}
            val content=mutableMapOf<String,ByteArray>()
            ZipInputStream(ByteArrayInputStream(bytes)).use{zip->
                while(true){
                    val entry=zip.nextEntry?:break
                    val expected=entries[entry.name]?:throw IllegalArgumentException("Unexpected file")
                    require(!entry.isDirectory && entry.name !in content)
                    val data=readBounded(zip,expected.first)
                    require(data.size==expected.first && sha(data)==expected.second){"Package content mismatch"}
                    content[entry.name]=data
                    zip.closeEntry()
                }
            }
            require(content.keys==entries.keys)
            return parse(content.getValue("sitrak-candidate-v1.tsv").toString(Charsets.UTF_8).lineSequence(),
                content.getValue("sitrak-candidate-conflicts-v1.tsv").toString(Charsets.UTF_8).lineSequence(),
                7890,12,43).also{
                    require(it.rows.count{row->row.key.protocol==Protocol.J1939}==7794)
                    require(it.rows.count{row->row.key.protocol==Protocol.OEM}==96)
                }
        }
        internal fun parse(clean:Sequence<String>,held:Sequence<String>,expectedRows:Int,
                           expectedHolds:Int,expectedEcus:Int):MiniSitrakCandidateCatalog {
            require(expectedRows in 1..7890 && expectedHolds in 0..12 && expectedEcus in 1..43)
            val cleanLines=clean.take(expectedRows+3).toList().let{if(it.lastOrNull()=="")it.dropLast(1) else it}
            val heldLines=held.take(expectedHolds+3).toList().let{if(it.lastOrNull()=="")it.dropLast(1) else it}
            require(cleanLines.size==expectedRows+1 && cleanLines.first()=="ecu\tprotocol\tcode\tdescription\tlocator")
            require(heldLines.size==expectedHolds+1 && heldLines.first()=="ecu\tprotocol\tcode")
            fun key(parts:List<String>):Key {
                val protocol=Protocol.valueOf(parts[1])
                require(ecuPattern.matches(parts[0]) && validCode(protocol,parts[2]))
                return Key(parts[0],protocol,parts[2])
            }
            val rows=cleanLines.drop(1).map{line->
                require(line.length<=2048)
                val p=line.split('\t')
                require(p.size==5 && p[3].isNotBlank() && p[3].length<=1024 &&
                    p[3].none{it.isISOControl()} && locatorPattern.matches(p[4]) &&
                    p[4].length<=256 && p[4].none{it.isISOControl()})
                Row(key(p),p[3],p[4]+"; "+CREDIT)
            }
            val conflicts=heldLines.drop(1).map{line->
                require(line.length<=100)
                val p=line.split('\t')
                require(p.size==3)
                key(p)
            }
            require(rows.map{it.key}.distinct().size==expectedRows)
            require(conflicts.toSet().size==expectedHolds)
            val ecus=rows.map{it.key.ecu}.toSet()
            require(ecus.size==expectedEcus && conflicts.all{it.ecu in ecus})
            require(rows.none{it.key in conflicts})
            return MiniSitrakCandidateCatalog(rows,conflicts.toSet())
        }
    }
}
