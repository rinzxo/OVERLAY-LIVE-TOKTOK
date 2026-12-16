export type MatchStatus = "pending" | "live" | "finished";
export type BracketSlot = "A" | "B";

export interface Team {
  id: string;
  name: string;
  short_name: string;
  color: string;
  logo_url?: string | null;
  created_at?: string;
}

export interface Match {
  id: string;
  round: number;
  match_number: number;
  label: string;
  team_a_id: string | null;
  team_b_id: string | null;
  score_a: number;
  score_b: number;
  yellow_a: number;
  yellow_b: number;
  red_a: number;
  red_b: number;
  status: MatchStatus;
  winner_id: string | null;
  next_match_id: string | null;
  next_match_slot: BracketSlot | null;
  timer_seconds: number;
  timer_running: boolean;
  timer_updated_at: string;
  half: 1 | 2 | 3;
  created_at?: string;
}

export type PenaltyKick = "goal" | "miss";

export interface PenaltyState {
  active: boolean;
  matchId: string;
  kicksA: PenaltyKick[];
  kicksB: PenaltyKick[];
}

export interface FinishedMatchSummary {
  label: string;
  teamAName: string;
  teamBName: string;
  scoreA: number;
  scoreB: number;
  winnerSide: BracketSlot | "DRAW";
  penScoreA?: number;
  penScoreB?: number;
}

export interface SponsorItem {
  id: string;
  name: string;
  logoUrl: string;
  isTitle?: boolean;
}

export interface OverlayEvent {
  type:
    | "goal"
    | "yellow"
    | "red"
    | "match_switch"
    | "match_finish"
    | "time_add"
    | "penalty_update"
    | "penalty_miss"
    | "sponsor_update"
    | "ticker_update";
  team?: BracketSlot;
  teamName?: string;
  teamColor?: string;
  matchId?: string;
  addedMinutes?: number;
  deltaMinutes?: number;
  maxMinutes?: number; // 0 = unlimited, default 20
  timeTemplates?: number[];
  penalty?: PenaltyState | null;
  sponsors?: SponsorItem[];
  showSponsor?: boolean;
  runningText?: string;
  showRunningText?: boolean;
  finishedMatch?: FinishedMatchSummary;
  timestamp: number;
}

export interface LiveOverlayState {
  id: number;
  active_match_id: string | null;
  show_bracket: boolean;
  last_event: OverlayEvent | null;
  updated_at: string;
}

export interface DraftTeam {
  temp_id: string;
  name: string;
  short_name: string;
  color: string;
}

export interface DraftMatch {
  temp_id: string;
  round: number;
  match_number: number;
  label: string;
  team_a_temp_id: string | null;
  team_b_temp_id: string | null;
  next_match_temp_id: string | null;
  next_match_slot: BracketSlot | null;
}

export interface ScannedBracket {
  teams: DraftTeam[];
  matches: DraftMatch[];
}

