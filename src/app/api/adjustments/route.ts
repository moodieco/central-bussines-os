import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";

const createAdjustmentSchema = z.union([
  z.object({
    items: z
      .array(
        z.object({
          variant_id: z.string().uuid(),
          physical_qty: z.coerce.number().int().min(0),
        })
      )
      .min(1),
    reason: z.string().trim().min(2).max(120),
    notes: z.string().trim().max(300).optional().nullable(),
  }),
  z.object({
    variant_id: z.string().uuid(),
    physical_qty: z.coerce.number().int().min(0),
    reason: z.string().trim().min(2).max(120),
    notes: z.string().trim().max(300).optional().nullable(),
  }),
]);

const resolveAdjustmentSchema = z.object({
  id: z.string().uuid(),
  approve: z.boolean(),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("transactions:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const supabase = createAdminClient();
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
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("transactions:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const profile = ctx.profile;

  const body = await request.json().catch(() => null);
  const parsed = createAdjustmentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data adjustment tidak valid" },
      { status: 400 }
    );
  }

  const itemList = "items" in parsed.data
    ? parsed.data.items
    : [{ variant_id: parsed.data.variant_id, physical_qty: parsed.data.physical_qty }];

  const supabase = createAdminClient();
  const created = [];
  for (const item of itemList) {
    const { data: bal } = await supabase
      .from("inventory_balances")
      .select("available_qty")
      .eq("variant_id", item.variant_id)
      .maybeSingle();

    const systemQty = bal?.available_qty ?? 0;
    const delta = item.physical_qty - systemQty;

    const adjCode = `ADJ-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random()
      .toString(36)
      .substring(2, 6)
      .toUpperCase()}`;

    const { data, error } = await supabase
      .from("stock_adjustments")
      .insert({
        adjustment_code: adjCode,
        variant_id: item.variant_id,
        system_qty: systemQty,
        physical_qty: item.physical_qty,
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
    created.push(data);
  }

  return NextResponse.json({ adjustment: created[0], adjustments: created }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const profile = ctx.profile;
  const canApprove =
    ["owner", "super_manager", "super_admin", "admin", "manager_warehouse"].includes(profile.role) ||
    ctx.permissions.includes("users:manage");
  if (!canApprove) {
    return NextResponse.json(
      { error: "Hanya Owner, Super Manager, Admin, atau Manager Warehouse yang dapat menyetujui adjustment" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = resolveAdjustmentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
  }

  const supabase = createAdminClient();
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
