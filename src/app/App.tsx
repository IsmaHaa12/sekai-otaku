import {
  ArrowLeft, BarChart3, BookOpen, Clapperboard, Compass, House,
  Menu, Settings, Sparkles, Users, X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, matchPath, NavLink, Route, Routes, useLocation } from 'react-router'
import { ActionLink, Button, Panel } from '../components/ui'
import { CataloguePage, DiscoveryPage } from '../features/catalogue/CataloguePage'
import { DetailPage } from '../features/catalogue/DetailPage'
import { media } from '../features/catalogue/shared'
import { Dashboard, Library } from '../features/collection/Library'

const pages = [
  { path: '/', label: 'Dashboard', icon: House, tone: 'lavender', description: '' },
  { path: '/anime', label: 'Anime', icon: Clapperboard, tone: 'lavender', description: 'Find anime by title and explore related works.' },
  { path: '/manga', label: 'Manga', icon: BookOpen, tone: 'mint', description: 'Look up chapters, volumes, and adaptations.' },
  { path: '/characters', label: 'Characters', icon: Users, tone: 'pink', description: 'Look up characters, appearances, and voice actors.' },
  { path: '/discover', label: 'Discover', icon: Compass, tone: 'yellow', description: 'Find seasonal anime and popular titles.' },
  { path: '/statistics', label: 'Statistics', icon: BarChart3, tone: 'blue', description: 'See patterns in your own collection and ratings.' },
  { path: '/settings', label: 'Settings', icon: Settings, tone: 'mint', description: 'Manage display preferences and collection backups.' },
] as const

type Page = (typeof pages)[number]

function Navigation() {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const { pathname } = useLocation()

  function closeMenu(restoreFocus: boolean) {
    setMenuOpen(false)
    if (restoreFocus) menuButton.current?.focus()
  }

  return (
    <aside className="sidebar" onKeyDown={(event) => {
      if (event.key === 'Escape' && menuOpen) closeMenu(true)
    }}>
      <Link className="wordmark" to="/" aria-label="SEKAI OTAKU home" onClick={() => closeMenu(pathname === '/')}>
        <span aria-hidden="true" className="brand-mark"><Sparkles size={21} /></span>
        <span>SEKAI<span className="wordmark-slashes">//</span>OTAKU</span>
      </Link>
      <Button
        ref={menuButton}
        className="menu-toggle"
        aria-expanded={menuOpen}
        aria-controls="primary-nav"
        onClick={() => setMenuOpen(!menuOpen)}
      >
        {menuOpen ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
        Menu
      </Button>
      <nav id="primary-nav" aria-label="Main navigation" className="primary-nav" data-open={menuOpen}>
        {pages.map(({ path, label, icon: Icon }) => (
          <NavLink key={path} to={path} end={path === '/'} onClick={() => closeMenu(pathname === path)}>
            <Icon size={20} aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <nav aria-label="Personal collections" className="library-nav">
        <NavLink to="/" end><House size={19} />Home</NavLink>
        {Object.values(media).map(({ path, label, icon: Icon }) => (
          <NavLink key={path} to={'/library' + path}><Icon size={19} />My {label}</NavLink>
        ))}
      </nav>
    </aside>
  )
}

function SectionPage({ page }: { page: Page }) {
  const Icon = page.icon
  return (
    <Panel className="section-page" aria-labelledby="page-title">
      <span className={`icon-tile tone-${page.tone}`}><Icon size={24} aria-hidden="true" /></span>
      <h1 id="page-title" tabIndex={-1}>{page.label}</h1>
      <p>{page.description}</p>
      <p className="section-status">This section is in development.</p>
      <ActionLink to="/"><ArrowLeft size={18} aria-hidden="true" /> Dashboard</ActionLink>
    </Panel>
  )
}

function MissingPage() {
  return (
    <Panel className="section-page" aria-labelledby="page-title">
      <h1 id="page-title" tabIndex={-1}>Page not found</h1>
      <ActionLink to="/"><ArrowLeft size={18} aria-hidden="true" /> Dashboard</ActionLink>
    </Panel>
  )
}

export function App() {
  const { pathname } = useLocation()
  const previousPath = useRef(pathname)

  useEffect(() => {
    const library = Object.values(media).find(({ path }) => matchPath('/library' + path, pathname))
    const label = library ? 'My ' + library.label : pages.find((page) => matchPath(page.path, pathname))?.label ?? 'Page not found'
    const isDetail = Object.values(media).some(({ path }) => matchPath(`${path}/:malId`, pathname))
    if (!isDetail) document.title = `${label} · SEKAI//OTAKU`
    if (pathname !== previousPath.current) {
      document.getElementById('page-title')?.focus()
      previousPath.current = pathname
    }
  }, [pathname])

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <Navigation />

      <main id="main" tabIndex={-1} className="content">
        <Routes>
          <Route index element={<Dashboard />} />
          <Route path="/library/anime" element={<Library key="anime" kind="anime" />} />
          <Route path="/library/manga" element={<Library key="manga" kind="manga" />} />
          <Route path="/library/characters" element={<Library key="character" kind="character" />} />
          <Route path="/discover" element={<DiscoveryPage />} />
          <Route path="/anime" element={<CataloguePage key="anime" kind="anime" />} />
          <Route path="/manga" element={<CataloguePage key="manga" kind="manga" />} />
          <Route path="/characters" element={<CataloguePage key="character" kind="character" />} />
          <Route path="/anime/:malId" element={<DetailPage kind="anime" />} />
          <Route path="/manga/:malId" element={<DetailPage kind="manga" />} />
          <Route path="/characters/:malId" element={<DetailPage kind="character" />} />
          {pages.slice(-2).map((page) => (
            <Route key={page.path} path={page.path} element={<SectionPage page={page} />} />
          ))}
          <Route path="*" element={<MissingPage />} />
        </Routes>
      </main>
    </div>
  )
}
