import { lazy, Suspense, useState } from 'react'
import { Activity, ArrowRight, BookOpen, ChevronDown, ChevronRight, FileCode2, FlaskConical, GitBranch, GitFork, LayoutDashboard, Moon, Network, PanelLeftClose, PanelLeftOpen, Search, Sparkles, Sun } from 'lucide-react'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from './api/client'
import { uuidPattern } from './api/validation'
import type { Snapshot } from './api/contracts'
import { Overview, RepositoryPage, savedSnapshots, useSnapshot } from './features/repository'
import { SearchPage, SavedAnswers } from './features/retrieval'
import { SessionLibrary } from './features/sessionLibrary'
import { WorkspaceDashboard } from './features/workspaceDashboard'
import { Busy, Empty, ErrorNotice, Heading } from './ui'
import { AuthBoundary, hosted } from './features/auth'
import { WorkspacePage } from './features/workspace'
import { SourcePage } from './features/source'
import { ResearchPage } from './features/research'
import { useDemo } from './features/demo'
import { publicDemo } from './api/pages'
import { GitHubImportPage } from './features/githubImport'
import { LandingPage } from './features/landing'
import { SampleOverview } from './features/sampleWorkspace'
import { ModeChoices, PublicAnalyse, PublicHelp, PublicLearn, PublicModeNavigation } from './features/publicModes'
import { useWorkbenchTheme } from './features/workbenchTheme'
import { ProjectsPage } from './features/projects'
import { Understander } from './features/understanding'
import { Learning } from './features/learning'

const GraphPage = lazy(() => import('./features/graph').then(({ GraphPage }) => ({ default: GraphPage })))

const items = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  ...(!publicDemo ? [{ key: 'understanding', label: 'Project Understander', icon: BookOpen }] : []),
  ...(!publicDemo ? [{ key: 'learning', label: 'Learning', icon: BookOpen }] : []),
  { key: 'search', label: 'Code search', icon: Search },
  { key: 'graph', label: publicDemo ? 'Dependency graph' : 'Graph Studio', icon: Network },
  { key: 'source', label: 'Source explorer', icon: FileCode2 },
  { key: 'research', label: 'Research & evaluation', icon: FlaskConical },
  { key: 'answers', label: 'AI answers', icon: Sparkles },
]

function Mark() {
  return <svg width="25" height="25" viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <path d="M3 8h8l3 3h11v12H3z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M8 17h5l4-3m-4 3 4 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="8" cy="17" r="1.4" fill="currentColor" /><circle cx="18" cy="14" r="1.4" fill="currentColor" /><circle cx="18" cy="20" r="1.4" fill="currentColor" />
  </svg>
}

const wordmark = <><span className="brand-mark"><Mark /></span><strong>RepoBrain</strong></>

