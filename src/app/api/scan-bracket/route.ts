import { NextResponse } from "next/server";
import { normalizeScannedBracket } from "@/lib/bracket";

const GEMINI_MODEL = "gemini-2.5-flash";

const SYSTEM_PROMPT = `You are a futsal tournament bracket parser.
Analyze the uploaded tournament bracket image and extract all teams and matches into strict JSON.

Return ONLY a JSON object with this exact shape:
{
  "teams": [
    { "temp_id": "T1", "name": "Full Team Name", "short_name": "FTN", "color": "#ef4444" }
  ],
  "matches": [
    {
      "temp_id": "M1",
      "round": 1,
      "match_number": 1,
      "label": "Quarterfinal 1",
      "team_a_temp_id": "T1",
      "team_b_temp_id": "T2",
      "next_match_temp_id": "M5",
      "next_match_slot": "A"
    }
  ]
}

Rules:
- Assign unique temp_id strings: T1, T2... for teams and M1, M2... for matches.
- round starts at 1 for the earliest visible round and increments toward the Final.
- For later rounds whose teams are not yet decided, set team_a_temp_id and/or team_b_temp_id to null.
- Link every non-final match to its next_match_temp_id with next_match_slot "A" (top/left slot) or "B" (bottom/right slot).
- For the Final match, set next_match_temp_id and next_match_slot to null.
- Assign distinct hex colors (#RRGGBB) to teams.`;

export async function POST(request: Request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "GEMINI_API_KEY belum diset di environment server (.env.local)." },
      { status: 500 }
    );
  }

  let body: { imageBase64?: string; mimeType?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON tidak valid." }, { status: 400 });
  }

  const { imageBase64, mimeType } = body;
  if (!imageBase64 || !mimeType || !mimeType.startsWith("image/")) {
    return NextResponse.json(
      { error: "File gambar (imageBase64 & mimeType) wajib diisi." },
      { status: 400 }
    );
  }

  // Strip data URL prefix if present
  const pureBase64 = imageBase64.includes(",")
    ? imageBase64.split(",")[1]
    : imageBase64;

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: SYSTEM_PROMPT },
              {
                inlineData: {
                  mimeType,
                  data: pureBase64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Gemini API error (${res.status}): ${errText.slice(0, 300)}` },
        { status: 502 }
      );
    }

    const payload = await res.json();
    const rawText: string | undefined =
      payload?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!rawText) {
      return NextResponse.json(
        { error: "Gemini tidak mengembalikan data JSON." },
        { status: 502 }
      );
    }

    const parsed = JSON.parse(rawText);
    const bracket = normalizeScannedBracket(parsed);
    return NextResponse.json({ bracket });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal memproses gambar.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

