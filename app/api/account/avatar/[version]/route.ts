import { readAccountAvatar } from "@/lib/account-avatar-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ version: string }> }) {
  const { version } = await params;
  if (!/^[a-f0-9]{32}$/.test(version)) return new Response(null, { status: 404 });
  const avatar = await readAccountAvatar(version);
  if (!avatar) return new Response(null, { status: 404, headers: { "Cache-Control": "public, max-age=60" } });
  return new Response(new Uint8Array(avatar.image_data), {
    headers: {
      "Content-Type": avatar.mime_type,
      "Content-Length": String(avatar.image_data.length),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      ETag: `"${version}"`,
    },
  });
}
