package ru.traksos.minidiagnostic

/** Sparse independent facts from commercial-vehicle manufacturer documentation.
 * This is a reference-only index. A scope is an explicit document scope,
 * never derived from make/model, an address, a received code or a year alone.
 * No runtime protocol selection, generic SPN override or repair instruction.
 */
internal object MiniCommercialEngineBulletinFacts {
    enum class Scope(val applicability: String) {
        ISB67_B101_NA("Cummins ISB6.7 CM2350 B101; США/Канада, грузовые автомобили; IK1201149"),
        ISB_B67_MV_DURASTAR_NA("Navistar MV/DuraStar, Cummins ISB/B6.7; США/Канада/Мексика; IK1201398 rev8"),
        X15_X114B_NA("Cummins X15 CM2350 X114B; США/Канада; IK1201433"),
        VOLVO_D11H_D16H_NA("Volvo VN/VHD/VAH, D11H/D16H; Северная Америка; FSB284-038"),
        VOLVO_VN_US_2015("Volvo VN; FSB261-037, до изменения августа 2015; Северная Америка"),
        VOLVO_US10_US20("Volvo Trucks US10–US20; RD17-005; Северная Америка"),
        ISUZU_4HK1_MEX_2020("Isuzu 4HK1, Euro V; документация '20 Model, Мексика; только конкретная конфигурация")
    }
    enum class System { SAE_SPN_FMI, OEM_PU }
    data class Fact(
        val scope: Scope, val system: System, val key: String, val labelRu: String,
        val source: String, val locator: String, val crossCode: String? = null
    )
    private const val BREATHER = "https://static.nhtsa.gov/odi/tsbs/2014/SB-10057798-4599.pdf#page=1"
    private const val DPF = "https://static.nhtsa.gov/odi/tsbs/2019/MC-10168695-0001.pdf#page=1"
    private const val X15 = "https://static.nhtsa.gov/odi/tsbs/2019/MC-10160957-0001.pdf#page=1"
    private const val THERMOSTAT = "https://static.nhtsa.gov/odi/tsbs/2012/MC-10126639-9999.pdf#page=1"
    private const val COOLANT = "https://static.nhtsa.gov/odi/tsbs/2015/SB-10058898-8844.pdf#page=1"
    private const val OIL = "https://static.nhtsa.gov/odi/tsbs/2020/MC-10173481-0001.pdf#page=1"
    private const val ISUZU = "https://www.isuzumex.com.mx/socioComercial/Manuales%2C%20Euro%20V/VL08%20D-Gr_4HK1_GExp_MEX/01_ENGINE_4HK1/1A%284HK1%29-Troubleshooting.pdf"
    private fun spn(scope: Scope, spn: Int, fmi: Int, label: String, source: String, locator: String, crossCode: String?=null) =
        Fact(scope, System.SAE_SPN_FMI, "$spn/$fmi", label, source, locator, crossCode)
    private fun isuzu(code: String, label: String, printedPage: String, pdfPage: Int) =
        Fact(Scope.ISUZU_4HK1_MEX_2020,System.OEM_PU,code,label,"$ISUZU#page=$pdfPage","4HK1 Troubleshooting, $printedPage")

