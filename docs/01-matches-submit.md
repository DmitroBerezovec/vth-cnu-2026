## Візуалізація діаграми

![UML Activity Diagram — POST /api/v1/matches/submit](./01-matches-submit.png)

## Вихідний код діаграми (PlantUML)

@startuml
title Valorant Tactical Hub — POST /api/v1/matches/submit (UML Activity Diagram with Swim Lanes)
skinparam shadowing false
skinparam ActivityFontSize 12
skinparam ArrowFontSize 11

|#eef2ff|Frontend SPA (Client)|
|#ecfdf5|match-analytics-service|
|#fff7ed|roster-service|
|#fefce8|rank-calculator-service|
|#f3e8ff|analytics_db|

|Frontend SPA (Client)|
start
:User submits Match Performance Form;
if (\_links.submit_match present?) then ([no])
:Render Red Error Card\n(Roster not open for submission);
stop
else ([yes])
endif
:Follow HAL \_links.submit_match\n<b>POST /api/v1/matches/submit</b>\nHeader: Authorization: Bearer <jwt>;

|match-analytics-service|
:Receive <b>POST /api/v1/matches/submit</b>\n@ExecuteOn(TaskExecutors.BLOCKING);
if (Authorization Bearer token valid?) then ([no: missing / invalid])
:Reject request\n(<b>401 Unauthorized / 403 Forbidden</b>);
|Frontend SPA (Client)|
:Render Red Error Card\n(401 Unauthorized);
stop
else ([yes])
endif

|match-analytics-service|
:Request current roster state\n<b>GET /api/v1/rosters/{id}</b> (@Retryable);

|roster-service|
:JwtAuthenticationFilter validates Bearer token;\nLoad Roster aggregate from roster_db;
:Return RosterResponseDto (status) or 404;

|match-analytics-service|
if (Roster status == ARCHIVED?) then ([yes: ARCHIVED])
:Reject duplicate submission\n(<b>409 Conflict</b>);
|Frontend SPA (Client)|
:Render Amber Warning Card\n(409 Match Already Submitted);
stop
elseif (Roster status != LOCKED or 404 / error?) then ([yes: DRAFT / 404 / error])
:Reject invalid pre-condition\n(<b>400 Bad Request</b>);
|Frontend SPA (Client)|
:Render Red Error Card\n(400 Roster must be LOCKED);
stop
else ([no: status == LOCKED])
endif

|match-analytics-service|
:Request rating calculation\n<b>POST /internal/v1/calculate-rating</b> (@Retryable);

|rank-calculator-service|
:Validate DTO (@Valid) &\ncalculate deltaRR + tierStatus (RatingPolicy);
:Return <b>200 OK</b> (RankCalculationResponse);

|match-analytics-service|
:Archive roster before DB write\n<b>POST /api/v1/rosters/{id}/archive</b>;

|roster-service|
:Transition Roster LOCKED -> ARCHIVED\n(or detect already ARCHIVED);
:Return <b>204 No Content</b> (or 409 / error);

|match-analytics-service|
if (Archive returned 409?) then ([yes: race condition])
:Abort before DB transaction\n(<b>409 Conflict</b>);
|Frontend SPA (Client)|
:Render Amber Warning Card\n(409 Match Already Submitted);
stop
elseif (Archive failed with other error?) then ([yes: 4xx / 5xx])
:Abort before DB transaction\n(<b>400 Bad Request</b>);
|Frontend SPA (Client)|
:Render Red Error Card\n(400 Failed to archive roster);
stop
else ([no: 204 No Content])
endif

|match-analytics-service|
:Begin local ACID transaction\n(jdbi.useTransaction);

|analytics_db|
:INSERT INTO matches (...)\nINSERT INTO match_players (...);

|match-analytics-service|
if (DB transaction committed?) then ([no: SQL / DB exception])
:Execute Saga compensating rollback\n<b>POST /api/v1/rosters/{id}/unarchive</b>;
|roster-service|
:Compensate Roster state\nARCHIVED -> DRAFT (<b>204 No Content</b>);
|match-analytics-service|
:Return <b>500 Internal Server Error</b>\n(Failed to persist match);
|Frontend SPA (Client)|
:Render Red Error Card\n(500 Internal Server Error);
stop
else ([yes: commit OK])
endif

|match-analytics-service|
:Return <b>200 OK</b>\nMatchSubmissionResponse (matchId, deltaRR, tierStatus);

|Frontend SPA (Client)|
:Validate response via isValidMatchResult()\n& Render Green Result Card (+deltaRR, tierStatus);
:Refresh state via loadRoster() (Re-GET)\n<b>GET /api/v1/rosters/{id}</b>;

|roster-service|
:Return <b>200 OK</b> RosterResponseDto\n(status = ARCHIVED, \_links.unarchive);

|Frontend SPA (Client)|
:Render ARCHIVED PHASE &\nUNARCHIVE ROSTER button;
stop
@enduml
