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
            // U0110 is a drive motor in generic OBD, but REA on the
            // MY08–09 F/G 6HK1. Never silently pick either interpretation.
            if(plan.fieldKind==MiniFieldKind.FORWARD && code=="U0110"){
                val specific=six[code] ?: return@mapNotNull null
                val common=MiniCardLookup.obdSummary(code) ?: return@mapNotNull null
                return@mapNotNull code to ("Уточните двигатель и год. Значения различаются.\n"+
                    "6HK1 · 2008–2009 · "+specific+"\nОбщее OBD · "+common)
            }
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
}
