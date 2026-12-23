package org.precog.soc

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class NoticesTest {
    private fun answer(vararg items: String) = JSONObject("""{"news": [${items.joinToString(",")}]}""")
    private fun item(id: String, page: String = "/app/mobile/forecast") = """{"id": "$id", "title": "Title $id", "text": "Text", "page": "$page"}"""

    @Test fun `what was there before is not news, and nothing is shown twice`() {
        val notices = Notices()
        assertEquals(emptyList<Notice>(), notices.from(answer(item("a"))))
        assertEquals(listOf("b"), notices.from(answer(item("a"), item("b"))).map { it.id })
        assertEquals(emptyList<Notice>(), notices.from(answer(item("a"), item("b"))))
    }

    @Test fun `only pages of the web app can be opened`() {
        val notices = Notices().apply { from(answer()) }
        assertEquals(
            listOf("/app/mobile/alerts/1", "/app/mobile", "/app/mobile", "/app/mobile"),
            notices.from(answer(item("a", "/app/mobile/alerts/1"), item("b", "https://evil.example"), item("c", "/app//evil"), item("d", "/app/../admin"))).map { it.page },
        )
    }

    @Test fun `another app cannot steer this one to a different server`() {
        for (page in listOf("@evil.example/", ".evil.example/app", ":80/app", "/app/mobile?next=//evil", "javascript:alert(1)", "", null)) assertEquals(Notices.HOME, Notices.page(page))
        assertEquals("/app/mobile/defend", Notices.page("/app/mobile/defend"))
    }

    @Test fun `an answer without news is no news`() {
        val notices = Notices().apply { from(JSONObject("{}")) }
        assertEquals(emptyList<Notice>(), notices.from(JSONObject("""{"news": null}""")))
        assertEquals(emptyList<Notice>(), notices.from(answer("""{"id": "", "title": "x"}""", """{"id": "y"}""")))
    }
}
