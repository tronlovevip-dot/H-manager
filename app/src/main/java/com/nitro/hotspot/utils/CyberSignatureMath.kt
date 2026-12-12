package com.nitro.hotspot.utils

import kotlin.math.abs
import kotlin.math.sin

enum class CyberCellPhase {
    SETTLED,
    DECODING,
    ENERGIZED
}

data class CyberDecodeCell(
    val targetChar: Char,
    val displayChar: Char,
    val isSpace: Boolean,
    val phase: CyberCellPhase
)

data class CyberSparkPoint(
    val id: Int,
    val leftPct: Float,
    val offsetY: Float,
    val sizeDp: Float,
    val opacity: Float
)

data class CyberDecodeFrame(
    val cells: List<CyberDecodeCell>,
    val beamProgress: Float,
    val isSweeping: Boolean,
    val sparks: List<CyberSparkPoint>
)

/**
 * Pure deterministic cybernetic signature decode engine (1:1 parity with Web cyberSignatureLogic.ts).
 */
object CyberSignatureMath {
    const val CYBER_GLYPH_ALPHABET = "01ΛΨΞΩΔΣ#/<>[]=+-*"

    fun pickCyberGlyph(charIndex: Int, stepTick: Int): Char {
        val safeIdx = abs(charIndex)
        val safeTick = abs(stepTick)
        val hash = (safeIdx * 31 + safeTick * 17 + safeIdx * safeTick * 7 + 13) % CYBER_GLYPH_ALPHABET.length
        return CYBER_GLYPH_ALPHABET[hash]
    }

    fun computeCyberSparkPoints(
        beamProgress: Float,
        stepTick: Int,
        reducedMotion: Boolean = false
    ): List<CyberSparkPoint> {
        if (reducedMotion || !beamProgress.isFinite() || beamProgress <= 0.02f || beamProgress >= 0.98f) {
            return emptyList()
        }

        val count = 5
        val basePct = beamProgress * 100f
        return List(count) { i ->
            val seed = (stepTick * 19 + i * 37 + 11) % 100
            val trail = (i * 2.1f) + ((seed % 17) * 0.18f)
            val leftPct = (basePct - trail).coerceIn(2f, 98f)
            val wave = sin((stepTick * 0.65) + i * 1.45).toFloat()
            val offsetY = wave * 7f - 2f
            val sizeDp = if (i % 2 == 0) 2.5f else 1.8f
            val opacity = (0.95f - i * 0.14f).coerceIn(0.25f, 1f)
            CyberSparkPoint(i, leftPct, offsetY, sizeDp, opacity)
        }
    }

    fun computeCyberDecodeFrame(
        name: String,
        progress: Float,
        stepTick: Int,
        reducedMotion: Boolean = false
    ): CyberDecodeFrame {
        if (name.isEmpty()) {
            return CyberDecodeFrame(emptyList(), -1f, false, emptyList())
        }

        if (reducedMotion || !progress.isFinite() || progress < 0f || progress >= 1f) {
            return CyberDecodeFrame(
                cells = name.map { ch ->
                    CyberDecodeCell(
                        targetChar = ch,
                        displayChar = ch,
                        isSpace = ch == ' ',
                        phase = CyberCellPhase.SETTLED
                    )
                },
                beamProgress = -1f,
                isSweeping = false,
                sparks = emptyList()
            )
        }

        val headPos = progress * (name.length + 3) - 1f
        val cells = name.mapIndexed { idx, ch ->
            if (ch == ' ') {
                CyberDecodeCell(
                    targetChar = ch,
                    displayChar = ch,
                    isSpace = true,
                    phase = CyberCellPhase.SETTLED
                )
            } else {
                val delta = idx - headPos
                when {
                    delta >= 0f && delta < 2.2f -> CyberDecodeCell(
                        targetChar = ch,
                        displayChar = pickCyberGlyph(idx, stepTick),
                        isSpace = false,
                        phase = CyberCellPhase.DECODING
                    )
                    delta < 0f && delta > -2.4f -> CyberDecodeCell(
                        targetChar = ch,
                        displayChar = ch,
                        isSpace = false,
                        phase = CyberCellPhase.ENERGIZED
                    )
                    else -> CyberDecodeCell(
                        targetChar = ch,
                        displayChar = ch,
                        isSpace = false,
                        phase = CyberCellPhase.SETTLED
                    )
                }
            }
        }

        val clampedBeam = progress.coerceIn(0f, 1f)
        return CyberDecodeFrame(
            cells = cells,
            beamProgress = clampedBeam,
            isSweeping = true,
            sparks = computeCyberSparkPoints(clampedBeam, stepTick, reducedMotion)
        )
    }
}
