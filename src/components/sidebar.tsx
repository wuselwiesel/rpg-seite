import { SidebarShell } from "./sidebar-shell";
import Link from "next/link";
import { getAltAccountLabel } from "@/lib/account-switch";
import { SwitchAccountButton } from "./switch-account-button";
import { CircleHelp, Search, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getOwnCharacters, getActiveCharacter, getAllOwnCharacters } from "@/lib/active-character";
import { getUserWorlds, getActiveWorld } from "@/lib/worlds";
import { getUnreadOverview } from "@/lib/chat-reads";
import { UnreadProvider } from "./unread-provider";
import { getWorldMembers } from "@/lib/world-members";
import { SidebarOnline } from "./sidebar-online";
import { getRecentNotifications, getUnreadNotificationCount } from "@/lib/notifications";
import { getOnlyActiveWorld } from "@/lib/notification-prefs";
import { SidebarWhoCard } from "./sidebar-who-card";
import { ModeSwitch } from "./mode-switch";
import { SidebarNav } from "./sidebar-nav";
import { isAppAdmin } from "@/lib/account-marks";
import { NotificationBell } from "./notification-bell";
import { ThemeToggle } from "./theme-toggle";
import { SidebarMenu } from "./sidebar-menu";
import { MobileNav } from "./mobile-nav";
import { Wordmark } from "./wordmark";

