import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const AUDIT_SCRIPT = path.resolve("hooks/audit-slop.mjs");

function runCliStrict(filePath, content) {
  fs.writeFileSync(filePath, content, "utf8");
  return spawnSync(process.execPath, [AUDIT_SCRIPT, "--strict", filePath], {
    encoding: "utf8",
  });
}

test("Mendeteksi warna AI slop (indigo/purple) dan meloloskan warna netral", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "klenvo-ui-"));
  const badRes = runCliStrict(
    path.join(tmpDir, "BadHero.tsx"),
    `<div className="bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500">Hi</div>`
  );
  const goodRes = runCliStrict(
    path.join(tmpDir, "GoodHero.tsx"),
    `<div className="bg-[#FAF9F6] border border-zinc-200 text-zinc-900">Hi</div>`
  );
  fs.rmSync(tmpDir, { recursive: true, force: true });

  assert.equal(badRes.status, 1);
  assert.match(badRes.stderr, /ai-colors/);
  assert.equal(goodRes.status, 0);
});

test("Mendeteksi N+1 query di dalam loop dan meloloskan batch query", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "klenvo-n1-"));
  const badRes = runCliStrict(
    path.join(tmpDir, "users.ts"),
    `for (const id of ids) { const u = await db.Query("SELECT * FROM users WHERE id = ?", id); }`
  );
  const goodRes = runCliStrict(
    path.join(tmpDir, "users-clean.ts"),
    `const users = await db.Query("SELECT id, name FROM users WHERE id IN (?)", ids);`
  );
  fs.rmSync(tmpDir, { recursive: true, force: true });

  assert.equal(badRes.status, 1);
  assert.match(badRes.stderr, /n-plus-one/);
  assert.equal(goodRes.status, 0);
});

test("Zero-config auto-detect memblokir float pada nominal uang tanpa .klenvorc.json", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "klenvo-fintech-auto-"));
  const badRes = runCliStrict(
    path.join(tmpDir, "ledger.go"),
    `package ledger
type Transfer struct { Amount float64 }`
  );
  fs.rmSync(tmpDir, { recursive: true, force: true });

  assert.equal(badRes.status, 1);
  assert.match(badRes.stderr, /fintech:float-money/);
});

test("Zero-config auto-detect memblokir alokasi frame loop pada kode 3D/GameDev tanpa .klenvorc.json", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "klenvo-gamedev-auto-"));
  const badRes = runCliStrict(
    path.join(tmpDir, "scene.js"),
    `function animate() { requestAnimationFrame(animate); const v = new THREE.Vector3(); }`
  );
  fs.rmSync(tmpDir, { recursive: true, force: true });

  assert.equal(badRes.status, 1);
  assert.match(badRes.stderr, /gamedev:frame-alloc/);
});

test("Mode --fix menghormati komentar klenvo-ignore dan tidak menimpa warna desain klien", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "klenvo-fix-ignore-"));
  const targetFile = path.join(tmpDir, "BrandHero.tsx");
  const initialCode = [
    `const brandHex = "#6366f1"; // klenvo-ignore`,
    `const slopHex = "#6366f1";`,
    `// klenvo-ignore-start`,
    `const customGradient = "from-indigo-600 via-purple-600";`,
    `// klenvo-ignore-end`,
  ].join("\n");

  fs.writeFileSync(targetFile, initialCode, "utf8");
  execFileSync(process.execPath, [AUDIT_SCRIPT, "--fix", targetFile], { encoding: "utf8" });

  const result = fs.readFileSync(targetFile, "utf8");
  fs.rmSync(tmpDir, { recursive: true, force: true });

  assert.match(result, /const brandHex = "#6366f1"; \/\/ klenvo-ignore/);
  assert.match(result, /const slopHex = "#18181B";/);
  assert.match(result, /const customGradient = "from-indigo-600 via-purple-600";/);
});

test("Komentar blok multi-baris, file JSON, dan variasi payload hook target_file berjalan tanpa false positive", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "klenvo-edge-cases-"));

  const tsFile = path.join(tmpDir, "service.ts");
  const resComment = runCliStrict(
    tsFile,
    `/* Example loop for SELECT * FROM accounts */\nexport const ok = true;`
  );

  const jsonFile = path.join(tmpDir, "schema.json");
  const resJson = runCliStrict(
    jsonFile,
    JSON.stringify({ description: "Query template for SELECT * FROM orders" })
  );

  const cleanFile = path.join(tmpDir, "Clean.tsx");
  fs.writeFileSync(cleanFile, `export const Card = () => <div className="bg-white border border-zinc-200">OK</div>;`, "utf8");
  const hookOut = execFileSync(process.execPath, [AUDIT_SCRIPT], {
    input: JSON.stringify({ tool_input: { target_file: cleanFile } }),
    encoding: "utf8",
  });

  fs.rmSync(tmpDir, { recursive: true, force: true });

  assert.equal(resComment.status, 0);
  assert.equal(resJson.status, 0);
  assert.equal(hookOut.trim(), "");
});

