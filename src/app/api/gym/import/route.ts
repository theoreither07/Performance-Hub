/**
 * POST /api/gym/import — Alpha-Progression-CSV importieren.
 * Body: { csv: string }
 * Idempotent: loescht vor dem Insert alle StrengthSets der im Import
 * vorkommenden Tage (source alpha-progression) und schreibt neu.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/api/get-user";
import { parseAlphaExport } from "@/lib/gym/parse-alpha";
import { importParsedSets } from "@/lib/gym/import-sets";

export const dynamic = "force-dynamic";

const schema = z.object({ csv: z.string().min(10).max(5_000_000) });

export async function POST(req: Request) {
  await getCurrentUser();
  const { csv } = schema.parse(await req.json());

  const parsed = parseAlphaExport(csv);
  if (parsed.sets.length === 0) {
    return NextResponse.json(
      { error: parsed.warnings.join(" ") || "Keine Sätze im Export gefunden." },
      { status: 400 },
    );
  }

  const summary = await importParsedSets(parsed.sets);

  return NextResponse.json({
    ...summary,
    skipped: parsed.skipped,
    warnings: parsed.warnings,
  });
}
