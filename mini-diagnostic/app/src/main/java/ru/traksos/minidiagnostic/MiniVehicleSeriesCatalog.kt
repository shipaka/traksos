package ru.traksos.minidiagnostic

/** A display-only group; each member remains the original complete catalog key. */
internal data class MiniVehicleSeries(val id:String,val title:String,val exactModels:List<String>)
internal data class MiniSeriesVariant(val model:String,val available:Boolean)
internal data class MiniSeriesYear(val year:Int,val available:Boolean) {
    val pickerLabel:String get()=if(available)year.toString() else "$year · чтение недоступно"
}

internal object MiniVehicleSeriesCatalog {
    private val scaniaLegacy2=Regex("^(?:[PRT])?(?:82|92|112|142)(?:[A-Z][A-Z0-9.]*)?$")
    private val scaniaLegacy3=Regex("^(?:[PRT])?(?:93|113|143)(?:[A-Z][A-Z0-9.]*)?$")
    private val scaniaLegacy4=Regex("^(?:[PRT])?(?:94|114|124|144|164)(?:[A-Z][A-Z0-9.]*)?$")
    private val scaniaCab=Regex("^([RGPSLT])(?:$| (?:SERIES|EURO|SUPER).*|[0-9]{3}.*$)")
    private val scaniaBefore=Regex("(?:^| )до (20[0-9]{2})$")
    private val scaniaSpan=Regex("(?:^| )(20[0-9]{2})[–-](20[0-9]{2})$")
    private val scaniaSince=Regex("(?:^| )(20[0-9]{2})\\+$")

    private fun groupKey(make:String,model:String):Pair<String,String> {
        // Profile suffixes are distinct exact keys, not separate model series.
        val base=model.substringBefore(" · ")
        if(make=="Scania"){
            val upper=base.uppercase(java.util.Locale.ROOT)
            if(upper=="2 SERIES" || scaniaLegacy2.matches(upper))return "SC2" to "2 серия"
            if(upper=="3 SERIES" || scaniaLegacy3.matches(upper))return "SC3" to "3 серия"
            if(upper=="4 SERIES" || scaniaLegacy4.matches(upper))return "SC4" to "4 серия"
            if(upper in setOf("PGR","P.G.R-SERIEN"))return "SCPGR" to "PGR"
            if(upper=="NTG")return "SCNTG" to "NTG"
            scaniaCab.matchEntire(upper)?.let { val cab=it.groupValues[1];return "SC$cab" to "$cab-серия" }
            // Old or unfamiliar labels are kept verbatim in a single browse group.
            return "SC_OTHER" to "Прочие обозначения"
        }
        if(make=="Mercedes-Benz")for(name in listOf("Actros","Axor","Atego")){
            if(base==name || base.startsWith("$name "))return "MODEL:$name" to name
        }
        return "MODEL:$base" to base
    }

    fun groups(make:String,exactModels:List<String>):List<MiniVehicleSeries> =
        exactModels.distinct().groupBy{groupKey(make,it)}.map{(group,models)->
            // Base family first only for presentation, never an implicit selection.
            MiniVehicleSeries(group.first,group.second,models.sortedWith(compareBy<String>{it.contains(" · ")}.thenBy{it.length}.thenBy{it}))
        }

    fun groupFor(make:String,exactModels:List<String>,model:String?):MiniVehicleSeries? =
        groups(make,exactModels).firstOrNull{model in it.exactModels}

    /** Editing the year of an already selected exact model may not switch to a sibling. */
    fun exactOnly(series:MiniVehicleSeries,model:String?):MiniVehicleSeries? =
        model?.takeIf{it in series.exactModels}?.let{series.copy(exactModels=listOf(it))}

    fun matches(group:MiniVehicleSeries,query:String):Boolean {
        val tokens=query.trim().split(Regex("\\s+")).filter{it.isNotEmpty()}
        return tokens.all{group.title.contains(it,true)} || group.exactModels.any{model->tokens.all{model.contains(it,true)}}
    }

    /** Only explicit year qualifiers in Scania's original labels narrow the
     * existing year list. We do not infer start or end years from series names. */
    fun validYears(make:String,model:String,years:List<Int>):List<Int> {
        if(make!="Scania")return years.distinct().sortedDescending()
        val base=model.substringBefore(" · ")
        scaniaBefore.find(base)?.let{val end=it.groupValues[1].toInt();return years.filter{y->y<end}.distinct().sortedDescending()}
        scaniaSpan.find(base)?.let{val start=it.groupValues[1].toInt();val end=it.groupValues[2].toInt();return years.filter{y->y in start..end}.distinct().sortedDescending()}
        scaniaSince.find(base)?.let{val start=it.groupValues[1].toInt();return years.filter{y->y>=start}.distinct().sortedDescending()}
        return years.distinct().sortedDescending()
    }

    fun variants(make:String,series:MiniVehicleSeries,year:Int,yearsFor:(String)->List<Int>,available:(String,Int)->Boolean):List<MiniSeriesVariant> =
        series.exactModels.filter{year in validYears(make,it,yearsFor(it))}.map{MiniSeriesVariant(it,available(it,year))}
            .sortedByDescending{it.available}

    fun years(make:String,series:MiniVehicleSeries,yearsFor:(String)->List<Int>,available:(String,Int)->Boolean):List<MiniSeriesYear> =
        series.exactModels.flatMap{validYears(make,it,yearsFor(it))}.distinct().sortedDescending().map{year->
            MiniSeriesYear(year,variants(make,series,year,yearsFor,available).any{it.available})
        }
}
