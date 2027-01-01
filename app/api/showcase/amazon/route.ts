import { resolveShowcaseAmazon } from "@/lib/showcaseAmazon";
import { readShowcaseHome } from "@/services/showcaseHome";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return resolveShowcaseAmazon(request, readShowcaseHome);
}

export function HEAD(request: Request) {
  return resolveShowcaseAmazon(request, readShowcaseHome);
}
