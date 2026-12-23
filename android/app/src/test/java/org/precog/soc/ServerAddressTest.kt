package org.precog.soc

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerAddressTest {
    @Test fun `what a person types becomes one origin`() {
        assertEquals("http://192.168.1.20:5000", ServerAddress.normalize(" 192.168.1.20 "))
        assertEquals("http://192.168.1.20:5000", ServerAddress.normalize("192.168.1.20:5000/app/mobile"))
        assertEquals("http://10.0.2.2:8080", ServerAddress.normalize("http://10.0.2.2:8080"))
        assertEquals("http://laptop.local:5000", ServerAddress.normalize("Laptop.local"))
        assertEquals("https://precog.example", ServerAddress.normalize("https://precog.example/app/"))
        assertEquals("https://precog.example:8443", ServerAddress.normalize("https://precog.example:8443"))
    }

    @Test fun `without https only the local network is allowed`() {
        for (typed in listOf("precog.example", "http://8.8.8.8", "172.32.0.1", "192.169.1.1", "http://192.168.1.20.example.com")) assertNull(typed, ServerAddress.normalize(typed))
        for (host in listOf("10.1.2.3", "172.16.0.9", "172.31.255.1", "127.0.0.1", "localhost")) assertTrue(host, ServerAddress.isPrivate(host))
    }

    @Test fun `nonsense is refused`() {
        for (typed in listOf("", "   ", "not an address", "ftp://192.168.1.2", "http://user:pass@192.168.1.2", "192.168.1.2:99999", "javascript:alert(1)")) assertNull(typed, ServerAddress.normalize(typed))
    }

    @Test fun `a page is ours only when scheme, host and port match`() {
        val server = "http://192.168.1.20:5000"
        assertTrue(ServerAddress.sameOrigin(server, "http://192.168.1.20:5000/app/mobile?x=1"))
        for (other in listOf("http://192.168.1.20/app", "https://192.168.1.20:5000/app", "http://192.168.1.20.evil.example:5000/", "https://attack.mitre.org/", null)) assertFalse("$other", ServerAddress.sameOrigin(server, other))
        assertTrue(ServerAddress.sameOrigin("https://precog.example", "https://precog.example/app/mobile"))
    }
}
