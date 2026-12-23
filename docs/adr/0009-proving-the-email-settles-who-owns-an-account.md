# Proving the email settles who owns an account

Anyone can sign up with any email address; the account is unverified until someone proves they read that inbox. Two flows prove it without the verification link, and the spec (1.6, 1.7) did not say what they do to an unverified account. We chose: **whoever proves they own the email owns the account.**

- **Google sign-in claims an unverified account.** Google sign-in links to an existing account with the same email only when Google says the email is verified (spec 1.7). If that account was itself never verified, whoever created it never proved the email was theirs, and may be an impostor who signed up first to wait for the real owner. So the link also verifies the email, removes the password, and revokes every session (reason `UNVERIFIED_ACCOUNT_CLAIMED`). The Google user can set a new password later. A verified account is linked and left as it is.
- **A password reset verifies the email.** The reset link reached the inbox, which is all a verification link proves, so a successful reset also marks the email verified. The reset already ends every session.

## Consequences

- An unverified password user who later signs in with Google loses their password and must set one again (or keep using Google). Nothing else on the account changes.
- No flow ever lets someone who has not proved the email keep access after someone who has.
