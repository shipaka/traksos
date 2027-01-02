package ru.traksos.minidiagnostic

/**
 * Finished US light trucks only. The DOE/EPA annual guides establish the
 * model, fuel and engine, not the interface. California 13 CCR §1968.2 defines
 * the standardized emission-related read for vehicles certified under it.
 * Keep the certified market separate from bare names and from HD OBD.
 * Never infer a powertrain address, a secondary network or an OEM service.
 */
internal object MiniExtraApplications {
    private data class Edition(val make:String,val model:String,val years:IntRange,
                               val body:String,val engines:String) {
        val label="$model · США"
        val equipment="Только заводской $body США, $make $model · $engines. " +
            "Требуется калифорнийская сертификация OBD II по §1968.2 и полная масса до 8 500 lb включительно. " +
            "Исключены гибриды, газ, пассажирские версии, шасси без кузова, HD OBD и заменённый тип ЭБУ."
    }

    // A common route for all the listed engines in an edition. No displacement
    // picker. The diesel-only Titan XD retains its own existing profile.
    private val editions=buildList {
        fun pickup(make:String,model:String,years:IntRange,engines:String) {
            add(Edition(make,model,years,"грузовой пикап",engines))
        }
        fun van(make:String,model:String,years:IntRange,engines:String) {
            add(Edition(make,model,years,"грузовой фургон",engines))
        }
        for((make,model) in listOf("Chevrolet" to "Colorado","GMC" to "Canyon")){
            pickup(make,model,2008..2012,"бензин 2.9 или 3.7")
            pickup(make,model,2015..2015,"бензин 2.5 или 3.6")
            pickup(make,model,2016..2022,"бензин 2.5 или 3.6, дизель 2.8")
        }
        for((make,model) in listOf("Chevrolet" to "Silverado 1500","GMC" to "Sierra 1500")){
            pickup(make,model,2008..2019,"бензин 5.3 V8")
            pickup(make,model,2020..2022,"бензин 5.3 V8 или дизель 3.0")
        }
        pickup("Dodge","Dakota",2008..2011,"бензин 3.7 или 4.7")
        pickup("Dodge","Ram 1500",2008..2009,"бензин 5.7 V8")
        pickup("Ford","F-150",2008..2010,"бензин 4.6 или 5.4")
        pickup("Ford","F-150",2011..2017,"бензин 3.5 или 5.0")
        pickup("Ford","F-150",2018..2021,"бензин 3.5 или 5.0, дизель 3.0")
        pickup("Ford","F-150",2022..2022,"бензин 3.5 или 5.0")
        pickup("Ford","Ranger",2008..2011,"бензин 2.3 или 4.0")
        pickup("Ford","Ranger",2019..2022,"бензин 2.3")
        pickup("Isuzu","i-290",2008..2008,"Extended Cab 2WD, бензин 2.9")
        pickup("Isuzu","i-370",2008..2008,"Crew Cab, бензин 3.7")
        pickup("Mazda","B2300",2008..2009,"2WD, бензин 2.3")
        pickup("Mazda","B4000",2008..2009,"4WD, бензин 4.0")
        pickup("Mitsubishi","Raider",2008..2009,"бензин 3.7")
        pickup("Nissan","Frontier",2008..2019,"бензин 2.5 или 4.0")
        pickup("Nissan","Frontier",2020..2022,"бензин 3.8 V6")
        for(years in listOf(2008..2015,2017..2022))
            pickup("Nissan","Titan",years,"бензин 5.6 V8, кроме XD")
        pickup("Ram","1500",2013..2013,"бензин 3.6 или 5.7")
        pickup("Ram","1500",2014..2018,"бензин 3.6 или 5.7, дизель 3.0")
        pickup("Ram","1500 Classic",2019..2022,"бензин 3.6 или 5.7")
        pickup("Toyota","Tacoma",2008..2015,"бензин 2.7 или 4.0")
        pickup("Toyota","Tacoma",2016..2022,"бензин 2.7 или 3.5")
        pickup("Toyota","Tundra",2008..2021,"бензин 5.7 V8")

        van("Chevrolet","City Express",2015..2018,"бензин 2.0")
        van("Chevrolet","Express 1500",2010..2014,"2WD Cargo, бензин 4.3 или 5.3")
        van("Ford","Transit Connect",2010..2013,"Van, бензин 2.0")
        van("Ford","Transit Connect",2014..2018,"Van, бензин 2.5")
        van("Ford","Transit Connect",2019..2022,"Van, бензин 2.0")
        van("GMC","Savana 1500",2009..2014,"2WD Cargo, бензин 4.3 или 5.3")
        van("Nissan","NV200",2013..2021,"Cargo Van, бензин 2.0")
        van("Ram","C/V",2012..2015,"Cargo Van / Tradesman, бензин 3.6")
        van("Ram","ProMaster City",2015..2022,"Cargo, бензин 2.4")
    }

    val applications=editions.flatMap { e ->
        e.years.map { year ->
            MiniObdApplications.Application(e.make,e.label,year,if(year>=2012)MiniObdVehicle.CA_PERMANENT else MiniObdVehicle.DIAGRAM_500,e.equipment)
        }
    }

    // Model-year evidence points to that year's EPA guide. The wiring and
    // regulatory evidence applies to the complete, qualified edition only.
    val sources by lazy {
        editions.flatMap { e ->
            fun ref(years:IntRange,kind:MiniDiagnosticSources.Kind,title:String,fact:String,url:String)=
                MiniDiagnosticSources.Ref(e.make,listOf(e.label),years,kind,title,fact,url)
            buildList {
                for(year in e.years) add(ref(year..year,MiniDiagnosticSources.Kind.UNITS,
                    "DOE / EPA · Fuel Economy Guide $year",
                    "${e.make} ${e.model}, ${e.body} · ${e.engines}. Модельный год $year. " +
                        "Справочник подтверждает исполнение. Сертификацию OBD II проверяют отдельно.",
                    "https://www.fueleconomy.gov/feg/pdfs/guides/FEG$year.pdf"))
                add(ref(e.years,MiniDiagnosticSources.Kind.WIRING,"SAE J1962 · контакты CAN",
                    "Штатная 16-контактная колодка, 6 H и 14 L. Только прямой кабель.",
                    "https://jaxengineer.com/wp-content/download/SAE-J1962-2016.pdf#page=14"))
                add(ref(e.years,MiniDiagnosticSources.Kind.WIRING,"California · 13 CCR §1968.2 (d)(9.2), (g)(3.4)",
                    "Для сертифицированного OBD II в 2008–2022 годах применяются ISO 15765-4, 500 кбит/с и SAE J1979. " +
                        "Адаптер определяет формат CAN. После ответа на 01 00 запросы 03 и 07 читают сохранённые " +
                        "и ожидающие коды системы контроля выбросов. Фирменные блоки не опрашиваются.",
                    "https://www.law.cornell.edu/regulations/california/13-CCR-1968.2"))
            }
        }
    }
}
