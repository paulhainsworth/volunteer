import { tick } from 'svelte';

/**
 * Moves keyboard focus once the page has updated, for buttons that are replaced when pressed.
 * Focuses the first of these element ids that is on the page.
 */
export async function focusAfterUpdate(...ids) {
  await tick();
  ids.map((id) => document.getElementById(id)).find(Boolean)?.focus();
}

/** The item that takes an item's place in a list once it is removed: the next one, or the one before. */
export function neighborOf(list, item) {
  const index = list.indexOf(item);
  return list[index + 1] ?? list[index - 1] ?? null;
}
