import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

interface NativeManifest {
    readonly name: "billion-context";
    readonly pi: { readonly extensions: readonly [string] };
}

function isNativeManifest(value: unknown): value is NativeManifest {
    if (typeof value !== "object" || value === null || !("name" in value) ||
        value.name !== "billion-context" || !("pi" in value)) return false;
    const { pi } = value;
    return typeof pi === "object" && pi !== null && "extensions" in pi &&
        Array.isArray(pi.extensions) && pi.extensions.length === 1 &&
        typeof pi.extensions[0] === "string";
}

export async function loadBiliNative(): Promise<(host: object) => unknown> {
    const root = resolve(process.env["BILI_SENPI_PACKAGE_ROOT"] ??
        join(homedir(), ".local", "lib", "node_modules", "billion-context"));
    const manifest: unknown = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    if (!isNativeManifest(manifest)) {
        throw new TypeError(`Expected billion-context with one Pi extension at ${root}`);
    }
    const relativeEntry = manifest.pi.extensions[0];
    const entry = resolve(root, relativeEntry);
    if (isAbsolute(relativeEntry) || !entry.startsWith(root + sep)) {
        throw new TypeError(`Invalid Pi extension entry in ${root}`);
    }
    const imported: unknown = await import(pathToFileURL(entry).href);
    if (typeof imported !== "object" || imported === null ||
        !("default" in imported) || typeof imported.default !== "function") {
        throw new TypeError(`Expected a Pi extension factory at ${entry}`);
    }
    const factory = imported.default;
    return (host) => Reflect.apply(factory, undefined, [host]);
}
