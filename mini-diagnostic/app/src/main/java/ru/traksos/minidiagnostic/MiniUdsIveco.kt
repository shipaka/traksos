package ru.traksos.minidiagnostic

/**
 * One 2021 Daily 70C21, F1C 3.0, OBD via WiCAN, ISO 15765-4 29/500.
 * Physical 22 only, not evidence for UDS 19, CDP+ or other model years.
 * https://github.com/meatpiHQ/wican-fw/issues/1131 (verified signals and filters)
 * https://docs.meatpi.com/wican-obd/hardware/pinout/
 * Use an observed DID as a presence probe. Do not log the measurement or
 * promote it to an ECU identifier. The 2229731 probe fits one frame (3 + 4 bytes). Longer BCM replies require ISO-TP flow control.
 */
internal enum class MiniDailyProbe(val address:String,val label:String,val did:Int,val bytes:Int){
    ENGINE("00","Двигатель F1C",0xA523,2),
    STEERING("13","Рулевое управление",0x5216,2),
    CLUSTER("17","Панель приборов",0x1014,1),
    CLIMATE("19","Климат",0x026B,1),
    BODY("21","Кузовная электроника BCM",0x2973,4);

    companion object {
        val group by lazy {
            MiniUdsGroup("IVECO_DAILY_70C21","IVECO · Daily 70C21 · 3.0 F1C · 2021",
                "Только Daily 70C21 2021 года с 3.0 F1C. Сверьте прямой кабель OBD-16 и CAN на 6/14, "+
                    "500 кбит/с. Включите зажигание. На одном шасси получены ответы на чтение параметров. "+
                    "Mini пробует читать ошибки только после ответа на запрос своего параметра. "+
                    "Шлюз может ограничивать доступ. Длинные ответы BCM требуют управления потоком ISO-TP.",
                entries.map{MiniUdsTarget(it.address,it.label,"FA",daily=it)})
        }
    }
}
