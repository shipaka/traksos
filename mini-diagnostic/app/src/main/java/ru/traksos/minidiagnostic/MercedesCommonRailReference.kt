package ru.traksos.minidiagnostic

// Existing MCM display-code repair enrichment. Not a wire protocol or test routine.
internal object MercedesCommonRailReference {
    private const val BASE="https://emdi.app/en-us/documents/"
    private val early=MiniRepairMaterial("GF47.00-W-0002H · ранний OM471",BASE+"gf4700w0002h")
    private val later=MiniRepairMaterial("GF47.00-W-0002HC · OM470/471/473",BASE+"gf4700w0002hc")
    private val metering=MiniRepairMaterial("GF07.05-W-6010H · Y642",BASE+"gf0705w6010h")
    private val limiter=MiniRepairMaterial("GF07.05-W-6011H · ограничитель давления",BASE+"gf0705w6011h")
    private val gen2=MiniRepairMaterial("SN00.00-W-0003A · OM471 второго поколения",BASE+"sn0000w0003a")
    private val dpf=MiniRepairMaterial("GF49.20-W-3011H · дизельный дозатор DPF",BASE+"gf4920w3011h")
    private val leak=MiniRepairMaterial("AR07.00-W-1506H · проверка герметичности низкого контура",BASE+"ar0700w1506h")
    private val diagram=MiniRepairMaterial("OV00.01-W-1909FA · указатель электрических компонентов",BASE+"ov0001w1909fa")

    val supplyCodes=setOf("5E0001","5E0002","5E0003","5E0004","5E000F","5E0010","61000F","AE0000","AE0002","AE0003","AE0004","AE0014")
    val railCodes=setOf("35040E","350405","350406","35041F","39F0E3","39F0E4","3AF0E4","3BF0E3","3BF0E4","3CF0E4","990B03","990B04","9D0002","9D0004","9D000A","9D0010","9D0012","A40000","A40002","A40003","A40004","A40005","A40014","A40015","A70207")
    val injectorCodes=setOf("8B0203","8B0204","8B020A","8B0205","8B0206","8B0207","8C0203","8C0204","8C020A","8C0205","8C0206","8C0207","8D0203","8D0204","8D020A","8D0205","8D0206","8D0207","8E0203","8E0204","8E0205","8E0206","8F0203","8F0204","8F020A","8F0205","8F0206","8F0207","900203","900204","90020A","900205","900206","900207","ED0A03","ED0A04","EE0A03","EE0A04")
    val dpfCodes=setOf("8F0D03","8F0D04","8F0D05","980D00","980D01","980D02","980D0E","9A0D03","9A0D04","9A0D05","ED0F00","ED0F0E")

    // Serial suffix selects the WIS fuel supply description, not a pressure calibration.
    fun supplyDocument(series:Int,engine:String,endNumber:Int?):String? {
        if(series!=963&&series!=964)return null
        return when(engine){
            "470.9","473.9"->"GF47.00-W-0002HC"
            "471.9"->if(endNumber==null||endNumber<0)null else if(endNumber<=32690)"GF47.00-W-0002H" else "GF47.00-W-0002HC"
            else->null
        }
    }

    data class DesignPressure(val railMaxBar:Int,val injectionMaxBar:Int,val source:MiniRepairMaterial)
    // The 2016 service introduction covers BM963, OM471.9, option M5B only.
    // These are design maxima, not target pressures at idle/start or relief-valve test values.
    fun secondGeneration(series:Int,engine:String,options:Set<String>):DesignPressure? =
        if(series==963&&engine=="471.9"&&"M5B" in options)DesignPressure(1160,2700,gen2) else null

