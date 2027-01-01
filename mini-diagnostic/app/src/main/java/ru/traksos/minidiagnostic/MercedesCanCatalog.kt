package ru.traksos.minidiagnostic

/** Family matches from R11 plus Arocs 964 PPC. No vehicle verification implied. */
internal object MercedesCanCatalog {
    class Path(val address:String,val role:String,val profiles:Set<Int>){
        val tx="18DA"+address+"F1"
        val rx="18DAF1"+address
        val opening="*668_1_500_"+tx+"_"+rx+"_000_"+tx+"_02_3E_00_00_00_00_00_00_050_22_F1_91#"
        val title=role+" · "+address
    }
    val paths=listOf(
        // Arocs 964, 01/2013 pp. 72–74, A56 on CAN 4. Address candidate from V079 only.
        Path("11","PPC · A56",setOf(64)),
        Path("3D","ACM",setOf(60,61,63,64,65,67,68,92,93)),
        Path("E5","CDS",setOf(60,61,63,64,65,67,92,93)),
        Path("25","CGW",setOf(60,61,63,64,65,67,68,92,93)),
        Path("2F","CLCS",setOf(60,61,63,64,65,67,68,92,93)),
        Path("FC","COM",setOf(60,61,63,64,65,67,68,92,93)),
        Path("00","CPC",setOf(60,61,63,64,65,67,68,92,93)),
        Path("30","EAPU",setOf(60,61,63,64,65,67,68,92,93)),
        Path("0B","ABS / EBS",setOf(60,61,63,64,65,67,68,92,93)),
        Path("17","IC / ICUC",setOf(60,61,63,64,65,67,68,92,93)),
        Path("3A","IBH / ITH",setOf(60,61,63,64,65)),
        Path("01","MCM",setOf(60,61,63,64,65,67,68,92,93)),
        Path("7F","MPC",setOf(60,61,63,64,65,67,68,92,93)),
        Path("98","MS",setOf(60,61,63,64,65,67,68,92,93)),
        Path("31","MSF",setOf(60,63,64,92)),
        Path("8C","MUX1",setOf(92)),
        Path("E6","PSM",setOf(60,63,64,67,92)),
        Path("2A","RDF",setOf(60,61,63,64,65,67,68,92,93)),
        Path("13","SAS",setOf(60,61,63,64,65,67,68,92,93)),
        Path("21","SSAM/SCA",setOf(60,63,64,67)),
        Path("97","CCC / TCC",setOf(60,61,63,64,65,67,68,92,93)),
        Path("03","TCM",setOf(60,61,63,64,65,67,68,92)),
        Path("EE","TCO",setOf(60,61,63,64,65,67,68,92,93)),
        Path("33","TPM",setOf(60,61,63,64,65)),
        Path("E8","VRDU",setOf(60,61,63,64,65,67,68,92,93)),
        Path("38","ASA",setOf(60,61,63,64,65,92,93)),
        Path("1D","ATA",setOf(60,61,63,64,65)),
        Path("80","BESO",setOf(60,61,63,64,65,67,68,92,93)),
        Path("4A","CTP",setOf(60,61,63,64,65,67,68,92,93)),
        Path("EC","DCMD",setOf(60,61,63,64,65)),
        Path("ED","DCMP",setOf(60,61,63,64,65)),
        Path("34","EIS",setOf(60,61,63,64,65,68)),
        Path("79","FNPD",setOf(61,65)),
        Path("54","HUS",setOf(61,65)),
        Path("19","HVAC",setOf(60,61,63,64,65)),
        Path("28","ICS",setOf(61,65)),
        Path("7C","MDD",setOf(61,65)),
        Path("7D","MDP",setOf(61,65)),
        Path("0F","RCM",setOf(60,61,63,64,65,67)),
        Path("47","SCH",setOf(60,63,64)),
        Path("85","SRRR",setOf(60,61,63,64,65,68,92,93)),
        Path("53","SRS",setOf(60,61,63,64,65,67,68)),
        Path("FD","TP",setOf(60,63,64,67,92)),
        Path("4C","WSPC",setOf(61,65))
    ).sortedBy{it.role}

    fun families(truck:MiniSelectedRead):Set<Int>{
        if(truck.make!="Mercedes-Benz" || truck.system!=null)return emptySet()
        val y=truck.year
        return buildSet{
            when(truck.model){
                "Actros 4","Actros MP4" -> if(y in 2012..2019)add(60)
                "Actros 5","Actros MP5" -> if(y in 2019..2023)add(61)
                "Antos" -> if(y in 2014..2026)add(63)
                "Arocs" -> {
                    if(y in 2013..2019)add(64)
                    if(y in 2019..2024)add(65)
                }
                "Atego","Atego 3" -> {
                    if(y in 2013..2021)add(67)
                    if(y in 2021..2024)add(68)
                }
                "Econic" -> {
                    if(y in 2014..2020)add(92)
                    if(y in 2020..2024)add(93)
                }
            }
        }
    }
    // A separate manual bench chooser only. These rows never enter the truck scan index.
    val benchChoices by lazy {
        val make=MiniTruckPicker.candidates.single{it.maker=="Mercedes-Benz"}
        listOf("Actros 4","Actros 5","Antos","Arocs","Atego","Econic").flatMap{model->
            MiniReadModels.years(make.maker,model).mapNotNull{year->
                MiniSelectedRead.truck(VehicleKind.TRUCK,make,model,year,null)
                    ?.takeIf{families(it).isNotEmpty()}
            }
        }
    }

    fun routes(truck:MiniSelectedRead):List<Path>{
        val allowed=families(truck)
        return paths.filter{p->p.profiles.any{it in allowed}}
    }
}
