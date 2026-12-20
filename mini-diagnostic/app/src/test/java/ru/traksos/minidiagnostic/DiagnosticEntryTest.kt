package ru.traksos.minidiagnostic
import org.junit.Test
class DiagnosticEntryTest {
    @Test fun previousPageRespectsPath(){
        check(DiagnosticPage.BRAND.parent(true,false)==DiagnosticPage.BLOCK)
        check(DiagnosticPage.BRAND.parent(false,false)==DiagnosticPage.MANUAL)
        check(DiagnosticPage.REVIEW.parent(false,true)==DiagnosticPage.TYPE)
        check(DiagnosticPage.GENERAL.parent(false,false)==DiagnosticPage.MODE)
    }
    @Test fun parameterLabelsStayReadable(){
        for(item in ExtraSnapshot.entries){
            check(item.section().isNotBlank())
            check(!item.driverTitle().contains("эксперимент",true))
            check(!item.driverTitle().contains("J1939"))
        }
    }
}