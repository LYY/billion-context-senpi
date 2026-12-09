import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const live = process.env["BILI_OMO_E2E"] === "1";
const mode = process.env["BILI_TEST_INSTALL_MODE"];

function responses(output: Record<string, unknown>, number: number): Response {
    const id = `resp_${number}`;
    function event(type: string, data: object): string {
        return `event: ${type}\ndata: ${JSON.stringify({ ...data, type })}\n\n`;
    }
    const body = [
        event("response.created", { response: { id, status: "in_progress", output: [] } }),
        event("response.output_item.added", { output_index: 0, item: output }),
        event("response.output_item.done", { output_index: 0, item: output }),
        event("response.completed", { response: { id, status: "completed", output: [output],
            usage: { input_tokens: 25, output_tokens: 8, total_tokens: 33 } } }),
    ];
    if (output["type"] === "message") {
        const part = { type: "output_text", text: "EGRESS_OK" };
        body.splice(2, 0,
            event("response.content_part.added", { output_index: 0, content_index: 0, part: { ...part, text: "" } }),
            event("response.output_text.delta", { output_index: 0, content_index: 0, delta: part.text }),
            event("response.content_part.done", { output_index: 0, content_index: 0, part }));
    }
    return new Response(body.join(""), { headers: { "content-type": "text/event-stream" } });
}

