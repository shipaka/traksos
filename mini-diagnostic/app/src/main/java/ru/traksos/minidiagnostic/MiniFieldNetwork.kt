package ru.traksos.minidiagnostic

/**
 * One fixed vehicle-side network per verified cable. A bulletin describing
 * IDSS coverage is not evidence that each ECU implements DM1 or DM2.
 * IB22-X-002A pp. 5–6 and the standard Type II CAN1 assignment:
 * https://static.nhtsa.gov/odi/tsbs/2022/MC-10218929-0001.pdf
 * https://www.opusivs.com/wp-content/uploads/2023/12/DrewLinQ_Industry_Connectors_Reference_OpusBranded.pdf#page=4
 * N-Gas, Class 5, p.20 (two separate diagnostic connectors):
 * https://dejana.com/wp-content/uploads/2020/04/WTS20-Isuzu-chassis-update-presentation.pdf#page=20
 */
internal enum class MiniFieldNetwork(val equipment:String,val note:String) {
    ISUZU_PSI_2021("NQR / NRR · PSI",
        "На общей линии по схеме есть двигатель, Allison, ABS, приборная панель и модуль PIM. " +
        "Ответ каждого блока зависит от его версии."),
    ISUZU_F_B67("2022–2023 · Cummins B6.7 · США",
        "Для этой версии Isuzu указывает двигатель, Allison, тормозной блок и Mimamori в дилерской диагностике. " +
        "Через общий разъём могут ответить только некоторые из них.");

    // Report probable roles only. Never infer a control unit's vendor from SA.
    fun summary(rows:List<MiniScanBlock>,detailed:Boolean=false):String {
        val answered=rows.filter{it.responded && it.id.startsWith(route.name+"/")}
        fun detail(row:MiniScanBlock):String{
            val address=row.id.substringAfter('/').toIntOrNull()?.takeIf{it in 0..253}
                ?.toString(16)?.uppercase()?.padStart(2,'0') ?: "?"
            return (if(detailed)"SA "+address+" · " else "")+"активные — "+(row.activeResult ?: "нет данных")+
                " · сохранённые — "+(row.storedResult ?: "нет данных")
        }
        fun state(system:TruckSystem):String {
            val hits=answered.filter{it.networkSystem==system}
            val status=when {
                hits.isEmpty() -> "ответ не подтверждён"
                hits.all{it.listRead} -> "списки прочитаны"
                else -> "ответ неполный"
            }
            return (listOf(status)+hits.map{detail(it)}).joinToString("\n")
        }
        return buildList {
            add("Двигатель · "+state(TruckSystem.ENGINE))
            add("КПП · "+state(TruckSystem.TRANSMISSION))
            add("Тормоза / ABS · "+state(TruckSystem.BRAKES))
            val more=answered.filter{it.networkSystem !in setOf(TruckSystem.ENGINE,TruckSystem.TRANSMISSION,TruckSystem.BRAKES)}
            if(more.isNotEmpty())add("Других ответивших блоков · "+more.size)
            for(row in more)add(row.title+" · "+detail(row))
            add("Названия определены по адресу. Отсутствие ответа не исключает неисправность.")
        }.joinToString("\n")
    }

