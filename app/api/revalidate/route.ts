import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { hasBearerSecret } from "@/lib/security";

// Called by the ETL workflows after a successful run so cached data
// (tag: 'etl-data') refreshes within seconds of new rows landing.
// Auth: Authorization: Bearer <REVALIDATE_SECRET>.
export async function POST(request: NextRequest) {
  if (!hasBearerSecret(request, process.env.REVALIDATE_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // expire: 0, so the next request reads the new rows. "max" would serve it the
  // old copy once more and only then refresh.
  revalidateTag("etl-data", { expire: 0 });
  return NextResponse.json({ revalidated: true, tag: "etl-data" });
}
