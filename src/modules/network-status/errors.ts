/**
 * The text of a thrown value. Kept free of imports: the page imports it eagerly,
 * and the verification code that also uses it loads only with the block inspector.
 */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