test("File SVG, .env.example, dan binary tidak memicu false positive atau error", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "klenvo-safe-files-"));
  const svgRes = runCliStrict(
    path.join(tmpDir, "logo.svg"),
    `<svg><path fill="#6366f1" d="M0 0h10v10H0z"/></svg>`
  );
  const envRes = runCliStrict(
    path.join(tmpDir, ".env.example"),
    `API_KEY="your_api_key_placeholder_here"`
  );
  fs.rmSync(tmpDir, { recursive: true, force: true });

  assert.equal(svgRes.status, 0);
  assert.equal(envRes.status, 0);
});


function withTmpDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "klenvo-test-"));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function run(args, options = {}) {
  return spawnSync(process.execPath, [AUDIT_SCRIPT, ...args], { encoding: "utf8", ...options });
}

const FAKE_SECRET = "abcd1234efgh5678ijkl";

test("Hook PostToolUse mengirim peringatan lewat additionalContext", () => {
  withTmpDir((dir) => {
    const file = path.join(dir, "Bad.tsx");
    fs.writeFileSync(file, `<div className="shadow-2xl" />`);
    const res = run([], { input: JSON.stringify({ hook_event_name: "PostToolUse", tool_input: { file_path: file } }) });
    assert.equal(res.status, 0);
    const out = JSON.parse(res.stdout).hookSpecificOutput;
    assert.equal(out.hookEventName, "PostToolUse");
    assert.match(out.additionalContext, /heavy-elevation/);
  });
});

test("Audit folder memeriksa isi folder dan path yang tidak ada dianggap gagal", () => {
  withTmpDir((dir) => {
    fs.mkdirSync(path.join(dir, "src"));
    fs.writeFileSync(path.join(dir, "src", "ok.js"), "export const a = 1;");
    assert.equal(run(["--strict", dir]).status, 0);

    fs.writeFileSync(path.join(dir, "src", "Bad.tsx"), `<div className="shadow-2xl" />`);
    const strict = run(["--strict", dir]);
    assert.equal(strict.status, 1);
    assert.match(strict.stderr, /Bad\.tsx/);

    const normal = run([dir]);
    assert.equal(normal.status, 0);
    assert.match(normal.stdout, /heavy-elevation/);

    assert.equal(run(["--strict", path.join(dir, "missing")]).status, 2);
  });
});

test("Preset IoT mendeteksi new char[] dan String dengan nama panjang", () => {
  withTmpDir((dir) => {
    for (const [name, body] of [["a.ino", "char* b = new char[10];"], ["b.ino", `String msg = "x";`]]) {
      const res = runCliStrict(path.join(dir, name), `void setup() {}\nvoid loop() {\n  ${body}\n}`);
      assert.match(res.stderr, /iot:loop-heap-alloc/, body);
    }
  });
});

test("Kredensial di JSON, .env, dan YAML terdeteksi tanpa menandai placeholder", () => {
  withTmpDir((dir) => {
    const bad = { "a.json": `{"api_key": "${FAKE_SECRET}"}`, ".env": `STRIPE_API_KEY=${FAKE_SECRET}`, "a.yml": `password: ${FAKE_SECRET}` };
    for (const [name, text] of Object.entries(bad)) {
      assert.match(runCliStrict(path.join(dir, name), text).stderr, /hardcoded-secret/, name);
    }
    const good = {
      "ok.yml": "password: ${{ secrets.DB_PASSWORD_2024 }}\naccess_token: descriptionwords",
      ".env.local": "API_KEY=your_api_key_12345",
      ".env.example": `API_KEY=${FAKE_SECRET}`,
    };
    for (const [name, text] of Object.entries(good)) {
      assert.equal(runCliStrict(path.join(dir, name), text).status, 0, name);
    }
  });
});

test("File .env yang diabaikan git tidak ditandai", (t) => {
  withTmpDir((dir) => {
    if (spawnSync("git", ["init", "-q"], { cwd: dir }).status !== 0) return t.skip("git tidak tersedia");
    fs.writeFileSync(path.join(dir, ".gitignore"), ".env\n");
    assert.equal(runCliStrict(path.join(dir, ".env"), `API_KEY=${FAKE_SECRET}`).status, 0);
  });
});

