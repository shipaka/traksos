package ru.traksos.minidiagnostic

/**
 * One immutable state for the simulated trailer scan. A generation prevents
 * delayed progress or completion from a cancelled scan replacing a newer one.
 * This class has no vehicle transport or diagnostic side effects.
 */
internal data class MiniTrailerScan<T> private constructor(
    val generation: Long,
    val running: Boolean,
    val progress: Int,
    val report: T?
) {
    companion object {
        fun <T> idle(): MiniTrailerScan<T> = MiniTrailerScan(0, false, 0, null)
    }

    fun start(): MiniTrailerScan<T> =
        if (running) this else MiniTrailerScan(generation + 1, true, 0, null)

    fun reset(): MiniTrailerScan<T> = MiniTrailerScan(generation + 1, false, 0, null)

    // Opening help or adapter settings cancels an active scan, not its saved report.
    fun cancel(): MiniTrailerScan<T> = if (running) reset() else this

    fun accepts(token: Long): Boolean = running && generation == token

    fun advance(token: Long, percent: Int): MiniTrailerScan<T> =
        if (accepts(token)) copy(progress = maxOf(progress, percent.coerceIn(0, 95))) else this

    fun finish(token: Long, result: T): MiniTrailerScan<T> =
        if (accepts(token)) MiniTrailerScan(generation, false, 100, result) else this
}
