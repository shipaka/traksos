package ru.traksos.minidiagnostic

import androidx.compose.material3.*
import androidx.compose.runtime.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Matches are secondary evidence only. Never change status, ECU identity or stored bytes. */
internal object MiniCardLookup {
    private val obd=Regex("[PCBU][0-3][0-9A-F]{3}")
    private val extended=Regex("([PCBU][0-3][0-9A-F]{3})[-:]([0-9A-F]{2})")
    private val uds=Regex("[0-9A-F]{6}")
    private val legacy=Regex("(SID|PID) ([0-9]{1,3}) / FMI ([0-9]{1,2})")
    private val numeric=Regex("[0-9A-F]{1,5}")
    // For transport result summaries: caller supplies an explicit profile, not a guessed ECU.
    fun obdSummary(code:String,make:String="",engine:String=""):String? {
        if(!obd.matches(code))return null
        val generic=MiniCommonObd.rows.firstOrNull{it.code==code}?.description
        if(make=="Isuzu" && engine in setOf("4HK1","6HK1")){
            return MiniIsuzuFgCodes.fromBlock(engine,code)?.substringBefore('\n') ?: generic
        }
        if(make=="Mercedes-Benz" || make=="MAN"){
            val group=if(make=="MAN")"MAN" else "MERCEDES"
            val specific=(MiniNoxReference.rows+MiniCommonObd.mercedes).singleOrNull{
                it.code==code && it.family.startsWith("bulletin:"+group+"_")
            }
            if(specific!=null)return specific.description+" · "+specific.scope
        }
        return generic
    }
    fun make(vehicle:String)=vehicle.substringBefore(" · ").trim().uppercase()
    fun sameMake(family:String,vehicle:String):Boolean {
        val key=when(val name=make(vehicle)){
            "MERCEDES-BENZ","MERCEDES"->"MB"
            "RENAULT TRUCKS"->"RENAULT"
            "MITSUBISHI FUSO"->"FUSO"
            "КАМАЗ"->"KAMAZ"
            else->name
        }
        val brand=family.substringAfter(':').removePrefix("COMMERCIAL_").substringBefore('_')
        return key.isNotBlank() && (brand==key || key=="MB" && brand=="MERCEDES")
    }

    fun find(index:MiniFleetIndex,code:String,vehicle:String="",block:String=""):List<TruckReferenceExportRow>{
        if(code.length>60 || block=="ECU_A1")return emptyList()
        val key=code.removePrefix("Код ").trim().uppercase()
        val dm=MiniFleetIndex.network(key)
        val old=legacy.matchEntire(key)
        fun exact(s:String)=index.lookup(MiniDtcQuery(false,s))
        val found=when{
            dm!=null -> index.lookup(dm).ifEmpty{
                index.lookup(dm.copy(fmi="")).filter{it.format=="spn_component_only"}
            }
            Regex("MID [0-9]{1,3} (PID|SID) [0-9]{1,3} FMI [0-9]{1,2}").matches(key) -> exact(key).filter{it.format=="observed_report_mid_code"}.ifEmpty{
                find(index,key.substringAfter("MID ").substringAfter(" ").replace(" FMI "," / FMI "),vehicle,block)
            }
            old!=null -> {
                val (kind,id,fmi)=old.destructured
                if(id.toInt()>255 || fmi.toInt()>15)return emptyList()
                (exact("$kind $id/$fmi")+exact("$kind $id FMI $fmi")).filter{
                    kind=="SID" && it.format in setOf("sid_fmi","manufacturer_sid_fmi")
                }
            }
            obd.matches(key) -> exact(key)
            extended.matches(key) -> {
                val base=key.take(5)
                exact(base).filter{it.family=="standard:OBD"}.map{
                    it.copy(code=key,description=it.description+" · только основная часть "+base+
                        ", уточнение "+key.takeLast(2)+" требует сверки с ЭБУ")
                }
            }
            uds.matches(key) -> exact(key).filter{it.format=="manufacturer_display_hex"}
            block.isNotEmpty() && numeric.matches(key) -> exact(key).filter{sameMake(it.family,vehicle)}
            else -> emptyList()
        }
        return found.distinct().sortedBy{when{
            sameMake(it.family,vehicle)->0
            it.family=="standard:OBD"->1
            else->2
        }} + MiniScopedDtc.search(key,vehicle)
    }
    fun brief(rows:List<TruckReferenceExportRow>,fallback:String,vehicle:String):String{
        val first=rows.firstOrNull{!it.family.startsWith("guide:")} ?: return fallback
        if(first.family=="standard:OBD")return "OBD · "+first.description
        val local=rows.filter{!it.family.startsWith("guide:") && sameMake(it.family,vehicle)}
        if(local.isEmpty() || local.any{it.description!=first.description}){
            if(fallback.startsWith("Для этого блока пока нет") || fallback=="Код неисправности")
                return "Справочных вариантов: "+rows.size+" · откройте для сверки блока"
            return fallback
        }
        return "Справочно · "+first.description
    }
}

@Composable
internal fun miniCardRows(code:String,vehicle:String="",block:String="",enabled:Boolean=true):List<TruckReferenceExportRow>{
    if(!enabled)return emptyList()
    return key(code,vehicle,block){
        val rows by produceState<List<TruckReferenceExportRow>>(emptyList()){
            value=withContext(Dispatchers.Default){MiniCardLookup.find(MiniFleetIndex.bundled,code,vehicle,block)}
        }
        rows
    }
}

@Composable
internal fun miniDriverRows(entry:MiniDriverFault,vehicle:String,demo:Boolean):List<TruckReferenceExportRow> =
    miniCardRows(entry.code,vehicle,entry.blockId,!demo && !entry.ambiguous && !entry.referenceOnly)

@Composable
internal fun MiniCardMatches(rows:List<TruckReferenceExportRow>){
    if(rows.isEmpty())return
    var limit by remember(rows){mutableIntStateOf(3)}
    Text("Справочник телефона · "+rows.size,style=MaterialTheme.typography.titleMedium)
    Text("Сверьте марку, блок и версию. Варианты из других систем приведены для сравнения.",style=MaterialTheme.typography.bodySmall)
    for(row in rows.sortedByDescending{it.family.startsWith("guide:")}.take(limit)){
        HorizontalDivider()
        Text(row.family.substringAfter(':').replace('_',' ')+" · "+row.code,style=MaterialTheme.typography.labelLarge)
        Text(row.description)
        Text(row.scope+"\n"+row.source,style=MaterialTheme.typography.bodySmall)
    }
    if(limit<rows.size)TextButton(onClick={limit+=5}){Text("Ещё варианты · "+(rows.size-limit))}
}
