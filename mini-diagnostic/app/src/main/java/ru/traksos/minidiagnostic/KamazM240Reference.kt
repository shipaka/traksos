package ru.traksos.minidiagnostic

// Small independently transcribed factual cross-reference, not an ECU fingerprint.
// Source: https://abit.spb.ru/files/m240_code.pdf, AEC 07.05.119, 2018-04-11, pp. 1–2.
// Apply only after manual confirmation of matching documentation/revision.
data class M240DtcReference(val spn:Int,val fmi:Int,val pCode:String,val label:String,val page:Int)
object KamazM240Reference {
    val entries = listOf(
        M240DtcReference(94,1,"P008A","Недостаточное давление подачи топлива",1),
        M240DtcReference(94,0,"P008B","Избыточное давление подачи топлива",1),
        M240DtcReference(106,4,"P0107","Датчик давления наддува: низкий сигнал",1),
        M240DtcReference(106,3,"P0108","Датчик давления наддува: высокий сигнал",1),
        M240DtcReference(190,4,"P0337","ДПКВ: сигнал ниже допустимого",1),
        M240DtcReference(723,4,"P0342","ДПРВ: сигнал ниже допустимого",1),
        M240DtcReference(523613,7,"P1011","Нарушение управления давлением Common Rail",2),
        M240DtcReference(523470,11,"P1110","Сбой клапана разгрузки топливной рампы",2),
        M240DtcReference(520224,12,"P0603","Сбой проверки памяти EEPROM ЭБУ",2),
        M240DtcReference(520223,11,"P0610","Нештатный перезапуск контроллера",2)
    )
    fun lookup(spn:Int,fmi:Int):M240DtcReference? = entries.singleOrNull { it.spn==spn && it.fmi==fmi }
}
