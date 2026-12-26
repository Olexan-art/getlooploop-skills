// scripts/lib/brandmark.mjs is generated from assets/brand; a changed asset without a rebuild
// would ship the old picture. Also keeps the marks small: they are in every report.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { brandmarkModule } from "../tools/brandmark.mjs";
import { GLL_MARK, GLL_MARK_LIGHT, GLLMOLFAR_ICON } from "../scripts/lib/brandmark.mjs";

// A checkout on Windows may write CRLF; line endings are not part of the picture.
const lf = (text) => text.replace(/\r\n/g, "\n");

test("brandmark.mjs matches the GetLoopLoop mark asset, and stays small", () => {
  assert.equal(lf(readFileSync(new URL("../scripts/lib/brandmark.mjs", import.meta.url), "utf8")), lf(brandmarkModule()), "out of date — run node tools/brandmark.mjs");
  for (const m of [GLL_MARK, GLL_MARK_LIGHT]) assert.ok(m.startsWith("data:image/webp;base64,") && m.length < 12000, String(m.length));
  assert.ok(GLLMOLFAR_ICON.startsWith("data:image/png;base64,iVBORw0KGgo") && GLLMOLFAR_ICON.length < 13000, String(GLLMOLFAR_ICON.length));
});

test("the generated files are kept with LF in every checkout", () => {
  const file = new URL("../../../.gitattributes", import.meta.url);
  if (!existsSync(file)) return; // the skill folder on its own, outside the repository
  const rules = readFileSync(file, "utf8");
  for (const path of ["skills/vectorscope/dist/**/*.mjs", "skills/vectorscope/scripts/lib/brandmark.mjs"]) assert.ok(rules.includes(`${path} text eol=lf`), path);
});
