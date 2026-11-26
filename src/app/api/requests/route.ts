import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";

const createRequestSchema = z.object({
  variant_id: z.string().uuid(),
  quantity: z.coerce.number().int().min(1),
  purpose: z.string().trim().min(2).max(80),
  notes: z.string().trim().max(300).optional().nullable(),
});

const updateStatusSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["approved", "completed", "rejected"]),
});

export async function GET() {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("marketing_requests")
    .select(
      `
      *,
      product_variants ( sku, color, size, products ( name ) ),
      requester:profiles!marketing_requests_requested_by_fkey ( full_name )
    `
    )
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ requests: data ?? [] });
}

export async function POST(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(profile.role, "requests:create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data request tidak valid" }, { status: 400 });
  }

  const reqCode = `MR-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random()
    .toString(36)
    .substring(2, 6)
    .toUpperCase()}`;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("marketing_requests")
    .insert({
      request_code: reqCode,
      variant_id: parsed.data.variant_id,
      quantity: parsed.data.quantity,
      purpose: parsed.data.purpose,
      notes: parsed.data.notes || null,
      requested_by: profile.id,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ request: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    profile.role !== "owner" &&
    profile.role !== "admin" &&
    profile.role !== "warehouse"
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = updateStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("marketing_requests")
    .update({
      status: parsed.data.status,
      approved_by: profile.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", parsed.data.id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ request: data });
}
