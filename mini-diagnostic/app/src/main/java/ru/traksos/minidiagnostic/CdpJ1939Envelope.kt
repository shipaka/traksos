package ru.traksos.minidiagnostic

// Static interoperability profile, not an approved vehicle route. The reply
// grammar is the ORIGINAL application's normalized logical response, not a
// Bluetooth framing specification. No Android or hardware I/O here.
internal enum class CdpEmissionRead(val pgn: Int) {
    DM12(0xFED4), DM42(0xFD5E), DM45(0xFD5B), DM48(0xFD58), DM1(0xFECA), DM2(0xFECB)
}
internal data class CdpJ1939DtcCandidate(val spn: Int, val fmi: Int, val occurrences: Int?)
internal data class CdpJ1939EcuReply(val source: Int, val bytes: List<Int>,
    val codes: List<CdpJ1939DtcCandidate>, val unresolvedRecords: Int)
internal sealed interface CdpJ1939Reply {
    data class Data(val ecus: List<CdpJ1939EcuReply>, val noDataSegments: Int): CdpJ1939Reply
    object NoData: CdpJ1939Reply
    object Invalid: CdpJ1939Reply
    object AdapterError: CdpJ1939Reply
}
// Firmware-derived candidates; vehicle/cable applicability must be established separately.
internal enum class CdpJ1939Route(val routeCode: String, val pins: String, val kbps: Int) : CdpJ1939Channel {
    CAN_6_14_250("6E","6/14",250),
    CAN_6_14_500("6E","6/14",500),
    CAN_3_11_250("3B","3/11",250),
    CAN_3_11_500("3B","3/11",500),
    // FW3201 static selector evidence; actual cable/ECU protocol must be confirmed.
    CAN_11_12_250("BC","11/12",250),
    CAN_11_12_500("BC","11/12",500);
    val label: String get() = "$pins · $kbps кбит/с"
    override val initCommand: String get() = "*65B_" + routeCode + "_" + kbps
}

internal object CdpJ1939Envelope {
    const val RESET_OR_CLOSE = "*607"
    const val INIT_250 = "*65B_6E_250"
    private val byte = Regex("[0-9A-Fa-f]{2}")
    private val hex = "0123456789ABCDEF"
    private fun hexByte(n: Int) = "${hex[n shr 4]}${hex[n and 15]}"
    // Fixed reads only. DM2 is opt-in in the vehicle pilot after a DM1 data reply.
    // No writes, arbitrary PGNs or alternative EOBD mode.
    fun request(read: CdpEmissionRead): String = "*608V" + listOf(
        read.pgn shr 16, (read.pgn shr 8) and 255, read.pgn and 255
    ).joinToString("_") { hexByte(it) }
    fun wire(command: String, route: CdpJ1939Channel = CdpJ1939Route.CAN_6_14_250,
        includeStored: Boolean = false, includeParameters: Boolean = false,
        extra:ExtraSnapshot?=null, groupOnly:Boolean=false): ByteArray? {
        if (route is CdpIsolatedDm1) {
            if (includeStored || includeParameters || extra != null || groupOnly) return null
            if (command != RESET_OR_CLOSE && command != route.initCommand && command != request(CdpEmissionRead.DM1)) return null
        }
        // In a dedicated group read, reject even normally valid base reads
        // and emissions probes at both the planner and the port boundary.
        if (groupOnly && (!includeParameters || extra==null || extra.shortProfile)) return null
        val selectedInformation=extra==ExtraSnapshot.IDENTITY || extra==ExtraSnapshot.CALIBRATION || extra==ExtraSnapshot.READINESS ||
            extra==ExtraSnapshot.OBD_FAULTS
        val restrictBase=groupOnly || extra?.pairedSeries==true || selectedInformation
        val allowed = command == RESET_OR_CLOSE || command == route.initCommand ||
            CdpEmissionRead.entries.any {
                (!restrictBase || it==CdpEmissionRead.DM1 || it==CdpEmissionRead.DM2) &&
                    (it!=CdpEmissionRead.DM2 || includeStored) && request(it)==command
            } || (includeParameters && (extra?.permits(command)==true ||
                (!restrictBase && CdpJ1939ParameterRead.entries.any { it.command==command })))
        return if (allowed) (command + "\r").toByteArray(Charsets.US_ASCII) else null
    }

