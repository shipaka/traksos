package ru.traksos.minidiagnostic

import java.util.Locale

/** Passive evidence, never a transport selector. No serials, NAME, VIN or ECU location. */
internal object MiniEngineIdentity {
    data class Hardware(val maker: String, val family: String, val numbers: List<String>, val note: String) {
        val label get() = "$maker · $family"
    }
    private fun row(maker:String, family:String, numbers:String, note:String) =
        Hardware(maker, family, numbers.split(' '), note)
    // Catalogue numbers are clues, not a proof of interchangeability or an exact truck.
    // Shared numbers remain ambiguous. Do not lose leading zeros.
    val entries = listOf(
        row("Cummins","CM2150C","4988820","КамАЗ · 4ISBe и 6ISBe Евро-3"),
        row("Cummins","CM2150E","4995445","КамАЗ · 4ISBe и 6ISBe Евро-4. МАЗ 4371W2 · 4ISBe4 185"),
        row("Cummins","CM2880","5348867 5316787 5698470","КамАЗ · ISB6.7 Евро-5. Foton · ISG12 Евро-5"),
        row("Cummins","CM2220 / CM2220A / CM2220C","5258888 5293524 5293526 5316791",
            "ГАЗ · ГАЗель Бизнес, ГАЗель NEXT и Валдай. МАЗ 4371W1 · ISF3.8 Евро-4. JAC и Foton · ISF3.8. Модификацию сверить по шильдику."),
        row("Cummins","CM2180A","5593869","Подбор по маркировке"),
        row("Cummins","CM2250","4921776 4993120 4993121","Подбор по маркировке"),
        row("Cummins","CM2350","4384413","Подбор по маркировке"),
        row("Cummins","CM2380","5491911","Подбор по маркировке"),
        row("Cummins","CM2450A","5572391","Подбор по маркировке"),
        row("Cummins","CM2450B","6316224 5677631","Подбор по маркировке"),
        row("Cummins","CM2620","5594165","Foton · D1"),
        row("Cummins","CM2670","4354593 4354660 4354589 4354597 5698487","Dongfeng"),
        row("Cummins","CM570","3681405","Подбор по маркировке"),
        row("Cummins","CM850","4921776 3965159 3954430","Подбор по маркировке"),
        row("Cummins","CM870","3408501 3683289 3684009","Подбор по маркировке"),
        row("Cummins","CM871","3684275","Подбор по маркировке"),
        row("Cummins","CM875","4963807","Подбор по маркировке"),
        row("Cummins","CM876","4963807","Shacman"),
        row("Scania","EMS S6","1726100 1726098 1743760 1917800","Проверить этикетку EMS"),
        row("Scania","EMS S7","2420311 2391410","Проверить этикетку EMS"),
        row("Mercedes-Benz","MCM2","A0014464935","Блок двигателя"),
        row("Mercedes-Benz","MCM2.1","A0014463035 A0024464735 A0014466235 A0004466935","Аппаратные исполнения D1–D5"),
        row("Volvo","EMS2","20814795 21695319","Renault Trucks · версии 1 и 2"),
        row("Volvo","EMS2.4","23141251P01","Проверить индекс P01"),
        row("Weichai","WISE13 / WISE13H","1001235881 1004149975 1007169867 0281020570 0281039346","Shacman, SITRAK, МАЗ"),
        row("Weichai","WISE15 / WISE15C","612650080075","FAW, Shacman, МАЗ"),
        row("АБИТ","М240","55.3763 55.3763-01 552.3763 8.9496","КамАЗ, МАЗ и Урал. Сверить исполнение."),
        row("АБИТ","М230","8.9023","КамАЗ и МАЗ · Евро-3"),
        row("Итэлма","МД22","5342.3763010","ЯМЗ · МАЗ"),
        row("Bosch","EDC7C32","0281020067 51.25803-1008 51.25803-7223 51.25803-7381 51.25803-7396 51.25803-7397 51.25803-7474 51.25803-7564 51.25803-7668 51.25803-7669 51.25803-7674 51.25803-7675 51.25803-7682 51.25803-7683 51.25803-7773 51.25803-7778 51.25803-7806 51.25803-7832 51.25803-7990 51.25820-1001 51.25833-7008 51.25833-7074 51.25833-7435","MAN TGA D20 18.440, TGS и TGX"),
        row("Bosch","EDC7C32","0281020131 51.25803-0982 51.25820-1009 51.25833-0525 51.25833-7525","MAN · только по номеру"),
        row("Bosch","EDC7UC31","0281020048 504122542","IVECO Eurocargo и Stralis"),
        row("Bosch","EDC17CV41","0281020146 504388754","IVECO Eurocargo и Stralis Hi-Way"),
        row("Bosch","EDC7UC31","0281020074","FAW J6 и Jiefang"),
        row("Bosch","EDC17CV44","0281020190","FAW J6"),
        row("Bosch","EDC7UC31","0281020103","Dongfeng · 422 кВт")
    )
    private val manPrint = Regex("51[.]25[0-9]{3}-[0-9]{4}")
    private val boschPrint = Regex("0 281 [0-9]{3} [0-9]{3}")
    private val benzPrint = Regex("A [0-9]{3} [0-9]{3} [0-9]{2} [0-9]{2}")
    private fun canonical(part: String): String {
        val id = part.trim().uppercase(Locale.ROOT)
        return when {
            manPrint.matches(id) -> id.replace(".","").replace("-","")
            boschPrint.matches(id) || benzPrint.matches(id) -> id.replace(" ","")
            else -> id
        }
    }
    private val byNumber = entries.flatMap { h -> h.numbers.map { canonical(it) to h } }
        .groupBy({it.first},{it.second})
    fun exact(part: String) = byNumber[canonical(part)].orEmpty()

