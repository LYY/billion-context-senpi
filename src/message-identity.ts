interface RequestContext {
    readonly sessionManager: { getBranch(): unknown };
}

type RequestHandler = (event: unknown, context: RequestContext) => unknown;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textParts(content: unknown, kind: string): string[] | undefined {
    if (typeof content === "string") return [content];
    if (!Array.isArray(content) || content.length === 0) return undefined;
    const texts: string[] = [];
    for (const part of content) {
        if (!isRecord(part) || part["type"] !== kind || typeof part["text"] !== "string") return undefined;
        texts.push(part["text"]);
    }
    return texts;
}

function normalizeResponses(event: unknown, branch: unknown): unknown {
    if (!isRecord(event) || !isRecord(event["payload"]) || !Array.isArray(event["payload"]["input"])) return event;
    const payload = event["payload"];
    const original: unknown[] = event["payload"]["input"];
    const entries = Array.isArray(branch) ? branch.flatMap((entry: unknown) => {
        if (!isRecord(entry)) return [];
        if (entry["type"] === "custom_message") return [textParts(entry["content"], "text")];
        if (entry["type"] === "message" && isRecord(entry["message"]) && entry["message"]["role"] === "user") {
            return [textParts(entry["message"]["content"], "text")];
        }
        return [];
    }) : [];
    let nextUser = 0;
    const input = original.flatMap((item) => {
        if (!isRecord(item) || typeof item["role"] !== "string") return [item];
        const message = item["type"] === undefined ? { ...item, type: "message" } : item;
        if (message["role"] !== "user" || message["type"] !== "message") return [message];
        const texts = textParts(message["content"], "input_text");
        const groups: number[] = [];
        let consumed = 0;
        while (texts && consumed < texts.length) {
            const parts = entries[nextUser + groups.length];
            if (!parts || !parts.every((part, i) => part === texts[consumed + i])) break;
            groups.push(parts.length);
            consumed += parts.length;
        }
        if (!texts || consumed !== texts.length) {
            nextUser++;
            return [message];
        }
        nextUser += groups.length;
        const content = message["content"];
        if (groups.length < 2 || !Array.isArray(content) || message["id"] !== undefined) return [message];
        let start = 0;
        return groups.map((size) => {
            const parts = content.slice(start, start + size);
            start += size;
            return { ...message, content: parts };
        });
    });
    return { ...event, payload: { ...payload, input } };
}

export function withBranchSnapshot<T extends object>(host: T): T {
    return new Proxy(host, {
        get(target, key) {
            const value: unknown = Reflect.get(target, key);
            if (typeof value !== "function") return value;
            if (key !== "on") return value.bind(target);

            return (event: string, handler: RequestHandler, ...options: unknown[]) => {
                if (event !== "before_provider_request") {
                    return Reflect.apply(value, target, [event, handler, ...options]);
                }

                return Reflect.apply(value, target, [event, async (request: unknown, context: RequestContext) => {
                    const branch = await context.sessionManager.getBranch();
                    // Inherit the host context while replacing only the synchronous Pi read.
                    const sessionManager: RequestContext["sessionManager"] = Object.create(context.sessionManager, {
                        getBranch: { value: () => branch },
                    });
                    const adaptedContext: RequestContext = Object.create(context, {
                        sessionManager: { value: sessionManager },
                    });
                    return handler(normalizeResponses(request, branch), adaptedContext);
                }, ...options]);
            };
        },
    });
}
