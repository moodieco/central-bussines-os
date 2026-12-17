import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";
import {
  adjustFinanceAccountBalance,
  recordLinkedFinanceTransaction,
} from "@/lib/finance/accounts";

const createPoActualBundleSchema = z.object({
  mode: z.literal("po_actual_bundle").optional(),
  idempotency_key: z.string().trim().max(120).optional().nullable(),
  production_order_id: z.string().uuid(),
  actual_cutting: z.coerce.number().min(0).optional(),
  actual_sewing: z.coerce.number().min(0).optional(),
  actual_additional: z.coerce.number().min(0).optional(),
  additional_description: z.string().trim().max(200).optional().nullable(),
  payment_mode: z.enum(["UNPAID", "PARTIAL", "PAID"]).default("UNPAID"),
  paid_amount: z.coerce.number().min(0).optional(),
  account_id: z.string().uuid().optional().nullable(),
  create_payable: z.boolean().optional(),
  // Legacy single cost support
  variant_id: z.string().uuid().optional().nullable(),
  cost_category: z
    .enum([
      "FABRIC",
      "CUTTING",
      "SEWING",
      "SCREENPRINT",
      "FINISHING",
      "PACKAGING",
      "TRANSPORT",
      "OTHER",
    ])
    .optional(),
  description: z.string().trim().max(200).optional(),
  actual_amount: z.coerce.number().min(0).optional(),
  vendor_id: z.string().uuid().optional().nullable(),
});

const createFabricActualSchema = z.object({
  mode: z.literal("fabric_actual"),
  idempotency_key: z.string().trim().max(120).optional().nullable(),
  procurement_id: z.string().uuid(),
  actual_fabric_cost: z.coerce.number().positive("Biaya kain aktual harus > 0"),
  actual_additional_cost: z.coerce.number().min(0).default(0),
  additional_description: z.string().trim().max(300).optional().nullable(),
  payment_mode: z.enum(["UNPAID", "PARTIAL", "PAID"]).default("UNPAID"),
  paid_amount: z.coerce.number().min(0).optional(),
  account_id: z.string().uuid().optional().nullable(),
});

const patchFinanceCostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("edit_cost"),
    id: z.string().uuid(),
    actual_amount: z.coerce.number().min(0),
    description: z.string().trim().min(2).max(200).optional(),
    reason: z.string().trim().min(3).max(300),
  }),
  z.object({
    action: z.literal("edit_procurement"),
    id: z.string().uuid(),
    total_amount: z.coerce.number().min(0),
    supplier_name: z.string().trim().min(2).max(120).optional(),
    payment_status: z.enum(["UNPAID", "PARTIAL", "PAID"]).optional(),
    notes: z.string().trim().max(400).optional().nullable(),
    reason: z.string().trim().min(3).max(300),
  }),
  z.object({
    action: z.literal("set_cost"),
    id: z.string().uuid(),
    actual_amount: z.coerce.number().positive(),
    due_date: z.string().optional().nullable(),
  }),
  z.object({
    action: z.literal("reverse"),
    id: z.string().uuid(),
    reason: z.string().trim().min(3).max(300),
  }),
]);

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) {
    return NextResponse.json({ orders: [], costs: [], procurements: [], accounts: [] });
  }

  const { searchParams } = new URL(request.url);
  const search = (searchParams.get("search") ?? "").trim().toLowerCase();

  const admin = createAdminClient();
  const [ordersRes, vendorsRes, tariffsSettingRes, costsRes, procRes, variantsRes, accRes] =
    await Promise.all([
      admin
        .from("production_orders")
        .select(
          `
        id, po_number, order_date, target_date, status, target_qty, good_received_qty,
        vendor_id, cutter_vendor_id,
        fabric_items ( id, name, color, unit ),
        production_order_items ( id, variant_id, sku, product_name, color, size, target_qty, good_received_qty )
      `
        )
        .eq("organization_id", orgId)
        .neq("status", "CANCELLED")
        .order("created_at", { ascending: false })
        .limit(100),
      admin
        .from("production_vendors")
        .select("id, name, sewing_rate")
        .eq("organization_id", orgId),
      admin
        .from("platform_settings")
        .select("setting_value")
        .eq("organization_id", orgId)
        .eq("setting_key", "production_tariffs")
        .maybeSingle(),
      admin
        .from("production_costs")
        .select(
          `
        *,
        production_orders ( po_number, order_date, target_qty, good_received_qty, status ),
        production_vendors ( name ),
        accounts_payable ( id, bill_code, status, total_amount, paid_amount, due_date )
      `
        )
        .eq("organization_id", orgId)
        .neq("cost_category", "FABRIC")
        .order("created_at", { ascending: false })
        .limit(400),
      admin
        .from("fabric_procurements")
        .select(
          `
          id, procurement_no, purchase_date, supplier_name, invoice_no,
          subtotal, additional_cost, total_amount, payment_status, status, notes,
          fabric_procurement_items ( id, fabric_name, color, unit, ordered_qty, received_qty ),
          accounts_payable ( id, bill_code, status, total_amount, paid_amount )
        `
        )
        .eq("organization_id", orgId)
        .order("purchase_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(150),
      admin.from("product_variants").select("id, product_id"),
      admin
        .from("finance_accounts")
        .select("id, code, name, account_type, current_balance")
        .eq("is_active", true)
        .order("code"),
    ]);

  // Fallback if cutter_vendor_id isn't migrated yet
  let rawOrders = ordersRes.data ?? [];
  if (ordersRes.error && ordersRes.error.message.includes("cutter_vendor_id")) {
    const fb = await admin
      .from("production_orders")
      .select(
        `
        id, po_number, order_date, target_date, status, target_qty, good_received_qty,
        vendor_id,
        fabric_items ( id, name, color, unit ),
        production_order_items ( id, variant_id, sku, product_name, color, size, target_qty, good_received_qty )
      `
      )
      .eq("organization_id", orgId)
      .neq("status", "CANCELLED")
      .order("created_at", { ascending: false })
      .limit(100);
    rawOrders = (fb.data ?? []).map((o) => ({ ...o, cutter_vendor_id: null }));
  }

  const vendorMap = new Map((vendorsRes.data ?? []).map((v) => [v.id, v]));
  const variantProductMap = new Map(
    (variantsRes.data ?? []).map((v) => [v.id, v.product_id])
  );
  const tariffsMap =
    (
      tariffsSettingRes.data?.setting_value as {
        tariffs?: Record<string, { cutting_rate: number; sewing_rate: number }>;
      }
    )?.tariffs ?? {};

  const costs = costsRes.data ?? [];
  const enrichedOrders = rawOrders
    .filter((o) => {
      if (!search) return true;
      const items = (o.production_order_items ?? []) as Array<{
        sku?: string;
        product_name?: string;
      }>;
      return (
        o.po_number.toLowerCase().includes(search) ||
        items.some(
          (it) =>
            String(it.sku ?? "").toLowerCase().includes(search) ||
            String(it.product_name ?? "").toLowerCase().includes(search)
        )
      );
    })
    .map((o) => {
      const items = (o.production_order_items ?? []) as Array<{
        id: string;
        variant_id: string;
        sku: string;
        product_name: string;
        color: string;
        size: string;
        target_qty: number;
        good_received_qty: number;
      }>;
      const v = o.vendor_id ? vendorMap.get(o.vendor_id) ?? null : null;
      const cutterV = (o as { cutter_vendor_id?: string | null }).cutter_vendor_id
        ? vendorMap.get((o as { cutter_vendor_id: string }).cutter_vendor_id) ?? null
        : null;

      let estimatedCutting = 0;
      let estimatedSewing = 0;
      for (const it of items) {
        const pid = variantProductMap.get(it.variant_id);
        const tariff = pid ? tariffsMap[pid] : undefined;
        estimatedCutting +=
          Number(it.target_qty || 0) * Number(tariff?.cutting_rate ?? 0);
        estimatedSewing +=
          Number(it.target_qty || 0) *
          Number(tariff?.sewing_rate ?? v?.sewing_rate ?? 0);
      }

      const poCosts = costs.filter(
        (c) =>
          c.production_order_id === o.id && c.posted_status !== "REVERSED"
      );

      let actualCutting = 0;
      let actualSewing = 0;
      let actualOther = 0;
      for (const c of poCosts) {
        const amt = Number(c.actual_amount || 0);
        if (c.cost_category === "CUTTING") actualCutting += amt;
        else if (c.cost_category === "SEWING") actualSewing += amt;
        else actualOther += amt;
      }

      return {
        ...o,
        production_vendors: v ? { id: v.id, name: v.name } : null,
        cutter_vendor: cutterV ? { id: cutterV.id, name: cutterV.name } : null,
        estimated_cutting_cost: estimatedCutting,
        estimated_sewing_cost: estimatedSewing,
        cost_summary: {
          actual_cutting: actualCutting,
          actual_sewing: actualSewing,
          actual_other: actualOther,
          total_actual_production_cost:
            actualCutting + actualSewing + actualOther,
        },
      };
    });

  const filteredProcs = (procRes.data ?? []).filter((p) => {
    if (!search) return true;
    return (
      String(p.procurement_no ?? "").toLowerCase().includes(search) ||
      String(p.supplier_name ?? "").toLowerCase().includes(search) ||
      String(p.notes ?? "").toLowerCase().includes(search)
    );
  });

  const filteredCosts = costs.filter((c) => {
    if (!search) return true;
    const poNum = (c.production_orders as { po_number?: string } | null)?.po_number ?? "";
    const vendorName = (c.production_vendors as { name?: string } | null)?.name ?? "";
    return (
      poNum.toLowerCase().includes(search) ||
      vendorName.toLowerCase().includes(search) ||
      String(c.description ?? "").toLowerCase().includes(search)
    );
  });

  return NextResponse.json({
    orders: enrichedOrders,
    costs: filteredCosts,
    procurements: filteredProcs,
    accounts: accRes.error ? [] : accRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:write")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) {
    return NextResponse.json(
      { error: "Organization tidak ditemukan" },
      { status: 400 }
    );
  }

  const body = await request.json().catch(() => null);
  const admin = createAdminClient();
  const todayStr = new Date().toISOString().slice(0, 10);

  // Mode 2: Input Biaya Aktual untuk Pembelian Kain
  if (body?.mode === "fabric_actual") {
    const parsed = createFabricActualSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Data biaya aktual kain tidak valid",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const { data: proc } = await admin
      .from("fabric_procurements")
      .select("*")
      .eq("id", d.procurement_id)
      .eq("organization_id", orgId)
      .single();

    if (!proc) {
      return NextResponse.json(
        { error: "Data pembelian kain tidak ditemukan" },
        { status: 404 }
      );
    }

    const totalActual = Math.round(
      d.actual_fabric_cost + d.actual_additional_cost
    );
    const payNow =
      d.payment_mode === "PAID"
        ? totalActual
        : d.payment_mode === "PARTIAL"
        ? Math.round(d.paid_amount ?? 0)
        : 0;

    if (d.payment_mode === "PARTIAL" && (payNow <= 0 || payNow >= totalActual)) {
      return NextResponse.json(
        {
          error:
            "Nominal bayar sebagian (Partial) harus lebih besar dari 0 dan lebih kecil dari total biaya aktual.",
        },
        { status: 400 }
      );
    }

    if (payNow > 0) {
      if (!d.account_id) {
        return NextResponse.json(
          { error: "Pilih Akun / Bank sumber pembayaran terlebih dahulu." },
          { status: 400 }
        );
      }
      const balRes = await adjustFinanceAccountBalance({
        admin,
        accountId: d.account_id,
        delta: -payNow,
      });
      if (!balRes.ok) {
        return NextResponse.json({ error: balRes.error }, { status: 400 });
      }
    }

    const apStatus =
      payNow >= totalActual - 0.01
        ? "paid"
        : payNow > 0
        ? "partial"
        : "unpaid";

    let payableId: string | null = proc.payable_id ?? null;
    const dueStr = new Date(Date.now() + 14 * 86400000)
      .toISOString()
      .slice(0, 10);

    if (payableId) {
      await admin
        .from("accounts_payable")
        .update({
          total_amount: totalActual,
          paid_amount: payNow,
          status: apStatus,
          notes:
            d.additional_description ||
            `Biaya aktual pembelian kain ${proc.procurement_no}`,
          updated_at: new Date().toISOString(),
        })
        .eq("id", payableId);
    } else {
      const { data: apRow } = await admin
        .from("accounts_payable")
        .insert({
          organization_id: orgId,
          bill_code: `AP-${proc.procurement_no}`,
          supplier_name: proc.supplier_name,
          supplier_contact: proc.supplier_contact ?? null,
          issue_date: proc.purchase_date ?? todayStr,
          due_date: dueStr,
          total_amount: totalActual,
          paid_amount: payNow,
          status: apStatus,
          source_type: "fabric_procurement",
          source_id: proc.id,
          idempotency_key: `ap-fab-${proc.id}-${Date.now()}`,
          notes:
            d.additional_description ||
            `Biaya aktual pembelian kain ${proc.procurement_no}`,
          created_by: ctx.profile.id,
        })
        .select("id")
        .maybeSingle();
      payableId = apRow?.id ?? null;
    }

    if (payNow > 0 && d.account_id) {
      if (payableId) {
        await admin.from("ap_payments").insert({
          payable_id: payableId,
          account_id: d.account_id,
          payment_date: todayStr,
          amount: payNow,
          payment_method: "bank_transfer",
          reference_no: proc.procurement_no,
          notes: `Pembayaran biaya aktual kain ${proc.procurement_no}`,
          created_by: ctx.profile.id,
        });
      }

      await recordLinkedFinanceTransaction({
        admin,
        organizationId: orgId,
        transactionCode: `FIN-KAIN-${proc.procurement_no}-${Date.now().toString().slice(-4)}`,
        idempotencyKey: d.idempotency_key ?? `fab-pay-${proc.id}-${Date.now()}`,
        type: "expense",
        accountId: d.account_id,
        category: "Pembelian Kain",
        amount: payNow,
        transactionDate: todayStr,
        counterpartyName: proc.supplier_name,
        description: `Pembayaran Kain ${proc.procurement_no}${d.additional_description ? ` · ${d.additional_description}` : ""}`,
        attachmentName: `fabric_procurement:${proc.id}`,
        userId: ctx.profile.id,
      });
    }

    const { data: updatedProc, error: updErr } = await admin
      .from("fabric_procurements")
      .update({
        subtotal: d.actual_fabric_cost,
        additional_cost: d.actual_additional_cost,
        total_amount: totalActual,
        payment_status: d.payment_mode,
        payable_id: payableId,
        notes: d.additional_description || proc.notes,
        updated_at: new Date().toISOString(),
      })
      .eq("id", proc.id)
      .select()
      .single();

    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 400 });
    }

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "finance",
      organizationId: orgId,
      action: "FABRIC_ACTUAL_COST_RECORDED",
      entityType: "fabric_procurements",
      entityId: proc.id,
      metadata: {
        procurement_no: proc.procurement_no,
        total_actual: totalActual,
        payment_mode: d.payment_mode,
        paid_now: payNow,
      },
    });

    return NextResponse.json({ procurement: updatedProc }, { status: 201 });
  }

  // Mode 1: Production Order Actual Cost Bundle
  const parsed = createPoActualBundleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Payload biaya tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const { data: po } = await admin
    .from("production_orders")
    .select("id, po_number, vendor_id")
    .eq("id", d.production_order_id)
    .eq("organization_id", orgId)
    .single();
  if (!po) {
    return NextResponse.json(
      { error: "Production Order tidak ditemukan" },
      { status: 404 }
    );
  }

  const entries: Array<{
    cost_category: string;
    description: string;
    actual_amount: number;
  }> = [];

  if (d.actual_cutting !== undefined && d.actual_cutting > 0) {
    entries.push({
      cost_category: "CUTTING",
      description: `Biaya Aktual Pemotongan (${po.po_number})`,
      actual_amount: d.actual_cutting,
    });
  }
  if (d.actual_sewing !== undefined && d.actual_sewing > 0) {
    entries.push({
      cost_category: "SEWING",
      description: `Biaya Aktual Jahit / Produksi (${po.po_number})`,
      actual_amount: d.actual_sewing,
    });
  }
  if (d.actual_additional !== undefined && d.actual_additional > 0) {
    entries.push({
      cost_category: "TRANSPORT",
      description:
        d.additional_description?.trim() ||
        `Biaya Tambahan / Logistik (${po.po_number})`,
      actual_amount: d.actual_additional,
    });
  }
  if (
    entries.length === 0 &&
    d.cost_category &&
    d.cost_category !== "FABRIC" &&
    d.actual_amount &&
    d.actual_amount > 0
  ) {
    entries.push({
      cost_category: d.cost_category,
      description: d.description?.trim() || `${d.cost_category} (${po.po_number})`,
      actual_amount: d.actual_amount,
    });
  }

  if (entries.length === 0) {
    return NextResponse.json(
      { error: "Isi minimal satu nominal biaya aktual (> 0)" },
      { status: 400 }
    );
  }

  const totalActual = entries.reduce((s, e) => s + e.actual_amount, 0);
  const paymentMode =
    d.payment_mode ?? (d.create_payable === false ? "PAID" : "UNPAID");
  const payNow =
    paymentMode === "PAID"
      ? totalActual
      : paymentMode === "PARTIAL"
      ? Math.round(d.paid_amount ?? 0)
      : 0;

  if (paymentMode === "PARTIAL" && (payNow <= 0 || payNow >= totalActual)) {
    return NextResponse.json(
      {
        error:
          "Nominal setengah bayar (Partial) harus > 0 dan < Total Biaya Aktual.",
      },
      { status: 400 }
    );
  }

  if (payNow > 0) {
    if (!d.account_id) {
      return NextResponse.json(
        { error: "Pilih Akun / Bank sumber pembayaran terlebih dahulu." },
        { status: 400 }
      );
    }
    const balRes = await adjustFinanceAccountBalance({
      admin,
      accountId: d.account_id,
      delta: -payNow,
    });
    if (!balRes.ok) {
      return NextResponse.json({ error: balRes.error }, { status: 400 });
    }
  }

  let vendorName = "Vendor Produksi";
  if (po.vendor_id) {
    const { data: v } = await admin
      .from("production_vendors")
      .select("name")
      .eq("id", po.vendor_id)
      .maybeSingle();
    if (v?.name) vendorName = v.name;
  }

  // Create ONE combined AP bill for this PO actual cost submission so it matches History grouped by PO
  const apStatus =
    payNow >= totalActual - 0.01 ? "paid" : payNow > 0 ? "partial" : "unpaid";
  const billCode = `AP-PO-${po.po_number}-${Date.now().toString().slice(-4)}`;
  const due = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

  const { data: ap } = await admin
    .from("accounts_payable")
    .insert({
      organization_id: orgId,
      bill_code: billCode,
      supplier_name: vendorName,
      issue_date: todayStr,
      due_date: due,
      total_amount: totalActual,
      paid_amount: payNow,
      status: apStatus,
      source_type: "production_cost",
      source_id: po.id,
      notes: `Biaya Produksi ${po.po_number}: ${entries.map((e) => e.cost_category).join(", ")}`,
      created_by: ctx.profile.id,
    })
    .select("id")
    .maybeSingle();

  const payableId = ap?.id ?? null;

  let linkedTxId: string | null = null;
  if (payNow > 0 && d.account_id) {
    if (payableId) {
      await admin.from("ap_payments").insert({
        payable_id: payableId,
        account_id: d.account_id,
        payment_date: todayStr,
        amount: payNow,
        payment_method: "bank_transfer",
        reference_no: po.po_number,
        notes: `Pembayaran biaya produksi ${po.po_number}`,
        created_by: ctx.profile.id,
      });
    }

    const txRes = await recordLinkedFinanceTransaction({
      admin,
      organizationId: orgId,
      transactionCode: `PRD-COST-${po.po_number}-${Date.now().toString().slice(-4)}`,
      idempotencyKey: d.idempotency_key ? `${d.idempotency_key}-tx` : undefined,
      type: "expense",
      accountId: d.account_id,
      category: "Production Cost",
      amount: payNow,
      transactionDate: todayStr,
      counterpartyName: vendorName,
      description: `Biaya Produksi ${po.po_number} (${entries.map((e) => `${e.cost_category}: ${Math.round(e.actual_amount).toLocaleString("id-ID")}`).join(", ")})`,
      attachmentName: `production_cost:${po.id}`,
      userId: ctx.profile.id,
    });
    linkedTxId = (txRes.data as { id?: string } | null)?.id ?? null;
  }

  const createdCosts = [];
  for (const item of entries) {
    const insertPayload: Record<string, unknown> = {
      organization_id: orgId,
      production_order_id: po.id,
      cost_category: item.cost_category,
      description: item.description,
      estimated_amount: item.actual_amount,
      actual_amount: item.actual_amount,
      vendor_id: po.vendor_id ?? null,
      payable_id: payableId,
      finance_transaction_id: linkedTxId,
      is_capitalized: true,
      posted_status: "POSTED",
      billing_status: paymentMode,
      created_by: ctx.profile.id,
    };

    let { data: cost, error } = await admin
      .from("production_costs")
      .insert(insertPayload)
      .select()
      .single();
    if (error && error.message.includes("billing_status")) {
      const { billing_status: _b, ...legacyInsert } = insertPayload;
      const retry = await admin
        .from("production_costs")
        .insert(legacyInsert)
        .select()
        .single();
      cost = retry.data;
      error = retry.error;
    }
    if (error || !cost) {
      return NextResponse.json(
        { error: error?.message ?? "Gagal mencatat biaya" },
        { status: 400 }
      );
    }
    createdCosts.push(cost);
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    organizationId: orgId,
    action: "FINANCE_PRODUCTION_COST_CREATED",
    entityType: "production_costs",
    entityId: createdCosts[0]?.id,
    metadata: {
      po_number: po.po_number,
      entries,
      payment_mode: paymentMode,
      paid_now: payNow,
    },
  });

  return NextResponse.json({ costs: createdCosts }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !ctx.permissions.includes("finance:write") &&
    !ctx.permissions.includes("finance:approve")
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId)
    return NextResponse.json(
      { error: "Organization tidak ditemukan" },
      { status: 400 }
    );

  const body = await request.json().catch(() => null);
  const parsed = patchFinanceCostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Payload edit tidak valid" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const admin = createAdminClient();

  if (d.action === "edit_cost") {
    const { data: existing } = await admin
      .from("production_costs")
      .select("*")
      .eq("id", d.id)
      .eq("organization_id", orgId)
      .single();
    if (!existing)
      return NextResponse.json(
        { error: "Data biaya PO tidak ditemukan" },
        { status: 404 }
      );

    const { data: updated, error } = await admin
      .from("production_costs")
      .update({
        actual_amount: d.actual_amount,
        description: d.description ?? existing.description,
      })
      .eq("id", existing.id)
      .select()
      .single();
    if (error)
      return NextResponse.json({ error: error.message }, { status: 400 });

    if (existing.payable_id) {
      const { data: siblingCosts } = await admin
        .from("production_costs")
        .select("actual_amount")
        .eq("payable_id", existing.payable_id)
        .neq("posted_status", "REVERSED");
      const newApTotal = (siblingCosts ?? []).reduce(
        (s, x) => s + Number(x.actual_amount || 0),
        0
      );
      if (newApTotal > 0) {
        await admin
          .from("accounts_payable")
          .update({ total_amount: newApTotal, updated_at: new Date().toISOString() })
          .eq("id", existing.payable_id);
      }
    }

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "finance",
      organizationId: orgId,
      action: "PRODUCTION_COST_EDITED",
      entityType: "production_costs",
      entityId: existing.id,
      metadata: {
        old_amount: existing.actual_amount,
        new_amount: d.actual_amount,
        old_description: existing.description,
        new_description: d.description ?? existing.description,
        reason: d.reason,
      },
    });
    return NextResponse.json({ cost: updated });
  }

  if (d.action === "edit_procurement") {
    const { data: existing } = await admin
      .from("fabric_procurements")
      .select("*")
      .eq("id", d.id)
      .eq("organization_id", orgId)
      .single();
    if (!existing)
      return NextResponse.json(
        { error: "Data pembelian kain tidak ditemukan" },
        { status: 404 }
      );

    const { data: updated, error } = await admin
      .from("fabric_procurements")
      .update({
        total_amount: d.total_amount,
        supplier_name: d.supplier_name ?? existing.supplier_name,
        payment_status: d.payment_status ?? existing.payment_status,
        notes: d.notes !== undefined ? d.notes : existing.notes,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .select()
      .single();
    if (error)
      return NextResponse.json({ error: error.message }, { status: 400 });

    if (existing.payable_id) {
      await admin
        .from("accounts_payable")
        .update({
          total_amount: d.total_amount,
          supplier_name: d.supplier_name ?? existing.supplier_name,
          status:
            d.payment_status === "PAID"
              ? "paid"
              : d.payment_status === "PARTIAL"
              ? "partial"
              : "unpaid",
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.payable_id);
    }

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "finance",
      organizationId: orgId,
      action: "FABRIC_PROCUREMENT_EDITED",
      entityType: "fabric_procurements",
      entityId: existing.id,
      metadata: {
        old_total: existing.total_amount,
        new_total: d.total_amount,
        reason: d.reason,
      },
    });
    return NextResponse.json({ procurement: updated });
  }

  if (d.action === "reverse") {
    const { data: existing } = await admin
      .from("production_costs")
      .select("*")
      .eq("id", d.id)
      .eq("organization_id", orgId)
      .single();
    if (!existing)
      return NextResponse.json(
        { error: "Biaya tidak ditemukan" },
        { status: 404 }
      );

    await admin
      .from("production_costs")
      .update({ posted_status: "REVERSED" })
      .eq("id", existing.id);

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "finance",
      organizationId: orgId,
      action: "PRODUCTION_COST_REVERSED",
      entityType: "production_costs",
      entityId: existing.id,
      metadata: { reason: d.reason },
    });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Aksi tidak dikenali" }, { status: 400 });
}
