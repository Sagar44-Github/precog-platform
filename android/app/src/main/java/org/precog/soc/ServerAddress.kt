package org.precog.soc

import java.net.URI

/** The address of the laptop that runs Precog, as typed by a person. */
object ServerAddress {
    const val DEFAULT_PORT = 5000

    /**
     * "192.168.1.20", "192.168.1.20:5000/app/" and "https://precog.example" all work.
     * Returns the origin ("http://192.168.1.20:5000"), or null when it is not usable.
     * Unencrypted http is accepted for private addresses only: a password must not cross the internet in the open.
     */
    fun normalize(typed: String): String? {
        val text = typed.trim()
        if (text.isEmpty() || text.any(Char::isWhitespace)) return null
        val named = Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://").containsMatchIn(text)
        val uri = try {
            URI(if (named) text else "http://$text")
        } catch (_: Exception) {
            return null
        }
        val scheme = uri.scheme?.lowercase() ?: return null
        val host = uri.host?.lowercase() ?: return null
        if (uri.userInfo != null || uri.port > 65535 || uri.port == 0) return null
        return when (scheme) {
            "https" -> "https://$host" + if (uri.port in listOf(-1, 443)) "" else ":${uri.port}"
            "http" -> if (isPrivate(host)) "http://$host:${if (uri.port == -1) DEFAULT_PORT else uri.port}" else null
            else -> null
        }
    }

    /** Home and classroom networks (RFC 1918), this phone itself, link-local, and names that only work in a local network. */
    fun isPrivate(host: String): Boolean {
        if (host == "localhost" || (host.endsWith(".local") && host.length > 6)) return true
        val parts = host.split('.').map { it.toIntOrNull() ?: return false }
        if (parts.size != 4 || parts.any { it !in 0..255 }) return false
        val (a, b) = parts
        return a == 10 || a == 127 || (a == 172 && b in 16..31) || (a == 192 && b == 168) || (a == 169 && b == 254)
    }

    /** The page an address belongs to is ours only when scheme, host and port all match. */
    fun sameOrigin(server: String, url: String?): Boolean {
        val uri = try { URI(url ?: return false) } catch (_: Exception) { return false }
        val port = if (uri.port == -1) (if (uri.scheme == "https") "" else ":80") else ":${uri.port}"
        val origin = "${uri.scheme?.lowercase()}://${uri.host?.lowercase()}" + if (uri.scheme == "https" && uri.port == 443) "" else port
        return origin == server
    }
}
