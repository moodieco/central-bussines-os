import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const createSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  full_name: z.string().trim().min(2).max(100),
  role: z.enum(["owner", "admin", "warehouse", "finishing", "marketer"]),
  position_title: z.string().trim().max(100).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  employee_code: z.string().trim().max(40).optional().nullable(),
  branch_id: z.string().uuid().optional().nullable(),
  department_id: z.string().uuid().optional().nullable(),
  role_ids: z.array(z.string().uuid()).optional(),
  app_keys: z.array(z.enum(["warehouse", "finance", "control"])).optional(),
});

const updateSchema = z.object({
  id: z.string().uuid(),
  full_name: z.string().trim().min(2).max(100).optional(),
  role: z
    .enum(["owner", "admin", "warehouse", "finishing", "marketer"])
    .optional(),
  is_active: z.boolean().optional(),
  position_title: z.string().trim().max(100).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  employee_code: z.string().trim().max(40).optional().nullable(),
  branch_id: z.string().uuid().optional().nullable(),
  department_id: z.string().uuid().optional().nullable(),
  role_ids: z.array(z.string().uuid()).optional(),
  app_keys: z.array(z.enum(["warehouse", "finance", "control"])).optional(),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("users:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const admin = createAdminClient();
  const [usersRes, userRolesRes, appAccessRes] = await Promise.all([
    admin
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: false }),
    admin.from("user_roles").select("user_id, role_id"),
    admin.from("user_app_access").select("user_id, app_key, has_access"),
  ]);

  if (usersRes.error) {
    return NextResponse.json({ error: usersRes.error.message }, { status: 500 });
  }

  return NextResponse.json({
    users: usersRes.data ?? [],
    userRoles: userRolesRes.error ? [] : userRolesRes.data ?? [],
    userAppAccess: appAccessRes.error ? [] : appAccessRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("users:manage") || ctx.profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat membuat akun baru" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data user tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: {
        full_name: parsed.data.full_name,
        role: parsed.data.role,
      },
    });

    if (error || !data.user) {
      return NextResponse.json(
        { error: error?.message ?? "Gagal membuat user" },
        { status: 400 }
      );
    }

    const userId = data.user.id;

    // Update extended profile fields (ignore if migration not run)
    await admin
      .from("profiles")
      .update({
        full_name: parsed.data.full_name,
        role: parsed.data.role,
        position_title: parsed.data.position_title ?? null,
        phone: parsed.data.phone ?? null,
        employee_code: parsed.data.employee_code ?? null,
        branch_id: parsed.data.branch_id ?? null,
        department_id: parsed.data.department_id ?? null,
      })
      .eq("id", userId);

    if (parsed.data.role_ids && parsed.data.role_ids.length > 0) {
      await admin.from("user_roles").insert(
        parsed.data.role_ids.map((role_id) => ({
          user_id: userId,
          role_id,
          assigned_by: ctx.profile.id,
        }))
      );
    }

    if (parsed.data.app_keys) {
      const allApps = ["warehouse", "finance", "control"] as const;
      await admin.from("user_app_access").upsert(
        allApps.map((app_key) => ({
          user_id: userId,
          app_key,
          has_access: parsed.data.app_keys!.includes(app_key),
          updated_by: ctx.profile.id,
        })),
        { onConflict: "user_id,app_key" }
      );
    }

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "control",
      action: "USER_CREATED",
      entityType: "profiles",
      entityId: userId,
      metadata: {
        role: parsed.data.role,
        full_name: parsed.data.full_name,
        app_keys: parsed.data.app_keys,
      },
    });

    return NextResponse.json({ user: data.user }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Gagal membuat user baru",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("users:manage") || ctx.profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat mengubah user & hak akses" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data update tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const profilePatch: Record<string, unknown> = {};
  if (parsed.data.full_name !== undefined) profilePatch.full_name = parsed.data.full_name;
  if (parsed.data.role !== undefined) profilePatch.role = parsed.data.role;
  if (parsed.data.is_active !== undefined) profilePatch.is_active = parsed.data.is_active;
  if (parsed.data.position_title !== undefined) profilePatch.position_title = parsed.data.position_title;
  if (parsed.data.phone !== undefined) profilePatch.phone = parsed.data.phone;
  if (parsed.data.employee_code !== undefined) profilePatch.employee_code = parsed.data.employee_code;
  if (parsed.data.branch_id !== undefined) profilePatch.branch_id = parsed.data.branch_id;
  if (parsed.data.department_id !== undefined) profilePatch.department_id = parsed.data.department_id;

  if (Object.keys(profilePatch).length > 0) {
    const { error } = await admin
      .from("profiles")
      .update(profilePatch)
      .eq("id", parsed.data.id);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  if (parsed.data.role_ids !== undefined) {
    await admin.from("user_roles").delete().eq("user_id", parsed.data.id);
    if (parsed.data.role_ids.length > 0) {
      await admin.from("user_roles").insert(
        parsed.data.role_ids.map((role_id) => ({
          user_id: parsed.data.id,
          role_id,
          assigned_by: ctx.profile.id,
        }))
      );
    }
  }

  if (parsed.data.app_keys !== undefined) {
    const allApps = ["warehouse", "finance", "control"] as const;
    await admin.from("user_app_access").upsert(
      allApps.map((app_key) => ({
        user_id: parsed.data.id,
        app_key,
        has_access: parsed.data.app_keys!.includes(app_key),
        updated_by: ctx.profile.id,
      })),
      { onConflict: "user_id,app_key" }
    );
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "control",
    action: "USER_UPDATED",
    entityType: "profiles",
    entityId: parsed.data.id,
    metadata: parsed.data,
  });

  return NextResponse.json({ success: true });
}
