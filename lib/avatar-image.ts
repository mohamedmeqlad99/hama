// Avatar upload rules and crop geometry (pure, so they can be unit-tested).

export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024; // source file; the saved avatar is re-encoded far smaller
export const AVATAR_MIN_SIDE = 96;
export const AVATAR_MAX_SIDE = 8000;
export const AVATAR_OUTPUT = 512;

export type AvatarError = "type" | "size" | "too_small" | "too_large";

export function validateAvatarFile(file: { type: string; size: number }): AvatarError | null {
  if (!(AVATAR_TYPES as readonly string[]).includes(file.type)) return "type";
  if (file.size > AVATAR_MAX_BYTES) return "size";
  return null;
}

export function validateAvatarDimensions(width: number, height: number): AvatarError | null {
  if (Math.min(width, height) < AVATAR_MIN_SIDE) return "too_small";
  if (Math.max(width, height) > AVATAR_MAX_SIDE) return "too_large";
  return null;
}

/**
 * Square source rectangle for a crop. zoom >= 1 shrinks the square; offsets in
 * [-1, 1] pan it across the free space (0 = centred). Always stays inside the image.
 */
export function cropRect(width: number, height: number, zoom: number, offsetX: number, offsetY: number) {
  const side = Math.min(width, height) / Math.max(1, zoom);
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  const x = (width - side) / 2 * (1 + clamp(offsetX));
  const y = (height - side) / 2 * (1 + clamp(offsetY));
  return { x, y, side };
}

export const avatarObjectPath = (userId: string, now = Date.now(), type = "image/webp") => `${userId}/${now}.${type === "image/jpeg" ? "jpg" : type === "image/png" ? "png" : "webp"}`;
