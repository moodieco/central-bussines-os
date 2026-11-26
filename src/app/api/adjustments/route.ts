import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";

const createAdjustmentSchema = z.object({
  variant_id: z.string().uuid(),
  physical_qty: z.coerce.number().int().min(0),
  reason: z.string().trim().min(2).max(120),
  notes: z.string().trim().max(300).optional().nullable(),
});

const resolveAdjustmentSchema = z.object({
  id: z.string().uuid(),
  approve: z.boolean(),
});

export async function GET() {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(profile.role, "transactions:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("stock_adjustments")
    .select(
      `
      *,
      product_variants ( sku, color, size, products ( name ) ),
      requester:profiles!stock_adjustments_requested_by_fkey ( full_name ),
      approver:profiles!stock_adjustments_approved_by_fkey ( full_name )
    `
    )
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ adjustments: data ?? [] });
}

export async function POST(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(profile.role, "transactions:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createAdjustmentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data adjustment tidak valid" },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: bal } = await supabase
    .from("inventory_balances")
    .select("available_qty")
    .eq("variant_id", parsed.data.variant_id)
    .maybeSingle();

  const systemQty = bal?.available_qty ?? 0;
  const delta = parsed.data.physical_qty - systemQty;

  const adjCode = `ADJ-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random()
    .toString(36)
    .substring(2, 6)
    .toUpperCase()}`;

  const { data, error } = await supabase
    .from("stock_adjustments")
    .insert({
      adjustment_code: adjCode,
      variant_id: parsed.data.variant_id,
      system_qty: systemQty,
      physical_qty: parsed.data.physical_qty,
      quantity_delta: delta,
      reason: parsed.data.reason,
      notes: parsed.data.notes || null,
      requested_by: profile.id,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ adjustment: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (profile.role !== "owner" && profile.role !== "admin") {
    return NextResponse.json(
      { error: "Hanya Owner atau Admin yang dapat menyetujui adjustment" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = resolveAdjustmentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("resolve_stock_adjustment", {
    p_adjustment_id: parsed.data.id,
    p_approver_id: profile.id,
    p_approve: parsed.data.approve,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ result: data });
}
