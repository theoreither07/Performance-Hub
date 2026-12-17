import { prisma } from "@/lib/db/prisma";
import { auth } from "@/auth";

// Liefert den aktuell eingeloggten User aus der DB.
// Throws wenn nicht eingeloggt — der Middleware-Guard sorgt aber dafuer
// dass diese Funktion nur in Auth-protected Routes erreicht wird.
export async function getCurrentUser() {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) {
    throw new Error("Not authenticated");
  }
  const user = await prisma.user.upsert({
    where: { email },
    update: { name: session.user?.name ?? undefined, image: session.user?.image ?? undefined },
    create: { email, name: session.user?.name ?? null, image: session.user?.image ?? null },
  });
  return user;
}

/**
 * Wie getCurrentUser, aber ohne Exception: gibt den eingeloggten User zurueck
 * oder null. Fuer Flows wie den Google-OAuth-Callback, die auch dann noch den
 * User bestimmen muessen, wenn beim Rueck-Redirect (anderer Host/Domain) das
 * Session-Cookie nicht mitgeschickt wird.
 */
export async function getCurrentUserOrNull() {
  try {
    const session = await auth();
    const email = session?.user?.email;
    if (!email) return null;
    return await prisma.user.upsert({
      where: { email },
      update: { name: session.user?.name ?? undefined, image: session.user?.image ?? undefined },
      create: { email, name: session.user?.name ?? null, image: session.user?.image ?? null },
    });
  } catch {
    return null;
  }
}

/**
 * Robustheits-Helfer fuer Server-Flows ohne verlaessliche Session (OAuth-Callback):
 * bevorzugt die Session, faellt sonst auf eine explizit uebergebene userId und
 * zuletzt auf den einzigen vorhandenen User zurueck (Single-User-Dashboard).
 */
export async function resolveUser(fallbackUserId?: string | null) {
  const sessionUser = await getCurrentUserOrNull();
  if (sessionUser) return sessionUser;

  if (fallbackUserId) {
    const byId = await prisma.user.findUnique({ where: { id: fallbackUserId } });
    if (byId) return byId;
  }

  const users = await prisma.user.findMany({ take: 2 });
  if (users.length === 1) return users[0];

  throw new Error("Not authenticated");
}
