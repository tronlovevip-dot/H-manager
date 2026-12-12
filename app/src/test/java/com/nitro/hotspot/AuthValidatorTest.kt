package com.nitro.hotspot

import com.nitro.hotspot.utils.AuthValidator
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AuthValidatorTest {

    @Test
    fun `normalizeYemenMobile strips country prefixes and converts Arabic numerals`() {
        assertEquals("771234567", AuthValidator.normalizeYemenMobile("+967771234567"))
        assertEquals("771234567", AuthValidator.normalizeYemenMobile("00967771234567"))
        assertEquals("771234567", AuthValidator.normalizeYemenMobile("967 77 123-4567"))
        assertEquals("771234567", AuthValidator.normalizeYemenMobile("٠٧٧١٢٣٤٥٦٧".removePrefix("٠")))
        assertEquals("771234567", AuthValidator.normalizeYemenMobile("+٩٦٧٧٧١٢٣٤٥٦٧"))
    }

    @Test
    fun `validateYemenMobile accepts valid 9-digit 77 numbers and rejects others`() {
        val valid1 = AuthValidator.validateYemenMobile("771234567")
        assertTrue(valid1.valid)
        assertEquals("771234567", valid1.normalized)

        val valid2 = AuthValidator.validateYemenMobile("+967 779 887 766")
        assertTrue(valid2.valid)
        assertEquals("779887766", valid2.normalized)

        val non77 = AuthValidator.validateYemenMobile("+967731234567")
        assertFalse(non77.valid)
        assertNotNull(non77.error)

        val sabafon = AuthValidator.validateYemenMobile("711234567")
        assertFalse(sabafon.valid)
        assertNotNull(sabafon.error)

        val tooShort = AuthValidator.validateYemenMobile("77123456")
        assertFalse(tooShort.valid)
        assertNotNull(tooShort.error)

        val tooLong = AuthValidator.validateYemenMobile("7712345678")
        assertFalse(tooLong.valid)
        assertNotNull(tooLong.error)
    }

    @Test
    fun `validateFullName and validateEmail enforce required bounds`() {
        assertTrue(AuthValidator.validateFullName("  محمد   طه  ").valid)
        assertEquals("محمد طه", AuthValidator.validateFullName("  محمد   طه  ").normalized)
        assertFalse(AuthValidator.validateFullName("أ").valid)

        assertTrue(AuthValidator.validateEmail("  User@NitroNet.com ").valid)
        assertEquals("user@nitronet.com", AuthValidator.validateEmail("  User@NitroNet.com ").normalized)
        assertFalse(AuthValidator.validateEmail("invalid-email").valid)

        assertTrue(AuthValidator.validatePassword("nitro123").valid)
        assertFalse(AuthValidator.validatePassword("12345").valid)
    }
}
