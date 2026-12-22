// Credits in words (approved rule, README parts 174 and 176): "קרדיט אחד", "6 קרדיטים", never "(6 ✦)".
export function creditsInWords(n: number): string {
  if (n === 1) return 'קרדיט אחד';
  if (n === 2) return '2 קרדיטים';
  return `${n} קרדיטים`;
}
