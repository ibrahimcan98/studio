export const courseNames = {
  B: 'Başlangıç Kursu (Pre A1)',
  K: 'Konuşma Kursu (A1)',
  A: 'Akademik Kurs (A2)',
  G: 'Gelişim Kursu (B1)',
  GCSE: 'GCSE Türkçe Kursu',
  GRUP: 'Grup Dersi',
  GIFT: 'Hediye Ders',
} as const;

export type CourseCode = keyof typeof courseNames;

// Both K12 and 12K are in use. Bare numbers represent legacy group credits.
export function parseLessonPackage(code: unknown) {
  if (typeof code !== 'string') return null;
  const match = /^(?:([A-Z]+)(\d+)|(\d+)([A-Z]*))$/i.exec(code);
  if (!match) return null;
  const course = (match[1] || match[4] || 'GRUP').toUpperCase() as CourseCode;
  const count = Number(match[2] || match[3]);
  if (!Object.hasOwn(courseNames, course) || !Number.isSafeInteger(count) || count <= 0) return null;
  return { code, course, count };
}
