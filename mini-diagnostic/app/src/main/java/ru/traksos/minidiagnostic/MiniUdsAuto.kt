package ru.traksos.minidiagnostic

/** CDP+ profile selected from an immutable catalogue. Input strings in the search box
 * can select a row but cannot become an address or a service parameter. */
internal data class MiniUdsTarget(
    val address:String,val label:String,val tester:String,val scheme:String="18DA",val wwh:Boolean=false,
    val daily:MiniDailyProbe?=null
) {
    init {
        require(address.matches(Regex("[0-9A-F]{2}")) && address !in setOf(tester,"FE","FF"))
        require(tester in setOf("F1","F2","FA") || tester=="F0" && address=="03")
        require(!wwh || tester=="F1" && address=="00" && scheme=="18DA")
        require(scheme=="18DA" || scheme=="1F41" && tester=="F2")
        require(daily==null || tester=="FA" && daily.address==address && daily.label==label)
        require(label.isNotBlank())
    }
    val tx=scheme+address+tester
    val rx=(if(scheme=="18DA")"18DA" else "1F40")+tester+address
    val did=daily?.did ?: if(scheme=="18DA")0xF191 else 0xF181
    private val didHex=did.toString(16).uppercase().padStart(4,'0')
    val traxon get()=tester=="F0"
    val opening=if(traxon)MiniUdsTraxon.opening else if(wwh)MiniChinaCan.discover else "*668_1_500_"+tx+"_"+rx+"_000_"+if(scheme=="18DA")
        tx+"_02_3E_00_00_00_00_00_00_050_22_"+didHex.take(2)+"_"+didHex.takeLast(2)+"#" else "0_22_F1_81#"
    val title=label+" · "+address
    val commands get()=when {
        traxon -> listOf(opening,"*607","*203")
        wwh -> MiniChinaCan.commands
        else -> listOf(opening,MercedesCanOem.listCommand,"*607","*203")
    }
}

internal data class MiniUdsGroup(val key:String,val title:String,val connection:String,
                                val targets:List<MiniUdsTarget>) {
    init {
        require(key.matches(Regex("[A-Z0-9_]{2,32}")) && title.isNotBlank() && connection.isNotBlank())
        require(targets.isNotEmpty() && targets.distinctBy{it.address}.size==targets.size)
        require(targets.all{(it.daily!=null)==(targets.first().daily!=null)})
        require(targets.all{it.scheme==targets.first().scheme && it.tester==targets.first().tester && it.wwh==targets.first().wwh})
    }
    val wwh get()=targets.first().wwh
    val make get()=if(wwh)"FAW" else when(targets.first().tester){
        "FA" -> if(targets.first().daily!=null)"IVECO" else "Yuejin"
        "F0" -> "Sinotruk"
        "F1" -> "Mercedes-Benz"
        else -> if(targets.first().scheme=="1F41")"Volvo" else "Renault Trucks"
    }
    val note get()=if(targets.first().traxon || targets.first().daily!=null)connection else if(wwh)connection+" Пробный запрос подтверждённых ошибок выбросов только после ответа двигателя 62 F8 10 01. Поддержка WWH-OBD зависит от исполнения."
        else connection+" Пробный опрос UDS по CAN 500 кбит/с. Часть адресов и команды рассчитаны по каталогу. "+
        "Каждый блок должен ответить на "+(if(targets.first().did==0xF181)"F181" else "F191")+
        " до чтения ошибок. При отказе 7F 22 31 проверим номер детали F187. Состав блоков зависит от комплектации."
}

internal object MiniUdsAuto {
    val groups by lazy {
        (MiniUdsMercedes.groups+MiniUdsRenault.groups+MiniUdsVolvo.groups+MiniChinaCan.groups+MiniDailyProbe.group+MiniUdsTraxon.group).also{all->
            require(all.distinctBy{it.key}.size==all.size)
        }
    }
    val plans by lazy {groups.associate{it.key to MiniDriverPlan.uds(it)}}
    fun forBrand(make:String,query:String=""):List<MiniDriverPlan> {
        if(make.equals("SITRAK",true)){
            val text=query.trim()
            val plan=plans.getValue("SINOTRUK_TRAXON")
            return if(text.isEmpty() || MiniChassisExpansion.traxon(text,null) ||
                plan.title.contains(text,true)) listOf(plan) else emptyList()
        }
        val manufacturer=if(make=="Renault")"Renault Trucks" else make
        val options=plans.values.filter{it.udsGroup?.make?.equals(manufacturer,true)==true}
        val text=query.trim()
        if(text.isEmpty())return options
        if(manufacturer.equals("Sinotruk",true) && MiniChassisExpansion.traxon(text,null))return emptyList()
        val exact=options.filter{MiniAddressApplications.matches(requireNotNull(it.udsGroup).key,text,null)}
        if(exact.isNotEmpty())return exact
        return options.filter{it.title.contains(text,true)}
    }
    fun find(term:String):List<MiniDriverPlan> {
        val words=term.trim().split(Regex("\\s+")).filter{it.isNotBlank()}
        return plans.values.flatMap{plan->
            val group=requireNotNull(plan.udsGroup)
            val byName=words.filterNot{group.title.contains(it,true) || group.make.contains(it,true)}
            val pending=if(MiniAddressApplications.matches(group.key,byName.joinToString(" "),null))emptyList()
                else byName.filterNot{MiniAddressApplications.matches(group.key,it,null)}
            if(pending.isEmpty())listOf(plan)
            else plan.blocks().mapNotNull{choice->
                val target=(choice.step as MiniDriverStep.Uds).target
                if(pending.all{q->target.title.contains(q,true) || target.tx.contains(q,true) || target.rx.contains(q,true) || target.wwh && "18DB33F1".contains(q,true)})
                    plan.onlyBlock(choice) else null
            }
        }
    }
}
