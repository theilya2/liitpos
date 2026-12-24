/** Shelf colours, one per category in catalog order. Dark text reads on all of them. */
const TINTS = ["#f6c9a8", "#b9dff2", "#fbdd95", "#ffbfae", "#bfe6cc", "#d9ccf7"] as const;

export function categoryTint(categories: { id: string }[], id: string): string {
  const index = categories.findIndex((category) => category.id === id);
  return index < 0 ? "#ffffff" : TINTS[index % TINTS.length];
}