test("Aturan kustom yang lambat atau tidak valid dilewati, aturan lain tetap jalan", () => {
  withTmpDir((dir) => {
    const rules = [
      { id: "slow", pattern: "^(a|aa)+$" },
      { id: "bad-flags", pattern: "a", flags: "zz" },
      { id: "good", pattern: "!" },
    ];
    fs.writeFileSync(path.join(dir, ".klenvorc.json"), JSON.stringify({ presets: ["constructor"], rules }));
    const file = path.join(dir, "a.js");
    fs.writeFileSync(file, "a".repeat(60) + "!");
    const res = run([file], { timeout: 10_000 });
    assert.equal(res.status, 0);
    assert.match(res.stdout, /custom:good/);
    assert.match(res.stderr, /"slow" skipped/);
    assert.match(res.stderr, /"bad-flags" skipped/);
  });
});

test("Mode --fix mempertahankan akhir baris CRLF dan LF", () => {
  withTmpDir((dir) => {
    const file = path.join(dir, "a.js");
    fs.writeFileSync(file, `const a = "#6366f1";\r\nconst b = 1;\nconst c = 2;\r\n`);
    run(["--fix", file]);
    assert.equal(fs.readFileSync(file, "utf8"), `const a = "#18181B";\r\nconst b = 1;\nconst c = 2;\r\n`);
  });
});

test("Format hook setiap agent dibaca dan dijawab sesuai formatnya", () => {
  withTmpDir((dir) => {
    const bad = `<div className="shadow-2xl" />`;
    const patch = "*** Begin Patch\n*** Update File: codex.tsx\n@@\n-a\n+b\n*** Add File: codex2.tsx\n+x\n*** End Patch";
    const at = (name) => path.join(dir, name);
    for (const name of ["codex", "codex2", "cursor", "gemini", "copilot", "copilot2", "windsurf"]) fs.writeFileSync(at(name + ".tsx"), bad);
    const hook = (payload, agent) => run(agent ? ["--agent=" + agent] : [], { input: JSON.stringify(payload) });

    const codex = hook({ hook_event_name: "PostToolUse", cwd: dir, tool_name: "apply_patch", tool_input: { command: patch } });
    const codexText = JSON.parse(codex.stdout).hookSpecificOutput.additionalContext;
    assert.match(codexText, /codex\.tsx/);
    assert.match(codexText, /codex2\.tsx/);

    const cursor = hook({ hook_event_name: "postToolUse", tool_name: "Write", tool_input: { file_path: at("cursor.tsx") } }, "cursor");
    assert.match(JSON.parse(cursor.stdout).additional_context, /heavy-elevation/);

    const gemini = hook({ hook_event_name: "AfterTool", cwd: dir, tool_name: "replace", tool_input: { file_path: "gemini.tsx" } }, "gemini");
    const geminiOut = JSON.parse(gemini.stdout).hookSpecificOutput;
    assert.equal(geminiOut.hookEventName, "AfterTool");
    assert.match(geminiOut.additionalContext, /heavy-elevation/);

    const copilot = hook({ cwd: dir, toolName: "edit", toolArgs: JSON.stringify({ path: at("copilot.tsx") }) }, "copilot");
    assert.match(JSON.parse(copilot.stdout).additionalContext, /heavy-elevation/);
    const copilotPatch = hook({ cwd: dir, toolName: "apply_patch", toolArgs: "*** Begin Patch\n*** Update File: copilot2.tsx\n*** End Patch" }, "copilot");
    assert.match(JSON.parse(copilotPatch.stdout).additionalContext, /copilot2\.tsx/);

    const windsurf = hook({ agent_action_name: "post_write_code", tool_info: { file_path: at("windsurf.tsx") } }, "windsurf");
    assert.equal(windsurf.status, 2);
    assert.match(windsurf.stderr, /heavy-elevation/);

    for (const input of ["", "null", "not json", "{}", '{"tool_input":null}', '{"tool_input":{"command":"npm test"}}']) {
      const res = run([], { input });
      assert.equal(res.status, 0, input);
      assert.equal(res.stdout + res.stderr, "", input);
    }
  });
});

function install(home, args = []) {
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.COPILOT_HOME;
  return spawnSync(process.execPath, [path.resolve("scripts/install.mjs"), ...args], { encoding: "utf8", env });
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

test("Installer tanpa agent terdeteksi hanya memasang skill dan command", () => {
  withTmpDir((home) => {
    assert.equal(install(home).status, 0);
    assert.deepEqual(fs.readdirSync(home).sort(), [".agents", ".claude", ".klenvo"]);
    const command = fs.readFileSync(path.join(home, ".claude", "commands", "klenvo", "audit.md"), "utf8");
    const scriptPath = command.match(/node "([^"]+)"/)[1];
    assert.ok(fs.existsSync(scriptPath));
    assert.equal(install(home, ["--agents=unknown"]).status, 1);
  });
});

