package ru.traksos.minidiagnostic

import org.junit.Test

class ActrosRecordedDetailsTest {
    @Test fun recordedPairs() {
        fun row(p: AddressedFaultProfile, command: String, raw: String) {
            val list = "*88 1 " + raw.split(' ').drop(2).take(3).joinToString(" ")
            val code = p.screenCodes(list).single().removePrefix("Код ")
            check(ActrosRecordedDetails.requests(p,list) == listOf(code to command))
            check(ActrosRecordedDetails.requests(p,list+" 0").isEmpty())
            val result = checkNotNull(ActrosRecordedDetails.record(p,code,raw))
            check(p.actrosText("Код $code\n$result") == p.actrosText("Код $code"))
            check(ActrosRecordedDetails.record(p,code,raw+" 0")==null)
            check(ActrosRecordedDetails.record(p,code,raw.replaceFirst("*87 1 ","*87 1 256 "))==null)
        }
        row(AddressedFaultProfile.ECU_20,"*608_83_20_F2_17_2B_14","*87 1 43 20 99 126 15 12 82 11 41")
        row(AddressedFaultProfile.ECU_3D,"*608_83_3D_F2_17_64_1E","*87 1 100 30 37 200 1 12 72 11 18")
        row(AddressedFaultProfile.ECU_3D,"*608_83_3D_F2_17_68_1E","*87 1 104 30 37 127 3 12 80 10 48")
        row(AddressedFaultProfile.ECU_3D,"*608_83_3D_F2_17_68_20","*87 1 104 32 37 32 3 12 68 13 55")
        row(AddressedFaultProfile.ECU_3D,"*608_83_3D_F2_17_69_1E","*87 1 105 30 229 0 129 12 72 16 7")
        row(AddressedFaultProfile.ECU_3D,"*608_83_3D_F2_17_6C_1E","*87 1 108 30 101 0 1 12 72 16 7")
        row(AddressedFaultProfile.ECU_3D,"*608_83_3D_F2_17_71_1E","*87 1 113 30 37 127 3 12 80 10 48")
        row(AddressedFaultProfile.ECU_91,"*608_80_91_F2_03_17_29_C8","*87 1 41 200 35 251 4 12 52 2 27")
        row(AddressedFaultProfile.ECU_91,"*608_80_91_F2_03_17_29_C9","*87 1 41 201 35 57 1 12 64 15 6")
        row(AddressedFaultProfile.ECU_91,"*608_80_91_F2_03_17_2A_C8","*87 1 42 200 35 166 3 12 76 11 10")
        row(AddressedFaultProfile.ECU_91,"*608_80_91_F2_03_17_51_34","*87 1 81 52 37 142 1 12 56 21 11")
        row(AddressedFaultProfile.ECU_91,"*608_80_91_F2_03_17_65_1E","*87 1 101 30 37 2 1 12 112 9 36")
        row(AddressedFaultProfile.ECU_91,"*608_80_91_F2_03_17_65_22","*87 1 101 34 37 238 1 12 40 11 39")
        row(AddressedFaultProfile.ECU_91,"*608_80_91_F2_03_17_66_22","*87 1 102 34 37 21 15 12 104 11 45")
        row(AddressedFaultProfile.ECU_91,"*608_80_91_F2_03_17_68_1E","*87 1 104 30 229 0 129 12 72 16 6")
        row(AddressedFaultProfile.ECU_91,"*608_80_91_F2_03_17_69_1E","*87 1 105 30 101 0 1 12 72 16 6")
        row(AddressedFaultProfile.ECU_91,"*608_80_91_F2_03_17_6B_1E","*87 1 107 30 101 0 1 12 104 12 28")
        row(AddressedFaultProfile.ECU_91,"*608_80_91_F2_03_17_6C_1E","*87 1 108 30 37 239 15 12 40 10 30")
        row(AddressedFaultProfile.ECU_97,"*608_83_97_F2_17_23_17","*87 1 35 23 99 0 15 6 67 13 0")
        row(AddressedFaultProfile.ECU_9D,"*608_83_9D_F2_17_02_00","*87 1 2 0 35 255 1 5 112 1 38 6")
    }
    @Test fun isolation() {
        val d = ActrosRecordedDetails
        for (p in AddressedFaultProfile.entries) {
            check(d.requests(p,"*88 0").isEmpty())
            if (p!=AddressedFaultProfile.ECU_97) check(d.requests(p,"*88 1 35 23 99").isEmpty())
        }
        check(d.requests(AddressedFaultProfile.ECU_91,"*88 8 104 30 101 105 30 101 107 30 101 41 200 35 42 200 35 108 30 229 101 30 37 102 34 37").size==5)
        check(d.record(AddressedFaultProfile.ECU_91,"681E","*87 1 105 30 101 0 15 12 80 17 25")==null)
    }
}
