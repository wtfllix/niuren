-- Keep bundled announcement images readable while accepting immutable uploads.
-- Replacing the named constraint is atomic and safe to re-run; no content changes.
ALTER TABLE announcements
  DROP CONSTRAINT IF EXISTS announcements_image_url_check,
  ADD CONSTRAINT announcements_image_url_check CHECK (
    image_url IS NULL
    OR image_url ~ '^/api/announcement-images/[a-f0-9]{64}\.webp$'
    OR (
      image_url ~ '^/images/announcements/[A-Za-z0-9][A-Za-z0-9._/-]*\.(avif|gif|jpe?g|png|webp)$'
      AND POSITION('..' IN image_url) = 0
      AND POSITION('//' IN image_url) = 0
    )
  );
