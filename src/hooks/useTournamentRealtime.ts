"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import type { LiveOverlayState, Match, Team } from "@/types/tournament";

export interface TournamentState {
  teams: Team[];
  matches: Match[];
  overlayState: LiveOverlayState | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useTournamentRealtime(): TournamentState {
  const [teams, setTeams] = useState<Team[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [overlayState, setOverlayState] = useState<LiveOverlayState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setError(
        "Supabase belum dikonfigurasi. Salin .env.local.example ke .env.local dan isi kredensial Supabase."
      );
      setLoading(false);
      return;
    }

    try {
      const supabase = getSupabase();
      const [teamsRes, matchesRes, overlayRes] = await Promise.all([
        supabase.from("teams").select("*").order("created_at", { ascending: true }),
        supabase
          .from("matches")
          .select("*")
          .order("round", { ascending: true })
          .order("match_number", { ascending: true }),
        supabase.from("live_overlay_state").select("*").eq("id", 1).maybeSingle(),
      ]);

      if (teamsRes.error) throw teamsRes.error;
      if (matchesRes.error) throw matchesRes.error;
      if (overlayRes.error) throw overlayRes.error;

      setTeams((teamsRes.data ?? []) as Team[]);
      setMatches((matchesRes.data ?? []) as Match[]);
      setOverlayState((overlayRes.data as LiveOverlayState | null) ?? null);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat data Supabase.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    if (!isSupabaseConfigured) return;

    const supabase = getSupabase();
    const channel = supabase
      .channel("futsal-live-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "teams" },
        () => {
          refresh();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "matches" },
        () => {
          refresh();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "live_overlay_state" },
        (payload) => {
          if (payload.new && typeof payload.new === "object") {
            setOverlayState(payload.new as LiveOverlayState);
          } else {
            refresh();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [refresh]);

  return { teams, matches, overlayState, loading, error, refresh };
}

