import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { Activity, ChevronRight, CircleDollarSign, GitBranch, Layers3, Menu, Moon, PanelLeft, Plug, RefreshCw, Settings2, ShieldCheck, Sun, Waypoints, X } from 'lucide-react';
import { LayoutGroup, motion } from 'motion/react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { getStoredToken, setStoredToken } from './api/client';
import type { Settings as GatewaySettings } from './api/types';
import type { ResourceState } from './api/resource';
import type { DashboardContext, Outcome, TimeWindow } from './context';
import '@fontsource-variable/space-grotesk';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './style.css';
import { read, useResource } from './api/resource';
import { Overview } from './Overview';
import { SegmentedControl } from './SegmentedControl';
import { Integrations, Policy, RoutesPage, Settings, TaskDetail, Tasks, Usage } from './Pages';

const pages = {
  overview: { label: 'Overview', icon: Activity, title: 'Gateway activity' },
  tasks: { label: 'Tasks', icon: Layers3, title: 'Tasks', description: 'Inspect the requests and handoffs observed by Kyurem.' },
  agents: { label: 'Agent routes', icon: GitBranch, title: 'Agent routes', description: 'See registered agents and how requests move between them.' },
  usage: { label: 'Usage', icon: CircleDollarSign, title: 'Usage', description: 'Review token counts and costs reported by your upstreams.' },
  policy: { label: 'Access policy', icon: ShieldCheck, title: 'Access policy', description: 'Review caller permissions and gateway decisions.' },
  integrations: { label: 'Integrations', icon: Plug, title: 'Integrations', description: 'See outcomes sent by tools such as Hermes and Antigravity.' },
  settings: { label: 'Settings', icon: Settings2, title: 'Settings', description: 'Connect to the management API and inspect gateway settings.' },
};

const isDemo = import.meta.env.VITE_KYUREM_DEMO === '1';
const timeWindowPages = new Set(['overview', 'tasks', 'agents', 'usage']);
const timeOptions: ReadonlyArray<readonly [TimeWindow, string, string]> = [
  ['15m', '15m', 'Last 15 minutes'],
  ['1h', '1h', 'Last hour'],
  ['24h', '24h', 'Last 24 hours'],
  ['7d', '7d', 'Last 7 days'],
];

function initialTheme(): 'dark' | 'light' {
  try { return (localStorage.getItem('kyurem.theme') ?? localStorage.getItem('kyurem.appearance')) === 'dark' ? 'dark' : 'light'; }
  catch { return 'light'; }
}

type PageName = keyof typeof pages;
type Route = { name: PageName; taskID?: string; status: Outcome; agent: string };

function isPage(name: string): name is PageName {
  return Object.hasOwn(pages, name);
}

function getRoute(pathname: string, search: string): Route {
  const [, segment = '', id] = pathname.split('/');
  const name = segment === 'graph' ? 'agents' : segment === 'costs' ? 'usage' : segment;
  let taskID: string | undefined;
  if (name === 'tasks' && id) {
    try { taskID = decodeURIComponent(id); } catch { taskID = id; }
  }
  const query = new URLSearchParams(search);
  const status = query.get('status');
  return {
    name: isPage(name) ? name : 'overview',
    taskID,
    status: status === 'succeeded' || status === 'failed' || status === 'unknown' ? status : '',
    agent: query.get('agent') || '',
  };
}

function Brand() {
  return <Link className="brand" to="/" aria-label="Kyurem overview">
    <span className="brand-symbol"><Waypoints size={20} strokeWidth={2} /></span><strong>Kyurem</strong>
  </Link>;
}

