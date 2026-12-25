package ru.traksos.minidiagnostic

/** One route at a time. A source address is not an ECU identity. */
internal fun networkSourceRows(ref:CdpJ1939ReferenceReport,stored:Boolean,transportOk:Boolean):List<String> {
    val active=ref.results[CdpEmissionRead.DM1]
    val history=if(stored) ref.results[CdpEmissionRead.DM2] else null
    fun ecus(reply:CdpJ1939Reply?)=(reply as? CdpJ1939Reply.Data)?.ecus.orEmpty()
    val sources=(ecus(active)+ecus(history)).map { it.source }.toSortedSet()
    val complete=transportOk && ref.closeConfirmed && ref.failure==null
    fun attempted(read:CdpEmissionRead)=ref.steps.any { it.command==CdpJ1939Envelope.request(read) }
    fun status(read:CdpEmissionRead, reply:CdpJ1939Reply?):String = when(reply) {
        null -> if(attempted(read)) "ответ не получен" else "не запрашивалось"
        CdpJ1939Reply.NoData -> "нет данных"
        CdpJ1939Reply.Invalid -> "неверный ответ"
        CdpJ1939Reply.AdapterError -> "ошибка адаптера"
        is CdpJ1939Reply.Data -> "нет данных от этого адреса"
    }
    fun summary(read:CdpEmissionRead, data:CdpJ1939Reply?,sa:Int):String {
        val replies=ecus(data).filter { it.source==sa }
        if(replies.isEmpty())return status(read,data)
        if(replies.size!=1)return "несколько ответов · список не подтверждён"
        val reply=replies.single()
        val unresolved=reply.unresolvedRecords
        if(unresolved>0)return "распознано кодов ${reply.codes.size}, не разобрано $unresolved · частично"
        // DM1 zero contradicts an ON lamp. DM2 lamp state is current,
        // not evidence of a previously-active code. Same rule as journal.
        val sourceComplete=j1939CompleteSourceList(reply,read)
        if(!sourceComplete || !complete || (data as? CdpJ1939Reply.Data)?.noDataSegments!=0)
            return if(reply.codes.isEmpty()) "не подтверждено" else "кодов ${reply.codes.size} (частично)"
        return "кодов ${reply.codes.size}"
    }
    fun coverage(read:CdpEmissionRead,reply:CdpJ1939Reply?):String {
        if(reply !is CdpJ1939Reply.Data) return "${read.name} · ${status(read,reply)} · число ошибок неизвестно"
        val groups=reply.ecus.groupBy { it.source }
        val full=groups.values.count { it.size==1 && j1939CompleteSourceList(it.single(),read) }
        val absent=sources.count { it !in groups }
        val allObservedComplete=groups.isNotEmpty() && full==groups.size && absent==0 &&
            reply.noDataSegments==0 && complete
        return "${read.name} · полных списков источников $full/${sources.size}"+
            " · неполных/неоднозначных ${groups.size-full} · без ответа $absent"+
            " · сегментов без данных ${reply.noDataSegments}"+
            if(allObservedComplete) " · только ответившие адреса" else " · чтение не полностью подтверждено"
    }
    return buildList {
        if(sources.isEmpty()) add("Нет распознанных адресов J1939. Число ошибок неизвестно.")
        else add("Ответили адреса J1939 · ${sources.size}. Модель блока по адресу не установлена.")
        for(sa in sources) add("SA "+sa.toString(16).uppercase().padStart(2,'0')+
            " · DM1 "+summary(CdpEmissionRead.DM1,active,sa)+
            if(stored) " · DM2 "+summary(CdpEmissionRead.DM2,history,sa) else "")
        add(coverage(CdpEmissionRead.DM1,active))
        if(stored) add(coverage(CdpEmissionRead.DM2,history))
    }
}
