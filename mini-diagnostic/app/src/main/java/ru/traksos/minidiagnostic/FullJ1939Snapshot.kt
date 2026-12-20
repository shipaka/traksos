package ru.traksos.minidiagnostic

/** A single route, after a valid DM1. Never infer an ECU model from an SA. */
internal class FullJ1939Snapshot(private val sources:Set<Int>, private val profile:ExtraSnapshot=ExtraSnapshot.FULL) {
    companion object {
        fun save(session:AutocomLocalJournal.Session, entry:CdpJ1939ScanEntry, profile:ExtraSnapshot=ExtraSnapshot.FULL):Boolean {
            val ref=entry.report.reference
            val header=listOf("EXTRA "+profile.title+" · "+entry.route.label)+
                ref?.fullSummary.orEmpty().ifEmpty { listOf("Опрос параметров не начат") }.map { "EXTRA "+it }
            if(!session.snapshot(header)) return false
            // Persist the summary independently. Raw TX/RX and summary survive
            // even when the full human-readable expansion would exceed the cap.
            val rows=ref?.additional.orEmpty()
            return rows.isEmpty() || session.snapshot(rows.map{"EXTRA "+it},commonSnapshot=true)
        }
    }
    class Group {
        val valuesBySource=linkedMapOf<Int,Int>()
    }

    private val received=linkedMapOf<Int,Group>()
    private val attempted=linkedSetOf<Int>()
    fun start(pgn:Int) { attempted.add(pgn) }
    fun accept(pgn:Int, group:Group) { received[pgn]=group }

    fun summary():List<String> = buildList {
        val plan=profile.keys
        val useful=received.filterValues { g -> g.valuesBySource.values.any { it>0 } }.keys
        add("J1939 · запросов ${attempted.size} из ${plan.size} · PGN с показаниями ${useful.size}")
        fun list(label:String, ids:Collection<Int>) {
            if(ids.isNotEmpty()) add(label+" · "+ids.joinToString())
        }
        list("Без ответа от источников DM1",received.filterValues { it.valuesBySource.isEmpty() }.keys)
        list("Только недоступные значения",received.filterValues {
            it.valuesBySource.isNotEmpty() && it.valuesBySource.values.all { count -> count==0 }
        }.keys)
        list("Ответ не подтверждён",attempted-received.keys)
        list("Не запрашивались",plan-attempted)
        for(source in sources.sorted()) {
            val groups=received.filterValues { source in it.valuesBySource }
            val count=groups.values.sumOf { it.valuesBySource.getValue(source) }
            val sa=source.toString(16).uppercase().padStart(2,'0')
            add("SA 0x$sa · групп с ответом ${groups.size} · доступно значений $count")
            if(profile==ExtraSnapshot.EXTENDED) {
                list("SA 0x$sa · PGN с показаниями",groups.filterValues { it.valuesBySource.getValue(source)>0 }.keys)
            }
        }
    }
}
