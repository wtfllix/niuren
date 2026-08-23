import { runtimeConfigurationErrors } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

export function GET() {
  const configurationErrors = runtimeConfigurationErrors();
  if (configurationErrors.length) {
    return Response.json(
      { status: "error", service: "niuren-tanhua", configuration: "invalid" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json(
    { status: "ok", service: "niuren-tanhua", timestamp: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
