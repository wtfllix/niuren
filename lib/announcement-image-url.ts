export const announcementImageFilename = /^[a-f0-9]{64}\.webp$/;
export const announcementImagePrefix = "/api/announcement-images/";

export function isValidAnnouncementImageUrl(value: string | null) {
  return value === null || (
    value.startsWith(announcementImagePrefix)
      ? announcementImageFilename.test(value.slice(announcementImagePrefix.length))
      : /^\/images\/announcements\/[A-Za-z0-9][A-Za-z0-9._/-]*\.(?:avif|gif|jpe?g|png|webp)$/.test(value)
        && !value.includes("..") && !value.includes("//", 1)
  );
}
