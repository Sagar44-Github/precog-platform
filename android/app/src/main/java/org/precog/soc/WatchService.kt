package org.precog.soc

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.IBinder
import android.webkit.CookieManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Watches the simulation while the app is in the background, and shows notifications.
 *
 * It asks the laptop itself every few seconds, with the login of the web page. That needs no Google account, no Firebase
 * and no internet, only the shared Wi-Fi. Android shows a permanent line while it runs; "Stop" there ends it.
 */
class WatchService : Service() {
    @Volatile private var running = false
    private val notices = Notices()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        val server = intent?.getStringExtra(SERVER)
        if (server == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        createChannels(this)
        ServiceCompat.startForeground(this, WATCH_ID, permanentLine(), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        if (!running) {
            running = true
            thread(name = "precog-watch") { watch(server) }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        running = false
        super.onDestroy()
    }

    /** Android 15 ends long background work after some hours; stop cleanly then. */
    override fun onTimeout(startId: Int, fgsType: Int) = stopSelf()

    private fun watch(server: String) {
        while (running) {
            val answer = read("$server/api/x/mobile/news")
            if (answer.first == 401) break // signed out: nothing to watch
            answer.second?.let { body ->
                val news = try { notices.from(JSONObject(body)) } catch (_: Exception) { emptyList() }
                if (!MainActivity.visible) news.takeLast(MOST_AT_ONCE).forEach { show(this, it) }
            }
            try { Thread.sleep(EVERY_MS) } catch (_: InterruptedException) { break }
        }
        stopSelf()
    }

    private fun read(address: String): Pair<Int, String?> {
        var connection: HttpURLConnection? = null
        return try {
            connection = (URL(address).openConnection() as HttpURLConnection).apply {
                connectTimeout = 4000
                readTimeout = 6000
                instanceFollowRedirects = false
                CookieManager.getInstance().getCookie(address)?.let { setRequestProperty("Cookie", it) }
            }
            val code = connection.responseCode
            code to if (code == 200) connection.inputStream.bufferedReader().use { it.readText() } else null
        } catch (_: Exception) {
            0 to null // the laptop is out of reach for a moment: keep trying
        } finally {
            connection?.disconnect()
        }
    }

    private fun permanentLine(): Notification {
        val stop = PendingIntent.getService(this, 1, Intent(this, WatchService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(this, WATCH_CHANNEL)
            .setSmallIcon(R.drawable.ic_notice)
            .setContentTitle(getString(R.string.watch_title))
            .setContentText(getString(R.string.watch_text))
            .setContentIntent(openPage(this, Notices.HOME, 0))
            .addAction(0, getString(R.string.watch_stop), stop)
            .setOngoing(true)
            .build()
    }

    companion object {
        private const val WATCH_ID = 1
        private const val EVERY_MS = 3000L
        private const val MOST_AT_ONCE = 3
        private const val STOP = "org.precog.soc.STOP"
        private const val SERVER = "server"
        private const val WATCH_CHANNEL = "watch"
        private const val ALERT_CHANNEL = "alerts"

        fun start(context: Context, server: String) =
            ContextCompat.startForegroundService(context, Intent(context, WatchService::class.java).putExtra(SERVER, server))

        fun stop(context: Context) = context.stopService(Intent(context, WatchService::class.java))

        fun createChannels(context: Context) {
            val manager = context.getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(NotificationChannel(ALERT_CHANNEL, context.getString(R.string.channel_alerts), NotificationManager.IMPORTANCE_HIGH))
            manager.createNotificationChannel(NotificationChannel(WATCH_CHANNEL, context.getString(R.string.channel_watch), NotificationManager.IMPORTANCE_LOW))
        }

        fun show(context: Context, notice: Notice) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
                android.os.Build.VERSION.SDK_INT >= 33
            ) return
            val id = notice.id.hashCode()
            NotificationManagerCompat.from(context).notify(
                notice.id, id,
                NotificationCompat.Builder(context, ALERT_CHANNEL)
                    .setSmallIcon(R.drawable.ic_notice)
                    .setContentTitle(notice.title)
                    .setContentText(notice.text)
                    .setStyle(NotificationCompat.BigTextStyle().bigText(notice.text))
                    .setSubText("Simulation")
                    .setCategory(NotificationCompat.CATEGORY_ALARM)
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setContentIntent(openPage(context, notice.page, id))
                    .setAutoCancel(true)
                    .build(),
            )
        }

        private fun openPage(context: Context, page: String, id: Int): PendingIntent = PendingIntent.getActivity(
            context, id,
            Intent(context, MainActivity::class.java).putExtra(MainActivity.PAGE, page).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }
}
