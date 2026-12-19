package ru.traksos.minidiagnostic

import java.io.InputStream

/** Stream a local v1 export. Only confirmed byte records reach the shared CDP parser. */
internal object MiniSppArchive {
    private const val HEADER="TRAKSOS AUTOCOM JOURNAL v1"
    private val marker=Regex("""--- SESSION [0-9a-f-]{36}\.log ---""")
    private val start=Regex("""START UTC_EPOCH_MS=[0-9]+ MODE=[a-zA-Z0-9_]+""")
    private data class Chunk(val tx:Boolean,val line:Int,val ms:Long,val bytes:ByteArray)
    private fun unpack(value:String):ByteArray {
        require(value.length in 2..12287 && value.length%3==2)
        return ByteArray((value.length+1)/3) { i ->
            val p=i*3
            require(i==0 || value[p-1]==' ')
            val hi=value[p].digitToIntOrNull(16)
            val lo=value[p+1].digitToIntOrNull(16)
            require(hi!=null && lo!=null)
            (hi*16+lo).toByte()
        }
    }

    fun read(input:InputStream,active:()->Unit,
        emit:(String,Boolean,Int,Long,ByteArray)->Unit):String {
        val chunks=mutableListOf<Chunk>()
        var number=0
        var position=0
        var started=false
        var ended=false
        var bad=false
        var ignored=0
        var imported=0
        var links=0
        var connected=false
        var linkOnly=0
        var models=0
        var versions=0
        var headerSeen=false
        fun metadata() {
            var key=""
            val reply=StringBuilder()
            var model=false
            var firmware=false
            fun finishReply() {
                if (key=="*20A\r" && reply.toString()=="*CDP+\r") model=true
                if (key=="*201\r" && reply.toString()=="*3201\r") firmware=true
                reply.setLength(0)
            }
            for (record in chunks) {
                if (record.tx) {
                    finishReply()
                    key=if (record.bytes.size==5) String(record.bytes,Charsets.US_ASCII) else ""
                } else if (key.isNotEmpty()) {
                    if (reply.length+record.bytes.size>32) key=""
                    else reply.append(String(record.bytes,Charsets.US_ASCII))
                }
            }
            finishReply()
            if (model) models++
            if (firmware) versions++
        }
        var pending:Chunk?=null
        var last=-1L
        var sessionBytes=0
        fun flush() {
            if (number==0) return
            if (connected && ended && !bad) links++
            if (connected && ended && !bad && pending==null && chunks.isEmpty()) linkOnly++
            connected=false
            if (bad || !ended || pending!=null || chunks.none { it.tx }) ignored++
            else {
                imported++
                metadata()
                for (chunk in chunks) emit("SPP №$number",chunk.tx,chunk.line,chunk.ms*1000,chunk.bytes)
            }
            chunks.clear()
            started=false
            ended=false
            bad=false
            pending=null
            last=-1L
            sessionBytes=0
        }
        fun consume(line:String) {
            position++
            if (position==1) { require(line==HEADER); headerSeen=true; return }
            if (marker.matches(line)) {
                flush()
                number++
                require(number<=AutocomLocalJournal.MAX_SESSIONS)
                return
            }
            if (line.isBlank() || number==0 || bad) return
            sessionBytes+=line.length+1
            if (sessionBytes>AutocomLocalJournal.MAX_BYTES || ended) { bad=true; return }
            if (!started) {
                started=start.matches(line)
                bad=!started
                return
            }
            val parts=line.split(' ',limit=3)
            val ms=parts.first().toLongOrNull()
            if (parts.size!=3 || ms==null || ms !in 0L..(Long.MAX_VALUE/1000)) { bad=true; return }
            val kind=parts[1]
            val value=parts[2]
            // Snapshot and graph events may carry an earlier sample time.
            if (kind=="EVENT" && value=="SPP_CONNECTED") connected=true
            if (kind=="EVENT" && value!="TX_OK") return
            if (ms<last) { bad=true; return }
            last=ms
            when(kind) {
                "TX_ATTEMPT" -> {
                    val bytes=runCatching { unpack(value) }.getOrNull()
                    if (bytes==null) { bad=true; return }
                    if (pending!=null || bytes.last().toInt()!=13 ||
                        bytes.count { it.toInt()==13 }!=1) bad=true
                    else pending=Chunk(true,position,ms,bytes)
                }
                "EVENT" -> {
                    val sent=pending
                    if (sent==null) bad=true else chunks.add(sent)
                    pending=null
                }
                "RX" -> {
                    if (pending!=null) bad=true
                    else {
                        val bytes=runCatching { unpack(value) }.getOrNull()
                        if (bytes==null) bad=true else chunks.add(Chunk(false,position,ms,bytes))
                    }
                }
                "END" -> ended=true
                else -> bad=true
            }
        }
        val buf=ByteArray(16384)
        var used=0
        var total=0
        while (true) {
            val b=input.read()
            if (b<0) break
            total++
            require(total<=AutocomLocalJournal.MAX_EXPORT_BYTES)
            if (total%32768==0) active()
            if (b==10) {
                consume(String(buf,0,used,Charsets.UTF_8).removeSuffix("\r"))
                used=0
            } else {
                require(used<buf.size)
                buf[used++]=b.toByte()
            }
        }
        if (used!=0) bad=true
        flush()
        require(headerSeen)
        if (number==0) return "Bluetooth SPP · журнал пуст"
        return "Bluetooth SPP · принято сеансов $imported · пропущено $ignored из $number. \nПодключение SPP · $links · из них без обмена · $linkOnly\nСеансы с ответом CDP+ · $models · с ответом 3201 · $versions\nНомера TX/RX — строки TXT. Пропущены незавершённые, повреждённые или без подтверждённых передач."
    }
}
