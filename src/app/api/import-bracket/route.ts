import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { normalizeScannedBracket } from "@/lib/bracket";

const ALL_UUID_FILTER = "00000000-0000-0000-0000-000000000000";

async function clearTournamentData() {
  const supabase = getSupabase();

  // Preserve operator's sponsors & saved minute templates across bracket resets
  const { data: prevOverlay } = await supabase
    .from("live_overlay_state")
    .select("last_event")
    .eq("id", 1)
    .maybeSingle();
  const prevEv =
    prevOverlay?.last_event && typeof prevOverlay.last_event === "object"
      ? (prevOverlay.last_event as Record<string, unknown>)
      : {};

  const preservedMeta: Record<string, unknown> = {};
  if (Array.isArray(prevEv.sponsors)) preservedMeta.sponsors = prevEv.sponsors;
  if (typeof prevEv.showSponsor === "boolean")
    preservedMeta.showSponsor = prevEv.showSponsor;
  if (Array.isArray(prevEv.timeTemplates))
    preservedMeta.timeTemplates = prevEv.timeTemplates;
  if (typeof prevEv.maxMinutes === "number")
    preservedMeta.maxMinutes = prevEv.maxMinutes;
  if (typeof prevEv.runningText === "string")
    preservedMeta.runningText = prevEv.runningText;
  if (typeof prevEv.showRunningText === "boolean")
    preservedMeta.showRunningText = prevEv.showRunningText;

  const { error: stateErr } = await supabase
    .from("live_overlay_state")
    .upsert({
      id: 1,
      active_match_id: null,
      show_bracket: false,
      last_event:
        Object.keys(preservedMeta).length > 0
          ? { type: "sponsor_update", ...preservedMeta, timestamp: Date.now() }
          : null,
      updated_at: new Date().toISOString(),
    });
  if (stateErr) throw new Error(stateErr.message);

  // Clear self-referencing next_match_id links before deleting matches
  await supabase
    .from("matches")
    .update({ next_match_id: null })
    .neq("id", ALL_UUID_FILTER);

  const { error: delMatchErr } = await supabase
    .from("matches")
    .delete()
    .neq("id", ALL_UUID_FILTER);
  if (delMatchErr) throw new Error(delMatchErr.message);

  const { error: delTeamErr } = await supabase
    .from("teams")
    .delete()
    .neq("id", ALL_UUID_FILTER);
  if (delTeamErr) throw new Error(delTeamErr.message);

  return preservedMeta;
}

export async function DELETE() {
  try {
    await clearTournamentData();
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal menghapus data bagan.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  let body: { bracket?: unknown; replaceExisting?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON tidak valid." }, { status: 400 });
  }

  const bracket = normalizeScannedBracket(body.bracket);
  if (bracket.teams.length < 2 || bracket.matches.length < 1) {
    return NextResponse.json(
      { error: "Minimal butuh 2 tim dan 1 pertandingan untuk disimpan." },
      { status: 400 }
    );
  }

  try {
    const supabase = getSupabase();
    let preservedMeta: Record<string, unknown> = {};

    if (body.replaceExisting !== false) {
      preservedMeta = await clearTournamentData();
    }

    // 1. Insert teams and map temp_id -> real UUID
    const teamInserts = bracket.teams.map((t) => ({
      name: t.name,
      short_name: t.short_name,
      color: t.color,
    }));

    const { data: insertedTeams, error: teamErr } = await supabase
      .from("teams")
      .insert(teamInserts)
      .select("id");

    if (teamErr || !insertedTeams) {
      throw new Error(teamErr?.message ?? "Gagal menyimpan tim.");
    }

    const teamIdMap = new Map<string, string>();
    bracket.teams.forEach((t, idx) => {
      if (insertedTeams[idx]) {
        teamIdMap.set(t.temp_id, insertedTeams[idx].id);
      }
    });

    // 2. Insert matches first without next_match_id (to avoid FK order issues)
    const sortedMatches = [...bracket.matches].sort(
      (a, b) => a.round - b.round || a.match_number - b.match_number
    );

    const matchInserts = sortedMatches.map((m, idx) => ({
      round: m.round,
      match_number: m.match_number,
      label: m.label,
      team_a_id: m.team_a_temp_id ? teamIdMap.get(m.team_a_temp_id) ?? null : null,
      team_b_id: m.team_b_temp_id ? teamIdMap.get(m.team_b_temp_id) ?? null : null,
      status: idx === 0 ? "live" : "pending",
      timer_seconds: 0,
      timer_running: false,
      next_match_slot: m.next_match_slot,
    }));

    const { data: insertedMatches, error: matchErr } = await supabase
      .from("matches")
      .insert(matchInserts)
      .select("id");

    if (matchErr || !insertedMatches) {
      throw new Error(matchErr?.message ?? "Gagal menyimpan pertandingan.");
    }

    const matchIdMap = new Map<string, string>();
    sortedMatches.forEach((m, idx) => {
      if (insertedMatches[idx]) {
        matchIdMap.set(m.temp_id, insertedMatches[idx].id);
      }
    });

    // 3. Patch next_match_id links for auto-progression
    for (const m of sortedMatches) {
      const realId = matchIdMap.get(m.temp_id);
      const nextRealId = m.next_match_temp_id
        ? matchIdMap.get(m.next_match_temp_id) ?? null
        : null;
      if (realId && nextRealId && m.next_match_slot) {
        const { error: linkErr } = await supabase
          .from("matches")
          .update({
            next_match_id: nextRealId,
            next_match_slot: m.next_match_slot,
          })
          .eq("id", realId);
        if (linkErr) throw new Error(linkErr.message);
      }
    }

    // 4. Point live_overlay_state to the first match
    const firstMatchId = insertedMatches[0]?.id ?? null;
    if (firstMatchId) {
      const { error: stateErr } = await supabase
        .from("live_overlay_state")
        .upsert({
          id: 1,
          active_match_id: firstMatchId,
          show_bracket: false,
          last_event: {
            ...preservedMeta,
            type: "match_switch",
            matchId: firstMatchId,
            addedMinutes: 0,
            penalty: null,
            timestamp: Date.now(),
          },
          updated_at: new Date().toISOString(),
        });
      if (stateErr) throw new Error(stateErr.message);
    }

    return NextResponse.json({
      ok: true,
      teamsCount: insertedTeams.length,
      matchesCount: insertedMatches.length,
      activeMatchId: firstMatchId,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal menyimpan ke Supabase.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

