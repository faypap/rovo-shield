const MAX_LENGTH = 200;

// For text shown in the panel: it must not carry the characters we warn about.
export function clip(text = '') {
  const clean = text
    .replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim();
  return [...clean].slice(0, MAX_LENGTH).join('');
}
