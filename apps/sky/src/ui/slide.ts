import { createAttachmentKey } from "svelte/attachments";
import { dragFeedback } from "./haptics.svelte";

// Keep normal button clicks and keyboard activation. Once the pointer moves
// far enough, the group captures it and commits just the final button.
export const sliding = { [createAttachmentKey()]: slide };
function slide(node: HTMLElement) {
  let pointer = -1,
    x = 0,
    y = 0;
  let active: HTMLButtonElement | undefined;
  let buttons: HTMLButtonElement[] = [];
  const down = (event: PointerEvent) => {
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      !(event.target instanceof Element)
    )
      return;
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    pointer = event.pointerId;
    x = event.clientX;
    y = event.clientY;
    active = button;
    buttons = [...node.querySelectorAll("button")];
    button.setPointerCapture(pointer);
  };
  function move(event: PointerEvent) {
    if (pointer !== event.pointerId) return;
    if (!node.hasPointerCapture(pointer)) {
      if (Math.hypot(event.clientX - x, event.clientY - y) < 5) return;
      node.setPointerCapture(pointer);
    }
    const rect = node.getBoundingClientRect();
    const dx = event.clientX - rect.left,
      dy = event.clientY - rect.top;
    const inside =
      dx >= -10 && dy >= -10 && dx <= rect.width + 10 && dy <= rect.height + 10;
    const distance = (b: HTMLButtonElement) =>
      Math.hypot(
        dx - b.offsetLeft - b.offsetWidth / 2,
        dy - b.offsetTop - b.offsetHeight / 2,
      );
    const next = inside
      ? buttons.reduce((a, b) => (distance(a) <= distance(b) ? a : b))
      : undefined;
    if (next && active !== next) dragFeedback(event, "option");
    active?.removeAttribute("data-preview");
    active = next;
    node.toggleAttribute("data-sliding", !!next);
    if (!next) return;
    next.setAttribute("data-preview", "");
    const left = Math.max(
      0,
      Math.min(
        buttons.at(-1)!.offsetLeft - buttons[0].offsetLeft,
        dx - next.offsetWidth / 2 - buttons[0].offsetLeft,
      ),
    );
    node.style.setProperty("--slide-x", left + "px");
    node.style.setProperty(
      "--slide-y",
      next.offsetTop - buttons[0].offsetTop + "px",
    );
  }
  function end(event: PointerEvent) {
    if (
      event.pointerId !== pointer ||
      (event.type === "lostpointercapture" && event.target !== node)
    )
      return;
    const target = active;
    const commit =
      event.type === "pointerup" && node.hasPointerCapture(pointer);
    pointer = -1;
    active?.removeAttribute("data-preview");
    active = undefined;
    buttons = [];
    node.removeAttribute("data-sliding");
    node.style.removeProperty("--slide-x");
    node.style.removeProperty("--slide-y");
    if (commit) target?.click();
  }
  const controller = new AbortController();
  const options = { signal: controller.signal };
  node.addEventListener("pointerdown", down, options);
  node.addEventListener("pointermove", move, options);
  node.addEventListener("pointerup", end, options);
  node.addEventListener("pointercancel", end, options);
  node.addEventListener("lostpointercapture", end, options);
  return () => controller.abort();
}
