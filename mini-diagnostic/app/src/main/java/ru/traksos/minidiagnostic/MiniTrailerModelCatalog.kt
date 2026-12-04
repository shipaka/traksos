package ru.traksos.minidiagnostic

// Manufacturer catalogue families only, not ABS/EBS supplier or ECU applicability.
internal data class MiniTrailerMake(val maker:String,val models:List<String>,val source:String)
internal object MiniTrailerModelCatalog {
    val makes=listOf(
        MiniTrailerMake("Schmitz Cargobull",listOf("S.CS UNIVERSAL", "S.CS MEGA X-TOUGH", "S.CS COIL", "S.CS PAPER", "S.CS FREEPOST", "S.CS FIXED ROOF", "S.KO COOL", "S.KO COOL SMART", "S.KO EXPRESS", "S.KI SOLID", "S.KI LIGHT", "S.CF"),"https://www.cargobull.com/en/products"),
        MiniTrailerMake("Krone",listOf("Profi Liner", "Mega Liner", "Cool Liner", "Dry Liner", "Box Liner", "Box Liner eLTU6", "Profi Liner Multi Steel"),"https://www.krone-trailer.com/"),
        MiniTrailerMake("Kögel",listOf("Cargo", "Mega", "Light Plus", "Cool", "Cool Liteshell", "Box", "Port", "Combi", "Kipper"),"https://www.koegel.com/en/product-overview/"),
        MiniTrailerMake("Wielton",listOf("Curtain Master", "Coil Master", "Coil Master Light", "Dropside Master", "Platform Master", "Mega Curtain Master", "Bulk Master", "Weight Master", "Strong Master", "Strong Master Alu", "Master M3", "Scrap Master", "NF3DS DRY MASTER STD", "NF2DS DRY MASTER STD", "NF3DM DRY MASTER MEGA", "NF3HS HD MASTER STD", "NF2HS HD MASTER STD", "NF3AM AIR CARGO MASTER", "Side Volume Master", "Curtain Volume Master", "Curtain Volume Master Light", "Swap Curtain Master", "Swap Curtain Volume Master", "Swap Dry Master", "HP Vario Master", "Square Master", "Master Mine", "Scow End Master", "Coal Master", "Container Master NS3 P40 SL", "Container Master NS3 P20 SL", "Container Master NS3 P20 SL TANK", "Container Master NS3 P45 R3 SL SLIDER", "Container Master NS3 P45 R1 SL", "Container Master NS3 P45 R2 SL", "Container Master NS3 P4045 RSL", "Recycle Master M2", "Recycle Master M1", "Recycle Master M3", "Dolly Master"),"https://wielton.com.pl/produkty-wielton/"),
        MiniTrailerMake("Тонар",listOf("T4-16V/VK", "T4-13V/VK", "T3-16/K", "T3-13/K", "B4-13V/VK", "B4-16V/VK", "B3-13/K", "B3-16/K", "K4-20/30", "K4-20L", "K4-40", "K4-U", "SDP3-89", "SDP4-55", "SDP4-89", "L3", "SL3-26", "SL3-30", "SL4-30", "SH4-34", "SH3-33", "SH4-38", "SH4-45", "SP3-17", "SP2-11", "SPH2-11", "SH3-74M"),"https://tonar.info/catalog/magistralnye-polupritsepy"),
        MiniTrailerMake("Fliegl",listOf("SDS 390 Standard", "SDS 390 Maxi", "SDS 390 Mega", "SDS 350", "SDS 390 RoadRunner", "SDS 390 RoadRunner Greenlight Coil", "SDS 390 RoadRunner Ultralight Coil", "SZS 320 RoadRunner Twin 200", "MegaRunner 4.0", "SDS 470 T", "SVS 570 T"),"https://fliegl-trailer.com/products"),
        MiniTrailerMake("Chereau",listOf("INOGAM EVO", "SmarTrailer", "SmarTrailer Performance"),"https://en.chereau.com/refrigerated-vehicles/semi-trailers/")
    )
    val count get()=makes.sumOf{it.models.size}
}
