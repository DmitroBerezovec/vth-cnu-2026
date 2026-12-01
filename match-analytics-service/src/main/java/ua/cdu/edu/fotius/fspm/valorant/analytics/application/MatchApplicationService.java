package ua.cdu.edu.fotius.fspm.valorant.analytics.application;

import io.micronaut.http.client.exceptions.HttpClientResponseException;
import jakarta.inject.Inject;
import jakarta.inject.Singleton;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import ua.cdu.edu.fotius.fspm.valorant.analytics.domain.exception.DomainException;
import ua.cdu.edu.fotius.fspm.valorant.analytics.domain.model.*;
import ua.cdu.edu.fotius.fspm.valorant.analytics.domain.repository.MatchRepository;
import ua.cdu.edu.fotius.fspm.valorant.analytics.infrastructure.client.RankCalculatorClient;
import ua.cdu.edu.fotius.fspm.valorant.analytics.infrastructure.client.RosterServiceClient;

import java.util.List;

@Singleton
public class MatchApplicationService {

    private static final Logger log = LoggerFactory.getLogger(MatchApplicationService.class);

    private final MatchRepository matchRepository;
    private final RankCalculatorClient rankClient;
    private final RosterServiceClient rosterClient;

    @Inject
    public MatchApplicationService(
        MatchRepository matchRepository,
        RankCalculatorClient rankClient,
        RosterServiceClient rosterClient
    ) {
        this.matchRepository = matchRepository;
        this.rankClient = rankClient;
        this.rosterClient = rosterClient;
    }

    public record SubmitMatchCommand(
        String rosterId,
        String playerId,
        String mapName,
        boolean isWin,
        int roundMargin,
        int kills,
        int deaths,
        int assists,
        int combatScore,
        boolean isAfk
    ) {}

    public Match submitMatch(SubmitMatchCommand cmd, String authToken) {
        verifyRosterStatus(cmd.rosterId(), authToken);

        PlayerStats playerStats = new PlayerStats(
            cmd.playerId(), cmd.kills(), cmd.deaths(),
            cmd.assists(), cmd.combatScore(), cmd.isAfk()
        );

        var rankRes = rankClient.calculateRating(new RankCalculatorClient.RankCalculationRequest(
            cmd.isWin(), cmd.roundMargin(), cmd.kills(),
            cmd.deaths(), cmd.assists(), cmd.combatScore(), cmd.isAfk()
        ));
        RatingOutcome ratingOutcome = new RatingOutcome(rankRes.deltaRR(), rankRes.tierStatus());
        log.info("Rank calculated: deltaRR={}, tierStatus={}", ratingOutcome.deltaRR(), ratingOutcome.tierStatus());

        Match match = Match.recordCompleted(
            cmd.rosterId(), cmd.mapName(), cmd.isWin(),
            cmd.roundMargin(), playerStats, ratingOutcome
        );

        archiveRosterBeforePersistence(cmd.rosterId(), authToken);
        persistMatchWithCompensation(match, authToken);

        return match;
    }

    public List<MatchHistoryEntry> getMatchHistory(String playerId) {
        return matchRepository.findHistoryByPlayerId(playerId);
    }

    private void verifyRosterStatus(String rosterId, String authToken) {
        RosterServiceClient.RosterResponse roster;
        try {
            roster = rosterClient.getRoster(rosterId, authToken);
        } catch (HttpClientResponseException e) {
            if (e.getStatus().getCode() == 404) {
                throw new DomainException("ROSTER_NOT_FOUND", "Roster not found for roster " + rosterId);
            }
            throw new DomainException(
                "ROSTER_VERIFICATION_FAILED",
                "Could not verify roster status for roster " + rosterId + ": " + e.getMessage()
            );
        } catch (Exception e) {
            throw new DomainException(
                "ROSTER_VERIFICATION_FAILED",
                "Could not verify roster status for roster " + rosterId + ": " + e.getMessage()
            );
        }

        Match.ensureRosterReadyForSubmission(rosterId, roster.status());
    }

    private void archiveRosterBeforePersistence(String rosterId, String authToken) {
        try {
            rosterClient.archiveRoster(rosterId, authToken);
            log.info("Roster {} archived", rosterId);
        } catch (HttpClientResponseException e) {
            if (e.getStatus().getCode() == 409) {
                log.warn("Roster {} already archived (409)", rosterId);
                throw new DomainException(
                    "MATCH_ALREADY_SUBMITTED",
                    "Match already submitted for roster " + rosterId
                );
            }
            throw new DomainException("ARCHIVE_FAILED", "Failed to archive roster " + rosterId + ": " + e.getMessage());
        } catch (Exception e) {
            throw new DomainException("ARCHIVE_FAILED", "Failed to archive roster " + rosterId + ": " + e.getMessage());
        }
    }

    private void persistMatchWithCompensation(Match match, String authToken) {
        try {
            matchRepository.save(match);
        } catch (Exception e) {
            try {
                rosterClient.unarchiveRoster(match.getRosterId(), authToken);
                log.info("Compensated: roster {} unarchived", match.getRosterId());
            } catch (Exception ignored) {
                log.warn("Compensation failed for roster {}: {}", match.getRosterId(), ignored.getMessage());
            }
            throw new DomainException("PERSISTENCE_FAILED", "Failed to persist match: " + e.getMessage());
        }
    }
}