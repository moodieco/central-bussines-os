import { NextResponse } from "next/server";
import { getUserPlatformContext } from "@/lib/core/context";
import type { Permission, PlatformContext } from "@/types/domain";

export async function requireProductionApi(
  permission: Permission
): Promise<{ ctx: PlatformContext; error?: never } | { ctx?: never; error: NextResponse }> {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  const hasProdApp =
    ctx.profile.role === "owner" ||
    ctx.profile.role === "super_admin" ||
    ctx.accessibleApps.some((a) => a.key === "production");
  if (!hasProdApp || !ctx.permissions.includes(permission)) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { ctx };
}

export function generateDocNo(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randPart = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `${prefix}-${datePart}-${randPart}`;
}