    private fun manufacturer(value:String) = when(value.trim().uppercase(Locale.ROOT)) {
        "CMMNS", "CUMMINS", "CUMMINS INC", "CUMMINS INC." -> "Cummins"
        "BOSCH", "ROBERT BOSCH GMBH", "ROBERT BOSCH" -> "Bosch"
        "SCANIA", "SCANIA CV AB" -> "Scania"
        "MERCEDES-BENZ", "DAIMLER AG", "DAIMLER TRUCK AG" -> "Mercedes-Benz"
        "VOLVO", "VOLVO GROUP", "VOLVO TRUCKS" -> "Volvo"
        "WEICHAI", "WEICHAI POWER" -> "Weichai"
        "ABIT" -> "АБИТ"
        "ITELMA" -> "Итэлма"
        else -> null
    }
    // Called on the structured fields AFTER the common decoder has checked
    // the PGN and removed serials. Only exact part + supplier on SA 00.
    fun hint(sa:Int,pgn:Int,fields:Array<String>):String {
        if (sa!=0) return ""
        if (pgn==65259 && fields.size==2 && fields[0].equals("CMMNS",true))
            return " · Cummins по коду изготовителя"
        if (pgn!=64965 || fields.size!=4) return ""
        val maker = manufacturer(fields[3]) ?: return ""
        val candidates = exact(fields[0]).filter { it.maker==maker }
        if(candidates.isEmpty())return ""
        if(candidates.size>1)return " · Неоднозначный номер · " + candidates.joinToString(" или "){it.family}
        val row = candidates.single()
        val type = fields[2].trim().uppercase(Locale.ROOT)
        if (type.isNotEmpty() && entries.any{ it.family.uppercase(Locale.ROOT)==type && it.family!=row.family })
            return " · Тип и артикул расходятся, сверьте маркировку"
        return " · По справочнику возможен " + row.label
    }

