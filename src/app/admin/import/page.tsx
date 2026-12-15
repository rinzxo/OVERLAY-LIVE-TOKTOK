"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Plus,
  ScanLine,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { createSampleBracket, makeShortName } from "@/lib/bracket";
import type { BracketSlot, DraftMatch, DraftTeam, ScannedBracket } from "@/types/tournament";

export default function ImportBracketPage() {
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>("image/png");
  const [bracket, setBracket] = useState<ScannedBracket | null>(null);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSavedMsg(null);
    setMimeType(file.type || "image/png");

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImagePreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleScan() {
    if (!imagePreview) return;
    setScanning(true);
    setError(null);
    setSavedMsg(null);
    try {
      const res = await fetch("/api/scan-bracket", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: imagePreview, mimeType }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Scan gagal.");
      setBracket(data.bracket);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan gagal.");
    } finally {
      setScanning(false);
    }
  }

  async function handleSave() {
    if (!bracket) return;
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const res = await fetch("/api/import-bracket", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bracket, replaceExisting: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan.");
      setSavedMsg(
        `Berhasil simpan ${data.teamsCount} tim & ${data.matchesCount} pertandingan ke Supabase!`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteTournament() {
    setDeleting(true);
    setError(null);
    setSavedMsg(null);
    try {
      const res = await fetch("/api/import-bracket", { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menghapus data bagan.");
      setBracket(null);
      setImagePreview(null);
      setConfirmDeleteOpen(false);
      setSavedMsg(
        "Semua data tim & pertandingan lama berhasil dihapus. Silakan scan atau input bagan baru."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus data.");
      setConfirmDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  }

  function updateTeam(index: number, patch: Partial<DraftTeam>) {
    if (!bracket) return;
    const teams = bracket.teams.map((t, i) => (i === index ? { ...t, ...patch } : t));
    setBracket({ ...bracket, teams });
  }

  function addTeam() {
    if (!bracket) return;
    const nextNum = bracket.teams.length + 1;
    const newTeam: DraftTeam = {
      temp_id: `T${Date.now().toString().slice(-4)}`,
      name: `Tim ${nextNum}`,
      short_name: `T${nextNum}`,
      color: "#10b981",
    };
    setBracket({ ...bracket, teams: [...bracket.teams, newTeam] });
  }

  function removeTeam(tempId: string) {
    if (!bracket) return;
    setBracket({
      teams: bracket.teams.filter((t) => t.temp_id !== tempId),
      matches: bracket.matches.map((m) => ({
        ...m,
        team_a_temp_id: m.team_a_temp_id === tempId ? null : m.team_a_temp_id,
        team_b_temp_id: m.team_b_temp_id === tempId ? null : m.team_b_temp_id,
      })),
    });
  }

  function updateMatch(index: number, patch: Partial<DraftMatch>) {
    if (!bracket) return;
    const matches = bracket.matches.map((m, i) =>
      i === index ? { ...m, ...patch } : m
    );
    setBracket({ ...bracket, matches });
  }

  function addMatch() {
    if (!bracket) return;
    const nextNum = bracket.matches.length + 1;
    const newMatch: DraftMatch = {
      temp_id: `M${Date.now().toString().slice(-4)}`,
      round: 1,
      match_number: nextNum,
      label: `Match ${nextNum}`,
      team_a_temp_id: null,
      team_b_temp_id: null,
      next_match_temp_id: null,
      next_match_slot: null,
    };
    setBracket({ ...bracket, matches: [...bracket.matches, newMatch] });
  }

  function removeMatch(tempId: string) {
    if (!bracket) return;
    setBracket({
      ...bracket,
      matches: bracket.matches
        .filter((m) => m.temp_id !== tempId)
        .map((m) =>
          m.next_match_temp_id === tempId
            ? { ...m, next_match_temp_id: null, next_match_slot: null }
            : m
        ),
    });
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-4 md:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 hover:bg-zinc-800"
              aria-label="Kembali ke Admin"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div>
              <h1 className="text-xl font-black tracking-tight flex items-center gap-2">
                <ScanLine className="w-5 h-5 text-sky-400" />
                AI Bracket Scanner
              </h1>
              <p className="text-xs text-zinc-400">
                Upload foto/gambar bagan → Ekstrak via Gemini Vision → Preview/Edit → Simpan
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmDeleteOpen(true)}
              className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold bg-red-500/15 border border-red-500/45 text-red-300 hover:bg-red-500/25 cursor-pointer disabled:opacity-50"
            >
              Hapus Data Lama
            </button>
            <button
              type="button"
              onClick={() => {
                setBracket(createSampleBracket());
                setError(null);
                setSavedMsg(null);
              }}
              className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold bg-zinc-900 border border-zinc-700 hover:border-sky-500/60 cursor-pointer"
            >
              Muat Contoh (4 Tim)
            </button>
          </div>
        </header>

        {/* Upload Area */}
        <section className="rounded-2xl bg-zinc-900/90 border border-zinc-800 p-5 space-y-4">
          <label className="flex flex-col items-center justify-center border-2 border-dashed border-zinc-700 hover:border-sky-500/60 rounded-xl p-6 cursor-pointer transition">
            <Upload className="w-8 h-8 text-sky-400 mb-2" />
            <span className="text-sm font-semibold">
              Pilih gambar bagan turnamen (PNG / JPG / WebP)
            </span>
            <span className="text-xs text-zinc-500 mt-1">
              Foto papan tulis, poster Instagram, atau screenshot Challonge
            </span>
            <input
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {imagePreview && (
            <div className="space-y-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imagePreview}
                alt="Preview bagan turnamen"
                className="max-h-72 mx-auto rounded-xl border border-zinc-800 object-contain"
              />
              <button
                type="button"
                disabled={scanning}
                onClick={handleScan}
                className="w-full py-3 rounded-xl font-bold text-sm bg-sky-500 hover:bg-sky-400 text-zinc-950 disabled:opacity-50 flex items-center justify-center gap-2 transition"
              >
                {scanning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Menganalisis Bagan dengan Gemini Vision...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Scan Bagan Sekarang (Gemini Vision)
                  </>
                )}
              </button>
            </div>
          )}
        </section>

        {error && (
          <div className="p-4 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 text-sm">
            {error}
          </div>
        )}

        {savedMsg && (
          <div className="p-4 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-sm flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              {savedMsg}
            </span>
            <Link
              href="/admin"
              className="px-3 py-1.5 rounded-lg bg-emerald-500 text-zinc-950 font-bold text-xs shrink-0"
            >
              Buka Controller →
            </Link>
          </div>
        )}

        {/* Preview & Edit JSON Result */}
        {bracket && (
          <div className="space-y-6">
            {/* Teams Editor */}
            <section className="rounded-2xl bg-zinc-900 border border-zinc-800 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-base">
                  Daftar Tim ({bracket.teams.length})
                </h2>
                <button
                  type="button"
                  onClick={addTeam}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Tambah Tim
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-2.5">
                {bracket.teams.map((team, idx) => (
                  <div
                    key={team.temp_id}
                    className="flex items-center gap-2 p-2.5 rounded-xl bg-zinc-950 border border-zinc-800"
                  >
                    <input
                      type="color"
                      value={team.color}
                      onChange={(e) => updateTeam(idx, { color: e.target.value })}
                      className="w-8 h-8 rounded cursor-pointer bg-transparent border-0"
                      aria-label={`Warna ${team.name}`}
                    />
                    <input
                      type="text"
                      value={team.name}
                      onChange={(e) =>
                        updateTeam(idx, {
                          name: e.target.value,
                          short_name: makeShortName(e.target.value),
                        })
                      }
                      placeholder="Nama Tim"
                      className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-sm"
                    />
                    <input
                      type="text"
                      maxLength={8}
                      value={team.short_name}
                      onChange={(e) =>
                        updateTeam(idx, { short_name: e.target.value.toUpperCase() })
                      }
                      className="w-14 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs font-mono text-center uppercase"
                      aria-label="Singkatan"
                    />
                    <button
                      type="button"
                      onClick={() => removeTeam(team.temp_id)}
                      className="p-1.5 text-zinc-500 hover:text-red-400"
                      aria-label="Hapus tim"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </section>

            {/* Matches Editor */}
            <section className="rounded-2xl bg-zinc-900 border border-zinc-800 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-base">
                  Struktur Pertandingan & Auto-Progression ({bracket.matches.length})
                </h2>
                <button
                  type="button"
                  onClick={addMatch}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Tambah Match
                </button>
              </div>

              <div className="space-y-2.5">
                {bracket.matches.map((m, idx) => (
                  <div
                    key={m.temp_id}
                    className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 grid grid-cols-1 md:grid-cols-12 gap-2 items-center"
                  >
                    <div className="md:col-span-3 flex gap-1.5">
                      <input
                        type="number"
                        min={1}
                        value={m.round}
                        onChange={(e) =>
                          updateMatch(idx, { round: Math.max(1, Number(e.target.value) || 1) })
                        }
                        className="w-14 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-center"
                        title="Round"
                      />
                      <input
                        type="text"
                        value={m.label}
                        onChange={(e) => updateMatch(idx, { label: e.target.value })}
                        placeholder="Label Match"
                        className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs"
                      />
                    </div>

                    <select
                      value={m.team_a_temp_id ?? ""}
                      onChange={(e) =>
                        updateMatch(idx, { team_a_temp_id: e.target.value || null })
                      }
                      className="md:col-span-2 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs"
                    >
                      <option value="">Tim A (TBD)</option>
                      {bracket.teams.map((t) => (
                        <option key={t.temp_id} value={t.temp_id}>
                          {t.name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={m.team_b_temp_id ?? ""}
                      onChange={(e) =>
                        updateMatch(idx, { team_b_temp_id: e.target.value || null })
                      }
                      className="md:col-span-2 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs"
                    >
                      <option value="">Tim B (TBD)</option>
                      {bracket.teams.map((t) => (
                        <option key={t.temp_id} value={t.temp_id}>
                          {t.name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={m.next_match_temp_id ?? ""}
                      onChange={(e) =>
                        updateMatch(idx, {
                          next_match_temp_id: e.target.value || null,
                          next_match_slot: e.target.value ? m.next_match_slot ?? "A" : null,
                        })
                      }
                      className="md:col-span-3 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs"
                    >
                      <option value="">Next Match (Final)</option>
                      {bracket.matches
                        .filter((other) => other.temp_id !== m.temp_id)
                        .map((other) => (
                          <option key={other.temp_id} value={other.temp_id}>
                            → {other.label} (R{other.round})
                          </option>
                        ))}
                    </select>

                    <div className="md:col-span-2 flex items-center gap-1.5">
                      <select
                        disabled={!m.next_match_temp_id}
                        value={m.next_match_slot ?? ""}
                        onChange={(e) =>
                          updateMatch(idx, {
                            next_match_slot: (e.target.value || null) as BracketSlot | null,
                          })
                        }
                        className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs disabled:opacity-40"
                      >
                        <option value="">Slot</option>
                        <option value="A">Slot A</option>
                        <option value="B">Slot B</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => removeMatch(m.temp_id)}
                        className="p-1.5 text-zinc-500 hover:text-red-400"
                        aria-label="Hapus match"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Save Button */}
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="w-full py-4 rounded-2xl font-black text-base bg-emerald-500 hover:bg-emerald-400 text-zinc-950 disabled:opacity-50 flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Menyimpan Bagan ke Supabase...
                </>
              ) : (
                "Simpan Bagan ke Supabase & Aktifkan Match 1"
              )}
            </button>
          </div>
        )}

        {/* Confirm Delete Modal */}
        {confirmDeleteOpen && (
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="del-bracket-title"
            onClick={() => !deleting && setConfirmDeleteOpen(false)}
            className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-red-500/50 p-5 space-y-4 shadow-2xl"
            >
              <h2 id="del-bracket-title" className="text-base font-black text-red-300">
                Hapus Semua Data Bagan?
              </h2>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Seluruh tim dan pertandingan yang tersimpan di Supabase akan dihapus agar Anda bisa memasukkan bagan baru. Logo sponsor dan template menit tetap tersimpan.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmDeleteOpen(false)}
                  className="min-h-[44px] rounded-xl bg-zinc-800 text-xs font-bold text-zinc-200 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDeleteTournament}
                  className="min-h-[44px] rounded-xl bg-red-600 hover:bg-red-500 text-xs font-black text-white cursor-pointer disabled:opacity-50"
                >
                  {deleting ? "Menghapus..." : "Ya, Hapus Semua"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

