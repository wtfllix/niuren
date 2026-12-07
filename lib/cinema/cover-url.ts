export const cinemaCoverPrefix = "/api/cinema-covers/";
export const cinemaCoverFilename = /^[a-f0-9]{64}\.webp$/;
const cinemaCoverUrlPattern = /^\/api\/cinema-covers\/[a-f0-9]{64}\.webp$/;

export function isValidCinemaCoverUrl(value: string | null | undefined): boolean {
  if (value === null || value === undefined || value === "") return true;
  return cinemaCoverUrlPattern.test(value);
}
