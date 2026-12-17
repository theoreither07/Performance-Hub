import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/api/get-user";
import { loadFh } from "@/lib/fh/sync";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  return NextResponse.json(await loadFh(user.id));
}
