import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  renderRosterUI,
  isValidMatchResult,
  resolveHalUrl,
  transferCaptain,
  prewarmCloudServices,
} from "./main.js";

describe("HATEOAS UI Contract Tests (ua.cdu.edu.fotius.fspm.valorant)", () => {
  beforeEach(() => {
    document.body.innerHTML = `
            <div id="auth-box"></div>
            <div id="user-select"></div>
            <div id="roster-header"></div>
            <div id="agents-grid"></div>
            <div id="hateoas-actions"></div>
        `;
  });

  it("GIVEN Roster response WITH _links.lock_in THEN renders Lock In button in DOM", () => {
    const mockRoster = {
      id: "r-101",
      mapName: "Ascent",
      status: "DRAFT",
      members: [],
      _links: {
        lock_in: { href: "/api/v1/rosters/r-101/lock", method: "POST" },
      },
    };
    renderRosterUI(mockRoster);
    const lockBtn = document.getElementById("lock-btn");
    expect(lockBtn).not.toBeNull();
    expect(lockBtn.textContent).toBe("LOCK IN ROSTER");
  });

  it("GIVEN null roster with reason 'unauthenticated' THEN shows Not Logged In prompt and pulses auth-box", () => {
    renderRosterUI(null, "unauthenticated");
    const header = document.getElementById("roster-header");
    expect(header.textContent).toMatch(/Not Logged In/i);
    const gotoBtn = document.getElementById("goto-login-btn");
    expect(gotoBtn).not.toBeNull();
    expect(document.getElementById("auth-box").className).toMatch(
      /animate-pulse/,
    );
  });

  it("GIVEN null roster with reason 'error' THEN clears any pulse and shows no login prompt", () => {
    renderRosterUI(null, "error");
    const header = document.getElementById("roster-header");
    expect(header.innerHTML).toBe("");
    expect(document.getElementById("auth-box").className).not.toMatch(
      /animate-pulse/,
    );
  });

  it("GIVEN authenticated roster THEN clears auth-box pulse left over from a prior prompt", () => {
    renderRosterUI(null, "unauthenticated");
    expect(document.getElementById("auth-box").className).toMatch(
      /animate-pulse/,
    );
    const mockRoster = {
      id: "r-101",
      mapName: "Ascent",
      status: "DRAFT",
      members: [],
      _links: {},
    };
    renderRosterUI(mockRoster);
    expect(document.getElementById("auth-box").className).not.toMatch(
      /animate-pulse/,
    );
  });

  it("GIVEN ARCHIVED roster THEN renders UNARCHIVE ROSTER button", () => {
    const mockRoster = {
      id: "r-101",
      mapName: "Ascent",
      status: "ARCHIVED",
      members: [],
      _links: {
        unarchive: { href: "/api/v1/rosters/r-101/unarchive", method: "POST" },
      },
    };
    renderRosterUI(mockRoster);
    const unarchiveBtn = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent === "UNARCHIVE ROSTER",
    );
    expect(unarchiveBtn).not.toBeNull();
    expect(unarchiveBtn.className).toContain("bg-blue-600");
  });

  it("GIVEN DRAFT roster THEN does NOT render UNARCHIVE ROSTER button", () => {
    const mockRoster = {
      id: "r-101",
      mapName: "Ascent",
      status: "DRAFT",
      members: [],
      _links: {},
    };
    renderRosterUI(mockRoster);
    const unarchiveBtn = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent === "UNARCHIVE ROSTER",
    );
    expect(unarchiveBtn).toBeUndefined();
  });

  it("GIVEN empty DRAFT roster (members: []) THEN renders 5 EMPTY slot placeholders", () => {
    const mockRoster = {
      id: "r-101",
      mapName: "Ascent",
      status: "DRAFT",
      members: [],
      _links: { self: { href: "/api/v1/rosters/r-101", method: "GET" } },
    };
    renderRosterUI(mockRoster);
    const grid = document.getElementById("agents-grid");
    expect(grid.innerHTML).toContain("SLOT #1 EMPTY");
    expect(grid.innerHTML).toContain("SLOT #5 EMPTY");
  });

  it("GIVEN roster response with MISSING members field (malformed) THEN does not crash and renders empty slots", () => {
    const malformedRoster = {
      id: "r-101",
      mapName: "Ascent",
      status: "DRAFT",
      _links: { self: { href: "/api/v1/rosters/r-101", method: "GET" } },
    };
    expect(() => renderRosterUI(malformedRoster)).not.toThrow();
    expect(document.getElementById("agents-grid").innerHTML).toContain(
      "SLOT #1 EMPTY",
    );
  });
});

