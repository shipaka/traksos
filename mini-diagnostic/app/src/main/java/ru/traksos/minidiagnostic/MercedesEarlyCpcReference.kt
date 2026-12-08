package ru.traksos.minidiagnostic

// Text-checked historical training, not a connector-face illustration.
// CPC (08/05) is not FR with an extra six wires; never infer a complete mapping.
internal object MercedesEarlyCpcReference {
    private const val TRAINING="https://pdfcoffee.com/manual-kaufmann-electronica-mr-fr-4-pdf-free.html"
    private const val AXOR="https://id.scribd.com/document/617245727/04-01-3-Electrical-Vehicle-MB-New-AXOR-Overview"
    private const val INDEX="https://emdi.app/en/series/958/topics/1/30/35"
    data class Edition(val id:String,val description:String)
    val editions=listOf(
        Edition("FR","FR: X1/X2/X3/X4 = 18/18/15/18"),
        Edition("CPC_2005","CPC, учебный документ 08/05: 18/18/21/18; FDOK ZX1; наименование FR в диагностике сохранено")
    )
    fun identify(counts:List<Int>,fdok:Set<String>):Edition?=when{
        counts==listOf(18,18,21,18)&&"ZX1" in fdok->editions[1]
        counts==listOf(18,18,15,18)&&"ZX1" !in fdok->editions[0]
        else->null
    }
    data class Diagram(val scope:String,val documents:List<String>)
    val diagrams=listOf(
        Diagram("BM958.0 MS3, без MS5",listOf("pe3035b200297tj","pe3035b200297ti","pe3035b2002tj","pe3035b2002ti")),
        Diagram("BM958.4 до 020861",listOf("pe3035b200297tg","pe3035b200297th","pe3035b2002tg","pe3035b2002th")),
        Diagram("BM958.0/1 #H от 063100, GT5 и MS5, без MS3",listOf("pe3035b200297ta","pe3035b200297tb","pe3035b2002ta","pe3035b2002tb")),
        Diagram("BM958.2/4 032042–042557",listOf("pe3035b200197tai","pe3035b200197taj","pe3035b200197tak","pe3035b200197tal")),
        Diagram("BM958.2/4 042558–065562",listOf("pe3035b200197tam","pe3035b200197tan","pe3035b200197tao","pe3035b200197tap")),
        Diagram("BM958.2/4 от 065563",listOf("pe3035b200197taq","pe3035b200197tar","pe3035b200197tas","pe3035b200197tat"))
    )
    data class Charging(val ecu:String,val code:String,val meaning:String,val check:String)
    val charging=listOf(
        Charging("CPC","1120","D+ замкнут на плюс батареи","Проверить наличие постороннего напряжения в изолированной цепи D+, сравнить состояние зарядки и сигнал CPC; не заменять генератор до локализации."),
        Charging("CPC","1125","Недостоверный сигнал D+, обрыв или замыкание на массу","В учебном тексте конфликт X4.18/3 и X4/13. Не проверять конкретный контакт до сверки схемы. Сравнить B+ генератора, D+ и состояние индикации."),
        Charging("CPC","3031","Повышенное напряжение KL30","Проверить реальное напряжение на батарее и CPC, регулятор, контакты и связанные коды MR/INS; не отключать АКБ при работающем двигателе."),
        Charging("CPC","3032","Пониженное напряжение KL30","Проверить заряд батарей, падение напряжения плюсовой и массовой цепей под нагрузкой, состояние генератора и проводки."),
        Charging("MR","7542","Повышенное напряжение АКБ","Сравнить показание MR с измерением на батарее и питании ЭБУ; проверить заряд и общую причину с CPC/INS."),
        Charging("MR","7543","Пониженное напряжение АКБ","Сохранить данные прокрутки, сравнить питание MR и батареи, проверить соединения и аккумуляторы."),
        Charging("INS","1941","Повышенное напряжение KL30","Сопоставить напряжение приборной панели с батареей, CPC и MR; проверить регулятор и соединения."),
        Charging("INS","1942","Пониженное напряжение KL30","Сопоставить питание INS с батареей и смежными блоками; локализовать общую просадку или отдельную питающую цепь.")
    )
    fun chargingCard(edition:String?,ecu:String,code:String)=
        if(edition=="NEW_AXOR_RUN_TRAINING")charging.singleOrNull{it.ecu==ecu&&it.code==code}else null
    val changeNote="CPC 2005: X3 увеличен до 21 контакта, изменены жгуты и номера параметров. Совпадающее имя FR в диагностике не доказывает аппаратную совместимость. Замена только по VIN, номеру и версии; старый FR не заменять CPC по одной таблице. В текстовом извлечении таблицы перехода pp87 столбцы перемешаны; полную распиновку по нему не восстанавливать."
    val chargingNote="Только учебное исполнение New Axor RUN: G6/1 — W, в тексте связан с CPC X4/11; G6/2 — D+, в описании цепи X4/13, но DTC 1125 указывает X4/3; G6/3 — зажигание, CPC X2/3. G6/4 физически связан с цепью MR/стартера, функция в рассматриваемом обмене не установлена. Спорные контакты не использовать для измерений до подтверждения WIS."
    fun supplement(row:TruckBulletinCode,card:MiniRepairReference):MiniRepairReference{
        if(row.family!=BulletinFamily.MB_LEGACY_FR)return card
        val checks=mutableListOf(changeNote)
        val links=mutableListOf(MiniRepairMaterial("Global Training 08/05 · FR/CPC, стр. 82–87",TRAINING))
        if(row.code in setOf("1120","1125","3031","3032")){
            val c=chargingCard("NEW_AXOR_RUN_TRAINING","CPC",row.code)!!
            checks+="Отдельная учебная версия New Axor RUN CPC: "+c.meaning+". "+c.check
            checks+=chargingNote
            links+=MiniRepairMaterial("New Axor RUN · система зарядки",AXOR)
        }
        links+=MiniRepairMaterial("WIS BM958 · отдельные редакции FR/CPC (не Axor BM940–944)",INDEX)
        return card.copy(checks=card.checks+checks,materials=(card.materials+links).distinctBy{it.url})
    }
}