test.skipIf(!live)("OmO resumes a session with a Responses tool exchange under bili egress authority", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bili-senpi-e2e-"));
    const packageRoot = process.env["BILI_SENPI_PACKAGE_ROOT"] ??
        join(homedir(), ".local", "lib", "node_modules", "billion-context");
    const omo = process.env["BILI_TEST_OMO"] ?? join(homedir(), ".local", "bin", "omo");
    const model = "gpt-4o";
    const inputFile = join(dir, "fixture.txt");
    const sessionDir = join(dir, "bili-sessions");
    const bodies: unknown[] = [];
    const upstream = Bun.serve({
        hostname: "127.0.0.1", port: 0,
        async fetch(req) {
            if (req.method !== "POST" || new URL(req.url).pathname !== "/v1/responses") {
                return new Response(null, { status: 404 });
            }
            bodies.push(await req.json());
            const n = bodies.length;
            if (n === 2) return responses({
                type: "function_call", id: "fc_read", call_id: "call_read", name: "read",
                arguments: JSON.stringify({ path: inputFile }),
            }, n);
            return responses({
                type: "message", id: `msg_${n}`, role: "assistant",
                content: [{ type: "output_text", text: "EGRESS_OK" }],
            }, n);
        },
    });
    const env = {
        HOME: homedir(), PATH: `${dirname(omo)}:${process.env["PATH"]}`, TERM: "dumb",
        OMO_CODING_AGENT_DIR: dir, PI_CODING_AGENT_DIR: dir, SENPI_CODING_AGENT_DIR: dir,
        XDG_CONFIG_HOME: dir, XDG_CACHE_HOME: dir, XDG_DATA_HOME: dir, XDG_STATE_HOME: dir,
        ACP_AUTO_UPDATE: "0", BILI_ROLLOUT_EGRESS_PLANE: "1", BILI_STORAGE_UNIFIED: "full",
        BILI_SESSIONS_DIR: sessionDir, BILI_SENPI_PACKAGE_ROOT: packageRoot,
        BILI_CONFIG_FILE: join(dir, "bili.json"),
    };
    let proxy: ReturnType<typeof Bun.spawn> | undefined;
    try {
        await mkdir(sessionDir);
        await writeFile(inputFile, "OMO_EGRESS_READ_MARKER");
        await writeFile(env.BILI_CONFIG_FILE, JSON.stringify({ advisoryCheck: false, releaseNotesCheck: false }));
        const reservation = Bun.listen({
            hostname: "127.0.0.1", port: 0,
            socket: { data() {} },
        });
        const port = reservation.port;
        reservation.stop(true);
        const child = Bun.spawn(["node", join(packageRoot, "dist", "index.js"), "start", "--port", String(port), "--host", "127.0.0.1", "--no-auto-update"], {
            cwd: dir, env, stdin: "ignore", stdout: "ignore", stderr: "pipe",
        });
        proxy = child;
        let log = "";
        void child.stderr.pipeThrough(new TextDecoderStream()).pipeTo(new WritableStream<string>({
            write(chunk) { log += chunk; },
        }));
        const origin = `http://127.0.0.1:${port}`;
        const deadline = AbortSignal.timeout(12_000);
        while (true) {
            try {
                const status = await fetch(`${origin}/__bili/status`, { signal: deadline });
                await status.body?.cancel();
                if (status.ok) break;
            } catch (error) {
                if (!(error instanceof Error)) throw error;
            }
            if (child.exitCode !== null || deadline.aborted) throw new Error(`bili failed to become ready\n${log}`);
            await Bun.sleep(50);
        }
        const baseUrl = `${origin}/bili/http://127.0.0.1:${upstream.port}/v1`;
        await writeFile(join(dir, "models.json"), JSON.stringify({ providers: { fixture: {
            api: "openai-responses", baseUrl, apiKey: "local-test-key",
            models: [{ id: model, name: "Fixture", reasoning: false, input: ["text"], contextWindow: 128000, maxTokens: 4096 }],
        } } }));
        let entry = omo;
        let extensionArgs = ["-e", resolve("dist/index.js")];
        const cwd = join(dir, "workspace");
        await mkdir(cwd);
        if (mode !== undefined) {
            const prefix = join(dir, "installed with spaces");
            const installer = Bun.spawn(["sh", resolve("install.sh"), `--${mode}`], {
                cwd, env: { ...env, BILI_SENPI_INSTALL_PREFIX: prefix }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
                timeout: 45_000,
            });
            const [code, stdout, stderr] = await Promise.all([
                installer.exited, new Response(installer.stdout).text(), new Response(installer.stderr).text(),
            ]);
            expect(code, stdout + stderr).toBe(0);
            extensionArgs = [];
            if (mode === "launcher") entry = join(prefix, "bin", "omo-bili");
        }
        for (const prompt of ["First turn", "Read the file", "Resume the conversation"]) {
            const host = Bun.spawn([entry, "--session", join(dir, "conversation.jsonl"), ...extensionArgs,
                "--tools", "read", "--model", `fixture/${model}`, "-p", prompt], {
                cwd, env: mode === "auto" ? env : { ...env, BILLION_CONTEXT_PROXY: origin },
                stdin: "ignore", stdout: "pipe", stderr: "pipe",
                timeout: 15_000,
            });
            const [code, stdout, stderr] = await Promise.all([
                host.exited, new Response(host.stdout).text(), new Response(host.stderr).text(),
            ]);
            expect({ code, marker: stdout.includes("EGRESS_OK") }, `${stderr}\n${log}`).toEqual({ code: 0, marker: true });
        }
        expect(bodies).toHaveLength(4);
        expect(JSON.stringify(bodies[2])).toContain("OMO_EGRESS_READ_MARKER");
        const db = new Database(join(sessionDir, "index.db"), { readonly: true });
        try {
            const rows = db.query<{ authority: number; userRows: number; toolRows: number }, []>(`
                SELECT json_extract(metadata_json, '$.egressAuthority') AS authority,
                       (SELECT count(*) FROM egress_flow f WHERE f.session_id = s.session_id AND f.row_type = 'I' AND json_extract(f.payload, '$.role') = 'user') AS userRows,
                       (SELECT count(*) FROM egress_flow f WHERE f.session_id = s.session_id AND f.row_type = 'I' AND json_extract(f.payload, '$.role') = 'tool') AS toolRows
                FROM sessions s WHERE json_extract(metadata_json, '$.egressAuthority') = 1
            `).all();
            expect(rows).toHaveLength(1);
            expect(rows[0]?.userRows).toBeGreaterThanOrEqual(3);
            expect(rows[0]?.toolRows).toBe(1);
        } finally {
            db.close();
        }
    } finally {
        proxy?.kill();
        await proxy?.exited;
        upstream.stop(true);
        await rm(dir, { recursive: true, force: true });
    }
}, 100_000);
