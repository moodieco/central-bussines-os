import { createAdminClient } from "@/lib/supabase/admin";
import type { AppKey } from "@/types/domain";

export async function recordAuditLog(params: {
  userId: string;
  appKey: AppKey;
  action: string;
  entityType: string;
  entityId?: string | null;
  organizationId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("audit_logs").insert({
      user_id: params.userId,
      app_key: params.appKey,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId ?? null,
      organization_id: params.organizationId ?? null,
      metadata: params.metadata ?? {},
    });

    // Fallback if 0009_core_platform.sql hasn't added app_key/organization_id yet
    if (error && error.message.includes("column")) {
      await admin.from("audit_logs").insert({
        user_id: params.userId,
        action: params.action,
        entity_type: params.entityType,
        entity_id: params.entityId ?? null,
        metadata: {
          app_key: params.appKey,
          ...(params.metadata ?? {}),
        },
      });
    }
  } catch (err) {
    console.error("Failed to record audit log:", err);
  }
}
