package ru.traksos.minidiagnostic

/** Display evidence only. No CDP command, ECU address or route can be
 * constructed from these observations. See docs/can-connection-years.md. */
internal object MiniConnectionYears {
    private data class Note(val make:String,val models:List<String>,val years:IntRange?,val detail:String)
    private val notes=listOf(
        Note("Volvo",listOf("FH"),2009..2013,"Под предохранителями, 4 контакта · CAN1 250 кбит/с"),
        Note("Volvo",listOf("FH"),2019..2026,"Под предохранителями, 4 контакта · CAN1 250 и CAN2 500 кбит/с"),
        Note("Volvo",listOf("FM"),2020..2026,"Под блоком реле · CAN1 500 кбит/с"),
        Note("IVECO",listOf("Daily"),2013..2016,"OBD 6/14 · 500 кбит/с"),
        Note("IVECO",listOf("Daily"),2020..2026,"Разъём панели приборов · 500 кбит/с"),
        Note("КамАЗ",listOf("65111"),2007..2026,"OBD 6/14 · 250 кбит/с"),
        Note("КамАЗ",listOf("65115"),2007..2026,"За приборной панелью · 250 кбит/с"),
        Note("КамАЗ",listOf("Компас 5"),null,"OBD 6/14 · 250 кбит/с"),
        Note("КамАЗ",listOf("5490"),2020..2026,"Только NEO дизель · 250 кбит/с, контакты не установлены"),
        Note("Scania",listOf("G440"),2017..2017,"CAN1 500 кбит/с, контакты не установлены"),
        Note("Scania",listOf("G500"),2020..2026,"CAN1 500 кбит/с, контакты не установлены"),
        Note("FAW",listOf("J7"),2023..2026,"OBD 3/11 и 6/14 · распределение скоростей не подтверждено"),
        Note("Mercedes-Benz",listOf("Actros MP3","Actros 3"),2011..2013,"За бардачком · 500 кбит/с"),
        Note("Mercedes-Benz",listOf("Actros MP4","Actros 4"),2013..2019,"Жгут у предохранителей · 500 кбит/с"),
        Note("Mercedes-Benz",listOf("Actros MP5","Actros 5"),2019..2026,"Панель со стороны пассажира · 500 кбит/с"),
        Note("Shacman",listOf("X6000"),null,"OBD · шлюз 6/14 и коробка 3/11 по 500 кбит/с, Cummins 2/10 250 кбит/с, резерв Weichai 1/9 1000 кбит/с"),
        Note("Shacman",listOf("X5000"),null,"Схема OBD · 6/14, 12/13, 3/11, 2/10, 1/9. Скорости не установлены"),
        Note("MAN",listOf("TGS","TGX"),null,"Руководство 02.2012 · HD-OBD 6/14, скорость не установлена"),
        Note("DAF",listOf("CF","XF"),null,"Схема 2009 · A100 D-CAN 6/14, скорость не установлена"),
        Note("SITRAK",listOf("C7H"),null,"Nano+TFT, схема 01.2022 · XOBD 6/14 и 11/12. Для других исполнений схема может отличаться")
    )
    fun label(span:IntRange)=if(span.first==span.last)span.first.toString() else "${span.first}–${span.last}"
    fun describe(v:MiniSelectedRead):String? {
        if(v.system!=null)return null
        MiniReadModels.span(v)?.let { return "OBD13 · США/Канада · "+label(it)+" · J1939 3/11, 250 кбит/с" }
        val n=notes.singleOrNull { it.make==v.make && v.model in it.models &&
            (it.years==null || v.year in it.years) } ?: return null
        val period=n.years?.let { if(it.last==2026)"с "+it.first else label(it) } ?: "годы не уточнены"
        return "Справочно · $period · "+n.detail
    }
}
