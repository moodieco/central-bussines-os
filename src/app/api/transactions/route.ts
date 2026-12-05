import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";

export async function GET(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(profile.role, "transactions:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type");
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(searchParams.get("pageSize")) || 25));
  const rangeFrom = (page - 1) * pageSize;
  const rangeTo = rangeFrom + pageSize - 1;

  const supabase = await createClient();
  let query = supabase
    .from("stock_movements")
    .select(
      `
      id,
      movement_code,
      type,
      quantity_delta,
      stock_before,
      stock_after,
      reference_type,
      reference_id,
      notes,
      created_at,
      product_variants ( sku, color, size, products ( name ) ),
      profiles ( full_name ),
      outbound_sessions ( session_code )
    `,
      { count: "exact" }
    )
    .order("created_at", { ascending: false })
    .range(rangeFrom, rangeTo);

  if (type && type !== "ALL") {
    query = query.eq("type", type);
  }
  if (from) {
    query = query.gte("created_at", `${from}T00:00:00.000Z`);
  }
  if (to) {
    query = query.lte("created_at", `${to}T23:59:59.999Z`);
  }

  const { data, error, count } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    movements: data ?? [],
    total: count ?? (data?.length ?? 0),
    page,
    pageSize,
  });
}
