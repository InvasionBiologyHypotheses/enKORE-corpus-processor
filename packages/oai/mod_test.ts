import { assertEquals } from "@std/assert";
import { PACKAGE_NAME } from "./mod.ts";

Deno.test("@hik/oai skeleton loads", () => {
  assertEquals(PACKAGE_NAME, "@hik/oai");
});
