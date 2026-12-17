import { NextResponse } from "next/server";
import { getUserPlatformContext } from "@/lib/core/context";

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ batches: [], deprecated: true });
}

export async function POST() {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(
    { error: "Modul Finishing sementara dinonaktifkan." },
    { status: 410 }
  );
}

export async function PATCH() {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(
    { error: "Modul Finishing sementara dinonaktifkan." },
    { status: 410 }
  );
}
