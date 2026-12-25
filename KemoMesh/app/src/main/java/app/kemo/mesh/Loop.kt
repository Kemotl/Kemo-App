package app.kemo.mesh

import android.util.Log
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/** One thread that owns the engine's state, so nothing needs locks. */
class Loop(name: String) {
    class Timer(private val f: ScheduledFuture<*>?) { fun cancel() { f?.cancel(false) } }

    private val exec = Executors.newSingleThreadScheduledExecutor { Thread(it, name) }

    private fun safely(f: () -> Unit) = Runnable { try { f() } catch (e: Exception) { Log.e("buzz", "engine task failed", e) } }

    fun post(f: () -> Unit) { try { exec.execute(safely(f)) } catch (e: RejectedExecutionException) { /* shutting down */ } }
    fun later(ms: Long, f: () -> Unit) = Timer(try { exec.schedule(safely(f), ms, TimeUnit.MILLISECONDS) } catch (e: RejectedExecutionException) { null })
    fun every(ms: Long, f: () -> Unit) = Timer(exec.scheduleWithFixedDelay(safely(f), ms, ms, TimeUnit.MILLISECONDS))
    fun <T> ask(f: () -> T): Future<T> = exec.submit<T> { f() }
    fun stop() { exec.shutdown(); exec.awaitTermination(5, TimeUnit.SECONDS) }
}