function Shell({ snapshot, id, children }: { snapshot?: Snapshot; id?: string; children: React.ReactNode }) {
  const { theme, toggleTheme } = useWorkbenchTheme()
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('repobrain.sidebar') === 'collapsed' } catch { return false }
  })
  const location = useLocation()
  const navigate = useNavigate()
  const demo = useDemo()
  const workspace = useQuery({ queryKey: ['workspace'], queryFn: ({ signal }) => api.workspace(signal), enabled: hosted })
  const options = (hosted ? workspace.data?.snapshots ?? [] : demo.readOnly ? demo.snapshots : savedSnapshots()).filter((item) => item.snapshot_id !== id)
  const choices = snapshot ? [snapshot, ...options] : options
  const section = items.find((item) => location.pathname.endsWith('/' + item.key))?.label ?? ({
    '/': 'Project dashboard', '/projects': 'Projects', '/conversations': 'Conversation library',
    '/import': 'Explore repositories', '/my-repositories': 'My repositories', '/help': 'Help',
    ['/snapshots/' + id + '/learn']: 'Learn', ['/snapshots/' + id + '/analyse']: 'Analyse',
  }[location.pathname] ?? 'Repository workspace')
  const repositoryRoute = publicDemo ? '/my-repositories' : hosted ? '/' : '/repositories'
  return <div className={'shell' + (publicDemo ? ' public-workbench' : '')} data-theme={theme} data-collapsed={collapsed}>
    <a href="#workspace-main" className="skip" onClick={event => {
      event.preventDefault()
      document.getElementById('workspace-main')?.focus()
    }}>Skip to content</a>
    <aside className="sidebar">
      <div className="brand-row"><Link to="/" aria-label="RepoBrain home" className="brand">{wordmark}</Link>
        <button className="icon-btn collapse-toggle" type="button" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} aria-controls="workspace-navigation" onClick={() => {
          setCollapsed(!collapsed)
          try { localStorage.setItem('repobrain.sidebar', collapsed ? 'expanded' : 'collapsed') } catch { /* optional preference */ }
        }}>{collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}</button>
      </div>
      {choices.length && !collapsed ? <label className="repo-selector repo-select">
        <GitFork size={16} /><span><small>Repository snapshot</small>
        <select aria-label="Repository snapshot" value={snapshot?.snapshot_id ?? ''} onChange={(event) => {
          if (event.target.value) navigate('/snapshots/' + event.target.value + '/overview')
        }}>
          {!snapshot && <option value="">Choose a snapshot</option>}
          {choices.map((item) => <option key={item.snapshot_id} value={item.snapshot_id}>{item.repository} · {item.commit_sha.slice(0, 7)}</option>)}
        </select></span>
      </label> : <Link className="repo-selector" to={repositoryRoute} aria-label="Switch repository" title="Switch repository">
        <GitFork size={16} /><span><small>Repository</small><strong>{snapshot?.repository ?? 'Choose a snapshot'}</strong></span><ChevronDown size={14} />
      </Link>}
      <nav id="workspace-navigation" aria-label="Workspace">
        {!publicDemo && !demo.readOnly && <>
          <div className="nav-section">WORKSPACE</div>
          <NavLink to="/" end aria-label="Project dashboard"><LayoutDashboard size={17} /><span>Project dashboard</span></NavLink>
          <NavLink to="/projects" aria-label="Projects"><GitFork size={17} /><span>Projects</span></NavLink>
          <NavLink to="/conversations" aria-label="Conversation library"><BookOpen size={17} /><span>Conversation library</span></NavLink>
        </>}
        {publicDemo && <>
          <NavLink to="/import" aria-label="Import a GitHub repository"><GitFork size={17} /><span>Import a GitHub repository</span></NavLink>
          <NavLink to="/my-repositories" aria-label="My repositories"><BookOpen size={17} /><span>My repositories</span></NavLink>
          <NavLink to="/help" aria-label="Help"><BookOpen size={17} /><span>Help</span></NavLink>
        </>}
        {id && <div className="nav-section">EXPLORE SNAPSHOT</div>}
        {id && items.filter(({ key }) => key !== 'research' && (key !== 'answers' || (!demo.readOnly && !snapshot?.source_digest))
          && (!['understanding', 'learning'].includes(key) || !demo.readOnly)).map(({ key, label, icon: Icon }) => {
          return <NavLink key={key} to={'/snapshots/' + id + '/' + key} end aria-label={label} title={label}><Icon size={17} /><span>{label}</span></NavLink>
        })}
        <NavLink to={id ? '/snapshots/' + id + '/research' : '/research'} aria-label="Research & evaluation"><FlaskConical size={17} /><span>Research &amp; evaluation</span></NavLink>
        <NavLink to={id ? '/snapshots/' + id + '/repository' : '/repositories'} aria-label={demo.readOnly ? 'Prepared repositories' : 'Snapshot tools'} title="Open a prepared snapshot or use manual import"><BookOpen size={17} /><span>{demo.readOnly ? 'Prepared repositories' : 'Snapshot tools'}</span></NavLink>
        {publicDemo && <Link to="/" aria-label="Back to landing page"><ArrowRight size={16} /><span>Back to landing page</span></Link>}
      </nav>
    </aside>
    <div className="work-area">
      <header className="topbar"><nav aria-label="Breadcrumb" className="breadcrumb"><Link to={id ? '/snapshots/' + id + '/overview' : '/'}>{snapshot?.repository ?? 'Workspace'}</Link><ChevronRight size={13} className="separator" /><strong aria-current="page">{section}</strong></nav>
        <div className="row top-actions">{snapshot && <span className="commit-pill" title={snapshot.source_digest ?? snapshot.commit_sha}><GitBranch size={14} /><code>{(snapshot.source_digest ?? snapshot.commit_sha).slice(0, 12)}</code></span>}
          <button className="icon-btn" aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'} type="button" onClick={toggleTheme}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button></div>
      </header>
      <main id="workspace-main" className="main" tabIndex={-1}>
        {publicDemo && <p className="notice public-workbench-note">Public interactive demo · Search, source and graphs run in this browser.
          {(!id || id === demo.snapshots[0]?.snapshot_id) && <> <a href={import.meta.env.BASE_URL + 'TOMLI-LICENSE.txt'}>Tomli license</a></>}
        </p>}
        {publicDemo && id && snapshot && <PublicModeNavigation id={id} />}
        {children}
      </main>
    </div>
  </div>
}

