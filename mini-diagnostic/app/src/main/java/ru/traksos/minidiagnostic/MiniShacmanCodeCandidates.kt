package ru.traksos.minidiagnostic

import java.util.Locale

// Explicit secondary lookup only. Never resolves a captured code to a diagnosis.
// Manufacturer DTC tokens and numeric SPN/FMI pairs are independent search keys.
// Original export rows retain all qualifiers, source, namespace and format.
internal class MiniShacmanCodeCandidates(rows:List<TruckReferenceExportRow>){
    private data class Parts(val manufacturer:String,val pair:Pair<Int,Int>)
    private val byPair:Map<Pair<Int,Int>,List<TruckReferenceExportRow>>
    private val byManufacturer:Map<String,List<TruckReferenceExportRow>>
    init{
        val parsed=rows.filter{ShacmanRepairAudit.includes(it.family)}.mapNotNull{row->
            parse(row)?.let{it to row}
        }
        byPair=parsed.groupBy({it.first.pair},{it.second})
        byManufacturer=parsed.groupBy({it.first.manufacturer},{it.second})
    }
    fun pair(input:String):List<TruckReferenceExportRow>{
        if(!valid(input))return emptyList()
        val m=pairInput.matchEntire(input.trim().uppercase(Locale.ROOT))?:return emptyList()
        val key=validPair(m.groupValues[1],m.groupValues[2])?:return emptyList()
        return byPair[key].orEmpty()
    }
    fun manufacturer(input:String):List<TruckReferenceExportRow>{
        if(!valid(input))return emptyList()
        val key=input.trim().uppercase(Locale.ROOT)
        if(!manufacturerToken.matches(key)&&!numericToken.matches(key))return emptyList()
        return byManufacturer[key].orEmpty()
    }
    companion object{
        val bundled by lazy{MiniShacmanCodeCandidates(TechBaseReferenceSnapshot.rows())}
        // Permit six-digit hexadecimal steering identifiers and OEM P/B/C/U
        // tokens of varying lengths. Never strip zeros or accept substring matches.
        private val manufacturerToken=Regex("(?:[PBCU][0-9A-F]{4,8}|[0-9A-F]{6})")
        private val numericToken=Regex("[0-9]{1,6}")
        private val numericWise11=Regex("([0-9]{1,6}) SPN ([0-9]{1,6}) FMI ([0-9]{1,2})")
        private val full=Regex("(?:[0-9]{1,6} )?([PBCU][0-9A-F]{4,8}|[0-9A-F]{6}) SPN ([0-9]{1,6}) FMI ([0-9]{1,2})")
        private val pairInput=Regex("SPN +([0-9]{1,6}) *(?:/ *)?FMI +([0-9]{1,2})")
        private fun valid(s:String)=s.length in 1..64&&!s.any{it.isISOControl()}
        private fun validPair(spn:String,fmi:String):Pair<Int,Int>?{
            val a=spn.toIntOrNull()?:return null
            val b=fmi.toIntOrNull()?:return null
            if(a !in 0..524287||b !in 0..31)return null
            return a to b
        }
        private fun parse(row:TruckReferenceExportRow):Parts?{
            val m=full.matchEntire(row.code)
                ?: (if(row.family=="bulletin:WEICHAI_WISE11_NBR_REFERENCE") numericWise11.matchEntire(row.code) else null)
                ?:return null
            return Parts(m.groupValues[1],validPair(m.groupValues[2],m.groupValues[3])?:return null)
        }
    }
}