    companion object {
        val route=CdpJ1939Route.CAN_6_14_500
        val fOffer=MiniSelectedSae.Offer(listOf(route),
            "Только F-Series США 2022–2023 с Cummins B6.7 и штатным 9-контактным HD OBD Type II. " +
            "Сверьте по схеме шасси диагностическую J1939 на C/D, 500 кбит/с. " +
            "Нужен проверенный переходник CDP+ C → 6, D → 14 с правильным питанием и массой. " +
            "Другие пары изолированы. Для 4HK1 и 6HK1 этот вариант не подходит.",
            "ISUZU_F_B67")
        val fStep=MiniDriverStep.Network(route,fOffer.scope)

        // Navistar IK0800351 pp. 2–5. Addresses in that table are decimal.
        fun internationalReport(plan:MiniDriverPlan,rows:List<MiniScanBlock>):String? {
            val intl=plan.international ?: return null
            if(!plan.current())return null
            val phase2=intl.feature=="0508097"
            val unknown="Назначение уточняется"
            val prefix=(plan.selectedLine?.name ?: return null)+"/"
            val seen=rows.filter{it.responded && !it.refused && it.id.startsWith(prefix)}
                .mapNotNull{it.id.removePrefix(prefix).toIntOrNull()?.takeIf{sa->sa in 0..253}}.distinct().sorted()
            if(seen.isEmpty())return null
            return "Ответы · "+plan.modelLabel+"\n"+seen.joinToString("\n"){sa->
                val role=when(sa){
                    0 -> "Двигатель ECM"
                    3 -> "КПП TCM"
                    5 -> "Селектор КПП"
                    11 -> "ABS"
                    15 -> "Замедлитель · сообщение от ECM"
                    17 -> "Круиз-контроль"
                    23 -> "Панель приборов"
                    25 -> "Передний климатический блок"
                    28 -> "Компас"
                    33 -> if(plan.truck?.model=="PayStar")"MSM" else "Кузовная электроника / ESC"
                    40 -> "Информационный дисплей водителя"
                    // Phase 2 private 125 kbit/s switch and door pods are outside both routes.
                    55 -> if(phase2)"Управление освещением LCM" else unknown
                    58 -> if(phase2 && plan.selectedLine==CdpJ1939Route.CAN_3_11_250)
                        "Задний климатический блок" else unknown
                    41 -> "Выпускной тормоз · сообщение от ECM"
                    42 -> "Контроль дистанции · передний радар"
                    51 -> "Контроль давления в шинах TPMS"
                    61 -> "Дозирование реагента DCU"
                    74 -> "Телематика"
                    76 -> "Радиоприёмник"
                    85 -> "Очистка выхлопа ACM"
                    132 -> "Панель выключателей AGSP3"
                    139 -> "Система Iteris"
                    142 -> "Преобразователь Qualcomm / PeopleNet"
                    150 -> "Часы реального времени SART"
                    160 -> "Радар WABCO OnGuard"
                    167 -> "Дополнительная приборная панель SIC"
                    172 -> "Внешняя диагностика EzTech"
                    209 -> "Bendix Fusion · процессор SafetyDirect"
                    232 -> "PAM или предупреждение о выходе из полосы LDW, включая камеру Fusion"
                    239 -> "Гибридная система"
                    249 -> "Сервисный прибор EzTech"
                    else -> unknown
                }
                "SA "+sa+" (0x"+sa.toString(16).uppercase().padStart(2,'0')+") · "+role
            }+"\nРоли по адресу источника. Получение списков ошибок проверяйте отдельно."
        }

        // Cascadia Troubleshooting Manual G04.02 table 1. MID is a reference only.
        // G04.01 and G04.02 disagree on the engine retarder. Leave 12/15 unresolved.
        private val cascadiaOpenRoles=mapOf(
            0 to "Управление двигателем 1 · MID 128",
            1 to "Управление двигателем 2 · MID 175",
            3 to "КПП · MID 130",
            11 to "ABS · MID 136",
            23 to "Панель приборов ICU4M · MID 140",
            25 to "Передний климатический блок · MID 146 (MID через CGW)",
            28 to "Навигация · MID 162",
            33 to "SAM кабины · MID 249 (через CGW)",
            37 to "Центральный шлюз CGW · MID 206 (маршрутизация CGW)",
            40 to "Дисплей двигателя · MID 171",
            42 to "Предупреждение о столкновении · MID 219 (MID через CGW)",
            49 to "Панель переключателей MSF · MID 164 (через CGW)",
            58 to "Задний климатический блок · MID 200 (MID через CGW)",
            71 to "SAM шасси · MID 216 (через CGW)",
            75 to "Телематика Qualcomm · MID 181",
            76 to "Радиоприёмник · MID 221 (MID через CGW)",
            232 to "Контроль полосы"
        )
        fun cascadiaReport(plan:MiniDriverPlan,rows:List<MiniScanBlock>):String? {
            val step=plan.primary.singleOrNull() as? MiniDriverStep.Network ?: return null
            if(step.scope!="CASCADIA" || step.route!=MiniNinePinRead.CascadiaBus.OPEN.route ||
                !plan.current())return null
            val prefix=step.route.name+"/"
            val seen=rows.filter{it.responded && !it.refused && it.id.startsWith(prefix)}
                .mapNotNull{it.id.removePrefix(prefix).toIntOrNull()?.takeIf{sa->sa in cascadiaOpenRoles}}
                .distinct().sorted()
            if(seen.isEmpty())return null
            return "Cascadia · J1939 Open 250 · возможные источники по G04.02\n"+
                seen.joinToString("\n"){sa->
                    "SA "+sa+" (0x"+sa.toString(16).uppercase().padStart(2,'0')+") · "+cascadiaOpenRoles.getValue(sa)
                }+"\nMID приведён для справки. Связь по J1587 и прямой ответ блока не подтверждены."
        }

        // Volvo USA179994963, VECU5 section 3 p.61. SA is decimal in row IDs.
        private val vn5Roles=mapOf(
            0x00 to "Двигатель EMS", 0x03 to "КПП TECU/TCM", 0x05 to "Селектор GSECU",
            0x0B to "Тормоза ABS", 0x0F to "Моторный тормоз EB", 0x11 to "Блок автомобиля VECU",
            0x17 to "Приборная панель IC", 0x2A to "Адаптивный круиз ACB",
            0x2F to "Подвеска ECS", 0x3D to "Очистка выхлопа ACM"
        )
        fun volvoReport(plan:MiniDriverPlan,rows:List<MiniScanBlock>):String? {
            val v=plan.truck ?: return null
            if(v.make!="Volvo" || v.system!=null)return null
            val base=v.model.substringBefore(" · ")
            val plain=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(v.make,listOf(base)),base,v.year,null)
                ?: return null
            if(MiniDocumentedRoute.offer(plain)!=MiniDocumentedRoute.VN5 ||
                v.model!=MiniReadModels.exactLabel(plain) || !plan.current())return null
            val route=MiniDocumentedRoute.VN5.line
            if(plan.steps(true).filterIsInstance<MiniDriverStep.Network>().none{it.route==route})return null
            val prefix=route.name+"/"
            val seen=rows.filter{it.responded && !it.refused && it.id.startsWith(prefix)}
                .mapNotNull{it.id.removePrefix(prefix).toIntOrNull()?.takeIf{sa->sa in vn5Roles}}
                .distinct().sorted()
            if(seen.isEmpty())return null
            return "Volvo VECU5 · роли по адресам ответов J1939\n"+seen.joinToString("\n"){sa->
                "SA "+sa+" (0x"+sa.toString(16).uppercase().padStart(2,'0')+") · "+vn5Roles.getValue(sa)
            }+"\nАдрес источника не подтверждает полноту чтения ошибок."
        }

