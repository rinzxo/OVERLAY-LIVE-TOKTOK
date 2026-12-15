import Link from "next/link";
import { Gamepad2, ScanLine, Tv2 } from "lucide-react";

export default function HomePage() {
  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center p-6">
      <div className="max-w-lg w-full space-y-6">
        <div className="text-center space-y-2">
          <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold tracking-wider uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            TikTok LIVE 9:16 • Supabase Realtime
          </span>
          <h1 className="text-3xl font-black tracking-tight">
            Futsal Live Studio
          </h1>
          <p className="text-sm text-zinc-400">
            Scan bagan turnamen dengan AI, kontrol skor dari HP, dan tampilkan
            overlay transparan 9:16 di TikTok LIVE Studio.
          </p>
        </div>

        <div className="grid gap-3">
          <Link
            href="/admin"
            className="flex items-center gap-4 p-4 rounded-2xl bg-zinc-900 border border-zinc-800 hover:border-emerald-500/50 transition"
          >
            <div className="p-3 rounded-xl bg-emerald-500/15 text-emerald-400">
              <Gamepad2 className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-bold text-base">Admin Controller (/admin)</h2>
              <p className="text-xs text-zinc-400">
                Kontrol skor, timer, kartu kuning/merah, dan Finish Match dari HP.
              </p>
            </div>
          </Link>

          <Link
            href="/admin/import"
            className="flex items-center gap-4 p-4 rounded-2xl bg-zinc-900 border border-zinc-800 hover:border-sky-500/50 transition"
          >
            <div className="p-3 rounded-xl bg-sky-500/15 text-sky-400">
              <ScanLine className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-bold text-base">
                AI Bracket Scanner (/admin/import)
              </h2>
              <p className="text-xs text-zinc-400">
                Upload gambar bagan turnamen, ekstrak via Gemini Vision, edit & simpan.
              </p>
            </div>
          </Link>

          <Link
            href="/overlay"
            className="flex items-center gap-4 p-4 rounded-2xl bg-zinc-900 border border-zinc-800 hover:border-amber-500/50 transition"
          >
            <div className="p-3 rounded-xl bg-amber-500/15 text-amber-400">
              <Tv2 className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-bold text-base">
                Transparent Live Overlay (/overlay)
              </h2>
              <p className="text-xs text-zinc-400">
                URL Browser Source transparan 9:16 untuk TikTok LIVE Studio / OBS.
              </p>
            </div>
          </Link>
        </div>
      </div>
    </main>
  );
}

