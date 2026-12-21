// Football match prediction scoring engine, economy constants, and UTC lock-window helpers.

export const PREDICTION_ENTRY_FEE = 1;
export const PREDICTION_REDEEM_THRESHOLD = 10;

export const PREDICTION_POINTS = Object.freeze({
  exactScore: 3,
  correctWinner: 2,
  correctDraw: 1,
  wrong: 0,
});

export const MAX_SCORE_VALUE = 99;

/**
 * Validate and normalize a football score into a safe non-negative integer.
 * @param {unknown} raw
 * @param {string} [fieldName='score']
 * @returns {number}
 */
export function normalizeScoreInteger(raw, fieldName = 'score') {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > MAX_SCORE_VALUE) {
    throw new Error(`قيمة النتيجة (${fieldName}) غير صالحة. يجب أن تكون رقماً صحيحاً بين 0 و ${MAX_SCORE_VALUE}.`);
  }
  return raw;
}

/**
 * Compute prediction points for a finished football match:
 * - Exact score match (توقع أهداف): 3 points (`exactScore`)
 * - Correct winner non-exact (توقع فوز): 2 points (`correctWinner`)
 * - Correct draw non-exact (توقع تعادل): 1 point (`correctDraw`)
 * - Wrong prediction: 0 points (`wrong`)
 *
 * @param {number} predictedHome
 * @param {number} predictedAway
 * @param {number} actualHome
 * @param {number} actualAway
 * @returns {{
 *   points: number,
 *   category: 'exactScore' | 'correctWinner' | 'correctDraw' | 'wrong',
 *   predictedHome: number,
 *   predictedAway: number,
 *   actualHome: number,
 *   actualAway: number
 * }}
 */
export function calculatePredictionPoints(predictedHome, predictedAway, actualHome, actualAway) {
  const pHome = normalizeScoreInteger(predictedHome, 'predictedHome');
  const pAway = normalizeScoreInteger(predictedAway, 'predictedAway');
  const aHome = normalizeScoreInteger(actualHome, 'actualHome');
  const aAway = normalizeScoreInteger(actualAway, 'actualAway');

  if (pHome === aHome && pAway === aAway) {
    return {
      points: PREDICTION_POINTS.exactScore,
      category: 'exactScore',
      predictedHome: pHome,
      predictedAway: pAway,
      actualHome: aHome,
      actualAway: aAway,
    };
  }

  const predictedOutcome = Math.sign(pHome - pAway);
  const actualOutcome = Math.sign(aHome - aAway);

  if (predictedOutcome === 0 && actualOutcome === 0) {
    return {
      points: PREDICTION_POINTS.correctDraw,
      category: 'correctDraw',
      predictedHome: pHome,
      predictedAway: pAway,
      actualHome: aHome,
      actualAway: aAway,
    };
  }

  if (predictedOutcome === actualOutcome && actualOutcome !== 0) {
    return {
      points: PREDICTION_POINTS.correctWinner,
      category: 'correctWinner',
      predictedHome: pHome,
      predictedAway: pAway,
      actualHome: aHome,
      actualAway: aAway,
    };
  }

  return {
    points: PREDICTION_POINTS.wrong,
    category: 'wrong',
    predictedHome: pHome,
    predictedAway: pAway,
    actualHome: aHome,
    actualAway: aAway,
  };
}

/**
 * Strict UTC check: predictions are allowed only while server time is strictly before kickoff (`lockAt`).
 * @param {number} lockAtMillis
 * @param {number} [nowMillis=Date.now()]
 * @returns {boolean}
 */
export function isPredictionWindowOpen(lockAtMillis, nowMillis = Date.now()) {
  if (typeof lockAtMillis !== 'number' || !Number.isFinite(lockAtMillis) || lockAtMillis <= 0) {
    return false;
  }
  return nowMillis < lockAtMillis;
}

/**
 * Build canonical prediction document ID `{userId}_{eventId}`.
 * @param {string} userId
 * @param {string} eventId
 * @returns {string}
 */
export function buildPredictionDocId(userId, eventId) {
  return `${userId}_${eventId}`;
}