export async function Sidebar() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const [worlds, { data: account }] = await Promise.all([
    getUserWorlds(user.id),
    supabase.from("profiles").select("username, nickname, avatar_url").eq("id", user.id).maybeSingle<{ username: string; nickname: string | null; avatar_url: string | null }>(),
  ]);
  const accountName = account?.nickname || account?.username || "";

  const activeWorld = await getActiveWorld(user.id);

  // Einstellung „nur diese Welt“: dann zeigt die Glocke nur Benachrichtigungen der aktiven Welt
  const worldFilter = activeWorld && (await getOnlyActiveWorld(user.id)) ? activeWorld.id : null;
  const [initialNotifications, initialUnreadCount] = await Promise.all([
    getRecentNotifications(user.id, worldFilter),
    getUnreadNotificationCount(user.id, worldFilter),
  ]);

  if (!activeWorld) {
    return (
      <>
        <aside className="hidden h-screen w-72 shrink-0 flex-col border-r border-line px-5 py-6 lg:sticky lg:top-0 lg:flex">
          <div className="mb-8 flex items-center justify-between">
            <Link href="/worlds" className="block">
              <Wordmark height={48} />
            </Link>
            <div className="flex items-center gap-1">
              <NotificationBell
                key="no-world"
                userId={user.id}
                activeWorldId={null}
                worldFilter={null}
                initialNotifications={initialNotifications}
                initialUnreadCount={initialUnreadCount}
              />
              <ThemeToggle />
            </div>
          </div>
          <div className="mt-auto flex items-center justify-between pt-6">
            <Link href="/profile" className="text-sm text-muted hover:text-fg">
              Profil
            </Link>
            <Link
          href="/hilfe"
          className="inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-1 text-xs text-muted transition hover:bg-surface-2 hover:text-fg"
        >
          <CircleHelp className="h-3.5 w-3.5" strokeWidth={2} />
          Hilfe
        </Link>
          </div>
        </aside>
        <div className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-app px-4 py-2.5 print:hidden lg:hidden">
          <Link href="/worlds" className="block">
            <Wordmark height={34} />
          </Link>
          <div className="flex items-center gap-1">
            <NotificationBell
              key="no-world"
              userId={user.id}
              activeWorldId={null}
              worldFilter={null}
              initialNotifications={initialNotifications}
              initialUnreadCount={initialUnreadCount}
            />
            <ThemeToggle />
            <Link
              href="/profile"
              className="ml-1 flex h-9 w-9 items-center justify-center rounded-full text-fg-soft transition hover:bg-surface-2 hover:text-fg"
              title="Profil"
            >
              <UserRound className="h-[18px] w-[18px]" strokeWidth={2} />
            </Link>
          </div>
        </div>
      </>
    );
  }

  const [characters, activeCharacter, { data: myMembership }, worldMembers, allCharacters] = await Promise.all([
    getOwnCharacters(user.id, activeWorld.id),
    getActiveCharacter(user.id, activeWorld.id),
    supabase.from("world_members").select("role").eq("world_id", activeWorld.id).eq("user_id", user.id).maybeSingle(),
    getWorldMembers(activeWorld.id),
    getAllOwnCharacters(user.id),
  ]);

  // Zählung über alle eigenen Figuren (auch anderer Welten); der Zähler am Chat-Reiter folgt der aktiven Figur wie die Chatliste
  const allCharacterIds = allCharacters.map((c) => c.id);
  const [{ forActive: unreadCounts, perCharacter: unreadPerCharacter }, appAdmin, { data: ticketUnreadData }, altAccount] = await Promise.all([
    getUnreadOverview(user.id, allCharacterIds, activeCharacter?.id),
    isAppAdmin(),
    supabase.rpc("ticket_unread_count"),
    getAltAccountLabel(),
  ]);
  // Besitzer:in oder Admin: darf die Welt bearbeiten
  const canManage = activeWorld.created_by === user.id || myMembership?.role === "admin";
  const ticketUnread = typeof ticketUnreadData === "number" ? ticketUnreadData : 0;

  return (
    <UnreadProvider userId={user.id} characterIds={allCharacterIds} activeCharacterId={activeCharacter?.id ?? null} initialCounts={unreadCounts} initialPerCharacter={unreadPerCharacter}>
      <SidebarShell chaboHref={activeCharacter ? `/characters/${activeCharacter.id}/chabo` : "/characters/new"}>
      <aside className="chrome hidden h-dvh w-72 shrink-0 flex-col border-r border-line px-5 py-5 lg:sticky lg:top-0 lg:z-40 lg:flex">
        <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
          <Link href="/" className="block shrink-0" aria-label="Wortwinkel">
            <Wordmark height={40} />
          </Link>
          <div className="flex items-center gap-1">
            <Link
              href="/search"
              aria-label="Suche"
              title="Suche"
              className="flex h-9 w-9 items-center justify-center rounded-full text-fg-soft transition hover:bg-surface-2 hover:text-fg"
            >
              <Search className="h-[18px] w-[18px]" strokeWidth={2} />
            </Link>
            <NotificationBell
              key={`${activeWorld.id}-${worldFilter}`}
              userId={user.id}
              activeWorldId={activeWorld.id}
              worldFilter={worldFilter}
              initialNotifications={initialNotifications}
              initialUnreadCount={initialUnreadCount}
            />
            <ThemeToggle />
            <SidebarMenu appAdmin={appAdmin} altAccount={altAccount} />
          </div>
        </div>
      <SidebarWhoCard worlds={worlds} activeWorld={activeWorld} canManage={canManage} activeCharacter={activeCharacter} characters={allCharacters} accountName={accountName} accountAvatarUrl={account?.avatar_url ?? null} />
      <div className="-mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto px-1 pb-3 [mask-image:linear-gradient(to_bottom,black_calc(100%-14px),transparent)]">
      <div className="mb-4">
        <ModeSwitch />
      </div>

      <SidebarNav
        activeCharacter={activeCharacter}
        characters={characters}
        ticketUnread={ticketUnread}
      />
      </div>
      <SidebarOnline members={worldMembers} selfId={user.id} />
      <div className="mt-2 shrink-0">
        <Link
          href="/hilfe"
          className="inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-1 text-xs text-muted transition hover:bg-surface-2 hover:text-fg"
        >
          <CircleHelp className="h-3.5 w-3.5" strokeWidth={2} />
          Hilfe
        </Link>
        {altAccount && (
          <SwitchAccountButton
            label={altAccount}
            iconClassName="h-3.5 w-3.5 shrink-0"
            className="mt-1 inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-1 text-xs text-muted transition hover:bg-surface-2 hover:text-fg disabled:opacity-50"
          />
        )}
      </div>
    </aside>
    <MobileNav
      worlds={worlds}
      activeWorld={activeWorld}
      canManage={canManage}
      appAdmin={appAdmin}
      ticketUnread={ticketUnread}
      altAccount={altAccount}
      activeCharacter={activeCharacter}
      characters={characters}
      allCharacters={allCharacters}
      accountName={accountName}
      userId={user.id}
      initialNotifications={initialNotifications}
      initialUnreadCount={initialUnreadCount}
      worldFilter={worldFilter}
    />
      </SidebarShell>
    </UnreadProvider>
  );
}
