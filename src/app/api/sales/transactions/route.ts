import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json(
    {
      error: "Modul Sales telah diarsipkan dan digantikan oleh modul Production.",
      archived: true,
    },
    { status: 410 }
  );
}

export async function POST() {
  return NextResponse.json(
    {
      error: "Modul Sales telah diarsipkan. Transaksi baru tidak diizinkan.",
      archived: true,
    },
    { status: 410 }
  );
}

export async function PATCH() {
  return NextResponse.json(
    {
      error: "Modul Sales telah diarsipkan.",
      archived: true,
    },
    { status: 410 }
  );
}