function SnapshotRoute() {
  const location = useLocation()
  const { snapshotId = '', page = '' } = useParams()
  const demo = useDemo()
  const approved = !demo.readOnly || demo.snapshots.some((entry) => entry.snapshot_id === snapshotId)
  const snapshot = useSnapshot(snapshotId, approved)
  const record = snapshot.data
  const aiPage = ['understanding', 'learning', 'search', 'graph', 'answers'].includes(page)
  const eligible = !hosted && !publicDemo && !demo.readOnly && record?.state === 'completed' && !record.source_digest
  const capability = useQuery({
    queryKey: ['snapshot', snapshotId, 'readiness'],
    queryFn: ({ signal }) => api.readiness(snapshotId, signal),
    enabled: eligible && aiPage,
  })
  const canGenerate = eligible && capability.data?.generation_configured === true
  if (!uuidPattern.test(snapshotId)) return <Shell><Empty>This snapshot link has an invalid UUID.</Empty></Shell>
  if (!approved) return <Shell>{demo.loading ? <Busy>Loading snapshots</Busy> : demo.error
    ? <ErrorNotice error={demo.error} />
    : <Empty>This snapshot is not available in the demo. If browser storage was cleared, import it again.</Empty>}</Shell>
  const modePage = publicDemo && (page === 'learn' || page === 'analyse')
  // The Pages manifest lists its bundled sample first, followed by browser imports.
  const shippedSample = publicDemo && demo.snapshots[0]?.snapshot_id === snapshotId
  if (!modePage && page !== 'repository' && !items.some((item) => item.key === page)) return <Navigate replace to={'/snapshots/' + snapshotId + '/overview'} />
  const choices = publicDemo ? <ModeChoices id={snapshotId} /> : undefined
  return <Shell snapshot={record} id={snapshotId}>
    {snapshot.isError && <ErrorNotice error={snapshot.error} />}
    {snapshot.isPending && <Busy>Loading snapshot</Busy>}
    {record && (record.state === 'pending' || record.state === 'running') && <div className="notice polling"><Activity size={16} /> Ingestion is {record.state}. <button className="quiet" onClick={snapshot.refresh}>Refresh status</button></div>}
    {page === 'repository' && <RepositoryPage key={snapshotId} id={snapshotId} snapshot={record} />}
    {page === 'research' && <ResearchPage />}
    {record && page === 'overview' && (shippedSample
      ? <SampleOverview>{choices}</SampleOverview> : <Overview key={snapshotId} snapshot={record}>{choices}</Overview>)}
    {record && !['overview', 'repository', 'research'].includes(page) && (record.state !== 'completed'
      ? <Empty>Ingestion must complete before opening this workspace.</Empty>
      : modePage ? page === 'learn' ? <PublicLearn snapshot={record} shippedSample={shippedSample} /> : <PublicAnalyse snapshot={record} />
      : page === 'understanding' ? demo.readOnly ? <Empty>Project Understander is unavailable in this demo.</Empty> : <Understander key={snapshotId} id={snapshotId} canGenerate={canGenerate} />
      : page === 'learning' ? demo.readOnly || publicDemo ? <Empty>Learning is unavailable in this demo.</Empty> : <Learning key={snapshotId} id={snapshotId} canGenerate={canGenerate} />
      : page === 'search' ? <SearchPage key={snapshotId} id={snapshotId} canDraft={canGenerate} /> : page === 'source' ? <SourcePage key={snapshotId} id={snapshotId} /> : page === 'answers'
        ? demo.readOnly || ((hosted || record.source_digest) && !new URLSearchParams(location.search).has('session'))
          ? <Empty>AI answers are unavailable in this workspace.</Empty>
          : <SavedAnswers key={snapshotId} id={snapshotId} repository={record.repository} revision={record.source_digest ?? record.commit_sha} generationDisabled={!canGenerate} />
        : <Suspense fallback={<Busy>Loading dependency explorer</Busy>}><GraphPage key={snapshotId} id={snapshotId} canDraft={canGenerate} /></Suspense>)}
  </Shell>
}
function Home() {
  const demo = useDemo()
  if (publicDemo && demo.snapshots[0]) return <Navigate replace to={'/snapshots/' + demo.snapshots[0].snapshot_id + '/overview'} />
  if (demo.snapshots.length === 1) return <Navigate replace to={'/snapshots/' + demo.snapshots[0].snapshot_id + '/overview'} />
  if (!demo.readOnly && !publicDemo) return <Shell><WorkspaceDashboard />{hosted && <WorkspacePage />}</Shell>
  return <Shell><div className="page-stack"><Heading eyebrow="Workspace" title="Repositories">Open a pinned source snapshot.</Heading><Link className="button primary self-start" to="/repositories">Open repository workspace <ArrowRight size={16} /></Link></div></Shell>
}
export function App() {
  const routes = <Routes><Route path="/" element={publicDemo ? <LandingPage wordmark={wordmark} /> : <Home />} />
    {publicDemo && <Route path="/workbench" element={<Home />} />}
    {publicDemo && <Route path="/import" element={<Shell><GitHubImportPage key="import" /></Shell>} />}
    {publicDemo && <Route path="/my-repositories" element={<Shell><GitHubImportPage key="library" libraryOnly /></Shell>} />}
    {publicDemo && <Route path="/help" element={<Shell><PublicHelp /></Shell>} />}
    {!publicDemo && <Route path="/projects" element={<Shell><ProjectsPage /></Shell>} />}
    {!publicDemo && <Route path="/conversations" element={<Shell><SessionLibrary /></Shell>} />}
    <Route path="/repositories" element={<Shell><RepositoryPage /></Shell>} />
    <Route path="/research" element={<Shell><ResearchPage /></Shell>} />
    <Route path="/snapshots/:snapshotId" element={<SnapshotRoute />} />
    <Route path="/snapshots/:snapshotId/:page" element={<SnapshotRoute />} />
    <Route path="*" element={<Navigate to="/" replace />} /></Routes>
  return hosted ? <AuthBoundary>{routes}</AuthBoundary> : routes
}
