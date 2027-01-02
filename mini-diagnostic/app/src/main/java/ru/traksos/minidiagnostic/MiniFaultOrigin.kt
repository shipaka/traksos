package ru.traksos.minidiagnostic

/**
 * One observation from a decoded list. The reader supplies the method and
 * address, never the description lookup, last adapter setting or vehicle name.
 * Bind the original row and occurrence so a stale copy cannot adopt a new code.
 */
data class MiniFaultOrigin internal constructor(
    internal val owner:String, internal val index:Int, internal val record:String,
    internal val method:String, internal val channel:String, internal val comparisonKey:String?
)

internal fun MiniScanBlock.originAt(index:Int):MiniFaultOrigin? {
    if(!responded || refused || linkOnly || origins.size!=codes.size)return null
    val origin=origins.getOrNull(index) ?: return null
    return origin.takeIf{it.owner==id && it.index==index && it.record==codes[index]}
}

internal object MiniFaultOrigins {
    private val obdFormat=Regex("(11|29)-(250|500)")
    private val hex=Regex("[0-9A-F]{2}")
    private val obdCode=Regex("[PCBU][0-3][0-9A-F]{3}")
    private val oemNumber=Regex("Код [0-9A-F]{1,6}")
    private val spnFmi=Regex("SPN [0-9]{1,6} / FMI [0-9]{1,2}")

    private fun attach(row:MiniScanBlock,channel:String,method:(Int)->String,
                       key:(String)->String?):MiniScanBlock {
        if(row.codes.isEmpty() || row.refused || row.linkOnly)return row
        return row.copy(origins=row.codes.mapIndexed{i,raw->
            MiniFaultOrigin(row.id,i,raw,method(i),channel,key(raw.substringBefore('\n')))
        })
    }

    fun obd(row:MiniScanBlock,format:String,storedCount:Int,permanentCount:Int=0):MiniScanBlock {
        if(row.id!="OBD_ENGINE" || !obdFormat.matches(format) || permanentCount !in 0..row.codes.size || storedCount !in 0..(row.codes.size-permanentCount))return row
        val channel="CAN "+format.substringBefore('-')+" бит · "+format.substringAfter('-')+" кбит/с · 6/14"
        return attach(row,channel,{i->"OBD · ISO 15765-4 · режим "+if(i<storedCount)"03" else if(i>=row.codes.size-permanentCount)"0A" else "07"}){
            it.takeIf(obdCode::matches)?.let{code->"OBD/"+code}
        }
    }

    fun sae(row:MiniScanBlock,route:CdpJ1939Route,source:Int,activeCount:Int):MiniScanBlock {
        if(source !in 0..253 || row.id!=route.name+"/"+source || activeCount !in 0..row.codes.size)return row
        val sa=source.toString(16).padStart(2,'0').uppercase()
        return attach(row,"SA 0x"+sa+" · "+route.label,{i->
            if(i<activeCount)"SAE J1939 · DM1 · PGN 65226" else "SAE J1939 · DM2 · PGN 65227"
        }){line->line.substringAfter(" · ","").takeIf(spnFmi::matches)?.let{"J1939/"+it}}
    }

    fun actros(row:MiniScanBlock,p:AddressedFaultProfile):MiniScanBlock {
        if(!p.canReadList || row.id!=p.name)return row
        val setup=p.opening.split('_')
        if(setup.size<5 || setup[1]!="07" || !hex.matches(setup[3]) || setup[4]!="F2")return row
        return attach(row,"ЭБУ 0x"+setup[3]+" · тестер 0xF2 · контакт 7",{"Actros MP3 · K-line"}){
            it.takeIf(oemNumber::matches)?.let{code->"MP3/"+code}
        }
    }

    fun scania(row:MiniScanBlock,address:String,visReserve:Boolean=false):MiniScanBlock {
        if(row.id!="S6_"+address || !hex.matches(address) || !ScaniaS6.acceptsAddress(address))return row
        if(visReserve && address!="1E")return row
        val prefix=if(visReserve)"1CDA" else "18DA"
        return attach(row,prefix+address+"FA → "+prefix+"FA"+address+" · 250 кбит/с",{"Scania S6 · CAN 29 бит"}){
            it.takeIf(oemNumber::matches)?.let{code->"Scania/"+code}
        }
    }
    fun scaniaS(row:MiniScanBlock,p:CdpBtBenchProfile):MiniScanBlock {
        if(row.id!=p.name || p !in setOf(CdpBtBenchProfile.SCANIA_S_ENGINE_18,
            CdpBtBenchProfile.SCANIA_S_ENGINE_1C,CdpBtBenchProfile.SCANIA_S_COORDINATOR))return row
        val opening=p.opening.split('_')
        if(opening.size<5 || opening[2]!="500")return row
        return attach(row,opening[3]+" → "+opening[4]+" · 500 кбит/с",{"Scania S · CAN 29 бит"}){
            it.takeIf(oemNumber::matches)?.let{code->"Scania/"+code}
        }
    }

    // One-byte TEBS values are observations, without a verified DTC key.
    fun knorr(row:MiniScanBlock):MiniScanBlock {
        if(row.id!="KNORR_TEBS")return row
        return attach(row,"4F0 → 4F1 · 125 кбит/с",{"TEBS · CAN 11 бит · профиль 66C"}){null}
    }

    /** Other observations are listed separately, never counted or decoded as
     * the same fault. No cross-vehicle, stale, bare-number or text matches. */
    fun peers(rows:List<MiniScanBlock>,oldIds:Set<String>):Map<String,List<MiniFaultOrigin>> {
        val byKey=mutableMapOf<String,MutableList<MiniFaultOrigin>>()
        for(row in rows){
            if(row.id in oldIds)continue
            for(i in row.origins.indices){
                val observed=row.originAt(i) ?: continue
                val key=observed.comparisonKey ?: continue
                byKey.getOrPut(key){mutableListOf()}.add(observed)
            }
        }
        return byKey.filterValues{it.size>1}
    }

    fun otherMethods(entry:MiniDriverFault,item:MiniBlockItem):List<String>{
        val current=entry.origin ?: return emptyList()
        val key=current.comparisonKey ?: return emptyList()
        if(item.earlier || item.block?.originAt(entry.index)!=current)return emptyList()
        return item.peers[key].orEmpty().filter{
            it.method!=current.method || it.channel!=current.channel
        }.map{it.method+" · "+it.channel}.distinct()
    }
}
