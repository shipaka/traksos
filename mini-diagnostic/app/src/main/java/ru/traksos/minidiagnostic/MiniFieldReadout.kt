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

    /** For a verified 4HK1 selection keep the original status and any common
     * definition, with the MY2020 manual clearly marked as a reference. */
    fun apply(plan:MiniDriverPlan,step:MiniDriverStep,result:MiniBenchResult):MiniBenchResult {
        if(step!=MiniDriverStep.Engine(MiniObdVehicle.FIELD_AUTO) || step !in plan.primary ||
            plan.truck?.let{MiniIsuzuField.fieldProfile(it)}==null || !plan.current())return result
        val row=result.blocks.singleOrNull{it.id=="OBD_ENGINE"} ?: return result
        val refs=observed(result.blocks).mapNotNull{code->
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
