import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useProfile } from '../lib/useProfile';
import { Brand } from './Brand';

interface NavItem {
  to: string;
  label: string;
  end?: boolean;
}

const GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Vídeos',
    items: [
      { to: '/app/new', label: 'Criar vídeo' },
      { to: '/app', label: 'Listar vídeos', end: true },
    ],
  },
  {
    title: 'Apresentações',
    items: [
      { to: '/app/presentations/new', label: 'Criar apresentação' },
      { to: '/app/presentations', label: 'Listar apresentações', end: true },
    ],
  },
];

function navClass({ isActive }: { isActive: boolean }) {
  return `block rounded-lg px-3 py-2 text-sm transition ${
    isActive
      ? 'bg-gray-800 text-white shadow-[inset_2px_0_0_#2f6bed]'
      : 'text-gray-400 hover:bg-gray-900 hover:text-white'
  }`;
}

function GroupLabel({ children }: { children: string }) {
  return (
    <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wide text-gray-600">
      {children}
    </p>
  );
}

export function AppLayout() {
  const { session, signOut } = useAuth();
  const { profile } = useProfile();
  const location = useLocation();
  const credits = profile?.credits ?? null;
  const email = session?.user.email ?? '';
  const isAdmin = profile?.role === 'admin';
  const isOwner = !profile?.owner_id; // dono da conta (não é membro convidado)

  // Controle de acesso: conta bloqueada não usa o app.
  if (profile && !profile.is_active) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center">
        <h1 className="text-2xl font-semibold text-white">Conta suspensa</h1>
        <p className="max-w-md text-sm text-gray-400">
          Seu acesso está temporariamente bloqueado. Fale com o administrador
          para reativar a conta.
        </p>
        <button
          type="button"
          onClick={signOut}
          className="rounded-lg border border-gray-700 px-4 py-2 text-sm text-white hover:bg-gray-900"
        >
          Sair
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      {/* Sidebar — desktop */}
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-gray-800 bg-gray-950 p-4 md:flex">
        <Brand />

        <nav className="mt-8 flex flex-col gap-5">
          {GROUPS.map((group) => (
            <div key={group.title}>
              <GroupLabel>{group.title}</GroupLabel>
              <div className="flex flex-col gap-1">
                {group.items.map((item) => (
                  <NavLink key={item.to} to={item.to} end={item.end} className={navClass}>
                    {item.label}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        {/* Configuração */}
        <div className="mt-auto flex flex-col gap-2">
          <GroupLabel>Configuração</GroupLabel>
          <div className="flex items-center justify-between rounded-lg border border-gray-800 bg-gray-900/60 px-3 py-2">
            <span className="text-xs text-gray-400">Créditos</span>
            <span className="text-sm font-semibold text-white">{credits ?? '…'}</span>
          </div>
          {isOwner && (
            <NavLink to="/app/billing" className={navClass}>
              Assinatura
            </NavLink>
          )}
          <NavLink to="/app/profile" className={navClass}>
            Perfil
          </NavLink>
          {isAdmin && (
            <NavLink to="/app/admin" className={navClass}>
              Admin
            </NavLink>
          )}
          <div className="mt-1 rounded-lg border border-gray-800 p-3">
            <p className="truncate text-xs text-gray-400" title={email}>
              {email}
            </p>
            <button
              type="button"
              onClick={signOut}
              className="mt-2 text-xs text-gray-400 hover:text-white"
            >
              Sair
            </button>
          </div>
        </div>
      </aside>

      {/* Topbar — mobile */}
      <header className="flex items-center justify-between border-b border-gray-800 bg-gray-950 px-4 py-3 md:hidden">
        <Brand />
        <div className="flex items-center gap-3">
          <span className="rounded-md border border-gray-800 px-2 py-1 text-xs text-gray-300">
            {credits ?? '…'} créditos
          </span>
          <button
            type="button"
            onClick={signOut}
            className="text-xs text-gray-400 hover:text-white"
          >
            Sair
          </button>
        </div>
      </header>

      {/* Nav mobile — rolagem horizontal das folhas */}
      <nav className="flex gap-1 overflow-x-auto border-b border-gray-800 bg-gray-950 px-2 py-2 md:hidden">
        {GROUPS.flatMap((g) => g.items).map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition ${
                isActive ? 'bg-gray-800 text-white' : 'text-gray-400 hover:text-white'
              }`
            }
          >
            {item.label}
          </NavLink>
        ))}
        {[
          ...(isOwner ? [{ to: '/app/billing', label: 'Assinatura' }] : []),
          { to: '/app/profile', label: 'Perfil' },
          ...(isAdmin ? [{ to: '/app/admin', label: 'Admin' }] : []),
        ].map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              `whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition ${
                isActive ? 'bg-gray-800 text-white' : 'text-gray-400 hover:text-white'
              }`
            }
          >
            {item.label}
          </NavLink>
        ))}
      </nav>

      {/* Conteúdo — re-anima a cada navegação */}
      <main className="md:pl-60">
        <div
          key={location.pathname}
          className="animate-in mx-auto w-full p-6 md:w-4/5 md:p-10"
        >
          <Outlet />
        </div>
      </main>
    </div>
  );
}
