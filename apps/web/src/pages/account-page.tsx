import type { Profile, SignInMethod } from "@cardealer/contracts";
import { KeyRound, LoaderCircle } from "lucide-react";
import { useNavigate } from "react-router";
import { useProfile } from "@/api/account";
import { describeError, useLogout } from "@/api/auth";
import { AccountSection, StatusBadge } from "@/components/account/account-section";
import { ChangePasswordForm } from "@/components/account/change-password-form";
import { DeleteAccountForm } from "@/components/account/delete-account-form";
import { ProfileForm } from "@/components/account/profile-form";
import { SetPasswordForm } from "@/components/account/set-password-form";
import { VerificationBanner } from "@/components/account/verification-banner";
import { EmailPreferences } from "@/components/notifications/email-preferences";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

const signInMethodLabels: Record<SignInMethod, string> = {
  PASSWORD: "Email and password",
  GOOGLE: "Google",
};

function ProfileDetails({ profile }: { profile: Profile }) {
  const verifiedOn = profile.emailVerifiedAt ? new Date(profile.emailVerifiedAt).toLocaleDateString() : null;
  return (
    <dl className="grid gap-3 text-sm sm:grid-cols-[8rem_1fr]">
      <dt className="text-muted-foreground">Email</dt>
      <dd className="flex flex-wrap items-center gap-2">
        <span className="font-medium break-all">{profile.email}</span>
        {profile.verified ? (
          <StatusBadge tone="positive">Verified</StatusBadge>
        ) : (
          <StatusBadge tone="warning">Not verified</StatusBadge>
        )}
        <span className="basis-full text-muted-foreground">
          {verifiedOn ? `Verified on ${verifiedOn}. ` : ""}Your email can't be changed.
        </span>
      </dd>
      {profile.role === "ADMIN" && (
        <>
          <dt className="text-muted-foreground">Role</dt>
          <dd>
            <StatusBadge tone="neutral">Admin</StatusBadge>
          </dd>
        </>
      )}
    </dl>
  );
}

function SignInMethods({ methods }: { methods: SignInMethod[] }) {
  return (
    <ul className="grid gap-2">
      {(Object.keys(signInMethodLabels) as SignInMethod[]).map((method) => {
        const linked = methods.includes(method);
        return (
          <li key={method} className="flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm">
            <span className="flex items-center gap-2 font-medium">
              <KeyRound className="size-4 text-muted-foreground" aria-hidden />
              {signInMethodLabels[method]}
            </span>
            <StatusBadge tone={linked ? "positive" : "neutral"}>{linked ? "In use" : "Not set up"}</StatusBadge>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Change password for users who have one. Without one (Google-only), the emailed reset link sets one.
 * (Google sign-in, 1.7, can put a "set a password" form here instead.)
 */
/** Change password, or (for a Google-only user, who has none) set one. */
function Password({ profile }: { profile: Profile }) {
  if (profile.signInMethods.includes("PASSWORD")) return <ChangePasswordForm />;
  return <SetPasswordForm email={profile.email} />;
}

function Sessions() {
  const logout = useLogout();
  const navigate = useNavigate();
  const logOut = (everywhere: boolean) =>
    logout.mutate({ everywhere }, { onSettled: () => void navigate("/", { replace: true }) });
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Button variant="outline" disabled={logout.isPending} onClick={() => logOut(false)}>
        Log out
      </Button>
      <Button variant="outline" disabled={logout.isPending} onClick={() => logOut(true)}>
        Log out everywhere
      </Button>
    </div>
  );
}

/**
 * The signed-in user's account (behind RequireAuth): a stack of sections. Add a feature's section
 * (change password, Google, ...) as another `AccountSection` in the list below.
 */
export function AccountPage() {
  const profile = useProfile();

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6 px-4 py-12 sm:py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Your account</h1>

      {profile.isPending ? (
        <div className="grid place-items-center py-12 text-muted-foreground" role="status" aria-label="Loading your profile">
          <LoaderCircle className="size-6 animate-spin" aria-hidden />
        </div>
      ) : profile.isError ? (
        <Alert role="alert" variant="destructive" className="grid gap-3">
          <p>We couldn't load your profile. {describeError(profile.error)}</p>
          <Button variant="outline" className="justify-self-start" onClick={() => void profile.refetch()}>
            Try again
          </Button>
        </Alert>
      ) : (
        <>
          {!profile.data.verified && <VerificationBanner email={profile.data.email} />}

          <AccountSection id="profile" title="Profile" description="Your name as buyers and sellers see it.">
            <ProfileDetails profile={profile.data} />
            <ProfileForm profile={profile.data} />
          </AccountSection>

          <AccountSection id="sign-in-methods" title="Sign-in methods" description="The ways you can log in to CarDealer.">
            <SignInMethods methods={profile.data.signInMethods} />
          </AccountSection>

          <AccountSection
            id="password"
            title="Password"
            description={
              profile.data.signInMethods.includes("PASSWORD")
                ? "Changing your password signs you out on every other device."
                : undefined
            }
          >
            <Password profile={profile.data} />
          </AccountSection>
        </>
      )}

      <AccountSection
        id="notifications"
        title="Email notifications"
        description="Choose what we also email you. Everything still appears in your notifications."
      >
        <EmailPreferences />
      </AccountSection>

      <AccountSection
        id="sessions"
        title="Sessions"
        description="Log out everywhere ends your session on every device, including this one."
      >
        <Sessions />
      </AccountSection>

      {profile.isSuccess && (
        <AccountSection id="delete-account" title="Delete account" description="Leave CarDealer for good.">
          <DeleteAccountForm profile={profile.data} />
        </AccountSection>
      )}
    </div>
  );
}
