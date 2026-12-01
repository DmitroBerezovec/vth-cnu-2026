package ua.cdu.edu.fotius.fspm.valorant.analytics.domain.model;

import ua.cdu.edu.fotius.fspm.valorant.analytics.domain.exception.DomainException;
import java.util.Objects;

public class Match {
    private final MatchId id;
    private final String rosterId;
    private final String mapName;
    private final MatchResult result;
    private final int roundMargin;
    private final PlayerStats playerStats;
    private final RatingOutcome ratingOutcome;

    public Match(
        MatchId id,
        String rosterId,
        String mapName,
        MatchResult result,
        int roundMargin,
        PlayerStats playerStats,
        RatingOutcome ratingOutcome
    ) {
        if (rosterId == null || rosterId.isBlank()) {
            throw new DomainException("INVALID_ROSTER_ID", "RosterId is required");
        }
        if (mapName == null || mapName.isBlank()) {
            throw new DomainException("INVALID_MAP_NAME", "Map name is required");
        }
        if (roundMargin < 1 || roundMargin > 13) {
            throw new DomainException("INVALID_ROUND_MARGIN", "Round margin must be between 1 and 13");
        }
        this.id = Objects.requireNonNull(id, "MatchId cannot be null");
        this.rosterId = rosterId.trim();
        this.mapName = mapName.trim();
        this.result = Objects.requireNonNull(result, "MatchResult cannot be null");
        this.roundMargin = roundMargin;
        this.playerStats = Objects.requireNonNull(playerStats, "PlayerStats cannot be null");
        this.ratingOutcome = Objects.requireNonNull(ratingOutcome, "RatingOutcome cannot be null");
    }

    public static Match recordCompleted(
        String rosterId,
        String mapName,
        boolean isWin,
        int roundMargin,
        PlayerStats playerStats,
        RatingOutcome ratingOutcome
    ) {
        return new Match(
            MatchId.generate(),
            rosterId,
            mapName,
            MatchResult.fromBoolean(isWin),
            roundMargin,
            playerStats,
            ratingOutcome
        );
    }

    public static void ensureRosterReadyForSubmission(String rosterId, String rosterStatus) {
        if ("ARCHIVED".equals(rosterStatus)) {
            throw new DomainException(
                "MATCH_ALREADY_SUBMITTED",
                "Match already submitted for roster " + rosterId
            );
        }
        if (!"LOCKED".equals(rosterStatus)) {
            throw new DomainException(
                "ROSTER_NOT_LOCKED",
                "Roster must be LOCKED before match submission (current status: " + rosterStatus + ")"
            );
        }
    }

    public MatchId getId() { return id; }
    public String getRosterId() { return rosterId; }
    public String getMapName() { return mapName; }
    public MatchResult getResult() { return result; }
    public int getRoundMargin() { return roundMargin; }
    public PlayerStats getPlayerStats() { return playerStats; }
    public RatingOutcome getRatingOutcome() { return ratingOutcome; }
}