/** Ignore demo annotations, normalize combining accents, and keep the last two name initials. */
export function avatarInitials(name: string): string {
  const words = name.normalize('NFC').replace(/\([^)]*\)/g, ' ').match(/\p{L}[\p{L}\p{M}]*/gu) ?? [];
  return words.slice(-2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase('vi-VN') || '?';
}
