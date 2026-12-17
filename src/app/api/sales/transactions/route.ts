import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("sales_orders")
    .select("id, order_no, customer_name, channel, order_date, total_amount, order_status, payment_status")
    .order("order_date", { ascending: false })
    .limit(100);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ orders: data ?? [], archived: true });
}

export async function POST() {
  return NextResponse.json(
    { error: "Modul Sales telah dinonaktifkan/diarsipkan dan digantikan oleh Production." },
    { status: 410 }
  );
}
