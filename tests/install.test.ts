import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const installer = resolve("install.sh");

async function sandbox(run: (fixture: {
    invoke: (args: string[], extra?: Record<string, string>) => { code: number; output: string };
    agent: string; prefix: string; bili: string;
}) => Promise<void>): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), "bili installer "));
    try {
        const prefix = join(dir, "prefix with spaces");
        const agent = join(dir, "agent with spaces");
        const bili = join(dir, "existing bili");
        const bin = join(dir, "bin");
        await mkdir(bin);
        await mkdir(bili);
        await writeFile(join(bili, "package.json"), JSON.stringify({
            name: "billion-context", pi: { extensions: ["./native.js"] },
        }));
        await writeFile(join(bili, "native.js"), "export default () => {};\n");
        await writeFile(join(bin, "omo"), `#!/bin/sh
if [ "\${1-}" = config ]; then
    printf '%s\\n' "$FIXTURE_DISCOVERY"
else
    printf '%s\\n' "$@"
fi
`, { mode: 0o755 });
        await writeFile(join(bin, "npm"), `#!/bin/sh
case "$*" in
    ci) exit 0 ;;
    'run build')
        [ "\${FIXTURE_BUILD_FAIL-}" != 1 ] || exit 15
        mkdir -p dist
        printf '%s\\n' 'export default () => {};' > dist/index.js
        ;;
    *) exit 99 ;;
esac
`, { mode: 0o755 });
        const env = {
            ...process.env, PATH: `${bin}:${process.env["PATH"]}`,
            BILI_SENPI_INSTALL_PREFIX: prefix, BILI_SENPI_PACKAGE_ROOT: bili,
            FIXTURE_DISCOVERY: JSON.stringify({ version: 1, ok: true, dir: agent }),
        };
        function invoke(args: string[], extra?: Record<string, string>) {
            const result = Bun.spawnSync(args, { cwd: dir, env: { ...env, ...extra } });
            return { code: result.exitCode, output: result.stdout.toString() + result.stderr.toString() };
        }
        await run({ invoke, agent, prefix, bili });
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

test("invocation without a mode prints both choices and creates no install", async () => {
    await sandbox(async ({ invoke, prefix }) => {
        const result = invoke(["sh", installer]);
        expect(result.code).toBe(0);
        expect(result.output).toContain("--auto");
        expect(result.output).toContain("--launcher");
        const invalid = invoke(["sh", installer, "--auto", "--launcher"]);
        expect(invalid.code).not.toBe(0);
        expect(await Bun.file(join(prefix, "bin", "omo-bili")).exists()).toBe(false);
    });
});

test("auto installation uses the reported agent directory and can be repeated", async () => {
    await sandbox(async ({ invoke, agent }) => {
        for (const _ of [1, 2]) {
            const result = invoke(["sh", installer, "--auto"]);
            expect(result.code, result.output).toBe(0);
        }
        expect(await readdir(join(agent, "extensions"))).toEqual(["billion-context-senpi.ts"]);
    });
});

test("switching modes loads once and forwards arguments from another directory", async () => {
    await sandbox(async ({ invoke, agent, prefix }) => {
        expect(invoke(["sh", installer, "--auto"]).code).toBe(0);
        expect(invoke(["sh", installer, "--launcher"]).code).toBe(0);
        expect(await readdir(join(agent, "extensions"))).toEqual([]);
        const result = invoke([join(prefix, "bin", "omo-bili"), "--model", "test model", "prompt"]);
        expect(result.code, result.output).toBe(0);
        expect(result.output.trim().split("\n")).toEqual([
            "-e", expect.stringContaining("/billion-context-senpi/"), "--model", "test model", "prompt",
        ]);
        expect(invoke(["sh", installer, "--auto"]).code).toBe(0);
        expect(await Bun.file(join(prefix, "bin", "omo-bili")).exists()).toBe(false);
    });
});

test("a failed update preserves the installed launcher and an unmanaged entry is protected", async () => {
    await sandbox(async ({ invoke, prefix, agent }) => {
        const launcher = join(prefix, "bin", "omo-bili");
        expect(invoke(["sh", installer, "--launcher"]).code).toBe(0);
        const original = await readFile(launcher, "utf8");
        expect(invoke(["sh", installer, "--launcher"], { FIXTURE_BUILD_FAIL: "1" }).code).not.toBe(0);
        expect(await readFile(launcher, "utf8")).toBe(original);

        await mkdir(join(agent, "extensions"), { recursive: true });
        const entry = join(agent, "extensions", "billion-context-senpi.ts");
        await writeFile(entry, "// custom extension\n");
        expect(invoke(["sh", installer, "--auto"]).code).not.toBe(0);
        expect(await readFile(entry, "utf8")).toBe("// custom extension\n");
        expect(await readFile(launcher, "utf8")).toBe(original);
    });
});
