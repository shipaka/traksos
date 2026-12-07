package ru.traksos.minidiagnostic

// Component description GF54.21-W-5005H (2015) and SI54.21-W-0040A.
// An exact hardware number identifies this historical variant; not proof of fitment or live support.
internal object MercedesPsmHardwareReference {
    data class Hardware(val part:String,val software:String,val diagnosisVersion:Int,val bodyCan:String,val reduced:Boolean)
    val entries=listOf(
        Hardware("A0004462746","A0004481046",8,"ISO 11992",false),
        Hardware("A0004462846","A0004481046",8,"ISO 11898",false),
        Hardware("A0004462946","A0004481346",8,"ISO 11992",false),
        Hardware("A0004463046","A0004481346",8,"ISO 11898",false),
        Hardware("A0004463146","A0004481446",9,"ISO 11992",false),
        Hardware("A0004463246","A0004481446",9,"ISO 11898",false),
        Hardware("A0004463346","A0004481546",10,"ISO 11992",false),
        Hardware("A0004463446","A0004481546",10,"ISO 11898",false),
        Hardware("A0004463546","A0004481546",10,"ISO 11992",true),
        Hardware("A0004463646","A0004481646",11,"ISO 11992",false),
        Hardware("A0004463746","A0004481646",11,"ISO 11898",false),
        Hardware("A0004463846","A0004481646",11,"ISO 11992",true)
    )
    fun lookup(part:String)=entries.singleOrNull{it.part==part.trim().uppercase(java.util.Locale.ROOT).replace(" ","")}
    fun absentPin(connector:String,pin:Int)=when(connector) {
        "X1.18"->pin in 4..9 || pin in 16..18
        "X4.18"->pin in 7..11 || pin==15
        else->false
    }
    val guidance=listOf(
        "A22 расположен в электронном отсеке со стороны пассажира (GF54.21-W-5005H). CAN 3 — рама, CAN 7 — интерфейс прицепа PSM, CAN 8 — кузовное оборудование PSM.",
        "У сокращённых A 000 446 35 46 и A 000 446 38 46 нет внутренних соединений X1.18/4–9, /16–18 и X4.18/7–11, /15. Наличие контакта снаружи не означает работающую цепь. Проверить точный номер блока.",
        "Перед поиском повреждения жгута проверить совместимость набора параметров и аппаратной версии. Неподдерживаемые функции могут быть причиной DTC; не активировать их принудительно."
    )
    val measurements=listOf(
        "По SI54.21-W-0040A кузовной CAN полной версии A0004463346 — 24 В low-speed ISO 11992; A0004463446 — 5 В high-speed ISO 11898. Это обозначения уровня сети, не разрешение подавать питание на сигнальные провода.",
        "Если штатно настроен интерфейс кузовного оборудования SCA/SSAM X7.18: сигнал оборотов X7.18/5, f=k×n/60, длительность импульса 400 мкс; сигнал скорости X7.18/8, f=8×v/3,6, длительность 2 мс. При k=1 и n=600 об/мин ожидается 10 Гц; при v=36 км/ч — 80 Гц. Только для описанной конфигурации, не менять параметризацию ради измерения."
    )
    val materials=listOf(MiniRepairMaterial("WIS · A22, расположение и версии ЭБУ","https://emdi.app/en-us/documents/gf5421w5005h"),MiniRepairMaterial("WIS · аппаратно сокращённая версия PSM","https://emdi.app/en/documents/si5421w0040a"))
}
