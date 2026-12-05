import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";
import { consumeInventoryBatches, recordBatchReceipt } from "@/lib/finance/costing";

const createOrderSchema = z.object({
  action: z.literal("create_order").optional(),
  idempotency_key: z.string().trim().max(120).optional().nullable(),
  customer_name: z.string().trim().min(1).max(120),
  customer_contact: z.string().trim().max(80).optional().nullable(),
  channel: z.enum(["LIVE", "DIRECT", "MARKETPLACE", "OTHER"]).default("LIVE"),
  order_date: z.string().min(8),
  discount_amount: z.coerce.number().min(0).default(0),
  payment_status: z.enum(["PAID", "UNPAID", "PARTIAL"]).default("PAID"),
  payment_method: z.string().trim().min(1).max(40).default("TRANSFER"),
  payment_account_id: z.string().uuid().optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  items: z
    .array(
      z.object({
        variant_id: z.string().uuid(),
        quantity: z.coerce.number().int().min(1),
        unit_price: z.coerce.number().min(0),
      })
    )
    .min(1),
});

const returnOrCancelSchema = z.object({
  action: z.enum(["return_order", "cancel_order"]),
  sales_order_id: z.string().uuid(),
  reason: z.string().trim().min(2).max(300),
  restock: z.boolean().default(true),
});

function genOrderNo(prefix = "SLS") {
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const r = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `${prefix}-${d}-${r}`;
}

