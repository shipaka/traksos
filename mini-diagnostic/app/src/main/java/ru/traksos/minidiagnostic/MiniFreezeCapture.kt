package ru.traksos.minidiagnostic

// One call per validated single-bus file. The regular DM1/DM2 receiver remains independent.
internal class MiniFreezeCapture private constructor(
    private val matches:Map<Key,Set<String>>, private val ambiguous:Boolean
) {
    private data class Key(val sa:Int, val spn:Int, val fmi:Int)
    private val rows=mutableListOf<String>()
    private val names=mutableMapOf<Int,String>()
    private fun kind(pgn:Int)=if(pgn==65259) "CI" else MiniJ1939Freeze.label(pgn)
    private val schemas=mutableMapOf<Int,MiniJ1939Freeze.Schema>()
    private val reading=mutableSetOf<Int>()
    private val pending25=mutableMapOf<Int,Int>()
    private val overlap=mutableSetOf<Int>()
    private var time=0L

    // Invalidate immediately on announcement, even if a replacement transfer later fails.
    fun start(sa:Int,pgn:Int):Boolean {
        if(kind(pgn)==null) return false
        if(pgn==MiniJ1939Freeze.DM24) {
            schemas.remove(sa)
            if(!reading.add(sa) || sa in pending25) overlap.add(sa)
        } else if(pgn==MiniJ1939Freeze.DM25) {
            if(sa in reading) overlap.add(sa)
            pending25[sa]=(pending25[sa] ?: 0)+1
        }
        return true
    }

    private fun end25(sa:Int) {
        val n=pending25[sa] ?: return
        if(n==1) pending25.remove(sa) else pending25[sa]=n-1
    }

    private fun incomplete(events:List<TruckCaptureEvent>) {
        for(event in events.filterIsInstance<TruckCaptureEvent.Incomplete>()) {
            val label=kind(event.pgn) ?: continue
            if(event.pgn==MiniJ1939Freeze.DM25) end25(event.sourceAddress)
            if(event.pgn==MiniJ1939Freeze.DM24) {
                schemas.remove(event.sourceAddress)
                reading.remove(event.sourceAddress)
            }
            rows.add("$time мс · SA ${event.sourceAddress} · $label · неполная передача (${event.reason})")
        }
    }

    fun complete(sa:Int,pgn:Int,bytes:ByteArray,transport:String) {
        val label=kind(pgn) ?: return
        val title="$time мс · SA $sa · J1939 $label · $transport"
        if(pgn==65259) {
            // Complete single-frame or transport-validated payload only. No raw fields in the summary.
            val ci=MiniNetworkIdentity.j1939(sa,pgn,bytes)
            val note=when {
                ambiguous -> "есть конфликт адресов, сопоставление отключено"
                ci==null -> "некорректный ответ"
                else -> MiniJ1939NameIndex.component(sa,ci.fields).ifEmpty { "получен ответ, точного совпадения нет" }
            }
            rows.add("$title · PGN 65259 · $note")
            return
        }
        if(pgn==MiniJ1939Freeze.DM24) {
            reading.remove(sa)
            val schema=MiniJ1939Freeze.schema(bytes)
            when {
                schema==null -> rows.add("$title · неверная схема")
                ambiguous || sa in overlap -> rows.add("$title · неоднозначный источник или пересечение передач")
                else -> {
                    schemas[sa]=schema
                    val order=schema.fields.joinToString(", ") { "${it.spn} (${it.width} Б)" }
                    rows.add("$title · SPN всего ${schema.descriptors}, в потоке ${schema.streaming}, в тестах ${schema.tests}"+
                        "\nПорядок SPN в DM25 · "+order.ifEmpty { "нет полей" })
                }
            }
            return
        }
        if(pgn==MiniJ1939Freeze.DM25) end25(sa)
        val frames=MiniJ1939Freeze.decode(pgn,bytes,schemas[sa])
        if(frames==null) {
            rows.add("$title · неверная длина или код")
            return
        }
        if(frames.isEmpty()) rows.add("$title · блок не передал снимков")
        for(frame in frames) {
            val dtc=frame.code
            val key=dtc.spn?.let { Key(sa,it,dtc.fmi) }
            val also=if(key==null || ambiguous) emptySet() else matches[key].orEmpty()
            rows.add(buildString {
                append(title)
                names[sa]?.let { append("\nПо NAME · ").append(it) }
                append("\nSPN ").append(dtc.spn?.toString() ?: "старого формата")
                append(" / FMI ").append(dtc.fmi).append(" / OC ").append(dtc.occurrence?.toString() ?: "—")
                if(also.isNotEmpty()) append("\nСовпадает SA и код в записи · ").append(also.joinToString(" и "))
                if(ambiguous) append("\nАдреса неоднозначны, сопоставление отключено")
                if(frame.note!=null) append("\n").append(frame.note)
                for(v in frame.values) append("\n").append(MiniJ1939Freeze.describe(v))
            })
        }
    }

    private fun accept(f:TruckCanCapture.Frame) {
        val sa=f.id and 255
        if(sa>253) return
        val group=(f.id ushr 8) and 0x3FFFF
        if(group==0xEEFF) {
            val n=TruckJ1939Inventory.decodeName(f.payload)
            val label=when {
                ambiguous -> "неоднозначная запись, сопоставление отключено"
                n==null -> "некорректная заявка"
                else -> {
                    val hint=MiniJ1939NameIndex.summary(n)
                    if(hint.isNotEmpty()) names[sa]=hint
                    "код ${n.manufacturerCode} · функция ${n.function}" + if(hint.isEmpty()) "" else " · $hint"
                }
            }
            rows.add("$time мс · SA $sa · NAME · $label")
        } else if(group and 0x3FF00 == 0xEA00) {
            val dst=group and 255
            if(f.payload.size!=3 || dst==254) return
            val b=f.payload.map { it.toInt() and 255 }
            val target=b[0] or (b[1] shl 8) or (b[2] shl 16)
            val label=if(target==60928) "NAME" else kind(target) ?: return
            val to=if(dst==255) "всем" else "DA $dst"
            rows.add("$time мс · запрос J1939 $label · PGN $target · SA $sa → $to")
        } else if(start(sa,group)) complete(sa,group,f.payload,"CAN")
    }

    private fun run(frames:List<TruckCanCapture.Frame>):List<String> {
        val bam=TruckJ1939Bam(this)
        val directed=TruckJ1939Directed(this)
        for(f in frames) {
            time=f.timestamp
            incomplete(bam.accept(f.id,true,true,f.payload,time))
            incomplete(directed.accept(f.id,f.payload,time))
            accept(f)
        }
        incomplete(bam.finish())
        incomplete(directed.finish())
        return rows
    }

    companion object {
        fun review(frames:List<TruckCanCapture.Frame>, events:List<TruckCaptureEvent>, ambiguous:Boolean):List<String> {
            val matches=mutableMapOf<Key,MutableSet<String>>()
            if(!ambiguous) for(event in events.filterIsInstance<TruckCaptureEvent.Complete>()) {
                val report=event.report
                val name=if(report.kind==TruckDmKind.ACTIVE) "DM1" else "DM2"
                for(code in report.codes) {
                    val key=Key(report.sourceAddress,code.spn ?: continue,code.fmi)
                    matches.getOrPut(key){linkedSetOf()}.add(name)
                }
            }
            return MiniFreezeCapture(matches,ambiguous).run(frames)
        }
    }
}
