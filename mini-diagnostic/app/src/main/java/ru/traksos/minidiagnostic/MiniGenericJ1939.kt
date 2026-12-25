package ru.traksos.minidiagnostic

/** Whole-network SAE reading has no inferred vehicle identity or route. */
internal object MiniGenericJ1939 {
    const val title="SAE J1939 · без марки и модели"
    const val journalEvent="J1939_GENERIC_V1"
    const val journalLabel="GENERIC · SAE J1939 · без марки, модели и года"

    // A user must explicitly confirm at least one documented physical route.
    // These are candidates from the existing transport enum, not inferred defaults.
    fun freshRoutes():List<CdpJ1939Route> = emptyList()
    fun canStart(routes:Collection<CdpJ1939Route>, singleRouteProfile:Boolean,
                 selection:MiniSelectedRead?):Boolean =
        selection==null && routes.isNotEmpty() && routes.distinct().size==routes.size &&
            (!singleRouteProfile || routes.size==1)

    fun events(routes:Set<CdpJ1939Route>):List<String> {
        require(canStart(routes,false,null))
        return listOf(journalEvent,"J1939_GENERIC_ROUTES_"+routes.size)
    }
}
