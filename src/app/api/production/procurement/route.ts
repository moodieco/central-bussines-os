import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditLog } from "@/lib/core/audit";
import { generateDocNo, requireProductionApi } from "@/lib/production/helpers";

const createPurchaseSchema = z.object({
  idempotency_key: z.string().trim().min(4).optional(),
  purchase_date: z.string().optional(),
  supplier_name: z.string().trim().min(2).max(150),
  supplier_contact: z.string().trim().max(100).optional().nullable(),
  invoice_no: z.string().trim().max(100).optional().nullable(),
  additional_cost: z.coerce.number().min(0).default(0),
  status: z.enum(["DRAFT", "PENDING_APPROVAL", "ORDERED"]).default("ORDERED"),
  payment_mode: z.enum(["AP", "DIRECT"]).default("AP"),
  payment_account_id: z.string().uuid().optional().nullable(),
  due_date: z.string().optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  items: z
    .array(
      z.object({
        fabric_id: z.string().uuid(),
        unit: z.string().trim().min(1).default("meter"),
        ordered_qty: z.coerce.number().positive(),
        unit_price: z.coerce.number().min(0),
      })
    )
    .min(1),
});

const receivePurchaseSchema = z.object({
  action: z.literal("receive"),
  purchase_id: z.string().uuid(),
  idempotency_key: z.string().trim().min(4).optional(),
  receipt_date: z.string().optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  items: z
    .array(
      z.object({
        purchase_item_id: z.string().uuid(),
        received_qty: z.coerce.number().positive(),
        actual_unit_cost: z.coerce.number().min(0).optional(),
      })
    )
    .min(1),
});

