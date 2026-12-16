package ru.traksos.minidiagnostic

import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.distinctUntilChanged

internal fun miniHasServerNetwork(manager:ConnectivityManager?):Boolean {
    val cm=manager ?: return false
    return runCatching {
        cm.activeNetwork?.let(cm::getNetworkCapabilities)?.let {
            it.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)&&
                it.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        } ?: false
    }.getOrDefault(false)
}

internal fun miniSharedNetworkChanges(manager:ConnectivityManager?) = callbackFlow {
    fun check(){trySend(miniHasServerNetwork(manager))}
    if(manager==null){trySend(false);close();return@callbackFlow}
    val callback=object:ConnectivityManager.NetworkCallback(){
        override fun onAvailable(network:Network){check()}
        override fun onCapabilitiesChanged(network:Network,capabilities:NetworkCapabilities){check()}
        override fun onLost(network:Network){
            // A synchronous query from onLost can still report the old default.
            // Invalidate immediately; fresh capabilities or the live sampler recover the state.
            trySend(false)
        }
        override fun onUnavailable(){trySend(false)}
    }
    val watching=runCatching{manager.registerDefaultNetworkCallback(callback)}.isSuccess
    if(!watching){trySend(false);close();return@callbackFlow}
    check()
    awaitClose{runCatching{manager.unregisterNetworkCallback(callback)}}
}.distinctUntilChanged()
