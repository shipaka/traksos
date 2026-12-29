package ru.traksos.minidiagnostic

import org.junit.Test

class MiniOpeningBatchTest {
    @Test fun neverMergeSeparateSessions(){
        val cmd=MiniProfileIndex.rows.first{it.key=="18DAF210" && it.opening.startsWith("*668_")}.opening
        val frames=listOf(cmd,"*256","*606T","*98 241 145 65","*608_19_02_FF","*89 2 255 0 4 171 9","*607","*1")
        fun scan(x:List<String>)=MiniOpeningBatch.scan(x.joinToString("\n"))
        val hit=scan(frames).single()
        check(hit.exact.size==4 && hit.channel.any{it.startsWith("Renault Trucks")})
        check(hit.codes?.single()?.startsWith("0004AB")==true)
        check(scan(frames.dropLast(1)).single().codes==null)
        check(scan(frames.take(4)+cmd+frames.drop(4)).all{it.codes==null})
        check(scan(frames.map{if(it.startsWith("*98"))"*255" else it}).single().codes==null)
    }
    @Test fun scaniaListAfterIdentity(){
        val cmd=MiniProfileIndex.rows.first{it.opening.startsWith("*66A_1_250_")}.opening
        val frames=listOf(cmd,"*256","*608_1A_80","*90 128 65 66 67 68","*608_17_FF_FF","*87 0","*607","*1")
        check(MiniOpeningBatch.scan(frames.joinToString("\n")).single().codes?.isEmpty()==true)
    }
    @Test fun templatesAreNotFieldEvidence(){
        val man=MiniProfileIndex.rows.filter{it.state=="k3" && it.make=="MAN"}
        val result=MiniOpeningBatch.scan(man.joinToString("\n"){"*6"+it.pattern})
        check(result.size==16 && result.all{it.exact.isEmpty() && it.template.isNotEmpty() && it.codes==null})
    }
}
