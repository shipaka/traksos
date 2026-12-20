package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniOfflineDtcPackTest {
    private val query=MiniDtcQuery(bySpn=false,value="0001AF",filterVehicle=true,kind="truck",
        make="Example",model="T1",year="2013",generation="G1",variant="V/1")
    private val scope=MiniOfflineDtcScope.from(query)!!
    private val exact=MiniOfflineDtcLabel("UDS","EXAMPLE","MR","0001AF","Сбой «А» / \"B\" \\")
    private val published=exact.copy(title="Сбой «А» / \"Б\" \\")
    private val version="a655c99e2cae15e9e7d451169c94a0a2525a6e9cd52aa0013181916d32adcf56"
    private val pack=MiniOfflineDtcPack(scope,listOf(published),"account",20L,version)
    private val code=MiniImportedFaultCode("UDS","0001AF")

    @Test fun validatesVersionAccountScopeAndExpiry(){
        // Digest from canonical Node JSON.stringify payload with Cyrillic, quote, slash and backslash.
        assertTrue(pack.usable(scope,"account",20L,10L))
        assertFalse(pack.copy(records=listOf(exact)).usable(scope,"account",20L,10L))
        assertFalse(pack.usable(scope.copy(variant="V/2"),"account",20L,10L))
        assertFalse(pack.usable(scope,"different-account",20L,10L))
        assertFalse(pack.usable(scope,"account",20L,20L))
        assertFalse(pack.usable(scope,"account",10L,10L))
        assertFalse(pack.copy(records=List(513){published}).usable(scope,"account",20L,10L))
    }

    @Test fun storedPackageLookupSeparatesAccountsAndExactVehicleVariants(){
        val origin="https://fixture.invalid"
        val other=scope.copy(variant="V/2")
        val scopes=listOf(scope,other)
        val accounts=listOf("fixture-account-a","fixture-account-b")
        val entries=scopes.flatMap { variant -> accounts.map { account -> variant to account } }
        val cacheKeys=entries.map { (variant,account) -> MiniOfflineDtcStore.key(variant,origin,account) }
        assertEquals(4,cacheKeys.toSet().size)
        val sentinel=mapOf(cacheKeys.first() to pack.encoded())
        assertNotNull(sentinel[MiniOfflineDtcStore.key(scope,origin,accounts.first())])
        cacheKeys.drop(1).forEach { assertNull(sentinel[it]) }
        assertNull(sentinel[MiniOfflineDtcStore.key(scope,"https://other.invalid",accounts.first())])
    }

    @Test fun usesOnlyExactProtocolEcuAndCode(){
        assertEquals(published.title,pack.label(code,"MR"))
        assertNull(pack.label(code,"BS"))
        assertNull(pack.label(code.copy(protocol="OEM"),"MR"))
        assertNull(pack.label(code.copy(code="01AF"),"MR"))
        assertNull(pack.copy(records=listOf(published,published.copy(make="OTHER"))).label(code,"MR"))
    }

    @Test fun refusesIncompleteOrWildcardScopes(){
        assertNull(MiniOfflineDtcScope.from(query.copy(variant="")))
        assertNull(MiniOfflineDtcScope.from(query.copy(model="*")))
        assertNull(MiniOfflineDtcScope.from(query.copy(year="")))
        assertNull(MiniOfflineDtcScope.from(query.copy(filterVehicle=false)))
        assertFalse(MiniOfflineDtcScope.from(query.copy(generation=""))!!.fields().containsKey("generation"))
    }
}
