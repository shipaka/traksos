package ru.traksos.minidiagnostic

/** Interpret validated replies only. A matching DTC is not an engine identifier.
 * No table, string or address in this projection can select a transport. */
internal object MiniFieldReadout {
    private val fault=Regex("""([PU][0-3][0-9A-F]{3})\n(?:Сохранённая|Ожидает подтверждения)""")
    private val six by lazy { MiniIsuzuFgCodes.rows.associate { it.code to it.description } }

    private fun observed(rows:List<MiniScanBlock>):List<String>{
        val row=rows.singleOrNull{it.id=="OBD_ENGINE"} ?: return emptyList()
        if(!row.responded || row.networkSystem!=null || row.oemReference!=null || row.linkOnly || row.refused)
            return emptyList()
        return row.codes.mapNotNull{fault.matchEntire(it)?.groupValues?.get(1)}.distinct()
    }

    /** These common definitions identify the subject of a complaint. They
     * cannot stand in for responses from the named units or choose a route. */
    private val lossCodes=setOf("U0101","U0103","U0121","U0129","U0132","U0140","U0155","U0167")

    // The MY20 4HK1 numbers the two exhaust temperature sensors differently
    // from generic OBD. MY08–09 6HK1 uses U0110 for REA and P2456 for learning.
    private val exhaust=setOf("P0545","P0546","P2032","P2033")
    private fun conflicting(plan:MiniDriverPlan,code:String,exact:Boolean):String? {
        val specific=when{
            code in exhaust && (exact || plan.fieldKind==MiniFieldKind.ELF || plan.fieldKind==MiniFieldKind.FORWARD) ->
                MiniIsuzu4HK1.labels[code]?.let{"4HK1 · 2020 · "+it}
            plan.fieldKind==MiniFieldKind.FORWARD && code in setOf("U0110","P2456") ->
                six[code]?.let{"6HK1 · 2008–2009 · "+it}
            else -> null
        } ?: return null
        val common=MiniCardLookup.obdSummary(code) ?: return null
        val note=if(code in exhaust)"Нумерация датчиков различается. Сверьте схему своего двигателя."
            else "Уточните двигатель и год. Значения различаются."
        return note+"\n"+specific+"\nОбщее OBD · "+common
    }

    private fun fieldObd(plan:MiniDriverPlan):Boolean {
        if(MiniDriverStep.Engine(MiniObdVehicle.FIELD_AUTO) !in plan.primary)return false
        if(plan.fieldKind==null && plan.truck?.let{MiniIsuzuField.fieldProfile(it)}==null)return false
        return plan.current()
    }

    fun communication(plan:MiniDriverPlan,rows:List<MiniScanBlock>):String? {
        if(!fieldObd(plan))return null
        val names=observed(rows).filter{it in lossCodes}.mapNotNull{code->
            MiniCardLookup.obdSummary(code)?.let{code+" · "+it.substringAfter(" · ")}
        }
        if(names.isEmpty())return null
        return "В ответе OBD есть коды потери связи\n"+names.joinToString("\n")+
            "\nСами перечисленные блоки отдельно не опрошены. Статус каждого кода указан в карточке."
    }

    /** For a verified 4HK1 selection keep the original status and any common
     * definition, with the MY2020 manual clearly marked as a reference. */
    fun apply(plan:MiniDriverPlan,step:MiniDriverStep,result:MiniBenchResult):MiniBenchResult {
        if(step!=MiniDriverStep.Engine(MiniObdVehicle.FIELD_AUTO) || !fieldObd(plan))return result
        val exact=plan.truck?.let{MiniIsuzuField.fieldProfile(it)}!=null
        val row=result.blocks.singleOrNull{it.id=="OBD_ENGINE"} ?: return result
        val refs=observed(result.blocks).mapNotNull{code->
            val alternate=conflicting(plan,code,exact)
            if(alternate!=null)return@mapNotNull code to alternate
            if(!exact)return@mapNotNull null
            MiniIsuzu4HK1.labels[code]?.let{
                val base=row.obdDescriptions[code]?.takeUnless{d->d==it}?.let{d->d+"\n"}.orEmpty()
                code to (base+"Справочно · 4HK1, 2020 · "+it)
            }
        }.toMap()
        if(refs.isEmpty())return result
        val replacement=row.copy(obdDescriptions=row.obdDescriptions+refs)
        // The text is presentation only. Never infer a code from a message.
        val lines=result.message.lines().joinToString("\n"){line->
            val code=line.substringBefore(" — ")
            val value=refs[code]
            if(value!=null && line.startsWith(code+" — "))code+" — "+value else line
        }
        return result.copy(message=lines,blocks=result.blocks.map{if(it===row)replacement else it})
    }

