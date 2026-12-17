import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const DEFAULT_ROLE_ORDER: Record<string, number> = {
  owner: 1,
  super_manager: 2,
  super_admin: 2,
  admin: 3,
  finance: 4,
  manager_warehouse: 5,
  manager_production: 6,
  marketer: 7,
  staff_warehouse: 8,
  staff_production: 9,
  host_live: 10,
};

function slugifyRoleCode(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);
}

const roleSchema = z.object({
  id: z.string().uuid().optional(),
  code: z
    .string()
    .trim()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9_]+$/)
    .optional(),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(250).optional().nullable(),
  is_active: z.boolean().optional(),
  permissions: z
    .array(
      z.object({
        app_key: z.enum(["warehouse", "finance", "production", "payroll", "control"]),
        permission: z.string().min(2),
        can_approve: z.boolean().default(false),
      })
    )
    .default([]),
});

const reorderSchema = z.object({
  action: z.literal("reorder"),
  orders: z.array(
    z.object({
      id: z.string().uuid(),
      hierarchy_level: z.number().int().min(1).max(999),
    })
  ),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !ctx.permissions.includes("roles:manage") &&
    !ctx.permissions.includes("users:manage")
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const admin = createAdminClient();
  let res = await admin
    .from("roles")
    .select(
      "id, code, name, description, hierarchy_level, is_system, is_active, role_permissions ( id, app_key, permission, can_approve )"
    )
    .order("hierarchy_level", { ascending: true })
    .order("name", { ascending: true });

  if (res.error && res.error.message.includes("hierarchy_level")) {
    const fallback = await admin
      .from("roles")
      .select(
        "id, code, name, description, is_system, is_active, role_permissions ( id, app_key, permission, can_approve )"
      )
      .order("name", { ascending: true });
    if (fallback.error) {
      return NextResponse.json({ error: fallback.error.message }, { status: 500 });
    }
    const sorted = [...(fallback.data ?? [])]
      .filter((r) => !["warehouse", "finishing", "super_admin", "manager", "supervisor", "staff"].includes(r.code))
      .sort((a, b) => (DEFAULT_ROLE_ORDER[a.code] ?? 50) - (DEFAULT_ROLE_ORDER[b.code] ?? 50));
    return NextResponse.json({ roles: sorted });
  }

  if (res.error) {
    return NextResponse.json({ error: res.error.message }, { status: 500 });
  }

  const filtered = (res.data ?? [])
    .filter((r) => !["warehouse", "finishing", "super_admin", "manager", "supervisor", "staff"].includes(r.code))
    .sort((a, b) => {
      const ha = a.hierarchy_level ?? DEFAULT_ROLE_ORDER[a.code] ?? 50;
      const hb = b.hierarchy_level ?? DEFAULT_ROLE_ORDER[b.code] ?? 50;
      if (ha !== hb) return ha - hb;
      return a.name.localeCompare(b.name);
    });

  return NextResponse.json({ roles: filtered });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !ctx.permissions.includes("roles:manage") ||
    !["owner", "super_manager", "super_admin"].includes(ctx.profile.role)
  ) {
    return NextResponse.json(
      { error: "Hanya Owner atau Super Manager yang dapat menambah role" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = roleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data role tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const generatedCode = parsed.data.code || slugifyRoleCode(parsed.data.name);
  if (generatedCode.length < 2) {
    return NextResponse.json(
      { error: "Nama role minimal 2 karakter alfanumerik" },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: existingRoles } = await admin
    .from("roles")
    .select("hierarchy_level");
  const maxLevel = (existingRoles ?? []).reduce(
    (m, r) => Math.max(m, Number((r as { hierarchy_level?: number }).hierarchy_level ?? 10)),
    10
  );

  let insertRes = await admin
    .from("roles")
    .insert({
      code: generatedCode,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      hierarchy_level: maxLevel + 1,
      is_system: false,
      is_active: parsed.data.is_active ?? true,
    })
    .select("*")
    .single();

  if (insertRes.error && insertRes.error.message.includes("hierarchy_level")) {
    insertRes = await admin
      .from("roles")
      .insert({
        code: generatedCode,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        is_system: false,
        is_active: parsed.data.is_active ?? true,
      })
      .select("*")
      .single();
  }

  if (insertRes.error || !insertRes.data) {
    return NextResponse.json(
      { error: insertRes.error?.message ?? "Gagal membuat role" },
      { status: 400 }
    );
  }

  const role = insertRes.data;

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

  return NextResponse.json({ role: { ...role, role_permissions: [] } }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !ctx.permissions.includes("roles:manage") ||
    !["owner", "super_manager", "super_admin"].includes(ctx.profile.role)
  ) {
    return NextResponse.json(
      { error: "Hanya Owner atau Super Manager yang dapat mengubah role" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const admin = createAdminClient();

  if (body?.action === "reorder") {
    const parsedOrder = reorderSchema.safeParse(body);
    if (!parsedOrder.success) {
      return NextResponse.json({ error: "Payload urutan role tidak valid" }, { status: 400 });
    }
    for (const item of parsedOrder.data.orders) {
      await admin
        .from("roles")
        .update({ hierarchy_level: item.hierarchy_level })
        .eq("id", item.id);
    }
    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "control",
      action: "ROLES_REORDERED",
      entityType: "roles",
      metadata: { count: parsedOrder.data.orders.length },
    });
    return NextResponse.json({ success: true });
  }

  const parsed = roleSchema.extend({ id: z.string().uuid() }).safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data role tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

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

export async function DELETE(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !ctx.permissions.includes("roles:manage") ||
    !["owner", "super_manager", "super_admin"].includes(ctx.profile.role)
  ) {
    return NextResponse.json(
      { error: "Hanya Owner atau Super Manager yang dapat menghapus role" },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Role ID wajib diisi" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: role } = await admin
    .from("roles")
    .select("id, code, name, is_system")
    .eq("id", id)
    .single();

  if (!role) {
    return NextResponse.json({ error: "Role tidak ditemukan" }, { status: 404 });
  }
  if (role.code === "owner") {
    return NextResponse.json({ error: "Role Owner tidak dapat dihapus" }, { status: 400 });
  }

  await admin.from("user_roles").delete().eq("role_id", id);
  await admin.from("role_permissions").delete().eq("role_id", id);
  const { error } = await admin.from("roles").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "control",
    action: "ROLE_DELETED",
    entityType: "roles",
    entityId: id,
    metadata: { code: role.code, name: role.name },
  });

  return NextResponse.json({ success: true });
}