    /** Inclusive months from Bosch product tables. A null end means unspecified.
     * Merge overlapping ranges for identical ECU, model and power only. */
    data class Fit(val part:String,val model:String,val kw:Int,val since:Int,val until:Int?) {
        fun covers(month:Int) = month%100 in 1..12 && month>=since && (until==null || month<=until)
        private fun date(value:Int) = (value%100).toString().padStart(2,'0') + "." + value/100
        val period get() = until?.let { date(since)+"–"+date(it) } ?: "с "+date(since)+", конец не указан"
    }
    val fit = listOf(
        Fit("0281020048","IVECO EuroCargo 100E18",135,200509,201401),
        Fit("0281020048","IVECO EuroCargo 100E22",160,200509,201401),
        Fit("0281020048","IVECO EuroCargo 120E22",160,200509,201401),
        Fit("0281020048","IVECO EuroCargo 120EL18",130,200509,201401),
        Fit("0281020048","IVECO EuroCargo 130E18",134,200509,201401),
        Fit("0281020048","IVECO EuroCargo 65E14",103,200309,200808),
        Fit("0281020048","IVECO EuroCargo 65E16",118,200309,200808),
        Fit("0281020048","IVECO EuroCargo 75E14",103,200509,201401),
        Fit("0281020048","IVECO EuroCargo 75E16",118,200509,201401),
        Fit("0281020048","IVECO EuroCargo 75E18",130,200509,201401),
        Fit("0281020048","IVECO EuroCargo 80E16",118,200509,201401),
        Fit("0281020048","IVECO EuroCargo 80E18",130,200509,201401),
        Fit("0281020048","IVECO EuroCargo 80E22",160,200509,201401),
        Fit("0281020048","IVECO EuroCargo 90E18",130,200509,201401),
        Fit("0281020048","IVECO EuroCargo 90E22",160,200509,201401),
        Fit("0281020048","IVECO Stralis 380",279,200508,201203),
        Fit("0281020048","IVECO Stralis 380",280,200508,201203),
        Fit("0281020048","IVECO Stralis 420",309,200508,201203),
        Fit("0281020146","IVECO EuroCargo 100E19",137,201309,201512),
        Fit("0281020146","IVECO EuroCargo 100E21",152,201309,201512),
        Fit("0281020146","IVECO EuroCargo 100E22",162,201309,201512),
        Fit("0281020146","IVECO EuroCargo 120E19",137,201309,201512),
        Fit("0281020146","IVECO EuroCargo 120E21",152,201309,201512),
        Fit("0281020146","IVECO EuroCargo 120E22",162,201309,201512),
        Fit("0281020146","IVECO EuroCargo 140E19",137,201309,201512),
        Fit("0281020146","IVECO EuroCargo 140E21",152,201309,201512),
        Fit("0281020146","IVECO EuroCargo 160E19",137,201309,201512),
        Fit("0281020146","IVECO EuroCargo 160E21",152,201309,201512),
        Fit("0281020146","IVECO EuroCargo 160E22",162,201309,201512),
        Fit("0281020146","IVECO EuroCargo 75E16",118,201309,201512),
        Fit("0281020146","IVECO EuroCargo 75E19",137,201309,201512),
        Fit("0281020146","IVECO EuroCargo 75E21",152,201309,201512),
        Fit("0281020146","IVECO Stralis Hi-Way 310",228,201307,201907),
        Fit("0281020146","IVECO Stralis Hi-Way 330",243,201307,201907),
        Fit("0281020146","IVECO Stralis Hi-Way 360",265,201307,201907),
        Fit("0281020146","IVECO Stralis Hi-Way 400",294,201307,201907),
        Fit("0281020146","IVECO Stralis Hi-Way 420",309,201307,201907),
        Fit("0281020146","IVECO Stralis Hi-Way 460",338,201307,201907),
        Fit("0281020146","IVECO Stralis Hi-Way 480",353,201307,201907),
        Fit("0281020146","IVECO Stralis Hi-Way 500",368,201307,201907),
        Fit("0281020146","IVECO Stralis Hi-Way 560",412,201307,201907),
        Fit("0281020074","FAW J6 11.0 D",272,201005,null),
        Fit("0281020074","FAW J6 12.4 D",300,201005,null),
        Fit("0281020074","FAW Jiefang Truck 6.6 D",240,200601,null),
        Fit("0281020190","FAW J6 11.0 D",309,201107,null),
        Fit("0281020103","Dongfeng",422,200712,null)
    )
    private fun compact(text:String) = text.lowercase(Locale.ROOT).replace(" ","")
    fun search(query:String):List<Hardware> {
        val q = query.trim()
        val found = exact(q)
        if(found.isNotEmpty())return found
        val words = compact(q)
        return entries.filter { h ->
            compact(h.label+" "+h.note).contains(words) ||
            h.numbers.any { canonical(it).contains(canonical(q)) } ||
            fit.any { it.part in h.numbers && compact(it.model).contains(words) }
        }
    }

    fun filter(query:String,kw:Int?,month:Int?,dateEntered:Boolean=month!=null):List<Pair<Hardware,List<Fit>>> {
        val input=query.trim().replace(" ","")
        val exact=exact(query).isNotEmpty()
        return search(query).mapNotNull { item ->
            val variants = fit.filter { it.part in item.numbers }
            val filtered = variants.filter { v ->
                (!dateEntered || (month!=null && v.covers(month))) &&
                (kw==null || v.kw==kw) &&
                (input.isEmpty() || exact || item.label.replace(" ","").contains(input,true) ||
                    item.numbers.any { it.contains(input,true) } || v.model.replace(" ","").contains(input,true))
            }
            if (filtered.isEmpty() && (variants.isNotEmpty() || dateEntered || kw!=null)) null
            else item to filtered
        }
    }
}