    // Source-address + hex payload, grouped by '&'. Only strict unambiguous
    // subset of the observed static parser; no raw '*' prefix or CR stripping.
    fun parseLogical(reply: String): CdpJ1939Reply {
        if(reply.length !in 1..16384 || reply.any { it.code !in 32..126 }) return CdpJ1939Reply.Invalid
        val text = reply.trim()
        if(text == "FF" || text.startsWith("!")) return CdpJ1939Reply.AdapterError
        val pieces = text.split('&')
        if(pieces.size > 64) return CdpJ1939Reply.Invalid
        val ecus = mutableListOf<CdpJ1939EcuReply>()
        var missing = 0
        for(piece in pieces) {
            val part = piece.trim()
            if(part == "#") { missing++; continue }
            // Accept only an optional trailing hash, never strip embedded ones.
            val fields = part.removeSuffix("#").trimEnd().split(Regex(" +"))
            if(fields.size !in 3..1790 || fields.any { !byte.matches(it) }) return CdpJ1939Reply.Invalid
            val values = fields.map { it.toInt(16) }
            val source = values.first()
            if(source !in 0..253) return CdpJ1939Reply.Invalid
            val payload = values.drop(1)
            if(ecus.any { it.source == source }) return CdpJ1939Reply.Invalid
            // DTC groups: two lamp bytes then four-byte records. Accept single
            // CAN frame padding only if exactly two trailing FF bytes.
            val body = if(payload.size == 8 && payload.takeLast(2) == listOf(255,255))
                payload.dropLast(2) else payload
            if((body.size - 2) % 4 != 0) return CdpJ1939Reply.Invalid
            val codes = mutableListOf<CdpJ1939DtcCandidate>()
            var unresolved = 0
            for(d in body.drop(2).chunked(4)) {
                val record = J1939DtcRecordBits.decode(d)
                when(record.kind) {
                    J1939DtcRecordBits.Kind.ZERO, J1939DtcRecordBits.Kind.FILLER -> Unit
                    J1939DtcRecordBits.Kind.LEGACY, J1939DtcRecordBits.Kind.UNAVAILABLE -> unresolved++
                    J1939DtcRecordBits.Kind.MODERN -> {
                        val code = checkNotNull(record.code)
                        codes.add(CdpJ1939DtcCandidate(checkNotNull(code.spn),code.fmi,code.occurrence))
                    }
                }
            }
            ecus.add(CdpJ1939EcuReply(source,payload,codes,unresolved))
        }
        return if(ecus.isEmpty()) CdpJ1939Reply.NoData else CdpJ1939Reply.Data(ecus,missing)
    }
}

// Supply the complete normalized response. The private NAME reply is decoded
// in this session only, with no raw copy in the journal or reference report.
internal fun interface CdpJ1939ReferencePort {
    fun exchange(frame: ByteArray, timeoutMs: Long): String?
}
internal data class CdpJ1939ReferenceStep(val command: String, val logicalReply: String?)
internal data class J1939PairedSample(val cycle:Int,val pgn:Int,val reply:CdpJ1939ParameterReply.Data)
internal data class CdpJ1939ReferenceReport(val steps: List<CdpJ1939ReferenceStep>,
    val results: Map<CdpEmissionRead,CdpJ1939Reply>, val failure: String?, val closeConfirmed: Boolean,
    val parameters: Map<CdpJ1939ParameterRead,CdpJ1939ParameterReply> = emptyMap(),
    val series: List<CdpJ1939ParameterReply> = emptyList(),
    val rejectedSources: Set<Int> = emptySet(), val additional:List<String> = emptyList(),
    val fullSummary:List<String> = emptyList(), val pairedSamples:List<J1939PairedSample> = emptyList(),
    val identityBySource:Map<Int,List<String>> = emptyMap(),
    val otherIdentities:Map<Int,List<String>> = emptyMap())
