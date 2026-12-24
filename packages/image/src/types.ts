/** What `openImage` opens. Kept apart from the rest, so that a manifest loads nothing else with it. */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp', 'image/heic', 'image/heif'];

/** The same for a file picker. Some systems do not count HEIC among images and would hide those files. */
export const IMAGE_PICKER = ['image/*', '.heic', '.heif'];
