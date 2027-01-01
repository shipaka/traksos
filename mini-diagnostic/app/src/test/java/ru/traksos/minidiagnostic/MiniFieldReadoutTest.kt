package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniFieldReadoutTest {
    private val query=MiniDriverStep.Engine(MiniObdVehicle.FIELD_AUTO)
    private val samples=listOf("P0087\nСохранённая","P0087\nОжидает подтверждения",
        "P0107\nСохранённая","P0027\nСохранённая")
    private val row=MiniScanBlock("OBD_ENGINE","Двигатель",samples,false,responded=true,
        obdDescriptions=mapOf("P0087" to "Исходное значение"))
    private val data=MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,
        "Сохранённые · 3\nP0087 — Исходное значение\nU9999 — неизвестно",blocks=listOf(row))

    @Test fun exactNAndFOnlyUseFourCylinderReferencePreservingBothStatuses(){
        val groups=miniDriverIndex.entries.single{it.key.maker=="Isuzu"}.value
        for(family in listOf(MiniFieldKind.ELF,MiniFieldKind.FORWARD)){
            val p=family.choices(groups).single{it.first.contains("4HK1")}.second
            val enriched=MiniFieldReadout.apply(p,query,data)
            val actual=enriched.blocks.single()
            assertEquals(row.codes,actual.codes)
            assertFalse(actual.complete)
            assertTrue("4HK1" in enriched.message)
            assertTrue("Исходное значение" in enriched.message)
            assertTrue("U9999 — неизвестно" in enriched.message)
            assertTrue("4HK1" in actual.obdDescriptions.getValue("P0027"))
            assertNull(actual.obdDescriptions["P0107"])
            assertTrue(MiniFieldReadout.comparisons(p,enriched.blocks).isEmpty())
            assertSame(data,MiniFieldReadout.apply(p,MiniDriverStep.Scania,data))
            assertSame(data,MiniFieldReadout.apply(p.copy(requirement=""),query,data))
        }
    }

    @Test fun remainingModelsDoNotSelectAnEngineOrMatchJ1939AsObd(){
        for(family in MiniFieldKind.entries){
            val p=MiniDriverPlan.field(family)
            assertSame(data,MiniFieldReadout.apply(p,query,data))
            val refs=MiniFieldReadout.comparisons(p,data.blocks)
            when(family){
                MiniFieldKind.FORWARD -> {
                    assertEquals(3,refs.size)
                    val common=refs.single{it.startsWith("P0087\n")}
                    assertTrue("4HK1" in common && "6HK1" in common)
                    assertTrue("4HK1" !in refs.single{it.startsWith("P0107\n")})
                }
                MiniFieldKind.ELF -> {
                    assertEquals(2,refs.size)
                    assertFalse(refs.any{"6HK1" in it})
                }
                else -> assertTrue(refs.isEmpty())
            }
            for(bad in listOf(row.copy(id="CAN_6_14_500/0"),row.copy(networkSystem=TruckSystem.ENGINE),
                row.copy(linkOnly=true),row.copy(responded=false),row.copy(codes=listOf("P0087\nSA 11","P0107"))))
                assertTrue(MiniFieldReadout.comparisons(p,listOf(bad)).isEmpty())
        }
    }

    @Test fun networkSeparatesAddressesAndNeverReportsMissingAsZero(){
        val one=MiniScanBlock("CAN_6_14_500/3","Коробка передач",listOf("x"),false,
            networkSystem=TruckSystem.TRANSMISSION,activeResult="1",storedResult="нет ответа")
        val two=one.copy(id="CAN_6_14_500/11",networkSystem=TruckSystem.BRAKES,activeResult="нет",storedResult="1")
        val third=one.copy(id="CAN_6_14_500/23",title="Приборы",networkSystem=TruckSystem.INSTRUMENTS)
        val rows=listOf(one,two,third,one.copy(id="CAN_6_14_250/91"))
        val report=MiniFieldNetwork.ISUZU_F_B67.summary(rows,true)
        assertTrue("SA 03 · активные — 1 · сохранённые — нет ответа" in report)
        assertTrue("SA 0B · активные — нет · сохранённые — 1" in report)
        assertTrue("Приборы · SA 17" in report)
        assertFalse("SA 5B" in report)
        assertFalse("SA 03" in MiniFieldNetwork.ISUZU_PSI_2021.summary(rows))
    }

    @Test fun engineReportMayMentionEightOtherSystemsWithoutAddingResponders(){
        val observed=requireNotNull(MiniObdCan.codes("*01 43 08 C1 01 C1 03 C1 21 C1 29 C1 32 C1 40 C1 55 C1 67",3))
        val original=observed.map{it+"\nСохранённая"}+"U0121\nОжидает подтверждения"
        val engine=row.copy(codes=original,obdDescriptions=MiniObdCan.descriptions(MiniObdVehicle.FIELD_AUTO,observed))
        val input=data.copy(blocks=listOf(engine))
        for(family in MiniFieldKind.entries){
            val p=MiniDriverPlan.field(family)
            val reply=MiniFieldReadout.apply(p,query,input)
            assertSame(input,reply)
            assertEquals(original,reply.blocks.single().codes)
            val view=requireNotNull(MiniFieldReadout.communication(p,reply.blocks))
            assertTrue("не опрошены" in view && "ABS" in view && "КПП" in view)
            for(code in observed)assertEquals(1,view.lines().count{it.startsWith(code+" · ")})
            assertNull(MiniFieldReadout.communication(p,listOf(engine.copy(responded=false))))
            assertNull(MiniFieldReadout.communication(p,listOf(engine.copy(codes=listOf("U0121","U0101\nSA 11")))))
            assertNull(MiniFieldReadout.communication(p,listOf(engine.copy(id="CAN_6_14_500/11"))))
        }
        assertNull(MiniFieldReadout.communication(MiniDriverPlan.isuzuFNetwork(),input.blocks))
    }

    @Test fun sameU0110HasTwoMeaningsOnForwardWithoutAssumingThatItHasA6HK1(){
        val observed=requireNotNull(MiniObdCan.codes("*01 47 01 C1 10",7))
        val original=observed.map{it+"\nОжидает подтверждения"}
        val labels=MiniObdCan.descriptions(MiniObdVehicle.FIELD_AUTO,observed)
        val input=data.copy(message="U0110 — "+labels.getValue("U0110"),
            blocks=listOf(row.copy(codes=original,obdDescriptions=labels)))
        val p=MiniDriverPlan.field(MiniFieldKind.FORWARD)
        val reply=MiniFieldReadout.apply(p,query,input)
        val actual=reply.blocks.single()
        assertEquals(original,actual.codes)
        val desc=actual.obdDescriptions.getValue("U0110")
        assertTrue("6HK1" in desc && "турбины" in desc && "электродвигатель" in desc)
        assertTrue(desc in reply.message)
        assertEquals(desc,requireNotNull(miniDriverFault(actual,0)).description)
        assertNull(MiniFieldReadout.communication(p,reply.blocks))
        for(family in MiniFieldKind.entries.filter{it!=MiniFieldKind.FORWARD}){
            assertSame(input,MiniFieldReadout.apply(MiniDriverPlan.field(family),query,input))
        }
    }

    @Test fun exhaustNumberingAndDpdLearningStayScopedAndNeverPickASensor(){
        val observed=requireNotNull(MiniObdCan.codes("*01 43 05 05 45 05 46 20 32 20 33 24 56",3))
        val original=observed.map{it+"\nСохранённая"}
        val labels=MiniObdCan.descriptions(MiniObdVehicle.FIELD_AUTO,observed)
        val input=data.copy(blocks=listOf(row.copy(codes=original,obdDescriptions=labels)))
        val groups=miniDriverIndex.entries.single{it.key.maker=="Isuzu"}.value
        for(family in listOf(MiniFieldKind.ELF,MiniFieldKind.FORWARD)){
            val exact=family.choices(groups).single{it.first.contains("4HK1")}.second
            for(plan in listOf(exact,MiniDriverPlan.field(family))){
                val actual=MiniFieldReadout.apply(plan,query,input).blocks.single()
                assertEquals(original,actual.codes)
                for(code in observed.take(4)){
                    val name=actual.obdDescriptions.getValue(code)
                    assertTrue("Нумерация" in name && "4HK1" in name && labels.getValue(code) in name)
                    assertTrue(MiniIsuzu4HK1.labels.getValue(code) in name)
                }
                assertEquals(plan.fieldKind==MiniFieldKind.FORWARD,
                    "6HK1" in actual.obdDescriptions.getValue("P2456"))
            }
        }
        assertSame(input,MiniFieldReadout.apply(MiniDriverPlan.field(MiniFieldKind.NOVUS),query,input))
    }

    @Test fun resultForCurrentVehicleHasBothStatusesButNoRawContentOrPriorVisit(){
        val p=MiniDriverPlan.field(MiniFieldKind.FORWARD)
        val a=requireNotNull(MiniFieldVisit.start(p))
        val b=requireNotNull(MiniFieldVisit.start(p))
        val input=row.copy(codes=listOf("U0110\nСохранённая","U0110\nОжидает подтверждения","P0546\nСохранённая",
            "C0011\nСохранённая","P0101\nprivate"),title="private",readNote="private",ecuIdentity="private",
            obdDescriptions=mapOf("U0110" to "private"))
        val result=MiniFieldReadout.resultText(p,a,listOf(input))
        assertTrue(a.id in result && b.id !in result && "private" !in result)
        assertTrue("Сохранённая · U0110" in result && "Ожидает подтверждения · U0110" in result)
        assertTrue("Нумерация" in result && "6HK1" in result && "C0011" in result)
        assertTrue("Неполный ответ" in result && "кодов нет" !in result)
        val silent=MiniFieldReadout.resultText(p,b,emptyList())
        assertTrue(b.id in silent && a.id !in silent && "не получены" in silent && "U0110" !in silent)
        val zero=MiniFieldReadout.resultText(p,b,listOf(input.copy(codes=emptyList(),complete=true,readNote=null)))
        assertTrue("кодов нет" in zero)
        val novus=MiniDriverPlan.field(MiniFieldKind.NOVUS)
        val other=MiniFieldReadout.resultText(novus,requireNotNull(MiniFieldVisit.start(novus)),listOf(input))
        assertFalse("6HK1" in other || "4HK1" in other)
    }

    @Test fun driverTextUsesOnlyAnsweringAddressesWithTheirOwnStatus(){
        val p=MiniDriverPlan.isuzuFNetwork()
        val visit=requireNotNull(MiniFieldVisit.start(p))
        val one="00 FF 6E 00 03 02 FF FF"
        val zero="00 FF 00 00 00 00 FF FF"
        val rows=miniScanRows(MiniFieldNetwork.route,CdpJ1939Envelope.parseLogical("03 $one&00 $zero"),
            CdpJ1939Envelope.parseLogical("0B $one&00 $zero"),true,true)
        val text=MiniFieldReadout.resultText(p,visit,rows.map{it.copy(title="private",ecuIdentity="private")}+row)
        assertTrue("КПП · SA 03" in text && "Тормоза / ABS · SA 0B" in text)
        assertTrue("Активная · SPN 110 / FMI 3" in text && "Сохранённая · SPN 110 / FMI 3" in text)
        assertEquals(2,text.lines().count{it=="Неполный ответ."})
        assertEquals(1,text.lines().count{it=="Оба списка получены и пусты."})
        assertFalse("P0087" in text || "private" in text)
        assertTrue("не подтверждены" in MiniFieldReadout.resultText(p,visit,emptyList()))
    }
}
