package ru.traksos.minidiagnostic

/** Only the ordinary driver selector can produce a range. Keep exact keys for
 * catalogue search, garage and revalidation. A year is never a wire parameter. */
internal object MiniDriverRanges {
    data class Row(val series:MiniVehicleSeries,val years:IntRange,val plans:List<MiniDriverPlan>) {
        val label get()=series.title+" · "+MiniConnectionYears.label(years)
    }

    // Includes typed transport, address/list versus link-only, parser, cable,
    // power, scope, speed, optional buses and their order. A different driver
    // or a different condition always splits the selection.
    data class Path(val primary:List<MiniDriverStep>,val extra:List<MiniDriverStep>,
                    val requirement:String,val additionalCheck:String)
    fun path(p:MiniDriverPlan)=Path(p.primary,p.extra,p.requirement,p.additionalCheck)

    private fun signature(plans:List<MiniDriverPlan>)=plans.associate { p->
        require(!p.requiresMaster && p.truck!=null && p.truck.span==null &&
            p.block==null && !p.pgrSeven && !p.chassisOnly)
        // Do not silently substitute one ECU generation for another.
        path(p) to p.truck.model
    }

    fun rows(family:DriverFamily):List<Row> {
        val result=mutableListOf<Row>()
        val years=family.plans.keys.sortedDescending()
        var at=0
        while(at<years.size){
            val last=years[at]
            val options=family.plans.getValue(last)
            val key=signature(options)
            var first=last
            at++
            while(at<years.size && years[at]==first-1 && signature(family.plans.getValue(years[at]))==key){
                first=years[at++]
            }
            val span=first..last
            val choices=if(last==first)options else options.map{it.forSpan(span)}
            result.add(Row(family.group,span,choices))
        }
        return result
    }

    /** A search for an exact badge must not inherit the wider years of its
     * parent series. Only use years actually present under that badge. */
    fun badges(family:DriverFamily):Map<String,List<Row>> {
        val models=family.exact.values.flatten().groupBy{requireNotNull(it.truck).model}
        return models.filterKeys{model->!family.group.title.equals(model,true)}.mapValues{(model,plans)->
            val group=family.group.copy(title=model,exactModels=listOf(model))
            rows(DriverFamily(group,plans.groupBy{requireNotNull(it.truck).year}))
        }
    }

    /** The only accepted multi-year labels are maximal windows in the index.
     * Text from search cannot create a model, window or transport. */
    private val canonical by lazy {
        miniDriverIndex.values.flatten().flatMap{it.ranges+it.badges.values.flatten()}.flatMap{it.plans}
            .filter{it.truck?.span!=null}.associateBy{requireNotNull(it.truck)}
    }
    fun resolve(v:MiniSelectedRead)=canonical[v]

    fun visible(groups:List<DriverFamily>,query:String):List<Row> {
        val text=query.trim()
        if(text.isEmpty())return groups.flatMap{it.ranges}
        val tokens=text.split(Regex("\\s+"))
        return groups.flatMap{family->
            val exact=family.badges.entries.singleOrNull{it.key.equals(text,true)}
            if(exact!=null && !family.group.title.startsWith(text,true))exact.value
            else family.ranges.filter{row->
                family.exact.any{(y,plans)->y in row.years && plans.any{p->
                    tokens.all{token->row.series.title.contains(token,true) ||
                        token==y.toString() || p.truck?.model?.contains(token,true)==true}
                }}
            }
        }
    }
}
