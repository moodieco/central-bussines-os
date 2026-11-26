import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";

const createBatchSchema = z.object({
  variant_id: z.string().uuid(),
  total_qty: z.coerce.number().int().min(1),
  notes: z.string().trim().max(300).optional().nullable(),
});

const progressSchema = z.object({
  batch_id: z.string().uuid(),
  passed_qty: z.coerce.number().int().min(0),
  rejected_qty: z.coerce.number().int().min(0),
});

export async function GET() {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finishing_batches")
    .select("*, product_variants ( sku, color, size, products ( name ) )")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ batches: data ?? [] });
}

export async function POST(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(profile.role, "finishing:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data batch tidak valid" }, { status: 400 });
  }

  const batchCode = `FIN-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random()
    .toString(36)
    .substring(2, 6)
    .toUpperCase()}`;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("finishing_batches")
    .insert({
      batch_code: batchCode,
      variant_id: parsed.data.variant_id,
      total_qty: parsed.data.total_qty,
      notes: parsed.data.notes || null,
      created_by: profile.id,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ batch: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(profile.role, "finishing:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = progressSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("process_finishing_progress", {
    p_batch_id: parsed.data.batch_id,
    p_passed_qty: parsed.data.passed_qty,
    p_rejected_qty: parsed.data.rejected_qty,
    p_user_id: profile.id,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ result: data });
}
