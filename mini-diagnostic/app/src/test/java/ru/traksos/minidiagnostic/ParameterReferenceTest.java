package ru.traksos.minidiagnostic;

import java.io.IOException;
import org.junit.Test;
import static org.junit.Assert.*;

public class ParameterReferenceTest {
    @Test public void searchTopicsOffline() {
        ParameterReference index = ParameterReference.summary();
        assertEquals(53, index.search("").size());
        assertTrue(index.search("СКАНИЯ давление").stream().anyMatch(s -> s.contains("давление 19")));
        assertFalse(index.search("volvo температура").isEmpty());
        assertTrue(index.search("Scania Volvo").isEmpty());
        int count = 0;
        for (String item : index.search(""))
            count += Integer.parseInt(item.split("всего ")[1].split(" ")[0]);
        assertEquals(849, count);
    }

    @Test public void sourceAndUnitsStayOnTheirOwnRow() throws Exception {
        ParameterReference index = new ParameterReference();
        index.addLine("hd_scania_aps2.html;scania;Датчик;давление;бар;Проверка");
        index.addLine("sample.html;ivecoeurocargo;\"Уровень, \"\"A\"\"\";положение;мм;Уточнить");
        assertEquals(1, index.search("скания APS2 бар").size());
        assertEquals(0, index.search("скания мм").size());
        assertTrue(index.search("ивеко мм").get(0).contains("Уровень, \"A\""));
    }

    @Test(expected = IOException.class) public void rejectWrongVersion() throws Exception {
        ParameterReference.load(new byte[ParameterReference.SIZE]);
    }
    @Test(expected = IOException.class) public void rejectTruncated() throws Exception {
        ParameterReference.load(new byte[10]);
    }
}
