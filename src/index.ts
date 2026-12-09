import { loadBiliNative } from "./bili-client.js";
import { withBranchSnapshot } from "./message-identity.js";

export default async function billionContextSenpi(host: object): Promise<void> {
    const activate = await loadBiliNative();
    await activate(withBranchSnapshot(host));
}
