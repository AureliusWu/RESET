/** Follow the player's visible route to an existing toolbar control. */
export async function clickViewControl(page, id) {
  const control = page.locator(`[data-control="${id}"]`);
  const more = page.locator('[data-reset-control="more"]');
  if (!await control.isVisible() && await more.isVisible() && await more.getAttribute('aria-expanded') === 'false') {
    await more.click();
  }
  // Keep the normal click semantics. A disabled or inaccessible action must
  // still fail on the same presentation surface the player uses.
  await control.click();
}
