package ru.traksos.minidiagnostic

import java.io.DataInputStream
import java.io.InputStream

/** Classic LE USBPcap, observed CDP+ FTDI bulk endpoints only. Only aggregate fields for selected MP3 formats are retained for comparison. */
internal object UsbParameterArchive {
    data class Result(val rows: List<String>, val answers: Int, val rejected: Int,
        val samples:List<Sample> = emptyList(),val sessions:List<String> = emptyList(),val faults:List<String> = emptyList(),val statuses:List<String> = emptyList(),val source:String="USBPcap")
    data class Sample(val key:String, val usb:String, val count:Int, val blank:Int,
        val bytes:List<Int?>, val fields:List<Field>)
    data class Field(val low:Int?,val high:Int?,val missing:Int) {
        fun display():String {
            val range=when {
                low==null -> "нет значения"
                low==high -> low.toString()
                else -> "$low…$high"
            }
            return range + if (missing>0) " · FFFF × $missing" else ""
        }
    }
    private class Word {
        var low=65535
        var high=-1
        var missing=0
        fun add(n:Int) {
            if (n==65535) missing++
            else { low=minOf(low,n); high=maxOf(high,n) }
        }
        fun freeze()=Field(low.takeIf { high>=0 },high.takeIf { it>=0 },missing)
    }

    fun compare(a:Result,b:Result):List<String> {
        val left=a.samples.groupBy { it.key }
        val right=b.samples.groupBy { it.key }
        return (left.keys+right.keys).sorted().map { key ->
            val x=left[key].orEmpty()
            val y=right[key].orEmpty()
            buildString {
                append(key)
                fun show(tag:String,list:List<Sample>) {
                    if (list.isEmpty()) append("\n$tag · нет группы")
                    for (s in list) {
                        append("\n$tag · "+(if (s.usb.startsWith("SPP")) "" else "USB ")+s.usb+" · ответов "+s.count+" · все FF "+s.blank)
                        s.fields.forEachIndexed { i,f -> append("\nU16 LE "+(i+1)+" · "+f.display()) }
                    }
                }
                show("A",x)
                show("B",y)
                if (x.size>1 || y.size>1) append(if ((x+y).any { it.usb.startsWith("SPP") }) "\nНесколько источников · разность не вычисляется" else "\nНесколько USB-устройств · разность не вычисляется")
                else if (x.size==1 && y.size==1) {
                    val l=x.single()
                    val r=y.single()
                    if (l.count==l.blank || r.count==r.blank) {
                        append("\nНет двух непустых выборок")
                    } else {
                        val changed=l.bytes.indices.filter { l.bytes[it]==null || r.bytes[it]==null }
                        val different=l.bytes.indices.filter { it !in changed && l.bytes[it]!=r.bytes[it] }
                        if (changed.isNotEmpty()) append("\nНестабильные байты · "+changed.joinToString { (it+1).toString() })
                        if (different.isNotEmpty()) append("\nРазличаются байты · "+different.joinToString { (it+1).toString() })
                        if (changed.isEmpty() && different.isEmpty()) append("\nНепустые ответы совпадают")
                    }
                    for (i in l.fields.indices) {
                        val u=l.fields[i]
                        val v=r.fields[i]
                        val from=u.low ?: continue
                        val to=v.low ?: continue
                        if (u.missing==0 && v.missing==0 && u.high==from && v.high==to)
                            append("\nB − A · U16 LE "+(i+1)+" · "+(to-from))
                    }
                }
            }
        }
    }
    private data class Request(val ecu:String, val bytes:ByteArray, val frame:Int, val time:Long)
    private class Stats(val first:Int, size:Int) {
        var sampleKey:String?=null
        var usb=""
        var words=emptyList<Word>()
        var count=0
        var last=first
        var blank=0
        var previous:ByteArray?=null
        val changed=BooleanArray(size)
        var low=Int.MAX_VALUE
        var high=Int.MIN_VALUE
    }
    private class Line(private val incoming:Boolean=false) {
        val text=StringBuilder()
        var start=0
        var firstUs=0L
        var overflow=false
        fun feed(b:Int,frame:Int,time:Long,emit:(String,Int,Long)->Unit) {
            if (b==13) {
                if (overflow || text.isNotEmpty()) emit(if (overflow) "" else text.toString(),start,firstUs)
                overflow=false
                text.setLength(0)
            } else if (!overflow && !(b==10 && text.isEmpty())) {
                if (text.isEmpty()) { start=frame; firstUs=time }
                val limit=if(incoming && text.length>=2048 && text.startsWith("*88 "))
                    RecordedDtcListComparison.MAX_LIST_CHARS else 2048
                if (b !in 32..126 || text.length>=limit) overflow=true else text.append(b.toChar())
            }
        }
    }
    private data class OutTransfer(val usb:String,val irp:Long)
    private class Device {
        var transportBlocked=false
        val tx=Line()
        val rx=Line(true)
        var pending:Request?=null
        // Replies contain no ECU address. Quarantine the whole overlapping burst.
        var outstanding=0
        var identityFrame=0
        var identityTime=0L
    }
    private val syntax=Regex("""\*608_(80|82|83|87)_([0-9A-F]{2})_F2_([0-9A-F]{2}(?:_[0-9A-F]{2}){1,7})""")
    private fun request(line:String, frame:Int, time:Long):Request? {
        val (mode,ecu,tail)=syntax.matchEntire(line)?.destructured ?: return null
        val body=tail.split('_')
        val data=if (mode=="80") body.drop(1) else body
        val length=when(data.firstOrNull()) { "21" -> 2; "22" -> 3; else -> return null }
        if (mode=="80" && body.first().toInt(16)!=length) return null
        if (mode!="80" && mode.last().digitToInt()!=body.size) return null
        if (data.size<length || data.drop(length).any { it!="FF" }) return null
        return Request(ecu,ByteArray(length){data[it].toInt(16).toByte()},frame,time)
    }
    private fun ByteArray.le(i:Int,n:Int):Long {
        var x=0L
        for (j in 0 until n) x=x or ((this[i+j].toLong() and 255L) shl (8*j))
        return x
    }
    private fun hex(b:Byte)=(b.toInt() and 255).toString(16).uppercase().padStart(2,'0')

