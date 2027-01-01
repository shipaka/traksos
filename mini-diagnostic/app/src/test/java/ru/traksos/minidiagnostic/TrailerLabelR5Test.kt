package ru.traksos.minidiagnostic

class TrailerLabelR5Test {
    @org.junit.Test fun completeLabelsOnly() {
    val index = MiniOemLabelIndex
    val entries = """4005000820|VCS II
4005000830|VCS II
4005000840|VCS II
4005000860|VCS II
4005000880|VCS II
4015000700|VCS II
4015000810|VCS II
4015000820|VCS II
4015000830|VCS II
4015000840|VCS II
4015000860|VCS II
4025000700|VCS II
4025000810|VCS II
4025000820|VCS II
4025000830|VCS II
4025000840|VCS II
4025000860|VCS II
4461080310|VCS
4461080320|VCS
4461080350|VCS
4461080400|VCS
4461080410|VCS
4461080450|VCS
4461220700|TEBS-E / TEBS-E Light
4461220800|TEBS-E / TEBS-E Light
4461451002|TEBS-D
4462907000|TEBS-E / TEBS-E Light
4471080850|VCS II
4481080850|VCS II
4801020007|TEBS-D
4801020100|TEBS-D
4801020107|TEBS-D
4801020140|TEBS-D
4801020147|TEBS-D
4801020150|TEBS-D
4801020200|TEBS-D
4801020307|TEBS-E / TEBS-E Light
4801020310|TEBS-E / TEBS-E Light
4801020330|TEBS-E / TEBS-E Light
4801020340|TEBS-E / TEBS-E Light
4801020350|TEBS-E / TEBS-E Light
4801020360|TEBS-E / TEBS-E Light
4801020370|TEBS-E
4801020380|TEBS-E
4801020390|TEBS-E
4801020400|TEBS-E
4801020410|TEBS-E
4801020420|TEBS-E
4801020430|TEBS-E
4801020440|TEBS-E
4801020450|TEBS-E
4801020460|TEBS-E
4801020470|TEBS-E
4801020480|TEBS-E
4801020490|TEBS-E
4801020500|TEBS-E
4801020510|TEBS-E
4801020520|TEBS-E
4801020530|TEBS-E
4801020540|TEBS-E
4801020550|TEBS-E
4801020560|TEBS-E
4801020570|TEBS-E
4801020580|TEBS-E
4801020590|TEBS-E
4801020607|TEBS-E / TEBS-E Light
4801020610|TEBS-E / TEBS-E Light
4801020650|TEBS-E / TEBS-E Light
4801020670|TEBS-E
4801020680|TEBS-E
4801020690|TEBS-E
4801020700|TEBS-E
4801020710|TEBS-E
4801020720|TEBS-E
4801020730|TEBS-E
4801020740|TEBS-E
4801020750|TEBS-E
4801020760|TEBS-E
4801020770|TEBS-E
4801020780|TEBS-E
4801020790|TEBS-E
4801020810|TEBS-E
4801020820|TEBS-E
4801020830|TEBS-E
4801020850|TEBS-E
4801020860|TEBS-E
4801020870|TEBS-E
4801020880|TEBS-E""".lines()
    check(entries.size == 88)
    check(entries.map { it.substringBefore('|') }.distinct().size == entries.size)
    for (s in entries) {
        val n = s.substringBefore('|')
        val found = index.find(n).single()
        check(found.identifier == n && found.system == s.substringAfter('|'))
        check(found.source == "asTrailerLabel")
        for (sep in listOf(" ", "-", ".")) check(index.find(n.chunked(3).joinToString(sep)).single()==found)
        check(index.byPart(n)==null)
        for (partial in listOf(n.take(9), n + "0", "*"+n, n.take(4)+"/"+n.drop(4))) {
            check(index.find(partial).none { it.source == "asTrailerLabel" })
        }
    }
    check(index.find("480 102 030 0").single().source == "wbasic")
    check(index.byPart("4801020600")?.source == "wprem")
    check(index.find("4801020630").single().source == "wpem")
    check(index.rows.none { it.source == "asTrailerLabel" })
    check(index.find("TEBS").none { it.source == "asTrailerLabel" })
    }
}
