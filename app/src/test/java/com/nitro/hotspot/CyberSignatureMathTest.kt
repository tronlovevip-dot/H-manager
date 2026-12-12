package com.nitro.hotspot

import com.nitro.hotspot.utils.CyberCellPhase
import com.nitro.hotspot.utils.CyberSignatureMath
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CyberSignatureMathTest {

    @Test
    fun `pickCyberGlyph returns deterministic character inside alphabet`() {
        for (i in 0 until 20) {
            for (t in 0 until 10) {
                val g = CyberSignatureMath.pickCyberGlyph(i, t)
                assertTrue(CyberSignatureMath.CYBER_GLYPH_ALPHABET.contains(g))
            }
        }
    }

    @Test
    fun `computeCyberDecodeFrame settles when resting or reduced motion`() {
        val rest = CyberSignatureMath.computeCyberDecodeFrame("MOHAMMED TAHA", -1f, 3, false)
        assertFalse(rest.isSweeping)
        assertTrue(rest.sparks.isEmpty())
        assertEquals("MOHAMMED TAHA", rest.cells.map { it.displayChar }.joinToString(""))
        assertTrue(rest.cells.all { it.phase == CyberCellPhase.SETTLED })

        val reduced = CyberSignatureMath.computeCyberDecodeFrame("MOHAMMED TAHA", 0.5f, 5, true)
        assertFalse(reduced.isSweeping)
        assertTrue(reduced.sparks.isEmpty())
        assertEquals("MOHAMMED TAHA", reduced.cells.map { it.displayChar }.joinToString(""))
    }

    @Test
    fun `computeCyberDecodeFrame preserves spaces and emits decoding, energized cells, and sparks`() {
        val mid = CyberSignatureMath.computeCyberDecodeFrame("MOHAMMED TAHA", 0.5f, 4, false)
        assertTrue(mid.isSweeping)
        assertEquals(5, mid.sparks.size)
        assertEquals(' ', mid.cells[8].displayChar)
        assertTrue(mid.cells[8].isSpace)
        assertTrue(mid.cells.any { it.phase == CyberCellPhase.DECODING })
        assertTrue(mid.cells.any { it.phase == CyberCellPhase.ENERGIZED })
    }
}
