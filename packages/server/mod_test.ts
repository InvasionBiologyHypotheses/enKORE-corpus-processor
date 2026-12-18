import { assertEquals } from "@std/assert";
import { PACKAGE_NAME } from "./mod.ts";

Deno.test("@enkore/server skeleton loads", () => {
  assertEquals(PACKAGE_NAME, "@enkore/server");
});
