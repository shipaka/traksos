package ru.traksos.minidiagnostic

/** One fixed J1587 engine request, CDP+ 3201. Link is the same synchronous
 * CR-stripped transport as CdpPreparation. No physical route is registered
 * until the J1708 cable / vehicle combination is established. */
internal object MiniLegacySession {
    const val ENGINE="*66F_80"
    const val TABLE="*608_00_C2"
    enum class Status { ADAPTER, BUSY, CABLE, OPEN, NO_TABLE, BAD_TABLE, TABLE_RECEIVED, INTERRUPTED }
    data class Result(val status:Status,val records:List<LegacyTruckDtc>?=null,
        val closed:Boolean=false) {
        // CDP+ omits the actual source MID. This is only a completed
        // table exchange, never a vehicle-wide or source-confirmed result.
        val completeExchange: Boolean get() = status == Status.TABLE_RECEIVED && records != null && closed
    }

    fun readEngine(link:KnorrRead.Link):Result {
        var opened=false
        var closed=false
        val result=try {
            when(CdpPreparation.run(link,ScaniaS6.AdapterIdentity())){
                "BUSY" -> return Result(Status.BUSY)
                "READY" -> Unit
                else -> return Result(Status.ADAPTER)
            }
            // No selector suffix. Leave the firmware's cable check enabled.
            when(link.ask(ENGINE)){
                "*Wrong cable!" -> return Result(Status.CABLE)
                "*1" -> opened=true
                else -> return Result(Status.OPEN)
            }
            val rx=link.ask(TABLE)
            val codes=TruckJ1587.cdpRecords(rx)
            when {
                rx=="*255" -> Result(Status.NO_TABLE)
                codes==null -> Result(Status.BAD_TABLE)
                else -> Result(Status.TABLE_RECEIVED,codes)
            }
        } catch(e:InterruptedException){
            Thread.currentThread().interrupt()
            Result(Status.INTERRUPTED)
        } catch(_:Exception){
            Result(Status.INTERRUPTED)
        } finally {
            if(opened)try {
                closed=link.ask("*607")=="*1" && KnorrRead.idle(link)
            }catch(e:InterruptedException){
                Thread.currentThread().interrupt()
            }catch(_:Exception){closed=false}
        }
        return result.copy(closed=closed)
    }
}
