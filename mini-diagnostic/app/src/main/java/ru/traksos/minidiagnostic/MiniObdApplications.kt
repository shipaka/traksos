package ru.traksos.minidiagnostic

/**
 * Additional applications of the existing CDP OBD reader. Exact menu keys only.
 * Year and name select a candidate. The operator must still confirm engine,
 * market, connector and cable. No pin, J1939, FMS or OEM inference.
 * Evidence and scope: docs/PROJECT_MAP.md, Mini #447.
 */
internal object MiniObdApplications {
    data class Application(val make:String,val model:String,val year:Int,
        val profile:MiniObdVehicle,val equipment:String,val sourcePage:Int?=null)

    val applications=buildList {
        fun addYears(make:String,models:List<String>,years:IntRange,profile:MiniObdVehicle,detail:String){
            for(model in models)for(year in years)add(Application(make,model,year,profile,detail))
        }
        fun commercial(make:String,model:String,year:Int,profile:MiniObdVehicle,engine:String,page:Int?=null){
            add(Application(make,model,year,profile,"Грузовое исполнение, дизель · "+engine+".",page))
        }
        // Volvo NA section 3 VECU5. VNM, electric, Cummins, nine-pin,
        // new architecture and connector-specific catalogue keys are not aliases.
        addYears("Volvo",listOf("VN","VNL","VNR","VNX","VHD","VAH"),2021..2024,
            MiniObdVehicle.VOLVO_V5,"США / Канада · VECU5, дизель Volvo D11 или D13, OBD13. Выпуск с 01.01.2021. Исключены Cummins и электроисполнения.")
        val mack="США / Канада · VECU4, дизель Mack MP7 или MP8 с OBD13. Исключены Cummins, газ и электроисполнения."
        addYears("Mack",listOf("Pinnacle","Granite","TerraPro"),2013..2020,MiniObdVehicle.MACK_V4,mack)
        addYears("Mack",listOf("LR"),2016..2020,MiniObdVehicle.MACK_V4,mack)
        addYears("Mack",listOf("Anthem"),2018..2020,MiniObdVehicle.MACK_V4,mack)

        // Only the recorded year / engine combinations in the compatibility tables.
        commercial("Mercedes-Benz","Vito",2010,MiniObdVehicle.VITO,"2.2 CDI 95 л.с.",112)
        commercial("Mercedes-Benz","Vito",2012,MiniObdVehicle.VITO,"2.1 95 л.с.",112)
        commercial("Volkswagen","Caddy",2004,MiniObdVehicle.CADDY,"2.0 SDI 70 л.с.",207)
        commercial("Volkswagen","Caddy",2006,MiniObdVehicle.CADDY,"1.9 TDI 105 л.с.",207)
        commercial("Volkswagen","Caddy",2012,MiniObdVehicle.CADDY,"2.0 TDI 110 л.с.",207)
        commercial("Volkswagen","Amarok",2010,MiniObdVehicle.AMAROK,"2.0 TDI 163 л.с.",206)
        commercial("Ford","Ranger",2009,MiniObdVehicle.RANGER,"2.5 TDCi 143 л.с.",76)
        commercial("Nissan","Navara",2011,MiniObdVehicle.NAVARA,"2.5 190 л.с.",120)
        commercial("Nissan","NV200",2010,MiniObdVehicle.NV200,"1.5 dCi 75 л.с.",120)
        commercial("Isuzu","D-Max",2007,MiniObdVehicle.D_MAX,"2.5 TD 136 л.с.",86)
        commercial("Isuzu","D-Max",2008,MiniObdVehicle.D_MAX,"2.5 TD 136 л.с.",86)
        commercial("Isuzu","KB250",2011,MiniObdVehicle.KB250,"2.5 112 л.с.",86)
        commercial("Isuzu","N-Series",2008,MiniObdVehicle.N_SERIES,"3.0 TD 150 л.с.",86)
        commercial("Citroën","Jumpy",2012,MiniObdVehicle.JUMPY,"1.6 HDi 90 л.с.",44)
        commercial("Citroën","Nemo",2008,MiniObdVehicle.NEMO,"1.4 HDi 70 л.с.",44)
        commercial("Citroën","Nemo",2009,MiniObdVehicle.NEMO,"1.4 HDi 70 л.с.",44)
        commercial("Citroën","Nemo",2010,MiniObdVehicle.NEMO,"1.4 HDi 70 л.с.",44)
        commercial("Peugeot","Partner",2009,MiniObdVehicle.PARTNER,"1.6 HDi 110 л.с.",153)
        commercial("Peugeot","Partner",2011,MiniObdVehicle.PARTNER,"1.6 HDi 75 л.с.",153)
        // OBD2 Protocols List, p.86. Only the identifier width is specified.
        commercial("IVECO","Daily 2.3 HPi 116",2007,MiniObdVehicle.DAILY_HPI_07,"2.3 HPi 116 л.с., 2007. Подтвердите EOBD CAN 6/14. Только 29 бит, скорость определяет адаптер")
        commercial("IVECO","Daily",2012,MiniObdVehicle.DAILY_12,"110 л.с., европейская версия")
        commercial("Renault Trucks","Master",2012,MiniObdVehicle.MASTER_M9T,"Master III, M9T 150 л.с.")
        commercial("Citroën","Jumper",2013,MiniObdVehicle.JUMPER_13,"2.2 HDi 115 л.с., Euro 5. Пример схемы без сажевого фильтра, при наличии фильтра нужна отдельная проверка распиновки")
        commercial("Mercedes-Benz","Sprinter",2006,MiniObdVehicle.SPRINTER_906,"W906, 318 CDI 3.0, 184 л.с.")
        commercial("Mercedes-Benz","Sprinter",2007,MiniObdVehicle.SPRINTER_906,"W906, 515 CDI 150 л.с.")
        commercial("Mercedes-Benz","Sprinter",2008,MiniObdVehicle.SPRINTER_906,"W906, 318 CDI 3.0, 184 л.с.")
        commercial("Mercedes-Benz","Sprinter",2010,MiniObdVehicle.SPRINTER_906,"W906, 316 CDI 2.1, 160 л.с. по таблице")
        commercial("Ford","Transit",2007,MiniObdVehicle.TRANSIT,"TDCi 2.2 (85 или 130 л.с.) либо 2.4 (140 л.с.)")
        commercial("Ford","Transit",2008,MiniObdVehicle.TRANSIT,"TDCi 2.2 (85 или 115 л.с.) либо 2.4 (140 л.с.)")
        commercial("Ford","Transit",2009,MiniObdVehicle.TRANSIT,"2.2 TDCi 140 л.с.")
        commercial("Ford","Transit",2012,MiniObdVehicle.TRANSIT,"2.2 TDCi 140 л.с.")
    }

    private val byModel=applications.groupBy{it.make to it.model}
    private val byKey=applications.associateBy{Triple(it.make,it.model,it.year)}
        .also{require(it.size==applications.size)}
    private val makes=applications.map{it.make}.toSet()
    // Enrich only the driver view with documented names absent from the source
    // catalogue. Do not change the OEM/SAE indexes or reinterpret stored keys.
    fun driverChoice(original:TruckCandidate):TruckCandidate {
        val missing=byModel.keys.asSequence().filter{it.first==original.maker}.map{it.second}
            .filter{it !in original.families && MiniTruckPicker.exclusionReason(original.maker,it)==null}.toList()
        return if(missing.isEmpty())original else original.copy(families=original.families+missing)
    }
    fun hasMake(make:String)=make in makes
    fun hasModel(make:String,model:String)=(make to model) in byModel
    fun find(v:MiniSelectedRead):Application? =
        if(v.system!=null)null else byKey[Triple(v.make,v.model,v.year)]
    fun years(make:String,model:String):List<Int>{
        val base=MiniReadModels.years(make,model)
        val additional=byModel[make to model].orEmpty().map{it.year}
        return MiniVehicleSeriesCatalog.validYears(make,model,base+additional)
    }
}
