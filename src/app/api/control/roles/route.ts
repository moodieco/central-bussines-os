import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const roleSchema = z.object({
  id: z.string().uuid().optional(),
  code: z
    .string()
    .trim()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9_]+$/),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(250).optional().nullable(),
  is_active: z.boolean().optional(),
  permissions: z.array(
    z.object({
      app_key: z.enum(["warehouse", "finance", "control", "sales"]),
      permission: z.string().min(2),
      can_approve: z.boolean().default(false),
    })
  ),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("roles:manage") && !ctx.permissions.includes("users:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("roles")
    .select("id, code, name, description, is_system, is_active, role_permissions ( id, app_key, permission, can_approve )")
    .order("is_system", { ascending: false })
    .order("name", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ roles: data ?? [] });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("roles:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = roleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data role tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: role, error } = await admin
    .from("roles")
    .insert({
      code: parsed.data.code,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      is_system: false,
      is_active: parsed.data.is_active ?? true,
    })
    .select("*")
    .single();

  if (error || !role) {
    return NextResponse.json(
      { error: error?.message ?? "Gagal membuat role" },
      { status: 400 }
    );
  }

  if (parsed.data.permissions.length > 0) {
    await admin.from("role_permissions").insert(
      parsed.data.permissions.map((p) => ({
        role_id: role.id,
        app_key: p.app_key,
        permission: p.permission,
        can_approve: p.can_approve,
      }))
    );
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "control",
    action: "ROLE_CREATED",
    entityType: "roles",
    entityId: role.id,
    metadata: { code: role.code, name: role.name, count: parsed.data.permissions.length },
  });

  return NextResponse.json({ role }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("roles:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = roleSchema.extend({ id: z.string().uuid() }).safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data role tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("roles")
    .update({
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      is_active: parsed.data.is_active ?? true,
    })
    .eq("id", parsed.data.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await admin.from("role_permissions").delete().eq("role_id", parsed.data.id);
  if (parsed.data.permissions.length > 0) {
    await admin.from("role_permissions").insert(
      parsed.data.permissions.map((p) => ({
        role_id: parsed.data.id,
        app_key: p.app_key,
        permission: p.permission,
        can_approve: p.can_approve,
      }))
    );
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "control",
    action: "ROLE_PERMISSIONS_UPDATED",
    entityType: "roles",
    entityId: parsed.data.id,
    metadata: { code: parsed.data.code, count: parsed.data.permissions.length },
  });

  return NextResponse.json({ success: true });
}
