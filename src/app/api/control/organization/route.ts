import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const orgUpdateSchema = z.object({
  type: z.literal("organization"),
  id: z.string().uuid(),
  name: z.string().trim().min(2),
  legal_name: z.string().trim().optional().nullable(),
  tax_id: z.string().trim().optional().nullable(),
  email: z.string().trim().optional().nullable(),
  phone: z.string().trim().optional().nullable(),
  address: z.string().trim().optional().nullable(),
  currency: z.string().trim().min(3).max(5),
  timezone: z.string().trim().min(3),
});

const branchCreateSchema = z.object({
  type: z.literal("branch"),
  organization_id: z.string().uuid(),
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(100),
  address: z.string().trim().optional().nullable(),
  phone: z.string().trim().optional().nullable(),
  is_headquarters: z.boolean().optional(),
});

const deptCreateSchema = z.object({
  type: z.literal("department"),
  organization_id: z.string().uuid(),
  branch_id: z.string().uuid().optional().nullable(),
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().optional().nullable(),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const [orgsRes, branchesRes, deptsRes] = await Promise.all([
    admin.from("organizations").select("*").order("created_at", { ascending: true }),
    admin.from("branches").select("*").order("is_headquarters", { ascending: false }).order("name"),
    admin.from("departments").select("*").order("name"),
  ]);

  return NextResponse.json({
    organizations: orgsRes.data ?? [],
    branches: branchesRes.data ?? [],
    departments: deptsRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("org:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const admin = createAdminClient();

  if (body?.type === "branch") {
    const parsed = branchCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Data cabang tidak valid" }, { status: 400 });
    }
    const { data, error } = await admin
      .from("branches")
      .insert({
        organization_id: parsed.data.organization_id,
        code: parsed.data.code.toUpperCase(),
        name: parsed.data.name,
        address: parsed.data.address ?? null,
        phone: parsed.data.phone ?? null,
        is_headquarters: parsed.data.is_headquarters ?? false,
      })
      .select("*")
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "control",
      action: "BRANCH_CREATED",
      entityType: "branches",
      entityId: data.id,
      metadata: { code: data.code, name: data.name },
    });

    return NextResponse.json({ branch: data }, { status: 201 });
  }

  if (body?.type === "department") {
    const parsed = deptCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Data departemen tidak valid" }, { status: 400 });
    }
    const { data, error } = await admin
      .from("departments")
      .insert({
        organization_id: parsed.data.organization_id,
        branch_id: parsed.data.branch_id ?? null,
        code: parsed.data.code.toUpperCase(),
        name: parsed.data.name,
        description: parsed.data.description ?? null,
      })
      .select("*")
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "control",
      action: "DEPARTMENT_CREATED",
      entityType: "departments",
      entityId: data.id,
      metadata: { code: data.code, name: data.name },
    });

    return NextResponse.json({ department: data }, { status: 201 });
  }

  return NextResponse.json({ error: "Tipe tidak dikenal" }, { status: 400 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("org:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = orgUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data organisasi tidak valid" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("organizations")
    .update({
      name: parsed.data.name,
      legal_name: parsed.data.legal_name ?? null,
      tax_id: parsed.data.tax_id ?? null,
      email: parsed.data.email ?? null,
      phone: parsed.data.phone ?? null,
      address: parsed.data.address ?? null,
      currency: parsed.data.currency,
      timezone: parsed.data.timezone,
      updated_at: new Date().toISOString(),
    })
    .eq("id", parsed.data.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "control",
    action: "ORGANIZATION_UPDATED",
    entityType: "organizations",
    entityId: parsed.data.id,
    metadata: { name: parsed.data.name },
  });

  return NextResponse.json({ success: true });
}
