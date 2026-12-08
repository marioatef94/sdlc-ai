import * as fs from "node:fs";

// Kept free of heavy imports: the CLI entry point loads it on every hook call.
/** The hook payload is a small tool event; anything larger is dropped unread. */
export const SUMMARY_HOOK_INPUT_LIMIT = 1024 * 1024;
/** Longest pause between two parts of the payload before the hook gives up; it restarts whenever data arrives. */
export const SUMMARY_HOOK_STALL_MS = 60_000;

/**
 * Reads at most `limit` bytes from a descriptor. Returns undefined when the input is larger than the limit
 * (reading stops one byte past it) or cannot be read, so an advisory hook never buffers an unbounded payload.
 * Giving up on a stalled writer is reported on stderr. Windows pipe reads block, so there the
 * stall budget does not apply and the host's own hook timeout ends a stalled call.
 */
export function readBoundedInput(fd: number, limit: number = SUMMARY_HOOK_INPUT_LIMIT, stallMs: number = SUMMARY_HOOK_STALL_MS): string | undefined {
  const chunks: Buffer[] = [];
  let total = 0;
  const chunk = Buffer.allocUnsafe(64 * 1024);
  // Measured as elapsed time: counting short waits overran the budget by about a quarter (review-4 N-6).
  let deadline = Date.now() + stallMs;
  try {
    for (;;) {
      let read: number;
      try { read = fs.readSync(fd, chunk, 0, Math.min(chunk.length, limit + 1 - total), null); }
      catch (error) {
        // A non-blocking pipe with no data yet: wait briefly (bounded), do not treat it as a failure.
        if ((error as NodeJS.ErrnoException).code !== "EAGAIN" || Date.now() >= deadline) {
          process.stderr.write("Poimen: gave up waiting for the hook input; run `poimen task summary --last` to see the summary.\n");
          return undefined;
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
        continue;
      }
      deadline = Date.now() + stallMs;
      if (read === 0) break;
      total += read;
      if (total > limit) return undefined;
      chunks.push(Buffer.from(chunk.subarray(0, read)));
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EOF") return undefined;
  }
  return Buffer.concat(chunks).toString("utf8");
}
