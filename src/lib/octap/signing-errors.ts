/**
 * Plain words for the signing failures of @octap/browser-sdk, instead of the SDK's own message. Null
 * for any other code, which the caller handles as before.
 *
 * `signing-declined` comes from the SDK release with core#274: OctaP shows the customer what they are
 * about to approve and they pressed Cancel there. Nothing was signed or spent. Compared as a string,
 * so this builds against 0.4 too, which never throws it.
 */
export function signingProblem(code: string): { title: string; body: string } | null {
  if (code === "signing-declined")
    return {
      title: "Cancelled",
      body: "Nothing was spent. Try again when you're ready.",
    };
  if (code === "signing-refused")
    return {
      title: "OctaP didn't approve this step",
      body: "It wasn't prepared for this store. Reload the page and try again.",
    };
  if (code === "signer-unavailable")
    return {
      title: "Approving isn't available right now",
      body: "OctaP didn't answer. Reload the page and try again.",
    };
  return null;
}
