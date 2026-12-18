'use client';

import {
  AlertTriangle,
  FileSpreadsheet,
  Fuel,
  GitCompareArrows,
  LogOut,
  Map as MapIcon,
  Send,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase-client';

const clientName = process.env.NEXT_PUBLIC_APP_CLIENT_NAME || 'Nora Elecciones';
const agentName = process.env.NEXT_PUBLIC_APP_AGENT_NAME || 'Nora';

const NAV_ITEMS = [
  { href: '/mapa', label: 'Mapa en vivo', icon: MapIcon },
  { href: '/cruces', label: 'Cruces y Visitas', icon: GitCompareArrows },
  { href: '/combustible', label: 'Combustible', icon: Fuel },
  { href: '/importador', label: 'Importador Excel', icon: FileSpreadsheet },
  { href: '/disparos', label: 'Disparos GPS', icon: Send },
  { href: '/incidencias', label: 'Incidencias', icon: AlertTriangle },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (!data.session) {
        router.replace('/login');
      } else {
        setUserEmail(data.session.user.email ?? null);
        setCheckingAuth(false);
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        router.replace('/login');
      } else {
        setUserEmail(session.user.email ?? null);
        setCheckingAuth(false);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [router]);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace('/login');
  }

  if (checkingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        Verificando sesión de coordinador...
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
      <aside className="flex w-64 flex-col justify-between border-r border-slate-800 bg-slate-900 p-4">
        <div>
          <div className="mb-6 flex items-center gap-3 px-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand font-bold text-white">
              {agentName.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-white">{clientName}</p>
              <p className="truncate text-xs text-slate-400">Comando {agentName}</p>
            </div>
          </div>

          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = pathname?.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-brand text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-slate-800 pt-4">
          {userEmail && <p className="mb-2 truncate px-2 text-xs text-slate-400">{userEmail}</p>}
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
            Cerrar sesión
          </button>
        </div>
      </aside>

      <main className="flex-1 overflow-auto">{children}</main>
    </div>
  );
}