export async function POST(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const ctx = await getUserPlatformContext();
  const admin = createAdminClient();
  const body = await request.json().catch(() => null);

  if (body?.action === "return_order" || body?.action === "cancel_order") {
    if (!ctx?.permissions.includes("sales.transaction.cancel")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const parsed = returnOrCancelSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Payload retur/batal tidak valid" }, { status: 400 });
    }

    const { sales_order_id, action, reason, restock } = parsed.data;
    const { data: order } = await admin
      .from("sales_orders")
      .select("*, sales_order_items (*)")
      .eq("id", sales_order_id)
      .single();

    if (!order) {
      return NextResponse.json({ error: "Order tidak ditemukan" }, { status: 404 });
    }
    if (order.order_status !== "CONFIRMED") {
      return NextResponse.json(
        { error: "Order sudah dibatalkan atau diretur sebelumnya." },
        { status: 409 }
      );
    }

    const retNo = genOrderNo("RET");
    const orderItems = order.sales_order_items ?? [];

    if (restock) {
      for (const item of orderItems) {
        const { data: adjRes } = await admin.rpc("adjust_inventory_atomic", {
          p_variant_id: item.variant_id,
          p_delta: Number(item.quantity),
        });
        const before = Number(adjRes?.stock_before ?? 0);
        const after = Number(adjRes?.stock_after ?? before + Number(item.quantity));

        await admin.from("stock_movements").insert({
          movement_code: `${retNo}-${item.sku}`,
          variant_id: item.variant_id,
          type: "IN",
          movement_category: "RETURN",
          sales_order_id: order.id,
          quantity_delta: item.quantity,
          stock_before: before,
          stock_after: after,
          user_id: profile.id,
          notes: `${action === "cancel_order" ? "Cancel" : "Retur"} ${order.order_no}: ${reason}`,
        });

        await recordBatchReceipt({
          variantId: item.variant_id,
          qty: item.quantity,
          sourceReferenceId: retNo,
          sourceType: "adjustment",
          userId: profile.id,
        });

        await admin.from("sales_returns").insert({
          return_no: `${retNo}-${item.sku}`,
          sales_order_id: order.id,
          variant_id: item.variant_id,
          quantity: item.quantity,
          refund_amount: item.line_total,
          reason,
          restocked: true,
          warehouse_reference_no: retNo,
          created_by: profile.id,
        });
      }
    }

    // Finance refund if order was PAID
    if (order.payment_status === "PAID" && order.payment_account_id && Number(order.total_amount) > 0) {
      const idemp = `REFUND-${order.id}`;
      const { data: existingRefund } = await admin
        .from("finance_transactions")
        .select("id")
        .eq("idempotency_key", idemp)
        .maybeSingle();

      if (!existingRefund) {
        await admin.from("finance_transactions").insert({
          transaction_code: retNo,
          idempotency_key: idemp,
          type: "refund",
          account_id: order.payment_account_id,
          category: "Retur Penjualan",
          amount: Number(order.total_amount),
          transaction_date: new Date().toISOString().slice(0, 10),
          counterparty_name: order.customer_name,
          description: `Refund ${order.order_no}: ${reason}`,
          approval_status: "approved",
          approved_by: profile.id,
          approved_at: new Date().toISOString(),
          created_by: profile.id,
        });

        const { data: acc } = await admin
          .from("finance_accounts")
          .select("current_balance")
          .eq("id", order.payment_account_id)
          .single();
        if (acc) {
          await admin
            .from("finance_accounts")
            .update({ current_balance: Number(acc.current_balance) - Number(order.total_amount) })
            .eq("id", order.payment_account_id);
        }
      }
    }

    await admin
      .from("sales_orders")
      .update({
        order_status: action === "cancel_order" ? "CANCELLED" : "RETURNED",
        payment_status: order.payment_status === "PAID" ? "REFUNDED" : order.payment_status,
        updated_at: new Date().toISOString(),
      })
      .eq("id", order.id);

    await recordAuditLog({
      userId: profile.id,
      appKey: "sales",
      action: action === "cancel_order" ? "SALES_ORDER_CANCELLED" : "SALES_ORDER_RETURNED",
      entityType: "sales_orders",
      entityId: order.id,
      metadata: { order_no: order.order_no, reason, restock },
    });

    return NextResponse.json({ success: true, return_no: retNo });
  }

  // Create Sales Order
  if (!ctx?.permissions.includes("sales.transaction.create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = createOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data order penjualan tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const d = parsed.data;

  if (d.discount_amount > 0 && !ctx.permissions.includes("sales.discount.manage")) {
    return NextResponse.json(
      { error: "Anda tidak memiliki izin sales.discount.manage untuk memberikan diskon." },
      { status: 403 }
    );
  }

  if (d.idempotency_key) {
    const { data: existingOrder } = await admin
      .from("sales_orders")
      .select("id, order_no")
      .eq("idempotency_key", d.idempotency_key)
      .maybeSingle();
    if (existingOrder) {
      return NextResponse.json({ order: existingOrder, deduplicated: true });
    }
  }

  // 1. Validate Warehouse stock availability for all items (prevent overselling)
  const variantIds = d.items.map((i) => i.variant_id);
  const { data: variantRows } = await admin
    .from("product_variants")
    .select("id, sku, is_active, products!inner ( name, is_active ), inventory_balances ( available_qty )")
    .in("id", variantIds);

  const variantMap = new Map((variantRows ?? []).map((v) => [v.id, v]));

  // Aggregate requested qty per variant in case of duplicate lines
  const requestedTotals = new Map<string, number>();
  for (const item of d.items) {
    requestedTotals.set(item.variant_id, (requestedTotals.get(item.variant_id) ?? 0) + item.quantity);
  }

  for (const [vid, reqQty] of requestedTotals.entries()) {
    const v = variantMap.get(vid);
    if (!v || !v.is_active) {
      return NextResponse.json({ error: "SKU tidak aktif atau tidak ditemukan." }, { status: 400 });
    }
    const bal = Array.isArray(v.inventory_balances) ? v.inventory_balances[0] : v.inventory_balances;
    const avail = Number(bal?.available_qty ?? 0);
    if (avail < reqQty) {
      return NextResponse.json(
        { error: `Stok gudang tidak mencukupi untuk SKU ${v.sku} (Tersedia: ${avail}, Diminta: ${reqQty}).` },
        { status: 409 }
      );
    }
  }

  const subtotal = d.items.reduce((s, i) => s + i.quantity * i.unit_price, 0);
  const totalAmount = Math.max(0, subtotal - d.discount_amount);
  const orderNo = genOrderNo("SLS");

  const { data: order, error: orderErr } = await admin
    .from("sales_orders")
    .insert({
      order_no: orderNo,
      idempotency_key: d.idempotency_key || null,
      customer_name: d.customer_name,
      customer_contact: d.customer_contact || null,
      channel: d.channel,
      order_date: d.order_date,
      subtotal,
      discount_amount: d.discount_amount,
      total_amount: totalAmount,
      payment_status: d.payment_status,
      payment_method: d.payment_method,
      payment_account_id: d.payment_account_id || null,
      order_status: "CONFIRMED",
      warehouse_reference_no: orderNo,
      notes: d.notes || null,
      created_by: profile.id,
    })
    .select()
    .single();

  if (orderErr || !order) {
    return NextResponse.json({ error: orderErr?.message ?? "Gagal membuat order" }, { status: 400 });
  }

  // 2. Deduct Warehouse Stock + Record COGS Batches
  let totalCogs = 0;
  const itemInserts = [];

  for (const item of d.items) {
    const v = variantMap.get(item.variant_id)!;
    const prod = Array.isArray(v.products) ? v.products[0] : v.products;

    const { data: adjRes, error: adjErr } = await admin.rpc("adjust_inventory_atomic", {
      p_variant_id: item.variant_id,
      p_delta: -item.quantity,
    });
    if (adjErr) {
      return NextResponse.json(
        { error: `Stok gudang tidak mencukupi untuk SKU ${v.sku}: ${adjErr.message}` },
        { status: 409 }
      );
    }
    const before = Number(adjRes?.stock_before ?? 0);
    const after = Number(adjRes?.stock_after ?? before - item.quantity);

    await admin.from("stock_movements").insert({
      movement_code: `${orderNo}-${v.sku}`,
      variant_id: item.variant_id,
      type: "OUT",
      movement_category: "SALES",
      sales_order_id: order.id,
      quantity_delta: -item.quantity,
      stock_before: before,
      stock_after: after,
      user_id: profile.id,
      notes: `Sales Order ${orderNo} · ${d.customer_name}`,
    });

    const cogsRes = await consumeInventoryBatches({
      variantId: item.variant_id,
      qtyOut: item.quantity,
      movementReference: orderNo,
      userId: profile.id,
    });
    const itemCogs = cogsRes.totalCogs;
    totalCogs += itemCogs;

    itemInserts.push({
      sales_order_id: order.id,
      variant_id: item.variant_id,
      sku: v.sku,
      product_name: prod?.name ?? "Produk",
      quantity: item.quantity,
      unit_price: item.unit_price,
      discount_amount: 0,
      line_total: item.quantity * item.unit_price,
      cogs_amount: itemCogs,
    });
  }

  await admin.from("sales_order_items").insert(itemInserts);

  // 3. Finance Integration (Cash/Bank Income if PAID, Accounts Receivable if UNPAID)
  let financeTxId: string | null = null;
  let arId: string | null = null;

  if (d.payment_status === "PAID" && d.payment_account_id && totalAmount > 0) {
    const { data: tx } = await admin
      .from("finance_transactions")
      .insert({
        transaction_code: orderNo,
        idempotency_key: `SALES-${order.id}`,
        type: "income",
        account_id: d.payment_account_id,
        category: "Penjualan",
        amount: totalAmount,
        transaction_date: d.order_date,
        counterparty_name: d.customer_name,
        description: `Sales ${orderNo} (${d.channel}) · ${d.payment_method}`,
        approval_status: "approved",
        approved_by: profile.id,
        approved_at: new Date().toISOString(),
        created_by: profile.id,
      })
      .select("id")
      .single();

    if (tx) {
      financeTxId = tx.id;
      const { data: acc } = await admin
        .from("finance_accounts")
        .select("current_balance")
        .eq("id", d.payment_account_id)
        .single();
      if (acc) {
        await admin
          .from("finance_accounts")
          .update({ current_balance: Number(acc.current_balance) + totalAmount })
          .eq("id", d.payment_account_id);
      }
    }
  } else if (d.payment_status === "UNPAID" && totalAmount > 0) {
    const { data: ar } = await admin
      .from("accounts_receivable")
      .insert({
        invoice_code: `INV-${orderNo}`,
        customer_name: d.customer_name,
        invoice_date: d.order_date,
        due_date: d.order_date,
        total_amount: totalAmount,
        paid_amount: 0,
        status: "unpaid",
        notes: `Piutang dari Sales Order ${orderNo}`,
        created_by: profile.id,
      })
      .select("id")
      .single();
    if (ar) arId = ar.id;
  }

  await admin
    .from("sales_orders")
    .update({
      total_cogs: totalCogs,
      finance_transaction_id: financeTxId,
      ar_id: arId,
    })
    .eq("id", order.id);

  await recordAuditLog({
    userId: profile.id,
    appKey: "sales",
    action: "SALES_ORDER_CREATED",
    entityType: "sales_orders",
    entityId: order.id,
    metadata: {
      order_no: orderNo,
      total_amount: totalAmount,
      total_cogs: totalCogs,
      payment_status: d.payment_status,
    },
  });

  return NextResponse.json({ order: { ...order, total_cogs: totalCogs } }, { status: 201 });
}
