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
    // Factory rows 18–24, 40–45, 59–64, 70–76, 90–95. X denotes one digit.
    // NEXT chassis and engine, not evidence of DLC wiring:
    // https://uzst.ru/tech/shassi/shassi-ural-next/shassi-ural-next-5557
    // https://utc74.ru/catalog/sedelnye-tyagachi/sedelnyy-tyagach-ural-next-44202-5311-74e5
    private val uralEquipment=buildMap {
        for(m in listOf("5557","55571")){
            put(m,"ЯМЗ-53622-10 ($m-1XXX-70, $m-5XXX-70, $m-1XXX-78, $m-4XXX-78) или "+
                "ЯМЗ-53642-10 ($m-1XXX-80, $m-4XXX-80)")
        }
        put("44202","ЯМЗ-53622-10 (44202-0XXX-71, 44202-0XXX-70, 44202-0XXX-79, 44202-0XXX-78, 44202-3XXX-79, 44202-3XXX-78) или "+
            "ЯМЗ-53642-10 (44202-0XXX-81, 44202-0XXX-80, 44202-3XXX-81, 44202-4XXX-80)")
        put("43206","ЯМЗ-53622-10 (43206-0XXX-71A04, 43206-1XXX-71A04, 43206-3XXX-79, 43206-4XXX-79)")
        put("5557 Next","ЯМЗ-53623-10 (5557-6151-72Е5, 5557-6152-72Е5М28, 5557-6152-72Е5Г38) или "+
            "ЯМЗ-53613-10 (5557-6151-74Е5А42)")
        put("44202 Next","ЯМЗ-53613-10 (44202-5311-74Е5)")
    }
    fun ural(v:MiniSelectedRead)=v.system==null && v.make=="Урал" && when(v.model){
        "4320","4320М","4320 Next","Next" -> v.year in 2014..2026
        in uralEquipment -> v.year in 2016..2026
        else -> false
    }
    fun requiresConfirmedDirect(v:MiniSelectedRead)=gazel(v)||ural(v)
    fun confirmation(v:MiniSelectedRead):String?=when{
        gazel(v) -> "Только ГАЗель NEXT с Cummins ISF 2.8 и проверенным диагностическим J1939 на 6/14. Скорость 250 или 500 должна соответствовать схеме именно этой машины; не выбирать по году или форме колодки."
        ural(v) && v.model in uralEquipment ->
            "Только Урал ${uralEquipment.getValue(v.model)}. Сверьте шасси и двигатель по табличке. До подключения проверьте питание и массы. "+
            "По схеме шасси подтвердите диагностическую сеть J1939, вывод на 6/14 CDP+, кабель и одну скорость. "+
            "Если данные неизвестны или отличаются, отмените опрос. Ответ блока не подтверждён."
        ural(v) -> "Только исполнение Урал с ЯМЗ-536 семейства ЯМЗ-530. Проверьте по схеме конкретного шасси, что диагностический J1939 выведен на 6/14; проверьте скорость и переходник. Не распространять на другие двигатели и старые колодки."
        else -> null
    }
}
