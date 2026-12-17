"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useTournamentRealtime } from "@/hooks/useTournamentRealtime";
import {
  buildSplitBracketLayout,
  formatClock,
  getDisplaySeconds,
} from "@/lib/bracket";
import type {
  BracketSlot,
  Match,
  OverlayEvent,
  PenaltyState,
  SponsorItem,
  Team,
} from "@/types/tournament";

const HALF_LABEL: Record<1 | 2 | 3, string> = {
  1: "BABAK 1",
  2: "BABAK 2",
  3: "EXTRA TIME",
};

export default function TransparentOverlayPage() {
  const { teams, matches, overlayState, loading, error } = useTournamentRealtime();
  const prefersReducedMotion = useReducedMotion();
  const [tick, setTick] = useState(0);
  const [activeAlert, setActiveAlert] = useState<OverlayEvent | null>(null);
  const lastSeenEventTs = useRef<number>(0);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const teamMap = useMemo(
    () => new Map<string, Team>(teams.map((t) => [t.id, t])),
    [teams]
  );

  const activeMatch: Match | null = useMemo(() => {
    if (!matches.length) return null;
    return (
      matches.find((m) => m.id === overlayState?.active_match_id) ??
      matches.find((m) => m.status === "live") ??
      matches[0]
    );
  }, [matches, overlayState?.active_match_id]);

  // Tick timer locally when match clock is running
  useEffect(() => {
    if (!activeMatch?.timer_running) return;
    const id = setInterval(() => setTick((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [activeMatch?.timer_running]);

  // Trigger transient scoreboard takeover (goal / card / match_switch)
  const lastEvent = overlayState?.last_event ?? null;
  const lastEventTs = lastEvent?.timestamp ?? 0;

  useEffect(() => {
    if (!lastEvent || !lastEventTs || lastEventTs <= lastSeenEventTs.current) return;
    if (Date.now() - lastEventTs > 12_000) {
      lastSeenEventTs.current = lastEventTs;
      return;
    }

    lastSeenEventTs.current = lastEventTs;
    // Persistent HUD updates never trigger transient takeover banners
    if (
      lastEvent.type === "time_add" ||
      lastEvent.type === "penalty_update" ||
      lastEvent.type === "sponsor_update" ||
      lastEvent.type === "ticker_update"
    ) {
      return;
    }

    setActiveAlert(lastEvent);
    if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    // Full-Time lower bar stays longer (~8.5s) than kickoff intro (~6.2s), then hides cleanly
    const duration =
      lastEvent.type === "match_finish"
        ? 8500
        : lastEvent.type === "match_switch"
        ? 6200
        : lastEvent.type === "goal"
        ? 4200
        : 3000;
    dismissTimerRef.current = setTimeout(() => {
      setActiveAlert(null);
      dismissTimerRef.current = null;
    }, duration);
  }, [lastEventTs, lastEvent]);

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    };
  }, []);

  const teamA = activeMatch?.team_a_id ? teamMap.get(activeMatch.team_a_id) ?? null : null;
  const teamB = activeMatch?.team_b_id ? teamMap.get(activeMatch.team_b_id) ?? null : null;

  const addedMinutes = useMemo(() => {
    const ev = overlayState?.last_event;
    if (!activeMatch || !ev || ev.matchId !== activeMatch.id) return 0;
    return Math.max(0, ev.addedMinutes ?? 0);
  }, [activeMatch, overlayState?.last_event]);

  const maxMinutes = useMemo(() => {
    const val = overlayState?.last_event?.maxMinutes;
    return typeof val === "number" && val >= 0 ? val : 20;
  }, [overlayState?.last_event?.maxMinutes]);

  const maxSeconds = maxMinutes > 0 ? (maxMinutes + addedMinutes) * 60 : undefined;

  const displaySeconds = useMemo(() => {
    void tick;
    return activeMatch ? getDisplaySeconds(activeMatch, Date.now(), maxSeconds) : 0;
  }, [activeMatch, tick, maxSeconds]);

  const activePenalty: PenaltyState | null = useMemo(() => {
    const p = overlayState?.last_event?.penalty;
    if (!activeMatch || !p || !p.active || p.matchId !== activeMatch.id) return null;
    return p;
  }, [activeMatch, overlayState?.last_event?.penalty]);

  const sponsors: SponsorItem[] = useMemo(() => {
    const list = overlayState?.last_event?.sponsors;
    return Array.isArray(list) ? list : [];
  }, [overlayState?.last_event?.sponsors]);

  const showSponsor: boolean = useMemo(() => {
    const val = overlayState?.last_event?.showSponsor;
    return typeof val === "boolean" ? val : true;
  }, [overlayState?.last_event?.showSponsor]);

  const titleSponsor: SponsorItem | null = useMemo(() => {
    if (!showSponsor || sponsors.length === 0) return null;
    return sponsors.find((s) => s.isTitle) ?? sponsors[0] ?? null;
  }, [showSponsor, sponsors]);

  const runningText: string = useMemo(() => {
    const val = overlayState?.last_event?.runningText;
    return typeof val === "string" ? val.trim() : "";
  }, [overlayState?.last_event?.runningText]);

  const showRunningText: boolean = useMemo(() => {
    const val = overlayState?.last_event?.showRunningText;
    return typeof val === "boolean" ? val : true;
  }, [overlayState?.last_event?.showRunningText]);

  const isFinishedHidden = Boolean(
    activeMatch &&
      activeMatch.status === "finished" &&
      activeAlert?.type !== "match_switch"
  );

  const showFullTimeBar = Boolean(
    activeAlert?.type === "match_finish" && activeAlert.finishedMatch
  );

  const activeLowerBarBusy = Boolean(
    activeAlert?.type === "match_switch" ||
      showFullTimeBar ||
      overlayState?.show_bracket
  );

  const canShowTicker = Boolean(
    !activeLowerBarBusy &&
      showRunningText &&
      (runningText.length > 0 || (showSponsor && sponsors.length > 0))
  );

  // Prefer full name for short names (e.g. "XII.G", "XI.A") so class letters are never cut off
  const pickRibbonLabel = (team: Team | null, fallback: string) => {
    if (!team) return fallback;
    const full = team.name.trim();
    if (full && full.length <= 8) return full.toUpperCase();
    return (team.short_name || full || fallback).toUpperCase();
  };

  const teamALabel = pickRibbonLabel(teamA, "TIM A");
  const teamBLabel = pickRibbonLabel(teamB, "TIM B");

  return (
    <div className="w-screen h-screen bg-transparent overflow-hidden relative select-none pointer-events-none flex flex-col items-center">
      {/* Full-viewport Broadcast Container (scales proportionally via vw on 1920x1080 & 1080x1920) */}
      <div className="w-full h-full relative flex flex-col justify-between px-[3vw] pt-[1.5vh] pb-[6vh]">
        {/* TOP SCOREBOARD HUD — Hidden during match_switch intro and after match ends */}
        <AnimatePresence>
          {activeMatch &&
            activeAlert?.type !== "match_switch" &&
            !showFullTimeBar &&
            !isFinishedHidden && (
            <motion.div
              key={activeMatch.id}
              initial={{ opacity: 0, y: -24, scale: 0.96 }}
              animate={{
                opacity: 1,
                y: 0,
                scale: 1,
                transition: { type: "spring", stiffness: 280, damping: 24, delay: 0.32 },
              }}
              exit={{
                opacity: 0,
                y: -20,
                scale: 0.96,
                transition: { duration: 0.18, delay: 0 },
              }}
              className="w-[33vw] mx-auto relative"
            >
              <ArenaClassScoreboard
                teamAName={teamALabel}
                teamBName={teamBLabel}
                scoreA={activeMatch.score_a}
                scoreB={activeMatch.score_b}
                yellowA={activeMatch.yellow_a}
                redA={activeMatch.red_a}
                yellowB={activeMatch.yellow_b}
                redB={activeMatch.red_b}
                halfLabel={HALF_LABEL[activeMatch.half]}
                clockText={formatClock(displaySeconds)}
                addedMinutes={addedMinutes}
                penalty={activePenalty}
                activeAlert={activeAlert}
              />

              {/* SLOT SPONSOR #1: Aligned beside the top scoreboard (single motion wrapper) */}
              {showSponsor &&
                sponsors.length > 0 &&
                !overlayState?.show_bracket && (
                  <SponsorBesideScoreboard
                    sponsors={sponsors}
                    reducedMotion={Boolean(prefersReducedMotion)}
                  />
                )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* CENTER SAFE ZONE SPACER */}
        <div className="flex-1" />

        {/* LOWER-THIRD KICKOFF / FULL-TIME SCORE BAR */}
        <div className="w-full relative min-h-[84px] flex items-end justify-center">
          <AnimatePresence>
            {activeAlert?.type === "match_switch" && activeMatch && (
              <LowerThirdMatchIntro
                key={`intro-${activeAlert.timestamp}`}
                teamAName={(teamA?.name || "TIM A").toUpperCase()}
                teamBName={(teamB?.name || "TIM B").toUpperCase()}
                scoreA={activeMatch.score_a}
                scoreB={activeMatch.score_b}
                topBadgeText={formatClock(displaySeconds)}
                matchLabel={
                  activeMatch.label || `MATCH ${activeMatch.match_number}`
                }
                sponsors={showSponsor ? sponsors : []}
                entryDelay={1.05}
              />
            )}
            {showFullTimeBar && activeAlert?.finishedMatch && (
              <LowerThirdMatchIntro
                key={`finish-${activeAlert.timestamp}`}
                teamAName={activeAlert.finishedMatch.teamAName.toUpperCase()}
                teamBName={activeAlert.finishedMatch.teamBName.toUpperCase()}
                scoreA={activeAlert.finishedMatch.scoreA}
                scoreB={activeAlert.finishedMatch.scoreB}
                topBadgeText={
                  activeAlert.finishedMatch.winnerSide === "DRAW"
                    ? "FULL TIME • SERI"
                    : activeAlert.finishedMatch.penScoreA !== undefined
                    ? `FULL TIME • PEN ${activeAlert.finishedMatch.penScoreA}-${activeAlert.finishedMatch.penScoreB}`
                    : "FULL TIME"
                }
                matchLabel={activeAlert.finishedMatch.label}
                winnerSide={activeAlert.finishedMatch.winnerSide}
                sponsors={showSponsor ? sponsors : []}
                entryDelay={0.18}
              />
            )}
            {canShowTicker && (
              <BroadcastLowerTicker
                key="lower-ticker"
                text={runningText}
                sponsors={showSponsor ? sponsors : []}
                reducedMotion={Boolean(prefersReducedMotion)}
              />
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* FULL-SCREEN LIVE BRACKET OVERLAY */}
      <AnimatePresence>
        {overlayState?.show_bracket && activeAlert?.type !== "match_switch" && (
          <ArenaClassLiveBracket
            key="live-bracket"
            matches={matches}
            teamMap={teamMap}
            activeMatchId={activeMatch?.id ?? null}
            loading={loading}
            error={error}
            sponsors={showSponsor ? sponsors : []}
            reducedMotion={Boolean(prefersReducedMotion)}
          />
        )}
      </AnimatePresence>

      {/* FULL-SCREEN STEPPED BLOCK WIPE STINGER (BRI Super League 0:23-0:24 style) */}
      <AnimatePresence>
        {activeAlert?.type === "match_switch" && activeMatch && (
          <ArenaClassStinger
            key={`stinger-${activeAlert.timestamp}`}
            matchLabel={activeMatch.label || `MATCH ${activeMatch.match_number}`}
            titleSponsor={titleSponsor}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Persistent Lower-Bar Running Text Ticker that flips every 6 seconds between:
 * - Continuous scrolling running text (edited in /admin)
 * - Sponsor logos strip
 * Automatically hidden whenever Intro Match, Full-Time lower bar, or Live Bracket is active.
 */
function BroadcastLowerTicker({
  text,
  sponsors,
  reducedMotion,
}: {
  text: string;
  sponsors: SponsorItem[];
  reducedMotion: boolean;
}) {
  const hasText = text.length > 0;
  const hasSponsors = sponsors.length > 0;
  const [showSponsorsMode, setShowSponsorsMode] = useState(!hasText && hasSponsors);

  useEffect(() => {
    if (!hasText) {
      setShowSponsorsMode(true);
      return;
    }
    if (!hasSponsors) {
      setShowSponsorsMode(false);
      return;
    }
    const id = setInterval(() => {
      setShowSponsorsMode((prev) => !prev);
    }, 6000);
    return () => clearInterval(id);
  }, [hasText, hasSponsors]);

  return (
    <motion.div
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 18 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      style={{ perspective: 900 }}
      className="absolute inset-x-0 bottom-0 w-[68vw] min-w-[300px] mx-auto"
    >
      <div className="h-[3.1vw] min-h-[36px] max-h-[60px] rounded-xl overflow-hidden bg-[#2A0C03]/92 border-2 border-[#EF7D4A] shadow-[0_8px_20px_rgba(0,0,0,0.45)] flex items-stretch">
        {/* Left Arena Class Identity Tag */}
        <div className="bg-[#EF7D4A] px-[1.2vw] min-w-[78px] flex items-center justify-center gap-1.5 shrink-0 border-r-2 border-[#FCDA62]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/arena-class-logo.png"
            alt="Arena Class"
            width={28}
            height={28}
            className="w-[2vw] h-[2vw] min-w-[22px] min-h-[22px] shrink-0"
          />
          <span
            className="text-[1.1vw] min-text-[11px] font-extrabold uppercase tracking-wider text-[#2A0C03] whitespace-nowrap"
            style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
          >
            {showSponsorsMode ? "SPONSOR" : "INFO LIVE"}
          </span>
        </div>

        {/* 6-Second 3D Flip Viewport (Running Text <-> Sponsor Logos) */}
        <div className="flex-1 min-w-0 relative overflow-hidden flex items-center">
          <AnimatePresence mode="wait">
            {showSponsorsMode && hasSponsors ? (
              <motion.div
                key="ticker-sponsors"
                initial={
                  reducedMotion
                    ? { opacity: 0 }
                    : { rotateX: 90, opacity: 0 }
                }
                animate={{ rotateX: 0, opacity: 1 }}
                exit={
                  reducedMotion
                    ? { opacity: 0 }
                    : { rotateX: -90, opacity: 0 }
                }
                transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
                className="w-full h-full flex items-center justify-center gap-[1.8vw] px-[1.5vw] overflow-hidden"
              >
                {sponsors.map((sp) => (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    key={sp.id}
                    src={sp.logoUrl}
                    alt={sp.name}
                    width={96}
                    height={36}
                    className="h-[2.1vw] min-h-[22px] max-h-[42px] w-auto max-w-[8vw] object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)] shrink-0"
                  />
                ))}
              </motion.div>
            ) : (
              <motion.div
                key="ticker-text"
                initial={
                  reducedMotion
                    ? { opacity: 0 }
                    : { rotateX: 90, opacity: 0 }
                }
                animate={{ rotateX: 0, opacity: 1 }}
                exit={
                  reducedMotion
                    ? { opacity: 0 }
                    : { rotateX: -90, opacity: 0 }
                }
                transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
                className="w-full h-full flex items-center overflow-hidden"
              >
                <div className="arena-marquee-track items-center">
                  {[0, 1].map((dup) => (
                    <span
                      key={dup}
                      className="text-[1.45vw] font-extrabold uppercase tracking-wider text-[#FFF8F0] whitespace-nowrap pr-[5vw]"
                      style={{
                        fontFamily: "var(--font-display-condensed), sans-serif",
                      }}
                    >
                      {text}
                      <span className="text-[#FCDA62] mx-[2.5vw]">•</span>
                      {text}
                      <span className="text-[#FCDA62] mx-[2.5vw]">•</span>
                    </span>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  );
}

/**
 * Slot Sponsor #1: Symmetrical logo-only sponsors flanking BOTH sides (left & right)
 * of the top scoreboard ribbon so the top HUD stays balanced.
 * - With 2+ sponsors: left shows current, right shows next (both rotate every 8s).
 * - With 1 sponsor: mirrors cleanly on both sides for visual symmetry.
 */
function SponsorBesideScoreboard({
  sponsors,
  reducedMotion,
}: {
  sponsors: SponsorItem[];
  reducedMotion: boolean;
}) {
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    if (sponsors.length <= 1) {
      setIdx(0);
      return;
    }
    const id = setInterval(() => {
      setIdx((prev) => (prev + 1) % sponsors.length);
    }, 6000);
    return () => clearInterval(id);
  }, [sponsors.length]);

  const leftSponsor = sponsors[idx % sponsors.length];
  const rightSponsor =
    sponsors.length > 1
      ? sponsors[(idx + 1) % sponsors.length]
      : leftSponsor;

  if (!leftSponsor || !rightSponsor) return null;

  return (
    <div className="pointer-events-none">
      {/* Left Sponsor */}
      <div className="absolute right-full mr-[1.1vw] top-[42%] -translate-y-1/2">
        <AnimatePresence mode="wait">
          <motion.img
            key={`l-${leftSponsor.id}`}
            src={leftSponsor.logoUrl}
            alt={leftSponsor.name}
            width={96}
            height={64}
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.28 }}
            className="h-[3.8vw] max-h-[76px] min-h-[24px] w-auto max-w-[6vw] object-contain drop-shadow-[0_3px_10px_rgba(0,0,0,0.45)]"
          />
        </AnimatePresence>
      </div>

      {/* Right Sponsor */}
      <div className="absolute left-full ml-[1.1vw] top-[42%] -translate-y-1/2">
        <AnimatePresence mode="wait">
          <motion.img
            key={`r-${rightSponsor.id}`}
            src={rightSponsor.logoUrl}
            alt={rightSponsor.name}
            width={96}
            height={64}
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.28 }}
            className="h-[3.8vw] max-h-[76px] min-h-[24px] w-auto max-w-[6vw] object-contain drop-shadow-[0_3px_10px_rgba(0,0,0,0.45)]"
          />
        </AnimatePresence>
      </div>
    </div>
  );
}

/**
 * Classic Symmetrical Split-Tree Knockout Bracket (Left -> Center Final -> JUARA <- Right)
 * styled in Arena Class broadcast palette (#2A0C03 plate, #EF7D4A frame, #FCDA62 live/winner accent).
 * Scales cleanly from 4 teams up to 30+ teams (including BYEs) on 9:16 TikTok LIVE.
 */
function ArenaClassLiveBracket({
  matches,
  teamMap,
  activeMatchId,
  loading,
  error,
  sponsors,
  reducedMotion,
}: {
  matches: Match[];
  teamMap: Map<string, Team>;
  activeMatchId: string | null;
  loading: boolean;
  error: string | null;
  sponsors: SponsorItem[];
  reducedMotion: boolean;
}) {
  const layout = useMemo(() => buildSplitBracketLayout(matches), [matches]);
  const maxLeaves = Math.max(layout.leafCountL, layout.leafCountR, 2);

  // Dynamic SVG height so both 4-team and 30-team brackets stay crisp and readable
  const svgW = 860;
  const padTop = 64;
  const padBot = 34;
  const rowStep = maxLeaves <= 4 ? 56 : maxLeaves <= 8 ? 38 : 28;
  const treeH = Math.max(200, maxLeaves * rowStep);
  const svgH = padTop + treeH + padBot;

  const centerX = svgW / 2;
  const outerMargin = 92; // space for outer left/right team names
  const centerGap = 36; // half-width of center Final bridge
  const halfSpan = centerX - outerMargin - centerGap;

  const depthSpanL = Math.max(1, layout.maxDepthL);
  const depthSpanR = Math.max(1, layout.maxDepthR);
  const colW_L = halfSpan / depthSpanL;
  const colW_R = halfSpan / depthSpanR;

  const yPx = (normY: number) => padTop + normY * treeH;
  const teamFontSize = maxLeaves <= 4 ? 22 : maxLeaves <= 8 ? 17 : 14;
  const numFontSize = maxLeaves <= 4 ? 15 : maxLeaves <= 8 ? 13 : 11;

  const finalNode = layout.nodes.find((n) => n.side === "C");
  const champion = finalNode?.match.winner_id
    ? teamMap.get(finalNode.match.winner_id) ?? null
    : null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reducedMotion ? 0.12 : 0.22 }}
      className="fixed inset-0 z-40 p-3 sm:p-5 flex items-center justify-center bg-[#2A0C03]/92"
    >
      <motion.section
        aria-label="Live Bracket Turnamen Arena Class"
        initial={
          reducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 28, scale: 0.94 }
        }
        animate={
          reducedMotion
            ? { opacity: 1 }
            : { opacity: 1, y: 0, scale: 1 }
        }
        exit={
          reducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 20, scale: 0.95 }
        }
        transition={{
          type: "spring",
          stiffness: 260,
          damping: 24,
        }}
        className="w-full h-full flex flex-col overflow-hidden rounded-xl border-2 border-[#EF7D4A] bg-[#2A0C03] shadow-[0_18px_40px_rgba(0,0,0,0.6)]"
      >
        {/* Arena Class Header Ribbon */}
        <motion.div
          initial={reducedMotion ? false : { y: -18, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.28, delay: reducedMotion ? 0 : 0.08 }}
          className="flex items-center justify-between gap-2 bg-[#EF7D4A] px-4 py-2 border-b-2 border-[#FCDA62] shrink-0"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/arena-class-logo.png"
              alt="Arena Class"
              width={34}
              height={34}
              className="w-[34px] h-[34px] shrink-0"
            />
            <h2
              className="text-xl sm:text-2xl leading-none font-extrabold tracking-wide text-[#2A0C03] uppercase truncate"
              style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
            >
              BAGAN FUTSAL ARENA CLASS
            </h2>
          </div>
          <span
            className="px-2.5 py-0.5 bg-[#2A0C03] text-[#FCDA62] text-xs font-extrabold tracking-wider uppercase rounded shrink-0"
            style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
          >
            {matches.length} MATCH
          </span>
        </motion.div>

        {/* Explicit Loading / Error / Empty States (R-27) */}
        <div className="flex-1 min-h-0 p-2 sm:p-3 flex items-center justify-center">
          {loading ? (
            <div className="py-8 text-center text-sm font-semibold text-[#F6C188]">
              Memuat bagan pertandingan...
            </div>
          ) : error ? (
            <div className="py-6 px-3 rounded-lg bg-[#4A1406] border border-[#EF7D4A] text-center text-xs font-semibold text-white">
              Gagal memuat bagan: {error}
            </div>
          ) : layout.nodes.length === 0 ? (
            <div className="py-8 text-center text-sm font-semibold text-[#F6C188]">
              Belum ada jadwal bagan.
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              preserveAspectRatio="xMidYMid meet"
              className="w-full h-full block"
              xmlns="http://www.w3.org/2000/svg"
            >
            {/* Left & Right Tree Branches (staggered inward reveal) */}
            {layout.nodes
              .filter((n) => n.side !== "C")
              .map((node, idx) => {
                const isLeft = node.side === "L";
                const colW = isLeft ? colW_L : colW_R;
                const joinX = isLeft
                  ? centerX - centerGap - (node.depth - 1) * colW
                  : centerX + centerGap + (node.depth - 1) * colW;
                const inX = isLeft ? joinX - colW : joinX + colW;
                const outerEdgeX = isLeft ? outerMargin : svgW - outerMargin;

                // Leaf lines always reach all the way to the outer edge (handles BYEs cleanly!)
                const startXA = node.hasChildA ? inX : outerEdgeX;
                const startXB = node.hasChildB ? inX : outerEdgeX;

                const ya = yPx(node.yA);
                const yb = yPx(node.yB);
                const ym = yPx(node.y);

                const m = node.match;
                const isLive = m.id === activeMatchId;
                const aWon = Boolean(m.winner_id && m.winner_id === m.team_a_id);
                const bWon = Boolean(m.winner_id && m.winner_id === m.team_b_id);

                const teamA = m.team_a_id ? teamMap.get(m.team_a_id) ?? null : null;
                const teamB = m.team_b_id ? teamMap.get(m.team_b_id) ?? null : null;

                const strokeBase = "rgba(242, 167, 97, 0.55)";
                const strokeGold = "#FCDA62";
                const strokeA = aWon || isLive ? strokeGold : strokeBase;
                const strokeB = bWon || isLive ? strokeGold : strokeBase;
                const strokeVert = aWon || bWon || isLive ? strokeGold : strokeBase;

                return (
                  <motion.g
                    key={m.id}
                    initial={
                      reducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, x: isLeft ? -14 : 14 }
                    }
                    animate={{ opacity: 1, x: 0 }}
                    transition={{
                      duration: 0.28,
                      delay: reducedMotion ? 0 : Math.min(0.45, 0.1 + idx * 0.015),
                      ease: "easeOut",
                    }}
                  >
                    {/* Slot A horizontal arm */}
                    <line
                      x1={startXA}
                      y1={ya}
                      x2={joinX}
                      y2={ya}
                      stroke={strokeA}
                      strokeWidth={aWon || isLive ? 2.6 : 1.6}
                    />
                    {/* Slot B horizontal arm */}
                    <line
                      x1={startXB}
                      y1={yb}
                      x2={joinX}
                      y2={yb}
                      stroke={strokeB}
                      strokeWidth={bWon || isLive ? 2.6 : 1.6}
                    />
                    {/* Vertical fork connector */}
                    <line
                      x1={joinX}
                      y1={ya}
                      x2={joinX}
                      y2={yb}
                      stroke={strokeVert}
                      strokeWidth={aWon || bWon || isLive ? 2.6 : 1.6}
                    />

                    {/* Match number tucked inside fork (just like reference image) */}
                    {isLive ? (
                      <g>
                        <rect
                          x={isLeft ? joinX - 28 : joinX + 4}
                          y={ym - 10}
                          width={24}
                          height={20}
                          rx={4}
                          fill="#FCDA62"
                        />
                        <text
                          x={isLeft ? joinX - 16 : joinX + 16}
                          y={ym + 4.5}
                          textAnchor="middle"
                          fill="#2A0C03"
                          fontSize={numFontSize}
                          fontWeight="800"
                          style={{
                            fontFamily: "var(--font-display-condensed), sans-serif",
                          }}
                        >
                          {m.match_number}
                        </text>
                      </g>
                    ) : (
                      <text
                        x={isLeft ? joinX - 14 : joinX + 14}
                        y={ym + 4}
                        textAnchor="middle"
                        fill={aWon || bWon ? "#FCDA62" : "#F6C188"}
                        fontSize={numFontSize}
                        fontWeight="800"
                        style={{
                          fontFamily: "var(--font-display-condensed), sans-serif",
                        }}
                      >
                        {m.match_number}
                      </text>
                    )}

                    {/* Outer leaf team names (Slot A) */}
                    {!node.hasChildA && (
                      <text
                        x={isLeft ? outerEdgeX - 8 : outerEdgeX + 8}
                        y={ya + teamFontSize * 0.35}
                        textAnchor={isLeft ? "end" : "start"}
                        fill={
                          aWon
                            ? "#FCDA62"
                            : m.status === "finished" && !aWon
                            ? "#C79C82"
                            : "#FFFFFF"
                        }
                        fontSize={teamFontSize}
                        fontWeight="800"
                        style={{
                          fontFamily: "var(--font-display-condensed), sans-serif",
                        }}
                      >
                        {(
                          (teamA?.name && teamA.name.length <= 7
                            ? teamA.name
                            : teamA?.short_name || teamA?.name) || "TBD"
                        ).slice(0, 7)}
                      </text>
                    )}

                    {/* Outer leaf team names (Slot B) */}
                    {!node.hasChildB && (
                      <text
                        x={isLeft ? outerEdgeX - 8 : outerEdgeX + 8}
                        y={yb + teamFontSize * 0.35}
                        textAnchor={isLeft ? "end" : "start"}
                        fill={
                          bWon
                            ? "#FCDA62"
                            : m.status === "finished" && !bWon
                            ? "#C79C82"
                            : "#FFFFFF"
                        }
                        fontSize={teamFontSize}
                        fontWeight="800"
                        style={{
                          fontFamily: "var(--font-display-condensed), sans-serif",
                        }}
                      >
                        {(
                          (teamB?.name && teamB.name.length <= 7
                            ? teamB.name
                            : teamB?.short_name || teamB?.name) || "TBD"
                        ).slice(0, 7)}
                      </text>
                    )}

                    {/* Advancing winner label along the outgoing line for decided rounds */}
                    {m.winner_id && (
                      <text
                        x={isLeft ? joinX + colW * 0.48 : joinX - colW * 0.48}
                        y={ym - 5}
                        textAnchor="middle"
                        fill="#FCDA62"
                        fontSize={Math.max(11, teamFontSize - 2)}
                        fontWeight="800"
                        style={{
                          fontFamily: "var(--font-display-condensed), sans-serif",
                        }}
                      >
                        {(() => {
                          const w = teamMap.get(m.winner_id);
                          const label =
                            w?.name && w.name.length <= 6
                              ? w.name
                              : w?.short_name || w?.name || "";
                          return label.slice(0, 6);
                        })()}
                      </text>
                    )}
                  </motion.g>
                );
              })}

            {/* CENTER FINAL BRIDGE + VERTICAL STEM UP TO JUARA */}
            {finalNode && (
              <motion.g
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{
                  type: "spring",
                  stiffness: 280,
                  damping: 22,
                  delay: reducedMotion ? 0 : 0.24,
                }}
                style={{ transformOrigin: `${centerX}px ${svgH / 2}px` }}
              >
                {(() => {
                  const fm = finalNode.match;
                  const yFinal = yPx(finalNode.y);
                  const leftJoinX = centerX - centerGap;
                  const rightJoinX = centerX + centerGap;
                  const isFinalLive = fm.id === activeMatchId;
                  const hasChamp = Boolean(champion);
                  const strokeMain =
                    hasChamp || isFinalLive
                      ? "#FCDA62"
                      : "rgba(242, 167, 97, 0.75)";

                  return (
                    <>
                      {/* Horizontal Final bridge connecting Left half & Right half */}
                      <line
                        x1={leftJoinX}
                        y1={yFinal}
                        x2={rightJoinX}
                        y2={yFinal}
                        stroke={strokeMain}
                        strokeWidth={hasChamp || isFinalLive ? 3 : 2}
                      />

                      {/* Vertical line rising straight up from Final to JUARA */}
                      <line
                        x1={centerX}
                        y1={yFinal}
                        x2={centerX}
                        y2={46}
                        stroke={strokeMain}
                        strokeWidth={hasChamp || isFinalLive ? 3 : 2}
                      />

                      {/* Final Match Number Pill right at center bridge */}
                      <rect
                        x={centerX - 18}
                        y={yFinal - 11}
                        width={36}
                        height={22}
                        rx={5}
                        fill={isFinalLive ? "#FCDA62" : "#EF7D4A"}
                        stroke="#2A0C03"
                        strokeWidth={2}
                      />
                      <text
                        x={centerX}
                        y={yFinal + 5}
                        textAnchor="middle"
                        fill="#2A0C03"
                        fontSize={14}
                        fontWeight="800"
                        style={{
                          fontFamily: "var(--font-display-condensed), sans-serif",
                        }}
                      >
                        {fm.match_number}
                      </text>

                      {/* JUARA Top Center Crown Plate */}
                      <rect
                        x={centerX - 66}
                        y={8}
                        width={132}
                        height={34}
                        rx={7}
                        fill={hasChamp ? "#FCDA62" : "#3B1204"}
                        stroke="#FCDA62"
                        strokeWidth={2}
                      />
                      <text
                        x={centerX}
                        y={31}
                        textAnchor="middle"
                        fill={hasChamp ? "#2A0C03" : "#FCDA62"}
                        fontSize={19}
                        fontWeight="800"
                        letterSpacing="1"
                        style={{
                          fontFamily: "var(--font-display-condensed), sans-serif",
                        }}
                      >
                        {champion
                          ? (champion.short_name || champion.name).toUpperCase()
                          : "JUARA"}
                      </text>

                      {/* Optional Perebutan Juara 3 Card centered below the Final bridge */}
                      {layout.thirdPlaceMatch && (() => {
                        const tp = layout.thirdPlaceMatch;
                        const tpA = tp.team_a_id ? teamMap.get(tp.team_a_id) ?? null : null;
                        const tpB = tp.team_b_id ? teamMap.get(tp.team_b_id) ?? null : null;
                        const tpWinner = tp.winner_id ? teamMap.get(tp.winner_id) ?? null : null;
                        const isTpLive = tp.id === activeMatchId;
                        const lbl = (t: Team | null) =>
                          ((t?.name && t.name.length <= 7
                            ? t.name
                            : t?.short_name || t?.name) || "TBD").slice(0, 7);
                        const boxY = Math.min(svgH - 76, yFinal + 28);
                        return (
                          <g>
                            <rect
                              x={centerX - 66}
                              y={boxY}
                              width={132}
                              height={42}
                              rx={7}
                              fill={isTpLive ? "#451607" : "#3B1204"}
                              stroke={isTpLive || tpWinner ? "#FCDA62" : "#EF7D4A"}
                              strokeWidth={isTpLive || tpWinner ? 2.2 : 1.5}
                            />
                            <text
                              x={centerX}
                              y={boxY + 14}
                              textAnchor="middle"
                              fill="#FCDA62"
                              fontSize={11}
                              fontWeight="800"
                              letterSpacing="1"
                              style={{
                                fontFamily: "var(--font-display-condensed), sans-serif",
                              }}
                            >
                              {tpWinner ? "JUARA 3" : "PEREBUTAN JUARA 3"}
                            </text>
                            <text
                              x={centerX}
                              y={boxY + 32}
                              textAnchor="middle"
                              fill={tpWinner ? "#FCDA62" : "#FFFFFF"}
                              fontSize={15}
                              fontWeight="800"
                              style={{
                                fontFamily: "var(--font-display-condensed), sans-serif",
                              }}
                            >
                              {tpWinner
                                ? lbl(tpWinner).toUpperCase()
                                : `${lbl(tpA).toUpperCase()} vs ${lbl(tpB).toUpperCase()}`}
                            </text>
                          </g>
                        );
                      })()}

                      {/* Bottom Footer Title (matching "BAGAN FUTSAL..." in reference) */}
                      <text
                        x={centerX}
                        y={svgH - 10}
                        textAnchor="middle"
                        fill="#F6C188"
                        fontSize={14}
                        fontWeight="800"
                        letterSpacing="1.5"
                        style={{
                          fontFamily: "var(--font-display-condensed), sans-serif",
                        }}
                      >
                        ARENA CLASS FUTSAL
                      </text>
                    </>
                  );
                })()}
              </motion.g>
            )}
            </svg>
          )}
        </div>

        {/* SLOT SPONSOR #2: All-Sponsor Strip in Full-Screen Live Bracket Footer */}
        {sponsors.length > 0 && (
          <div className="shrink-0 bg-[#1C0802] border-t border-[#EF7D4A]/60 px-4 py-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5">
            <span
              className="text-xs font-extrabold uppercase tracking-widest text-[#F6C188]"
              style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
            >
              DIDUKUNG OLEH
            </span>
            {sponsors.map((sp) => (
              <div key={sp.id} className="flex items-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={sp.logoUrl}
                  alt={sp.name}
                  width={96}
                  height={32}
                  className="h-7 sm:h-8 w-auto max-w-[120px] object-contain"
                />
              </div>
            ))}
          </div>
        )}
      </motion.section>
    </motion.div>
  );
}

