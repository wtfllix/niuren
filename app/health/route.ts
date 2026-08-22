export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { status: "ok", service: "niuren-tanhua", timestamp: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
