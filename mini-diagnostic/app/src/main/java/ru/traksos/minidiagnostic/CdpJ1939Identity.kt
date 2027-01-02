package ru.traksos.minidiagnostic

/**
 * Experimental contextual CDP response to standard read-only PGNs.
 * A response is not authenticated ECU identity, nor a route authorization.
 * Serial and unit fields are deliberately omitted from derived report rows.
 */
internal object CdpJ1939Identity {
    private val byte = Regex("[0-9A-Fa-f]{2}")
    private const val MAX_PAYLOAD=1785
    const val NAME_PGN=60928
    const val NAME_COMMAND="*608V00_EE_00"

    // Both views derive from the same complete, validated PGN. No parsing
    // of translated display rows, no retention of raw identification bytes.
    data class Group(val rows:List<String>, val bySource:Map<Int,String>,
        val outsideDm1:Map<Int,String>)

    // ISOBUS Data Dictionary, IG 1, SA 168..207. These preferred addresses
    // may be reassigned. Never feed an address hint into DTC classification.
    private fun trailerHint(sa:Int,name:TruckJ1939Name):String {
        if(sa !in 168..207 || name.industryGroup!=1 ||
            (name.vehicleSystem!=0 && name.vehicleSystem!=2))return ""
        val number=1+(207-sa)/8
        val role=when(sa%8){
            0 -> "шлюз".takeIf{name.function==25}
            1 -> "свет и электрооборудование".takeIf{name.function==41 || name.function==67}
            2 -> "тормоза ABS/EBS".takeIf{name.function in 9..11}
            3 -> "холодильная установка".takeIf{name.function==255}
            4 -> "контроль груза".takeIf{name.function==255}
            5 -> "шасси и подвеска".takeIf{name.function in 17..18 || name.function==35 || name.function==52}
            else -> "другое оборудование".takeIf{name.vehicleSystem==2}
        } ?: return ""
        return " · По адресу ориентировочно · прицеп №$number · $role"
    }

    private fun describe(sa:Int,pgn:Int,payload:List<Int>):String? {
        // CDP may pad the bytes after the last delimiter with FF.
        val body=payload.dropLastWhile{it==255}.map{it.toByte()}.toByteArray()
        val f=MiniNetworkIdentity.j1939(sa,pgn,body)?.fields ?: return null
        fun value(s:String)=s.ifBlank{"не указано"}
        return when(pgn) {
            64965 -> {
                // The shared decoder already removed the serial number.
                if(f[0].isBlank() && f[2].isBlank() && f[3].isBlank())return null
                "Артикул "+value(f[0])+" · Тип "+value(f[2])+" · Производитель "+value(f[3])+
                    " · Серийный номер и место установки скрыты" +
                    MiniEngineIdentity.hint(sa,pgn,f)
            }
            65259 -> {
                "Марка компонента "+value(f[0])+" · Модель "+value(f[1])+" · Остальные идентификаторы скрыты" +
                    MiniEngineIdentity.hint(sa,pgn,f)+
                    MiniJ1939NameIndex.component(sa,f).let { if(it.isEmpty()) "" else " · $it" }
            }
            65242 -> {
                // The order/meaning of software fields is vendor-defined.
                // No owner/serial/free text in the derived report; raw RX
                // remains available in the user's private local journal.
                "Полей ПО "+f.size+" · непустых "+f.count{it.isNotBlank()}+
                    " · значения в исходном RX журнала"
            }
            else -> null
        }
    }

    fun decode(pgn:Int,raw:String,sources:Set<Int>):List<String>? =
        group(pgn,raw,sources)?.rows

