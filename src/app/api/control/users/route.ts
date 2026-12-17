import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const BUILTIN_ENUM_ROLES = new Set([
  "owner",
  "super_manager",
  "admin",
  "finance",
  "manager_warehouse",
  "manager_production",
  "marketer",
  "staff_warehouse",
  "staff_production",
  "host_live",
  "super_admin",
  "manager",
  "supervisor",
  "staff",
  "warehouse",
  "finishing",
]);

const ROLE_STRENGTH_ORDER: Record<string, number> = {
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
  manager: 50,
  supervisor: 51,
  staff: 52,
  warehouse: 53,
  finishing: 54,
};

const ALL_APPS = ["control", "finance", "payroll", "production", "warehouse"] as const;

const createSchema = z.object({
  employee_id: z.string().uuid("Wajib memilih karyawan dari Employee Master"),
  email: z.string().email(),
  password: z.string().min(6),
  role: z.string().trim().min(2).max(50).optional(),
  role_ids: z.array(z.string().uuid()).optional(),
  app_keys: z.array(z.enum(ALL_APPS)).optional(),
});

const updateSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(["update", "set_password"]).optional(),
  password: z.string().min(6).optional(),
  email: z.string().email().optional(),
  full_name: z.string().trim().min(2).max(100).optional(),
  role: z.string().trim().min(2).max(50).optional(),
  is_active: z.boolean().optional(),
  employee_code: z.string().trim().max(40).optional().nullable(),
  role_ids: z.array(z.string().uuid()).optional(),
  app_keys: z.array(z.enum(ALL_APPS)).optional(),
  permission_overrides: z
    .array(
      z.object({
        app_key: z.enum(ALL_APPS),
        permission: z.string().min(2),
        effect: z.enum(["ALLOW", "DENY"]),
      })
    )
    .optional(),
});

