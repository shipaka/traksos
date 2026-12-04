package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniReferenceSearchTest{
    @Test fun caseInsensitiveAndMultipleWords(){
        assertTrue(miniReferenceTitleMatches("WABCO Trailer EBS","wabco ebs"))
        assertTrue(miniReferenceTitleMatches("Knorr-Bremse TEBS G2","  knorr  g2  "))
        assertFalse(miniReferenceTitleMatches("WABCO Trailer EBS","knorr"))
        assertTrue(miniReferenceTitleMatches("Haldex EB+",""))
    }
}
