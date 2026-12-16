package com.nitro.hotspot.alerts

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.SystemClock
import com.nitro.hotspot.utils.AndroidSystemBridge
import java.net.ConnectException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

data class GatewayPingMeasurement(
    val reachable: Boolean,
    val wifiConnected: Boolean,
    val latencyMs: Int?,
    val gatewayHost: String,
    val skippedInFlight: Boolean = false,
    val measuredAtMillis: Long = System.currentTimeMillis()
)

/**
 * Low-overhead, Wi-Fi-strict gateway latency pinger for MikroTik Hotspot (`10.0.0.1`).
 *
 * Architectural guarantees:
 * 1. Strictly binds every probe socket to the active `TRANSPORT_WIFI` [Network] via
 *    `wifiNetwork.socketFactory` — NEVER routes probes over cellular data or VPN.
 * 2. Uses a single lightweight TCP handshake on port 80 (with fast port 53 fallback if port 80
 *    explicitly refuses) so MikroTik handles zero HTTP/HTML/RADIUS parsing (<1ms router CPU).
 * 3. Enforces a hard <= 1000ms total timeout budget per probe.
 * 4. Enforces single-flight execution via [inFlight] so probes never stack or overlap.
 */
class NitroGatewayPinger(private val context: Context) {

    private val appContext = context.applicationContext
    private val inFlight = AtomicBoolean(false)

    suspend fun measureOnce(
        gatewayHost: String = NitroLiveNotificationMath.DEFAULT_GATEWAY_HOST,
        preferredWifiNetwork: Network? = null,
        timeoutMs: Int = NitroLiveNotificationMath.PING_TIMEOUT_MS
    ): GatewayPingMeasurement = withContext(Dispatchers.IO) {
        val cleanHost = NitroLiveNotificationMath.sanitizeGatewayHost(gatewayHost)
        val hardTimeout = timeoutMs.coerceIn(250, NitroLiveNotificationMath.PING_TIMEOUT_MS)

        if (!inFlight.compareAndSet(false, true)) {
            return@withContext GatewayPingMeasurement(
                reachable = false,
                wifiConnected = true,
                latencyMs = null,
                gatewayHost = cleanHost,
                skippedInFlight = true
            )
        }

        try {
            val wifiNetwork = resolvePureWifiNetwork(preferredWifiNetwork)
                ?: return@withContext GatewayPingMeasurement(
                    reachable = false,
                    wifiConnected = false,
                    latencyMs = null,
                    gatewayHost = cleanHost
                )

            val deadlineNanos = SystemClock.elapsedRealtimeNanos() + hardTimeout.toLong() * 1_000_000L
            val targetAddress = runCatching {
                InetAddress.getByName(cleanHost)
            }.getOrNull() ?: return@withContext GatewayPingMeasurement(
                reachable = false,
                wifiConnected = true,
                latencyMs = null,
                gatewayHost = cleanHost
            )

            // Primary: MikroTik Hotspot HTTP listener (TCP port 80) — zero HTTP body overhead
            val primaryAttempt = probeTcpPortOverWifi(
                wifiNetwork = wifiNetwork,
                address = targetAddress,
                port = 80,
                remainingTimeoutMs = remainingMs(deadlineNanos)
            )
            if (primaryAttempt.reachable) {
                return@withContext GatewayPingMeasurement(
                    reachable = true,
                    wifiConnected = true,
                    latencyMs = primaryAttempt.latencyMs,
                    gatewayHost = cleanHost
                )
            }

            // Secondary fallback (only if port 80 actively refused with RST and budget remains):
            // try MikroTik local DNS listener (port 53) or HTTPS (443) within remaining 1s budget
            val leftMs = remainingMs(deadlineNanos)
            if (primaryAttempt.activelyRefused && leftMs >= 180) {
                val fallbackAttempt = probeTcpPortOverWifi(
                    wifiNetwork = wifiNetwork,
                    address = targetAddress,
                    port = 53,
                    remainingTimeoutMs = leftMs
                )
                if (fallbackAttempt.reachable) {
                    return@withContext GatewayPingMeasurement(
                        reachable = true,
                        wifiConnected = true,
                        latencyMs = fallbackAttempt.latencyMs,
                        gatewayHost = cleanHost
                    )
                }
                // Even if port 53 also returned immediate TCP RST from 10.0.0.1, the gateway
                // kernel responded directly across Wi-Fi with measurable RTT.
                if (primaryAttempt.latencyMs != null && primaryAttempt.latencyMs in 1..hardTimeout) {
                    return@withContext GatewayPingMeasurement(
                        reachable = true,
                        wifiConnected = true,
                        latencyMs = primaryAttempt.latencyMs,
                        gatewayHost = cleanHost
                    )
                }
            }

            GatewayPingMeasurement(
                reachable = false,
                wifiConnected = true,
                latencyMs = null,
                gatewayHost = cleanHost
            )
        } finally {
            inFlight.set(false)
        }
    }

    private fun remainingMs(deadlineNanos: Long): Int {
        val diffNanos = deadlineNanos - SystemClock.elapsedRealtimeNanos()
        return (diffNanos / 1_000_000L).toInt().coerceAtLeast(0)
    }

    private fun resolvePureWifiNetwork(preferred: Network?): Network? {
        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return null
        val candidate = AndroidSystemBridge.findTargetWifiNetwork(appContext, preferred) ?: return null
        val caps = runCatching { cm.getNetworkCapabilities(candidate) }.getOrNull() ?: return null
        if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return null
        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return null
        return candidate
    }

    private data class TcpAttemptResult(
        val reachable: Boolean,
        val activelyRefused: Boolean,
        val latencyMs: Int?
    )

    private fun probeTcpPortOverWifi(
        wifiNetwork: Network,
        address: InetAddress,
        port: Int,
        remainingTimeoutMs: Int
    ): TcpAttemptResult {
        if (remainingTimeoutMs < 50) {
            return TcpAttemptResult(reachable = false, activelyRefused = false, latencyMs = null)
        }
        var socket: Socket? = null
        val startNanos = SystemClock.elapsedRealtimeNanos()
        return try {
            socket = wifiNetwork.socketFactory.createSocket()
            socket.tcpNoDelay = true
            socket.soTimeout = remainingTimeoutMs
            socket.connect(InetSocketAddress(address, port), remainingTimeoutMs)
            val elapsedMs = ((SystemClock.elapsedRealtimeNanos() - startNanos) / 1_000_000L)
                .toInt()
                .coerceAtLeast(1)
            TcpAttemptResult(reachable = true, activelyRefused = false, latencyMs = elapsedMs)
        } catch (ce: ConnectException) {
            // Connection refused means the host IP sent back a TCP RST packet directly
            val elapsedMs = ((SystemClock.elapsedRealtimeNanos() - startNanos) / 1_000_000L)
                .toInt()
                .coerceAtLeast(1)
            val isRefused = ce.message?.contains("ECONNREFUSED", ignoreCase = true) == true ||
                ce.message?.contains("refused", ignoreCase = true) == true
            TcpAttemptResult(
                reachable = false,
                activelyRefused = isRefused,
                latencyMs = if (isRefused) elapsedMs else null
            )
        } catch (_: Exception) {
            TcpAttemptResult(reachable = false, activelyRefused = false, latencyMs = null)
        } finally {
            runCatching { socket?.close() }
        }
    }
}