    /** Generic ELF and Forward still have a common engine read. Show only
     * references matching a received code, without assigning an engine. */
    fun comparisons(plan:MiniDriverPlan,rows:List<MiniScanBlock>):List<String>{
        val family=plan.fieldKind ?: return emptyList()
        if(family !in setOf(MiniFieldKind.ELF,MiniFieldKind.FORWARD) ||
            plan!=MiniDriverPlan.field(family))return emptyList()
        return observed(rows).mapNotNull{code->
            val choices=buildList {
                MiniIsuzu4HK1.labels[code]?.let{add("4HK1 · 2020 · "+it)}
                if(family==MiniFieldKind.FORWARD)six[code]?.let{add("6HK1 · 2008–2009 · "+it)}
            }
            if(choices.isEmpty())null else code+"\n"+choices.joinToString("\n")
        }
    }

    private val savedObd=Regex("""([PCBU][0-3][0-9A-F]{3})\n(Сохранённая|Ожидает подтверждения)""")
    private val savedJ1939=Regex("""(Активная|Сохранённая) · SPN ([0-9]{1,6}|не определён) / FMI ([0-9]{1,2})""")

    /** A single driver's result only. Never copy a session, identity, raw
     * request, ECU text, other attempt or internal support export. */
    fun resultText(plan:MiniDriverPlan,visit:MiniFieldVisit,rows:List<MiniScanBlock>):String {
        val net=MiniFieldNetwork.from(plan)
        if(plan.isTk4)return MiniIsuzuTk4.resultText(plan,visit,rows)
        require(net!=null || fieldObd(plan))
        val out=mutableListOf("TrakSOS Mini · "+plan.title,"Опрос "+visit.id)
        if(net==null){
            val row=rows.singleOrNull{it.id=="OBD_ENGINE" && it.networkSystem==null &&
                it.oemReference==null && it.responded && !it.refused && !it.linkOnly}
            if(row==null)out.add("Списки ошибок двигателя не получены.")
            else{
                out.add("Двигатель и выбросы · OBD")
                if(!row.listRead)out.add("Неполный ответ. Показаны только полученные коды.")
                else if(row.codes.isEmpty())out.add("Сохранённых и ожидающих кодов нет.")
                else out.add("Оба списка получены.")
                for(item in row.codes){
                    val match=savedObd.matchEntire(item)
                    if(match==null){out.add("Запись не распознана.");continue}
                    val code=match.groupValues[1]
                    out.add(match.groupValues[2]+" · "+code)
                    val exact=plan.truck!=null
                    val details=conflicting(plan,code,exact)
                    if(details!=null)out.add(details)
                    else{
                        MiniCardLookup.obdSummary(code)?.let{out.add(it)}
                        if(exact)MiniIsuzu4HK1.labels[code]?.let{out.add("Справочно · 4HK1, 2020 · "+it)}
                    }
                }
                communication(plan,rows)?.let{out.add(it)}
            }
            out.add("Этот опрос двигателя не проверяет списки ошибок КПП и ABS.")
        }else{
            val prefix=MiniFieldNetwork.route.name+"/"
            val responses=rows.filter{it.responded && it.id.startsWith(prefix) && !it.refused}
            var count=0
            for(row in responses){
                val sa=row.id.removePrefix(prefix).toIntOrNull()?.takeIf{it in 0..253} ?: continue
                val system=miniScanSystem(sa)
                val label=when(sa){
                    3 -> "КПП"
                    11 -> "Тормоза / ABS"
                    23 -> "Приборы"
                    else -> miniSourceTitle(sa)
                }
                out.add(label+" · SA "+sa.toString(16).uppercase().padStart(2,'0'))
                count++
                if(row.linkOnly){
                    out.add("Есть связь. Списки ошибок не получены.")
                    continue
                }
                if(!row.listRead)out.add("Неполный ответ.")
                else if(row.codes.isEmpty())out.add("Оба списка получены и пусты.")
                else out.add("Оба списка получены.")
                for(item in row.codes){
                    val match=savedJ1939.matchEntire(item.substringBefore('\n'))
                    if(match==null){out.add("Запись не распознана.");continue}
                    val fields=match.groupValues
                    val spn=fields[2].toIntOrNull()
                    val fmi=fields[3].toInt()
                    if((spn!=null && spn>524287) || fmi>31){out.add("Запись не распознана.");continue}
                    out.add(match.value)
                    out.add(MiniFaultPresentation.j1939(spn,fmi,system).title)
                }
            }
            if(count==0)out.add("Ответы блоков не подтверждены.")
            out.add("Названия определены по адресу. Отсутствие ответа не исключает неисправность.")
        }
        return out.joinToString("\n",postfix="\n")
    }
}
