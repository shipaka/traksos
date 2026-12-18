package ru.traksos.minidiagnostic

import java.util.Locale

// Historical public scanner coverage, not installed ECU, protocol or route evidence.
// A selected manufacture year matching the source MY is only a comparison hint.
// No vendor binary/catalog records, inferred IDs, commands or electrical settings.
internal object TruckHistoricalScannerScope {
    private const val PDF = "https://www.crypton.co.za/CDE/AutoCom/Application_list_TRUCKS.pdf"
    internal data class Reference(
        val maker: String,
        val family: String,
        val modelYear: Int,
        val system: TruckSystem,
        val designation: String,
        val mid: Int?,
        val connector: String,
        val page: Int
    ) {
        fun displayLabel(): String = if (mid == null) designation else
            "$designation · MID $mid (0x${mid.toString(16).uppercase(Locale.ROOT)})"
        fun sourceUrl(): String = "$PDF#page=$page"
    }
    private fun row(maker:String, family:String, system:TruckSystem, designation:String,
        page:Int, mid:Int?=null, connector:String="16-контактный J1962") =
        Reference(maker,family,2009,system,designation,mid,connector,page)

    // MY2009 entries only, condensed independently in Russian. Do not equate MY with
    // manufacture year, DTC coverage with Mini support, or plug shape with CAN/K-Line.
    private val rows = listOf(
        row("Mercedes-Benz","Actros 3",TruckSystem.ENGINE,"MR",176),
        row("Mercedes-Benz","Actros 3",TruckSystem.BRAKES,"BS",176),
        row("Mercedes-Benz","Actros 3",TruckSystem.TRANSMISSION,"GS",177),
        row("Mercedes-Benz","Actros 3",TruckSystem.VEHICLE_CONTROL,"FR",177),
        row("Mercedes-Benz","Actros 3",TruckSystem.BODY,"GM",177),
        row("Mercedes-Benz","Actros 3",TruckSystem.BODY,"FM / HM",177),
        row("Mercedes-Benz","Actros 3",TruckSystem.INSTRUMENTS,"INS",176),

        row("MAN","TGX",TruckSystem.ENGINE,"Bosch EDC7",136),
        row("MAN","TGX",TruckSystem.BRAKES,"Knorr EBS5",136),
        row("MAN","TGX",TruckSystem.AFTERTREATMENT,"Bosch V27",136),
        row("MAN","TGX",TruckSystem.BODY,"ZBR2",136),
        row("MAN","TGX",TruckSystem.INSTRUMENTS,"Stoneridge",136),

        row("Scania","R",TruckSystem.ENGINE,"EMS (DC11/DC12/DC16/DT12)",328),
        row("Scania","R",TruckSystem.BRAKES,"ABS/EBS, разные конфигурации",328),
        row("Scania","R",TruckSystem.VEHICLE_CONTROL,"COO6",328),
        row("Scania","R",TruckSystem.TRANSMISSION,"GMS Opticruise",328),
        row("Scania","R",TruckSystem.SUSPENSION,"SMS ELC3",328),
        row("Scania","R",TruckSystem.INSTRUMENTS,"ICL D1",328),
        row("Scania","R",TruckSystem.AFTERTREATMENT,"EEC",328),

        row("Volvo","FH",TruckSystem.ENGINE,"Двигатель D13A/B/C",432,128,"8-контактный Volvo"),
        row("Volvo","FH",TruckSystem.BRAKES,"EBS Gen3",432,136,"8-контактный Volvo"),
        row("Volvo","FH",TruckSystem.INSTRUMENTS,"Приборы",433,140,"8-контактный Volvo"),
        row("Volvo","FH",TruckSystem.VEHICLE_CONTROL,"VECU",433,144,"8-контактный Volvo"),
        row("Volvo","FH",TruckSystem.SUSPENSION,"ECS Gen3",433,150,"8-контактный Volvo"),
        row("Volvo","FH",TruckSystem.RETARDER,"Ретардер",433,222,"8-контактный Volvo"),

        row("Renault Trucks","Premium",TruckSystem.ENGINE,"DXi 7/11",272,128),
        row("Renault Trucks","Premium",TruckSystem.BRAKES,"EBS",272,136),
        row("Renault Trucks","Premium",TruckSystem.AFTERTREATMENT,"SCR",272,233),
        row("Renault Trucks","Premium",TruckSystem.INSTRUMENTS,"Приборы",273,140),
        row("Renault Trucks","Premium",TruckSystem.VEHICLE_CONTROL,"VECU",273,144),
        row("Renault Trucks","Premium",TruckSystem.SUSPENSION,"ECS",273,150)
    )

    fun find(maker:String,family:String,year:Int?,system:TruckSystem):List<Reference> {
        if(year == null || system == TruckSystem.UNKNOWN) return emptyList()
        return rows.filter { it.maker==maker && it.family==family &&
            it.modelYear==year && it.system==system }
    }
}
