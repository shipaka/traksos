package ru.traksos.minidiagnostic

import org.junit.Test

class MiniReadDetailsTest {
    @Test fun previewFollowsAdapterAndVehicleSeparately(){
        val step=MiniDriverStep.Network(CdpJ1939Route.CAN_6_14_250,"SHACMAN_X6")
        val detail=miniReadDetails(step)
        check("2/10" in detail && "6/14" in detail && "*65B_6E_250" in detail)
        check("65226 · *608V00_FE_CA" in detail && "65227 · *608V00_FE_CB" in detail)
        check("Колодка машины" !in miniReadDetails(step.copy(scope=MiniServiceNetwork.scope)))
        check("*608" !in miniReadDetails(MiniDriverStep.Scania))
    }
    @Test fun exactCandidatesRequireOneVerifiedLine(){
        for((make,models) in mapOf("Dongfeng" to "DFL GX KL KC","JAC" to "N75 N90 N120",
            "Hino" to "500 700","Foton" to "Aumark_S")){
            val maker=TruckCatalog.candidates.single{it.maker==make}
            for(key in models.split(" ")){
                val model=key.replace('_',' ')
                check(model in maker.families)
                val v=checkNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,maker,model,2023,null))
                val offer=checkNotNull(MiniServiceNetwork.offer(v))
                check(offer.automaticRoutes().isEmpty())
                check(!offer.allows(offer.routes,true,true))
                check(!offer.allows(offer.routes.take(1),false,true))
                check(MiniServiceNetwork.offer(v.forSystem(TruckSystem.BRAKES))==null)
            }
        }
    }
}
