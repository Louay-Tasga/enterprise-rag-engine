import { describe, it, expect } from "vitest";
import { readEvents, safeExternal } from "./api";
describe("stream transport", () => {
  it("parses SSE across arbitrary UTF-8 and frame boundaries", async () => {
    const encoder = new TextEncoder();
    const input = encoder.encode(
      'event: token\ndata: "Café [S1]"\n\nevent: done\ndata: {"message_id":"a"}\n\n',
    );
    const stream = new ReadableStream({
      start(c) {
        for (let i = 0; i < input.length; i += 3)
          c.enqueue(input.slice(i, i + 3));
        c.close();
      },
    });
    const received: unknown[] = [];
    await readEvents(new Response(stream), (kind, data) =>
      received.push([kind, data]),
    );
    expect(received).toEqual([
      ["token", "Café [S1]"],
      ["done", { message_id: "a" }],
    ]);
  });
  it("rejects executable and malformed booking links", () => {
    expect(safeExternal("javascript:alert(1)")).toBe("");
    expect(safeExternal("not a url")).toBe("");
    expect(safeExternal("https://example.com/book")).toBe(
      "https://example.com/book",
    );
  });
});
