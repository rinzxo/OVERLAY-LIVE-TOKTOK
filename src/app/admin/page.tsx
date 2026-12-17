"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useTournamentRealtime } from "@/hooks/useTournamentRealtime";
import {
  computeMatchFinish,
  computeMatchUndo,
  formatClock,
  getDisplaySeconds,
  getSemifinalLosers,
  isThirdPlaceMatch,
} from "@/lib/bracket";
import { getSupabase } from "@/lib/supabase";
import type {
  BracketSlot,
  Match,
  OverlayEvent,
  PenaltyKick,
  PenaltyState,
  SponsorItem,
  Team,
} from "@/types/tournament";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FCDA62]";
const DEFAULT_TIME_TEMPLATES = [10, 15, 20, 25];

export default function AdminControllerPage() {
  const { teams, matches, overlayState, loading, error, refresh } =
    useTournamentRealtime();
  const prefersReducedMotion = useReducedMotion();
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [warningMessage, setWarningMessage] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [tieWinnerPick, setTieWinnerPick] = useState<string>("");
  const [sponsorName, setSponsorName] = useState<string>("");
  const [uploadingSponsor, setUploadingSponsor] = useState(false);
  const [customMinutesInput, setCustomMinutesInput] = useState<string>("");
  const [runningTextDraft, setRunningTextDraft] = useState<string>("");
  const [runningTextDirty, setRunningTextDirty] = useState(false);

  // Surface Supabase connection/load errors through the same warning popup
  useEffect(() => {
    if (error) setWarningMessage(error);
  }, [error]);

  // Allow closing dialogs with Escape (R-32)
  useEffect(() => {
    if (!warningMessage && !confirmClearOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setWarningMessage(null);
        setConfirmClearOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [warningMessage, confirmClearOpen]);

  const teamMap = useMemo(
    () => new Map<string, Team>(teams.map((t) => [t.id, t])),
    [teams]
  );

  const activeMatch: Match | null = useMemo(() => {
    if (!matches.length) return null;
    return (
      matches.find((m) => m.id === overlayState?.active_match_id) ??
      matches.find((m) => m.status !== "finished") ??
      matches[0]
    );
  }, [matches, overlayState?.active_match_id]);

  // Tick local clock every 500ms while timer is running
  useEffect(() => {
    if (!activeMatch?.timer_running) return;
    const id = setInterval(() => setTick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [activeMatch?.timer_running]);

  const teamA = activeMatch?.team_a_id
    ? teamMap.get(activeMatch.team_a_id) ?? null
    : null;
  const teamB = activeMatch?.team_b_id
    ? teamMap.get(activeMatch.team_b_id) ?? null
    : null;

  const currentAddedMinutes = useMemo(() => {
    const ev = overlayState?.last_event;
    if (!activeMatch || !ev || ev.matchId !== activeMatch.id) return 0;
    return Math.max(0, ev.addedMinutes ?? 0);
  }, [activeMatch, overlayState?.last_event]);

  const maxMinutes = useMemo(() => {
    const val = overlayState?.last_event?.maxMinutes;
    return typeof val === "number" && val >= 0 ? val : 20;
  }, [overlayState?.last_event?.maxMinutes]);

  const maxSeconds =
    maxMinutes > 0 ? (maxMinutes + currentAddedMinutes) * 60 : undefined;

  const displaySeconds = useMemo(() => {
    void tick;
    return activeMatch ? getDisplaySeconds(activeMatch, Date.now(), maxSeconds) : 0;
  }, [activeMatch, tick, maxSeconds]);

  const isTimeUp = Boolean(maxSeconds && displaySeconds >= maxSeconds);

  // Auto-pause in Supabase as soon as count-up reaches the cap
  useEffect(() => {
    if (!activeMatch?.timer_running || !maxSeconds) return;
    if (displaySeconds < maxSeconds) return;
    const supabase = getSupabase();
    supabase
      .from("matches")
      .update({
        timer_seconds: maxSeconds,
        timer_running: false,
        timer_updated_at: new Date().toISOString(),
      })
      .eq("id", activeMatch.id)
      .then(() => {});
  }, [activeMatch, displaySeconds, maxSeconds]);

  const currentPenalty: PenaltyState | null = useMemo(() => {
    const p = overlayState?.last_event?.penalty;
    if (!activeMatch || !p || p.matchId !== activeMatch.id) return null;
    return p;
  }, [activeMatch, overlayState?.last_event?.penalty]);

  const penScoreA = currentPenalty
    ? currentPenalty.kicksA.filter((k) => k === "goal").length
    : 0;
  const penScoreB = currentPenalty
    ? currentPenalty.kicksB.filter((k) => k === "goal").length
    : 0;

  const currentSponsors: SponsorItem[] = useMemo(() => {
    const list = overlayState?.last_event?.sponsors;
    return Array.isArray(list) ? list : [];
  }, [overlayState?.last_event?.sponsors]);

  const showSponsor: boolean = useMemo(() => {
    const val = overlayState?.last_event?.showSponsor;
    return typeof val === "boolean" ? val : true;
  }, [overlayState?.last_event?.showSponsor]);

  const currentRunningText: string = useMemo(() => {
    const val = overlayState?.last_event?.runningText;
    return typeof val === "string" ? val : "";
  }, [overlayState?.last_event?.runningText]);

  const showRunningText: boolean = useMemo(() => {
    const val = overlayState?.last_event?.showRunningText;
    return typeof val === "boolean" ? val : true;
  }, [overlayState?.last_event?.showRunningText]);

  // Keep draft input synced with DB unless operator is actively typing
  useEffect(() => {
    if (!runningTextDirty) {
      setRunningTextDraft(currentRunningText);
    }
  }, [currentRunningText, runningTextDirty]);

  const timeTemplates: number[] = useMemo(() => {
    const raw = overlayState?.last_event?.timeTemplates;
    if (!Array.isArray(raw)) return DEFAULT_TIME_TEMPLATES;
    const clean = raw
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && n > 0 && n <= 999);
    return clean.length > 0 ? clean : DEFAULT_TIME_TEMPLATES;
  }, [overlayState?.last_event?.timeTemplates]);

  async function emitOverlayEvent(event: OverlayEvent, activeMatchId?: string) {
    const supabase = getSupabase();
    const isMatchTransition =
      event.type === "match_switch" || event.type === "match_finish";
    const preservedAdded =
      event.addedMinutes !== undefined
        ? event.addedMinutes
        : isMatchTransition
        ? 0
        : currentAddedMinutes;
    const preservedMax =
      event.maxMinutes !== undefined ? event.maxMinutes : maxMinutes;
    const preservedTemplates =
      event.timeTemplates !== undefined ? event.timeTemplates : timeTemplates;
    const preservedPenalty =
      event.penalty !== undefined
        ? event.penalty
        : isMatchTransition
        ? null
        : currentPenalty;
    const preservedSponsors =
      event.sponsors !== undefined ? event.sponsors : currentSponsors;
    const preservedShowSponsor =
      event.showSponsor !== undefined ? event.showSponsor : showSponsor;
    const preservedRunningText =
      event.runningText !== undefined ? event.runningText : currentRunningText;
    const preservedShowRunningText =
      event.showRunningText !== undefined
        ? event.showRunningText
        : showRunningText;
    const payload: Record<string, unknown> = {
      id: 1,
      last_event: {
        ...event,
        addedMinutes: preservedAdded,
        maxMinutes: preservedMax,
        timeTemplates: preservedTemplates,
        penalty: preservedPenalty,
        sponsors: preservedSponsors,
        showSponsor: preservedShowSponsor,
        runningText: preservedRunningText,
        showRunningText: preservedShowRunningText,
      },
      updated_at: new Date().toISOString(),
    };
    if (activeMatchId !== undefined) payload.active_match_id = activeMatchId;
    const { error: err } = await supabase
      .from("live_overlay_state")
      .upsert(payload);
    if (err) throw err;
  }

  async function handleSaveRunningText(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await emitOverlayEvent({
        type: "ticker_update",
        matchId: activeMatch?.id,
        runningText: runningTextDraft.trim(),
        showRunningText: true,
        timestamp: Date.now(),
      });
      setRunningTextDirty(false);
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal menyimpan running text."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleRunningText() {
    setBusy(true);
    try {
      await emitOverlayEvent({
        type: "ticker_update",
        matchId: activeMatch?.id,
        showRunningText: !showRunningText,
        timestamp: Date.now(),
      });
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal mengubah status running text."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleSponsor() {
    setBusy(true);
    try {
      await emitOverlayEvent({
        type: "sponsor_update",
        matchId: activeMatch?.id,
        showSponsor: !showSponsor,
        timestamp: Date.now(),
      });
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal mengubah status sponsor."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadSponsorFile(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const uploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
    if (!cloudName || !uploadPreset) {
      setWarningMessage(
        "Kredensial Cloudinary belum terbaca. Restart dev server agar .env.local aktif."
      );
      return;
    }

    setUploadingSponsor(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("upload_preset", uploadPreset);
      form.append("folder", "arena-class-sponsors");

      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`,
        { method: "POST", body: form }
      );
      const data = await res.json();
      if (!res.ok || !data?.secure_url) {
        throw new Error(
          data?.error?.message || `Upload Cloudinary gagal (${res.status}).`
        );
      }

      const cleanName =
        sponsorName.trim() ||
        file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() ||
        `Sponsor ${currentSponsors.length + 1}`;

      const nextSponsor: SponsorItem = {
        id: `sp-${Date.now()}`,
        name: cleanName,
        logoUrl: String(data.secure_url),
        isTitle: currentSponsors.length === 0,
      };

      await emitOverlayEvent({
        type: "sponsor_update",
        matchId: activeMatch?.id,
        sponsors: [...currentSponsors, nextSponsor],
        showSponsor: true,
        timestamp: Date.now(),
      });
      setSponsorName("");
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal upload logo sponsor."
      );
    } finally {
      setUploadingSponsor(false);
    }
  }

  async function handleSetTitleSponsor(sponsorId: string) {
    setBusy(true);
    try {
      const updated = currentSponsors.map((s) => ({
        ...s,
        isTitle: s.id === sponsorId ? !s.isTitle : false,
      }));
      await emitOverlayEvent({
        type: "sponsor_update",
        matchId: activeMatch?.id,
        sponsors: updated,
        timestamp: Date.now(),
      });
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal mengatur sponsor utama."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleClearAllTournamentData() {
    setBusy(true);
    try {
      const res = await fetch("/api/import-bracket", { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menghapus data bagan.");
      setConfirmClearOpen(false);
      setTieWinnerPick("");
      await refresh();
    } catch (err) {
      setConfirmClearOpen(false);
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal menghapus data bagan."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteSponsor(sponsorId: string) {
    setBusy(true);
    try {
      const updated = currentSponsors.filter((s) => s.id !== sponsorId);
      await emitOverlayEvent({
        type: "sponsor_update",
        matchId: activeMatch?.id,
        sponsors: updated,
        timestamp: Date.now(),
      });
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal menghapus sponsor."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSelectMatch(matchId: string) {
    setBusy(true);
    try {
      const supabase = getSupabase();
      // Reset clock to 00:00 whenever starting a brand-new (pending) match
      await supabase
        .from("matches")
        .update({
          status: "live",
          timer_seconds: 0,
          timer_running: false,
          timer_updated_at: new Date().toISOString(),
        })
        .eq("id", matchId)
        .eq("status", "pending");
      await emitOverlayEvent(
        {
          type: "match_switch",
          matchId,
          addedMinutes: 0,
          penalty: null,
          timestamp: Date.now(),
        },
        matchId
      );
      setTieWinnerPick("");
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal mengganti match."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSwapSides() {
    if (!activeMatch) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { error: err } = await supabase
        .from("matches")
        .update({
          team_a_id: activeMatch.team_b_id,
          team_b_id: activeMatch.team_a_id,
          score_a: activeMatch.score_b,
          score_b: activeMatch.score_a,
          yellow_a: activeMatch.yellow_b,
          yellow_b: activeMatch.yellow_a,
          red_a: activeMatch.red_b,
          red_b: activeMatch.red_a,
        })
        .eq("id", activeMatch.id);
      if (err) throw err;

      if (currentPenalty) {
        await emitOverlayEvent({
          type: "penalty_update",
          matchId: activeMatch.id,
          penalty: {
            ...currentPenalty,
            kicksA: currentPenalty.kicksB,
            kicksB: currentPenalty.kicksA,
          },
          timestamp: Date.now(),
        });
      }
      await refresh();
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal menukar posisi tim."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleScore(side: BracketSlot, delta: 1 | -1) {
    if (!activeMatch) return;
    const col = side === "A" ? "score_a" : "score_b";
    const current = side === "A" ? activeMatch.score_a : activeMatch.score_b;
    const nextVal = Math.max(0, current + delta);
    if (nextVal === current) return;

    setBusy(true);
    try {
      const supabase = getSupabase();
      const { error: err } = await supabase
        .from("matches")
        .update({ [col]: nextVal })
        .eq("id", activeMatch.id);
      if (err) throw err;

      if (delta === 1) {
        const scorer = side === "A" ? teamA : teamB;
        await emitOverlayEvent({
          type: "goal",
          team: side,
          teamName: scorer?.name ?? (side === "A" ? "Tim A" : "Tim B"),
          teamColor: scorer?.color ?? "#FCDA62",
          matchId: activeMatch.id,
          timestamp: Date.now(),
        });
      }
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal update skor."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCard(
    side: BracketSlot,
    card: "yellow" | "red",
    delta: 1 | -1
  ) {
    if (!activeMatch) return;
    const col = `${card}_${side.toLowerCase()}` as
      | "yellow_a"
      | "yellow_b"
      | "red_a"
      | "red_b";
    const nextVal = Math.max(0, activeMatch[col] + delta);
    if (nextVal === activeMatch[col]) return;

    setBusy(true);
    try {
      const supabase = getSupabase();
      const { error: err } = await supabase
        .from("matches")
        .update({ [col]: nextVal })
        .eq("id", activeMatch.id);
      if (err) throw err;

      if (delta === 1) {
        const team = side === "A" ? teamA : teamB;
        await emitOverlayEvent({
          type: card,
          team: side,
          teamName: team?.name ?? (side === "A" ? "Tim A" : "Tim B"),
          teamColor: team?.color ?? "#FCDA62",
          matchId: activeMatch.id,
          timestamp: Date.now(),
        });
      }
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal update kartu."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleTimer() {
    if (!activeMatch) return;
    if (!activeMatch.timer_running && isTimeUp) {
      setWarningMessage(
        "Waktu sudah mencapai batas. Tekan +1 untuk tambah batas waktu atau 00:00 untuk reset."
      );
      return;
    }
    setBusy(true);
    try {
      const supabase = getSupabase();
      const currentSecs = getDisplaySeconds(activeMatch, Date.now(), maxSeconds);
      const { error: err } = await supabase
        .from("matches")
        .update({
          timer_seconds: currentSecs,
          timer_running: !activeMatch.timer_running,
          timer_updated_at: new Date().toISOString(),
        })
        .eq("id", activeMatch.id);
      if (err) throw err;
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal kontrol timer."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSetMaxMinutes(mins: number) {
    if (!activeMatch) return;
    setBusy(true);
    try {
      await emitOverlayEvent({
        type: "time_add",
        matchId: activeMatch.id,
        maxMinutes: mins,
        timestamp: Date.now(),
      });
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal atur batas waktu."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleResetTimer() {
    if (!activeMatch) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { error: err } = await supabase
        .from("matches")
        .update({
          timer_seconds: 0,
          timer_running: false,
          timer_updated_at: new Date().toISOString(),
        })
        .eq("id", activeMatch.id);
      if (err) throw err;

      await emitOverlayEvent({
        type: "time_add",
        matchId: activeMatch.id,
        addedMinutes: 0,
        deltaMinutes: 0,
        timestamp: Date.now(),
      });
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal reset timer."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAdjustMinutes(deltaMinutes: number) {
    if (!activeMatch) return;
    setBusy(true);
    try {
      const nextAdded = Math.max(0, currentAddedMinutes + deltaMinutes);
      await emitOverlayEvent({
        type: "time_add",
        matchId: activeMatch.id,
        addedMinutes: nextAdded,
        deltaMinutes,
        timestamp: Date.now(),
      });
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal ubah tambahan waktu."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleHalf(half: 1 | 2 | 3) {
    if (!activeMatch) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const currentSecs = getDisplaySeconds(activeMatch, Date.now(), maxSeconds);
      const currentWholeMins = Math.floor(currentSecs / 60);

      // Pause cleanly at current clock when switching halves so operator can resume smoothly
      const { error: err } = await supabase
        .from("matches")
        .update({
          half,
          timer_seconds: currentSecs,
          timer_running: false,
          timer_updated_at: new Date().toISOString(),
        })
        .eq("id", activeMatch.id);
      if (err) throw err;

      // Advance the cap to the next half's limit so PLAY immediately continues forward
      let nextMax = maxMinutes;
      if (maxMinutes > 0) {
        if (half === 2 && activeMatch.half === 1) {
          nextMax = Math.max(maxMinutes * 2, currentWholeMins + maxMinutes);
        } else if (half === 3) {
          nextMax = Math.max(maxMinutes + 5, currentWholeMins + 5);
        } else if (currentSecs >= maxMinutes * 60) {
          nextMax = currentWholeMins + 10;
        }
      }

      await emitOverlayEvent({
        type: "time_add",
        matchId: activeMatch.id,
        maxMinutes: nextMax,
        addedMinutes: 0,
        timestamp: Date.now(),
      });
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal ganti babak."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTimeTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeMatch) return;
    const mins = Number(customMinutesInput.trim());
    if (!Number.isInteger(mins) || mins < 1 || mins > 999) {
      setWarningMessage("Ketik angka menit antara 1 sampai 999.");
      return;
    }

    const nextList = timeTemplates.includes(mins)
      ? timeTemplates
      : [...timeTemplates, mins].sort((a, b) => a - b);

    setBusy(true);
    try {
      await emitOverlayEvent({
        type: "time_add",
        matchId: activeMatch.id,
        maxMinutes: mins,
        timeTemplates: nextList,
        timestamp: Date.now(),
      });
      setCustomMinutesInput("");
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal menyimpan template menit."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveTimeTemplate(mins: number) {
    if (!activeMatch) return;
    const nextList = timeTemplates.filter((m) => m !== mins);
    const safeList = nextList.length > 0 ? nextList : DEFAULT_TIME_TEMPLATES;
    setBusy(true);
    try {
      await emitOverlayEvent({
        type: "time_add",
        matchId: activeMatch.id,
        timeTemplates: safeList,
        timestamp: Date.now(),
      });
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal menghapus template menit."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleBracket() {
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { error: err } = await supabase.from("live_overlay_state").upsert({
        id: 1,
        show_bracket: !overlayState?.show_bracket,
        updated_at: new Date().toISOString(),
      });
      if (err) throw err;
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal toggle bracket."
      );
    } finally {
      setBusy(false);
    }
  }

  async function updatePenalty(next: PenaltyState | null) {
    if (!activeMatch) return;
    setBusy(true);
    try {
      await emitOverlayEvent({
        type: "penalty_update",
        matchId: activeMatch.id,
        penalty: next,
        timestamp: Date.now(),
      });
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal update penalti."
      );
    } finally {
      setBusy(false);
    }
  }

  function handleTogglePenalty() {
    if (!activeMatch) return;
    if (currentPenalty?.active) {
      updatePenalty({ ...currentPenalty, active: false });
    } else {
      updatePenalty({
        active: true,
        matchId: activeMatch.id,
        kicksA: currentPenalty?.kicksA ?? [],
        kicksB: currentPenalty?.kicksB ?? [],
      });
    }
  }

  async function handlePenaltyKick(side: BracketSlot, result: PenaltyKick) {
    if (!activeMatch) return;
    const base: PenaltyState = currentPenalty ?? {
      active: true,
      matchId: activeMatch.id,
      kicksA: [],
      kicksB: [],
    };
    const nextPenalty: PenaltyState = {
      ...base,
      active: true,
      kicksA: side === "A" ? [...base.kicksA, result] : base.kicksA,
      kicksB: side === "B" ? [...base.kicksB, result] : base.kicksB,
    };
    const kickerTeam = side === "A" ? teamA : teamB;

    setBusy(true);
    try {
      await emitOverlayEvent({
        type: result === "goal" ? "goal" : "penalty_miss",
        team: side,
        teamName: kickerTeam?.name ?? (side === "A" ? "Tim A" : "Tim B"),
        teamColor: kickerTeam?.color ?? "#FCDA62",
        matchId: activeMatch.id,
        penalty: nextPenalty,
        timestamp: Date.now(),
      });
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal update penalti."
      );
    } finally {
      setBusy(false);
    }
  }

  function handlePenaltyUndo(side: BracketSlot) {
    if (!activeMatch || !currentPenalty) return;
    updatePenalty({
      ...currentPenalty,
      kicksA:
        side === "A" ? currentPenalty.kicksA.slice(0, -1) : currentPenalty.kicksA,
      kicksB:
        side === "B" ? currentPenalty.kicksB.slice(0, -1) : currentPenalty.kicksB,
    });
  }

  async function handleFinishDraw() {
    if (!activeMatch) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { error: updErr } = await supabase
        .from("matches")
        .update({
          status: "finished",
          winner_id: null,
          timer_running: false,
          timer_updated_at: new Date().toISOString(),
        })
        .eq("id", activeMatch.id);
      if (updErr) throw updErr;

      await emitOverlayEvent(
        {
          type: "match_finish",
          matchId: activeMatch.id,
          addedMinutes: 0,
          penalty: null,
          finishedMatch: {
            label: activeMatch.label || `MATCH ${activeMatch.match_number}`,
            teamAName: teamA?.name ?? "TIM A",
            teamBName: teamB?.name ?? "TIM B",
            scoreA: activeMatch.score_a,
            scoreB: activeMatch.score_b,
            winnerSide: "DRAW",
          },
          timestamp: Date.now(),
        },
        activeMatch.id
      );

      setTieWinnerPick("");
      await refresh();
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal mengakhiri seri."
      );
    } finally {
      setBusy(false);
    }
  }

  const thirdPlaceMatch = useMemo(
    () => matches.find((m) => isThirdPlaceMatch(m)) ?? null,
    [matches]
  );

  const semifinalInfo = useMemo(() => getSemifinalLosers(matches), [matches]);

  async function handleToggleThirdPlaceMatch() {
    setBusy(true);
    try {
      const supabase = getSupabase();
      if (thirdPlaceMatch) {
        if (thirdPlaceMatch.status === "finished") {
          setWarningMessage(
            "Match Perebutan Juara 3 sudah selesai. Undo Finish terlebih dahulu jika ingin menghapusnya."
          );
          return;
        }
        if (overlayState?.active_match_id === thirdPlaceMatch.id && semifinalInfo.finalMatch) {
          await supabase
            .from("live_overlay_state")
            .update({ active_match_id: semifinalInfo.finalMatch.id })
            .eq("id", 1);
        }
        const { error: delErr } = await supabase
          .from("matches")
          .delete()
          .eq("id", thirdPlaceMatch.id);
        if (delErr) throw delErr;
      } else {
        if (!semifinalInfo.finalMatch || !semifinalInfo.hasSemifinals) {
          setWarningMessage(
            "Bagan belum memiliki Semifinal & Final untuk membuat Perebutan Juara 3."
          );
          return;
        }
        const maxNum = matches.reduce((mx, m) => Math.max(mx, m.match_number), 0);
        const { error: insErr } = await supabase.from("matches").insert({
          round: semifinalInfo.finalMatch.round,
          match_number: maxNum + 1,
          label: "Perebutan Juara 3",
          team_a_id: semifinalInfo.loserA,
          team_b_id: semifinalInfo.loserB,
          status: "pending",
          timer_seconds: 0,
          timer_running: false,
          next_match_id: null,
          next_match_slot: null,
        });
        if (insErr) throw insErr;
      }
      await refresh();
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal mengatur Perebutan Juara 3."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleUndoFinishMatch() {
    if (!activeMatch) return;
    setBusy(true);
    try {
      const { clearNextSlot, clearThirdPlaceSlot } = computeMatchUndo(
        matches,
        activeMatch.id
      );
      const supabase = getSupabase();

      if (clearNextSlot) {
        const slotCol = clearNextSlot.slot === "A" ? "team_a_id" : "team_b_id";
        const { error: clearErr } = await supabase
          .from("matches")
          .update({ [slotCol]: null })
          .eq("id", clearNextSlot.nextMatchId);
        if (clearErr) throw clearErr;
      }

      if (clearThirdPlaceSlot) {
        const slotCol =
          clearThirdPlaceSlot.slot === "A" ? "team_a_id" : "team_b_id";
        const { error: clearThirdErr } = await supabase
          .from("matches")
          .update({ [slotCol]: null })
          .eq("id", clearThirdPlaceSlot.matchId);
        if (clearThirdErr) throw clearThirdErr;
      }

      const { error: reopenErr } = await supabase
        .from("matches")
        .update({
          status: "live",
          winner_id: null,
        })
        .eq("id", activeMatch.id);
      if (reopenErr) throw reopenErr;

      // Restore top scoreboard immediately on /overlay without replaying stinger
      await emitOverlayEvent(
        {
          type: "time_add",
          matchId: activeMatch.id,
          timestamp: Date.now(),
        },
        activeMatch.id
      );

      setTieWinnerPick("");
      await refresh();
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal membatalkan finish match."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleFinishMatch() {
    if (!activeMatch) return;
    if (!activeMatch.team_a_id || !activeMatch.team_b_id) {
      setWarningMessage(
        "Kedua tim harus terisi sebelum menyelesaikan pertandingan."
      );
      return;
    }

    let winnerId: string | null = null;
    const usedPenalty = Boolean(
      currentPenalty?.active &&
        (currentPenalty.kicksA.length > 0 || currentPenalty.kicksB.length > 0)
    );

    if (activeMatch.score_a > activeMatch.score_b) {
      winnerId = activeMatch.team_a_id;
    } else if (activeMatch.score_b > activeMatch.score_a) {
      winnerId = activeMatch.team_b_id;
    } else if (tieWinnerPick) {
      winnerId = tieWinnerPick;
    } else if (usedPenalty && penScoreA !== penScoreB) {
      winnerId =
        penScoreA > penScoreB ? activeMatch.team_a_id : activeMatch.team_b_id;
    } else {
      setWarningMessage(
        "Skor masih seri. Mulai Adu Penalti, pilih pemenang langsung, atau tekan Biarkan Seri."
      );
      return;
    }

    setBusy(true);
    try {
      const supabase = getSupabase();
      const winnerSide: BracketSlot =
        winnerId === activeMatch.team_a_id ? "A" : "B";
      const finishedSummary = {
        label: activeMatch.label || `MATCH ${activeMatch.match_number}`,
        teamAName: teamA?.name ?? "TIM A",
        teamBName: teamB?.name ?? "TIM B",
        scoreA: activeMatch.score_a,
        scoreB: activeMatch.score_b,
        winnerSide,
        ...(usedPenalty ? { penScoreA, penScoreB } : {}),
      };

      const { thirdPlacePlacement } = computeMatchFinish(
        matches,
        activeMatch.id,
        winnerId
      );

      const { error: finErr } = await supabase
        .from("matches")
        .update({
          status: "finished",
          winner_id: winnerId,
          timer_running: false,
          timer_updated_at: new Date().toISOString(),
        })
        .eq("id", activeMatch.id);
      if (finErr) throw finErr;

      if (activeMatch.next_match_id && activeMatch.next_match_slot) {
        const slotCol =
          activeMatch.next_match_slot === "A" ? "team_a_id" : "team_b_id";
        const { error: advErr } = await supabase
          .from("matches")
          .update({ [slotCol]: winnerId })
          .eq("id", activeMatch.next_match_id);
        if (advErr) throw advErr;
      }

      // Automatically route Semifinal loser into Perebutan Juara 3 if active
      if (thirdPlacePlacement) {
        const thirdSlotCol =
          thirdPlacePlacement.slot === "A" ? "team_a_id" : "team_b_id";
        const { error: thirdErr } = await supabase
          .from("matches")
          .update({ [thirdSlotCol]: thirdPlacePlacement.loserId })
          .eq("id", thirdPlacePlacement.matchId);
        if (thirdErr) throw thirdErr;
      }

      await emitOverlayEvent(
        {
          type: "match_finish",
          matchId: activeMatch.id,
          addedMinutes: 0,
          penalty: null,
          finishedMatch: finishedSummary,
          timestamp: Date.now(),
        },
        activeMatch.id
      );

      setTieWinnerPick("");
      await refresh();
    } catch (err) {
      setWarningMessage(
        err instanceof Error ? err.message : "Gagal menyelesaikan match."
      );
    } finally {
      setBusy(false);
    }
  }

  const nextMatch = useMemo(() => {
    if (!activeMatch) return null;
    return (
      matches
        .filter((m) => m.status !== "finished" && m.id !== activeMatch.id)
        .sort((a, b) => a.round - b.round || a.match_number - b.match_number)[0] ??
      null
    );
  }, [matches, activeMatch]);

  return (
    <div className="min-h-screen bg-[#140905] text-[#FFF8F0] pb-12">
      {/* Arena Class Courtside Header */}
      <header className="sticky top-0 z-20 bg-[#210E08]/95 border-b-2 border-[#EF7D4A]">
        <div className="max-w-md mx-auto px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/arena-class-logo.png"
              alt="Arena Class"
              width={34}
              height={34}
              className="w-[34px] h-[34px] shrink-0"
            />
            <div className="min-w-0">
              <h1
                className="text-xl leading-none font-extrabold tracking-wide text-[#FCDA62] uppercase truncate"
                style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
              >
                ARENA CLASS DECK
              </h1>
              <p className="text-[11px] font-semibold text-[#F6C188] leading-tight">
                Kontrol Live Operator
              </p>
            </div>
          </div>

          <nav aria-label="Navigasi Operator" className="flex items-center gap-1.5">
            <Link
              href="/admin/import"
              className={`min-h-[44px] px-3 rounded-lg bg-[#2E130A] border border-[#EF7D4A]/50 hover:border-[#FCDA62] text-xs font-bold text-[#FFF8F0] inline-flex items-center cursor-pointer transition ${FOCUS_RING}`}
            >
              Scan Bagan
            </Link>
            <Link
              href="/overlay"
              target="_blank"
              className={`min-h-[44px] px-3 rounded-lg bg-[#EF7D4A] hover:bg-[#F58E60] text-xs font-extrabold text-[#140905] inline-flex items-center cursor-pointer transition ${FOCUS_RING}`}
            >
              Overlay
            </Link>
          </nav>
        </div>
      </header>

      <main className="max-w-md mx-auto px-4 pt-4 space-y-4">
        {loading ? (
          <div className="p-10 rounded-xl bg-[#210E08] border border-[#EF7D4A]/35 text-center text-sm font-semibold text-[#F6C188]">
            Memuat data turnamen Arena Class...
          </div>
        ) : !activeMatch ? (
          <section className="p-6 rounded-xl bg-[#210E08] border border-[#EF7D4A]/45 text-center space-y-3">
            <p className="text-sm font-semibold text-[#FFF8F0]">
              Belum ada pertandingan di Supabase.
            </p>
            <Link
              href="/admin/import"
              className={`min-h-[44px] inline-flex items-center justify-center px-5 rounded-lg bg-[#FCDA62] text-[#140905] font-extrabold text-sm cursor-pointer ${FOCUS_RING}`}
            >
              Import Bagan Turnamen
            </Link>
          </section>
        ) : (
          <>
            {/* 1. Active Match Selector Strip */}
            <section className="rounded-xl bg-[#210E08] border border-[#EF7D4A]/40 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="match-select"
                  className="font-bold uppercase tracking-wider text-[#F6C188]"
                  style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
                >
                  Match Aktif di Overlay
                </label>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-extrabold uppercase tracking-wider ${
                    activeMatch.status === "live"
                      ? "bg-[#FCDA62] text-[#140905]"
                      : activeMatch.status === "finished"
                      ? "bg-[#3B190E] text-[#F6C188]"
                      : "bg-[#2E130A] text-[#FFF8F0]"
                  }`}
                  style={{ fontFamily: "var(--font-display-condensed), sans-serif" }}
                >
                  {activeMatch.status}
                </span>
              </div>
              <select
                id="match-select"
                disabled={busy}
                value={activeMatch.id}
                onChange={(e) => handleSelectMatch(e.target.value)}
                className={`w-full min-h-[44px] bg-[#140905] border border-[#EF7D4A]/50 rounded-lg px-3 text-sm font-bold text-[#FFF8F0] cursor-pointer disabled:cursor-not-allowed ${FOCUS_RING}`}
              >
                {matches.map((m) => {
                  const a = m.team_a_id
                    ? teamMap.get(m.team_a_id)?.short_name ?? "TBD"
                    : "TBD";
                  const b = m.team_b_id
                    ? teamMap.get(m.team_b_id)?.short_name ?? "TBD"
                    : "TBD";
                  return (
                    <option key={m.id} value={m.id}>
                      R{m.round} | {m.label || `M${m.match_number}`}: {a} vs {b} (
                      {m.status})
                    </option>
                  );
                })}
              </select>

              {semifinalInfo.hasSemifinals && (
                <div className="pt-1 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#F6C188]">
                    {thirdPlaceMatch
                      ? "Mode Juara 3 Aktif (kalah SF otomatis masuk)"
                      : "Perebutan Juara 3 (dari kalah Semifinal)"}
                  </span>
                  <button
                    type="button"
                    disabled={busy || thirdPlaceMatch?.status === "finished"}
                    onClick={handleToggleThirdPlaceMatch}
                    className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-extrabold uppercase tracking-wide border cursor-pointer shrink-0 disabled:opacity-45 disabled:cursor-not-allowed transition ${FOCUS_RING} ${
                      thirdPlaceMatch
                        ? "bg-[#2E0D06] border-[#EF4444]/60 text-[#FCA5A5] hover:bg-[#4A1406]"
                        : "bg-[#2E130A] border-[#FCDA62]/60 text-[#FCDA62] hover:bg-[#3B190E]"
                    }`}
                  >
                    {thirdPlaceMatch
                      ? thirdPlaceMatch.status === "finished"
                        ? "Juara 3 Selesai"
                        : "Hapus Juara 3"
                      : "+ Aktifkan Juara 3"}
                  </button>
                </div>
              )}
            </section>

            {/* 2. FOCAL POINT: Score & Cards Control Deck (Matches Overlay Left Gold / Right Burnt-Orange) */}
            <section aria-label="Kontrol Skor dan Kartu" className="space-y-2">
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSwapSides}
                  className={`min-h-[44px] px-3.5 rounded-lg bg-[#210E08] hover:bg-[#2E130A] border border-[#FCDA62]/55 text-[#FCDA62] text-xs font-extrabold uppercase tracking-wide cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition ${FOCUS_RING}`}
                >
                  Tukar Posisi Tim (Kiri ↔ Kanan)
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
              {(
                [
                  {
                    side: "A" as const,
                    team: teamA,
                    score: activeMatch.score_a,
                    y: activeMatch.yellow_a,
                    r: activeMatch.red_a,
                    headerBg: "bg-[#FCDA62]",
                    headerText: "text-[#2A0C03]",
                    goalBtn:
                      "bg-[#FCDA62] hover:bg-[#FFE382] text-[#2A0C03] border border-[#FFE99E]",
                  },
                  {
                    side: "B" as const,
                    team: teamB,
                    score: activeMatch.score_b,
                    y: activeMatch.yellow_b,
                    r: activeMatch.red_b,
                    headerBg: "bg-[#B83B00]",
                    headerText: "text-[#FFF8F0]",
                    goalBtn:
                      "bg-[#EF7D4A] hover:bg-[#F59264] text-[#140905] border border-[#FCDA62]/60",
                  },
                ] as const
              ).map(({ side, team, score, y, r, headerBg, headerText, goalBtn }) => (
                <div
                  key={side}
                  className="rounded-xl overflow-hidden bg-[#210E08] border-2 border-[#EF7D4A]/45 flex flex-col"
                >
                  {/* Team Ribbon Header matching /overlay */}
                  <div className={`${headerBg} ${headerText} px-3 py-1.5`}>
                    <p
                      className="text-base leading-tight font-extrabold uppercase truncate"
                      style={{
                        fontFamily: "var(--font-display-condensed), sans-serif",
                      }}
                    >
                      {team?.name ?? `Tim ${side} (TBD)`}
                    </p>
                    <p className="text-[10px] font-bold opacity-80 uppercase">
                      {side === "A" ? "Sisi Kiri" : "Sisi Kanan"} ({team?.short_name ?? "TBD"})
                    </p>
                  </div>

                  <div className="p-3 flex flex-col gap-2.5">
                    <div
                      className="text-center text-6xl leading-none font-bold tabular-nums py-1 text-white"
                      style={{
                        fontFamily: "var(--font-score-rounded), sans-serif",
                      }}
                    >
                      {score}
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleScore(side, 1)}
                      className={`w-full min-h-[50px] rounded-lg font-extrabold text-base tracking-wide uppercase cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98] transition ${goalBtn} ${FOCUS_RING}`}
                      style={{
                        fontFamily: "var(--font-display-condensed), sans-serif",
                      }}
                    >
                      +1 GOAL
                    </button>

                    <button
                      type="button"
                      disabled={busy || score === 0}
                      onClick={() => handleScore(side, -1)}
                      className={`w-full min-h-[44px] rounded-lg bg-[#2E130A] hover:bg-[#3B190E] border border-[#EF7D4A]/30 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#F6C188] cursor-pointer transition ${FOCUS_RING}`}
                    >
                      Koreksi (-1)
                    </button>

                    {/* Yellow & Red Cards */}
                    <div className="pt-2 border-t border-[#EF7D4A]/25 space-y-2">
                      <div className="flex items-center justify-between gap-1 text-xs">
                        <span className="flex items-center gap-1.5 font-semibold text-[#FFF8F0]">
                          <span
                            aria-hidden="true"
                            className="w-3 h-4 rounded-[2px] bg-[#FCDA62] inline-block"
                          />
                          {y}
                        </span>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            aria-label={`Kurangi kartu kuning ${team?.name ?? side}`}
                            disabled={busy || y === 0}
                            onClick={() => handleCard(side, "yellow", -1)}
                            className={`w-11 h-11 rounded-lg bg-[#2E130A] text-[#F6C188] disabled:opacity-35 disabled:cursor-not-allowed font-extrabold cursor-pointer ${FOCUS_RING}`}
                          >
                            -
                          </button>
                          <button
                            type="button"
                            aria-label={`Tambah kartu kuning ${team?.name ?? side}`}
                            disabled={busy}
                            onClick={() => handleCard(side, "yellow", 1)}
                            className={`w-11 h-11 rounded-lg bg-[#FCDA62]/20 border border-[#FCDA62] text-[#FCDA62] font-extrabold cursor-pointer disabled:cursor-not-allowed ${FOCUS_RING}`}
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-1 text-xs">
                        <span className="flex items-center gap-1.5 font-semibold text-[#FFF8F0]">
                          <span
                            aria-hidden="true"
                            className="w-3 h-4 rounded-[2px] bg-[#EF4444] inline-block"
                          />
                          {r}
                        </span>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            aria-label={`Kurangi kartu merah ${team?.name ?? side}`}
                            disabled={busy || r === 0}
                            onClick={() => handleCard(side, "red", -1)}
                            className={`w-11 h-11 rounded-lg bg-[#2E130A] text-[#F6C188] disabled:opacity-35 disabled:cursor-not-allowed font-extrabold cursor-pointer ${FOCUS_RING}`}
                          >
                            -
                          </button>
                          <button
                            type="button"
                            aria-label={`Tambah kartu merah ${team?.name ?? side}`}
                            disabled={busy}
                            onClick={() => handleCard(side, "red", 1)}
                            className={`w-11 h-11 rounded-lg bg-[#EF4444]/20 border border-[#EF4444] text-[#FCA5A5] font-extrabold cursor-pointer disabled:cursor-not-allowed ${FOCUS_RING}`}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
              </div>
            </section>

            {/* 3. Clock, Stoppage Time & Limit Deck */}
            <section
              aria-label="Kontrol Waktu Pertandingan"
              className="rounded-xl bg-[#210E08] border border-[#EF7D4A]/45 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span
                    className="text-4xl font-bold tracking-tight tabular-nums text-white"
                    style={{ fontFamily: "var(--font-score-rounded), sans-serif" }}
                  >
                    {formatClock(displaySeconds)}
                  </span>
                  {maxSeconds !== undefined && (
                    <span className="text-xs font-bold text-[#F6C188] tabular-nums">
                      / {formatClock(maxSeconds)}
                    </span>
                  )}
                  {currentAddedMinutes > 0 && (
                    <span className="px-2 py-0.5 rounded bg-[#FCDA62] text-[#2A0C03] text-xs font-extrabold tabular-nums">
                      +{currentAddedMinutes}
                    </span>
                  )}
                </div>

                <div className="flex gap-1" role="group" aria-label="Pilih Babak">
                  {([1, 2, 3] as const).map((h) => (
                    <button
                      key={h}
                      type="button"
                      disabled={busy}
                      onClick={() => handleHalf(h)}
                      className={`min-w-[44px] min-h-[44px] rounded-lg text-xs font-extrabold cursor-pointer disabled:cursor-not-allowed transition ${FOCUS_RING} ${
                        activeMatch.half === h
                          ? "bg-[#FCDA62] text-[#2A0C03]"
                          : "bg-[#2E130A] text-[#F6C188] border border-[#EF7D4A]/30"
                      }`}
                    >
                      {h === 3 ? "ET" : `B${h}`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleToggleTimer}
                  className={`col-span-2 min-h-[48px] rounded-lg font-extrabold text-sm tracking-wide uppercase cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition ${FOCUS_RING} ${
                    activeMatch.timer_running
                      ? "bg-[#FCDA62] text-[#2A0C03]"
                      : isTimeUp
                      ? "bg-[#3B190E] text-[#F6C188] border border-[#EF7D4A]/40"
                      : "bg-[#EF7D4A] hover:bg-[#F59264] text-[#140905]"
                  }`}
                >
                  {activeMatch.timer_running
                    ? "PAUSE"
                    : isTimeUp
                    ? "WAKTU HABIS"
                    : "PLAY"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleResetTimer}
                  className={`min-h-[48px] rounded-lg bg-[#2E130A] hover:bg-[#3B190E] border border-[#EF7D4A]/35 font-extrabold text-xs text-[#FFF8F0] cursor-pointer disabled:cursor-not-allowed ${FOCUS_RING}`}
                >
                  Reset 00:00
                </button>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#F6C188]">
                  Tambahan Waktu (Naikkan Batas)
                </p>
                <div className="grid grid-cols-5 gap-1.5">
                  {([1, 2, 3, 5] as const).map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      disabled={busy}
                      onClick={() => handleAdjustMinutes(mins)}
                      className={`min-h-[44px] rounded-lg bg-[#2E130A] hover:bg-[#3B190E] border border-[#FCDA62]/55 text-[#FCDA62] text-sm font-extrabold cursor-pointer disabled:cursor-not-allowed ${FOCUS_RING}`}
                    >
                      +{mins}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={busy || currentAddedMinutes === 0}
                    onClick={() => handleAdjustMinutes(-1)}
                    className={`min-h-[44px] rounded-lg bg-[#140905] border border-[#EF7D4A]/35 text-[#F6C188] text-sm font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${FOCUS_RING}`}
                  >
                    -1
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#F6C188]">
                  Template Menit (Tinggal Klik)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {timeTemplates.map((m) => {
                    const isCustom = !DEFAULT_TIME_TEMPLATES.includes(m);
                    return (
                      <div key={m} className="inline-flex items-stretch">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleSetMaxMinutes(m)}
                          className={`min-h-[44px] px-3.5 text-xs font-extrabold border cursor-pointer disabled:cursor-not-allowed transition ${FOCUS_RING} ${
                            isCustom ? "rounded-l-lg border-r-0" : "rounded-lg"
                          } ${
                            maxMinutes === m
                              ? "bg-[#FCDA62] border-[#FCDA62] text-[#2A0C03]"
                              : "bg-[#140905] border-[#EF7D4A]/35 text-[#F6C188]"
                          }`}
                        >
                          {m}m
                        </button>
                        {isCustom && (
                          <button
                            type="button"
                            aria-label={`Hapus template ${m} menit`}
                            disabled={busy}
                            onClick={() => handleRemoveTimeTemplate(m)}
                            className={`min-h-[44px] px-2 rounded-r-lg border border-[#EF7D4A]/35 bg-[#2E130A] text-[#F6C188] hover:text-white text-xs font-bold cursor-pointer ${FOCUS_RING}`}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSetMaxMinutes(0)}
                    className={`min-h-[44px] px-3.5 rounded-lg text-xs font-extrabold border cursor-pointer disabled:cursor-not-allowed transition ${FOCUS_RING} ${
                      maxMinutes === 0
                        ? "bg-[#FCDA62] border-[#FCDA62] text-[#2A0C03]"
                        : "bg-[#140905] border-[#EF7D4A]/35 text-[#F6C188]"
                    }`}
                  >
                    Bebas
                  </button>
                </div>

                {/* Single simple input to set & save as clickable template */}
                <form
                  onSubmit={handleSaveTimeTemplate}
                  className="flex gap-1.5 pt-1"
                >
                  <label htmlFor="custom-minutes-input" className="sr-only">
                    Set Menit dan Simpan Template
                  </label>
                  <input
                    id="custom-minutes-input"
                    type="number"
                    min={1}
                    max={999}
                    inputMode="numeric"
                    value={customMinutesInput}
                    onChange={(e) => setCustomMinutesInput(e.target.value)}
                    placeholder="Ketik menit (misal: 7 atau 12)"
                    className={`flex-1 min-w-0 min-h-[44px] rounded-lg bg-[#140905] border border-[#EF7D4A]/40 px-3 text-sm font-bold text-[#FFF8F0] placeholder:text-[#F6C188]/45 ${FOCUS_RING}`}
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className={`min-h-[44px] px-3.5 rounded-lg bg-[#2E130A] hover:bg-[#3B190E] border border-[#FCDA62]/60 text-[#FCDA62] text-xs font-extrabold uppercase tracking-wide cursor-pointer shrink-0 ${FOCUS_RING}`}
                  >
                    + Simpan & Pakai
                  </button>
                </form>
              </div>
            </section>

            {/* 4. Broadcast Overlay Triggers */}
            <section
              aria-label="Kontrol Tampilan Overlay"
              className="grid grid-cols-3 gap-2"
            >
              <button
                type="button"
                disabled={busy}
                onClick={handleToggleBracket}
                className={`min-h-[48px] px-2 rounded-xl font-extrabold text-xs uppercase tracking-wide border cursor-pointer disabled:cursor-not-allowed transition ${FOCUS_RING} ${
                  overlayState?.show_bracket
                    ? "bg-[#FCDA62] border-[#FCDA62] text-[#2A0C03]"
                    : "bg-[#210E08] border-[#EF7D4A]/50 text-[#FFF8F0] hover:border-[#FCDA62]"
                }`}
              >
                {overlayState?.show_bracket ? "Tutup Bracket" : "Live Bracket"}
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => handleSelectMatch(activeMatch.id)}
                className={`min-h-[48px] px-2 rounded-xl font-extrabold text-xs uppercase tracking-wide border bg-[#210E08] border-[#EF7D4A]/50 hover:border-[#FCDA62] text-[#FCDA62] cursor-pointer disabled:cursor-not-allowed transition ${FOCUS_RING}`}
              >
                Intro Match
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={handleToggleSponsor}
                className={`min-h-[48px] px-2 rounded-xl font-extrabold text-xs uppercase tracking-wide border cursor-pointer disabled:cursor-not-allowed transition ${FOCUS_RING} ${
                  showSponsor
                    ? "bg-[#FCDA62] border-[#FCDA62] text-[#2A0C03]"
                    : "bg-[#210E08] border-[#EF7D4A]/50 text-[#F6C188]"
                }`}
              >
                Sponsor: {showSponsor ? "ON" : "OFF"}
              </button>
            </section>

            {/* 5. Tie Resolution (Penalty / Direct Winner / Draw) */}
            {activeMatch.score_a === activeMatch.score_b &&
              activeMatch.status !== "finished" &&
              teamA &&
              teamB && (
                <section
                  aria-label="Penyelesaian Skor Seri"
                  className="p-3.5 rounded-xl bg-[#2A1108] border-2 border-[#FCDA62]/60 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2
                      className="text-sm font-extrabold uppercase tracking-wide text-[#FCDA62]"
                      style={{
                        fontFamily: "var(--font-display-condensed), sans-serif",
                      }}
                    >
                      Skor Seri: Pilih Penyelesaian
                    </h2>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleTogglePenalty}
                      className={`min-h-[44px] px-3 rounded-lg text-xs font-extrabold border cursor-pointer disabled:cursor-not-allowed transition ${FOCUS_RING} ${
                        currentPenalty?.active
                          ? "bg-[#22C55E] text-[#052E16] border-[#4ADE80]"
                          : "bg-[#140905] text-[#FCDA62] border-[#FCDA62]/60"
                      }`}
                    >
                      {currentPenalty?.active ? "Penalti Aktif" : "Mulai Adu Penalti"}
                    </button>
                  </div>

                  {currentPenalty?.active && (
                    <div className="p-3 rounded-lg bg-[#140905] border border-[#EF7D4A]/40 space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[#F6C188]">
                          Skor Penalti:{" "}
                          <strong className="text-[#FCDA62] tabular-nums">
                            {penScoreA} - {penScoreB}
                          </strong>
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            updatePenalty({
                              active: true,
                              matchId: activeMatch.id,
                              kicksA: [],
                              kicksB: [],
                            })
                          }
                          className={`min-h-[44px] px-2 text-xs font-bold text-[#F6C188] underline cursor-pointer ${FOCUS_RING}`}
                        >
                          Reset Penalti
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            {
                              side: "A" as const,
                              team: teamA,
                              kicks: currentPenalty.kicksA,
                            },
                            {
                              side: "B" as const,
                              team: teamB,
                              kicks: currentPenalty.kicksB,
                            },
                          ] as const
                        ).map(({ side, team, kicks }) => (
                          <div
                            key={side}
                            className="p-2.5 rounded-lg bg-[#210E08] border border-[#EF7D4A]/30 space-y-2"
                          >
                            <p className="text-xs font-extrabold truncate text-white uppercase">
                              {team.short_name || team.name}
                            </p>
                            <div className="flex flex-wrap gap-1.5 min-h-[16px]">
                              {kicks.length === 0 ? (
                                <span className="text-[11px] text-[#F6C188]/70">
                                  Belum ada tendangan
                                </span>
                              ) : (
                                kicks.map((k, idx) => (
                                  <span
                                    key={idx}
                                    aria-label={k === "goal" ? "Gol" : "Gagal"}
                                    className={`w-3.5 h-3.5 rounded-full inline-block ${
                                      k === "goal"
                                        ? "bg-[#22C55E]"
                                        : "bg-[#EF4444]"
                                    }`}
                                  />
                                ))
                              )}
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handlePenaltyKick(side, "goal")}
                                className={`min-h-[44px] rounded-lg bg-[#22C55E] text-[#052E16] font-extrabold text-xs cursor-pointer disabled:cursor-not-allowed ${FOCUS_RING}`}
                              >
                                Gol
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handlePenaltyKick(side, "miss")}
                                className={`min-h-[44px] rounded-lg bg-[#EF4444] text-white font-extrabold text-xs cursor-pointer disabled:cursor-not-allowed ${FOCUS_RING}`}
                              >
                                Gagal
                              </button>
                            </div>
                            {kicks.length > 0 && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handlePenaltyUndo(side)}
                                className={`w-full min-h-[44px] rounded-lg bg-[#2E130A] text-xs text-[#F6C188] font-bold cursor-pointer ${FOCUS_RING}`}
                              >
                                Undo
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <p className="text-xs text-[#F6C188] font-semibold">
                      Atau pilih pemenang langsung:
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {[teamA, teamB].map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() =>
                            setTieWinnerPick(tieWinnerPick === t.id ? "" : t.id)
                          }
                          className={`min-h-[44px] px-2 rounded-lg text-xs font-extrabold border truncate cursor-pointer transition ${FOCUS_RING} ${
                            tieWinnerPick === t.id
                              ? "bg-[#FCDA62] text-[#2A0C03] border-[#FCDA62]"
                              : "bg-[#140905] text-[#FFF8F0] border-[#EF7D4A]/40"
                          }`}
                        >
                          {t.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleFinishDraw}
                    className={`w-full min-h-[44px] rounded-lg bg-[#2E130A] hover:bg-[#3B190E] border border-[#EF7D4A]/50 text-xs font-extrabold text-[#FFF8F0] cursor-pointer disabled:cursor-not-allowed ${FOCUS_RING}`}
                  >
                    Biarkan Seri (Akhiri Tanpa Pemenang)
                  </button>
                </section>
              )}

            {/* 6. Finish Match / Advance to Next Match */}
            <section aria-label="Status Pertandingan">
              {activeMatch.status === "finished" ? (
                <div className="space-y-2.5">
                  <div className="w-full py-3 px-4 rounded-xl font-bold text-xs bg-[#210E08] border border-[#FCDA62]/50 text-[#FCDA62] text-center">
                    MATCH SELESAI (Lower Bar Full-Time tampil di overlay lalu menghilang)
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleUndoFinishMatch}
                    className={`w-full min-h-[48px] rounded-xl font-extrabold text-xs tracking-wide uppercase bg-[#2E130A] hover:bg-[#3B190E] border border-[#FCDA62]/65 text-[#FCDA62] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition ${FOCUS_RING}`}
                  >
                    Undo Finish (Buka Kembali Match Ini)
                  </button>
                  {nextMatch && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSelectMatch(nextMatch.id)}
                      className={`w-full min-h-[52px] rounded-xl font-extrabold text-sm tracking-wide uppercase bg-[#FCDA62] hover:bg-[#FFE382] text-[#2A0C03] cursor-pointer disabled:cursor-not-allowed transition ${FOCUS_RING}`}
                    >
                      Lanjut ke {nextMatch.label || `Match ${nextMatch.match_number}`}
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleFinishMatch}
                  className={`w-full min-h-[52px] rounded-xl font-extrabold text-sm tracking-wide uppercase bg-[#EF7D4A] hover:bg-[#F59264] text-[#140905] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition ${FOCUS_RING}`}
                >
                  Finish Match & Majukan Pemenang
                </button>
              )}
            </section>

            {/* 7. Dynamic Sponsor Manager (Cloudinary) */}
            <section
              aria-label="Kelola Sponsor Overlay"
              className="rounded-xl bg-[#210E08] border border-[#EF7D4A]/45 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2
                    className="text-base leading-none font-extrabold uppercase tracking-wide text-[#FCDA62]"
                    style={{
                      fontFamily: "var(--font-display-condensed), sans-serif",
                    }}
                  >
                    Kelola Sponsor ({currentSponsors.length})
                  </h2>
                  <p className="text-[11px] text-[#F6C188] mt-0.5">
                    Tampil di bawah skor, footer bracket, dan stinger transisi
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <div>
                  <label
                    htmlFor="sponsor-name-input"
                    className="block text-[11px] font-bold uppercase tracking-wider text-[#F6C188] mb-1"
                  >
                    Nama Sponsor (Opsional)
                  </label>
                  <input
                    id="sponsor-name-input"
                    type="text"
                    value={sponsorName}
                    onChange={(e) => setSponsorName(e.target.value)}
                    placeholder="Contoh: Bank Daerah / Minuman Energi"
                    className={`w-full min-h-[44px] rounded-lg bg-[#140905] border border-[#EF7D4A]/45 px-3 text-sm text-[#FFF8F0] placeholder:text-[#F6C188]/45 ${FOCUS_RING}`}
                  />
                </div>

                <label
                  htmlFor="sponsor-file-input"
                  className={`w-full min-h-[46px] rounded-lg bg-[#2E130A] hover:bg-[#3B190E] border border-[#FCDA62]/60 text-[#FCDA62] text-xs font-extrabold uppercase tracking-wide flex items-center justify-center cursor-pointer transition ${
                    uploadingSponsor ? "opacity-50 pointer-events-none" : ""
                  } ${FOCUS_RING}`}
                >
                  {uploadingSponsor
                    ? "Mengunggah Logo ke Cloudinary..."
                    : "+ Upload Logo Sponsor (PNG / WebP)"}
                  <input
                    id="sponsor-file-input"
                    type="file"
                    accept="image/*"
                    disabled={uploadingSponsor}
                    onChange={handleUploadSponsorFile}
                    className="sr-only"
                  />
                </label>
              </div>

              {currentSponsors.length === 0 ? (
                <p className="text-xs text-[#F6C188]/80 text-center py-2">
                  Belum ada logo sponsor terpasang.
                </p>
              ) : (
                <div className="space-y-2">
                  {currentSponsors.map((sp) => (
                    <div
                      key={sp.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#140905] border border-[#EF7D4A]/35"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={sp.logoUrl}
                          alt={sp.name}
                          width={40}
                          height={28}
                          className="w-10 h-7 object-contain bg-[#2A0C03] rounded p-0.5 shrink-0"
                        />
                        <span className="text-xs font-bold text-[#FFF8F0] truncate">
                          {sp.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleSetTitleSponsor(sp.id)}
                          className={`min-h-[44px] px-2.5 rounded-lg text-[11px] font-extrabold border cursor-pointer disabled:cursor-not-allowed ${FOCUS_RING} ${
                            sp.isTitle
                              ? "bg-[#FCDA62] text-[#2A0C03] border-[#FCDA62]"
                              : "bg-[#210E08] text-[#F6C188] border-[#EF7D4A]/40"
                          }`}
                        >
                          {sp.isTitle ? "Utama" : "Set Utama"}
                        </button>
                        <button
                          type="button"
                          aria-label={`Hapus sponsor ${sp.name}`}
                          disabled={busy}
                          onClick={() => handleDeleteSponsor(sp.id)}
                          className={`min-h-[44px] px-2.5 rounded-lg bg-[#4A1406] border border-[#EF4444]/60 text-[#FCA5A5] text-[11px] font-extrabold cursor-pointer disabled:cursor-not-allowed ${FOCUS_RING}`}
                        >
                          Hapus
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 7b. Running Text Lower Bar Editor */}
            <section
              aria-label="Running Text Lower Bar"
              className="rounded-xl bg-[#210E08] border border-[#EF7D4A]/45 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2
                    className="text-base leading-none font-extrabold uppercase tracking-wide text-[#FCDA62]"
                    style={{
                      fontFamily: "var(--font-display-condensed), sans-serif",
                    }}
                  >
                    Running Text Lower Bar
                  </h2>
                  <p className="text-[11px] text-[#F6C188] mt-0.5">
                    Jalan terus & flip per 6 detik dengan logo sponsor (otomatis sembunyi saat intro/bracket)
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleToggleRunningText}
                  className={`min-h-[44px] px-3 rounded-lg text-xs font-extrabold uppercase border cursor-pointer shrink-0 disabled:cursor-not-allowed ${FOCUS_RING} ${
                    showRunningText
                      ? "bg-[#FCDA62] border-[#FCDA62] text-[#2A0C03]"
                      : "bg-[#140905] border-[#EF7D4A]/40 text-[#F6C188]"
                  }`}
                >
                  {showRunningText ? "ON" : "OFF"}
                </button>
              </div>

              <form onSubmit={handleSaveRunningText} className="space-y-2">
                <label
                  htmlFor="running-text-input"
                  className="block text-[11px] font-bold uppercase tracking-wider text-[#F6C188]"
                >
                  Isi Running Text
                </label>
                <textarea
                  id="running-text-input"
                  rows={2}
                  value={runningTextDraft}
                  onChange={(e) => {
                    setRunningTextDraft(e.target.value);
                    setRunningTextDirty(true);
                  }}
                  placeholder="Contoh: ARENA CLASS FUTSAL 2026 • SMAN 2 BABELAN • DUKUNG TIM FAVORITMU!"
                  className={`w-full rounded-lg bg-[#140905] border border-[#EF7D4A]/45 p-2.5 text-sm text-[#FFF8F0] placeholder:text-[#F6C188]/45 ${FOCUS_RING}`}
                />
                <button
                  type="submit"
                  disabled={busy}
                  className={`w-full min-h-[44px] rounded-lg bg-[#EF7D4A] hover:bg-[#F59264] text-[#140905] text-xs font-extrabold uppercase tracking-wide cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition ${FOCUS_RING}`}
                >
                  Simpan & Tampilkan Running Text
                </button>
              </form>
            </section>

            {/* 8. Reset / Delete Bracket Data */}
            <section aria-label="Hapus Data Turnamen" className="pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmClearOpen(true)}
                className={`w-full min-h-[46px] rounded-xl bg-[#2E0D06] hover:bg-[#4A1406] border border-[#EF4444]/60 text-[#FCA5A5] text-xs font-extrabold uppercase tracking-wider cursor-pointer disabled:cursor-not-allowed transition ${FOCUS_RING}`}
              >
                Hapus Data Bagan & Pertandingan Lama
              </button>
            </section>
          </>
        )}
      </main>

      {/* CONFIRM DELETE BRACKET POP-UP MODAL */}
      <AnimatePresence>
        {confirmClearOpen && (
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="clear-dialog-title"
            aria-describedby="clear-dialog-desc"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.1 : 0.18 }}
            onClick={() => !busy && setConfirmClearOpen(false)}
            className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          >
            <motion.div
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.92, y: 12 }
              }
              animate={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : { opacity: 1, scale: 1, y: 0 }
              }
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.94, y: 8 }
              }
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-xl overflow-hidden bg-[#210E08] border-2 border-[#EF4444] shadow-[0_20px_50px_rgba(0,0,0,0.65)]"
            >
              <div className="bg-[#991B1B] px-4 py-2.5 border-b border-[#EF4444]">
                <h2
                  id="clear-dialog-title"
                  className="text-lg leading-none font-extrabold uppercase tracking-wide text-white"
                  style={{
                    fontFamily: "var(--font-display-condensed), sans-serif",
                  }}
                >
                  HAPUS DATA BAGAN?
                </h2>
              </div>
              <div className="p-4 space-y-4">
                <p
                  id="clear-dialog-desc"
                  className="text-sm leading-relaxed font-semibold text-[#FFF8F0]"
                >
                  Seluruh data tim dan pertandingan saat ini akan dihapus agar Anda bisa input bagan baru. Logo sponsor dan template menit tetap aman tersimpan.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmClearOpen(false)}
                    className={`min-h-[44px] rounded-lg bg-[#2E130A] border border-[#EF7D4A]/40 text-[#F6C188] font-extrabold text-xs uppercase cursor-pointer ${FOCUS_RING}`}
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleClearAllTournamentData}
                    className={`min-h-[44px] rounded-lg bg-[#EF4444] hover:bg-[#DC2626] text-white font-extrabold text-xs uppercase cursor-pointer disabled:opacity-50 ${FOCUS_RING}`}
                  >
                    {busy ? "Menghapus..." : "Ya, Hapus"}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* WARNING POP-UP MODAL (Closable with Escape, Backdrop, or Button) */}
      <AnimatePresence>
        {warningMessage && (
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="warning-dialog-title"
            aria-describedby="warning-dialog-desc"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.1 : 0.18 }}
            onClick={() => setWarningMessage(null)}
            className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          >
            <motion.div
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.92, y: 12 }
              }
              animate={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : { opacity: 1, scale: 1, y: 0 }
              }
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.94, y: 8 }
              }
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-xl overflow-hidden bg-[#210E08] border-2 border-[#FCDA62] shadow-[0_20px_50px_rgba(0,0,0,0.65)]"
            >
              <div className="bg-[#EF7D4A] px-4 py-2.5 border-b border-[#FCDA62]">
                <h2
                  id="warning-dialog-title"
                  className="text-lg leading-none font-extrabold uppercase tracking-wide text-[#2A0C03]"
                  style={{
                    fontFamily: "var(--font-display-condensed), sans-serif",
                  }}
                >
                  PERHATIAN OPERATOR
                </h2>
              </div>
              <div className="p-4 space-y-4">
                <p
                  id="warning-dialog-desc"
                  className="text-sm leading-relaxed font-semibold text-[#FFF8F0]"
                >
                  {warningMessage}
                </p>
                <button
                  type="button"
                  autoFocus
                  onClick={() => setWarningMessage(null)}
                  className={`w-full min-h-[44px] rounded-lg bg-[#FCDA62] hover:bg-[#FFE382] text-[#2A0C03] font-extrabold text-sm uppercase tracking-wide cursor-pointer ${FOCUS_RING}`}
                >
                  Mengerti
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