    fun group(pgn:Int,raw:String,sources:Set<Int>):Group? {
        if(pgn !in ExtraSnapshot.IDENTITY.keys || sources.isEmpty() || sources.any{it !in 0..253} ||
            raw.length !in 1..16384 || raw.any{it.code !in 32..126})return null
        val parts=raw.split('&',limit=65)
        if(parts.size>64)return null
        val seen=mutableSetOf<Int>()
        // Compare complete NAMEs only within this reply. Never include the
        // unique identity number in a result, including on address conflict.
        val names=mutableSetOf<List<Int>>()
        var unclaimed=0
        val rows=mutableListOf<String>()
        val bySource=linkedMapOf<Int,String>()
        val other=linkedMapOf<Int,String>()
        var missing=0
        for(segment in parts){
            val part=segment.trim()
            if(part=="#"){missing++;continue}
            val tokens=part.removeSuffix("#").trimEnd().split(Regex(" +"),limit=MAX_PAYLOAD+2)
            if(tokens.size !in 3..MAX_PAYLOAD+1 || tokens.any{!byte.matches(it)})return null
            val values=tokens.map{it.toInt(16)}
            val sa=values.first()
            val payload=values.drop(1)
            val info=if(pgn==NAME_PGN){
                // J1939-81 Address Claimed is binary. FF in octet 8 is data,
                // not text padding. FE means Cannot Claim Address, never an ECU row.
                if(payload.size!=8 || !names.add(payload))return null
                val name=TruckJ1939Inventory.decodeName(ByteArray(8){payload[it].toByte()}) ?: return null
                if(sa==254){unclaimed++;continue}
                val hint=MiniJ1939NameIndex.summary(name)
                "NAME · код изготовителя ${name.manufacturerCode} · функция ${name.function}"+
                    (if(hint.isEmpty())"" else " · $hint")+trailerHint(sa,name)
            }else describe(sa,pgn,payload) ?: return null
            if(sa !in 0..253 || !seen.add(sa))return null
            if(sa !in sources){other[sa]=info;continue}
            bySource[sa]=info
            rows.add("PGN $pgn · SA "+sa.toString(16).uppercase().padStart(2,'0')+" · "+info)
        }
        if(other.isNotEmpty())rows.add("PGN $pgn · источники вне DM1: "+other.keys.joinToString{it.toString(16).uppercase().padStart(2,'0')})
        if(missing>0)rows.add("PGN $pgn · без ответа × $missing")
        if(unclaimed>0)rows.add("PGN $pgn · не удалось занять адрес × $unclaimed")
        if(rows.isEmpty())rows.add("PGN $pgn · нет данных")
        return Group(rows.toList(),bySource.toMap(),other.toMap())
    }
}

// Keep the DM1/DM2 result and its completeness independent of optional identity.
// Only this route's observed addresses may receive labels from this session.
internal fun identifiedNetworkRows(route:CdpJ1939Route,ref:CdpJ1939ReferenceReport?,
    includeStored:Boolean,transportOk:Boolean):List<MiniScanBlock> {
    val rows=miniScanRows(route,ref?.results?.get(CdpEmissionRead.DM1),
        ref?.results?.get(CdpEmissionRead.DM2),includeStored,
        ref?.closeConfirmed==true && ref.failure==null && transportOk)
    if(ref==null || (ref.identityBySource.isEmpty() && ref.otherIdentities.isEmpty()))return rows
    val init=ref.steps.getOrNull(1)
    if(init?.command!=route.initCommand || init.logicalReply!="2")return rows
    val observed=rows.map{it.id}.toSet()
    val labels=(ref.otherIdentities+ref.identityBySource).mapKeys{(sa,_)->"${route.name}/$sa"}
    val withLists=rows.map { row ->
        val parts=labels[row.id]
        if(parts.isNullOrEmpty())row else row.copy(ecuIdentity=parts.joinToString("\n"))
    }
    // A validated identity response alone is evidence of contact only.
    // No implicit zero DTCs, parameter origin, fallback route or targeted TX.
    val contact=ref.otherIdentities.toSortedMap().mapNotNull{(sa,parts)->
        val id="${route.name}/$sa"
        if(sa !in 0..253 || id in observed || parts.isEmpty())return@mapNotNull null
        MiniScanBlock(id,miniSourceTitle(sa),emptyList(),complete=false,linkOnly=true,
            responded=true,networkSystem=miniScanSystem(sa),ecuIdentity=parts.joinToString("\n"),
            readNote="Получены только сведения о блоке. Списков ошибок от этого адреса нет.")
    }
    return withLists+contact
}
