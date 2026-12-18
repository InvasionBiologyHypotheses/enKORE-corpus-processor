import { assertEquals } from "@std/assert";
import { PACKAGE_NAME } from "./mod.ts";

Deno.test("@enkore/oai skeleton loads", () => {
  assertEquals(PACKAGE_NAME, "@enkore/oai");
});
