const biliResponsesPath = /^\/bili\/https?:\/\/[^/]+\/(?:.*\/)?responses\/?$/;

export function withBiliResponsesHeaders(fetch: typeof globalThis.fetch): typeof globalThis.fetch {
    return new Proxy(fetch, {
        apply(send, receiver, args: Parameters<typeof fetch>) {
            const [input, init] = args;
            const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
            if (!biliResponsesPath.test(URL.parse(url)?.pathname ?? "")) {
                return Reflect.apply(send, receiver, args);
            }

            const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
            if (headers.get("x-bili-plugin") !== "pi") return Reflect.apply(send, receiver, args);

            for (const name of Array.from(headers.keys())) {
                if (name === "x-client-request-id" || name.startsWith("x-stainless-")) headers.delete(name);
            }
            return Reflect.apply(send, receiver, [input, { ...init, headers }]);
        },
    });
}
