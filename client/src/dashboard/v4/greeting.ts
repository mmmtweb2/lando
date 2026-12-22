// The home's greeting (README part 179). "שלום, <business name>" read oddly ("שלום, מרפאת שיניים ד"ר …"), and the
// business name already shows in the header. So: the owner's first name when the profile has one, else "שלום!".
// Pure: no React. The profile is the sign-in's user_metadata (first_name / given_name / full_name / name).

const NAME = /^[\p{L}][\p{L}'׳"-]{1,19}$/u;

/** The owner's first name from the sign-in profile, or null when there is none worth greeting with. */
export function ownerFirstName(meta: Record<string, unknown> | null | undefined): string | null {
  if (!meta) return null;
  for (const k of ['first_name', 'given_name', 'full_name', 'name']) {
    const v = meta[k];
    if (typeof v !== 'string') continue;
    const first = v.trim().split(/\s+/)[0] ?? '';
    // an email address, a business-like string or one letter is not a first name
    if (NAME.test(first)) return first;
  }
  return null;
}

export function homeGreeting(firstName: string | null): string {
  return firstName ? `שלום, ${firstName}` : 'שלום!';
}
