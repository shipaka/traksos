package ru.traksos.minidiagnostic

/** CDP+ eOBD 128 search captured on 6/14. 9 and 8 select protocol families,
 * not connector pins. Never substitute this for a selected dedicated line. */
internal object CdpJ1939Eobd {
    // 6/14 at 250 is the consent entry, not proof of the detected bit rate.
    // These output-only keys can never be used to select a direct route.
    const val RESULT_KEY = "EOBD_6_14"
    const val LABEL = "Автопоиск 6/14 · скорость не определена"
    fun observations(rows:List<MiniScanBlock>):List<MiniScanBlock> = rows.map { row ->
        val old = CdpJ1939Route.CAN_6_14_250
        require(row.id.startsWith(old.name+"/"))
        val id = RESULT_KEY + "/" + row.id.substringAfter('/')
        row.copy(id=id,origins=row.origins.map { origin ->
            require(origin.owner==row.id && origin.channel.endsWith(old.label))
            origin.copy(owner=id,channel=origin.channel.removeSuffix(old.label)+LABEL)
        })
    }

    const val PREPARE = "*650"
    const val SEARCH = "*652_9_8"
    const val WAIT_MS = CdpJ1939Connection.WAIT_MS
    const val STATUS = "*203"
    const val VERSION = "*60b"
    private const val CLOSE = CdpJ1939Envelope.RESET_OR_CLOSE
    private val dm1 = CdpJ1939Envelope.request(CdpEmissionRead.DM1)
    private val allowed = setOf(VERSION, STATUS, PREPARE, SEARCH, dm1, CLOSE)
    private val idle = Regex("0 [0-9]{4}")

    fun eligible(routes:Collection<CdpJ1939Route>) =
        routes.singleOrNull() == CdpJ1939Route.CAN_6_14_250

    fun wire(command:String) = command.takeIf { it in allowed }
        ?.let { (it + "\r").toByteArray(Charsets.US_ASCII) }

    fun confirmed(steps:List<CdpJ1939ReferenceStep>):Boolean {
        if (steps.size < 4 || steps[0] != CdpJ1939ReferenceStep(VERSION,"128") ||
            steps[1].command != STATUS || !idle.matches(steps[1].logicalReply.orEmpty()) ||
            steps[2] != CdpJ1939ReferenceStep(PREPARE,"1") || steps[3].command != SEARCH) return false
        return detected(steps[3].logicalReply) == CdpHeavyDutyFamily.J1939
    }

    private fun detected(reply:String?) =
        (CdpHeavyDutyDetection.selection(reply.orEmpty()) as? CdpHeavyDutyDecision.Detected)?.protocol?.family

    fun run(port:CdpJ1939ReferencePort, active:()->Boolean,
            onDtc:(CdpEmissionRead,CdpJ1939Reply)->Unit):CdpJ1939ReferenceReport {
        val steps = mutableListOf<CdpJ1939ReferenceStep>()
        val results = linkedMapOf<CdpEmissionRead,CdpJ1939Reply>()
        var completeFrame = true
        var opened = false
        var closed = false
        fun step(command:String, timeout:Long=2200L):String? {
            if (!active() || !completeFrame) return null
            completeFrame = false
            val reply = port.exchange(checkNotNull(wire(command)),timeout)?.takeIf { it.length <= 16384 }
            steps.add(CdpJ1939ReferenceStep(command,reply))
            completeFrame = reply != null
            return reply
        }
        fun read():String? {
            if (step(VERSION) != "128") return "EOBD_VERSION"
            if (!idle.matches(step(STATUS).orEmpty())) return "EOBD_BUSY"
            if (!active()) return "CANCELLED"
            opened = true
            if (step(PREPARE,5000) != "1") return "EOBD_PREPARE"
            val name = step(SEARCH,WAIT_MS)
            if (!confirmed(steps)) return when {
                name == null -> "EOBD_NO_REPLY"
                name == "1" || name == "FF" -> "EOBD_NOT_FOUND"
                detected(name) != null -> "EOBD_OTHER_PROTOCOL"
                else -> "EOBD_UNCONFIRMED"
            }
            val raw = step(dm1,WAIT_MS) ?: return "READ_NO_RESPONSE"
            val decoded = CdpJ1939Envelope.parseLogical(raw)
            results[CdpEmissionRead.DM1] = decoded
            if (active()) onDtc(CdpEmissionRead.DM1,decoded)
            return when(decoded) {
                is CdpJ1939Reply.Data -> if(CdpFieldDiagnostic.dm1Issue(decoded)!=null) "DM1_INCOMPLETE" else null
                CdpJ1939Reply.NoData -> null
                else -> "READ_INVALID_OR_ADAPTER_ERROR"
            }
        }
        val failure = try { read() } finally {
            // No cleanup write behind a partial/late frame. No vehicle requests on a negative search.
            if (opened && completeFrame && active()) {
                closed = step(CLOSE) == "1" && idle.matches(step(STATUS).orEmpty())
            }
        }
        return CdpJ1939ReferenceReport(steps,results,failure ?: if(!closed) "CLOSE_UNCONFIRMED" else null,closed)
    }

    fun explanation(ref:CdpJ1939ReferenceReport):String = when(ref.failure) {
        "EOBD_VERSION" -> "Не подтверждена версия eOBD 128. Поиск не начат."
        "EOBD_BUSY" -> "Адаптер не подтвердил готовность. Поиск не начат."
        "EOBD_PREPARE" -> "Autocom не подтвердил запуск поиска."
        "EOBD_NOT_FOUND" -> "Autocom завершил поиск без названия протокола. J1939 не найден."
        "EOBD_OTHER_PROTOCOL" -> {
            val reply = ref.steps.singleOrNull { it.command == SEARCH }?.logicalReply
            val name = reply?.takeIf { detected(it) in setOf(CdpHeavyDutyFamily.ISO15765,CdpHeavyDutyFamily.WWH_OBD) }
            "Autocom выбрал "+(name ?: "другой протокол")+". Запрос ошибок J1939 не отправлен."
        }
        "EOBD_NO_REPLY" -> "Нет ответа на поиск протокола."
        else -> "Автопоиск не подтвердил SAE J1939-21."
    }
}