describe("Match submission result validation (no false success card)", () => {
  it("GIVEN a well-formed result THEN it is valid", () => {
    expect(
      isValidMatchResult({
        matchId: "m-1",
        deltaRR: 17,
        tierStatus: "MAINTAINED",
      }),
    ).toBe(true);
  });

  it("GIVEN negative deltaRR THEN still valid", () => {
    expect(isValidMatchResult({ deltaRR: -12, tierStatus: "DEMOTE" })).toBe(
      true,
    );
  });

  it("GIVEN error body (no deltaRR/tierStatus) THEN invalid -> must NOT render green", () => {
    const errorBody = {
      _embedded: { errors: [{ message: "Roster must be LOCKED" }] },
    };
    expect(isValidMatchResult(errorBody)).toBe(false);
  });

  it("GIVEN deltaRR missing or non-numeric THEN invalid", () => {
    expect(isValidMatchResult({ tierStatus: "MAINTAINED" })).toBe(false);
    expect(
      isValidMatchResult({ deltaRR: "not-a-number", tierStatus: "MAINTAINED" }),
    ).toBe(false);
    expect(isValidMatchResult({ deltaRR: NaN, tierStatus: "MAINTAINED" })).toBe(
      false,
    );
  });

  it("GIVEN null/undefined body THEN invalid", () => {
    expect(isValidMatchResult(null)).toBe(false);
    expect(isValidMatchResult(undefined)).toBe(false);
    expect(isValidMatchResult({})).toBe(false);
  });
});

describe("resolveHalUrl (follow links, never rebuild routes)", () => {
  it("GIVEN an absolute cross-service href THEN used verbatim (frontend need not know the host)", () => {
    expect(
      resolveHalUrl("http://analytics.internal/api/v1/matches/submit"),
    ).toBe("http://analytics.internal/api/v1/matches/submit");
    expect(resolveHalUrl("https://svc.gcp.example/submit")).toBe(
      "https://svc.gcp.example/submit",
    );
  });

  it("GIVEN a service-relative href THEN prefixed with the roster service base", () => {
    const out = resolveHalUrl("/api/v1/rosters/r-101/lock");
    expect(out.endsWith("/api/v1/rosters/r-101/lock")).toBe(true);
    expect(out).not.toBe("/api/v1/rosters/r-101/lock"); // something was prefixed
  });
});

