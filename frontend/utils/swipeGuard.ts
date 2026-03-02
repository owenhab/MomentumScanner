/**
 * Shared swipe guard to prevent accidental taps when swiping between tabs.
 *
 * Uses onTouchMove to detect horizontal finger movement in real-time.
 * As soon as the finger moves >10px horizontally, taps are suppressed.
 * The suppression persists for a short cooldown after the swipe ends.
 */

let startX = 0;
let swiping = false;
let suppressUntil = 0;

const SWIPE_THRESHOLD = 10;
const COOLDOWN_MS = 300;

export function onTouchStart(x: number) {
  startX = x;
  swiping = false;
}

export function onTouchMove(x: number) {
  if (!swiping && Math.abs(x - startX) > SWIPE_THRESHOLD) {
    swiping = true;
    suppressUntil = Date.now() + COOLDOWN_MS;
  }
}

export function onTouchEnd() {
  if (swiping) {
    suppressUntil = Date.now() + COOLDOWN_MS;
    swiping = false;
  }
}

export function shouldSuppressTap(): boolean {
  return swiping || Date.now() < suppressUntil;
}
