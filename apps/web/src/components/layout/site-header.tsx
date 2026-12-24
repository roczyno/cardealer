import { Bell, Handshake, Menu, MessageCircle, UserRound, X, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router";
import { useLogout } from "@/api/auth";
import { useUnreadMessageCount } from "@/api/conversations";
import { useNotificationUnreadCount } from "@/api/notifications";
import { useSession } from "@/auth/session";
import { useUserLive } from "@/realtime/use-user-live";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";

const navItems = [
  { to: "/auctions", label: "Auctions" },
  { to: "/sell", label: "Sell a car" },
];
/** Shown only to signed-in users. */
const memberNavItems = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/my-auctions", label: "My Auctions" },
  { to: "/my-bids", label: "My Bids" },
  { to: "/watchlist", label: "Watchlist" },
  { to: "/billing", label: "Billing" },
];

/** Shown only to Admins. */
const adminNavItem = { to: "/admin", label: "Admin" };

/** The main navigation for the current session. */
function useNavItems() {
  const session = useSession();
  if (session.status !== "signed-in") return navItems;
  return session.user.role === "ADMIN" ? [...navItems, ...memberNavItems, adminNavItem] : [...navItems, ...memberNavItems];
}

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    "whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground xl:px-2",
    isActive && "text-brand-ink",
  );

/**
 * Where the header switches from the menu button to the full bar. A signed-in user's bar (seven or
 * eight links plus five actions) only fits from 1280px; a visitor's fits from 1024px.
 */
function useDesktopBreakpoint() {
  const signedIn = useSession().status === "signed-in";
  return signedIn
    ? { show: "hidden xl:flex", hide: "xl:hidden" }
    : { show: "hidden lg:flex", hide: "lg:hidden" };
}

/**
 * The unread count: drawn as a badge, spoken as "N unread". Links are named from their content
 * ("Messages 3 unread"), not aria-label, so the visible text stays part of the accessible name.
 */
function UnreadBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <>
      <span
        className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-xs font-semibold text-accent-foreground"
        aria-hidden
      >
        {count > 99 ? "99+" : count}
      </span>
      <span className="sr-only">{count} unread</span>
    </>
  );
}

/**
 * A header link that is a labelled button in the mobile menu and an icon (label for screen readers and
 * as a tooltip) in the desktop bar, with an optional unread badge.
 */
function HeaderLink({ to, label, icon: Icon, unread = 0, mobile }: { to: string; label: string; icon: LucideIcon; unread?: number; mobile: boolean }) {
  return (
    <Button variant={mobile ? "outline" : "ghost"} size={mobile ? "default" : "icon"} className="relative" asChild>
      <NavLink to={to} title={mobile ? undefined : label}>
        <Icon aria-hidden />
        {mobile ? label : <span className="sr-only">{label}</span>}
        {mobile ? (
          <UnreadBadge count={unread} />
        ) : (
          unread > 0 && (
            <span className="absolute -right-1 -top-1">
              <UnreadBadge count={unread} />
            </span>
          )
        )}
      </NavLink>
    </Button>
  );
}

/** "Messages", with the number of unread messages (live through the user's room). */
function MessagesLink({ mobile }: { mobile: boolean }) {
  const unread = useUnreadMessageCount().data ?? 0;
  return <HeaderLink to="/conversations" label="Messages" icon={MessageCircle} unread={unread} mobile={mobile} />;
}

/** The notification centre, with the number of unread notifications (live through the user's room). */
function NotificationsLink({ mobile }: { mobile: boolean }) {
  const unread = useNotificationUnreadCount().data ?? 0;
  return <HeaderLink to="/notifications" label="Notifications" icon={Bell} unread={unread} mobile={mobile} />;
}

/** Keeps the signed-in user's badges and notifications live (follows `user:<id>`). Renders nothing. */
function UserLive() {
  useUserLive();
  return null;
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
      <NotificationsLink mobile={mobile} />
      <MessagesLink mobile={mobile} />
      <HeaderLink to="/sales" label="Sales" icon={Handshake} mobile={mobile} />
      <Button variant={mobile ? "outline" : "ghost"} className={mobile ? undefined : "px-3"} asChild>
        <NavLink to="/account" title={mobile ? undefined : "Your account"}>
          <UserRound aria-hidden />
          <span className={mobile ? undefined : "max-w-28 truncate"}>{session.user.firstName}</span>
        </NavLink>
      </Button>
      <Button
        variant="outline"
        className={mobile ? undefined : "px-3"}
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
  const breakpoint = useDesktopBreakpoint();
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
      <UserLive />
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
        <Logo />

        <nav aria-label="Main" className={cn("items-center gap-1 xl:gap-0.5", breakpoint.show)}>
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} className={navLinkClass}>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className={cn("items-center gap-2 xl:gap-1", breakpoint.show)}>
          <SessionActions />
        </div>

        <Button
          variant="ghost"
          size="icon"
          className={breakpoint.hide}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="mobile-nav"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <X /> : <Menu />}
        </Button>
      </div>

      {open && (
        <nav id="mobile-nav" aria-label="Mobile" className={cn("border-t px-4 pb-4", breakpoint.hide)}>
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
