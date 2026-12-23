import type { Page } from "@playwright/test";

/** The claims of a Google ID token, as the API's fake Google verifier reads them. */
export interface GoogleAccount {
  sub: string;
  email: string;
  email_verified: boolean;
  given_name?: string;
  family_name?: string;
}

/** A token the test-mode API's fake verifier accepts (same format as `fakeGoogleIdToken` in the API). */
export const fakeGoogleIdToken = (account: GoogleAccount) =>
  `fake-google.${Buffer.from(JSON.stringify(account)).toString("base64url")}`;

/**
 * Replaces Google Identity Services with a stand-in whose "Continue with Google" button signs in as
 * `account` straight away (no Google pop-up).
 */
export async function stubGoogle(page: Page, account: GoogleAccount) {
  const credential = fakeGoogleIdToken(account);
  const script = `
    window.google = { accounts: { id: {
      initialize(options) { window.__googleCallback = options.callback; },
      renderButton(parent) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Continue with Google";
        button.onclick = () => window.__googleCallback({ credential: ${JSON.stringify(credential)} });
        parent.replaceChildren(button);
      },
    } } };`;
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({ contentType: "application/javascript", body: script }),
  );
}