internal object CdpJ1939ReferenceSession {
    // 3200/3201 firmware dispatcher and reply literals establish ACKs 1/2.
    // This is static evidence, not a physical validation of a truck or cable.
    fun run(port: CdpJ1939ReferencePort, active: () -> Boolean = { true },
        activeDm1Only: Boolean = false, route: CdpJ1939Channel = CdpJ1939Route.CAN_6_14_250,
        includeStored: Boolean = false, includeParameters: Boolean = false,
        seriesRead: CdpJ1939ParameterRead? = null, nextSample: () -> Boolean = { false },
        extra:ExtraSnapshot?=null, groupOnly:Boolean=false,
        roomForFullRead: () -> Boolean = { true },
        onDtc: (CdpEmissionRead, CdpJ1939Reply) -> Unit = { _, _ -> },
        onExtraParameter: (Int, List<MiniJ1939Observation>) -> Unit = { _, _ -> },
        onPairedSample:(J1939PairedSample)->Boolean={false},
        onParameter: (CdpJ1939ParameterRead, CdpJ1939ParameterReply) -> Unit = { _, _ -> }): CdpJ1939ReferenceReport {
        require(route !is CdpIsolatedDm1 || (activeDm1Only && !includeStored && !includeParameters &&
            seriesRead == null && extra == null && !groupOnly))
        require(!(includeStored || includeParameters) || activeDm1Only)
        require(seriesRead == null || includeParameters)
        require(extra==null || (includeParameters && seriesRead==null))
        require(!groupOnly || extra?.shortProfile==false)
        var full:FullJ1939Snapshot?=null
        val additional=mutableListOf<String>()
        val identityBySource=linkedMapOf<Int,MutableList<String>>()
        val otherIdentities=linkedMapOf<Int,MutableList<String>>()
        val series = mutableListOf<CdpJ1939ParameterReply>()
        val paired = mutableListOf<J1939PairedSample>()
        var rejectedSources: Set<Int> = emptySet()
        val steps = mutableListOf<CdpJ1939ReferenceStep>()
        val results = linkedMapOf<CdpEmissionRead,CdpJ1939Reply>()
        val parameters = linkedMapOf<CdpJ1939ParameterRead,CdpJ1939ParameterReply>()
        var failure: String? = null
        // Preserve the established timeouts for bench-only and optional operations.
        val pilotWait=if(activeDm1Only && route is CdpJ1939Route) CdpJ1939Connection.WAIT_MS else 10000L
        var initAttempted = false
        var closed = false
        fun step(command: String, timeout: Long): String? {
            val response = try { port.exchange(checkNotNull(CdpJ1939Envelope.wire(command,route,includeStored,includeParameters,extra,groupOnly)),timeout) }
                catch(_: Exception) { null }
            val bounded = response?.takeIf { it.length <= 16384 }
            // NAME is the final optional PGN. Also suppress an unexpected
            // late payload in place of its closing acknowledgement.
            val privateReply=command==CdpJ1939Identity.NAME_COMMAND ||
                (steps.lastOrNull()?.command==CdpJ1939Identity.NAME_COMMAND && bounded!="1")
            steps.add(CdpJ1939ReferenceStep(command,if(privateReply)null else bounded))
            return bounded
        }
        try {
            if(!active()) failure = "CANCELLED"
            else if(step(CdpJ1939Envelope.RESET_OR_CLOSE,2200) != "1") failure = "RESET_UNCONFIRMED"
            else if(!active()) failure = "CANCELLED"
            else {
                initAttempted = true
                if(step(route.initCommand,pilotWait) != "2") failure = "INIT_UNCONFIRMED"
                else for(read in if(activeDm1Only) {
                    if(includeStored) listOf(CdpEmissionRead.DM1,CdpEmissionRead.DM2) else listOf(CdpEmissionRead.DM1)
                } else listOf(CdpEmissionRead.DM12,CdpEmissionRead.DM42,CdpEmissionRead.DM45,CdpEmissionRead.DM48)) {
                    if(!active()) { failure = "CANCELLED"; break }
                    if(read==CdpEmissionRead.DM2 && results[CdpEmissionRead.DM1] !is CdpJ1939Reply.Data) break
                    val raw = step(CdpJ1939Envelope.request(read),if(read==CdpEmissionRead.DM1) pilotWait else 10000L)
                    if(raw == null) { failure = "READ_NO_RESPONSE"; break }
                    val decoded = CdpJ1939Envelope.parseLogical(raw)
                    results[read] = decoded
                    // A read already validated by the exchange survives later
                    // timeout/close failure. No callback on missing raw reply.
                    if(activeDm1Only && active()) try { onDtc(read,decoded) } catch (_: Exception) { }
                    // Preserve partial evidence above, but never use it to start DM2,
                    // parameter series or an extra snapshot on the vehicle.
                    if(read == CdpEmissionRead.DM1 && decoded is CdpJ1939Reply.Data &&
                        CdpFieldDiagnostic.dm1Issue(decoded) != null) {
                        failure = "DM1_INCOMPLETE"
                        break
                    }
                    if(decoded == CdpJ1939Reply.Invalid || decoded == CdpJ1939Reply.AdapterError) {
                        failure = "READ_INVALID_OR_ADAPTER_ERROR"; break
                    }
                }
                val dm1=results[CdpEmissionRead.DM1] as? CdpJ1939Reply.Data
                if(extra?.pairedSeries==true && failure==null && dm1==null)failure="PAIRED_DM1_REQUIRED"
                if(includeParameters && failure==null && dm1!=null) {
                    val sources=dm1.ecus.map{it.source}.toSet()
                    var baseline: Set<Int>? = null
                    val reads: List<CdpJ1939ParameterRead> = if(groupOnly || extra?.shortProfile==true) emptyList()
                        else if (seriesRead == null) CdpJ1939ParameterRead.entries.toList()
                        else List(5) { seriesRead }
                    for(read in reads) {
                        if(failure!=null) break
                        if (series.isNotEmpty() && (!active() || !nextSample())) {
                            failure = "SERIES_STOPPED"
                            break
                        }
                        if(!active()) { failure="CANCELLED"; break }
                        val raw=step(read.command,10000)
                        if(raw==null) { failure="PARAMETER_NO_RESPONSE"; break }
                        val decoded=CdpJ1939ParameterParser.parse(read,raw,sources)
                        if (seriesRead != null) {
                            val data = decoded as? CdpJ1939ParameterReply.Data
                            val matched = data?.readings?.map { it.source }?.toSet().orEmpty()
                            if (data != null && (data.unassociatedSources.isNotEmpty() ||
                                data.noDataSegments != 0 || matched.isEmpty() ||
                                (baseline != null && baseline != matched))) {
                                rejectedSources = matched + data.unassociatedSources
                                failure = "SERIES_SOURCE_UNCONFIRMED"
                                break
                            }
                            if (data != null) baseline = matched
                            series.add(decoded)
                        }
                        parameters[read]=decoded
                        // A display failure must not interrupt reset or change the wire sequence.
                        if (active()) try { onParameter(read, decoded) } catch (_: Exception) { }
                        if (seriesRead != null && decoded == CdpJ1939ParameterReply.NoData) {
                            failure = "SERIES_NO_DATA"
                            break
                        }
                        if(decoded==CdpJ1939ParameterReply.Invalid || decoded==CdpJ1939ParameterReply.AdapterError) {
                            failure="PARAMETER_INVALID_OR_ADAPTER_ERROR"; break
                        }
                    }
                    if(extra?.pairedSeries==true && failure==null){
                        // No automatic loop, retries, or route changes. Two existing
                        // read-only PGNs, with matching, stable source addresses across
                        // both groups and all cycles. Source is not verified ECU identity.
                        var pairBaseline:Set<Int>?=null
                        cycles@for(cycle in 1..5){
                            if(!active() || (cycle>1 && !nextSample())) {failure="PAIRED_STOPPED";break}
                            for(pgn in extra.keys){
                                if(!active()){failure="CANCELLED";break@cycles}
                                if(!roomForFullRead()){failure="PAIRED_JOURNAL_LIMIT";break@cycles}
                                val raw=step(extra.request(pgn),10000)
                                if(raw==null){failure="PAIRED_NO_RESPONSE";break@cycles}
                                val decoded=CdpJ1939ParameterParser.parsePaired(pgn,raw,sources)
                                if(decoded !is CdpJ1939ParameterReply.Data){
                                    failure=if(decoded==CdpJ1939ParameterReply.NoData)"PAIRED_NO_DATA" else "PAIRED_INVALID"
                                    break@cycles
                                }
                                val matched=decoded.readings.map{it.source}.toSet()
                                if(decoded.unassociatedSources.isNotEmpty() || decoded.noDataSegments!=0 ||
                                    matched.isEmpty() || (pairBaseline!=null && pairBaseline!=matched)){
                                    rejectedSources=matched+decoded.unassociatedSources
                                    failure="PAIRED_SOURCE_UNCONFIRMED";break@cycles
                                }
                                if(!active()){failure="CANCELLED";break@cycles}
                                val sample=J1939PairedSample(cycle,pgn,decoded)
                                // The owner persists each accepted reply immediately;
                                // a failed journal reservation or write stops the loop.
                                val saved=try{onPairedSample(sample)}catch(_:Exception){false}
                                if(!saved){
                                    failure="PAIRED_JOURNAL_LIMIT";break@cycles
                                }
                                pairBaseline=matched
                                paired.add(sample)
                            }
                        }
                    } else if(extra!=null && failure==null){
                        if(extra.sweep) full=FullJ1939Snapshot(sources,extra)
                        if(extra.requiresEngineSource && 0 !in sources){
                            additional.add("Нет SA 00 в DM1. Опрос двигателя пропущен.")
                        }else for(pgn in extra.keys){
                            if(!active()){failure="CANCELLED";break}
                            if(full!=null && !roomForFullRead()){
                                failure="FULL_JOURNAL_LIMIT"
                                additional.add("Опрос остановлен, чтобы оставить место для завершения сеанса и сводки.")
                                break
                            }
                            val label=if(full!=null || pgn==CdpJ1939Identity.NAME_PGN || pgn==MiniJ1939Freeze.DM4)
                                "PGN $pgn" else "PGN "+pgn.toString(16).uppercase()
                            full?.start(pgn)
                            val raw=step(extra.request(pgn),10000)
                            if(raw==null){additional.add("$label · ответ не получен, опрос остановлен");failure="EXTRA_NO_RESPONSE";break}
                            val group=full?.let { FullJ1939Snapshot.Group() }
                            val values=if(extra==ExtraSnapshot.IDENTITY) {
                                // Publish a PGN only after checking every segment, including
                                // duplicates. Keep earlier observations if a later PGN fails.
                                CdpJ1939Identity.group(pgn,raw,sources)?.also { identity ->
                                    for((source,description) in identity.bySource)
                                        identityBySource.getOrPut(source){mutableListOf()}.add(description)
                                    // Other responders are observations, never a new DTC or parameter baseline.
                                    for((source,description) in identity.outsideDm1)
                                        otherIdentities.getOrPut(source){mutableListOf()}.add(description)
                                }?.rows
                            } else extra.decode(pgn,raw,sources,group) { observations ->
                                // Presentation cannot influence the established request or close sequence.
                                if(active()) try { onExtraParameter(pgn,observations) } catch (_: Exception) { }
                            }
                            if(values==null && (pgn==CdpJ1939Identity.NAME_PGN || pgn==MiniJ1939Freeze.DM4)){
                                // An invalid final optional reply cannot invalidate earlier lists.
                                additional.add(if(pgn==MiniJ1939Freeze.DM4)"$label · стоп-кадры DM4 не подтверждены"
                                    else "$label · сетевые имена не подтверждены")
                                break
                            }
                            if(values==null){additional.add("$label · отказ или неверный формат, опрос остановлен");failure="EXTRA_INVALID";break}
                            if(group!=null) full?.accept(pgn,group)
                            additional.addAll(values)
                        }
                    }
                }
            }
        } finally {
            if(initAttempted) closed = step(CdpJ1939Envelope.RESET_OR_CLOSE,2200) == "1"
        }
        if(initAttempted && !closed && failure == null) failure = "CLOSE_UNCONFIRMED"
        return CdpJ1939ReferenceReport(steps.toList(),results.toMap(),failure,closed,parameters.toMap(),series.toList(),rejectedSources,additional.toList(),full?.summary().orEmpty(),paired.toList(),
            identityBySource.mapValues{it.value.toList()},otherIdentities.mapValues{it.value.toList()})
    }
}
