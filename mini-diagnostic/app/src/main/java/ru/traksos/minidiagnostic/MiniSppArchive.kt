package ru.traksos.minidiagnostic

import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.security.MessageDigest

/** Stream a local v1 export. Only confirmed byte records reach the shared CDP parser. */
internal object MiniSppArchive {
    private const val HEADER="TRAKSOS AUTOCOM JOURNAL v1"
    private val marker=Regex("""--- SESSION ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.log ---""")
    private const val DESCRIPTION="Raw adapter observations; not verified ECU diagnostics."
    private val start=Regex("""START UTC_EPOCH_MS=([0-9]+) MODE=(link|identity|metadata|passive|j1939bench|j1939pilot|mp3snapshot|scaniaS6|knorrTebs|wabcoTebs|btBench|addressedblocked)""")
    private val end=Regex("""[A-Z0-9_]{1,64}(?: .*)?""")
    private val event=Regex("""[A-Z0-9_]{1,64}""")
    private fun hex(c:Char):Int = when(c) {
        in '0'..'9' -> c-'0'
        in 'a'..'f' -> c-'a'+10
        in 'A'..'F' -> c-'A'+10
        else -> -1
    }
    private data class Chunk(val tx:Boolean,val line:Int,val ms:Long,val bytes:ByteArray)
    private fun unpack(value:String):ByteArray {
        require(value.length in 2..12287 && value.length%3==2)
        return ByteArray((value.length+1)/3) { i ->
            val p=i*3
            require(i==0 || value[p-1]==' ')
            val hi=hex(value[p])
            val lo=hex(value[p+1])
            require(hi>=0 && lo>=0)
            (hi*16+lo).toByte()
        }
    }

    data class AddressedSession(val profile:AddressedFaultProfile,val precheck:Boolean,
                                val checkOnly:Boolean,val completed:Boolean,val failedOrCancelled:Boolean=false,
                                val reused:Boolean=false)