function isPrivilegedManager(role: string) {
  return role === "owner" || role === "super_manager" || role === "super_admin";
}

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
  const pageSize = Math.min(100, Math.max(10, Number(searchParams.get("pageSize") ?? 50)));
  const search = (searchParams.get("search") ?? "").trim().toLowerCase();

  const admin = createAdminClient();

  const [usersRes, userRolesRes, appAccessRes, overridesRes, employeesRes, authListRes] =
    await Promise.all([
      admin
        .from("profiles")
        .select("id, full_name, role, is_active, organization_id, employee_code, created_at, updated_at"),
      admin.from("user_roles").select("user_id, role_id"),
      admin.from("user_app_access").select("user_id, app_key, has_access"),
      admin.from("user_permission_overrides").select("user_id, app_key, permission, effect"),
      admin
        .from("employees")
        .select("id, employee_code, full_name, email, worker_type, profile_id, is_active")
        .eq("is_active", true)
        .order("full_name", { ascending: true }),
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

  const enrichedAll = (usersRes.data ?? [])
    .map((u) => {
      const authInfo = authMap.get(u.id);
      return {
        ...u,
        email: authInfo?.email ?? null,
        last_sign_in_at: authInfo?.last_sign_in_at ?? null,
      };
    })
    .filter((u) => {
      if (!search) return true;
      return (
        u.full_name.toLowerCase().includes(search) ||
        (u.email ?? "").toLowerCase().includes(search) ||
        (u.employee_code ?? "").toLowerCase().includes(search) ||
        u.role.toLowerCase().includes(search)
      );
    })
    .sort((a, b) => {
      const ra = ROLE_STRENGTH_ORDER[a.role] ?? 50;
      const rb = ROLE_STRENGTH_ORDER[b.role] ?? 50;
      if (ra !== rb) return ra - rb;
      return a.full_name.localeCompare(b.full_name);
    });

  const from = (page - 1) * pageSize;
  const pagedUsers = enrichedAll.slice(from, from + pageSize);

  return NextResponse.json({
    users: pagedUsers,
    total: enrichedAll.length,
    page,
    pageSize,
    userRoles: userRolesRes.error ? [] : userRolesRes.data ?? [],
    userAppAccess: appAccessRes.error ? [] : appAccessRes.data ?? [],
    userPermissionOverrides: overridesRes.error ? [] : overridesRes.data ?? [],
    employees: employeesRes.error ? [] : employeesRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("users:manage") || !isPrivilegedManager(ctx.profile.role)) {
    return NextResponse.json(
      { error: "Hanya Owner / Super Manager yang dapat membuat akun baru" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data user tidak valid (pilih karyawan & isi email/password)", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const admin = createAdminClient();
    const { data: emp, error: empErr } = await admin
      .from("employees")
      .select("id, full_name, employee_code, worker_type, profile_id, is_active")
      .eq("id", parsed.data.employee_id)
      .single();

    if (empErr || !emp || !emp.is_active) {
      return NextResponse.json(
        { error: "Karyawan tidak ditemukan atau tidak aktif di Employee Master." },
        { status: 400 }
      );
    }
    if (emp.profile_id) {
      return NextResponse.json(
        { error: `Karyawan ${emp.full_name} sudah memiliki akun login aktif.` },
        { status: 409 }
      );
    }

    const rawRole = parsed.data.role ?? emp.worker_type;
    const assignedRole = BUILTIN_ENUM_ROLES.has(rawRole) ? rawRole : "staff_warehouse";

    const { data, error } = await admin.auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: {
        full_name: emp.full_name,
        role: assignedRole,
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
        full_name: emp.full_name,
        role: assignedRole,
        organization_id: ctx.profile.organization_id ?? null,
        employee_code: emp.employee_code,
      })
      .eq("id", userId);

    await admin
      .from("employees")
      .update({
        profile_id: userId,
        email: parsed.data.email,
        updated_at: new Date().toISOString(),
      })
      .eq("id", emp.id);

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
        employee_id: emp.id,
        employee_code: emp.employee_code,
        role: assignedRole,
        full_name: emp.full_name,
      },
    });

    return NextResponse.json({ user: data.user }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Gagal membuat user baru",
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
  if (!ctx.permissions.includes("users:manage") || !isPrivilegedManager(ctx.profile.role)) {
    return NextResponse.json(
      { error: "Hanya Owner / Super Manager yang dapat mengubah user & hak akses" },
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

  if (parsed.data.action === "set_password") {
    if (!parsed.data.password || parsed.data.password.length < 6) {
      return NextResponse.json(
        { error: "Password baru minimal 6 karakter." },
        { status: 400 }
      );
    }

    const { error: updErr } = await admin.auth.admin.updateUserById(parsed.data.id, {
      password: parsed.data.password,
    });
    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 400 });
    }

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "control",
      action: "USER_PASSWORD_UPDATED_DIRECT",
      entityType: "profiles",
      entityId: parsed.data.id,
      metadata: { updated_by: ctx.profile.id },
    });

    return NextResponse.json({ success: true });
  }

  // Update Auth email if changed
  if (parsed.data.email) {
    const { error: authUpdErr } = await admin.auth.admin.updateUserById(parsed.data.id, {
      email: parsed.data.email,
      email_confirm: true,
    });
    if (authUpdErr) {
      return NextResponse.json({ error: authUpdErr.message }, { status: 400 });
    }
  }

  const profilePatch: Record<string, unknown> = {};
  if (parsed.data.full_name !== undefined) profilePatch.full_name = parsed.data.full_name;
  if (parsed.data.role !== undefined && BUILTIN_ENUM_ROLES.has(parsed.data.role)) {
    profilePatch.role = parsed.data.role;
  }
  if (parsed.data.is_active !== undefined) profilePatch.is_active = parsed.data.is_active;
  if (parsed.data.employee_code !== undefined) profilePatch.employee_code = parsed.data.employee_code;

  if (Object.keys(profilePatch).length > 0) {
    const { error } = await admin
      .from("profiles")
      .update(profilePatch)
      .eq("id", parsed.data.id);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  // Auto-sync email & role to Employee Master
  const empPatch: Record<string, unknown> = {};
  if (parsed.data.email !== undefined) empPatch.email = parsed.data.email;
  if (parsed.data.role !== undefined) {
    empPatch.worker_type = parsed.data.role;
    empPatch.role_name = parsed.data.role;
  }
  if (parsed.data.is_active !== undefined) empPatch.is_active = parsed.data.is_active;

  if (Object.keys(empPatch).length > 0) {
    empPatch.updated_at = new Date().toISOString();
    let empRes = await admin
      .from("employees")
      .update(empPatch)
      .eq("profile_id", parsed.data.id);
    if (empRes.error && empRes.error.message.includes("role_name")) {
      const { role_name: _rn, ...fallbackEmp } = empPatch;
      await admin.from("employees").update(fallbackEmp).eq("profile_id", parsed.data.id);
    }
    if (parsed.data.employee_code) {
      let byCode = await admin
        .from("employees")
        .update(empPatch)
        .eq("employee_code", parsed.data.employee_code);
      if (byCode.error && byCode.error.message.includes("role_name")) {
        const { role_name: _rn, ...fallbackEmp } = empPatch;
        await admin.from("employees").update(fallbackEmp).eq("employee_code", parsed.data.employee_code);
      }
    }
  }

  // Sync user_roles if custom/matched role code exists in roles table
  if (parsed.data.role !== undefined) {
    const { data: roleRow } = await admin
      .from("roles")
      .select("id")
      .eq("code", parsed.data.role)
      .maybeSingle();
    if (roleRow?.id) {
      await admin.from("user_roles").delete().eq("user_id", parsed.data.id);
      await admin.from("user_roles").insert({
        user_id: parsed.data.id,
        role_id: roleRow.id,
        assigned_by: ctx.profile.id,
      });
    }
  } else if (parsed.data.role_ids !== undefined) {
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

  if (parsed.data.permission_overrides !== undefined) {
    const delRes = await admin.from("user_permission_overrides").delete().eq("user_id", parsed.data.id);
    if (delRes.error) {
      return NextResponse.json(
        { error: `Gagal mereset permission individual: ${delRes.error.message}` },
        { status: 500 }
      );
    }
    if (parsed.data.permission_overrides.length > 0) {
      const insRes = await admin.from("user_permission_overrides").insert(
        parsed.data.permission_overrides.map((ov) => ({
          user_id: parsed.data.id,
          app_key: ov.app_key,
          permission: ov.permission,
          effect: ov.effect,
          updated_by: ctx.profile.id,
          updated_at: new Date().toISOString(),
        }))
      );
      if (insRes.error) {
        return NextResponse.json(
          { error: `Gagal menyimpan permission individual: ${insRes.error.message}` },
          { status: 500 }
        );
      }
    }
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
