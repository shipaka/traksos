package ru.traksos.minidiagnostic

/** Compare transport metadata only. Never synthesize a CDP opening from a system ID. */
internal object CdpRouteMatch {
    data class Key(val family:String,val speed:Int,val sim:String,val request:String,val response:String)
    fun key(p:CdpBtBenchProfile):Key? {
        val fields=p.opening.split('_')
        val family=when(fields.first()){
            "*66A" -> "6A"
            "*668" -> "68"
            "*66B" -> "6B"
            "*667" -> "67"
            else -> return null
        }
        if(fields.size<6)return null
        return Key(family,fields[2].toIntOrNull() ?: return null,fields[1],fields[3],
            if(family=="67")fields[5] else fields[4])
    }
    fun candidates(p:CdpBtBenchProfile):Set<String>{
        val k=key(p) ?: return emptySet()
        return MiniAutocomMatrix.rows.filter{
            it.state=="full" && it.family==k.family && it.speed==k.speed && it.sim==k.sim &&
                it.id==k.response && it.make!=p.make
        }.map{it.make}.toSet()
    }
    fun scaniaList(p:CdpBtBenchProfile)=when(p){
        CdpBtBenchProfile.SCANIA_S_ENGINE_18,CdpBtBenchProfile.SCANIA_S_ENGINE_1C,
        CdpBtBenchProfile.SCANIA_S_COORDINATOR -> true
        else -> false
    }
}
