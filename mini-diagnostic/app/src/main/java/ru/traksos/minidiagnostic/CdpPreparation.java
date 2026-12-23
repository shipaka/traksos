package ru.traksos.minidiagnostic;

// The two passes are identical on the recorded Scania S6 and ISO 7638 routes.
// The scan owns the adapter identity so switching devices between ECUs is rejected.
final class CdpPreparation {
    private CdpPreparation(){}
    static String run(KnorrRead.Link link, ScaniaS6.AdapterIdentity adapter){
        for(int i=0;i<2;i++){
            if(!KnorrRead.idle(link))return "BUSY";
            if(i==0 && !"*CDP+".equals(link.ask("*20A")))return "ADAPTER";
            if(!adapter.accepts(link.ask("*200")) || !"*3201".equals(link.ask("*201")) ||
               !"*128".equals(link.ask("*60b")) || !"*121".equals(link.ask("*60bc")))return "ADAPTER";
        }
        return "READY";
    }

}
