import { useSyncExternalStore } from "react";
import { z } from "zod";
import { stake, type Confidence } from "./engine";
import type { OptionId } from "./cases";

/**
 * The player's own record for "What happens next?". It lives under its own browser key, apart from
 * the lab's guest and account caches, is never synced, and holds no wallet, account or private work.
 */
export const DAILY_KEY = "qqq.daily.v1";
const MAX = 500;

const option = z.enum(["a", "b", "c"]);
const attempt = z.object({
  choice: option,
  confidence: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  correct: z.boolean(),
  at: z.string().max(40),
});
const entry = z.object({
  first: attempt.optional(),
  seen: z.literal(true).optional(),
  ai: z.object({ letter: option, name: z.string().max(40).optional() }).optional(),
});
const book = z.object({ v: z.literal(1), entries: z.record(z.string().max(260), entry) });
export type Attempt = z.infer<typeof attempt>;
export type Entry = z.infer<typeof entry>;
export type Book = z.infer<typeof book>;
export const EMPTY_BOOK: Book = { v: 1, entries: {} };

/** Records a first attempt. A variation already attempted or already revealed is never counted again. */
export function recordFirst(b: Book, key: string, a: Attempt): { book: Book; counted: boolean } {
  const e = b.entries[key];
  if (e?.first || e?.seen) return { book: b, counted: false };
  return {
    book: trim({ v: 1, entries: { ...b.entries, [key]: { ...e, first: a } } }),
    counted: true,
  };
}
/** Marks a variation as revealed without an attempt, so a later play of it is practice only. */
export function markSeen(b: Book, key: string): Book {
  const e = b.entries[key];
  if (e?.first || e?.seen) return b;
  return trim({ v: 1, entries: { ...b.entries, [key]: { ...e, seen: true } } });
}
export function setAi(b: Book, key: string, ai: { letter: OptionId; name?: string } | null): Book {
  const { ai: _old, ...rest } = b.entries[key] ?? {};
  return trim({ v: 1, entries: { ...b.entries, [key]: ai ? { ...rest, ai } : rest } });
}
function trim(b: Book): Book {
  const keys = Object.keys(b.entries);
  if (keys.length <= MAX) return b;
  return {
    v: 1,
    entries: Object.fromEntries(keys.slice(keys.length - MAX).map((k) => [k, b.entries[k]!])),
  };
}
export function summary(b: Book) {
  const firsts = Object.values(b.entries).flatMap((e) => (e.first ? [e.first] : []));
  const levels = ([1, 2, 3] as Confidence[]).map((c) => {
    const at = firsts.filter((f) => f.confidence === c);
    return { confidence: c, played: at.length, right: at.filter((f) => f.correct).length };
  });
  return {
    played: firsts.length,
    right: firsts.filter((f) => f.correct).length,
    stake: firsts.reduce((sum, f) => sum + stake(f.correct, f.confidence), 0),
    levels,
  };
}
export function parseBook(raw: string | null): Book {
  if (!raw) return EMPTY_BOOK;
  try {
    const got = book.safeParse(JSON.parse(raw));
    return got.success ? got.data : EMPTY_BOOK;
  } catch {
    return EMPTY_BOOK;
  }
}

/* ---------- browser store ---------- */

let current: Book = EMPTY_BOOK;
let loaded = false;
let saved = true;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    current = parseBook(window.localStorage.getItem(DAILY_KEY));
  } catch {
    saved = false;
  }
}
function subscribe(cb: () => void) {
  load();
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== DAILY_KEY) return;
    current = parseBook(e.newValue);
    emit();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}
export function getBook(): Book {
  load();
  return current;
}
/** Applies a change and tries to save it. When the browser refuses storage the record lives for this visit only. */
export function updateBook(change: (b: Book) => Book) {
  load();
  const next = change(current);
  if (next === current) return;
  current = next;
  try {
    window.localStorage.setItem(DAILY_KEY, JSON.stringify(next));
    saved = true;
  } catch {
    saved = false;
  }
  emit();
}
export function clearBook() {
  current = EMPTY_BOOK;
  try {
    window.localStorage.removeItem(DAILY_KEY);
    saved = true;
  } catch {
    saved = false;
  }
  emit();
}
export const useBook = () => useSyncExternalStore(subscribe, getBook, () => EMPTY_BOOK);
/** False when this browser refused to store the record. */
export const useBookSaved = () =>
  useSyncExternalStore(
    subscribe,
    () => saved,
    () => true,
  );
