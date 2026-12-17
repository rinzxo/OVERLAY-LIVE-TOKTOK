import type {
  BracketSlot,
  DraftMatch,
  DraftTeam,
  Match,
  ScannedBracket,
} from "@/types/tournament";

const TEAM_PALETTE = [
  "#ef4444",
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#f97316",
];

export function makeShortName(name: string): string {
  const trimmed = name.trim().toUpperCase();
  if (!trimmed) return "TBD";
  // Keep compact class/team codes like "XII.G" or "XI.A" intact
  if (trimmed.length <= 6 && !/\s/.test(trimmed)) return trimmed;
  const cleaned = trimmed.replace(/[^A-Z0-9\s]/g, "");
  if (!cleaned) return "TBD";
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 5);
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join("");
}

export function normalizeScannedBracket(raw: unknown): ScannedBracket {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rawTeams = Array.isArray(obj.teams) ? obj.teams : [];
  const rawMatches = Array.isArray(obj.matches) ? obj.matches : [];

  const teams: DraftTeam[] = rawTeams.map((t, idx) => {
    const item = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
    const name = String(item.name ?? `Tim ${idx + 1}`).trim() || `Tim ${idx + 1}`;
    const shortRaw = String(item.short_name ?? "").trim();
    const colorRaw = String(item.color ?? "").trim();
    return {
      temp_id: String(item.temp_id ?? `T${idx + 1}`),
      name,
      short_name: shortRaw ? shortRaw.toUpperCase().slice(0, 8) : makeShortName(name),
      color: /^#[0-9a-fA-F]{6}$/.test(colorRaw)
        ? colorRaw
        : TEAM_PALETTE[idx % TEAM_PALETTE.length],
    };
  });

  const validTeamIds = new Set(teams.map((t) => t.temp_id));

  const matches: DraftMatch[] = rawMatches.map((m, idx) => {
    const item = (m && typeof m === "object" ? m : {}) as Record<string, unknown>;
    const round = Math.max(1, Number(item.round) || 1);
    const matchNumber = Math.max(1, Number(item.match_number) || idx + 1);
    const slotRaw = String(item.next_match_slot ?? "").toUpperCase();
    const nextSlot: BracketSlot | null =
      slotRaw === "A" || slotRaw === "B" ? slotRaw : null;
    const teamA = item.team_a_temp_id ? String(item.team_a_temp_id) : null;
    const teamB = item.team_b_temp_id ? String(item.team_b_temp_id) : null;

    return {
      temp_id: String(item.temp_id ?? `M${idx + 1}`),
      round,
      match_number: matchNumber,
      label: String(item.label ?? `Match ${matchNumber}`).trim() || `Match ${matchNumber}`,
      team_a_temp_id: teamA && validTeamIds.has(teamA) ? teamA : null,
      team_b_temp_id: teamB && validTeamIds.has(teamB) ? teamB : null,
      next_match_temp_id: item.next_match_temp_id
        ? String(item.next_match_temp_id)
        : null,
      next_match_slot: nextSlot,
    };
  });

  const validMatchIds = new Set(matches.map((m) => m.temp_id));
  for (const m of matches) {
    if (
      !m.next_match_temp_id ||
      !validMatchIds.has(m.next_match_temp_id) ||
      m.next_match_temp_id === m.temp_id
    ) {
      m.next_match_temp_id = null;
      m.next_match_slot = null;
    }
  }

  return { teams, matches };
}

export function isThirdPlaceMatch(match: Pick<Match, "label" | "next_match_id">): boolean {
  if (match.next_match_id) return false;
  return /juara\s*3|juara\s*ketiga|3rd|third\s*place/i.test(match.label || "");
}

export function findFinalMatch(matches: Match[]): Match | null {
  const treeMatches = matches.filter((m) => !isThirdPlaceMatch(m));
  if (!treeMatches.length) return null;
  const byId = new Map<string, Match>(treeMatches.map((m) => [m.id, m]));
  const roots = treeMatches
    .filter((m) => !m.next_match_id || !byId.has(m.next_match_id))
    .sort((a, b) => b.round - a.round || b.match_number - a.match_number);
  return roots[0] ?? treeMatches[treeMatches.length - 1];
}

