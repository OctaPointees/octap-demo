/**
 * Plain words for the two signing failures of @octap/browser-sdk 0.4, instead of the SDK's own
 * message. Null for any other code, which the caller handles as before.
 */
export function signingProblem(code: string): { title: string; body: string } | null {
  if (code === "signing-refused")
    return {
      title: "OctaP didn't approve this step",
      body: "It wasn't prepared for this store. Reload the page and try again.",
    };
  if (code === "signer-unavailable")
    return {
      title: "Approving isn't available right now",
      body: "The approval window didn't answer. Reload the page and try again.",
    };
  return null;
}
