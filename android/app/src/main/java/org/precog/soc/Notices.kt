package org.precog.soc

import org.json.JSONObject

/** One notification: its text, and the page of the web app it opens. */
data class Notice(val id: String, val title: String, val text: String, val page: String)

/**
 * The laptop decides what is news (GET /api/x/mobile/news); this class only remembers what was shown.
 * What was already there at the first look is not news, and nothing is shown twice.
 */
class Notices {
    private val seen = HashSet<String>()
    private var first = true

    fun from(answer: JSONObject): List<Notice> {
        val list = answer.optJSONArray("news")
        val found = (0 until (list?.length() ?: 0)).mapNotNull { list?.optJSONObject(it) }.map {
            Notice(it.optString("id"), it.optString("title"), it.optString("text"), page(it.optString("page")))
        }.filter { it.id.isNotEmpty() && it.title.isNotEmpty() && seen.add(it.id) }
        if (first) {
            first = false
            return emptyList()
        }
        return found
    }

    companion object {
        const val HOME = "/app/mobile"

        /** Only pages of the web app itself: the text comes from the network, or from whoever started this app. */
        fun page(wanted: String?): String =
            wanted?.takeIf { Regex("/app(/[A-Za-z0-9_-]+)+").matches(it) } ?: HOME
    }
}
