import { expect, test } from "bun:test";
import { withBiliResponsesHeaders } from "../src/responses-headers.js";

test("only Pi plugin traffic to bili's Responses route drops SDK headers", async () => {
    const server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        async fetch(request) {
            return Response.json({
                auth: request.headers.get("authorization"),
                client: request.headers.get("x-client-request-id"),
                runtime: request.headers.get("x-stainless-runtime"),
                body: await request.text(),
            });
        },
    });
    try {
        const send = withBiliResponsesHeaders(fetch);
        const routed = "/bili/https://example.test/v1/responses";
        for (const [path, plugin, stripsTelemetry] of [
            [routed, true, true],
            [routed, false, false],
            ["/v1/responses", true, false],
            ["/v1/other?target=" + routed, true, false],
        ] as const) {
            const request = new Request(new URL(path, server.url), {
                method: "POST",
                headers: {
                    authorization: "Bearer fixture",
                    "x-client-request-id": "fixture-id",
                    "x-stainless-runtime": "fixture-runtime",
                    ...(plugin ? { "x-bili-plugin": "pi" } : {}),
                },
                body: "fixture body",
            });
            const response = await send(request);
            expect(await response.json(), path).toEqual({
                auth: "Bearer fixture",
                client: stripsTelemetry ? null : "fixture-id",
                runtime: stripsTelemetry ? null : "fixture-runtime",
                body: "fixture body",
            });
        }
    } finally {
        server.stop(true);
    }
});
