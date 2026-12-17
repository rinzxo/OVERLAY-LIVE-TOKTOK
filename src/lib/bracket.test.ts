import assert from "node:assert/strict";
import {
  buildSplitBracketLayout,
  computeMatchFinish,
  computeMatchUndo,
  createSampleBracket,
  formatClock,
  getDisplaySeconds,
  getSemifinalLosers,
  normalizeScannedBracket,
  parseCustomClockInput,
} from "./bracket.ts";
import type { Match } from "../types/tournament.ts";

// 1. Normalize Gemini JSON output (handles missing colors, invalid next_match links, self-links)
const normalized = normalizeScannedBracket({
  teams: [
    { temp_id: "T1", name: "Garuda Futsal" },
    { temp_id: "T2", name: "Elang FC", color: "invalid" },
  ],
  matches: [
    {
      temp_id: "M1",
      round: 1,
      match_number: 1,
      label: "SF 1",
      team_a_temp_id: "T1",
      team_b_temp_id: "T2",
      next_match_temp_id: "M1", // self-link should be stripped
      next_match_slot: "A",
    },
  ],
});

assert.equal(normalized.teams[0].short_name, "GF");
assert.match(normalized.teams[1].color, /^#[0-9a-fA-F]{6}$/);
assert.equal(normalized.matches[0].next_match_temp_id, null);
assert.equal(normalized.matches[0].next_match_slot, null);

// 2. Auto-progression & next active match selection
const baseMatch = {
  score_a: 0,
  score_b: 0,
  yellow_a: 0,
  yellow_b: 0,
  red_a: 0,
  red_b: 0,
  winner_id: null,
  timer_seconds: 1200,
  timer_running: false,
  timer_updated_at: "2026-01-01T00:00:00.000Z",
  half: 1 as const,
};

const matches: Match[] = [
  {
    ...baseMatch,
    id: "m1",
    round: 1,
    match_number: 1,
    label: "SF 1",
    team_a_id: "t1",
    team_b_id: "t2",
    status: "live",
    next_match_id: "m3",
    next_match_slot: "A",
  },
  {
    ...baseMatch,
    id: "m2",
    round: 1,
    match_number: 2,
    label: "SF 2",
    team_a_id: "t3",
    team_b_id: "t4",
    status: "pending",
    next_match_id: "m3",
    next_match_slot: "B",
  },
  {
    ...baseMatch,
    id: "m3",
    round: 2,
    match_number: 3,
    label: "Final",
    team_a_id: null,
    team_b_id: null,
    status: "pending",
    next_match_id: null,
    next_match_slot: null,
  },
];

const afterM1 = computeMatchFinish(matches, "m1", "t1");
assert.equal(afterM1.updatedMatches.find((m) => m.id === "m1")?.status, "finished");
assert.equal(afterM1.updatedMatches.find((m) => m.id === "m3")?.team_a_id, "t1");
assert.equal(afterM1.nextActiveMatchId, "m2");

const afterM2 = computeMatchFinish(afterM1.updatedMatches, "m2", "t4");
assert.equal(afterM2.updatedMatches.find((m) => m.id === "m3")?.team_b_id, "t4");
assert.equal(afterM2.nextActiveMatchId, "m3");

// Reject invalid winner
assert.throws(() => computeMatchFinish(matches, "m1", "t3"));

// 2b. Undo finish match reverts status & clears next match slot
const undoneM1 = computeMatchUndo(afterM1.updatedMatches, "m1");
assert.equal(undoneM1.updatedMatches.find((m) => m.id === "m1")?.status, "live");
assert.equal(undoneM1.updatedMatches.find((m) => m.id === "m1")?.winner_id, null);
assert.equal(undoneM1.updatedMatches.find((m) => m.id === "m3")?.team_a_id, null);
assert.deepEqual(undoneM1.clearNextSlot, { nextMatchId: "m3", slot: "A" });

// Reject undo if downstream match is already finished
const afterFinal = computeMatchFinish(afterM2.updatedMatches, "m3", "t1");
assert.throws(() => computeMatchUndo(afterFinal.updatedMatches, "m1"));

// 3. Clock calculation (count-up + cap)
const now = new Date("2026-01-01T00:01:05.000Z").getTime();
assert.equal(
  getDisplaySeconds(
    { timer_seconds: 1200, timer_running: true, timer_updated_at: "2026-01-01T00:00:00.000Z" },
    now
  ),
  1265
);
assert.equal(
  getDisplaySeconds(
    { timer_seconds: 1180, timer_running: true, timer_updated_at: "2026-01-01T00:00:00.000Z" },
    now,
    1200
  ),
  1200
);
assert.equal(formatClock(1265), "21:05");
assert.equal(parseCustomClockInput("12:30"), 750);
assert.equal(parseCustomClockInput("15"), 900);
assert.equal(parseCustomClockInput("0:45"), 45);
assert.equal(parseCustomClockInput("10:75"), null);
assert.equal(parseCustomClockInput("abc"), null);
assert.equal(createSampleBracket().matches.length, 3);

// 4. Split-tree layout (left half -> center final <- right half, including BYE & 3rd place)
const thirdPlace: Match = {
  ...baseMatch,
  id: "m3rd",
  round: 2,
  match_number: 4,
  label: "Perebutan Juara 3",
  team_a_id: null,
  team_b_id: null,
  status: "pending",
  next_match_id: null,
  next_match_slot: null,
};

const withThird = [...matches, thirdPlace];
const split = buildSplitBracketLayout(withThird);
assert.equal(split.finalMatch?.id, "m3");
assert.equal(split.thirdPlaceMatch?.id, "m3rd");
assert.equal(split.nodes.find((n) => n.match.id === "m1")?.side, "L");
assert.equal(split.nodes.find((n) => n.match.id === "m2")?.side, "R");
assert.equal(split.nodes.find((n) => n.match.id === "m3")?.side, "C");
assert.equal(split.leafCountL, 2);
assert.equal(split.leafCountR, 2);

// 5. Semifinal losers automatically route into Perebutan Juara 3 and rollback on Undo
const finSf1 = computeMatchFinish(withThird, "m1", "t1");
assert.equal(finSf1.updatedMatches.find((m) => m.id === "m3rd")?.team_a_id, "t2");
const finSf2 = computeMatchFinish(finSf1.updatedMatches, "m2", "t4");
assert.equal(finSf2.updatedMatches.find((m) => m.id === "m3rd")?.team_b_id, "t3");

const losers = getSemifinalLosers(finSf2.updatedMatches);
assert.equal(losers.loserA, "t2");
assert.equal(losers.loserB, "t3");

const undoSf1 = computeMatchUndo(finSf2.updatedMatches, "m1");
assert.equal(undoSf1.updatedMatches.find((m) => m.id === "m3rd")?.team_a_id, null);
assert.deepEqual(undoSf1.clearThirdPlaceSlot, { matchId: "m3rd", slot: "A" });

// Reject SF undo if Perebutan Juara 3 is already finished
const fin3rd = computeMatchFinish(finSf2.updatedMatches, "m3rd", "t2");
assert.throws(() => computeMatchUndo(fin3rd.updatedMatches, "m1"));

console.log("All bracket progression & clock self-checks passed.");

