import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const ALL_ROLES = [
  "owner",
  "super_admin",
  "admin",
  "manager",
  "supervisor",
  "staff",
  "warehouse",
  "finishing",
  "marketer",
  "host_live",
] as const;

const ALL_APPS = ["warehouse", "finance", "control", "sales"] as const;

const createSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  full_name: z.string().trim().min(2).max(100),
  role: z.enum(ALL_ROLES),
  position_title: z.string().trim().max(100).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  employee_code: z.string().trim().max(40).optional().nullable(),
  branch_id: z.string().uuid().optional().nullable(),
  department_id: z.string().uuid().optional().nullable(),
  role_ids: z.array(z.string().uuid()).optional(),
  app_keys: z.array(z.enum(ALL_APPS)).optional(),
});

const updateSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(["update", "reset_password"]).optional(),
  full_name: z.string().trim().min(2).max(100).optional(),
  role: z.enum(ALL_ROLES).optional(),
  is_active: z.boolean().optional(),
  position_title: z.string().trim().max(100).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  employee_code: z.string().trim().max(40).optional().nullable(),
  branch_id: z.string().uuid().optional().nullable(),
  department_id: z.string().uuid().optional().nullable(),
  role_ids: z.array(z.string().uuid()).optional(),
  app_keys: z.array(z.enum(ALL_APPS)).optional(),
});

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("users:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const page = Math.max(1, Number(searchParams.get("page") ?? 1));
  const pageSize = Math.min(100, Math.max(10, Number(searchParams.get("pageSize") ?? 25)));
  const search = (searchParams.get("search") ?? "").trim();
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const admin = createAdminClient();

  let profileQuery = admin
    .from("profiles")
    .select(
      "id, full_name, role, is_active, organization_id, branch_id, department_id, position_title, phone, employee_code, created_at, updated_at",
      { count: "exact" }
    )
    .order("created_at", { ascending: false })
    .range(from, to);

  if (search) {
    profileQuery = profileQuery.or(
      `full_name.ilike.%${search}%,phone.ilike.%${search}%,employee_code.ilike.%${search}%`
    );
  }

  const [usersRes, userRolesRes, appAccessRes, authListRes] = await Promise.all([
    profileQuery,
    admin.from("user_roles").select("user_id, role_id"),
    admin.from("user_app_access").select("user_id, app_key, has_access"),
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);

  if (usersRes.error) {
    return NextResponse.json({ error: usersRes.error.message }, { status: 500 });
  }

  const authMap = new Map(
    (authListRes.data?.users ?? []).map((au) => [
      au.id,
      { email: au.email ?? null, last_sign_in_at: au.last_sign_in_at ?? null },
    ])
  );

  const enrichedUsers = (usersRes.data ?? []).map((u) => {
    const authInfo = authMap.get(u.id);
    return {
      ...u,
      email: authInfo?.email ?? null,
      last_sign_in_at: authInfo?.last_sign_in_at ?? null,
    };
  });

  return NextResponse.json({
    users: enrichedUsers,
    total: usersRes.count ?? enrichedUsers.length,
    page,
    pageSize,
    userRoles: userRolesRes.error ? [] : userRolesRes.data ?? [],
    userAppAccess: appAccessRes.error ? [] : appAccessRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("users:manage") || !["owner", "super_admin"].includes(ctx.profile.role)) {
    return NextResponse.json(
      { error: "Hanya Owner / Super Admin yang dapat membuat akun baru" },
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

    await admin
      .from("profiles")
      .update({
        full_name: parsed.data.full_name,
        role: parsed.data.role,
        organization_id: ctx.profile.organization_id ?? null,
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
      await admin.from("user_app_access").upsert(
        ALL_APPS.map((app_key) => ({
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
  if (!ctx.permissions.includes("users:manage") || !["owner", "super_admin"].includes(ctx.profile.role)) {
    return NextResponse.json(
      { error: "Hanya Owner / Super Admin yang dapat mengubah user & hak akses" },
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

  if (parsed.data.action === "reset_password") {
    const { data: authUserRes, error: authErr } = await admin.auth.admin.getUserById(
      parsed.data.id
    );
    if (authErr || !authUserRes.user?.email) {
      return NextResponse.json(
        { error: authErr?.message ?? "Email user tidak ditemukan di Supabase Auth" },
        { status: 404 }
      );
    }

    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: "recovery",
      email: authUserRes.user.email,
    });

    if (linkErr) {
      return NextResponse.json({ error: linkErr.message }, { status: 400 });
    }

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "control",
      action: "USER_PASSWORD_RESET_LINK_GENERATED",
      entityType: "profiles",
      entityId: parsed.data.id,
      metadata: { email: authUserRes.user.email },
    });

    return NextResponse.json({
      success: true,
      recovery_link: linkData?.properties?.action_link ?? null,
      email: authUserRes.user.email,
    });
  }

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
    await admin.from("user_app_access").upsert(
      ALL_APPS.map((app_key) => ({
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
