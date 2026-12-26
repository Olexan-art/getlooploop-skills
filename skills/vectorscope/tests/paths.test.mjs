// A reading, an export and a report are made to be shared: nothing of the computer that made them
// (folders, the user's name, file names) may be in them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = (name) => fileURLToPath(new URL(`../scripts/${name}.mjs`, import.meta.url));

test("no local path or user name in the reading, the export, the Markdown and the HTML", () => {
  const root = mkdtempSync(join(tmpdir(), "vectorscope-paths-"));
  const dir = join(root, "private-client-folder");
  try {
    mkdirSync(dir);
    const f = (name) => join(dir, name);
    writeFileSync(f("saved-secret.html"), readFileSync(new URL("./fixtures/removals.html", import.meta.url)));
    writeFileSync(f("robots-secret.txt"), "User-agent: *\nAllow: /\n");
    const env = { ...process.env, GETLOOPLOOP_NO_UPDATE_CHECK: "1" };
    execFileSync(process.execPath, [script("read"), "https://example.org/removals", "--html", f("saved-secret.html"), "--robots", f("robots-secret.txt"), "--out", f("reading.json")], { env });
    const reading = JSON.parse(readFileSync(f("reading.json"), "utf8"));
    assert.match(reading.readAt, /^\d{4}-\d{2}-\d{2}T/);
    writeFileSync(f("groups.json"), JSON.stringify({ groups: [reading.passages.map((p) => p.index)] }));
    execFileSync(process.execPath, [script("lens"), f("reading.json"), f("groups.json"), "--baseline", f("reading.json"), "--json", f("export.json"), "--md", f("report.md"), "--html", f("report.html")], { env });
    const user = userInfo().username;
    for (const name of ["reading.json", "export.json", "report.md", "report.html"]) {
      const text = readFileSync(f(name), "utf8");
      for (const secret of ["private-client-folder", "saved-secret", "robots-secret", homedir(), homedir().replace(/\\/g, "\\\\"), ...(user.length > 4 ? [user] : [])]) {
        assert.ok(!text.includes(secret), `${name} holds "${secret === user ? "the user name" : secret}"`);
      }
      assert.ok(!/[A-Z]:\\+Users|file:\/\/\/|\/home\/\w/.test(text), name);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
