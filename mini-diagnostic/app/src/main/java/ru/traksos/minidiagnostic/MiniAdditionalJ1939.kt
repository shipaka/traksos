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
    fun confirmation(v:MiniSelectedRead):String?=if(gazel(v))
        "Только ГАЗель NEXT с Cummins ISF 2.8 и проверенным диагностическим J1939 на 6/14. Скорость 250 или 500 должна соответствовать схеме именно этой машины; не выбирать по году или форме колодки." else null
}
