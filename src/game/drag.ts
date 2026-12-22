import { Component, Mount } from "@effect/ui"
import { Effect } from "effect"

/** How far a press may slip, in pixels, before the piece comes along. */
const SLIP = 4

/**
 * Keeps how far the pointer has come since it was pressed in `--drag-x` and
 * `--drag-y`, where the held piece reads it. The Model only hears which square
 * the pointer is over, so the pitch isn't drawn again for every pixel.
 */
export const TrackDrag = Mount.make("TrackDrag", {}, (node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const listening = new AbortController()
      const { signal } = listening
      let start: { id: number; x: number; y: number } | null = null
      const offset = (x: number, y: number) => {
        node.style.setProperty("--drag-x", `${x}px`)
        node.style.setProperty("--drag-y", `${y}px`)
      }
      node.addEventListener("pointerdown", (event) => {
        // A touch belongs to the square it began on. Freed, it enters the
        // squares it passes and is lifted on the last one, as a mouse is.
        if (
          event.target instanceof Element &&
          event.target.hasPointerCapture(event.pointerId)
        ) event.target.releasePointerCapture(event.pointerId)
        start = { id: event.pointerId, x: event.clientX, y: event.clientY }
        offset(0, 0)
      }, { signal })
      document.addEventListener("pointermove", (event) => {
        if (start === null || event.pointerId !== start.id) return
        const x = event.clientX - start.x
        const y = event.clientY - start.y
        if (Math.hypot(x, y) > SLIP) offset(x, y)
      }, { signal })
      const end = () => {
        start = null
      }
      document.addEventListener("pointerup", end, { signal })
      document.addEventListener("pointercancel", end, { signal })
      return listening
    }),
    (listening) => Effect.sync(() => listening.abort())
  ).pipe(Effect.as(Component.noop)))
