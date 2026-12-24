import { test } from "node:test";
import assert from "node:assert/strict";
import { pokeLeadId } from "./enginePoke";
import { HttpError } from "./http";

test("poke takes one lead id and refuses anything else", () => {
  assert.equal(pokeLeadId({ leadId: " lead-123 " }), "lead-123");
  for (const bad of [undefined, "", "  ", 42, "x".repeat(201)]) {
    assert.throws(() => pokeLeadId({ leadId: bad }), (e: unknown) => e instanceof HttpError && e.status === 400);
  }
});