    val entries = listOf(
        spn(Scope.ISB67_B101_NA,101,16,"Повышенное давление картерных газов; бюллетень отдельно отмечает возможность обмерзания вентиляции.",BREATHER,"IK1201149, p1","FC 555"),
        spn(Scope.ISB67_B101_NA,101,0,"Сильное превышение давления в картере; в холодных условиях возможен лед в вентиляции.",BREATHER,"IK1201149, p1","FC 556"),
        spn(Scope.ISB_B67_MV_DURASTAR_NA,5397,31,"Слишком частые циклы регенерации DPF.",DPF,"IK1201398 rev8, p1","FC 3375"),
        spn(Scope.ISB_B67_MV_DURASTAR_NA,5319,31,"Цикл регенерации фильтра не завершен.",DPF,"IK1201398 rev8, p1","FC 3376"),
        spn(Scope.ISB_B67_MV_DURASTAR_NA,3251,16,"Перепад давления на DPF выше допустимого диапазона.",DPF,"IK1201398 rev8, p1","FC 1921"),
        spn(Scope.ISB_B67_MV_DURASTAR_NA,3251,0,"Критическое превышение перепада давления на DPF.",DPF,"IK1201398 rev8, p1","FC 1922"),
        spn(Scope.X15_X114B_NA,7827,31,"Нарушение обмена с коробкой передач; бюллетень отдельно описывает FC7125, не устанавливая прямой эквивалентности.",X15,"IK1201433, p1"),
        spn(Scope.VOLVO_D11H_D16H_NA,1659,7,"Контроль термостата: признак открытого термостата; в период прогрева на морозе возможна ложная регистрация.",THERMOSTAT,"FSB284-038, p1"),
        spn(Scope.VOLVO_VN_US_2015,111,17,"Пониженный уровень охлаждающей жидкости. Бюллетень отмечает ложное срабатывание при нормальном уровне.",COOLANT,"FSB261-037, p1"),
        spn(Scope.VOLVO_US10_US20,175,0,"Чрезмерная температура моторного масла.",OIL,"RD17-005, p1","P0298-00"),
        isuzu("P20E2","Несогласованность температур перед и после окислительного катализатора DOC.","1A-97",98),
        isuzu("P244B","Избыточное давление выхлопа в окислительном катализаторе DOC; не заменять смыслом из иной версии 4HK1.","1A-3 (указатель: 1A-598)",4),
        isuzu("P244C","Продолжительность регенерации DPD выходит за пределы ожидаемой.","1A-3 (указатель: 1A-601)",4),
        isuzu("P2457","Нарушение работы охлаждения системы EGR.","1A-3 (указатель: 1A-622)",4),
        isuzu("P254D","Высокое напряжение цепи задания оборотов двигателя для PTO.","1A-3 (указатель: 1A-629)",4),
        isuzu("P256C","Низкое напряжение датчика задания оборотов холостого хода.","1A-3 (указатель: 1A-641)",4),
        isuzu("P268A","Калибровочные данные форсунок не записаны.","1A-3 (указатель: 1A-649)",4),
        isuzu("U0294","Прервана связь с модулем контроля силовой установки.","1A-3 (указатель: 1A-666)",4)
    )
    private fun family(scope:Scope):BulletinFamily = when(scope) {
        Scope.ISB67_B101_NA -> BulletinFamily.COMMERCIAL_ISB67_B101_NA
        Scope.ISB_B67_MV_DURASTAR_NA -> BulletinFamily.COMMERCIAL_ISB_B67_MV_DURASTAR_NA
        Scope.X15_X114B_NA -> BulletinFamily.COMMERCIAL_X15_X114B_NA
        Scope.VOLVO_D11H_D16H_NA -> BulletinFamily.COMMERCIAL_VOLVO_D11H_D16H_NA
        Scope.VOLVO_VN_US_2015 -> BulletinFamily.COMMERCIAL_VOLVO_VN_US_2015
        Scope.VOLVO_US10_US20 -> BulletinFamily.COMMERCIAL_VOLVO_US10_US20
        Scope.ISUZU_4HK1_MEX_2020 -> BulletinFamily.COMMERCIAL_ISUZU_4HK1_MEX_2020
    }

    /** Existing manual search and export use canonical complete code syntax.
     * Cross-code fact is descriptive only, not a second implicit lookup key. */
    val bulletinEntries:List<TruckBulletinCode> = entries.map { fact ->
        val code = if(fact.system==System.SAE_SPN_FMI) {
            val (spn,fmi) = fact.key.split('/')
            "SPN $spn FMI $fmi"
        } else fact.key
        val cross = fact.crossCode?.let { " Связанный код: $it." }.orEmpty()
        TruckBulletinCode(family(fact.scope),code,fact.labelRu+cross+" Источник: "+fact.locator+".",fact.source)
    }
    fun reference(row:TruckBulletinCode):MiniRepairReference? {
        // No keyword-derived measurements, pins, causes or repair procedures.
        val fact = entries.singleOrNull { f ->
            family(f.scope)==row.family &&
                (if(f.system==System.SAE_SPN_FMI) {
                    val (spn,fmi)=f.key.split('/')
                    "SPN $spn FMI $fmi"
                } else f.key)==row.code
        } ?:return null
        return MiniRepairReference(
            row.family.title+". "+row.family.scope,
            fact.labelRu,
            listOf("Сопоставить точный двигатель, блок управления и ревизию ПО с указанным документом. Не переносить на другой рынок или модификацию.",
                "Сохранить исходный отчёт и сверить сопутствующие коды с изготовителем. Этот справочный факт не устанавливает причину поломки или необходимость замены детали."),
            emptyList(),null,listOf(MiniRepairMaterial(fact.locator,fact.source)),false)
    }

    /** Explicit document selection only. No fallback or automatic conversion of code systems. */
    fun lookup(scope: Scope?, system: System, key: String): Fact? =
        entries.singleOrNull { it.scope == scope && it.system == system && it.key == key }
}
