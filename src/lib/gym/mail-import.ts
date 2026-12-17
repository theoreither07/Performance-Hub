/**
 * Gmail-Auto-Import fuer Alpha-Progression-Exporte.
 *
 * Alpha Progression hat keine API und keine Web-App (Stand 2026-07: nur
 * CSV-Export via Share-Sheet). Workflow: User teilt den Export in der App
 * per Gmail an sich selbst — diese Funktion sucht in den verbundenen
 * Gmail-Konten nach CSV-Anhaengen der letzten 14 Tage, parst jeden mit dem
 * toleranten Alpha-Parser (fremde CSVs fallen dort strukturell durch) und
 * importiert die Treffer. Idempotent, darf beliebig oft laufen.
 */
import { prisma } from "@/lib/db/prisma";
import {
  getAccessToken,
  gmailMessagesList,
  gmailMessageGet,
  gmailAttachmentGet,
  type GmailMessagePart,
} from "@/lib/api/google-fetch";
import { parseAlphaExport } from "./parse-alpha";
import { importParsedSets } from "./import-sets";

export interface MailImportResult {
  messagesChecked: number;
  attachmentsChecked: number;
  imported: number;
  days: number;
  files: string[];
  warnings: string[];
}

function collectCsvParts(part: GmailMessagePart | undefined, out: GmailMessagePart[]): void {
  if (!part) return;
  const isCsv =
    (part.filename && /\.csv$/i.test(part.filename)) ||
    part.mimeType === "text/csv" ||
    part.mimeType === "application/csv";
  if (isCsv && part.body?.attachmentId) out.push(part);
  for (const p of part.parts ?? []) collectCsvParts(p, out);
}

export async function importAlphaExportsFromGmail(): Promise<MailImportResult> {
  const result: MailImportResult = {
    messagesChecked: 0, attachmentsChecked: 0, imported: 0, days: 0, files: [], warnings: [],
  };

  const accounts = await prisma.googleAccount.findMany({ where: { refreshToken: { not: "" } } });
  if (accounts.length === 0) {
    result.warnings.push("Kein Google-Konto verbunden.");
    return result;
  }

  const allDates = new Set<string>();

  for (const acc of accounts) {
    try {
      const accessToken = await getAccessToken(acc.refreshToken);
      const list = await gmailMessagesList(accessToken, {
        q: "has:attachment filename:csv newer_than:14d",
        maxResults: 20,
      });
      const ids = (list.messages ?? []).map((m) => m.id).filter(Boolean);
      result.messagesChecked += ids.length;

      for (const id of ids) {
        const msg = await gmailMessageGet(accessToken, id, "full");
        const csvParts: GmailMessagePart[] = [];
        collectCsvParts(msg.payload as GmailMessagePart | undefined, csvParts);

        for (const part of csvParts) {
          result.attachmentsChecked += 1;
          try {
            const att = await gmailAttachmentGet(accessToken, id, part.body!.attachmentId!);
            if (!att.data) continue;
            const text = Buffer.from(att.data, "base64url").toString("utf8");
            const parsed = parseAlphaExport(text);
            if (parsed.sets.length === 0) continue; // kein Alpha-Export (Parser lehnt Struktur ab)

            const summary = await importParsedSets(parsed.sets);
            result.imported += summary.imported;
            for (const s of parsed.sets) allDates.add(s.date);
            result.files.push(part.filename || `csv aus Mail ${id}`);
          } catch (err) {
            result.warnings.push(`Anhang ${part.filename ?? id}: ${(err as Error).message}`);
          }
        }
      }
    } catch (err) {
      result.warnings.push(`Konto ${acc.email}: ${(err as Error).message}`);
    }
  }

  result.days = allDates.size;
  return result;
}
