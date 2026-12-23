import { Handshake, Menu, MessageCircle, UserRound, X } from "lucide-react";
import { useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router";
import { useLogout } from "@/api/auth";
import { useUnreadMessageCount } from "@/api/conversations";
import { useSession } from "@/auth/session";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";

const navItems = [
  { to: "/auctions", label: "Auctions" },
  { to: "/sell", label: "Sell a car" },
];
/** Shown only to signed-in users. */
const memberNavItems = [
  { to: "/my-auctions", label: "My Auctions" },
  { to: "/my-bids", label: "My Bids" },
];

/** The main navigation for the current session. */
function useNavItems() {
  const session = useSession();
  return session.status === "signed-in" ? [...navItems, ...memberNavItems] : navItems;
}

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    "rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
    isActive && "text-brand-ink",
  );

/** "Messages", with the number of unread messages. */
function MessagesLink({ mobile }: { mobile: boolean }) {
  const unread = useUnreadMessageCount().data ?? 0;
  return (
    <Button variant={mobile ? "outline" : "ghost"} asChild>
      {/* Named from its content ("Messages 3 unread"), so the visible text stays part of the name. */}
      <NavLink to="/conversations">
        <MessageCircle aria-hidden />
        Messages
        {unread > 0 && (
          <>
            <span
              className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-xs font-semibold text-accent-foreground"
              aria-hidden
            >
              {unread > 99 ? "99+" : unread}
            </span>
            <span className="sr-only">{unread} unread</span>
          </>
        )}
      </NavLink>
    </Button>
  );
}

/** Log in / sign up for visitors; the account link and log out for signed-in users. Nothing while restoring. */
function SessionActions({ mobile = false }: { mobile?: boolean }) {
  const session = useSession();
  const logout = useLogout();
  const navigate = useNavigate();
  if (session.status === "loading") return null;
  if (session.status === "signed-out") {
    return (
      <>
        <Button variant={mobile ? "outline" : "ghost"} asChild>
          <NavLink to="/login">Log in</NavLink>
        </Button>
        <Button variant="accent" asChild>
          <NavLink to="/signup">Sign up</NavLink>
        </Button>
      </>
    );
  }
  return (
    <>
      <MessagesLink mobile={mobile} />
      <Button variant={mobile ? "outline" : "ghost"} asChild>
        <NavLink to="/sales">
          <Handshake aria-hidden />
          Sales
        </NavLink>
      </Button>
      <Button variant={mobile ? "outline" : "ghost"} asChild>
        <NavLink to="/account">
          <UserRound aria-hidden />
          {session.user.firstName}
        </NavLink>
      </Button>
      <Button
        variant="outline"
        disabled={logout.isPending}
        onClick={() => logout.mutate({ everywhere: false }, { onSettled: () => void navigate("/") })}
      >
        Log out
      </Button>
    </>
  );
}

export function SiteHeader() {
  const items = useNavItems();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  // Close the mobile menu whenever the route changes.
  const [lastPath, setLastPath] = useState(location.pathname);
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname);
    setOpen(false);
  }

  return (
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
        <Logo />

        <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} className={navLinkClass}>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <SessionActions />
        </div>

        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="mobile-nav"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <X /> : <Menu />}
        </Button>
      </div>

      {open && (
        <nav id="mobile-nav" aria-label="Mobile" className="border-t px-4 pb-4 lg:hidden">
          <ul className="flex flex-col gap-1 pt-2">
            {items.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} className={(state) => cn(navLinkClass(state), "block")}>
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <SessionActions mobile />
          </div>
        </nav>
      )}
    </header>
  );
}