    fun supplement(row:TruckBulletinCode,card:MiniRepairReference):MiniRepairReference {
        if(row.family!=BulletinFamily.MB_MP4_MCM)return card
        val checks=mutableListOf<String>()
        val values=mutableListOf<String>()
        val docs=mutableListOf<MiniRepairMaterial>()
        when(row.code){
            in supplyCodes->{
                checks+="Подтвердить двигатель и номер исполнения. Для OM471.9 раздел WIS меняется после номера 032690. B638 характеризует давление в модуле фильтра, B602 — температуру топлива; B622 относится к рампе."
                checks+="При недостаточной подаче сначала проверить уровень топлива, фильтр, воду, состояние соединений и низконапорный контур. При электрическом DTC сравнить показание с независимым измерением и проверить опорное питание, массу и сигнал по VIN."
                checks+="Проверка герметичности AR07.00-W-1506H выполняется специалистом на низком контуре с заводскими адаптерами; не подключать воздух или манометр непосредственно к высокому контуру."
                values+="В GF47.00-W-0002HC для показанного OM470.9 описано около 9 бар подачи. Это описание принципа работы, не универсальная норма запуска или холостого хода."
                values+="BE47.00-N-1001-01F: для указанной процедуры OM470.9/471.9/473.9 BM963/964 контроль падения давления 0,1 бар за 30 минут при испытательном давлении около 5 бар. Только со штатной оснасткой и по процедуре, не рабочее давление."
                docs+=listOf(early,later,leak)
            }
            in railCodes->{
                checks+="Разделить реальное отклонение давления рампы B622, недостаточную подачу B638, утечки и электрический отказ управления. Сопоставить заданное и фактическое давление и условия появления ошибки."
                checks+="Y642 установлен на ТНВД, дозирует подачу топлива к насосным секциям по PWM от MCM. Y634 в указателе обозначен отдельно; не считать эти клапаны взаимозаменяемыми. Для 9D0004 сохранить противоречивое описание источника и сверить точный блок."
                checks+="Ограничительный клапан на конце рампы является защитным элементом; его открытие может вызвать аварийный режим. Проверка обратного слива — только по штатной процедуре, не заглушать клапан."
                values+="GF47.00-W-0002H описывает ранний OM471.9: около 900 бар в рампе, защитный клапан около 1100 бар. Не переносить на второе поколение без проверки."
                values+="SN00.00-W-0003A для OM471.9 BM963 с M5B: максимальное давление рампы 1160 бар, впрыска 2700 бар. Это конструктивные максимумы. Значение 1100 бар из общей редакции GF не использовать для проверки этого исполнения без подтверждения."
                docs+=listOf(early,later,metering,limiter,gen2,diagram)
            }
            in injectorCodes->{
                val cylinder=when(row.code.take(2)){"8B"->"1 / Y608";"8C"->"2 / Y609";"8D"->"3 / Y610";"8E"->"4 / Y611";"8F"->"5 / Y612";"90"->"6 / Y613";"ED"->"1–3 / общая цепь";"EE"->"4–6 / общая цепь";else->""}
                checks+="Область проверки: цилиндр "+cylinder+". Для описанной системы X-Pulse различать управление иглой и усилителем давления. Проверить соответствующий жгут, связанные DTC, коррекцию и баланс цилиндров; не заменять форсунку по одному коду."
                checks+="При кодах общей цепи нескольких цилиндров сначала проверить общий провод по VIN и разъёмы, не объявлять все форсунки неисправными. Не подключать лампу-пробник или питание напрямую к выходу MCM."
                values+="Для M5B OM471.9 BM963 максимумы рампы и впрыска различаются: 1160 и 2700 бар. Учитывать режим регенерации: асимметричная подача топлива может быть штатной. Нормы тока, сопротивления и коррекции по исполнению."
                docs+=listOf(early,later,gen2)
            }
            in dpfCodes->{
                checks+="Только для подтверждённого Euro VI исполнения OM470.9/471.9/473.9 BM963/964 с дизельным дозатором DPF. Это отдельная низконапорная ветвь, не рампа и не насос AdBlue."
                checks+="B626 контролирует входное давление, B625 — выходное; Y629 разрешает подачу, Y628 дозирует топливо к форсунке выхлопа. Проверить оба сигнала, утечки, питание и связанные коды ACM/MCM. Не запускать принудительную регенерацию при утечке или неисправности подачи."
                values+="Сравнить давление до и после дозатора и штатные статусы запроса регенерации. Численные допуски и распиновки только по идентифицированному оборудованию."
                docs+=listOf(dpf,later)
            }
            else->return card
        }
        checks+="Высоконапорные трубки, рампу и форсунки не разъединять под давлением; не искать утечку рукой. При вмешательстве соблюдать процедуру снятия остаточного давления."
        return card.copy(checks=card.checks+checks,measurements=card.measurements+values,
            materials=(card.materials+docs).distinctBy{it.url})
    }
}