/**
 * Returns the current losers of the two Semifinal matches (the matches feeding the Grand Final).
 * Slot A loser comes from SF feeding Final slot A; Slot B loser comes from SF feeding Final slot B.
 */
export function getSemifinalLosers(matches: Match[]): {
  finalMatch: Match | null;
  loserA: string | null;
  loserB: string | null;
  hasSemifinals: boolean;
} {
  const finalMatch = findFinalMatch(matches);
  if (!finalMatch) {
    return { finalMatch: null, loserA: null, loserB: null, hasSemifinals: false };
  }
  const semis = matches.filter((m) => m.next_match_id === finalMatch.id);
  const sfA = semis.find((m) => m.next_match_slot === "A") ?? semis[0] ?? null;
  const sfB =
    semis.find((m) => m.next_match_slot === "B" && m.id !== sfA?.id) ??
    semis.find((m) => m.id !== sfA?.id) ??
    null;

  const loserOf = (m: Match | null): string | null => {
    if (!m || m.status !== "finished" || !m.winner_id) return null;
    if (m.winner_id === m.team_a_id) return m.team_b_id;
    if (m.winner_id === m.team_b_id) return m.team_a_id;
    return null;
  };

  return {
    finalMatch,
    loserA: loserOf(sfA),
    loserB: loserOf(sfB),
    hasSemifinals: semis.length > 0,
  };
}

/**
 * Pure computation of bracket progression when finishing a match.
 * Advances winner into next_match_id[slot], and if this match is a Semifinal and a
 * Third-Place match ("Perebutan Juara 3") exists, routes the loser there automatically.
 */
export function computeMatchFinish(
  matches: Match[],
  matchId: string,
  winnerId: string
): {
  updatedMatches: Match[];
  nextActiveMatchId: string | null;
  thirdPlacePlacement: { matchId: string; slot: BracketSlot; loserId: string } | null;
} {
  const target = matches.find((m) => m.id === matchId);
  if (!target) throw new Error(`Match not found: ${matchId}`);
  if (winnerId !== target.team_a_id && winnerId !== target.team_b_id) {
    throw new Error("Winner must be team_a_id or team_b_id of the match");
  }

  const loserId =
    winnerId === target.team_a_id ? target.team_b_id : target.team_a_id;
  const finalMatch = findFinalMatch(matches);
  const thirdPlaceMatch = matches.find((m) => isThirdPlaceMatch(m)) ?? null;

  let thirdPlacePlacement: {
    matchId: string;
    slot: BracketSlot;
    loserId: string;
  } | null = null;

  if (
    thirdPlaceMatch &&
    finalMatch &&
    target.next_match_id === finalMatch.id &&
    target.next_match_slot &&
    loserId
  ) {
    thirdPlacePlacement = {
      matchId: thirdPlaceMatch.id,
      slot: target.next_match_slot,
      loserId,
    };
  }

  const updatedMatches = matches.map((m) => {
    if (m.id === matchId) {
      return {
        ...m,
        status: "finished" as const,
        winner_id: winnerId,
        timer_running: false,
      };
    }
    if (target.next_match_id && m.id === target.next_match_id) {
      if (target.next_match_slot === "A") {
        return { ...m, team_a_id: winnerId };
      }
      if (target.next_match_slot === "B") {
        return { ...m, team_b_id: winnerId };
      }
    }
    if (thirdPlacePlacement && m.id === thirdPlacePlacement.matchId) {
      return thirdPlacePlacement.slot === "A"
        ? { ...m, team_a_id: thirdPlacePlacement.loserId }
        : { ...m, team_b_id: thirdPlacePlacement.loserId };
    }
    return m;
  });

  const remaining = updatedMatches
    .filter((m) => m.status !== "finished" && m.id !== matchId)
    .sort((a, b) => a.round - b.round || a.match_number - b.match_number);

  const nextActiveMatchId = remaining[0]?.id ?? null;

  return { updatedMatches, nextActiveMatchId, thirdPlacePlacement };
}

