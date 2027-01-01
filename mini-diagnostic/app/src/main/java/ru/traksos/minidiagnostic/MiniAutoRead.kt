package ru.traksos.minidiagnostic

/** Only an exact recorded vehicle or an explicitly verified cable for the
 * current setup may select transport. Scan.mdb system IDs are not CAN IDs. */
internal sealed class MiniAutoRead {
    data class Direct(val profiles:List<AddressedFaultProfile>):MiniAutoRead()
    data class Link(val profile:AddressedFaultProfile):MiniAutoRead()
    data class Network(val routes:Set<CdpJ1939Route>):MiniAutoRead()
    data class Blocked(val reason:String):MiniAutoRead()

    /** A missing binding cannot be fixed by pairing or reconnecting Bluetooth. */
    fun preflight(adapterReady:()->Boolean):String? = when {
        this is Blocked -> reason
        !adapterReady() -> "ADAPTER_NOT_READY"
        else -> null
    }

    companion object {
        // Reconciled profile_rows.csv (855 full keys, 215 bus names and
        // four unassigned suppliers excluded). No exact_read_state export.
        // Counts identify the missing binding in the journal, never a route.
        fun candidates(make:String)=when(make){
            "Allison","ZF" -> 0 // component suppliers, not vehicle makes
            else -> MiniAutocomMatrix.count(make)
        }

        fun resolve(vehicle:MiniSelectedRead,target:AddressedFaultProfile?,
                    confirmed:List<CdpJ1939Route>,preferred:CdpJ1939Route?=null,
                    checkOnly:Boolean=false):MiniAutoRead {
            if(checkOnly){
                return if(target!=null && !target.canReadList && target in vehicle.addressedProfiles())
                    Link(target) else Blocked("NO_EXACT_BLOCK")
            }
            val readable=vehicle.addressedProfiles().filter{it.canReadList}
            if(target!=null)return if(target in readable) Direct(listOf(target)) else Blocked("NO_EXACT_BLOCK")
            if(vehicle.system!=null)return Blocked("BLOCK_REQUIRED")
            if(readable.isNotEmpty())return Direct(readable)
            if(confirmed.isEmpty())return Blocked(if(candidates(vehicle.make)>0)"NO_EXACT_BINDING" else "NO_VERIFIED_ROUTE")
            return networkPlan(vehicle,confirmed,preferred)
        }

        /** Revalidate at both entry points, including restored route selections. */
        fun networkPlan(vehicle:MiniSelectedRead,confirmed:List<CdpJ1939Route>,
                        preferred:CdpJ1939Route?):MiniAutoRead {

            if(MiniSupplierRoutes.reserved(vehicle.model))return MiniSupplierRoutes.networkPlan(vehicle,confirmed)
            if (MiniCumminsApplications.reserved(vehicle.model)) {
                if (MiniCumminsApplications.find(vehicle)==null || confirmed!=listOf(MiniCumminsApplications.route))
                    return Blocked("NO_VERIFIED_ROUTE")
                return Network(setOf(MiniCumminsApplications.route))
            }
            MiniShacmanRead.offer(vehicle)?.let {
                if(!it.allows(confirmed,true,false))return Blocked("NO_VERIFIED_ROUTE")
            }
            if(confirmed.isEmpty() || vehicle.system!=null)return Blocked("NO_VERIFIED_ROUTE")
            MiniEngineNetwork.find(vehicle)?.let{equipment->
                if(confirmed.size!=1 || confirmed.first() !in equipment.routes)return Blocked("NO_VERIFIED_ROUTE")
            }
            if(MiniAdditionalJ1939.requiresConfirmedDirect(vehicle) &&
                MiniNinePinRead.verifiedLines(vehicle,false,confirmed)==null)
                return Blocked("NO_VERIFIED_ROUTE")
            // Reorder only the already verified set. Preserve other buses.
            val routes=linkedSetOf<CdpJ1939Route>()
            if(preferred!=null && preferred in confirmed)routes.add(preferred)
            routes.addAll(confirmed)
            return Network(routes)
        }
    }
}

internal fun MiniScanState.observeRoute(reply:MiniBenchResult){
    preferred=null
    if(reply.outcome!=MiniBenchOutcome.SPP_CONNECTED || reply.transportIssue || reply.journalIssue ||
        reply.blocks.isEmpty() || reply.blocks.any{!it.complete || !it.responded})return
    val name=reply.blocks.map{it.id.substringBefore('/')}.distinct().singleOrNull() ?: return
    preferred=routes.singleOrNull{it.name==name}
}

internal const val miniReadSafety="Перед чтением остановите машину, включите стояночный тормоз, выключите двигатель. Проверьте подключение и зажигание по инструкции. Отключите другие сканеры."

/** A specific module is never resolved through a network scan, even if a cable is configured. */
internal data class MiniBlockChoice(val system:TruckSystem,val profile:AddressedFaultProfile?) {
    val title:String get() = profile?.let { it.screenName+" · "+it.name } ?: system.title
    val action:String get()=when {
        profile==null -> "Записать ограничение"
        profile.canReadList -> "Читать блок"
        else -> "Проверить связь"
    }
    fun exactFor(vehicle:MiniSelectedRead):AddressedFaultProfile? =
        profile?.takeIf{it.catalogSystem==system && it in vehicle.addressedProfiles()}
}

internal fun MiniSelectedRead.blockChoices():List<MiniBlockChoice> {
    val exact=addressedProfiles()
    val supported=exact.map{MiniBlockChoice(it.catalogSystem,it)}
    val references=TruckSystem.entries.filter{system->
        system!=TruckSystem.UNKNOWN && (this.system==null || this.system==system) &&
            exact.none{it.catalogSystem==system}
    }.map{MiniBlockChoice(it,null)}
    return supported+references
}
