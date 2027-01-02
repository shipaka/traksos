package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniChassisApplicationsTest {
    private val mb="Mercedes-Benz"
    private fun row(make:String,name:String)=MiniRouteCatalog.models.single{it.make==make && it.model==name}
    private fun auto(make:String,name:String,year:Int)=row(make,name).editions
        .singleOrNull{it.year==year}?.plans.orEmpty().filter{!it.requiresMaster}

    @Test fun mp3BadgeKeepsOriginalIdentityAndNeverReusesTheRoundCable() {
        for(badge in listOf("1844","2541","2555","4144")){
            for(year in 2009..2011) {
                val raw=requireNotNull(row(mb,badge).selection(year))
                assertTrue(raw.addressedProfiles().isEmpty())
                val plan=auto(mb,badge,year).single{p->p.primary.any{it is MiniDriverStep.Address}}
                val targets=plan.primary.filterIsInstance<MiniDriverStep.Address>()
                assertEquals(badge,plan.truck?.model)
                assertEquals(16,targets.size)
                assertEquals(14,targets.count{it.profile.canReadList})
                assertEquals(raw.withActrosScan().addressedProfiles().sortedByDescending{it.canReadList},targets.map{it.profile})
                assertTrue(plan.requirement.contains("XV6"))
                assertTrue(plan.extra.contains(MiniDriverStep.Engine(MiniObdVehicle.EU_HD_250)))
                assertTrue(targets.all{MiniReadCommands.routes(it).isNotEmpty()==it.profile.canReadList})
            }
            for(year in listOf(2008,2012))assertFalse(auto(mb,badge,year).any{p->
                p.primary.any{it is MiniDriverStep.Address}})
        }
        assertTrue(auto(mb,"Actros MP2",2007).none{p->p.primary.any{it is MiniDriverStep.Address}})
    }

    @Test fun engineBadgeDoesNotGrantAccessToOtherSystemsOrYears() {
        for(fit in MiniChassisApplications.engines){
            for(year in fit.years){
                val options=auto(fit.make,fit.model,year)
                val plan=options.single{it.primary==listOf(MiniDriverStep.Engine(fit.profile))}
                assertTrue(plan.current() && plan.permitted(false))
                assertTrue(plan.extra.isEmpty())
                assertTrue(MiniDiagnosticSources.forYear(fit.make,fit.model,year).size>=2)
            }
        }
        assertTrue(auto("DAF","Fax",2007).isEmpty())
        assertTrue(auto("DAF","Fa",2013).isEmpty())
        assertTrue(auto("IVECO","Ad",2009).isEmpty())
    }

    @Test fun onlyTheSpecifiedDailyHasFivePresenceProbes() {
        for(name in listOf("Daily 70C","Daily (2019–2021)","Daily (2021–2024)")){
            val plan=auto("IVECO",name,2021).single{it.udsGroup==MiniDailyProbe.group}
            assertEquals(5,plan.primary.size)
            for(year in listOf(2020,2022))assertFalse(auto("IVECO",name,year).any{it.udsGroup==MiniDailyProbe.group})
        }
        assertFalse(MiniAddressApplications.matches("IVECO_DAILY_70C21","Daily 70C17",2021))
    }

    @Test fun chassisUsesOneAdapterSearchPerMotorWithNoHardcodedBitrate() {
        val c9=auto("МАЗ","5440С9",2019).single()
        assertTrue(c9.requirement.contains("XS636"))
        assertTrue(c9.requirement.contains("653.10"))
        assertEquals(MiniDriverSockets.Mode.DISCOVERY,c9.socket?.mode)
        assertTrue(auto("МАЗ","5440С9",2018).isEmpty())
        val b=auto("МАЗ","5440B",2015)
        assertEquals(2,b.size)
        assertTrue(b.all{it.requirement.contains("651") && it.socket?.mode==MiniDriverSockets.Mode.DISCOVERY})
        val short=auto("КамАЗ","53205",2009).single()
        assertEquals(auto("КамАЗ","53205 · Bosch MS6.1",2009).single().primary,short.primary)
        assertTrue(short.requirement.contains("740.65-240") && short.requirement.contains("MS6.1"))
        assertTrue(auto("КамАЗ","53205",2013).isEmpty())
    }
}