function NavLinks({ route, onSelect, scope }: { route: Route; onSelect?: () => void; scope: string }) {
  return (
    <LayoutGroup id={scope}>
      {Object.entries(pages).map(([key, { label, icon: Icon }]) => (
        <Link to={key === 'overview' ? '/' : `/${key}`} key={key} className="nav-item" aria-label={label} title={label}
          aria-current={route.name === key ? 'page' : undefined} onClick={onSelect}>
          {route.name === key && <motion.span className="nav-highlight" layoutId="nav-current"
            transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
          <Icon size={17} /><span className="nav-label">{label}</span>
        </Link>
      ))}
    </LayoutGroup>
  );
}

interface HeaderProps {
  page: { label: string };
  gateway: ResourceState<GatewaySettings>;
  onOpen: () => void;
  menuOpen: boolean;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  theme: 'light' | 'dark';
  onTheme: () => void;
}

function Header({ page, gateway, onOpen, menuOpen, sidebarCollapsed, toggleSidebar, theme, onTheme }: HeaderProps) {
  const connected = gateway.data != null;
  const status = gateway.pending ? 'Checking gateway' : connected ? 'Connected' : 'Check connection';
  return (
    <header className="site-header">
      <div className="header-inner">
        <button id="open-navigation" className="icon-button mobile-toggle" onClick={onOpen} aria-label="Open navigation"
          aria-expanded={menuOpen} aria-controls="mobile-nav"><Menu size={19} /></button>
        <button className="icon-button sidebar-toggle" onClick={toggleSidebar} aria-controls="desktop-sidebar"
          aria-expanded={!sidebarCollapsed} aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}><PanelLeft size={17} /></button>
        <div className="breadcrumb"><span>Gateway</span><ChevronRight size={14} /><strong>{page.label}</strong></div>
        <Link className="connection" to="/settings"><i className={connected ? 'online' : ''} />{status}</Link>
        <button className="icon-button theme-toggle" onClick={onTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
      </div>
    </header>
  );
}
export function App() {
  const location = useLocation();
  const queryClient = useQueryClient();
  const [range, setRange] = useState<TimeWindow>('24h');
  const [token, setToken] = useState(getStoredToken);
  const [revision, setRevision] = useState(0);
  const [tokenRevision, setTokenRevision] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [theme, setTheme] = useState(initialTheme);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('kyurem.theme', theme); } catch { /* Storage is optional. */ }
  }, [theme]);
  const route = getRoute(location.pathname, location.search);
  const page: (typeof pages)[PageName] & { description?: string } = pages[route.name];
  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    requestAnimationFrame(() => document.getElementById('open-navigation')?.focus());
  }, []);
  const refresh = () => setRevision(value => value + 1);
  const changeToken = (value: string) => {
    setStoredToken(value);
    queryClient.clear();
    setToken(getStoredToken());
    setTokenRevision(current => current + 1);
  };
  const gateway = useResource('settings', `${revision}/${tokenRevision}`, signal => read('settings', undefined, signal));
  const onTaskList = route.name === 'tasks' && !route.taskID;
  const agentList = useResource('task-agent-list', `${revision}/${tokenRevision}/${range}/${onTaskList}`, signal =>
    onTaskList ? read('agents', { from: range }, signal) : Promise.resolve(null));
  const context: DashboardContext = { key: `${range}/${revision}/${tokenRevision}`, range, token, refresh, agents: agentList.data?.items || [] };
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname, location.search]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') closeMenu(); };
    document.querySelector<HTMLButtonElement>('.mobile-close')?.focus();
    const desktop = matchMedia('(min-width: 901px)');
    desktop.addEventListener('change', closeMenu);
    addEventListener('keydown', close);
    return () => {
      removeEventListener('keydown', close);
      desktop.removeEventListener('change', closeMenu);
    };
  }, [menuOpen, closeMenu]);

  const screens = {
    overview: <Overview context={context} theme={theme} />,
    tasks: route.taskID ? <TaskDetail context={context} id={route.taskID} /> : <Tasks key={JSON.stringify([range, route.status, route.agent])} context={context} initialStatus={route.status} initialAgent={route.agent} />,
    agents: <RoutesPage context={context} />,
    usage: <Usage context={context} />,
    policy: <Policy context={context} />,
    integrations: <Integrations context={context} />,
    settings: <Settings context={context} gateway={gateway} setToken={changeToken} />,
  };
  return (
    <>
      {menuOpen && <>
        <button className="nav-backdrop" aria-label="Dismiss navigation" tabIndex={-1} onClick={closeMenu} />
        <aside className="mobile-nav" id="mobile-nav" aria-label="Navigation menu">
          <div className="mobile-nav-head"><Brand /><button className="icon-button mobile-close" onClick={closeMenu} aria-label="Close navigation"><X size={20} /></button></div>
          <nav aria-label="Main navigation"><NavLinks route={route} onSelect={closeMenu} scope="mobile-navigation" /></nav>
        </aside>
      </>}
      <div inert={menuOpen}>
        <a className="skip" href="#main" onClick={event => { event.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
        <div className={`app-layout${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
          <aside className="desktop-sidebar" id="desktop-sidebar">
            <Brand />
            <nav aria-label="Main navigation"><NavLinks route={route} scope="desktop-navigation" /></nav>
            {gateway.data?.version && <Link className="sidebar-version" to="/settings" title="Gateway version">{gateway.data.version}</Link>}
          </aside>
          <div className="app-workspace">
            <Header page={page} gateway={gateway} onOpen={() => setMenuOpen(true)} menuOpen={menuOpen}
              sidebarCollapsed={sidebarCollapsed} toggleSidebar={() => setSidebarCollapsed(current => !current)}
              theme={theme} onTheme={() => setTheme(current => current === 'dark' ? 'light' : 'dark')} />
            <main id="main" tabIndex={-1}>
              <div className="page-heading">
                <div><h1>{route.taskID ? 'Task trace' : page.title}</h1>
                  {(route.taskID || page.description) && <p>{route.taskID ? 'Recorded handoffs and events.' : page.description}</p>}</div>
                <div className="top-actions">
                  {isDemo && <span className="demo-label" title="Synthetic requests sent through the demo gateway">Demo traffic</span>}
                  {!route.taskID && timeWindowPages.has(route.name) &&
                    <SegmentedControl label="Time range" options={timeOptions} value={range} onChange={setRange} />}
                  <button className="icon-button refresh" onClick={refresh} aria-label="Refresh data" title="Refresh data"><RefreshCw size={19} /></button>
                </div>
              </div>
              {screens[route.name]}
            </main>
          </div>
        </div>
      </div>
    </>
  );
}
