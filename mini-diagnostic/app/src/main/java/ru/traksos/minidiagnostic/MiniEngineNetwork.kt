package ru.traksos.minidiagnostic

/** Selection windows, not production years. Require the exact equipment AND
 * a chassis diagram. An engine family alone does not establish a DLC or DM1. */
internal object MiniEngineNetwork {
    private val low=CdpJ1939Route.CAN_6_14_250
    private val high=CdpJ1939Route.CAN_6_14_500
    data class Variant(val make:String,val model:String,val years:IntRange,val equipment:String,
                       val typeOne:Boolean=false,val series651:Boolean=false){
        val routes get()=if(typeOne)listOf(low) else listOf(low,high)
        val note get()="Только "+make+" "+model+" · "+equipment+". "+
            (if(typeOne)"Подтвердите чёрный Deutsch 9 Type I, J1939 двигателя 250 кбит/с на C/D и переходник C→6, D→14 CDP+. Не использовать прямой OBD или линии 12/13."
             else "Подтвердите по схеме именно диагностический J1939 двигателя на 6H/14L, прямой кабель и одну скорость. Если на этой паре ABS, ISO CAN или неизвестная сеть, отмените чтение.")+
            (if(!typeOne && !series651)" В схеме ЯМЗ-530 контакт 7 служит для K-line, не для CAN." else "")+
            " Сверьте питание и массы до подключения. Без подтверждения не подключайте адаптер."
    }
    val entries=buildList {
        // https://auto-scaner.com/kamaz.html (round connector 2)
        // https://sillan.kz/upload/iblock/27b/ay6cbfhcnwt0e4t12v906vazfzkg30h8.pdf#page=11
        // https://commotor.ru/catalog/dvigatel-6isbe-185-360-l-s
        for(m in listOf("4308","43253","43255","65115","65116","65117"))
            add(Variant("КамАЗ",m,2008..2026,"Cummins 6ISBe, ЭБУ CM2150C, Евро-3/4",true))
        // https://www.vk-sto.by/DOC/MAZ/instr_diag_yamz5340-536.pdf#page=9
        // https://abespb.ru/upload/iblock/f31/pqjuo4eqo3ivjcjem3k8skrdktdqeruu.pdf#page=6
        // https://uzst.ru/tech/avtomobili-maz/shassi-maz/shassi-maz-5340b3
        // https://uzst.ru/tech/avtomobili-maz/shassi-maz/shassi-maz-5340b5
        // https://av-grad.ru/catalog/4x2-42/maz-5340v2-427-000
        // https://orelmaz.ru/images/img_user/1/5550-rukovodstvo-po-ekspluatatcii.pdf#page=7
        // https://mig-kama.ru/up/maz/19_6501b9.pdf#page=2
        // https://yug.maz-rus.com/catalog/products/maz-4371-1/
        // https://www.maz.ru/catalog/cargo/bortovye-gruzoviki/bortoviki-4x2/maz-4381c0/bortovoy-maz-4381c0/
        add(Variant("МАЗ","4371",2015..2026,"ЯМЗ-53445.10, исключая Weichai"))
        add(Variant("МАЗ","4381С0",2017..2026,"ЯМЗ-53423 с EGR"))
        for((m,e) in mapOf("5340В2" to "ЯМЗ-5363","5340В3" to "ЯМЗ-5361","5340В5" to "ЯМЗ-536",
                "5440В3" to "ЯМЗ-53611","5440В5" to "ЯМЗ-53601","6312В3" to "ЯМЗ-53611",
                "6312В5" to "ЯМЗ-53601","5550" to "5550В3-420-012, ЯМЗ-5361.10",
                "6501" to "6501В5, ЯМЗ-536.10"))
            add(Variant("МАЗ",m,2013..2026,e))
        // https://din76.ru/blog/yamz-530-novoe-pokolenie.html
        // Chassis and engine applications only. Verify the service DLC separately.
        add(Variant("МАЗ","5363В5",2013..2026,"ЯМЗ-536 или ЯМЗ-53601. Сверьте индекс двигателя по табличке"))
        add(Variant("МАЗ","5363В3",2013..2026,"ЯМЗ-5361 или ЯМЗ-53611. Сверьте индекс двигателя по табличке"))
        add(Variant("МАЗ","5363В2",2013..2026,"ЯМЗ-5363 или ЯМЗ-53631. Сверьте индекс двигателя по табличке"))
        add(Variant("МАЗ","5550В5",2013..2026,"ЯМЗ-536 или ЯМЗ-53601. Сверьте индекс двигателя по табличке"))
        add(Variant("МАЗ","5550В3",2013..2026,"ЯМЗ-5361 или ЯМЗ-53611. Сверьте индекс двигателя по табличке"))
        add(Variant("МАЗ","5550В2",2013..2026,"ЯМЗ-5363 или ЯМЗ-53631. Сверьте индекс двигателя по табличке"))
        add(Variant("МАЗ","6501В5",2013..2026,"ЯМЗ-536 или ЯМЗ-53601. Сверьте индекс двигателя по табличке"))
        add(Variant("Урал","4320-74",2016..2026,"ЯМЗ-53602. Сверьте индекс двигателя по табличке"))
        add(Variant("Урал","44202-74",2016..2026,"ЯМЗ-53602. Сверьте индекс двигателя по табличке"))
        add(Variant("Урал","55571-74Г38",2016..2026,"ЯМЗ-53602. Сверьте индекс двигателя по табличке"))
        add(Variant("Урал","5557-74М28",2016..2026,"ЯМЗ-53602. Сверьте индекс двигателя по табличке"))
        // MAZ 5440В9–3902002 РЭ, vehicle tables and fig 3.2.1 (PDF p.31).
        // https://delzap.ru/netcat_files/userfiles/6430V7_6430V9_5440V3_5440V5.pdf#page=31
        // DLC pins only. Neither bitrate nor DM1 support follows from this drawing.
        for(chassis in listOf("5340","5440","6312","6430")){
            for((suffix,engine) in listOf("В7" to "ЯМЗ-6511","В9" to "ЯМЗ-651")){
                add(Variant("МАЗ",chassis+suffix,2013..2026,
                    "$engine · Bosch EDC7. В руководстве подтверждены контакты CAN. "+
                    "Скорость и поддержку J1939 на этом шасси проверьте отдельно. Ответы блоков не подтверждены",
                    series651=true))
            }
        }
        // https://gazauto.com.ph/wp-content/uploads/2021/04/GAZon_NEXT_A4_eng_2020_09_ud.pdf#page=11
        // https://www.avtogaz.ru/models/gazon-next/8.7-universal/specifications/
        // https://www.avtogaz.ru/models/gazon-next/10/specifications/
        // https://yarmotor.com/engines-yamz/534/53443-a42/
        for(m in listOf("ГАЗон NEXT","ГАЗон NEXT 8.7"))
            add(Variant("ГАЗ",m,2014..2026,"дизель ЯМЗ-53441 или ЯМЗ-53443"))
        add(Variant("ГАЗ","ГАЗон NEXT 10",2018..2026,"дизель ЯМЗ-53445"))
        add(Variant("ГАЗ","Садко NEXT",2019..2026,"ЯМЗ-53443-А42"))
    }
    private val index=entries.associateBy{it.make to it.model}
    fun find(v:MiniSelectedRead)=index[v.make to v.model]?.takeIf{v.system==null && v.year in it.years}
    fun offer(v:MiniSelectedRead)=find(v)?.let{
        MiniSelectedSae.Offer(it.routes,it.note,when{it.typeOne->"CM2150C_TYPE1";it.series651->"YMZ651_DLC";else->"YMZ530_DLC"})
    }
}
