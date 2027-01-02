package ru.traksos.minidiagnostic

/**
 * Index into existing, immutable readers. Do not derive a bus address or a command
 * from the badge. A year narrows the choices, never establishes the wiring.
 * Keep the same authorised objects in the garage, the driver menu and the workshop.
 */
internal object MiniAddressApplications {
    private val spaces=Regex(" +")
    private fun name(model:String)=model.trim().uppercase().replace(spaces," ")
    private val mbFamilies=mapOf(
        "MB_60" to setOf("ACTROS","ACTROS 4","ACTROS MP4"),
        "MB_61" to setOf("ACTROS","ACTROS 5","ACTROS MP5"),
        "MB_63" to setOf("ANTOS"), "MB_64" to setOf("AROCS"), "MB_65" to setOf("AROCS"),
        "MB_67" to setOf("ATEGO","ATEGO 3"), "MB_68" to setOf("ATEGO","ATEGO 3"),
        "MB_92" to setOf("ECONIC"), "MB_93" to setOf("ECONIC"),
        "MB_405" to setOf("UNIMOG 405","UNIMOG 405 UGE")
    )
    // Renault Trucks T brochure p.20, DTI 11 430 / DTI 13 440 and 520.
    // https://www.europe-camions.com/dbvi/ressource/16137/1/brochure_renault_gamme_t_francais.pdf#page=20
    // https://www.renault-trucks.com/en/newsroom/press-releases/renault-trucks-t-2019-comfort-fuel-savings-and-lower-co2-emissions
    private val rangeT=setOf("T","T HIGH","T EURO VI","T-RANGE","T430","T440","T520")
    private val years=mapOf(
        "MB_60" to 2012..2019, "MB_61" to 2019..2023, "MB_63" to 2014..2019,
        "MB_64" to 2013..2019, "MB_65" to 2019..2024, "MB_67" to 2013..2021,
        "MB_68" to 2021..2024, "MB_92" to 2014..2020, "MB_93" to 2020..2024,
        "IVECO_DAILY_70C21" to 2021..2021, "RENAULT_T_EURO_VI" to 2013..2020,
        MiniUdsRenault.D_ACM to 2017..2019, MiniUdsRenault.DTI8 to 2017..2019,
        "TGX_X200" to 2008..2019, "FAW_CA6SM4" to 2020..2026
    )

    fun matches(key:String,model:String,year:Int?):Boolean {
        if(year!=null && years[key]?.contains(year)==false)return false
        val n=name(model)
        return when(key){
            in mbFamilies -> n in mbFamilies.getValue(key) || key in MiniAddressMercedes.keys(model,year)
            "TGX_X200" -> n=="TGX" || n=="TGX X200"
            "IVECO_DAILY_70C21" -> n in setOf("70","DAILY","DAILY 70C21","DAILY 70C",
                "DAILY (2019–2021)","DAILY (2021–2024)")
            "RENAULT_T_EURO_VI" -> n in rangeT
            // https://motorlib.carsireland.ie/brand-dealers/renault/trucks/brochure/D-range.pdf#page=19
            MiniUdsRenault.D_ACM -> when(n){
                "D","D NARROW","D210","D250","D280" -> year==null || year==2017 || year==2019
                "D18" -> true // bounded by the D_ACM window above
                "D WIDE","320" -> year==null || year==2018
                else -> false
            }
            MiniUdsRenault.DTI8 -> when(n){
                "D250","D280" -> year==null || year==2017 || year==2019
                "D18" -> true
                "D WIDE","320","C" -> year==null || year==2018
                else -> false
            }
            "FAW_CA6SM4" -> n in setOf("J7","J6V","JH6","J7 LNG","J6V LNG","JH6 LNG")
            "SINOTRUK_TRAXON" -> n=="HTEA1" || n=="HTEA2" || MiniChassisExpansion.traxon(model,year)
            "YUEJIN_D1","YUEJIN_Y26B" -> n=="D20"
            else -> false
        }
    }
    fun key(p:MiniDriverPlan)=p.udsGroup?.key ?: if(p.isManK3)"TGX_X200" else null

    // Some special profiles are selected by physical connector or ECU alone.
    // Keep them out of generic model-year lists unless an interval is known.
    fun candidates(make:String,model:String):List<MiniDriverPlan>{
        if(make=="SITRAK" && MiniChassisExpansion.traxon(model,null))
            return listOf(MiniUdsAuto.plans.getValue("SINOTRUK_TRAXON"))
        if(make !in setOf("Mercedes-Benz","Renault Trucks","IVECO","FAW","MAN"))return emptyList()
        return MiniProtocolGuide.additional(make,"").filter { p->
            val k=key(p)
            k!=null && k in years && matches(k,model,null)
        }
    }

    /** Use the narrower badge window on search results, including split generations. */
    fun choice(p:MiniDriverPlan,badge:String):String{
        val key=key(p) ?: return MiniProtocolGuide.title(p)
        val label=MiniProtocolGuide.title(p)
        if(key=="SINOTRUK_TRAXON" && MiniChassisExpansion.traxon(badge,null))
            return "C7H · MC13.48-50 · только ZF TraXon · разъём AMT · CAN2 · 2023–2025"
        val window=years[key] ?: return label
        if(!matches(key,badge,null))return label
        val valid=window.filter{matches(key,badge,it)}
        if(valid.isEmpty())return label
        val span=if(valid.last()-valid.first()+1==valid.size)MiniConnectionYears.label(valid.first()..valid.last())
            else valid.joinToString(" или ")
        val base=label.replace(Regex(""" · 20[0-9]{2}(–20[0-9]{2})?$"""),"")
        val limit=when(name(badge)){
            "1846","1846LS","2546" -> " · OM 470 Евро VI"
            "1848LS","2551 L" -> " · OM 471"
            "3553" -> " · только 3553 K"
            "70" -> " · только 70C21"
            "320" -> " · только D Wide"
            "D18" -> " · 18 т, DTi 8"
            "C" -> " · кабина 2,3 м"
            else -> ""
        }
        return base+limit+" · "+span
    }
}