        fun from(plan:MiniDriverPlan):MiniFieldNetwork? {
            val step=plan.primary.singleOrNull() as? MiniDriverStep.Network ?:return null
            if(step.route!=route || !plan.current())return null
            if(plan.truck==null && step==fStep)return ISUZU_F_B67
            if(plan.truck?.let{MiniAdditionalJ1939.isuzu(it)}==true)return ISUZU_PSI_2021
            return null
        }

        /** Called only after the normal one-shot vehicle, cable and power check.
         * The grouped F-Series has no synthetic year or selector from another truck. */
        fun events(plan:MiniDriverPlan,step:MiniDriverStep.Network):List<String>{
            require(plan.current() && step in plan.steps(true))
            val routes=listOf(step.route)
            val vehicle=plan.truck
            if(vehicle==null){
                require(from(plan)==ISUZU_F_B67 && step==fStep)
                return fOffer.events(routes,true,true)+listOf("ISUZU_B67_HDOBD_TYPE_II_CONFIRMED")
            }
            if(step.scope=="PACCAR_FG"){
                val secondary=requireNotNull(MiniNinePinRead.secondary(vehicle,false))
                require(secondary.candidateLines==routes && plan.selectedLine==step.route &&
                    MiniAutoRead.networkPlan(vehicle,routes,null) is MiniAutoRead.Network)
                return vehicle.journalEvents()+secondary.events()+listOf("SELECTED_SAE_LINE_"+step.route.name)
            }
            val offer=requireNotNull(MiniSelectedSae.offer(vehicle))
            require(offer.scope==step.scope && (offer.routes.singleOrNull()==step.route ||
                (plan.selectedLine==step.route && offer.allows(routes,true,true))) &&
                MiniAutoRead.networkPlan(vehicle,routes,null) is MiniAutoRead.Network)
            val intl=plan.international
            if(intl!=null){
                require(step.route in intl.candidateLines && plan.selectedLine==step.route)
                return vehicle.journalEvents()+intl.events()+offer.events(routes,true,true)
            }
            return vehicle.journalEvents()+offer.events(routes,true,true)
        }

        /** Equipment notes have no path to a route or an adapter command. */
        fun guide(plan:MiniDriverPlan):String? {
            from(plan)?.let{return it.note+" Сначала проверим активные ошибки, затем при полном ответе — сохранённые. Покажем и другие ответившие блоки."}
            val model=plan.fieldKind ?: plan.truck?.let{v->when(MiniIsuzuField.fieldProfile(v)){
                CdpBtBenchProfile.ISUZU_F_ENGINE -> MiniFieldKind.FORWARD
                CdpBtBenchProfile.ISUZU_N_ENGINE -> MiniFieldKind.ELF
                else -> null
            }} ?: return null
            return when(model){
                MiniFieldKind.NOVUS -> "На Novus с Doosan или FPT Euro 6 встречаются AS Tronic и ABS/ASR. " +
                    "Коробка AS Tronic поддерживает диагностику по J1939 и K-line в зависимости от версии. " +
                    "Доступ к ней и ABS через этот разъём не подтверждён."
                MiniFieldKind.FORWARD -> "У 4HK1 и 6HK1 диагностика двигателя может идти по отдельной линии. " +
                    "На FTR США 2018–2021 с 4HK1 для тормозного блока нужен Y-кабель, для коробки — Allison DOC. " +
                    "Обычный опрос двигателя их не проверяет."
                MiniFieldKind.ELF -> "На части Isuzu КПП и ABS доступны через отдельный разъём. " +
                    "Назначение 10-контактной колодки зависит от исполнения. Обычный опрос двигателя эти блоки не проверяет."
                MiniFieldKind.GIGA -> "КПП и тормоза в этой версии пока не проверяются."
            }
        }
    }
}
