package ru.traksos.minidiagnostic;

import org.junit.Test;
import static org.junit.Assert.*;

public class TrailerIso7638Test {
    private String run(String reply, String close) {
        String[] commands={"*203","*20A","*200","*201","*60b","*60bc","*203","*200","*201","*60b","*60bc",
            "*66B_1_125_18CEC8F1_18CEF1C8_000_0B_18CEC8F1_0B_01_3E_FF_FF_FF_FF_FF_100#","*606T","*607","*203"};
        String[] responses={"*0 2400","*CDP+","*123","*3201","*128","*121","*0 2400","*123","*3201",
            "*128","*121","*256",reply,close,"*0 2400"};
        int[] index={0};
        String result=TrailerIso7638.wabco(cmd -> {
            assertEquals(commands[index[0]],cmd);
            return responses[index[0]++];
        });
        assertEquals(close.equals("*1") ? 15 : 14,index[0]);
        return result;
    }
    @Test public void ackIsNotFaults(){
        assertEquals("TRANSPORT_ACK",run("*2","*1"));
        assertEquals("UNCLASSIFIED",run("*2 0","*1"));
        assertEquals("CLOSE_UNCONFIRMED",run("*2","*!"));
    }
    @Test public void silenceStillCloses(){assertEquals("NO_FRAME",run("","*1"));}
    @Test public void unknownNeverMeansEmpty(){assertEquals("UNCLASSIFIED",run("*256","*1"));}
    @Test public void refusal(){assertEquals("REFUSED",run("*!","*1"));}
    @Test public void failedClose(){assertEquals("CLOSE_UNCONFIRMED",run("","*!"));}
    @Test public void busyStopsBeforeSetup(){
        assertEquals("BUSY",TrailerIso7638.wabco(cmd -> {assertEquals("*203",cmd);return "*1 2400";}));
    }
}
