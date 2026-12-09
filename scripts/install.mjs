import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, cp, lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const source = fileURLToPath(new URL("../", import.meta.url));
const local = join(homedir(), ".local");
const prefix = resolve(process.env.BILI_SENPI_INSTALL_PREFIX ?? local);
const share = join(prefix, "share", "billion-context-senpi");
const marker = "Managed by billion-context-senpi install.sh";

function command(file, args, cwd = process.cwd()) {
    execFileSync(file, args, { cwd, stdio: "inherit" });
}

async function exists(path) {
    try {
        return await lstat(path);
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        return undefined;
    }
}

async function owned(path) {
    return (await exists(path))?.isFile() === true &&
        (await readFile(path, "utf8")).split("\n").slice(0, 2).some(
            (line) => line === `# ${marker}` || line === `// ${marker}`,
        );
}

function shellQuote(path) {
    return `'${path.replaceAll("'", "'\\''")}'`;
}

async function ensureBili() {
    const override = process.env.BILI_SENPI_PACKAGE_ROOT;
    const root = resolve(override ?? join(local, "lib", "node_modules", "billion-context"));
    const manifestPath = join(root, "package.json");
    if (!await exists(manifestPath) && override === undefined) {
        command("npm", ["install", "-g", "billion-context@0.1.219", `--prefix=${local}`]);
    }
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const extensions = manifest.pi?.extensions;
    if (manifest.name !== "billion-context" || !Array.isArray(extensions) ||
        extensions.length !== 1 || typeof extensions[0] !== "string") {
        throw new Error(`Invalid billion-context package at ${root}`);
    }
    const entry = resolve(root, extensions[0]);
    if (isAbsolute(extensions[0]) || !entry.startsWith(root + sep)) {
        throw new Error(`Invalid billion-context extension path in ${root}`);
    }
    await access(entry);
    return root;
}

async function install(mode, lock) {
    const discovery = JSON.parse(execFileSync("omo", ["config", "agent-dir", "--json"], { encoding: "utf8" }));
    if (discovery.version !== 1 || discovery.ok !== true || typeof discovery.dir !== "string" ||
        !isAbsolute(discovery.dir)) throw new Error("OmO did not report an absolute agent directory");

    const auto = join(discovery.dir, "extensions", "billion-context-senpi.ts");
    const launcher = join(prefix, "bin", "omo-bili");
    const selected = mode === "--auto" ? auto : launcher;
    const previous = mode === "--auto" ? launcher : auto;
    if (await exists(selected) && !await owned(selected)) {
        throw new Error(`Refusing to replace unmanaged file ${selected}`);
    }
    if (mode === "--launcher" && await exists(auto) && !await owned(auto)) {
        throw new Error(`Remove or move the existing OmO extension at ${auto} before installing the launcher`);
    }
    const bili = await ensureBili();
    const stage = await mkdtemp(join(lock, "build-"));
    try {
        for (const name of ["package.json", "package-lock.json", "tsconfig.json", "tsconfig.build.json", "src"]) {
            await cp(join(source, name), join(stage, name), { recursive: true });
        }
        command("npm", ["ci"], stage);
        command("npm", ["run", "build"], stage);

        const artifact = join(stage, "artifact");
        const dist = join(stage, "dist");
        await access(join(dist, "index.js"));
        await mkdir(artifact);
        await cp(dist, join(artifact, "dist"), { recursive: true });
        await writeFile(join(artifact, "package.json"), '{"type":"module"}\n');
        const bootstrap = `import activate from "./dist/index.js";\nexport default function (host) {\n` +
            `    process.env.BILI_SENPI_PACKAGE_ROOT ??= ${JSON.stringify(bili)};\n    return activate(host);\n}\n`;
        await writeFile(join(artifact, "extension.js"), bootstrap);
        const digest = createHash("sha256").update(bootstrap);
        for (const name of (await readdir(dist)).sort()) {
            digest.update(name + "\0").update(await readFile(join(dist, name))).update("\0");
        }
        const installed = join(share, digest.digest("hex"));
        if (!await exists(installed)) await rename(artifact, installed);

        const entry = join(installed, "extension.js");
        const content = mode === "--auto"
            ? `// ${marker}\nexport { default } from ${JSON.stringify(pathToFileURL(entry).href)};\n`
            : `#!/bin/sh\n# ${marker}\nBILLION_CONTEXT_PROXY=\${BILLION_CONTEXT_PROXY:-http://127.0.0.1:8787}\n` +
                `export BILLION_CONTEXT_PROXY\nexec omo -e ${shellQuote(entry)} "$@"\n`;
        const directory = dirname(selected);
        await mkdir(directory, { recursive: true });
        const entryStage = await mkdtemp(join(directory, ".bili-senpi-"));
        try {
            const draft = join(entryStage, "entry");
            await writeFile(draft, content, { mode: mode === "--auto" ? 0o644 : 0o755 });
            if (await exists(selected) && !await owned(selected)) throw new Error(`Unmanaged file ${selected}`);
            if (mode === "--launcher" && await exists(auto) && !await owned(auto)) {
                throw new Error(`Unmanaged file ${auto}`);
            }
            const oldSelected = await exists(selected) ? await readFile(selected) : undefined;
            await rename(draft, selected);
            try {
                if (await owned(previous)) await unlink(previous);
            } catch (error) {
                if (oldSelected === undefined) {
                    await unlink(selected);
                } else {
                    await writeFile(draft, oldSelected, { mode: mode === "--auto" ? 0o644 : 0o755 });
                    await rename(draft, selected);
                }
                throw error;
            }
        } finally {
            await rm(entryStage, { recursive: true, force: true });
        }
        console.log(`Installed ${selected}`);
    } finally {
        await rm(stage, { recursive: true, force: true });
    }
}

try {
    const mode = process.argv[2];
    if (mode !== "--auto" && mode !== "--launcher") throw new Error("Select --auto or --launcher");
    await mkdir(share, { recursive: true });
    const lock = join(share, ".install-lock");
    try {
        await mkdir(lock);
    } catch (error) {
        if (error.code !== "EEXIST") throw error;
        throw new Error(`Another install is running or was interrupted. Once it has stopped, remove ${lock} and retry.`);
    }
    try {
        await install(mode, lock);
    } finally {
        await rm(lock, { recursive: true, force: true });
    }
} catch (error) {
    console.error(`Installation failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
}
