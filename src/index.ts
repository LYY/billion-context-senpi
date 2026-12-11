import { loadBiliNative } from "./bili-client.js";
import { withBranchSnapshot } from "./message-identity.js";
import { withBiliResponsesHeaders } from "./responses-headers.js";

export default async function billionContextSenpi(host: object): Promise<void> {
    // The native entry captures fetch at import time so it can route before we filter.
    globalThis.fetch = withBiliResponsesHeaders(globalThis.fetch);
    const activate = await loadBiliNative();
    await activate(withBranchSnapshot(host));
}
