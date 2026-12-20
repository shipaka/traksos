package ru.traksos.minidiagnostic

/** One route at a time. A source address is not an ECU identity. */
internal fun networkSourceRows(ref:CdpJ1939ReferenceReport,stored:Boolean,transportOk:Boolean):List<String> {
    val active=ref.results[CdpEmissionRead.DM1] as? CdpJ1939Reply.Data
    val history=if(stored) ref.results[CdpEmissionRead.DM2] as? CdpJ1939Reply.Data else null
    val sources=(active?.ecus.orEmpty()+history?.ecus.orEmpty()).map { it.source }.toSortedSet()
    if(sources.isEmpty()) return listOf("Нет распознанных адресов J1939. Число ошибок неизвестно.")
    val complete=transportOk && ref.closeConfirmed && ref.failure==null
    fun summary(data:CdpJ1939Reply.Data?,sa:Int):String {
        val replies=data?.ecus?.filter { it.source==sa }.orEmpty()
        if(replies.isEmpty())return "нет данных"
        if(replies.size!=1)return "несколько ответов"
        val reply=replies.single()
        val unresolved=reply.unresolvedRecords
        if(unresolved>0)return "кодов ${reply.codes.size}, не разобрано $unresolved"
        if(!complete || data?.noDataSegments!=0)
            return if(reply.codes.isEmpty()) "не подтверждено" else "кодов ${reply.codes.size} (частично)"
        return "кодов ${reply.codes.size}"
    }
    return listOf("Ответили адреса J1939 · ${sources.size}. Модель блока по адресу не установлена.")+sources.map { sa ->
        "SA "+sa.toString(16).uppercase().padStart(2,'0')+" · DM1 "+summary(active,sa)+
            if(stored) " · DM2 "+summary(history,sa) else ""
    }
}