package ru.traksos.minidiagnostic

/** Whole-network SAE reading has no inferred vehicle identity or route. */
internal object MiniGenericJ1939 {
    const val title="SAE J1939 · без марки и модели"
    const val journalEvent="J1939_GENERIC_V1"
    const val journalLabel="GENERIC · SAE J1939 · без марки, модели и года"

    // A user must explicitly confirm at least one documented physical route.
    // These are candidates from the existing transport enum, not inferred defaults.
    // A passive harness cannot carry two independent buses on the same pin.
    fun sharedPin(routes:Collection<CdpJ1939Route>)=
        routes.any{it.pins=="3/11"} && routes.any{it.pins=="11/12"}

    fun freshRoutes():List<CdpJ1939Route> = emptyList()
    fun canStart(routes:Collection<CdpJ1939Route>, singleRouteProfile:Boolean,
                 selection:MiniSelectedRead?):Boolean =
        selection==null && routes.isNotEmpty() && routes.distinct().size==routes.size &&
            (!singleRouteProfile || routes.size==1)

    const val scaniaExtraEvent="SCANIA_S8_EXPLICIT_OPT_IN"
    // FF86/FF87/FF81 are proprietary, never part of a generic/common SAE pass.
    fun permitsExtra(extra:ExtraSnapshot?,selection:MiniSelectedRead?,explicitScania:Boolean):Boolean =
        extra!=ExtraSnapshot.SCANIA || (explicitScania && selection?.make=="Scania")
    fun extraOptions(selection:MiniSelectedRead?,explicitScania:Boolean)=
        ExtraSnapshot.entries.filter{permitsExtra(it,selection,explicitScania)}
    // Selected SAE reports stay visible beside their explicit button even
    // when the selected OEM branch has not changed. Never reuse another
    // model, local alias, generic scan or different operation's result.
    fun showSelectedScaniaSae(current:MiniSelectedRead?,recorded:MiniSelectedRead?,alias:String,recordedAlias:String,
        lastBranch:MiniReadBranch,lastMode:String,lastGeneric:Boolean):Boolean =
        current?.make=="Scania" && current==recorded && alias.trim()==recordedAlias &&
            lastBranch==MiniReadBranch.NETWORK && lastMode=="j1939pilot" && !lastGeneric
    fun events(routes:Set<CdpJ1939Route>):List<String> {
        require(canStart(routes,false,null))
        return listOf(journalEvent,"J1939_GENERIC_ROUTES_"+routes.size)
    }
}