    fun read(input:InputStream,active:()->Unit,
        addressed:(String,AddressedSession)->Unit={_,_->},
        family:((String,String)->Unit)?=null,
        emit:(String,Boolean,Int,Long,ByteArray)->Unit):String {
        val chunks=mutableListOf<Chunk>()
        // Keep only the current bounded log. Replaying a family requires the
        // target, TX_OK and terminal state in addition to the raw wire data.
        var familyLog:StringBuilder?=null
        var number=0
        var position=0
        var mp3=false
        var reused=false
        var scania=false
        var blocked=false
        var isolatedBench=false
        var selected:AddressedFaultProfile?=null
        var precheck=false
        var checkOnly=false
        var completed=false
        var failedOrCancelled=false
        var started=false
        var ended=false
        var bad=false
        var ignored=0
        var duplicates=0
        val seen=mutableMapOf<String,ByteArray>()
        val digest=MessageDigest.getInstance("SHA-256")
        var currentId:String?=null
        var imported=0
        var familyPartial=0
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
            val uuid=currentId ?: return
            val fingerprint=digest.digest()
            val old=seen.putIfAbsent(uuid,fingerprint)
            // parse() owns its aggregation: a conflict discards the entire import, not
            // merely the later occurrence. No arbitrary version of a UUID is trusted.
            require(old==null || MessageDigest.isEqual(old,fingerprint)) {
                "Conflicting SPP session UUID: $uuid"
            }
            if (old!=null) {
                duplicates++
                ignored++
            } else {
                selected?.let { profile ->
                    if(!profile.canReadList && !(precheck && checkOnly))bad=true
                    val fifth=chunks.asSequence().filter{it.tx}.drop(4).firstOrNull()
                    if(profile.archiveOnly || (profile.fieldRequest!=null && !precheck))bad=true
                    else if(fifth!=null){
                        val probe=AddressedPrecheck.forProfile(profile).query+"\r"
                        if(precheck!=(String(fifth.bytes,Charsets.US_ASCII)==probe))bad=true
                    }
                }
                val complete=started && ended && !bad && pending==null
                if (connected && complete) links++
                if (connected && complete && chunks.isEmpty()) linkOnly++
                // An unconfirmed trailing TX must not produce any generic
                // transfer or metadata observation. For Scania only, a strict
                // parser may recover previously confirmed ECU observations,
                // including identity or a list before its close, with a real
                // FAILED/CANCELLED terminal. No pending bytes are replayed;
                // only wire replay, never event labels, proves a response.
                val partialLog=familyLog?.toString()?.takeIf{
                    scania && started && ended && !bad && connected && pending!=null &&
                        failedOrCancelled && chunks.any { it.tx } &&
                        MiniFamilyHistory.scania(it)?.let { a ->
                            a.safeScope && a.blocks.any { row -> row.responded }
                        }==true
                }
                if(partialLog!=null && family!=null){
                    imported++
                    familyPartial++
                    family.invoke("SPP №$number",partialLog)
                }else if (isolatedBench || !complete || !connected || chunks.none { it.tx }) ignored++
                else {
                    imported++
                    metadata()
                    selected?.let { addressed("SPP №$number",AddressedSession(it,precheck,checkOnly,completed,failedOrCancelled,reused)) }
                    familyLog?.let { family?.invoke("SPP №$number",it.toString()) }
                    for (chunk in chunks) emit("SPP №$number",chunk.tx,chunk.line,chunk.ms*1000,chunk.bytes)
                }
            }
            currentId=null
            familyLog=null
            mp3=false
            reused=false
            scania=false
            blocked=false
            isolatedBench=false
            selected=null
            precheck=false
            checkOnly=false
            completed=false
            failedOrCancelled=false
            connected=false
            chunks.clear()
            started=false
            ended=false
            bad=false
            pending=null
            last=-1L
            sessionBytes=0
        }
        var descriptionAllowed=false
        val decoder=Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
        fun consume(buf:ByteArray,length:Int,terminated:Boolean) {
            position++
            // CRLF and LF exports are equivalent; keep all nonempty record bytes,
            // including damaged records, for duplicate/conflict detection.
            val size=if (terminated && length>0 && buf[length-1]==13.toByte()) length-1 else length
            val line=runCatching { decoder.reset().decode(ByteBuffer.wrap(buf,0,size)).toString() }.getOrNull()
            if (!headerSeen) {
                require(position==1 && terminated && line==HEADER)
                headerSeen=true
                descriptionAllowed=true
                return
            }
            if (terminated && line==HEADER) {
                flush()
                descriptionAllowed=true
                return
            }
            if (terminated && line!=null) {
                val match=marker.matchEntire(line)
                if (match!=null) {
                    flush()
                    number++
                    require(number<=AutocomLocalJournal.MAX_SESSIONS)
                    currentId=match.groupValues[1]
                    descriptionAllowed=false
                    return
                }
                // A broken session marker must not silently join two sessions.
                require(!line.startsWith("--- SESSION ")) { "Invalid SPP session UUID" }
            }
            if (currentId==null) {
                require(terminated && (line=="" || (descriptionAllowed && line==DESCRIPTION)))
                if (line==DESCRIPTION) descriptionAllowed=false
                return
            }
            if (terminated && size==0) return
            digest.update(buf,0,size)
            // Newline and a torn final record have distinct fingerprints.
            if (terminated) digest.update(10.toByte())
            sessionBytes+=size+1
            if (!terminated || line==null || sessionBytes>AutocomLocalJournal.MAX_BYTES ||
                ended || line.any { it.isISOControl() }) bad=true
            if (bad || line==null) return
            if (!started) {
                val match=start.matchEntire(line)
                started=match?.groupValues?.get(1)?.toLongOrNull()?.let { it>=0 }==true
                val mode=match?.groupValues?.get(2)
                mp3=mode=="mp3snapshot"
                scania=mode=="scaniaS6"
                blocked=mode=="addressedblocked"
                isolatedBench=mode=="btBench"
                if(started && family!=null && (mode=="scaniaS6" || mode=="knorrTebs" || mode=="wabcoTebs")){
                    familyLog=StringBuilder().append(line).append('\n')
                }
                bad=!started
                return
            }
            familyLog?.append(line)?.append('\n')
            val parts=line.split(' ',limit=3)
            val ms=parts.first().toLongOrNull()
            if (parts.size!=3 || ms==null || ms !in 0L..(Long.MAX_VALUE/1000)) { bad=true; return }
            val kind=parts[1]
            val value=parts[2]
            // An unsupported selection has no wire evidence, even if a forged
            // archive appends a connected event or complete TX/RX pair.
            if(blocked && (kind!="END" || !value.startsWith("NOT_ATTEMPTED NO_CONFIRMED_ADDRESSED_PROFILE "))){
                bad=true;return
            }
            // Snapshot and graph events may carry an earlier sample time.
            if (kind=="EVENT" && value!="TX_OK" && value!="SPP_CONNECTED") {
                // A failed send or a lost link ends attribution. Never let a
                // later TX_OK or RX complete a pair across that boundary.
                if (value=="SPP_DISCONNECTED" || value=="TX_FAILED") {
                    bad=true
                    return
                }
                if(mp3 && value=="SPP_REUSED"){
                    if(connected || reused || pending!=null || chunks.isNotEmpty() || ms<last)bad=true
                    reused=true
                    last=ms
                }
                if(value=="MP3_CHECK_ONLY"){
                    if(!precheck || checkOnly || pending!=null || chunks.isNotEmpty() || ms<last)bad=true
                    checkOnly=true
                    last=ms
                }
                if(value=="MP3_PRECHECK"){
                    if(selected==null || precheck || pending!=null || chunks.isNotEmpty() || ms<last)bad=true
                    precheck=true
                    last=ms
                }
                if (value.startsWith("MP3_FAULTS_")) {
                    val profile=AddressedFaultProfile.entries.singleOrNull { "MP3_FAULTS_"+it.name==value }
                    if (!mp3 || !connected || selected!=null || pending!=null || chunks.isNotEmpty() ||
                        profile==null || ms<last) bad=true
                    else {
                        selected=profile
                        last=ms
                    }
                }
                if (!event.matches(value) && !value.startsWith("J1939_SNAPSHOT_V1 ")) bad=true
                return
            }
            if (ms<last) { bad=true; return }
            last=ms
            when(kind) {
                "TX_ATTEMPT" -> {
                    val bytes=runCatching { unpack(value) }.getOrNull()
                    if (bytes==null) { bad=true; return }
                    if (!connected || pending!=null || bytes.last().toInt()!=13 ||
                        bytes.count { it.toInt()==13 }!=1) bad=true
                    else pending=Chunk(true,position,ms,bytes)
                }
                "EVENT" -> {
                    if (value=="SPP_CONNECTED") {
                        if (connected) bad=true else connected=true
                    } else {
                        val sent=pending
                        if (!connected || sent==null) bad=true else chunks.add(sent)
                        pending=null
                    }
                }
                "RX" -> {
                    if (!connected || pending!=null) bad=true
                    else {
                        val bytes=runCatching { unpack(value) }.getOrNull()
                        if (bytes==null) bad=true else chunks.add(Chunk(false,position,ms,bytes))
                    }
                }
                "END" -> if (end.matches(value)) {
                    ended=true
                    val terminal=value.substringBefore(' ')
                    completed=terminal=="SPP_CONNECTED"
                    failedOrCancelled=terminal=="FAILED" || terminal=="CANCELLED"
                } else bad=true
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
                consume(buf,used,true)
                used=0
            } else {
                require(used<buf.size)
                buf[used++]=b.toByte()
            }
        }
        if (used!=0) consume(buf,used,false)
        flush()
        require(headerSeen)
        if (number==0) return "Bluetooth SPP · журнал пуст"
        return "Bluetooth SPP · принято сеансов $imported · пропущено $ignored из $number · повторы UUID $duplicates. \nПодключение SPP · $links · из них без обмена · $linkOnly\nСеансы с ответом CDP+ · $models · с ответом 3201 · $versions\nНомера TX/RX — строки TXT. Пропущены незавершённые, повреждённые или без подтверждённых передач."+
            if(familyPartial>0)"\nScania: частичных сеансов с сохранёнными данными блоков $familyPartial. Последняя отправка не подтверждена; её данные не использованы." else ""
    }
}
