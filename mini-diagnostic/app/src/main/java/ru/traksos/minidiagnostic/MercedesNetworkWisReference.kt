package ru.traksos.minidiagnostic

// Text-verified DTC identifiers, not verified connector images or OEM repair procedures.
internal object MercedesNetworkWisReference {
    private const val PDF="https://asesor.kaufmann.cl/uploads/multimedium/name/20570/MANUAL_CODIGOS_DE_FALLA_AROCS_EURO_5.pdf"
    private fun rows(family:BulletinFamily,page:Int,raw:String)=raw.trim().lines().flatMap { line ->
        val (codes,description)=line.split("|",limit=2)
        codes.split(" ").map { code ->
            require(code.matches(Regex("[0-9A-F]{6}")))
            TruckBulletinCode(family,code,description,PDF+"#page="+page)
        }
    }
    val entries:List<TruckBulletinCode> =
        rows(BulletinFamily.MB_WIS_CGW_BM963_964,82,"""
01FFFF|Нет CAN-связи с A7 SCA
0AFFFF|Нет CAN-связи с A15 RDF
0FFFFF|Нет CAN-связи с A26 CLCS
10FFFF|Нет CAN-связи с A18 EAPU
11FFFF|Нет CAN-связи с A43 MSF
13FFFF|Нет CAN-связи с A35 TPM
14FFFF|Нет CAN-связи с S1 EIS
18FFFF|Нет CAN-связи с A34 ASA
1AFFFF|Нет CAN-связи с A13 ITH
1DFFFF|Нет CAN-связи с A60 ACM
24FFFF|Нет CAN-связи с A14 IAC
27FFFF|Нет CAN-связи с A8 SCH
33FFFF|Нет CAN-связи с A40 SRS
5FFFFF|Нет CAN-связи с A72 камерой полосы
60FFFF|Нет CAN-связи с A33 BESO
62FFFF|Нет CAN-связи с A73 APS
63FFFF|Нет CAN-связи с A76 RPS
74020C|Внутренний сбой A2 CGW
77FFFF|Нет CAN-связи с A9 TCC
A80003|A2: перенапряжение
A80004|A2: низкое напряжение
C6FFFF|Нет CAN-связи с A22 PSM
C8FFFF|Нет CAN-связи с A53 VRDU
CCFFFF|Нет CAN-связи с A16 DCMD
CDFFFF|Нет CAN-связи с A17 DCMP
CEFFFF|Нет CAN-связи с P1 TCO
DDFFFF|CAN: таймаут A30 FleetBoard
E0FEFF|Нет CAN-связи с A3 CPC
E1FEFF|Нет CAN-связи с A4 MCM
E3FEFF|Нет CAN-связи с A5 TCM
EBFEFF|Нарушена CAN-связь с EBS или ABS
EFFEFF|Нарушена CAN-связь с RCM или CCM
F1FEFF|Нет CAN-связи с A56 IPPC
F3FEFF|Нет CAN-связи с B66 SAS
F6FCEE|CAN 10 диагностики: bus-off
F7FCEE|CAN 2 кабины: bus-off
F7FEFF|Нет CAN-связи с A1 ICUC
F8FCEE|CAN 9 телематики: bus-off
F9FEFF|Нет CAN-связи с A12b HVAC
FAFCEE|CAN 3 рамы: bus-off
FBFCEE|CAN 1 внешняя: bus-off
FDFEFF|Нет CAN-связи с A6 ATA
""") +
        rows(BulletinFamily.MB_WIS_VRDU_BM963_964,68,"""
00FBED|Высота установки камеры A72 не задана
01FFE9 01FFF3|CAN: нарушение связи A7 SCA
02FBFF|ABA2 отключена
03FBFF|Аппаратный сбой A53
04FBFF|Ошибка параметризации A53
05FBFF|Нарушение работы определения занятости сиденья
05FFE9 05FFF3|CAN: нарушение связи A2 CGW
0AFFE9 0AFFF3|CAN: нарушение связи A15 RDF
11F7E5|Клемма 30: обрыв
11FFE9 11FFF3|CAN: нарушение связи A43 MSF
12F7E3|Клемма 15: КЗ на плюс
12F7E5|Клемма 15: обрыв
27FFE9 27FFF3|CAN: нарушение связи A8 SCH
60FFE9 60FFF3|CAN: нарушение связи A33 BESO
7F0203 7F0209 7F020B|CAN 3 рамы: сбой
9E0000|A53: перенапряжение
9E0001|A53: низкое напряжение
CCFFE9 CCFFF3|CAN: нарушение связи A16 DCMD
CDFFE9 CDFFF3|CAN: нарушение связи A17 DCMP
CF0403 CF0409 CF040B|CAN 12 радара: сбой
E0FEE9 E0FEF3|CAN: нарушение связи A3 CPC
F3FEE9 F3FEF3|CAN: нарушение связи B66 SAS
F7FEE9 F7FEF3|CAN: нарушение связи A1 ICUC
F8FAEC|A53 VRDU неисправен
F9FAEC|A72 камера полосы неисправна
F9FAED|A72 камера полосы: нарушение юстировки
FAFAE3|Провод к A72: КЗ на плюс
FAFAE4|Провод к A72: КЗ на массу
FAFAE5|Провод к A72: обрыв
""") +
        rows(BulletinFamily.MB_WIS_VRDU_BM963_964,69,"""
FDFAE3|B51 динамик водителя: КЗ на плюс
FDFAE4|B51 динамик водителя: КЗ на массу
FDFAE5|B51 динамик водителя: обрыв
FEFAE3|B52 динамик пассажира: КЗ на плюс
FEFAE4|B52 динамик пассажира: КЗ на массу
FEFAE5|B52 динамик пассажира: обрыв
FFFAED|Ввод ABA2 в эксплуатацию не завершён
""") +
        rows(BulletinFamily.MB_WIS_BESO_BM963_964,72,"""
20F1EB 22F1E7 24F1E7 28F1E7|Внутренний сбой A33
30F1E3|Аварийный выключатель: КЗ на плюс
30F1E4|Аварийный выключатель: КЗ на массу
30F1E5|Аварийный выключатель: обрыв
31F1E3|A33.X3.16/3 — A7.X23.12/12: КЗ на плюс
31F1E4|A33.X3.16/3 — A7.X23.12/12: КЗ на массу
32F1E3|A33 не получает сообщения CAN
34F1E2|Клемма 15: КЗ на плюс
35F1E2|Клемма 15: обрыв или КЗ на массу
40F1E3|A33: перенапряжение
40F1E4|A33: низкое напряжение
42F1ED|CAN: неверное сообщение зажигания
""")
    private val busCodes=mapOf("F6FCEE" to "CAN 10 диагностики","F7FCEE" to "CAN 2 кабины","F8FCEE" to "CAN 9 телематики","FAFCEE" to "CAN 3 рамы","FBFCEE" to "CAN 1 внешняя")
    fun repair(row:TruckBulletinCode):MiniRepairReference? {
        val d=row.description
        fun has(vararg words:String)=words.any { d.contains(it,ignoreCase=true) }
        val checks=mutableListOf("Сохранить код, статус, VIN, номер блока и ПО. Сверить установленную конфигурацию с редакцией WIS.")
        val values=mutableListOf<String>()
        val links=mutableListOf(MiniRepairMaterial("WIS · таблица DTC",row.source),
            MiniRepairMaterial("Truck WIS · ремонт по VIN","https://service-info-int.mercedes-benz-trucks.com/eu/en/prd-xwis.html"))
        var wiring="Вид разъёмов, контакты, цвета и электрические допуски — по VIN. Не подавать питание на неизвестные контакты."
        val place=when(row.family){
            BulletinFamily.MB_WIS_CGW_BM963_964 -> {
                links+=MiniRepairMaterial("GF54.21-W-0009H · сети CGW и виртуальные блоки",PDF+"#page=81")
                val bus=busCodes[row.code]
                if(bus!=null){
                    checks+="Локализовать отказ именно в "+bus+". Проверить питание и массы узлов этой сети, состояние разъёмов, витую пару и топологию по VIN."
                    checks+="В этой редакции CGW содержит оконечные резисторы CAN 3, 9 и 10; не считать все пять шин одной цепью. Измерять сопротивление обесточенной сети по подтверждённой топологии."
                    values+="Доступность блоков, статус bus-off и форма сигналов CAN; сопротивление по схеме сети."
                }else if(has("CAN")){
                    checks+="Проверить присутствие указанного блока в комплектации, питание, массу и доступность его диагностики. Сравнить ошибки других узлов сети; отсутствие сообщения не доказывает неисправность передающего блока или A2."
                    checks+="При наличии Z3L проверить реальную архитектуру SSAM, а не искать отсутствующие раздельные A7/A8/A43."
                    values+="Состояние обмена, питание блока и связанные DTC."
                }else{
                    checks+="Проверить питание и массу A2 под нагрузкой, состояние сети, совместимость аппаратной версии и ПО до замены блока."
                    values+="Питание, статусы сети, конфигурация."
                }
                "A2 CGW / "+(bus?:d.substringBefore(":"))
            }
            BulletinFamily.MB_WIS_VRDU_BM963_964 -> {
                links+=MiniRepairMaterial("GF30.30-W-3112H · расположение и сигналы A53",PDF+"#page=67")
                checks+="Не полагаться на неисправные ABA/ACC или предупреждение о полосе. Не проверять автоматическое торможение опасным дорожным испытанием."
                when{
                    has("A72","камера","юстировки") -> {
                        checks+="Проверить состояние ветрового стекла, крепление камеры A72, высоту установки и кабель к A53. Видеоданные камеры передаются по LVDS: не применять к нему методы и нормы обычной CAN или 24 В."
                        checks+="Юстировку и параметризацию выполнять на оборудованном посту по WIS; не изменять положение камеры наугад."
                        values+="Высота установки, статус калибровки, доступность изображения и диагностика камеры."
                    }
                    has("занятости") -> {
                        checks+="Проверить штатные статусы сиденья и ремня. Не использовать перемычки или имитаторы и не измерять пиротехнические цепи."
                        values+="Статус занятости по штатной диагностике."
                    }
                    has("B51","B52","динамик") -> {
                        checks+="Проверить соответствующий динамик предупреждений и разъёмы по схеме; не считать отсутствие звука доказательством отказа всей системы."
                        values+="Команда предупреждения, штатная реакция и электрические параметры по детали."
                    }
                    has("CAN") -> {
                        checks+="Уточнить сеть CAN 3 рамы либо CAN 12 радара и доступность указанного блока. Проверить питание, массу и состояние проводки по схеме."
                        values+="Статус обмена и связанные коды; электрические нормы по топологии."
                    }
                    else -> {
                        checks+="Проверить питание, конфигурацию, условия разрешения ABA2 и связанные DTC. Ввод в эксплуатацию только штатной процедурой."
                        values+="Питание, статус функции и конфигурация."
                    }
                }
                "A53 в электронном отсеке со стороны пассажира / "+d.substringBefore(":")
            }
            BulletinFamily.MB_WIS_BESO_BM963_964 -> {
                links+=MiniRepairMaterial("GF54.25-W-6000H · расположение и функциональное описание BESO",PDF+"#page=70")
                checks+="При работах с ADR и аварийным отключением АКБ соблюдать требования изготовителя и допуск специалиста. Не обходить аварийный выключатель, не замыкать реле и не подавать питание на управляющие цепи."
                checks+="Проверить по VIN исполнение A33, S30/S31, питание и штатные диагностические статусы. Не имитировать аварийное отключение при работающем двигателе."
                if(row.code in setOf("31F1E3","31F1E4")){
                    wiring="DTC указывает A33.X3.16/3 — A7.X23.12/12. Это связь указанной редакции с SCA; не переносить на SSAM. Вид контактов и метод измерения подтвердить по VIN."
                    values+="GF54.25-W-6000H: штатный функциональный переход PWM 50% → 75% при запросе аварийного отключения, задержка реле 800 мс. Это описание алгоритма, не допуск и не инструкция по принудительному отключению."
                }else{
                    values+="Штатный статус выключателя, питание и сообщения CAN 1 по комплектации; проверка только по WIS."
                }
                "A33 BESO: под АКБ при стандартной задней части, при C7T — внутри левого лонжерона над задней осью"
            }
            else -> return null
        }
        // Do not suggest generic electrical tests for BESO safety circuits or occupancy-related circuits.
        if(row.family!=BulletinFamily.MB_WIS_BESO_BM963_964&&!has("занятости","A72")&&has("КЗ","обрыв"))checks+="Проверить подтверждённую цепь после безопасного обесточивания и отсоединения компонентов по WIS."
        return MiniRepairReference(row.family.scope+" Самостоятельная диагностическая ориентация, не заводская карта.",place,checks,values,wiring,links,false)
    }
}