/**
 * Pure computation to undo a finished match:
 * - Reverts match status back to "live" and clears winner_id (scores/cards/timer preserved).
 * - Clears the winner from next_match_id[next_match_slot] only if it still holds that winner.
 * - Also clears the loser from the Third-Place match if this was a Semifinal.
 * - Rejects if the downstream next_match or Third-Place match is already finished.
 */
export function computeMatchUndo(
  matches: Match[],
  matchId: string
): {
  updatedMatches: Match[];
  clearNextSlot: { nextMatchId: string; slot: BracketSlot } | null;
  clearThirdPlaceSlot: { matchId: string; slot: BracketSlot } | null;
} {
  const target = matches.find((m) => m.id === matchId);
  if (!target) throw new Error(`Match not found: ${matchId}`);
  if (target.status !== "finished") {
    throw new Error("Match ini belum berstatus selesai.");
  }

  let clearNextSlot: { nextMatchId: string; slot: BracketSlot } | null = null;
  if (target.next_match_id && target.next_match_slot && target.winner_id) {
    const nextMatch = matches.find((m) => m.id === target.next_match_id);
    if (nextMatch) {
      if (nextMatch.status === "finished") {
        throw new Error(
          "Match berikutnya di bagan sudah selesai. Undo match berikutnya terlebih dahulu."
        );
      }
      const slotTeamId =
        target.next_match_slot === "A" ? nextMatch.team_a_id : nextMatch.team_b_id;
      if (slotTeamId === target.winner_id) {
        clearNextSlot = {
          nextMatchId: nextMatch.id,
          slot: target.next_match_slot,
        };
      }
    }
  }

  let clearThirdPlaceSlot: { matchId: string; slot: BracketSlot } | null = null;
  const finalMatch = findFinalMatch(matches);
  const thirdPlaceMatch = matches.find((m) => isThirdPlaceMatch(m)) ?? null;
  if (
    thirdPlaceMatch &&
    finalMatch &&
    target.next_match_id === finalMatch.id &&
    target.next_match_slot &&
    target.winner_id
  ) {
    const loserId =
      target.winner_id === target.team_a_id ? target.team_b_id : target.team_a_id;
    if (thirdPlaceMatch.status === "finished") {
      throw new Error(
        "Match Perebutan Juara 3 sudah selesai. Undo Perebutan Juara 3 terlebih dahulu."
      );
    }
    const thirdSlotTeam =
      target.next_match_slot === "A"
        ? thirdPlaceMatch.team_a_id
        : thirdPlaceMatch.team_b_id;
    if (loserId && thirdSlotTeam === loserId) {
      clearThirdPlaceSlot = {
        matchId: thirdPlaceMatch.id,
        slot: target.next_match_slot,
      };
    }
  }

  const updatedMatches = matches.map((m) => {
    if (m.id === matchId) {
      return { ...m, status: "live" as const, winner_id: null };
    }
    if (clearNextSlot && m.id === clearNextSlot.nextMatchId) {
      return clearNextSlot.slot === "A"
        ? { ...m, team_a_id: null }
        : { ...m, team_b_id: null };
    }
    if (clearThirdPlaceSlot && m.id === clearThirdPlaceSlot.matchId) {
      return clearThirdPlaceSlot.slot === "A"
        ? { ...m, team_a_id: null }
        : { ...m, team_b_id: null };
    }
    return m;
  });

  return { updatedMatches, clearNextSlot, clearThirdPlaceSlot };
}

