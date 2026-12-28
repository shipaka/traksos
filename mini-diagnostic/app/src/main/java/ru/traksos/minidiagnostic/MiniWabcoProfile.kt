package ru.traksos.minidiagnostic

// Manual lookup isolates local SPN numbers from generic SAE and from server requests.
internal enum class MiniWabcoProfile(val title:String, val find:(Int,Int)->String?) {
    SHACMAN(MiniShacmanEdc17.title,MiniShacmanEdc17::find),
    WISE15C(MiniWise15.title,MiniWise15::find),
    EC80(MiniBendix80.title,MiniBendix80::find),
    IABS("WABCO · Прицеп · iABS (MM19001)",MiniIabs::find),
    ECAS24("WABCO · OptiRide CAN II · 24 В",MiniEcas24::find),
    ECAS12("WABCO · OptiRide CAN II · 12 В",MiniEcas12::find),
    ABS_E("WABCO · ABS E (MM0112)",MiniAbsE::find),
    MBSP("WABCO · mBSP · 12 В",MiniWabcoMbsp::find);

    fun display(q:MiniDtcQuery):String? {
        if(!q.bySpn || !q.codeInputValid() || !q.fmiInputValid())return null
        val n=q.value.trim().toInt()
        val f=q.fmi.trim().toIntOrNull()
        val lines=(if(f==null)0..31 else f..f).mapNotNull{mode->
            find(n,mode)?.let{"FMI $mode · $it"}
        }
        if(lines.isEmpty())return "В этом справочнике нет совпадения. Сверьте блок, SPN и FMI."
        return "SPN $n\n"+lines.joinToString("\n")
    }
}
