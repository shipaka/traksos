package ru.traksos.minidiagnostic

import org.junit.Test

class ActrosFieldScanTest {
    @Test fun recordedLists() {
        val profiles=MiniSelectedRead.exact(AddressedVehicle.ACTROS_MP3_2013).withActrosScan().addressedProfiles()
        check(profiles.size==18 && profiles.all{it.canReadList})
        fun row(request:String,reply:String,expected:String) {
            val p=profiles.single{it.request==request}
            check(p.summary(reply)!=null){p.name}
            check(p.screenCodes(reply).joinToString(" "){it.removePrefix("Код ")}==expected){p.name}
            check(p.summary(reply+" 0")==null)
        }
        row("*609_115_3_87_02_F2_A1_FF_FF_FF_FF_FF_FF","*2 225","")
        row("*609_114_3_87_07_F2_A1_FF_FF_FF_FF_FF_FF","*2 225","")
        row("*609_114_3_87_89_F2_A1_FF_FF_FF_FF_FF_FF","*2 225","")
        row("*608_80_91_F2_04_18_02_FF_FF","*88 8 104 30 101 105 30 101 107 30 101 41 200 35 42 200 35 108 30 229 101 30 37 102 34 37","681E 691E 6B1E 29C8 2AC8 6C1E 651E 6622")
        row("*608_80_91_F2_04_18_02_FF_FF","*88 8 104 30 101 105 30 101 107 30 101 41 200 35 42 200 35 108 30 229 101 30 37 102 34 37","681E 691E 6B1E 29C8 2AC8 6C1E 651E 6622")
        row("*608_84_13_F2_18_02_FF_FF","*88 0","")
        row("*608_84_15_F2_18_02_FF_FF","*88 0","")
        row("*608_84_97_F2_18_02_FF_FF","*88 1 35 23 99","2317")
        row("*608_84_98_F2_18_02_FF_FF","*88 1 199 96 37","C760")
        row("*608_84_1A_F2_18_02_FF_FF","*88 0","")
        row("*608_84_9D_F2_18_02_FF_FF","*88 1 2 0 35","0200")
        row("*608_84_20_F2_18_02_FF_FF","*88 1 43 20 99","2B14")
        row("*609_114_3_87_A1_F2_A1_FF_FF_FF_FF_FF_FF","*18 225 0 4 3 255 18 96 3 255 33 0 3 255 32 4 3 255","0004 1896 3300 3204")
        row("*609_114_3_87_A4_F2_A1_FF_FF_FF_FF_FF_FF","*6 225 43 40 66 0","4340")
        row("*609_114_3_87_A8_F2_A1_FF_FF_FF_FF_FF_FF","*22 225 2 4 64 0 84 15 64 0 39 6 66 0 28 4 66 0 60 29 64 0","0204 8415 3906 2804 6029")
        row("*608_80_32_F2_04_18_02_FF_FF","*88 4 228 20 99 228 8 99 227 11 99 227 9 99","E414 E408 E30B E309")
        row("*608_84_BA_F2_18_02_FF_FF","*88 3 64 68 101 65 68 229 151 20 37","4044 4144 9714")
        row("*608_84_3D_F2_18_02_FF_FF","*88 4 108 30 229 100 30 37 104 30 37 113 30 37","6C1E 641E 681E 711E")
        row("*608_80_40_F2_04_18_02_FF_FF","*88 0","")
        check(AddressedFaultRead.gmRequests("*88 3 64 68 101 65 68 229 151 20 37").last().first=="9714")
        val mr=AddressedFaultProfile.MR
        val bs=AddressedFaultProfile.BS
        check(mr.describeActros(listOf("Код 0204","Код 8415","Код 3906","Код 2804","Код 6029")).all{"Справочно" in it})
        check(bs.describeActros(listOf("Код 4340")).single().contains("колеса"))
        check(!AddressedFaultProfile.GM.describeActros(listOf("Код 4340")).single().contains("колеса"))
    }
}
