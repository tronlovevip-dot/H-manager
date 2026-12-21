import {
  FootballPredictionsArena,
  type FootballPredictionsArenaProps,
} from '../football/FootballPredictionsArena';

/**
 * Thin wrapper delegating to the Phase 3 FootballPredictionsArena
 * (preserves existing RewardsHubView imports and rewards-back-btn / رجوع navigation contract).
 */
export function MatchPredictionsView(props: FootballPredictionsArenaProps) {
  return <FootballPredictionsArena {...props} />;
}
