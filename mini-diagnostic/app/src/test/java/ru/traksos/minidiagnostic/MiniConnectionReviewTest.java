package ru.traksos.minidiagnostic;

import java.util.*;
import org.junit.Test;
import static org.junit.Assert.*;

public class MiniConnectionReviewTest {
    private static final String TX="*66A_1_250_18DA27FA_18DAFA27_000_0";
    private static final String INDEX="MINI-ROUTES-1\na\t1\t18DAFA27\t6A_1_250_*\nb\t2\t18DAFA27\t6A_1_250_18DA27FA_*\nc\t1\t18DAFA27\t6A_1_500_*\nd\t1\t27\t6A_1_250_*\ne\t1\t18DAFA27\t6A_1_250_18DA28FA_*";
    @Test public void routeOnly(){
        List<String> rows=MiniConnectionReview.parse(INDEX);
        String r=MiniConnectionReview.review(rows,TX,"*!","*608_1A_80","*90 128 1 2 3 4");
        assertTrue(r.contains("Кандидаты по маршруту · 2"));
        assertTrue(r.contains("Открытие не подтверждено"));
        assertTrue(MiniConnectionReview.review(rows,TX,"*256","*608_1A_80","*! 0x02").contains("отказ идентификации"));
        for(String bad:new String[]{TX+"_",TX.replace("27FA","28FA"),TX.replace("250","500"),TX.replace("_1_","_2_")})
            assertTrue(MiniConnectionReview.review(rows,bad,"*256","","").startsWith("Формат"));
        assertTrue(MiniConnectionReview.review(rows,"*652_1","*256","","").startsWith("Список типов"));
    }
    @Test public void fieldMatch(){
        assertTrue(MiniConnectionReview.sameTx("*608_1A_80","08_1A_80"));
        assertFalse(MiniConnectionReview.sameTx("*608_1A_80_00","08_1A_80"));
        assertFalse(MiniConnectionReview.sameTx("*608_1A_80","08_1A_8F"));
    }
    @Test(expected=IllegalArgumentException.class) public void duplicates(){
        MiniConnectionReview.parse(INDEX+"\na\t1\t18DAFA27\t6A_1_250_*");
    }
}
