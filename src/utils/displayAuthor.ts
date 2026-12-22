/**
 * Pure helper to hide real author names from readers/guests.
 * - Admin (`isAdmin === true`): returns the real author name (fallback 'Đang cập nhật' if empty).
 * - Reader / Guest (`isAdmin === false`): ALWAYS returns 'Đang cập nhật'.
 */
export function getDisplayAuthor(
  author: string | null | undefined,
  isAdmin: boolean
): string {
  if (!isAdmin) return 'Đang cập nhật';
  const trimmed = typeof author === 'string' ? author.trim() : '';
  return trimmed || 'Đang cập nhật';
}