export function getDisplaySeconds(
  match: Pick<Match, "timer_seconds" | "timer_running" | "timer_updated_at">,
  nowMs = Date.now(),
  maxSeconds?: number
): number {
  const base = Math.max(0, match.timer_seconds);
  const raw = match.timer_running
    ? base + Math.max(0, Math.floor((nowMs - new Date(match.timer_updated_at).getTime()) / 1000))
    : base;
  if (maxSeconds !== undefined && maxSeconds > 0) {
    return Math.min(maxSeconds, raw);
  }
  return raw;
}

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/**
 * Parses operator-typed time ("MM:SS" or whole minutes like "15") into total seconds.
 * Returns null if invalid.
 */
export function parseCustomClockInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const mins = Number(trimmed);
    return mins >= 0 && mins <= 999 ? mins * 60 : null;
  }
  const match = trimmed.match(/^(\d{1,3}):(\d{1,2})$/);
  if (!match) return null;
  const mins = Number(match[1]);
  const secs = Number(match[2]);
  if (secs >= 60) return null;
  return mins * 60 + secs;
}

export interface SplitBracketNode {
  match: Match;
  side: "L" | "R" | "C"; // Left half, Right half, or Center Final
  depth: number; // 0 = Final, 1 = Semifinal, 2 = QF, ...
  y: number; // Normalized vertical position in [0..1]
  yA: number; // Incoming slot A vertical position in [0..1]
  yB: number; // Incoming slot B vertical position in [0..1]
  hasChildA: boolean;
  hasChildB: boolean;
}

export interface SplitBracketLayout {
  nodes: SplitBracketNode[];
  finalMatch: Match | null;
  thirdPlaceMatch: Match | null;
  maxDepthL: number;
  maxDepthR: number;
  leafCountL: number;
  leafCountR: number;
}

/**
 * Computes a symmetrical Left-vs-Right split knockout bracket tree (with BYE support)
 * matching classic Indonesian tournament brackets (Left -> Center Final -> JUARA <- Right),
 * keeping any Third-Place match ("Perebutan Juara 3") separate below the Final bridge.
 */
