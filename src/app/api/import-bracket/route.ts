import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { normalizeScannedBracket } from "@/lib/bracket";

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

    if (body.replaceExisting !== false) {
      await supabase
        .from("live_overlay_state")
        .update({ active_match_id: null, last_event: null })
        .eq("id", 1);
      await supabase.from("matches").delete().neq("id", "00000000-0000-0000-0000-000000000000");
      await supabase.from("teams").delete().neq("id", "00000000-0000-0000-0000-000000000000");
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
            type: "match_switch",
            matchId: firstMatchId,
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

