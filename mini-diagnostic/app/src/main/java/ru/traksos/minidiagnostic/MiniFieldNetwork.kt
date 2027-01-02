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
        fun primary(row:MiniScanBlock)=row.id.substringAfter('/') in setOf("0","3","4","11")
        fun detail(row:MiniScanBlock):String{
            val address=row.id.substringAfter('/').toIntOrNull()?.takeIf{it in 0..253}
                ?.toString(16)?.uppercase()?.padStart(2,'0') ?: "?"
            val prefix=if(detailed)"SA "+address+" · " else ""
            if(row.linkOnly)return prefix+"получена только идентификация"
            return prefix+"активные — "+(row.activeResult ?: "нет данных")+
                " · сохранённые — "+(row.storedResult ?: "нет данных")
        }
        fun state(system:TruckSystem):String {
            val hits=answered.filter{it.networkSystem==system && primary(it)}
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
            // Do not count the parking brake as the main ABS or a second engine as the first.
            val more=answered.filterNot(::primary)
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

        fun from(plan:MiniDriverPlan):MiniFieldNetwork? {
            val step=plan.primary.singleOrNull() as? MiniDriverStep.Network ?:return null
            if(step.route!=route || !plan.current())return null
            if(plan.socket!=null)return null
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
            if(plan.socket!=null)return MiniDriverSockets.events(plan,step)
            plan.diagram?.let { return it.events(step) }
            MiniChassisLinks.find(vehicle)?.let { profile ->
                // Recheck the selected step on the original truck immediately before use.
                require(MiniAutoRead.networkPlan(vehicle,routes,null) is MiniAutoRead.Network)
                return vehicle.journalEvents() + profile.networkEvents(step)
            }
            val offer=requireNotNull(MiniSelectedSae.offer(vehicle))
            require(offer.scope==step.scope && offer.routes.singleOrNull()==step.route &&
                MiniAutoRead.networkPlan(vehicle,routes,null) is MiniAutoRead.Network)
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