test("Installer memasang hook sekali per agent dan mempertahankan pengaturan pengguna", () => {
  withTmpDir((home) => {
    const cursorPath = path.join(home, ".cursor", "hooks.json");
    const geminiPath = path.join(home, ".gemini", "settings.json");
    fs.mkdirSync(path.dirname(cursorPath), { recursive: true });
    fs.mkdirSync(path.dirname(geminiPath), { recursive: true });
    fs.writeFileSync(cursorPath, JSON.stringify({ version: 1, hooks: { afterFileEdit: [{ command: "format.sh" }, { command: 'node "x/audit-slop.mjs"' }] } }));
    fs.writeFileSync(geminiPath, JSON.stringify({ theme: "Dark", hooks: { AfterTool: [{ matcher: "x", hooks: [{ type: "command", command: "mine" }] }] } }));

    const args = ["--agents=cursor,gemini,copilot,windsurf"];
    assert.equal(install(home, args).status, 0);
    assert.equal(install(home, args).status, 0);

    const cursor = readJson(cursorPath);
    assert.deepEqual(cursor.hooks.afterFileEdit, [{ command: "format.sh" }]);
    assert.equal(cursor.hooks.postToolUse.length, 1);
    assert.ok(fs.existsSync(cursor.hooks.postToolUse[0].command.match(/^node "(.+)" --agent=cursor$/)[1]));

    const gemini = readJson(geminiPath);
    assert.equal(gemini.theme, "Dark");
    assert.equal(gemini.hooks.AfterTool.length, 2);
    assert.equal(gemini.hooks.AfterTool[0].hooks[0].command, "mine");

    assert.equal(readJson(path.join(home, ".copilot", "hooks", "klenvo.json")).hooks.postToolUse.length, 1);
    assert.equal(readJson(path.join(home, ".codeium", "windsurf", "hooks.json")).hooks.post_write_code.length, 1);
  });
});

test("Konfigurasi agent yang rusak tidak ditimpa dan agent lain tetap dipasang", () => {
  withTmpDir((home) => {
    const cursorPath = path.join(home, ".cursor", "hooks.json");
    fs.mkdirSync(path.dirname(cursorPath), { recursive: true });
    fs.writeFileSync(cursorPath, "{ broken");
    const res = install(home, ["--agents=cursor,windsurf"]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /left unchanged/);
    assert.equal(fs.readFileSync(cursorPath, "utf8"), "{ broken");
    assert.ok(fs.existsSync(path.join(home, ".codeium", "windsurf", "hooks.json")));
  });
});

test("Kredensial camelCase, kebab-case, dan JWT terdeteksi tanpa menandai nilai biasa", () => {
  withTmpDir((dir) => {
    const file = path.join(dir, "config.ts");
    const jwt = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0In0", "c2lnbmF0dXJlMTIz"].join(".");
    const bad = [
      `const apiKey = "${FAKE_SECRET}";`,
      `const apiKey: string = "${FAKE_SECRET}";`,
      `{ accessToken: "${jwt}" }`,
      `{ "api-key": "${FAKE_SECRET}" }`,
      `const clientSecret = '${FAKE_SECRET}';`,
      `const authToken = "Ab1/${FAKE_SECRET}+Zz==";`,
      `api_key = "abcdefghijklmnop"`,
    ];
    for (const line of bad) assert.match(runCliStrict(file, line).stderr, /hardcoded-secret/, line);

    const good = [
      `const apiKey = process.env.API_KEY;`,
      `const apiKeyName = { apiKey: "NEXT_PUBLIC_API_KEY_V2" };`,
      `const labels = { accessToken: "settings.accessToken.label" };`,
      `const cookies = { accessToken: "access-token-cookie" };`,
      `const routes = { authToken: "/api/v1/auth/token/refresh" };`,
      `const apiKey = "your-api-key-12345";`,
    ];
    for (const line of good) assert.equal(runCliStrict(file, line).status, 0, line);
  });
});

test("Skor hanya menghitung file yang diperiksa", () => {
  withTmpDir((dir) => {
    for (let i = 0; i < 9; i++) fs.writeFileSync(path.join(dir, `img${i}.svg`), "<svg/>");
    assert.match(run(["--score", dir]).stdout, /not available/);

    fs.writeFileSync(path.join(dir, "Bad.tsx"), `<div className="shadow-2xl" />`);
    const res = run(["--score", dir]);
    assert.equal(res.status, 0);
    assert.match(res.stdout, /75\/100/);
    assert.match(res.stdout, /Checked 1 file\(s\), skipped 9, found 1/);
  });
});