export function buildSplitBracketLayout(matches: Match[]): SplitBracketLayout {
  const thirdPlaceMatch = matches.find((m) => isThirdPlaceMatch(m)) ?? null;
  const treeMatches = matches.filter((m) => m.id !== thirdPlaceMatch?.id);

  if (!treeMatches.length) {
    return {
      nodes: [],
      finalMatch: null,
      thirdPlaceMatch,
      maxDepthL: 1,
      maxDepthR: 1,
      leafCountL: 1,
      leafCountR: 1,
    };
  }

  const byId = new Map<string, Match>(treeMatches.map((m) => [m.id, m]));
  const childA = new Map<string, Match>();
  const childB = new Map<string, Match>();

  for (const m of treeMatches) {
    if (m.next_match_id && byId.has(m.next_match_id)) {
      if (m.next_match_slot === "A" && !childA.has(m.next_match_id)) {
        childA.set(m.next_match_id, m);
      } else if (m.next_match_slot === "B" && !childB.has(m.next_match_id)) {
        childB.set(m.next_match_id, m);
      } else if (!childA.has(m.next_match_id)) {
        childA.set(m.next_match_id, m);
      } else if (!childB.has(m.next_match_id)) {
        childB.set(m.next_match_id, m);
      }
    }
  }

  // Root = highest-round match with no outgoing next_match_id
  const roots = treeMatches
    .filter((m) => !m.next_match_id || !byId.has(m.next_match_id))
    .sort((a, b) => b.round - a.round || b.match_number - a.match_number);
  const finalMatch = roots[0] ?? treeMatches[treeMatches.length - 1];

  interface RawNode {
    match: Match;
    side: "L" | "R" | "C";
    depth: number;
    rawY: number;
    rawYA: number;
    rawYB: number;
    hasChildA: boolean;
    hasChildB: boolean;
  }

  function layoutSubtree(
    root: Match | undefined,
    side: "L" | "R",
    startDepth: number
  ): { items: RawNode[]; leafCount: number; maxDepth: number; rootY: number } {
    if (!root) {
      return { items: [], leafCount: 1, maxDepth: startDepth, rootY: 0 };
    }

    let cursor = 0;
    let maxDepth = startDepth;
    const items: RawNode[] = [];
    const visited = new Set<string>();

    function walk(m: Match, depth: number): number {
      if (visited.has(m.id)) return cursor;
      visited.add(m.id);
      if (depth > maxDepth) maxDepth = depth;

      const cA = childA.get(m.id);
      const cB = childB.get(m.id);

      const yA = cA ? walk(cA, depth + 1) : cursor++;
      const yB = cB ? walk(cB, depth + 1) : cursor++;
      const y = (yA + yB) / 2;

      items.push({
        match: m,
        side,
        depth,
        rawY: y,
        rawYA: yA,
        rawYB: yB,
        hasChildA: Boolean(cA),
        hasChildB: Boolean(cB),
      });
      return y;
    }

    const rootY = walk(root, startDepth);
    return { items, leafCount: Math.max(1, cursor), maxDepth, rootY };
  }

  const leftChild = childA.get(finalMatch.id);
  const rightChild = childB.get(finalMatch.id);

  const left = layoutSubtree(leftChild, "L", 1);
  const right = layoutSubtree(rightChild, "R", 1);

  const norm = (val: number, count: number) =>
    count <= 1 ? 0.5 : (val + 0.5) / count;

  const nodes: SplitBracketNode[] = [];

  for (const item of left.items) {
    nodes.push({
      match: item.match,
      side: "L",
      depth: item.depth,
      y: norm(item.rawY, left.leafCount),
      yA: norm(item.rawYA, left.leafCount),
      yB: norm(item.rawYB, left.leafCount),
      hasChildA: item.hasChildA,
      hasChildB: item.hasChildB,
    });
  }

  for (const item of right.items) {
    nodes.push({
      match: item.match,
      side: "R",
      depth: item.depth,
      y: norm(item.rawY, right.leafCount),
      yA: norm(item.rawYA, right.leafCount),
      yB: norm(item.rawYB, right.leafCount),
      hasChildA: item.hasChildA,
      hasChildB: item.hasChildB,
    });
  }

  const finalYA = leftChild ? norm(left.rootY, left.leafCount) : 0.5;
  const finalYB = rightChild ? norm(right.rootY, right.leafCount) : 0.5;
  nodes.push({
    match: finalMatch,
    side: "C",
    depth: 0,
    y: (finalYA + finalYB) / 2,
    yA: finalYA,
    yB: finalYB,
    hasChildA: Boolean(leftChild),
    hasChildB: Boolean(rightChild),
  });

  return {
    nodes,
    finalMatch,
    thirdPlaceMatch,
    maxDepthL: left.maxDepth,
    maxDepthR: right.maxDepth,
    leafCountL: left.leafCount,
    leafCountR: right.leafCount,
  };
}

export function createSampleBracket(): ScannedBracket {
  return {
    teams: [
      { temp_id: "T1", name: "Garuda Futsal", short_name: "GRD", color: "#ef4444" },
      { temp_id: "T2", name: "Elang FC", short_name: "ELG", color: "#3b82f6" },
      { temp_id: "T3", name: "Bintang Timur", short_name: "BTM", color: "#10b981" },
      { temp_id: "T4", name: "Black Steel", short_name: "BLS", color: "#f59e0b" },
    ],
    matches: [
      {
        temp_id: "M1",
        round: 1,
        match_number: 1,
        label: "Semifinal 1",
        team_a_temp_id: "T1",
        team_b_temp_id: "T2",
        next_match_temp_id: "M3",
        next_match_slot: "A",
      },
      {
        temp_id: "M2",
        round: 1,
        match_number: 2,
        label: "Semifinal 2",
        team_a_temp_id: "T3",
        team_b_temp_id: "T4",
        next_match_temp_id: "M3",
        next_match_slot: "B",
      },
      {
        temp_id: "M3",
        round: 2,
        match_number: 3,
        label: "Grand Final",
        team_a_temp_id: null,
        team_b_temp_id: null,
        next_match_temp_id: null,
        next_match_slot: null,
      },
    ],
  };
}

