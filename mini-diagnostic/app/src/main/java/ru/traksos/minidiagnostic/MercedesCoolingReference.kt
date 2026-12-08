package ru.traksos.minidiagnostic

// Source-specific cooling component guidance. Never infer live commands, connector pins or fitment.
internal object MercedesCoolingReference {
    private const val BASE="https://emdi.app/en/documents/"
    private val fan=MiniRepairMaterial("GF20.40-W-2002H · вискомуфта, W20.40-1154-06/1155-81",BASE+"gf2040w2002h")
    private val mcm=MiniRepairMaterial("GF07.08-W-4110H · управление охлаждением OM470/471/473",BASE+"gf0708w4110h")
    private val early=MiniRepairMaterial("GF07.16-W-0003H · MCM, обозначение Y631",BASE+"gf0716w0003h")
    private val md=MiniRepairMaterial("GF07.16-W-2022MD · OM936, вентилятор при работе КОМ",BASE+"gf0716w2022md")
    private val mdf=MiniRepairMaterial("GF07.16-W-2021MDF · OM936, поколение 5",BASE+"gf0716w2021mdf")
    private val shutterH=MiniRepairMaterial("GF20.40-W-5010H · ранние жалюзи A54/A55",BASE+"gf2040w5010h")
    private val shutterF=MiniRepairMaterial("GF20.40-W-5010F · жалюзи A54 поколения 5",BASE+"gf2040w5010f")
    private val repairIndex=MiniRepairMaterial("WIS · перечень документов вентилятора BM963", "https://emdi.app/en/series/963/topics/1/20/40")
    private val pumpIndex=MiniRepairMaterial("WIS · перечень документов охлаждения BM963","https://emdi.app/en/series/963/topics/1/20/0")

    val fanCodes=setOf("2F0403","2F0404","2F0405","670602","870203","870204","870205","D1030E")
    val pumpCodes=setOf("17F0E3","17F0E4","17F0E5")
    val shutterCodes=setOf("38F3F3","39F3F3","3AF3EC","4FF3E2","44F3EC","56F3E2","49F3EC","4DF3EC","4AF3EE","4BF3E3","4BF3E4","4CF3EE","4EF3E2","4EFDE3","4FFDE3","50F3EC","54F3EC","51F3EE","52F3E3","52F3E4","53F3EE","55F3E2","57F3EC","CE040C","CE0413")

    data class Shutter(val controllers:String,val bus:String,val converter:String,val motorNominalV:Int,val location:String,val material:MiniRepairMaterial)

    fun shutter(series:Int,options:Set<String>):Shutter? {
        if("M7K" !in options)return null
        val old=when(series){963->setOf("V2A","V2E");964->setOf("V2I","V3K");else->return null}
        val modern=if(series==963)setOf("V2B","V2F")else setOf("V2J","V3L")
        val gen=options.intersect(setOf("V2A","V2E","V2I","V3K","V2B","V2F","V2J","V3L")).singleOrNull()?:return null
        return when(gen){
            in old->Shutter("A54/A55","LIN 5","24/14 В по обозначению WIS; двигатель номинально 12 В",12,"За облицовкой радиатора",shutterH)
            in modern->Shutter("A54","LIN 17 (ASAM LIN 3)","24/12 В",12,"За передней ступенью",shutterF)
            else->null
        }
    }

    // The WIS procedure index is not proof of actual procedure content or fastener values.
    fun fanRemovalDocument(series:Int,engine:String,frontIntake:Boolean?):String? {
        if(series!=963&&series!=964)return null
        return when(engine){
            "470.9","471.9"->when(frontIntake){true->"AR20.40-W-5614HA";false->"AR20.40-W-5614H";null->null}
            "473.9"->if(frontIntake==false)"AR20.40-W-5614H" else null
            "936.9"->"AR20.40-W-5614MD"
            "460.9"->"AR20.40-W-5614O"
            else->null
        }
    }

    fun supplement(row:TruckBulletinCode,card:MiniRepairReference):MiniRepairReference {
        val checks=mutableListOf<String>()
        val values=mutableListOf<String>()
        val docs=mutableListOf<MiniRepairMaterial>()
        when {
            row.family==BulletinFamily.MB_MP4_MCM && row.code in fanCodes -> {
                checks+="Подтвердить тип муфты. GF20.40-W-2002H для BM963/964 описывает вискомуфту между двигателем и крыльчаткой, клапан Y616 и датчик оборотов Y616 b1. Не приближаться к крыльчатке; перед осмотром исключить запуск."
                checks+="Для описанной муфты отсутствие управления соответствует максимальному охлаждению. Постоянно высокие обороты могут быть следствием электрической неисправности, а не только механического заклинивания; не отключать защиту для проверки."
                checks+="Сопоставить команду PWM, фактические обороты вентилятора, температуру ОЖ, масла и наддува. Учитывать нагрузку и вторичный водяной ретардер B3H, если установлен. Для OM936 отдельный источник, не переносить код автоматически."
                if(row.code in setOf("670602","D1030E"))checks+="Проверить правдоподобие сигнала Y616 b1 и передаточное отношение привода; обороты вентилятора не обязаны равняться оборотам двигателя."
                else checks+="После обесточивания проверить подтверждённую цепь Y616, разъёмы и крепление кабельной опоры. Не подавать 24 В на неизвестные контакты."
                values+="GF20.40-W-2002H: тепловая защита муфты примерно от 2200 об/мин двигателя без повышающего привода, 1850 об/мин с ним. Не пороги включения вентилятора и не инструкция раскручивать двигатель."
                values+="PWM и обратная связь оборотов; распиновка, частота и допустимое сопротивление по исполнению."
                docs+=listOf(fan,mcm,md,mdf,repairIndex)
            }
            row.family==BulletinFamily.MB_MP4_MCM && row.code in pumpCodes -> {
                checks+="Подтвердить регулируемый насос ОЖ M7T и конкретную редакцию схемы. GF07.08-W-4110H (2019) называет клапан Y644, GF07.16-W-0003H использует Y631; не считать обозначения взаимозаменяемыми без идентификации."
                checks+="При перегреве остановиться безопасно. После охлаждения проверить уровень и утечки, привод насоса, проводку и связанные ошибки. Не открывать горячую систему."
                values+="Запрос и фактические обороты насоса, температура ОЖ, обороты двигателя, состояние компрессора и ретардера B3H (если установлен). Электрические пределы по VIN."
                docs+=listOf(mcm,early,pumpIndex)
            }
            row.family==BulletinFamily.MB_WIS_CPC_2012 && row.code in shutterCodes -> {
                checks+="Сверить опцию M7K и раннее исполнение A54/A55 за облицовкой радиатора, LIN 5. Проверить загрязнение, повреждение ламелей и механические препятствия только при безопасно остановленном автомобиле."
                checks+="В раннем WIS преобразователи названы 24/14 В, двигатели номинально 12 В; это не подтверждённый допуск напряжения на контакте. Не подавать питание напрямую на мотор или LIN."
                checks+="Поколение 5 имеет отдельное описание A54 за передней ступенью, 24/12 В и LIN 17 (ASAM LIN 3). Не применять к нему старый CPC DTC автоматически."
                values+="Статус запроса, доступность A54/A55, питание преобразователя и фактическое движение ламелей по штатной диагностике. Номера пинов и пределы по VIN."
                docs+=listOf(shutterH,shutterF)
            }
            else->return card
        }
        return card.copy(checks=card.checks+checks,measurements=card.measurements+values,
            materials=(card.materials+docs).distinctBy{it.url})
    }
}