/**
 * Full-screen stepped geometric block wipe stinger (Indosiar / BRI Super League 0:23-0:24)
 * styled in Arena Class gold / coral / burnt-orange palette.
 */
function ArenaClassStinger({
  matchLabel,
  titleSponsor,
}: {
  matchLabel: string;
  titleSponsor: SponsorItem | null;
}) {
  const rows = [
    { delay: 0.0, offset: 0 },
    { delay: 0.045, offset: 12 },
    { delay: 0.09, offset: 24 },
    { delay: 0.135, offset: 12 },
    { delay: 0.18, offset: 0 },
  ];

  return (
    <motion.div
      initial={{ opacity: 1 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      className="fixed inset-0 z-50 overflow-hidden pointer-events-none flex flex-col"
    >
      {/* Stepped horizontal wipe bands */}
      {rows.map((row, idx) => (
        <div key={idx} className="flex-1 relative overflow-hidden">
          {/* Leading gold/cream accent step */}
          <motion.div
            initial={{ x: "-115%" }}
            animate={{ x: ["-115%", "0%", "0%", "115%"] }}
            transition={{
              duration: 1.35,
              times: [0, 0.28, 0.68, 1],
              delay: row.delay,
              ease: [0.76, 0, 0.24, 1],
            }}
            className="absolute inset-0 bg-[#FCDA62]"
          />
          {/* Main coral-to-burnt-orange broadcast sweep */}
          <motion.div
            initial={{ x: "-115%" }}
            animate={{ x: ["-115%", "0%", "0%", "115%"] }}
            transition={{
              duration: 1.35,
              times: [0, 0.32, 0.65, 1],
              delay: row.delay + 0.05,
              ease: [0.76, 0, 0.24, 1],
            }}
            className="absolute inset-0"
            style={{
              background:
                idx % 2 === 0
                  ? "linear-gradient(120deg, #EF7D4A 0%, #C23C00 100%)"
                  : "linear-gradient(120deg, #E16F3D 0%, #B83B00 100%)",
            }}
          />
        </div>
      ))}

      {/* Centered ARENA CLASS Emblem + Match Label */}
      <motion.div
        initial={{ opacity: 0, scale: 0.72 }}
        animate={{
          opacity: [0, 1, 1, 0],
          scale: [0.72, 1.04, 1, 0.9],
        }}
        transition={{
          duration: 1.25,
          times: [0, 0.28, 0.7, 1],
          delay: 0.16,
          ease: "easeOut",
        }}
        className="absolute inset-0 flex flex-col items-center justify-center gap-3"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/arena-class-wordmark.png"
          alt="Arena Class"
          width={500}
          height={292}
          className="w-[28vw] min-w-[220px] h-auto drop-shadow-[0_14px_32px_rgba(0,0,0,0.45)]"
        />
        <span
          className="inline-block px-[2.4vw] py-[0.45vw] rounded-full bg-[#FCDA62] text-[#C23C00] text-[1.6vw] font-extrabold tracking-widest uppercase shadow-lg"
          style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
        >
          {matchLabel}
        </span>

        {/* SLOT SPONSOR #3: Clean Logo-Only Title Sponsor inside Stinger Transition */}
        {titleSponsor && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={titleSponsor.logoUrl}
            alt={titleSponsor.name}
            width={220}
            height={88}
            className="mt-[1.2vw] h-[4.8vw] min-h-[40px] w-auto max-w-[18vw] object-contain drop-shadow-[0_8px_20px_rgba(0,0,0,0.4)]"
          />
        )}
      </motion.div>
    </motion.div>
  );
}

/**
 * Broadcast lower-third match intro bar (Indosiar / BRI Super League 0:26-0:30):
 * - Center dark-coral score & logo box + top clock tab pops up first
 * - Left (yellow) & right (burnt-orange) wings unfold smoothly from center
 * - Team names wipe in horizontally, then entire bar folds back cleanly
 */
function LowerThirdMatchIntro({
  teamAName,
  teamBName,
  scoreA,
  scoreB,
  topBadgeText,
  matchLabel,
  winnerSide,
  sponsors = [],
  entryDelay = 1.05,
}: {
  teamAName: string;
  teamBName: string;
  scoreA: number;
  scoreB: number;
  topBadgeText: string;
  matchLabel: string;
  winnerSide?: BracketSlot | "DRAW";
  sponsors?: SponsorItem[];
  entryDelay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{
        opacity: 1,
        y: 0,
        transition: { duration: 0.35, delay: entryDelay, ease: [0.22, 1, 0.36, 1] },
      }}
      exit={{
        opacity: 0,
        y: 20,
        scale: 0.94,
        transition: { duration: 0.25, delay: 0, ease: "easeIn" },
      }}
      className="absolute inset-x-0 bottom-0 w-[60vw] min-w-[320px] mx-auto flex flex-col items-center drop-shadow-[0_10px_22px_rgba(0,0,0,0.45)]"
    >
      {/* All Active Sponsors Row above the Lower-Third Bar */}
      {sponsors.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{
            opacity: 1,
            y: 0,
            transition: { duration: 0.28, delay: entryDelay + 0.35 },
          }}
          exit={{ opacity: 0, transition: { duration: 0.15, delay: 0 } }}
          className="mb-[0.7vw] flex flex-wrap items-center justify-center gap-[1.4vw] px-2"
        >
          {sponsors.map((sp) => (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              key={sp.id}
              src={sp.logoUrl}
              alt={sp.name}
              width={110}
              height={44}
              className="h-[2.8vw] min-h-[26px] w-auto max-w-[8vw] object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)]"
            />
          ))}
        </motion.div>
      )}

      {/* Top Clock / FULL TIME + Match Label Tab */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{
          opacity: 1,
          y: 0,
          transition: { duration: 0.25, delay: entryDelay + 0.3 },
        }}
        exit={{ opacity: 0, transition: { duration: 0.15, delay: 0 } }}
        className="px-[1.8vw] py-[0.3vw] rounded-t-xl bg-[#5A1E08] border-x-2 border-t-2 border-[#FCDA62]/55 flex items-center gap-[0.8vw] text-[1.05vw] font-bold tracking-wider text-[#FCDA62] uppercase"
        style={{ fontFamily: "var(--font-score-rounded), sans-serif" }}
      >
        <span>{topBadgeText}</span>
        <span className="opacity-50">•</span>
        <span
          style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
        >
          {matchLabel}
        </span>
      </motion.div>

      {/* Main Lower-Third Horizontal Bar */}
      <div className="w-full grid grid-cols-[1fr_auto_1fr] items-stretch h-[4.8vw] min-h-[54px] max-h-[104px] relative">
        {/* Left Wing (Team A — Yellow #FCDA62 unfolding right-to-left from center) */}
        <motion.div
          initial={{ scaleX: 0 }}
          animate={{
            scaleX: 1,
            transition: {
              duration: 0.42,
              delay: entryDelay + 0.23,
              ease: [0.22, 1, 0.36, 1],
            },
          }}
          exit={{ scaleX: 0, transition: { duration: 0.22, delay: 0, ease: "easeIn" } }}
          style={{ transformOrigin: "right center" }}
          className={`bg-gradient-to-r from-[#F2A761] via-[#FCDA62] to-[#FCDA62] rounded-l-xl flex items-center justify-center gap-2 px-[1.8vw] overflow-hidden border-y-2 border-l-2 ${
            winnerSide === "A" ? "border-white" : "border-[#FCDA62]"
          }`}
        >
          <motion.span
            initial={{ clipPath: "inset(0 100% 0 0)" }}
            animate={{
              clipPath: "inset(0 0% 0 0)",
              transition: { duration: 0.45, delay: entryDelay + 0.55, ease: "easeOut" },
            }}
            exit={{ opacity: 0, transition: { duration: 0.12, delay: 0 } }}
            className="text-[2.2vw] leading-none font-extrabold text-[#8A2200] uppercase truncate tracking-wide drop-shadow-[0_1px_0_rgba(255,255,255,0.45)]"
            style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
          >
            {teamAName}
          </motion.span>
        </motion.div>

        {/* Center Score + ARENA CLASS Emblem Core */}
        <motion.div
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{
            scale: 1,
            opacity: 1,
            transition: { duration: 0.3, delay: entryDelay + 0.07, ease: "easeOut" },
          }}
          exit={{ scale: 0.85, opacity: 0, transition: { duration: 0.2, delay: 0 } }}
          className="bg-[#421506] px-[1.8vw] flex items-center gap-[1.3vw] border-y-2 border-[#FCDA62]/70 z-10"
        >
          <span
            className={`text-[2.8vw] font-bold tabular-nums drop-shadow ${
              winnerSide === "A" ? "text-[#FCDA62]" : "text-white"
            }`}
            style={{ fontFamily: "var(--font-score-rounded), sans-serif" }}
          >
            {scoreA}
          </span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/arena-class-logo.png"
            alt="Arena Class"
            width={76}
            height={76}
            className="w-[3.8vw] h-[3.8vw] min-w-[40px] min-h-[40px] drop-shadow"
          />
          <span
            className={`text-[2.8vw] font-bold tabular-nums drop-shadow ${
              winnerSide === "B" ? "text-[#FCDA62]" : "text-white"
            }`}
            style={{ fontFamily: "var(--font-score-rounded), sans-serif" }}
          >
            {scoreB}
          </span>
        </motion.div>

        {/* Right Wing (Team B — Burnt Orange #B83B00 unfolding left-to-right from center) */}
        <motion.div
          initial={{ scaleX: 0 }}
          animate={{
            scaleX: 1,
            transition: {
              duration: 0.42,
              delay: entryDelay + 0.23,
              ease: [0.22, 1, 0.36, 1],
            },
          }}
          exit={{ scaleX: 0, transition: { duration: 0.22, delay: 0, ease: "easeIn" } }}
          style={{ transformOrigin: "left center" }}
          className={`bg-gradient-to-l from-[#8F2B00] via-[#B83B00] to-[#C23C00] rounded-r-xl flex items-center justify-center px-[1.8vw] overflow-hidden border-y-2 border-r-2 ${
            winnerSide === "B" ? "border-[#FCDA62]" : "border-[#FCDA62]/70"
          }`}
        >
          <motion.span
            initial={{ clipPath: "inset(0 100% 0 0)" }}
            animate={{
              clipPath: "inset(0 0% 0 0)",
              transition: { duration: 0.45, delay: entryDelay + 0.55, ease: "easeOut" },
            }}
            exit={{ opacity: 0, transition: { duration: 0.12, delay: 0 } }}
            className="text-[2.2vw] leading-none font-extrabold text-white uppercase truncate tracking-wide drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
            style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
          >
            {teamBName}
          </motion.span>
        </motion.div>
      </div>
    </motion.div>
  );
}

