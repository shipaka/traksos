package ru.traksos.minidiagnostic

import org.junit.Test

class MiniReadCommandsTest {
    @Test fun exactUsbAndRejectedInput(){
        val plan=MiniDriverPlan.tk4()
        val entry=MiniReadCommands.Entry(plan,MiniReadCommands.routes(plan.primary.single()))
        val all=listOf(entry)
        for(q in listOf("Isuzu 2016 TK4","*655_6C_F1","*605_k_2000_6C_29_F1_3F","*608_6C_29_F1_19_D2_FF_00")){
            check(MiniReadCommands.find(all,q).single().plan==plan)
        }
        for(q in listOf("*608_6C_29_F1_14","*655_6C_F2","*655_6C_F1 *607","Scania"))
            check(MiniReadCommands.find(all,q).isEmpty())
    }

    @Test fun primaryRoutesOnly(){
        val lines=MiniReadCommands.routes(MiniDriverStep.Scania)
        check(lines.size==ScaniaS6.addresses().size)
        check(lines.single{it.commands.first()=="*66A_1_250_18DA0BFA_18DAFA0B_000_0"}.commands.last()=="*608_17_FF_FF")
        for(p in AddressedFaultProfile.entries)
            check(MiniReadCommands.routes(MiniDriverStep.Address(p)).isNotEmpty()==p.canReadList)
        check(MiniReadCommands.routes(MiniDriverStep.Field(CdpBtBenchProfile.VOLVO_FH4_EBS)).isEmpty())
        for(route in CdpJ1939Route.entries){
            val commands=MiniReadCommands.routes(MiniDriverStep.Network(route,"test")).single().commands
            check(commands==listOf(route.initCommand,"*608V00_FE_CA","*608V00_FE_CB"))
        }
    }
}
