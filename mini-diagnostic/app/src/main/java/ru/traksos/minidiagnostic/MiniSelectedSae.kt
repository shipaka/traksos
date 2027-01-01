package ru.traksos.minidiagnostic

/** Candidates are shown for an explicit, one-shot documentary check.
 * A model/year alone never authorizes TX. No automatic hardware selection. */
internal object MiniSelectedSae {
    const val event="SELECTED_SAE_DOCUMENTS_CONFIRMED"
    data class Offer(val routes:List<CdpJ1939Route>,val note:String,val scope:String){
        init { require(routes.isNotEmpty() && routes.distinct()==routes) }
        fun automaticRoutes()=if(routes.size==1)routes else emptyList()
        fun allows(chosen:Collection<CdpJ1939Route>,verified:Boolean,single:Boolean):Boolean =
            verified && MiniShacmanRead.compatible(scope,chosen) && chosen.isNotEmpty() && chosen.all{it in routes} &&
                chosen.distinctBy{it.routeCode}.size==chosen.size && (!single || chosen.size==1)
        fun events(chosen:List<CdpJ1939Route>,verified:Boolean,single:Boolean):List<String>{
            require(allows(chosen,verified,single))
            return listOf(event,"SELECTED_SAE_"+scope)+chosen.map{"SELECTED_SAE_LINE_"+it.name}
        }
        fun toggle(chosen:List<CdpJ1939Route>,line:CdpJ1939Route,checked:Boolean):List<CdpJ1939Route>{
            if(line !in routes)return chosen
            if(checked && !MiniShacmanRead.compatible(scope,chosen+line))return listOf(line)
            return if(checked)chosen.filterNot{it.routeCode==line.routeCode}+line else chosen-line
        }
    }
    private val direct=listOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_6_14_500)
    fun scania(v:MiniSelectedRead)=v.make=="Scania" && v.model in setOf("G","P","R") &&
        v.year in 2009..2016
    /** Legacy exact European/RF aliases identify a candidate, never consent.
     * Even a restored out-of-range alias must not fall through to generic lines. */
    fun documentCandidateAlias(v:MiniSelectedRead)=
        MiniFirstRead.years(v.make,v.model)!=null ||
            MiniIncompleteProfiles.variants.any{!it.nine && it.make==v.make && it.label==v.model}

    fun requiresDocumentConfirmation(v:MiniSelectedRead)=
        MiniSupplierRoutes.reserved(v.model) || MiniCumminsApplications.reserved(v.model) || MiniShacmanRead.offer(v)!=null || MiniFirstRead.matches(v) || MiniIncompleteProfiles.exact(v)?.nine==false || MiniEngineNetwork.find(v)!=null

    fun requiresDocumentDialog(v:MiniSelectedRead,branch:MiniReadBranch)=
        requiresDocumentConfirmation(v) && branch!=MiniReadBranch.OEM &&
            (branch==MiniReadBranch.NETWORK || v.addressedProfiles().none{it.canReadList})

    fun offer(selection:MiniSelectedRead?):Offer?{
        if(selection==null)return null
        if(MiniSupplierRoutes.reserved(selection.model))return MiniSupplierRoutes.offer(selection)
        if(MiniCumminsApplications.reserved(selection.model))return MiniCumminsApplications.find(selection)?.offer()
        // A system picker adds journal context only, never narrows a network to an ECU.
        val v=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(selection.make,listOf(selection.model)),selection.model,selection.year,null)
            ?: return null
        if(v.make=="Scania"){
            if(!scania(v))return null
            // Accessory docs (not an OEM service-DLC proof) show a separate 16-pin
            // Scania cable, vehicle 5H/9L to tool 6H/14L. Speed is NOT established.
            // https://docs.autopi.io/hardware/accessories/scania-16pin-j1939-obd2/
            // https://www.csselectronics.com/products/scania-16-pin-db9-adapter-cable
            // The observed firm 66A 250 session is not an SAE 65B session.
            return Offer(listOf(CdpJ1939Route.CAN_6_14_250),"Эксперимент: подтвердите по схеме конкретного шасси, что сервисная сеть действительно SAE J1939 с диагностическими ответами. Если используется специальная колодка Scania 5H/9L, проверенный совместимый переходник должен выводить 5→6 и 9→14 CDP+. 250 кбит/с — только кандидат; скорость и диагностику подтвердите отдельно. 500 здесь не предлагается без отдельной схемы; при наличии такой схемы используйте отдельное общее SAE чтение. Не использовать FMS/bodywork: DM1 состояния ламп не означает доступ к DTC. Фирменное S6 не подтверждает этот маршрут.","SCANIA_PGR")
        }
        MiniShacmanRead.offer(v)?.let{return it}
        MiniEngineNetwork.offer(v)?.let{return it}
        val explicit=MiniNinePinRead.offer(v,false)
        if(explicit!=null)return Offer(explicit.candidateLines,explicit.vehicleCheck+"\n"+explicit.cableCheck,"EXACT_OFFER")
        if(MiniFirstRead.matches(v))return Offer(listOf(CdpJ1939Route.CAN_6_14_250),
            "Пилот · только штатный диагностический SAE J1939 250 на H6/L14, прямой кабель CDP+. Источник телематики не подтверждает ответы DM1/DM2 или двигатель. Сверьте схему конкретного шасси и назначение сети; не использовать только FMS или неизвестную колодку.","FIRST_READ")
        // A bare TGX/TGS may have the 12-pin socket. Only the exact X200 option
        // belongs in the confirmed network flow.
        val variant=MiniIncompleteProfiles.exact(v) ?: MiniIncompleteProfiles.alternative(v)?.takeUnless{it.make=="MAN"}
        if(variant!=null)return Offer(listOf(CdpJ1939Route.CAN_6_14_250),
            variant.note+if(!requiresDocumentConfirmation(v))"" else " Пилот: не считать J1939 внутренней шины или EOBD формы подтверждением DM1/DM2. Сверьте точный двигатель, год и диагностическое назначение сети.",
            if(variant.make=="MAN")variant.event else "EOBD_VARIANT")
        MiniProtocolSearch.mackFour(v)?.let{return it}
        val documented=MiniDocumentedRoute.offer(v)
        if(documented!=null)return Offer(listOf(documented.line),documented.variant+" · Только подтверждённый OBD13, прямой кабель CDP+.","DOCUMENTED_OFFER")
        val bound=MiniReadModels.routes(v)
        if(bound.isNotEmpty())return Offer(bound,"Сверьте точную выбранную комплектацию, разъём, скорость и прямой кабель CDP+. Название варианта не заменяет проверку.","BOUND_VARIANT")
        if(MiniFirstRead.hasVariant(v))return Offer(listOf(CdpJ1939Route.CAN_6_14_250),"Только штатный диагностический OBD J1939 250 на H6/L14, прямой кабель. Сверьте схему конкретной машины.","FIRST_READ")
        if(MiniNinePinRead.canSpecifyBus(v,false))return Offer(direct,"Только старая архитектура Cascadia: подтвердить по схеме C/D, сеть Open 250 или H1939 500, совместимый переходник C→6/D→14; H/J отдельно.","CASCADIA")
        val dual=MiniAutocomMatrix.dual(v)
        if(dual!=null)return Offer(dual.candidateLines,dual.vehicleCheck+"\n"+dual.cableCheck,"DUAL_CANDIDATE")
        if(MiniAdditionalJ1939.requiresConfirmedDirect(v))return Offer(direct,requireNotNull(MiniAdditionalJ1939.confirmation(v)),"ENGINE_CANDIDATE")
        // The existing catalog/manual fallback is not a source-backed binding.
        // Leave it in its existing workflow; this separate action must not lend
        // a vehicle-labelled approval to arbitrary lines or the unproven BC pair.
        return null
    }
    fun showResult(current:MiniSelectedRead?,recorded:MiniSelectedRead?,alias:String,recordedAlias:String,
        branch:MiniReadBranch,mode:String,generic:Boolean):Boolean =
        current!=null && current==recorded && alias.trim()==recordedAlias &&
            branch==MiniReadBranch.NETWORK && mode=="j1939pilot" && !generic
}
