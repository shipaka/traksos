package ru.traksos.minidiagnostic;

import org.junit.Test;
import static org.junit.Assert.*;

public class MiniRecordedGroupsTest {
    private String marker(int offset,String name) {
        StringBuilder s=new StringBuilder("*90 128");
        for(int i=0;i<offset;i++)s.append(" 0");
        for(char c:name.toCharArray())s.append(' ').append((int)c);
        return s.toString();
    }

    @Test public void exactIdentityAndAddress() {
        String[] addresses={"17","2F","30","1E","27"};
        String[] names={"ICL ICL2","WABCO","APS","Hella","Scania CV AB"};
        int[] offsets={66,18,153,24,52};
        for(int i=0;i<names.length;i++){
            String line=marker(offsets[i],names[i]);
            assertFalse(MiniRecordedGroups.identity(addresses[i],line).isEmpty());
            assertEquals("",MiniRecordedGroups.identity(addresses[(i+1)%5],line));
            assertEquals("",MiniRecordedGroups.identity(addresses[i],marker(offsets[i]+1,names[i])));
            assertEquals("",MiniRecordedGroups.identity(addresses[i],"*256"));
        }
    }

    @Test public void rejectedProbesAreNotLists() {
        assertTrue(MiniRecordedGroups.probe("18","*! 0x02").contains("SIM 1"));
        assertTrue(MiniRecordedGroups.probe("1C","*! 0x02").contains("SIM 2"));
        assertEquals("",MiniRecordedGroups.probe("18","*256"));
        assertEquals("",MiniRecordedGroups.probe("19","*! 0x02"));
    }

    @Test public void replayBoundaries() {
        MiniFamilyRoutes routes=new MiniFamilyRoutes();
        String open="*66A_1_250_18DA1EFA_18DAFA1E_000_0";
        String[] sequence={open,"*256","*608_1A_80",marker(24,"Hella"),"*608_17_FF_FF","*87 0",
            open,"*256","*608_1A_80",marker(24,"Hella"),"*608_17_FF_FF","*87 1"};
        for(int i=0;i<sequence.length;i++)routes.feed("lab",i%2==0,sequence[i],i+1,i+1L);
        assertEquals(2,routes.faults().size());
        assertTrue(routes.faults().get(0).contains("VIS"));
        assertFalse(routes.faults().get(1).contains("VIS"));
    }
}
