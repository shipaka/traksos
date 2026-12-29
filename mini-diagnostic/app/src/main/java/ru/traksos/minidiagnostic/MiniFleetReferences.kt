package ru.traksos.minidiagnostic

import androidx.compose.material3.*
import androidx.compose.runtime.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Exact, reversible secondary lookups. A family match never changes an ECU result. */
internal class MiniFleetIndex(rows:List<TruckReferenceExportRow>){
    private val byCode=rows.groupBy{it.code.trim().uppercase()}
    private val bySpn=mutableMapOf<Int,MutableList<TruckReferenceExportRow>>()
    private val byPair=mutableMapOf<Int,MutableList<TruckReferenceExportRow>>()
    private val byToken=mutableMapOf<String,MutableList<TruckReferenceExportRow>>()
    init {
        val pattern=Regex("""(?:(?:FC )?([A-Z0-9]+) )?SPN ([0-9]{1,6})(?: FMI |/)([0-9]{1,2})(?: SID [0-9]+)?""")
        for(row in rows){
            if(row.format=="spn_component_only" && row.code.startsWith("SPN ")){
                val n=row.code.removePrefix("SPN ").toIntOrNull() ?: continue
                if(n in 0..524286)bySpn.getOrPut(n){mutableListOf()}.add(row)
                continue
            }
            if(row.format !in formats)continue
            val match=pattern.matchEntire(row.code) ?: continue
            val (token,s,f)=match.destructured
            val spn=s.toInt()
            val fmi=f.toInt()
            if(spn !in 0..524286 || fmi !in 0..31)continue
            bySpn.getOrPut(spn){mutableListOf()}.add(row)
            byPair.getOrPut(spn*32+fmi){mutableListOf()}.add(row)
            if(token.isNotEmpty()){
                val key=if(row.code.startsWith("FC "))"FC "+token else token
                byToken.getOrPut(key){mutableListOf()}.add(row)
            }
        }
    }
    fun lookup(q:MiniDtcQuery):List<TruckReferenceExportRow>{
        if(!q.codeInputValid())return emptyList()
        val key=q.value.trim().uppercase()
        if(!q.bySpn)return byCode[key].orEmpty()+byToken[key].orEmpty()+MiniIsuzuFgCodes.flash(key)
        if(!q.fmiInputValid())return emptyList()
        val spn=key.toInt()
        if(spn==524287)return emptyList()
        if(q.fmi.isBlank())return bySpn[spn].orEmpty()
        return byPair[spn*32+q.fmi.trim().toInt()].orEmpty()
    }
    companion object{
        private val formats=setOf("manufacturer_display_pair","spn_fmi","manufacturer_spn_fmi","manufacturer_fc_spn_fmi","extended_dtc_spn_fmi","manufacturer_dtc_spn_fmi")
        val bundled by lazy{ MiniFleetIndex(TechBaseReferenceSnapshot.rows()+MiniWsReference.rows+MiniMackReference.rows+MiniNoxReference.rows+MiniCommonObd.rows+MiniCommonObd.mercedes+MiniIsuzuFgCodes.rows+
            MiniIsuzu4HK1.labels.map{(code,label)->TruckReferenceExportRow("bulletin:ISUZU_4HK1_2020","literal",code,label,
                "https://www.isuzumex.com.mx/socioComercial/Manuales%2C%20Euro%20V/VL08%20D-Gr_4HK1_GExp_MEX/01_ENGINE_4HK1/1A%284HK1%29-Troubleshooting.pdf#page=52","Isuzu 4HK1 MY2020 · 1A-52 · сверьте исполнение ЭБУ.")}) }
        fun network(code:String):MiniDtcQuery?{
            val m=Regex("""SPN ([0-9]{1,6}) / FMI ([0-9]{1,2})""").matchEntire(code) ?: return null
            return MiniDtcQuery(value=m.groupValues[1],fmi=m.groupValues[2]).takeIf{it.valid()}
        }
    }
}

@Composable
internal fun MiniFleetMatches(q:MiniDtcQuery, showEmpty:Boolean=false){
    if(!q.codeInputValid() || q.bySpn && !q.fmiInputValid())return
    key(q.bySpn,q.value,q.fmi){
        val matches by produceState<List<TruckReferenceExportRow>?>(null){
            value=withContext(Dispatchers.Default){MiniFleetIndex.bundled.lookup(q)+MiniScopedDtc.search(if(q.bySpn)"SPN "+q.value.trim()+(if(q.fmi.isBlank())"" else " / FMI "+q.fmi.trim()) else q.value)}
        }
        val rows=matches
        if(rows==null)Text("Проверяем справочники телефона…")
        else if(rows.isEmpty()){
            if(showEmpty)Text("Нет точного совпадения. Проверьте обозначение блока и код.")
        }else{
            var shown by remember{mutableIntStateOf(3)}
            Text("Справочные совпадения · "+rows.size,style=MaterialTheme.typography.titleMedium)
            if(q.bySpn && q.fmi.isBlank())Text("Показаны все варианты SPN. Введите FMI для точного совпадения.")
            Text("Все марки. Сверьте блок, исполнение и источник. Совпадение номера не подтверждает применимость.",style=MaterialTheme.typography.bodySmall)
            for(row in rows.take(shown)){
                HorizontalDivider()
                Text(row.family.substringAfter(':').replace('_',' ')+" · "+row.code,style=MaterialTheme.typography.labelLarge)
                Text(row.description)
                Text(row.scope+"\n"+row.source,style=MaterialTheme.typography.bodySmall)
            }
            if(shown<rows.size)TextButton(onClick={shown+=5}){Text("Ещё совпадения · "+(rows.size-shown))}
        }
    }
}
