import { expect, test } from "bun:test";
import { withBranchSnapshot } from "../src/message-identity.js";

interface Entry {
    readonly id: string;
}

type Context = { readonly sessionManager: { getBranch(): readonly Entry[] | Promise<readonly Entry[]> } };
type Handler = (payload: object, ctx: Context) => unknown;

test("the native Responses request hook receives the latest host IDs as a synchronous array", async () => {
    const handlers = new Map<string, Handler>();
    const adapted = withBranchSnapshot({
        on(event: string, handler: Handler) {
            handlers.set(event, handler);
        },
    });
    adapted.on("before_provider_request", (payload, ctx) => {
        const branch = ctx.sessionManager.getBranch();
        if (!Array.isArray(branch)) return payload;
        return { ...payload, biliMsgIds: branch.map((entry: Entry) => entry.id) };
    });

    let journal: readonly Entry[] = [{ id: "user-one" }];
    const context: Context = { sessionManager: { getBranch: async () => journal } };
    const send = handlers.get("before_provider_request");
    if (send === undefined) throw new Error("request handler not registered");

    expect(await send({ input: ["first"] }, context)).toEqual({
        input: ["first"], biliMsgIds: ["user-one"],
    });
    journal = [...journal, { id: "assistant-one" }, { id: "user-two" }];
    expect(await send({ input: ["first", "reply", "second"] }, context)).toEqual({
        input: ["first", "reply", "second"], biliMsgIds: ["user-one", "assistant-one", "user-two"],
    });
});

test("the native Responses hook sees typed messages when Senpi merges a context note with a user prompt", async () => {
    const handlers = new Map<string, Handler>();
    const host = withBranchSnapshot({
        on(event: string, handler: Handler) {
            handlers.set(event, handler);
        },
    });
    host.on("before_provider_request", (event) => event);
    const dispatch = handlers.get("before_provider_request");
    if (dispatch === undefined) throw new Error("request handler not registered");
    const original = { payload: { input: [
        { role: "system", content: "instructions" },
        { role: "user", content: [{ type: "input_text", text: "environment" }, { type: "input_text", text: "prompt" }] },
    ] } };
    const context = { sessionManager: { getBranch: async () => [
        { id: "note", type: "custom_message", content: "environment" },
        { id: "prompt", type: "message", message: { role: "user", content: [{ type: "text", text: "prompt" }] } },
    ] } };
    expect(await dispatch(original, context)).toEqual({ payload: { input: [
        { type: "message", role: "system", content: "instructions" },
        { type: "message", role: "user", content: [{ type: "input_text", text: "environment" }] },
        { type: "message", role: "user", content: [{ type: "input_text", text: "prompt" }] },
    ] } });
});