describe("Transfer Captain HATEOAS & API Scenarios", () => {
  const draftRosterAsCaptain = () => ({
    id: "r-101",
    captainId: "p-001",
    mapName: "Ascent",
    status: "DRAFT",
    members: [
      {
        slot: 1,
        playerId: "p-001",
        playerTag: "ProGamer#EUW",
        agentKey: "jett",
        roleType: "CAPTAIN",
      },
      {
        slot: 2,
        playerId: "p-002",
        playerTag: "Tactician#UA",
        agentKey: "omen",
        roleType: "PLAYER",
      },
    ],
    _links: {
      self: { href: "/api/v1/rosters/r-101", method: "GET" },
      add_agent: { href: "/api/v1/rosters/r-101/agents", method: "POST" },
      lock_in: { href: "/api/v1/rosters/r-101/lock", method: "POST" },
      transfer_captain: {
        href: "/api/v1/rosters/r-101/captain",
        method: "PUT",
      },
    },
  });

  function mockJsonResponse(status, body = null) {
    const raw = body === null ? "" : JSON.stringify(body);
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => raw,
      json: async () => (raw ? JSON.parse(raw) : null),
    };
  }

  beforeEach(() => {
    document.body.innerHTML = `
            <div id="env-mode-badge"></div>
            <div id="auth-box"></div>
            <div id="user-select"></div>
            <div id="roster-header"></div>
            <div id="agents-grid"></div>
            <div id="hateoas-actions"></div>
            <div id="match-result-card"></div>
        `;
    localStorage.setItem("jwt_token", "jwt-token-for-ProGamer#EUW");
    localStorage.setItem("user_id", "p-001");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("GIVEN _links.transfer_captain present THEN renders Make Captain button ONLY for non-captain members", () => {
    renderRosterUI(draftRosterAsCaptain());

    const buttons = document.querySelectorAll("[data-transfer-captain]");
    expect(buttons.length).toBe(1);
    expect(buttons[0].dataset.transferCaptain).toBe("p-002");
  });

  it("GIVEN _links.transfer_captain absent THEN renders NO Make Captain buttons (Pure View)", () => {
    const viewerRoster = {
      ...draftRosterAsCaptain(),
      _links: { self: { href: "/api/v1/rosters/r-101", method: "GET" } },
    };
    renderRosterUI(viewerRoster);

    expect(document.querySelectorAll("[data-transfer-captain]").length).toBe(0);
  });

  it("GIVEN 200 OK on PUT transfer_captain THEN follows HAL link and Re-GETs roster updating _links and UI", async () => {
    renderRosterUI(draftRosterAsCaptain());

    const updatedRosterForFormerCaptain = {
      id: "r-101",
      captainId: "p-002",
      mapName: "Ascent",
      status: "DRAFT",
      members: [
        {
          slot: 1,
          playerId: "p-001",
          playerTag: "ProGamer#EUW",
          agentKey: "jett",
          roleType: "PLAYER",
        },
        {
          slot: 2,
          playerId: "p-002",
          playerTag: "Tactician#UA",
          agentKey: "omen",
          roleType: "CAPTAIN",
        },
      ],
      _links: {
        self: { href: "/api/v1/rosters/r-101", method: "GET" },
        add_agent: { href: "/api/v1/rosters/r-101/agents", method: "POST" },
      },
    };

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(mockJsonResponse(200))
      .mockResolvedValueOnce(
        mockJsonResponse(200, updatedRosterForFormerCaptain),
      );

    const result = await transferCaptain("p-002");

    expect(result.ok).toBe(true);
    expect(result.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    const [putUrl, putOpts] = fetchSpy.mock.calls[0];
    expect(putUrl.endsWith("/api/v1/rosters/r-101/captain")).toBe(true);
    expect(putOpts.method).toBe("PUT");
    expect(JSON.parse(putOpts.body)).toEqual({ newCaptainId: "p-002" });

    const [getUrl] = fetchSpy.mock.calls[1];
    expect(getUrl.endsWith("/api/v1/rosters/r-101")).toBe(true);

    // After Re-GET, former captain no longer has transfer_captain or lock_in links
    expect(document.querySelectorAll("[data-transfer-captain]").length).toBe(0);
    expect(document.getElementById("lock-btn")).toBeNull();
  });

  it("GIVEN 400 Bad Request from API THEN renders error card and does NOT trigger Re-GET", async () => {
    renderRosterUI(draftRosterAsCaptain());

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      mockJsonResponse(400, {
        code: "SELF_CAPTAIN_TRANSFER",
        message: "newCaptainId must differ from the current captain ID",
      }),
    );

    const result = await transferCaptain("p-001");

    expect(result.ok).toBe(false);
    expect(result.status).toBe(400);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(document.getElementById("match-result-card").textContent).toContain(
      "newCaptainId must differ from the current captain ID",
    );
  });

  it("GIVEN 403 Forbidden from API THEN renders forbidden error card with server ErrorDto message", async () => {
    renderRosterUI(draftRosterAsCaptain());

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      mockJsonResponse(403, {
        code: "FORBIDDEN_NOT_CAPTAIN",
        message: "Only roster captain (p-001) can perform this action",
      }),
    );

    const result = await transferCaptain("p-002");

    expect(result.ok).toBe(false);
    expect(result.status).toBe(403);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const cardText = document.getElementById("match-result-card").textContent;
    expect(cardText).toContain("Captain Transfer Forbidden");
    expect(cardText).toContain(
      "Only roster captain (p-001) can perform this action",
    );
  });

  it("GIVEN 409 Conflict from API (roster LOCKED/ARCHIVED) THEN renders conflict card", async () => {
    renderRosterUI(draftRosterAsCaptain());

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      mockJsonResponse(409, {
        code: "ROSTER_NOT_IN_DRAFT",
        message: "Cannot transfer captain when roster status is LOCKED",
      }),
    );

    const result = await transferCaptain("p-002");

    expect(result.ok).toBe(false);
    expect(result.status).toBe(409);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const cardText = document.getElementById("match-result-card").textContent;
    expect(cardText).toContain("Captain Transfer Conflict");
    expect(cardText).toContain(
      "Cannot transfer captain when roster status is LOCKED",
    );
  });
});

describe("Observability & Cloud Warmup (prewarmCloudServices)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("GIVEN live service URLs WHEN prewarmCloudServices called THEN pings /api/v1/health on roster and analytics", () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue({ ok: true, status: 200 });

    prewarmCloudServices(
      "https://roster-service.run.app",
      "https://match-analytics-service.run.app/",
    );

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const calledUrls = fetchSpy.mock.calls.map((call) => call[0]);
    expect(calledUrls).toEqual([
      "https://roster-service.run.app/api/v1/health",
      "https://match-analytics-service.run.app/api/v1/health",
    ]);
  });

  it("GIVEN mock mode WHEN prewarmCloudServices called THEN does NOT send network requests", () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue({ ok: true, status: 200 });

    prewarmCloudServices("mock", "mock");

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
