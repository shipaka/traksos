package ru.traksos.minidiagnostic

/** CDP+ profile selected from an immutable catalogue. Input strings in the search box
 * can select a row but cannot become an address or a service parameter. */
internal data class MiniUdsTarget(
    val address:String,val label:String,val tester:String,val scheme:String="18DA",val wwh:Boolean=false
) {
    init {
        require(address.matches(Regex("[0-9A-F]{2}")) && address !in setOf(tester,"FE","FF"))
        require(tester in setOf("F1","F2","FA"))
        require(!wwh || tester=="F1" && address=="00" && scheme=="18DA")
        require(scheme=="18DA" || scheme=="1F41" && tester=="F2")
        require(label.isNotBlank())
    }
    val tx=scheme+address+tester
    val rx=(if(scheme=="18DA")"18DA" else "1F40")+tester+address
    val did=if(scheme=="18DA")0x91 else 0x81
    val opening=if(wwh)MiniChinaCan.discover else "*668_1_500_"+tx+"_"+rx+"_000_"+if(scheme=="18DA")
        tx+"_02_3E_00_00_00_00_00_00_050_22_F1_91#" else "0_22_F1_81#"
    val title=label+" · "+address
    val commands get()=if(wwh)MiniChinaCan.commands else listOf(opening,MercedesCanOem.listCommand,"*607","*203")
}

internal data class MiniUdsGroup(val key:String,val title:String,val connection:String,
                                val targets:List<MiniUdsTarget>) {
    init {
        require(key.matches(Regex("[A-Z0-9_]{2,32}")) && title.isNotBlank() && connection.isNotBlank())
        require(targets.isNotEmpty() && targets.distinctBy{it.address}.size==targets.size)
        require(targets.all{it.scheme==targets.first().scheme && it.tester==targets.first().tester && it.wwh==targets.first().wwh})
    }
    val wwh get()=targets.first().wwh
    val make get()=if(wwh)"FAW" else when(targets.first().tester){
        "FA" -> "Yuejin"
        "F1" -> "Mercedes-Benz"
        else -> if(targets.first().scheme=="1F41")"Volvo" else "Renault Trucks"
    }
    val note get()=if(wwh)connection+" Пробный запрос подтверждённых ошибок выбросов только после ответа двигателя 62 F8 10 01. Поддержка WWH-OBD зависит от исполнения."
        else connection+" Пробный опрос UDS по CAN 500 кбит/с. Часть адресов и команды рассчитаны по каталогу. "+
        "Каждый блок должен ответить на "+(if(targets.first().did==0x81)"F181" else "F191")+
        " до чтения ошибок. При отказе 7F 22 31 проверим номер детали F187. Состав блоков зависит от комплектации."
}

internal object MiniUdsAuto {
    val groups by lazy {
        (MiniUdsMercedes.groups+MiniUdsRenault.groups+MiniUdsVolvo.groups+MiniChinaCan.groups).also{all->
            require(all.distinctBy{it.key}.size==all.size)
        }
    }
    val plans by lazy {groups.associate{it.key to MiniDriverPlan.uds(it)}}
    fun forBrand(make:String,query:String=""):List<MiniDriverPlan> {
        val manufacturer=if(make=="Renault")"Renault Trucks" else make
        return plans.values.filter{plan->
            plan.udsGroup?.make==manufacturer && plan.title.contains(query.trim(),true)
        }
    }
    fun find(term:String):List<MiniDriverPlan> {
        val words=term.trim().split(Regex("\\s+")).filter{it.isNotBlank()}
        return plans.values.flatMap{plan->
            val group=requireNotNull(plan.udsGroup)
            val pending=words.filterNot{group.title.contains(it,true) || group.make.contains(it,true)}
            if(pending.isEmpty())listOf(plan)
            else plan.blocks().mapNotNull{choice->
                val target=(choice.step as MiniDriverStep.Uds).target
                if(pending.all{q->target.title.contains(q,true) || target.tx.contains(q,true) || target.rx.contains(q,true) || target.wwh && "18DB33F1".contains(q,true)})
                    plan.onlyBlock(choice) else null
            }
        }
    }
}
