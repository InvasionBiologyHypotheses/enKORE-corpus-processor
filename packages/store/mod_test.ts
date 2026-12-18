import { assertEquals } from "@std/assert";
import { PACKAGE_NAME } from "./mod.ts";

Deno.test("@enkore/store skeleton loads", () => {
  assertEquals(PACKAGE_NAME, "@enkore/store");
});
