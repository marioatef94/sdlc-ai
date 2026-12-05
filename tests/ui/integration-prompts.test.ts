import { describe, expect, it } from "../test-api.js";
import {
  CATALOG_PAGE_SIZE,
  OTHER_CHOICE_VALUE,
  paginateChoices,
} from "../../src/ui/integration-prompts.js";

describe("catalog picker pagination", () => {
  it("returns every item on one page when the list is smaller than the page size", () => {
    const items = Array.from({ length: 3 }, (_, i) => `item-${i}`);
    const { pageItems, pageCount, page } = paginateChoices(items, 0);
    expect(pageItems).toEqual(items);
    expect(pageCount).toBe(1);
    expect(page).toBe(0);
  });

  it("splits into the expected number of pages at an exact boundary", () => {
    const items = Array.from({ length: CATALOG_PAGE_SIZE * 2 }, (_, i) => `item-${i}`);
    const first = paginateChoices(items, 0);
    const second = paginateChoices(items, 1);
    expect(first.pageItems).toHaveLength(CATALOG_PAGE_SIZE);
    expect(second.pageItems).toHaveLength(CATALOG_PAGE_SIZE);
    expect(first.pageCount).toBe(2);
    expect(second.pageItems[0]).toBe(`item-${CATALOG_PAGE_SIZE}`);
  });

  it("gives a short final page when the count doesn't divide evenly", () => {
    const items = Array.from({ length: CATALOG_PAGE_SIZE + 2 }, (_, i) => `item-${i}`);
    const last = paginateChoices(items, 1);
    expect(last.pageItems).toHaveLength(2);
    expect(last.pageCount).toBe(2);
  });

  it("clamps an out-of-range page instead of returning an empty slice past the end", () => {
    const items = Array.from({ length: CATALOG_PAGE_SIZE }, (_, i) => `item-${i}`);
    const clamped = paginateChoices(items, 5);
    expect(clamped.page).toBe(0);
    expect(clamped.pageItems).toEqual(items);
  });

  it("reports exactly one page of zero real items for an empty (e.g. zero search-result) list", () => {
    const { pageItems, pageCount } = paginateChoices([], 0);
    expect(pageItems).toEqual([]);
    expect(pageCount).toBe(1);
  });

  it("exposes a distinct virtual sentinel for the always-last Other choice", () => {
    // Other is appended by the prompt itself, never by paginateChoices — this
    // just pins the sentinel's identity so it can never collide with a real
    // catalog id (which must match ^[a-z][a-z0-9-]*$ per the extension schema).
    expect(OTHER_CHOICE_VALUE).not.toMatch(/^[a-z][a-z0-9-]*$/);
  });
});
