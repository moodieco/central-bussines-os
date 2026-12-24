import { NextResponse } from "next/server";
import { getPool } from "@/lib/db/pool";

export async function GET() {
  try {
    await getPool().query("SELECT 1");
    return NextResponse.json({
      ok: true,
      service: "central-business-os",
      database: "postgresql",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        service: "central-business-os",
        database: "postgresql",
        error: err instanceof Error ? err.message : "Database unreachable",
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }
}
