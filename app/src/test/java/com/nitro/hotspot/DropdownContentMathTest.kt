package com.nitro.hotspot

import com.nitro.hotspot.data.model.PackageItem
import com.nitro.hotspot.data.repository.DefaultHotspotConfig
import com.nitro.hotspot.utils.DropdownContentMath
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DropdownContentMathTest {

    @Test
    fun extractValidateAndRoundTripWorkCleanly() {
        val fallback = DropdownContentMath.extractFromConfig(DefaultHotspotConfig.config)
        assertTrue(DropdownContentMath.validate(fallback).valid)

        val edited = fallback.copy(
            packages = listOf(
                PackageItem(
                    title = "باقة معدلة",
                    time = "10 ساعات",
                    size = "1 جيجا",
                    speed = "2M/4M",
                    price = "250 ريال"
                )
            ),
            offers = "عرض خاص محدث",
            salesPoints = listOf("نقطة بيع 1", "نقطة بيع 2"),
            notes = listOf("تنبيه مهم محدث")
        )
        assertTrue(DropdownContentMath.validate(edited).valid)

        val json = DropdownContentMath.serializeContentJson(edited)
        val parsed = DropdownContentMath.parseContentJson(
            contentJson = json,
            fallback = fallback,
            updatedByUid = "mt_admin"
        )
        assertEquals("250 ريال", parsed.packages.first().price)
        assertEquals("عرض خاص محدث", parsed.offers)
        assertEquals(2, parsed.salesPoints.size)
        assertEquals("تنبيه مهم محدث", parsed.notes.first())
    }

    @Test
    fun validateRejectsEmptyPackagesOrBlankTitle() {
        val base = DropdownContentMath.extractFromConfig(DefaultHotspotConfig.config)
        assertFalse(DropdownContentMath.validate(base.copy(packages = emptyList())).valid)
        assertFalse(
            DropdownContentMath.validate(
                base.copy(packages = listOf(base.packages.first().copy(title = "  ")))
            ).valid
        )
        assertFalse(
            DropdownContentMath.validate(
                base.copy(loginEndpoint = "javascript:bad")
            ).valid
        )
        val invalidSanitized = DropdownContentMath.sanitize(
            base.copy(loginEndpoint = "javascript:bad"),
            base
        )
        assertFalse(DropdownContentMath.validate(invalidSanitized).valid)

        val unsafeParsed = DropdownContentMath.parseContentJson(
            contentJson = """{"loginEndpoint":"javascript:bad"}""",
            fallback = base
        )
        assertEquals(base.loginEndpoint, unsafeParsed.loginEndpoint)
    }
}
