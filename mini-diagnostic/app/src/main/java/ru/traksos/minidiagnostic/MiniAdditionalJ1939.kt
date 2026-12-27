package ru.traksos.minidiagnostic

/** Explicit equipment offers, not a statement that all vehicles share a bus.
 * Isuzu WTS2020 page 20: N-Gas class 5 MY2021, 500k, C/D; H/J is PSI proprietary.
 * https://dejana.com/wp-content/uploads/2020/04/WTS20-Isuzu-chassis-update-presentation.pdf#page=20
 * GAZelle NEXT Cummins ISF 2.8 service procedure explicitly uses J1939;
 * https://gazel-rukovodstvo.ru/next/g111.html
 * Multitronics identifies J1939 on DLC 6/14 for a Cummins ISF2.8 variant.
 * https://www.multitronics.ru/info/protocols/
 * Neither source fixes speed for all GAZelle NEXT variants. Verify actual speed.
 */
internal object MiniAdditionalJ1939 {
    fun gazel(v:MiniSelectedRead)=v.system==null && v.make=="ГАЗ" && v.model=="ГАЗель NEXT" && v.year in 2013..2026
    fun isuzu(v:MiniSelectedRead)=v.system==null && v.make=="Isuzu" && v.model in setOf("NQR","NRR","N series") && v.year==2021
    // Ural factory manuals identify YMZ-536 equipment. YMZ-530 diagnostic
    // manual §1.3 documents SAE J1939 and DLC 6/14. Exact chassis variant,
    // cable and speed still require the operator to match the factory diagram.
    // https://shop.uralaz.ru/docs/rukovodstva-po-ekspluatatsii/
    // https://www.vk-sto.by/DOC/MAZ/instr_diag_yamz5340-536.pdf#page=9
    // Factory table, rows 18, 22–24. The year interval limits the picker only.
    // https://shop.uralaz.ru/upload/iblock/5bd/5bddf8c47682eb5fb2d31eb96bb05b83.pdf#page=5
    private val ural53622=mapOf(
        "5557" to "5557-1XXX-70 или 5557-5XXX-70",
        "44202" to "44202-0XXX-71 или 44202-0XXX-70",
        "43206" to "43206-0XXX-71A04 или 43206-1XXX-71A04"
    )
    fun ural(v:MiniSelectedRead)=v.system==null && v.make=="Урал" && when(v.model){
        "4320","4320М","4320 Next","Next" -> v.year in 2014..2026
        in ural53622 -> v.year in 2016..2026
        else -> false
    }
    fun requiresConfirmedDirect(v:MiniSelectedRead)=gazel(v)||ural(v)
    fun confirmation(v:MiniSelectedRead):String?=when{
        gazel(v) -> "Только ГАЗель NEXT с Cummins ISF 2.8 и проверенным диагностическим J1939 на 6/14. Скорость 250 или 500 должна соответствовать схеме именно этой машины; не выбирать по году или форме колодки."
        ural(v) && v.model in ural53622 ->
            "Только Урал ${ural53622.getValue(v.model)} с ЯМЗ-53622-10. Сверьте исполнение по табличке. "+
            "По схеме шасси подтвердите диагностическую сеть J1939, вывод на 6/14 CDP+, кабель и одну скорость. "+
            "Если данные неизвестны или отличаются, отмените опрос. Ответ блока не подтверждён."
        ural(v) -> "Только исполнение Урал с ЯМЗ-536 семейства ЯМЗ-530. Проверьте по схеме конкретного шасси, что диагностический J1939 выведен на 6/14; проверьте скорость и переходник. Не распространять на другие двигатели и старые колодки."
        else -> null
    }
}
