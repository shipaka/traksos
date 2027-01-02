package ru.traksos.minidiagnostic

/** Offline index. A bus identifier is never a pin assignment or permission to transmit. */
internal object MiniConnectionCatalog {
    enum class Socket { TRUCK_UNVERIFIED, ISO_7638, SIDE_UNVERIFIED }
    enum class Reader { BENCH_ONLY, SCANIA_G, WABCO_E, LINK, SCANIA_TRIAL }
    data class Vehicle(val make:String,val model:String,val year:Int)
    data class Adapter(val opening:String,val timeout:Long,val closing:String)
    data class Diagnostic(val next:String?,val positive:String?,val list:String?=null,
        val statusChecks:Int=0,val fallback:CdpBtBenchProfile?=null)
    data class Route(val profile:CdpBtBenchProfile,val socket:Socket,val bus:CdpRouteMatch.Key?,
        val adapter:Adapter,val diagnostic:Diagnostic,val reader:Reader,val system:TruckSystem?,
        val restriction:String?){
        val field get()=reader==Reader.LINK || reader==Reader.SCANIA_TRIAL
        val primary get()=field && profile!=CdpBtBenchProfile.SCANIA_S_ENGINE_1C
    }
    private fun build(p:CdpBtBenchProfile):Route {
        val reader=when(p){
            CdpBtBenchProfile.TEBS_E_FRONT -> Reader.WABCO_E
            CdpBtBenchProfile.SCANIA_G_ENGINE,CdpBtBenchProfile.SCANIA_G_REAR,
            CdpBtBenchProfile.SCANIA_G_COORDINATOR -> Reader.SCANIA_G
            CdpBtBenchProfile.SCANIA_S_ENGINE_18,CdpBtBenchProfile.SCANIA_S_ENGINE_1C,
            CdpBtBenchProfile.SCANIA_S_COORDINATOR -> Reader.SCANIA_TRIAL
            CdpBtBenchProfile.VOLVO_FH4_ENGINE,CdpBtBenchProfile.VOLVO_FH4_EBS,
            CdpBtBenchProfile.ISUZU_F_ENGINE,CdpBtBenchProfile.ISUZU_N_ENGINE,
            CdpBtBenchProfile.TEBS_FRONT,CdpBtBenchProfile.WKS2_FRONT -> Reader.LINK
            else -> Reader.BENCH_ONLY
        }
        val socket=when(p){
            CdpBtBenchProfile.TEBS_E_FRONT,CdpBtBenchProfile.TEBS_FRONT,CdpBtBenchProfile.WKS2_FRONT -> Socket.ISO_7638
            else -> if(p.make==null)Socket.SIDE_UNVERIFIED else Socket.TRUCK_UNVERIFIED
        }
        val system=when(p){
            CdpBtBenchProfile.SCANIA_G_COORDINATOR,CdpBtBenchProfile.SCANIA_S_COORDINATOR -> TruckSystem.VEHICLE_CONTROL
            CdpBtBenchProfile.SCANIA_G_REAR,CdpBtBenchProfile.WABCO_SUSPENSION -> TruckSystem.SUSPENSION
            CdpBtBenchProfile.ISUZU_F_ABS,CdpBtBenchProfile.VOLVO_FH4_EBS -> TruckSystem.BRAKES
            else -> if(p.make!=null)TruckSystem.ENGINE else TruckSystem.BRAKES
        }
        val diagnostic=when {
            reader==Reader.SCANIA_TRIAL -> Diagnostic(p.next,"*90 128 ","*608_17_FF_FF",
                if(system==TruckSystem.ENGINE)2 else 1,
                if(p==CdpBtBenchProfile.SCANIA_S_ENGINE_18)CdpBtBenchProfile.SCANIA_S_ENGINE_1C else null)
            p==CdpBtBenchProfile.VOLVO_FH4_ENGINE || p==CdpBtBenchProfile.VOLVO_FH4_EBS ->
                Diagnostic(p.next,"*98 241 145 ")
            else -> Diagnostic(p.next,null)
        }
        val reason=when {
            p==CdpBtBenchProfile.VOLVO_FM12_ENGINE -> "Autocom отклонил кабель. Подключение заблокировано."
            reader==Reader.BENCH_ONLY -> "Линия и распиновка кабеля не подтверждены. Подключение заблокировано."
            else -> null
        }
        return Route(p,socket,CdpRouteMatch.key(p),Adapter(p.opening,p.waitMs,p.closing),diagnostic,reader,system,reason)
    }
    val routes=CdpBtBenchProfile.entries.map(::build)
    private val byProfile=routes.associateBy{it.profile}
    private fun normalize(s:String)=s.trim().lowercase()
    private val byVehicle=routes.flatMap{r->
        val p=r.profile
        p.models.map{Vehicle(normalize(requireNotNull(p.make)),normalize(it),requireNotNull(p.year)) to r}
    }.groupBy({it.first},{it.second})
    fun route(p:CdpBtBenchProfile)=byProfile.getValue(p)
    // A documented application of the existing S reader, not another bench capture.
    fun lookup(make:String,model:String,year:Int):List<Route>{
        val exact=if(make=="Scania" && model==MiniChassisExpansion.s620 && year==2018)"S" else model
        return byVehicle[Vehicle(normalize(make),normalize(exact),year)].orEmpty()
    }
    fun selected(v:MiniSelectedRead)=lookup(v.make,v.model,v.year).filter{v.system==null || v.system==it.system}
    fun choices(v:MiniSelectedRead)=selected(v).filter{it.primary}.map{it.profile}
    val trailers=routes.filter{it.primary && it.socket==Socket.ISO_7638}.map{it.profile}
    // Delegated readers keep their existing cable and session checks. The network
    // plan is independent of the OEM plan, even when both use the same bitrate.
    class Plan(val vehicle:MiniSelectedRead){
        val observed by lazy { selected(vehicle) }
        val blocks by lazy { vehicle.addressedProfiles() }
        val scania by lazy { MiniScaniaRead.supported(vehicle) }
        val sae by lazy { MiniSelectedSae.offer(vehicle) }
        val fieldOnly by lazy { observed.any{it.primary} && !scania && blocks.none{it.canReadList} }
    }
    fun plan(v:MiniSelectedRead)=Plan(v)
    fun fieldOnly(v:MiniSelectedRead)=plan(v).fieldOnly
    fun reason(v:MiniSelectedRead)=selected(v).firstNotNullOfOrNull{it.restriction}
    fun oem(v:MiniSelectedRead)=MiniOemCoverageIndex.status(v.make,v.model,v.year).canReadAll || fieldOnly(v)
    fun network(v:MiniSelectedRead)=MiniNetworkCoverageIndex.status(v.make,v.model,v.year)!=MiniNetworkCoverage.UNBOUND
}
