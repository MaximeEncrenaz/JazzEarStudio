import { prisma } from "./db/prisma";

export async function audit(action: string, userId: string | null, details?: Record<string, unknown>) {
  try {
    await prisma.auditLog.create({
      data: { action, userId, details: details ? JSON.stringify(details) : null },
    });
  } catch (err) {
    console.warn("[audit] écriture impossible :", err);
  }
}
