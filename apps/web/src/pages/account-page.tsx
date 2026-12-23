import { UserRound } from "lucide-react";
import { useNavigate } from "react-router";
import { useLogout } from "@/api/auth";
import { useSession } from "@/auth/session";
import { AuthCard } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";

/** The signed-in user's account. Behind RequireAuth. (The profile form and verification banner come with #16.) */
export function AccountPage() {
  const session = useSession();
  const logout = useLogout();
  const navigate = useNavigate();
  if (session.status !== "signed-in") return null;
  const { user } = session;

  const logOut = (everywhere: boolean) =>
    logout.mutate({ everywhere }, { onSettled: () => void navigate("/", { replace: true }) });

  return (
    <AuthCard title="Your account" icon={<UserRound className="size-6" aria-hidden />}>
      <dl className="grid gap-3 text-sm">
        <div>
          <dt className="text-muted-foreground">Name</dt>
          <dd className="font-medium">
            {user.firstName} {user.lastName}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Email</dt>
          <dd className="font-medium break-all">{user.email}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Status</dt>
          <dd className="font-medium">{user.verified ? "Verified" : "Not verified yet"}</dd>
        </div>
      </dl>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="outline" disabled={logout.isPending} onClick={() => logOut(false)}>
          Log out
        </Button>
        <Button variant="outline" disabled={logout.isPending} onClick={() => logOut(true)}>
          Log out everywhere
        </Button>
      </div>
    </AuthCard>
  );
}