export async function GET() {
  const auth = await requireProductionApi("production.procurement.view");
  if (auth.error) return auth.error;

  const admin = createAdminClient();
  const [purchasesRes, accountsRes, fabricsRes] = await Promise.all([
    admin
      .from("fabric_purchases")
      .select(
        `*,
        fabric_purchase_items ( id, fabric_id, unit, ordered_qty, received_qty, unit_price, line_total, fabrics ( name, fabric_code, color ) ),
        fabric_receipts ( id, receipt_no, receipt_date, notes, created_at )`
      )
      .order("purchase_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(50),
    admin
      .from("finance_accounts")
      .select("id, code, name, account_type")
      .eq("is_active", true)
      .order("name"),
    admin
      .from("fabrics")
      .select("id, fabric_code, name, fabric_type, color, unit")
      .eq("is_active", true)
      .order("name"),
  ]);

  if (purchasesRes.error) {
    return NextResponse.json({ error: purchasesRes.error.message }, { status: 500 });
  }

  return NextResponse.json({
    purchases: purchasesRes.data ?? [],
    financeAccounts: accountsRes.data ?? [],
    fabrics: fabricsRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const auth = await requireProductionApi("production.procurement.create");
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = createPurchaseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data pembelian kain tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const p = parsed.data;

  if (p.idempotency_key) {
    const { data: existing } = await admin
      .from("fabric_purchases")
      .select("*")
      .eq("idempotency_key", p.idempotency_key)
      .maybeSingle();
    if (existing) {
      return NextResponse.json({ purchase: existing, idempotent: true });
    }
  }

  const subtotal = p.items.reduce((s, it) => s + it.ordered_qty * it.unit_price, 0);
  const totalAmount = subtotal + p.additional_cost;
  const purchaseNo = generateDocNo("FABPO");
  const purchaseDate = p.purchase_date || new Date().toISOString().slice(0, 10);

  let apId: string | null = null;
  let finTxId: string | null = null;
  let paymentStatus: "UNPAID" | "PENDING_FINANCE" = "UNPAID";

  if (totalAmount > 0 && p.status !== "DRAFT") {
    if (p.payment_mode === "AP") {
      const billCode = generateDocNo("AP-FAB");
      const dueDate =
        p.due_date ||
        new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const { data: apRow } = await admin
        .from("accounts_payable")
        .insert({
          organization_id: auth.ctx.profile.organization_id ?? null,
          bill_code: billCode,
          supplier_name: p.supplier_name,
          supplier_contact: p.supplier_contact ?? null,
          issue_date: purchaseDate,
          due_date: dueDate,
          total_amount: totalAmount,
          paid_amount: 0,
          status: "unpaid",
          notes: `Pembelian Kain ${purchaseNo}${p.invoice_no ? ` (Inv: ${p.invoice_no})` : ""}`,
          created_by: auth.ctx.profile.id,
        })
        .select("id")
        .single();
      apId = apRow?.id ?? null;
      paymentStatus = "UNPAID";
    } else if (p.payment_mode === "DIRECT" && p.payment_account_id) {
      const txCode = generateDocNo("FIN-FAB");
      const { data: finRow } = await admin
        .from("finance_transactions")
        .insert({
          organization_id: auth.ctx.profile.organization_id ?? null,
          transaction_code: txCode,
          idempotency_key: p.idempotency_key ? `fin-${p.idempotency_key}` : undefined,
          type: "supplier_payment",
          account_id: p.payment_account_id,
          category: "Pembelian Kain Produksi",
          amount: totalAmount,
          transaction_date: purchaseDate,
          counterparty_name: p.supplier_name,
          description: `Pembelian Kain ${purchaseNo}`,
          approval_status: "pending",
          created_by: auth.ctx.profile.id,
        })
        .select("id")
        .single();
      finTxId = finRow?.id ?? null;
      paymentStatus = "PENDING_FINANCE";
    }
  }

  const { data: purchase, error } = await admin
    .from("fabric_purchases")
    .insert({
      organization_id: auth.ctx.profile.organization_id ?? null,
      branch_id: auth.ctx.profile.branch_id ?? null,
      purchase_no: purchaseNo,
      idempotency_key: p.idempotency_key ?? null,
      purchase_date: purchaseDate,
      supplier_name: p.supplier_name,
      supplier_contact: p.supplier_contact ?? null,
      invoice_no: p.invoice_no ?? null,
      additional_cost: p.additional_cost,
      subtotal,
      total_amount: totalAmount,
      status: p.status,
      payment_mode: p.payment_mode,
      payment_status: paymentStatus,
      ap_id: apId,
      finance_transaction_id: finTxId,
      notes: p.notes ?? null,
      created_by: auth.ctx.profile.id,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await admin.from("fabric_purchase_items").insert(
    p.items.map((it) => ({
      purchase_id: purchase.id,
      fabric_id: it.fabric_id,
      unit: it.unit,
      ordered_qty: it.ordered_qty,
      unit_price: it.unit_price,
      line_total: it.ordered_qty * it.unit_price,
    }))
  );

  await recordAuditLog({
    userId: auth.ctx.profile.id,
    appKey: "production",
    action: "FABRIC_PURCHASE_CREATED",
    entityType: "fabric_purchases",
    entityId: purchase.id,
    metadata: { purchase_no: purchaseNo, total_amount: totalAmount, payment_mode: p.payment_mode },
  });

  return NextResponse.json({ purchase }, { status: 201 });
}

export async function PATCH(request: Request) {
  const auth = await requireProductionApi("production.procurement.create");
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = receivePurchaseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data penerimaan kain tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const receiptNo = generateDocNo("FABREC");
  const { data, error } = await admin.rpc("receive_fabric_purchase", {
    p_purchase_id: parsed.data.purchase_id,
    p_receipt_no: receiptNo,
    p_idempotency_key: parsed.data.idempotency_key ?? null,
    p_receipt_date: parsed.data.receipt_date || new Date().toISOString().slice(0, 10),
    p_notes: parsed.data.notes || null,
    p_user_id: auth.ctx.profile.id,
    p_items: parsed.data.items,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await recordAuditLog({
    userId: auth.ctx.profile.id,
    appKey: "production",
    action: "FABRIC_RECEIVED",
    entityType: "fabric_purchases",
    entityId: parsed.data.purchase_id,
    metadata: { receipt_no: receiptNo, result: data },
  });

  return NextResponse.json({ result: data });
}
