package ru.traksos.minidiagnostic

/** Only named Volvo legacy applications with a wiring note and a MID in
 * BOTH the model-specific list and the R15 read driver. No direct or D4
 * commands in a batch. Network adapters remain an explicit master check. */
internal object MiniVolvoBatch {
    private val targets=listOf(128,136,140,144,150,222,223,146,216,184,166,249,
        130,141,171,163,232,219,214,203,179,142,250,231,233,220)

    fun steps(v:MiniSelectedRead):List<MiniDriverStep.Volvo> {
        val years=MiniVolvoRead.batches[v.model] ?: return emptyList()
        if(v.make!="Volvo" || v.year !in years || v.system!=null || v.span!=null ||
            v!=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate("Volvo",listOf(v.model)),v.model,v.year,null))
            return emptyList()
        val listed=MiniVolvoRead.listed(v)
        val paths=MiniVolvoRead.routes(v)
        return targets.filter{it in listed}.mapNotNull{mid->
            paths.singleOrNull{it.legacy() && it.mid==mid}?.let{MiniDriverStep.Volvo(it.key)}
        }
    }

    val plans by lazy {
        val make=MiniTruckPicker.candidates.single{it.maker=="Volvo"}
        MiniVolvoRead.batches.flatMap{(model,years)->years.mapNotNull{year->
            MiniSelectedRead.truck(VehicleKind.TRUCK,make,model,year,null)?.let{MiniDriverPlan.volvo(it)}
        }}
    }
    fun request(plan:MiniDriverPlan,step:MiniDriverStep.Volvo,extra:Boolean=false):MiniVolvoRead.Request {
        require(plan.current() && step in plan.steps(extra))
        if(step.key.startsWith("A")){
            require(plan.truck?.let{MiniFh4Read.offered(it)}==true && step in MiniFh4Read.more &&
                (if(extra)step in plan.extra else plan.block?.step==step))
        }else {
            require((plan.isVolvo || plan.standard!=null) && step in plan.primary)
            if(plan.socket?.mode==MiniDriverSockets.Mode.LEGACY && plan.block!=null)
                require(plan.block.step==step && plan.primary.singleOrNull()==step)
        }
        return MiniVolvoRead.Request(plan.truck,step.key)
    }
    fun note(v:MiniSelectedRead)=MiniVolvoRead.wiring(v)+
        " Нужен совместимый кабель Volvo J1708 для CDP+ 3200/3201. Сначала опознаём блок, затем запрашиваем ошибки PID 194. На машине могут быть не все блоки."
}
