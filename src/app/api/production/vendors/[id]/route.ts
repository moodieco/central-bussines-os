import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireProductionApi } from "@/lib/production/helpers";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireProductionApi("production.view");
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const admin = createAdminClient();

  const [vendorRes, ordersRes, dispatchesRes, receivingsRes] = await Promise.all([
    admin.from("production_vendors").select("*").eq("id", id).maybeSingle(),
    admin
      .from("production_orders")
      .select(
        "id, po_number, order_date, target_date, status, created_at, updated_at, production_order_items ( target_qty, in_progress_qty, completed_qty, received_good_qty, defective_qty, shortage_qty )"
      )
      .eq("vendor_id", id)
      .order("order_date", { ascending: false }),
    admin
      .from("production_dispatches")
      .select(
        "id, dispatch_no, dispatch_date, target_output_qty, status, sender_pic, receiver_pic, production_dispatch_items ( quantity, unit, fabrics ( name, fabric_code, color ) )"
      )
      .eq("vendor_id", id)
      .order("dispatch_date", { ascending: false })
      .limit(30),
    admin
      .from("production_receivings")
      .select(
        "id, receiving_no, receiving_date, receiver_pic, status, production_receiving_items ( vendor_sent_qty, received_qty, good_qty, defective_qty, shortage_qty, product_variants ( sku, products ( name ) ) )"
      )
      .eq("vendor_id", id)
      .order("receiving_date", { ascending: false })
      .limit(30),
  ]);

  if (vendorRes.error || !vendorRes.data) {
    return NextResponse.json({ error: "Vendor tidak ditemukan" }, { status: 404 });
  }

  return NextResponse.json({
    vendor: vendorRes.data,
    orders: ordersRes.data ?? [],
    dispatches: dispatchesRes.data ?? [],
    receivings: receivingsRes.data ?? [],
  });
}