interface ScoreboardProps {
  teamAName: string;
  teamBName: string;
  scoreA: number;
  scoreB: number;
  yellowA: number;
  redA: number;
  yellowB: number;
  redB: number;
  halfLabel: string;
  clockText: string;
  addedMinutes: number;
  penalty: PenaltyState | null;
  activeAlert: OverlayEvent | null;
}

const GOAL_LETTERS = ["G", "O", "A", "L"];
const MISS_LETTERS = ["G", "A", "G", "A", "L"];

/**
 * 1:1 Arena Class scoreboard with BRI Liga 1-inspired in-bar GOAL, Card & Penalty takeover:
 * - Morphs cleanly into Penalty Shootout mode when penalty.active is true (replacing top bar in-place)
 * - Color gradient sweeps across the entire top ribbon bar
 * - Center Arena Class emblem glides smoothly beside the scoring/carded/kicking team
 * - Animated liquid wave flows along the bottom of the bar
 * - Kinetic G-O-A-L / G-A-G-A-L letters stagger-bounce into the open side, then morph back to reveal the new score
 */
function ArenaClassScoreboard({
  teamAName,
  teamBName,
  scoreA,
  scoreB,
  yellowA,
  redA,
  yellowB,
  redB,
  halfLabel,
  clockText,
  addedMinutes,
  penalty,
  activeAlert,
}: ScoreboardProps) {
  const isPenaltyMode = Boolean(penalty?.active);
  const penScoreA = penalty ? penalty.kicksA.filter((k) => k === "goal").length : 0;
  const penScoreB = penalty ? penalty.kicksB.filter((k) => k === "goal").length : 0;
  const shownScoreA = isPenaltyMode ? penScoreA : scoreA;
  const shownScoreB = isPenaltyMode ? penScoreB : scoreB;
  const penSlots = isPenaltyMode
    ? Math.max(5, penalty?.kicksA.length ?? 0, penalty?.kicksB.length ?? 0)
    : 5;

  const isBarTakeover =
    activeAlert?.type === "goal" ||
    activeAlert?.type === "penalty_miss" ||
    activeAlert?.type === "yellow" ||
    activeAlert?.type === "red";
  const takeoverSide: BracketSlot = activeAlert?.team === "B" ? "B" : "A";

  // Emblem glides beside scoring team (like Persib logo sliding left in reference video)
  const badgeShiftX = isBarTakeover ? (takeoverSide === "A" ? -124 : 124) : 0;

  const dotColor = (index: number, yellows: number, reds: number) => {
    if (index < reds) return "#DC2626";
    if (index < reds + yellows) return "#FCDA62";
    return "#B56D29";
  };

  const penaltyDotColor = (kick: "goal" | "miss" | undefined) => {
    if (kick === "goal") return "#22C55E";
    if (kick === "miss") return "#EF4444";
    return "#B56D29";
  };

  return (
    <div className="w-full relative">
      <svg
        viewBox="0 0 760 258"
        className="w-full h-auto overflow-visible"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <filter id="boxShadow" x="-15%" y="-15%" width="130%" height="145%">
            <feDropShadow
              dx="2"
              dy="8"
              stdDeviation="7"
              floodColor="#000000"
              floodOpacity="0.28"
            />
          </filter>
          <filter id="badgeShadow" x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow
              dx="0"
              dy="4"
              stdDeviation="6"
              floodColor="#000000"
              floodOpacity="0.32"
            />
          </filter>
          <filter id="textShadow" x="-10%" y="-10%" width="120%" height="130%">
            <feDropShadow
              dx="0"
              dy="2"
              stdDeviation="2"
              floodColor="#000000"
              floodOpacity="0.25"
            />
          </filter>

          {/* Full top ribbon bar silhouette (for clipping the in-bar sweep, wave & GOAL letters) */}
          <clipPath id="topBarClip">
            <polygon points="0,81 760,81 735,110.5 760,140 0,140 25,110.5" />
          </clipPath>

          {/* Team A & Team B takeover gradients */}
          <linearGradient id="takeoverGradA" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FCDA62" />
            <stop offset="52%" stopColor="#EF7D4A" />
            <stop offset="100%" stopColor="#C23C00" />
          </linearGradient>
          <linearGradient id="takeoverGradB" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#C23C00" />
            <stop offset="48%" stopColor="#EF7D4A" />
            <stop offset="100%" stopColor="#B83B00" />
          </linearGradient>
          <linearGradient id="yellowCardGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#FCDA62" />
          </linearGradient>
          <linearGradient id="redCardGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#991B1B" />
            <stop offset="100%" stopColor="#DC2626" />
          </linearGradient>
        </defs>

        {/* Left & Right Dot Bars underneath ribbons (Cards in normal mode, Green/Red kicks in Penalty mode) */}
        <rect x="36" y="140" width="152" height="35" fill="#F2A761" />
        {Array.from({ length: penSlots }).map((_, i) => {
          const step = penSlots <= 5 ? 25 : Math.min(25, 126 / (penSlots - 1));
          const startX = 112 - ((penSlots - 1) * step) / 2;
          const r = penSlots <= 5 ? 9.5 : Math.max(6.5, 9.5 - (penSlots - 5) * 0.8);
          const kick = isPenaltyMode ? penalty?.kicksA[i] : undefined;
          return (
            <circle
              key={`a-${i}`}
              cx={startX + i * step}
              cy={157.5}
              r={r}
              fill={
                isPenaltyMode
                  ? penaltyDotColor(kick)
                  : dotColor(i, yellowA, redA)
              }
              stroke={isPenaltyMode && kick ? "#FFFFFF" : "none"}
              strokeWidth={isPenaltyMode && kick ? 2 : 0}
            />
          );
        })}

        <rect x="572" y="140" width="152" height="35" fill="#F2A761" />
        {Array.from({ length: penSlots }).map((_, i) => {
          const step = penSlots <= 5 ? 25 : Math.min(25, 126 / (penSlots - 1));
          const startX = 648 - ((penSlots - 1) * step) / 2;
          const r = penSlots <= 5 ? 9.5 : Math.max(6.5, 9.5 - (penSlots - 5) * 0.8);
          const kick = isPenaltyMode ? penalty?.kicksB[i] : undefined;
          return (
            <circle
              key={`b-${i}`}
              cx={startX + i * step}
              cy={157.5}
              r={r}
              fill={
                isPenaltyMode
                  ? penaltyDotColor(kick)
                  : dotColor(i, yellowB, redB)
              }
              stroke={isPenaltyMode && kick ? "#FFFFFF" : "none"}
              strokeWidth={isPenaltyMode && kick ? 2 : 0}
            />
          );
        })}

        {/* Center T-shaped Coral Score + Timer Block (always stays solid) */}
        <path
          d="M 185 81 L 575 81 L 575 140 L 514 140 L 514 223 Q 514 238 499 238 L 261 238 Q 246 238 246 223 L 246 140 L 185 140 Z"
          fill="#EF7D4A"
          filter="url(#boxShadow)"
        />

        {/* Base Left Ribbon (TIM A) */}
        <polygon
          points="0,81 214,81 189,110.5 214,140 0,140 25,110.5"
          fill="#FCDA62"
        />

        {/* Base Right Ribbon (TIM B) */}
        <polygon
          points="546,81 760,81 735,110.5 760,140 546,140 571,110.5"
          fill="#B83B00"
        />

        {/* IDLE TEXT LAYER (fades smoothly during takeover) */}
        <motion.g
          animate={{ opacity: isBarTakeover ? 0 : 1 }}
          transition={{ duration: 0.25 }}
        >
          <text
            x="108"
            y="128"
            textAnchor="middle"
            fill="#C23C00"
            fontSize="48"
            fontWeight="800"
            style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
            textLength={teamAName.length > 7 ? 155 : undefined}
            lengthAdjust="spacingAndGlyphs"
          >
            {teamAName}
          </text>

          <text
            x="652"
            y="128"
            textAnchor="middle"
            fill="#F1A55F"
            fontSize="48"
            fontWeight="800"
            style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
            textLength={teamBName.length > 7 ? 155 : undefined}
            lengthAdjust="spacingAndGlyphs"
          >
            {teamBName}
          </text>

          {/* Animated Score A pop when returning from GOAL / Penalty */}
          <motion.text
            key={`sa-${isPenaltyMode ? "p" : "m"}-${shownScoreA}`}
            x="244"
            y="131"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="60"
            fontWeight="700"
            filter="url(#textShadow)"
            initial={{ scale: 1.45, opacity: 0.5 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 320, damping: 18 }}
            style={{
              fontFamily: "var(--font-score-rounded), sans-serif",
              transformOrigin: "244px 111px",
            }}
          >
            {shownScoreA}
          </motion.text>

          {/* Animated Score B pop when returning from GOAL / Penalty */}
          <motion.text
            key={`sb-${isPenaltyMode ? "p" : "m"}-${shownScoreB}`}
            x="516"
            y="131"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="60"
            fontWeight="700"
            filter="url(#textShadow)"
            initial={{ scale: 1.45, opacity: 0.5 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 320, damping: 18 }}
            style={{
              fontFamily: "var(--font-score-rounded), sans-serif",
              transformOrigin: "516px 111px",
            }}
          >
            {shownScoreB}
          </motion.text>
        </motion.g>

        {/* IN-BAR TAKEOVER LAYER (BRI Liga 1-style Sweep + Liquid Wave + Kinetic GOAL / Card) */}
        <g clipPath="url(#topBarClip)">
          <AnimatePresence>
            {isBarTakeover && activeAlert && (
              <motion.g
                key={`takeover-${activeAlert.timestamp}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
              >
                {/* Sweeping Gradient Fill across entire top ribbon */}
                <motion.rect
                  x="0"
                  y="81"
                  width="760"
                  height="59"
                  fill={
                    activeAlert.type === "yellow"
                      ? "url(#yellowCardGrad)"
                      : activeAlert.type === "red" ||
                        activeAlert.type === "penalty_miss"
                      ? "url(#redCardGrad)"
                      : takeoverSide === "A"
                      ? "url(#takeoverGradA)"
                      : "url(#takeoverGradB)"
                  }
                  initial={{ x: takeoverSide === "A" ? -760 : 760 }}
                  animate={{ x: 0 }}
                  exit={{ x: takeoverSide === "A" ? 760 : -760 }}
                  transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
                />

                {/* Flowing Liquid Wave along the bottom edge (exactly like the green wave in video) */}
                <motion.path
                  d="M -380 132 Q -332 122 -285 132 T -190 132 T -95 132 T 0 132 T 95 132 T 190 132 T 285 132 T 380 132 T 475 132 T 570 132 T 665 132 T 760 132 T 855 132 T 950 132 T 1045 132 L 1045 145 L -380 145 Z"
                  fill={
                    activeAlert.type === "red" ||
                    activeAlert.type === "penalty_miss"
                      ? "#FCA5A5"
                      : activeAlert.type === "yellow"
                      ? "#FFFFFF"
                      : "#FCDA62"
                  }
                  initial={{ y: 20, x: 0 }}
                  animate={{ y: 0, x: [0, 190] }}
                  exit={{ y: 20 }}
                  transition={{
                    y: { duration: 0.35, ease: "easeOut" },
                    x: { duration: 1.6, repeat: Infinity, ease: "linear" },
                  }}
                />

                {/* Scoring / Carded Team Name anchored on its own side */}
                <motion.text
                  x={takeoverSide === "A" ? 108 : 652}
                  y="126"
                  textAnchor="middle"
                  fill={
                    activeAlert.type === "goal" && takeoverSide === "A"
                      ? "#C23C00"
                      : activeAlert.type === "yellow"
                      ? "#7C2D12"
                      : "#FFFFFF"
                  }
                  fontSize="46"
                  fontWeight="800"
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.3, delay: 0.12 }}
                  style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
                  textLength={
                    (takeoverSide === "A" ? teamAName : teamBName).length > 7
                      ? 145
                      : undefined
                  }
                  lengthAdjust="spacingAndGlyphs"
                >
                  {takeoverSide === "A" ? teamAName : teamBName}
                </motion.text>

                {/* Kinetic Staggered G-O-A-L Letters (like BRI Liga 1 video) */}
                {activeAlert.type === "goal" &&
                  GOAL_LETTERS.map((letter, idx) => {
                    const startX = takeoverSide === "A" ? 395 : 108;
                    const spacing = 82;
                    return (
                      <motion.text
                        key={letter}
                        x={startX + idx * spacing}
                        y="129"
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize="60"
                        fontWeight="700"
                        filter="url(#textShadow)"
                        initial={{ y: 70, opacity: 0, scaleY: 1.5 }}
                        animate={{ y: 0, opacity: 1, scaleY: 1 }}
                        exit={{ y: -60, opacity: 0 }}
                        transition={{
                          type: "spring",
                          stiffness: 340,
                          damping: 18,
                          delay: 0.18 + idx * 0.065,
                        }}
                        style={{
                          fontFamily: "var(--font-score-rounded), sans-serif",
                        }}
                      >
                        {letter}
                      </motion.text>
                    );
                  })}

                {/* Kinetic Staggered G-A-G-A-L Letters for Penalty Miss */}
                {activeAlert.type === "penalty_miss" &&
                  MISS_LETTERS.map((letter, idx) => {
                    const startX = takeoverSide === "A" ? 378 : 88;
                    const spacing = 68;
                    return (
                      <motion.text
                        key={`miss-${idx}`}
                        x={startX + idx * spacing}
                        y="129"
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize="54"
                        fontWeight="700"
                        filter="url(#textShadow)"
                        initial={{ y: 70, opacity: 0, scaleY: 1.4 }}
                        animate={{ y: 0, opacity: 1, scaleY: 1 }}
                        exit={{ y: -60, opacity: 0 }}
                        transition={{
                          type: "spring",
                          stiffness: 340,
                          damping: 18,
                          delay: 0.18 + idx * 0.055,
                        }}
                        style={{
                          fontFamily: "var(--font-score-rounded), sans-serif",
                        }}
                      >
                        {letter}
                      </motion.text>
                    );
                  })}

                {/* In-Bar Yellow / Red Card Label */}
                {(activeAlert.type === "yellow" || activeAlert.type === "red") && (
                  <motion.g
                    initial={{ y: 45, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: -45, opacity: 0 }}
                    transition={{
                      type: "spring",
                      stiffness: 320,
                      damping: 20,
                      delay: 0.18,
                    }}
                  >
                    <rect
                      x={takeoverSide === "A" ? 360 : 88}
                      y="91"
                      width="24"
                      height="34"
                      rx="4"
                      fill={activeAlert.type === "yellow" ? "#FEF08A" : "#FEE2E2"}
                      stroke="#FFFFFF"
                      strokeWidth="2.5"
                      transform={`rotate(-8 ${takeoverSide === "A" ? 372 : 100} 108)`}
                    />
                    <text
                      x={takeoverSide === "A" ? 535 : 265}
                      y="124"
                      textAnchor="middle"
                      fill={activeAlert.type === "yellow" ? "#7C2D12" : "#FFFFFF"}
                      fontSize="42"
                      fontWeight="800"
                      letterSpacing="1"
                      style={{
                        fontFamily: "var(--font-display-condensed), sans-serif",
                      }}
                    >
                      {activeAlert.type === "yellow" ? "KARTU KUNING" : "KARTU MERAH"}
                    </text>
                  </motion.g>
                )}
              </motion.g>
            )}
          </AnimatePresence>
        </g>

        {/* BABAK 1 / BABAK 2 / ADU PENALTI */}
        <text
          x="380"
          y="167"
          textAnchor="middle"
          fill="#F6C188"
          fontSize="31"
          fontWeight="800"
          letterSpacing="0.5"
          style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
        >
          {isPenaltyMode ? "ADU PENALTI" : halfLabel}
        </text>

        {/* Count-Up Clock 00:00 (or FT Score in Penalty Mode) */}
        <text
          x="380"
          y="223"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize={isPenaltyMode ? "52" : "64"}
          fontWeight="700"
          filter="url(#textShadow)"
          style={{ fontFamily: "var(--font-score-rounded), sans-serif" }}
        >
          {isPenaltyMode ? `FT ${scoreA} - ${scoreB}` : clockText}
        </text>

        {/* Added Time Badge (+1 / +2 ...) tucked on bottom edge of timer block */}
        <AnimatePresence>
          {!isPenaltyMode && addedMinutes > 0 && (
            <motion.g
              key={`added-${addedMinutes}`}
              initial={{ opacity: 0, scale: 0.6, y: -8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.6 }}
              transition={{ type: "spring", stiffness: 360, damping: 20 }}
              style={{ transformOrigin: "380px 244px" }}
            >
              <rect
                x="336"
                y="229"
                width="88"
                height="32"
                rx="16"
                fill="#FCDA62"
                stroke="#8A2200"
                strokeWidth="3"
                filter="url(#textShadow)"
              />
              <text
                x="380"
                y="252"
                textAnchor="middle"
                fill="#8A2200"
                fontSize="24"
                fontWeight="700"
                style={{ fontFamily: "var(--font-score-rounded), sans-serif" }}
              >
                +{addedMinutes}
              </text>
            </motion.g>
          )}
        </AnimatePresence>

        {/* Top Center ARENA CLASS Emblem — glides smoothly beside scoring team during GOAL/Card */}
        <motion.g
          animate={{
            x: badgeShiftX,
            scale: isBarTakeover ? 1.04 : 1,
          }}
          transition={{ type: "spring", stiffness: 220, damping: 22 }}
          style={{ transformOrigin: "380px 69px" }}
        >
          <image
            href="/arena-class-logo.png"
            x="316"
            y="5"
            width="128"
            height="128"
            filter="url(#badgeShadow)"
          />
        </motion.g>
      </svg>
    </div>
  );
}