    fun parse(input:InputStream, checkActive:()->Unit={}):Result {
        val stream=DataInputStream(input.buffered())
        val header=ByteArray(24)
        stream.mark(1)
        val spp=stream.read()=='T'.code
        stream.reset()
        val devices=mutableMapOf<String,Device>()
        val groups=linkedMapOf<String,Stats>()
        val packet=ByteArray(65535)
        var frame=0
        var total=24L
        var rejected=0
        var answers=0
        val trace=UsbSessionTrace()
        val families=MiniFamilyRoutes()
        val sppFaults=mutableListOf<String>()
        val sppChecks=mutableListOf<String>()
        var sppLimited=false
        fun familySession(name:String,log:String) {
            val checkOnly=log.substringBefore('\n').endsWith(" MODE=wabcoTebs")
            if(!checkOnly && sppLimited)return
            checkActive()
            // Same strict replay as device history. Never use an imported
            // selection label or the END detail as evidence for a fault.
            val result=MiniFamilyHistory.rows(log)
            val heading=result.first().substringBefore('\n')
            if(checkOnly){
                sppChecks.add("$name · "+result.joinToString("\n"))
                return
            }
            for(row in result.drop(1)){
                if(sppFaults.size>=256){
                    sppLimited=true
                    return
                }
                sppFaults.add("$name · $heading\n$row")
            }
        }
        val statuses=UsbStatusSeries()
        fun response(q:Request,line:String,usb:String,time:Long) {
            if (time-q.time !in 0L..10_000_000L || !line.startsWith("*")) return
            val fields=line.drop(1).split(' ')
            if (fields.size !in (q.bytes.size+1)..258) return
            val bytes=ByteArray(fields.size)
            for ((i,field) in fields.withIndex()) {
                if (field.length !in 1..3 || !field.all { it in '0'..'9' }) return
                val value=field.toInt()
                if (value>255) return
                bytes[i]=value.toByte()
            }
            if (bytes[0].toInt()!=q.bytes[0].toInt()+64) return
            for (i in 1 until q.bytes.size) if (bytes[i]!=q.bytes[i]) return
            val size=bytes.size-q.bytes.size
            val id=q.bytes.drop(1).joinToString(""){hex(it)}
            val service=hex(q.bytes[0])
            val known=Mp3ParameterEvidence.match(q.ecu,q.bytes,bytes)
            val label=if (known==null) "Нет совпадения с MP3" else
                "Совпадение формата MP3 · " + (Mp3ParameterEvidence.blocks.find { it.ecu==q.ecu }?.name ?: q.ecu)
            val key="USB $usb · ЭБУ "+q.ecu+" · $service $id · $size Б\n$label"
            val stat=groups.getOrPut(key) {
                require(groups.size<1024)
                Stats(q.frame,size)
            }
            stat.count++
            stat.last=q.frame
            answers++
            rejected--
            if (service=="22" && id.startsWith("F1")) return
            val payload=bytes.copyOfRange(q.bytes.size,bytes.size)
            if (known!=null && (service=="21" && id in setOf("03","07") ||
                    service=="22" && (id.startsWith("1D") || id=="1E04"))) {
                stat.sampleKey="ЭБУ "+q.ecu+" · $service $id · $size Б\n$label"
                stat.usb=usb
                if (service=="22" && id.startsWith("1D") && size==4) {
                    if (stat.words.isEmpty()) stat.words=listOf(Word(),Word())
                    stat.words.forEachIndexed { i,w -> w.add(payload.le(i*2,2).toInt()) }
                }
            }
            if (payload.all { it.toInt()==-1 }) {
                stat.blank++
                return
            }
            stat.previous?.let { old ->
                for (i in payload.indices) if (old[i]!=payload[i]) stat.changed[i]=true
            }
            stat.previous=payload
            if (known!=null && q.ecu=="A8" && service=="21" && id=="03" && size==5) {
                val n=payload.le(3,2).toInt()
                if (n!=65535) {
                    stat.low=minOf(stat.low,n)
                    stat.high=maxOf(stat.high,n)
                }
            }
        }
        fun consume(device:Device,usb:String,ep:Int,frame:Int,time:Long,value:Int) {
            val line=if (ep==2) device.tx else device.rx
            line.feed(value,frame,time) { text,start,firstUs ->
                val identity=ep==129 && text=="*CDP+" && device.identityFrame>0 &&
                    start>device.identityFrame && firstUs>=device.identityTime
                device.identityFrame=if (ep==2 && text=="*20A") start else 0
                device.identityTime=firstUs
                if (identity) {
                    // Only the adjacent, exact identity echo can end quarantine.
                    // Never carry an ECU association across this boundary.
                    device.pending=null
                    device.outstanding=0
                    device.transportBlocked=false
                    statuses.boundary(usb)
                    trace.boundary(usb)
                    families.boundary(usb)
                }
                if (device.transportBlocked) return@feed
                statuses.line(usb,ep==2,text,start,firstUs)
                trace.line(usb,ep==2,text,start,firstUs)
                if(!spp)families.feed(usb,ep==2,text,start,firstUs)
                if (ep==2) {
                    val next=request(text,start,time)
                    if (next!=null) rejected++
                    if (device.outstanding>0) {
                        device.outstanding++
                        device.pending=null
                    } else if (next!=null) {
                        device.outstanding=1
                        device.pending=next
                    }
                } else if (device.outstanding>0) {
                    val old=device.pending
                    device.pending=null
                    device.outstanding--
                    if (old!=null && start>old.frame) response(old,text,usb,time)
                }
            }
        }
        val source=if (spp) {
            MiniSppArchive.read(stream,checkActive,trace.faults::beginAddressed,::familySession) { name,tx,row,us,bytes ->
                trace.faults.sppChunk(name,tx,row,bytes,us)
                val device=devices.getOrPut(name) { Device() }
                for (value in bytes) consume(device,name,if (tx) 2 else 129,row,us,value.toInt() and 255)
            }.also { trace.faults.finishSpp() }
        } else {
            stream.readFully(header)
            require(header.le(0,4)==0xa1b2c3d4L && header.le(4,2)==2L && header.le(6,2)==4L &&
                header.le(20,4)==249L)
            val pendingOut=mutableSetOf<OutTransfer>()
            var outSubmitted=0
            var outConfirmed=0
            var unmatchedCompletions=0
            var failedIn=0
            var failedUnmatchedOut=0
            fun blockDevice(usb:String) {
                // Partial lines, outstanding requests, channel and fault state cannot
                // survive a transport failure. A new exact identity echo is required.
                if (usb !in devices) require(devices.size<128)
                devices[usb]=Device().also { it.transportBlocked=true }
                statuses.boundary(usb)
                trace.boundary(usb)
                families.boundary(usb)
            }
            while (true) {
                val first=stream.read()
                if (first<0) break
                frame++
                if (frame%512==0) checkActive()
                header[0]=first.toByte()
                stream.readFully(header,1,15)
                val n=header.le(8,4)
                total+=16+n
                require(total<=64L*1024*1024 && n in 27L..65535L && n==header.le(12,4))
                stream.readFully(packet,0,n.toInt())
                if (packet[22].toInt()!=3) continue
                val ep=packet[21].toInt() and 255
                if (ep!=2 && ep!=129) continue
                val offset=packet.le(0,2).toInt()
                require(offset in 27..n.toInt() && packet.le(23,4)==n-offset)
                val size=n.toInt()-offset
                val usb=packet.le(17,2).toString()+"/"+packet.le(19,2)
                // USBPcap: info bit 0 is completion (PDO -> FDO). The status
                // field is defined only for completion, not a submitted URB.
                // https://desowin.org/usbpcap/captureformat.html
                val info=packet[16].toInt() and 255
                require(packet.le(14,2)==9L && info in 0..1)
                val completion=info==1
                val status=packet.le(10,4)
                val key=OutTransfer(usb,packet.le(2,8))
                if (ep==2 && completion) {
                    require(size==0) { "Unexpected USB OUT completion payload" }
                    if (pendingOut.remove(key)) {
                        // A response may already have been aggregated. Reject the
                        // entire import rather than leave a false request association.
                        require(status==0L) { "Observed USB OUT completed with error" }
                        outConfirmed++
                    } else {
                        unmatchedCompletions++
                        if (status!=0L) {
                            failedUnmatchedOut++
                            blockDevice(usb)
                        }
                    }
                    continue
                }
                if (ep==129 && !completion) {
                    require(size==0) { "Unexpected USB IN submission payload" }
                    continue
                }
                if (ep==129 && status!=0L) {
                    failedIn++
                    blockDevice(usb)
                    continue
                }
                if (size==0) continue
                if (ep==2) {
                    // A payload-only export omits completions and can reuse an IRP.
                    // Such submissions remain observations, never confirmations.
                    outSubmitted++
                    if (key !in pendingOut) require(pendingOut.size<4096)
                    pendingOut.add(key)
                } else {
                    require(size%64!=1) { "Incomplete FTDI status header" }
                }
                val device=devices.getOrPut(usb) { require(devices.size<128); Device() }
                val time=header.le(0,4)*1_000_000+header.le(4,4)
                for (i in offset until n.toInt()) {
                    if (ep==129 && (i-offset)%64<2) continue
                    consume(device,usb,ep,frame,time,packet[i].toInt() and 255)
                }
            }
            "USBPcap · номера TX/RX — кадры файла"+
                "\nEP02 OUT · отправок $outSubmitted · успешных завершений $outConfirmed"+
                " · без пары завершения "+(outSubmitted-outConfirmed)+
                " · завершений без запроса $unmatchedCompletions"+
                "\nОшибок IN · $failedIn · OUT без запроса · $failedUnmatchedOut"+
                "\nОтправка без завершения — только наблюдение в архиве, не подтверждение USB-передачи."
        }
        val rows=groups.map { (key,s) ->
            buildString {
                append(key)
                append("\nОтветов "+s.count+" · кадры запросов "+s.first+"–"+s.last)
                if (" · 22 F1" in key) append("\nСлужебное поле · содержимое скрыто")
                else {
                    if (s.blank>0) append("\nВсе байты FF · "+s.blank+" ответов без измерения")
                    if (s.count-s.blank>=2) {
                        val positions=s.changed.indices.filter { s.changed[it] }
                        append(if (positions.isEmpty()) "\nБез изменений среди непустых ответов"
                            else "\nМенялись байты · "+positions.joinToString { (it+1).toString() })
                    }
                    if (s.words.isNotEmpty()) {
                        append("\nГипотеза · два сырых U16 LE без единиц")
                        s.words.forEachIndexed { i,w -> append("\nПоле "+(i+1)+" · "+w.freeze().display()) }
                    }
                    if (s.low<=s.high) append("\nB4 + 256 × B5 · "+s.low+
                        (if (s.low==s.high) "" else "–"+s.high)+" · гипотеза о модели MR")
                }
            }
        }
        val samples=groups.values.mapNotNull { s ->
            val key=s.sampleKey ?: return@mapNotNull null
            Sample(key,s.usb,s.count,s.blank,s.changed.indices.map { i ->
                if (s.changed[i]) null else s.previous?.get(i)?.toInt()?.and(255)
            },s.words.map { it.freeze() })
        }
        fun display(lines:List<String>)=if (!spp) lines else lines.map {
            it.replace("USB SPP №","SPP №").replace("кадры запросов","строки запросов")
        }
        if(sppLimited)sppFaults.add("SPP · показаны первые 256 строк Scania и Knorr. В архиве есть другие результаты.")
        return Result(display(rows),answers,rejected,samples,display(sppChecks+families.routes()+trace.rows()),
            display(sppFaults+families.faults()+trace.faults.rows()),display(statuses.rows()),source)
    }
}
